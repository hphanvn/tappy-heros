import React, { useState, useEffect, useRef, useCallback } from 'react';
import type * as THREE from 'three';
import {
  Mic,
  MicOff,
  Sparkles,
  Lock,
  CheckCircle2,
  Volume2,
  VolumeX,
  Star,
  ChevronRight,
  Flame,
  Plus,
  Music,
  Play,
  Send,
  Heart,
  Loader2,
} from 'lucide-react';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import type { ILlmProvider } from '../../domain/ports/ILlmProvider.js';
import {
  UNIVERSAL_STAGE_ACTIONS,
  getPetSpecies,
  matchPetVoiceCommand,
  routeKidUtterance,
  getPet25dDefaultArtwork,
  isAiQuestPet,
  type PetAccessoryId,
  type PetCompanionState,
  type PetAnimationType,
  type PetSoundCue,
  type PetSpeciesId,
  type PetSkillDefinition,
  type PetStageActionDefinition,
} from '../../domain/pets/PetCompanion.js';
import {
  loadPet3dCatalog,
  resolveCatalogEntryForSpecies,
  type Pet3dCatalogEntry,
} from '../../domain/pets/Pet3dCatalog.js';
import { PET_3D_ACCESSORIES } from '../../domain/pets/Pet3dAccessories.js';
import {
  generatePetAiReply,
  encodePcmToWavBase64,
  transcribeKidVoiceWavBase64,
  type PetAiChatTurn,
} from '../../domain/pets/PetAiConversationService.js';
import { cutoutPetPortraitToTransparentDataUrl } from '../../domain/pets/PetPortraitService.js';
import {
  cueFromParticles,
  PetArenaPixelCanvas,
  type ArenaBurstPoint,
  type ArenaFxCue,
} from '../fx/PetArenaPixelCanvas.js';
import { Pet3dWorldStage } from './Pet3dWorldStage.js';
import {
  AccessoryBadgeIcon,
  ClapSparkIcon,
  Cube3dIcon,
  FlipStarIcon,
  HeartCuddleIcon,
  MicSingIcon,
  MysteryEggArt,
  RoyalBowIcon,
  SnapHubCameraIcon,
  TreatCookieIcon,
} from './PetArenaIcons.js';
import { useI18n } from '../../i18n/I18nProvider.js';
import type { AppLocale } from '../../i18n/preference.js';
import {
  isSpeechSynthesisSupported,
  unlockSpeechSynthesisOnUserGesture,
  getKidVoiceGenderForSpecies,
  VOICE_PERSONAS,
  type KidVoiceGender,
  type VoicePersona,
} from '../../adapters/audio/speechVoiceHelper.js';
import {
  speakPetWithVoiceEngine,
  stopPetVoiceEngine,
  type PetVoiceMode,
} from '../../adapters/audio/petVoiceEngine.js';
import {
  incompetechAttributionLine,
  playIncompetechSfx,
  prefetchIncompetechSfx,
} from '../../adapters/audio/incompetechSoundBank.js';

export interface PetCompanionArenaProps {
  childrenList: ChildProfile[];
  selectedChildId?: string;
  onSelectChild?: (childId: string) => void;
  onSwitchActivePet?: (childId: string, petIdOrSpeciesId: string) => void;
  onGenerateAiPortrait?: (speciesId: PetSpeciesId) => Promise<void>;
  onCraft3dPet?: () => Promise<void>;
  onSnap3dToHub?: (capture: {
    object3d: THREE.Object3D;
    yawRad: number;
  }) => Promise<void>;
  onSelectAccessory?: (accessoryId: PetAccessoryId) => void;
  canCraft3d?: boolean;
  themeMode?: 'day' | 'night';
  llmProvider?: ILlmProvider | null;
  compact?: boolean;
  onStartFirstQuest?: () => void;
  onOpenPetPack?: () => void;
  onHatchNewPet?: () => void;
}

/** Play playful Web Audio synthesized pet sound cues. Ducks gain when spoken dialogue plays concurrently. */
function playPetToneFallback(cue: PetSoundCue, duckForSpeech = false): void {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const gainScale = duckForSpeech ? 0.22 : 1.0;

    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType = 'triangle',
      gainPeak = 0.18,
      slideToFreq?: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      if (slideToFreq) {
        osc.frequency.exponentialRampToValueAtTime(slideToFreq, now + startOffset + duration);
      }
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.linearRampToValueAtTime(
        Math.max(0.005, gainPeak * gainScale),
        now + startOffset + 0.02
      );
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    switch (cue) {
      case 'bark_happy':
        playTone(420, 0, 0.11, 'triangle', 0.22, 680);
        playTone(480, 0.14, 0.14, 'triangle', 0.22, 760);
        break;
      case 'hoot_star':
        playTone(587.33, 0, 0.18, 'sine', 0.2, 659.25);
        playTone(783.99, 0.22, 0.28, 'sine', 0.22, 1046.5);
        break;
      case 'bear_drum':
        playTone(140, 0, 0.12, 'sine', 0.28, 90);
        playTone(190, 0.14, 0.12, 'sine', 0.28, 110);
        playTone(260, 0.28, 0.18, 'triangle', 0.24, 390);
        break;
      case 'kitty_purr':
        playTone(523.25, 0, 0.16, 'sine', 0.18, 783.99);
        playTone(659.25, 0.18, 0.22, 'sine', 0.2, 987.77);
        break;
      case 'dragon_spark':
        playTone(392, 0, 0.1, 'sawtooth', 0.14, 587.33);
        playTone(587.33, 0.11, 0.12, 'triangle', 0.18, 880);
        playTone(1174.66, 0.24, 0.2, 'sine', 0.2, 1567.98);
        break;
      case 'skill_special':
        playTone(523.25, 0, 0.12, 'triangle', 0.22);
        playTone(659.25, 0.11, 0.12, 'triangle', 0.22);
        playTone(783.99, 0.22, 0.12, 'triangle', 0.22);
        playTone(1046.5, 0.33, 0.16, 'triangle', 0.24);
        playTone(1318.5, 0.48, 0.35, 'sine', 0.26, 1567.98);
        break;
      case 'snack_chomp':
        playTone(320, 0, 0.08, 'triangle', 0.22, 180);
        playTone(440, 0.09, 0.1, 'triangle', 0.24, 220);
        playTone(660, 0.2, 0.14, 'sine', 0.22, 880);
        break;
      case 'pet_purr':
        playTone(220, 0, 0.25, 'sine', 0.18, 280);
        playTone(280, 0.22, 0.25, 'sine', 0.18, 220);
        playTone(330, 0.45, 0.3, 'sine', 0.2, 440);
        break;
      case 'high_five':
        playTone(880, 0, 0.08, 'triangle', 0.24, 1100);
        playTone(1320, 0.08, 0.18, 'sine', 0.25, 1760);
        break;
      case 'dance_tune':
        playTone(440, 0, 0.1, 'triangle', 0.2);
        playTone(554.37, 0.1, 0.1, 'triangle', 0.2);
        playTone(659.25, 0.2, 0.1, 'triangle', 0.2);
        playTone(880, 0.3, 0.25, 'sine', 0.24);
        break;
      case 'egg_knock':
        playTone(620, 0, 0.05, 'triangle', 0.22, 420);
        playTone(820, 0.06, 0.07, 'triangle', 0.24, 520);
        break;
      case 'sing_melody':
        playTone(523.25, 0.0, 0.16, 'sine', 0.22, 540);
        playTone(659.25, 0.17, 0.16, 'sine', 0.22, 680);
        playTone(783.99, 0.34, 0.18, 'triangle', 0.24);
        playTone(880.0, 0.52, 0.22, 'sine', 0.25, 920);
        playTone(783.99, 0.75, 0.16, 'triangle', 0.22);
        playTone(659.25, 0.92, 0.16, 'sine', 0.22);
        playTone(587.33, 1.09, 0.16, 'triangle', 0.2);
        playTone(1046.5, 1.26, 0.35, 'sine', 0.26);
        break;
      case 'backflip_whoosh':
        playTone(220, 0.0, 0.14, 'sine', 0.2, 160);
        playTone(330, 0.15, 0.38, 'triangle', 0.24, 1318.5);
        playTone(523.25, 0.56, 0.28, 'triangle', 0.22);
        playTone(659.25, 0.58, 0.28, 'sine', 0.22);
        playTone(1046.5, 0.6, 0.35, 'sine', 0.26);
        break;
      case 'clap_rhythm':
        playTone(980, 0.0, 0.06, 'triangle', 0.26, 420);
        playTone(1046.5, 0.22, 0.06, 'triangle', 0.26, 440);
        playTone(1174.66, 0.44, 0.05, 'triangle', 0.25, 480);
        playTone(1318.5, 0.56, 0.05, 'triangle', 0.25, 520);
        playTone(1567.98, 0.68, 0.18, 'sine', 0.26, 1760);
        break;
      case 'stage_applause':
        playTone(440, 0.0, 0.15, 'triangle', 0.2);
        playTone(554.37, 0.12, 0.15, 'triangle', 0.2);
        playTone(659.25, 0.24, 0.18, 'triangle', 0.22);
        playTone(880, 0.38, 0.4, 'sine', 0.26);
        break;
      case 'locked_hint':
        playTone(392, 0, 0.14, 'sine', 0.15, 330);
        playTone(330, 0.16, 0.18, 'sine', 0.15, 440);
        break;
      case 'skill_basic':
      default:
        playTone(523.25, 0, 0.12, 'triangle', 0.2);
        playTone(659.25, 0.12, 0.12, 'triangle', 0.2);
        playTone(783.99, 0.24, 0.22, 'sine', 0.22);
        break;
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1500);
  } catch {
    // Ignore audio context autoplay restrictions in headless tests
  }
}

/** Prefer Kevin MacLeod (incompetech) stingers; fall back to procedural tones. */
function playPetSynthesizedSound(cue: PetSoundCue, duckForSpeech = false): void {
  void playIncompetechSfx(cue, { duckForSpeech }).then((played) => {
    if (!played) playPetToneFallback(cue, duckForSpeech);
  });
}

/** Speak the pet's reply out loud using the Open-Source Hybrid Pet Voice Engine. */
function speakPetReply(
  text: string,
  options: {
    speciesId: PetSpeciesId | string;
    mode?: PetVoiceMode;
    persona?: VoicePersona;
    kidGender?: KidVoiceGender;
    voice?: SpeechSynthesisVoice | null;
    onMouthFrame?: (openness: number) => void;
    onStart?: () => void;
    onEnd?: () => void;
  }
): void {
  speakPetWithVoiceEngine(text, {
    speciesId: options.speciesId,
    mode: options.mode ?? 'hybrid',
    persona: options.persona ?? VOICE_PERSONAS[0],
    kidGender: options.kidGender,
    voice: options.voice,
    onMouthFrame: options.onMouthFrame,
    onStart: options.onStart,
    onEnd: options.onEnd,
  });
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous?: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function speechRecognitionLang(locale: AppLocale): string {
  return locale === 'vi' ? 'vi-VN' : 'en-US';
}

export const PetCompanionArena: React.FC<PetCompanionArenaProps> = ({
  childrenList,
  selectedChildId,
  onSelectChild,
  onSwitchActivePet,
  onGenerateAiPortrait,
  onCraft3dPet,
  onSnap3dToHub,
  onSelectAccessory,
  canCraft3d = false,
  themeMode = 'day',
  llmProvider,
  onStartFirstQuest,
  onOpenPetPack,
  onHatchNewPet: _onHatchNewPet,
}) => {
  void _onHatchNewPet;
  const { locale, t } = useI18n();
  const activeChild =
    childrenList.find((c) => c.id === selectedChildId) ?? childrenList[0];

  const [animation, setAnimation] = useState<PetAnimationType>('idle');
  const [petSpeech, setPetSpeech] = useState<string>('');
  const [lastHeardText, setLastHeardText] = useState<string>('');
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isAiThinking, setIsAiThinking] = useState<boolean>(false);
  const [customVoiceInput, setCustomVoiceInput] = useState<string>('');
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [voiceMode, setVoiceMode] = useState<PetVoiceMode>('hybrid');
  const [burstParticles, setBurstParticles] = useState<string[]>([]);
  const [fxCue, setFxCue] = useState<ArenaFxCue>('ambient');
  const [burstPoint, setBurstPoint] = useState<ArenaBurstPoint | null>(null);
  const [joyScore, setJoyScore] = useState<number>(25);
  const [isSnappingHub, setIsSnappingHub] = useState<boolean>(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isSpeakingAnimation, setIsSpeakingAnimation] = useState<boolean>(false);
  const [mouthOpenness, setMouthOpenness] = useState<number>(0);
  const [cutoutPortraitUrl, setCutoutPortraitUrl] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<PetAiChatTurn[]>([]);
  const [isPlayingCombo, setIsPlayingCombo] = useState<boolean>(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const micSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopFallbackMicRef = useRef<(() => void) | null>(null);
  const animTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSpeakVerifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const comboTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const capturedMicTranscriptRef = useRef<string>('');
  const dispatchedMicReplyRef = useRef<boolean>(false);
  const rubAudioThrottleRef = useRef<number>(0);
  const burstSeqRef = useRef<number>(0);
  const capture3dRef = useRef<
    (() => Promise<{ object3d: THREE.Object3D; yawRad: number } | null>) | null
  >(null);

  const pet: PetCompanionState | undefined =
    activeChild?.petCompanion && isAiQuestPet(activeChild.petCompanion)
      ? activeChild.petCompanion
      : undefined;
  const species = pet ? getPetSpecies(pet.speciesId) : null;

  const [catalogEntry, setCatalogEntry] = useState<Pet3dCatalogEntry | null>(null);
  const [selectedAccessory, setSelectedAccessory] = useState<PetAccessoryId>(
    () => pet?.equippedAccessoryId || 'none'
  );

  useEffect(() => {
    setSelectedAccessory(pet?.equippedAccessoryId || 'none');
  }, [pet?.id, pet?.speciesId, pet?.equippedAccessoryId]);

  useEffect(() => {
    let alive = true;
    if (!pet?.speciesId) {
      setCatalogEntry(null);
      return;
    }
    void loadPet3dCatalog().then((manifest) => {
      if (!alive) return;
      setCatalogEntry(resolveCatalogEntryForSpecies(manifest, pet.speciesId));
    });
    return () => {
      alive = false;
    };
  }, [pet?.speciesId]);

  const effectiveModel3dUrl = pet?.model3dUrl || catalogEntry?.model3dUrl;

  // Each pet species automatically gets its own assigned kid voice type (Boy or Girl kid voice)
  const speciesKidVoiceGender: KidVoiceGender = getKidVoiceGenderForSpecies(
    pet?.speciesId ?? 'cyber_pup'
  );
  const activePersona =
    VOICE_PERSONAS.find((p) => p.gender === speciesKidVoiceGender) ?? VOICE_PERSONAS[0];

  useEffect(() => {
    prefetchIncompetechSfx();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = () => setReducedMotion(Boolean(mq.matches));
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, []);

  // Automatically chroma-key / edge-flood cut out AI-generated raster portraits into floating 2.5D figurines
  useEffect(() => {
    let cancelled = false;
    const rawUrl = pet?.portraitDataUrl;
    if (!rawUrl || rawUrl.startsWith('data:image/svg+xml')) {
      setCutoutPortraitUrl(null);
      return;
    }
    void cutoutPetPortraitToTransparentDataUrl(rawUrl).then((processed) => {
      if (!cancelled) {
        setCutoutPortraitUrl(processed);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pet?.portraitDataUrl, pet?.speciesId]);

  useEffect(() => {
    if (species) {
      setPetSpeech(species.greetingLine);
      setLastHeardText('');
      setAnimation('idle');
      setChatHistory([]);
    } else {
      setPetSpeech(t('arena.hatchHint'));
    }
  }, [activeChild?.id, species?.speciesId]);

  useEffect(() => {
    return () => {
      if (animTimerRef.current) clearTimeout(animTimerRef.current);
      if (speechAnimTimerRef.current) clearTimeout(speechAnimTimerRef.current);
      if (autoSpeakVerifyTimerRef.current) clearTimeout(autoSpeakVerifyTimerRef.current);
      if (micSilenceTimerRef.current) clearTimeout(micSilenceTimerRef.current);
      for (const t of comboTimersRef.current) clearTimeout(t);
      recognitionRef.current?.stop();
      stopFallbackMicRef.current?.();
      stopPetVoiceEngine();
    };
  }, []);

  /** Speak any pet reply out loud automatically using the pet species' assigned kid voice. */
  const speakReplyOutLoud = useCallback(
    (speechText: string) => {
      const trimmedSpeech = speechText?.trim();
      if (!trimmedSpeech || !soundEnabled) return;

      let completed = false;
      const runSpeech = () => {
        setIsSpeakingAnimation(true);
        speakPetReply(trimmedSpeech, {
          speciesId: pet?.speciesId ?? 'cyber_pup',
          mode: voiceMode,
          persona: activePersona,
          kidGender: speciesKidVoiceGender,
          onMouthFrame: (openness) => setMouthOpenness(openness),
          onEnd: () => {
            completed = true;
            setIsSpeakingAnimation(false);
            setMouthOpenness(0);
          },
        });
      };

      runSpeech();

      // Secondary auto-speak verification: if browser speechSynthesis was still releasing
      // the microphone or previous queue at 0ms, re-trigger automatically at 550ms
      // so the child never has to tap the speaker button manually.
      if (autoSpeakVerifyTimerRef.current) clearTimeout(autoSpeakVerifyTimerRef.current);
      autoSpeakVerifyTimerRef.current = setTimeout(() => {
        if (completed) return;
        if (
          typeof window !== 'undefined' &&
          'speechSynthesis' in window &&
          !window.speechSynthesis.speaking &&
          !window.speechSynthesis.pending
        ) {
          runSpeech();
        }
      }, 550);

      if (speechAnimTimerRef.current) clearTimeout(speechAnimTimerRef.current);
      speechAnimTimerRef.current = setTimeout(() => {
        setIsSpeakingAnimation(false);
        setMouthOpenness(0);
      }, 6800);
    },
    [soundEnabled, pet?.speciesId, voiceMode, activePersona, speciesKidVoiceGender]
  );

  const joyScoreRef = useRef<number>(25);
  useEffect(() => {
    joyScoreRef.current = 25;
    setJoyScore(25);
  }, [activeChild?.id, pet?.id, species?.speciesId]);

  /** Play an animation + sound + speech on the 3D/2.5D stage right in front of the child. */
  const playStagePerformance = useCallback(
    (opts: {
      anim: PetAnimationType;
      sound: PetSoundCue;
      speech: string;
      particles: string[];
      durationMs?: number;
    }) => {
      setAnimation(opts.anim);
      setPetSpeech(opts.speech);
      setBurstParticles(opts.particles);
      setFxCue(cueFromParticles(opts.particles));

      if (soundEnabled) {
        const hasSpokenWords = Boolean(opts.speech && opts.speech.trim());
        if (hasSpokenWords) {
          // Speak the reply text automatically without opening a competing AudioContext fanfare
          // that could duck or block browser speechSynthesis output.
          speakReplyOutLoud(opts.speech);
          if (!isSpeechSynthesisSupported()) {
            playPetSynthesizedSound(opts.sound, true);
          }
        } else {
          playPetSynthesizedSound(opts.sound, false);
        }
      }

      if (animTimerRef.current) clearTimeout(animTimerRef.current);
      animTimerRef.current = setTimeout(() => {
        setAnimation('idle');
        setBurstParticles([]);
        setFxCue('ambient');
      }, opts.durationMs ?? 2600);
    },
    [soundEnabled, speakReplyOutLoud]
  );

  const triggerFiesta = useCallback(() => {
    if (!pet || !species) return;
    const petName = pet.customNickname?.trim() || species.name;
    burstSeqRef.current += 1;
    setBurstPoint({ x: 0.5, y: 0.45, seq: burstSeqRef.current, cue: 'fiesta' });
    setFxCue('fiesta');
    setAnimation('sparkle');
    setPetSpeech(t('arena.fiestaCheer', { name: petName }));
    if (soundEnabled) {
      playPetSynthesizedSound('stage_applause');
    }
    if (animTimerRef.current) clearTimeout(animTimerRef.current);
    animTimerRef.current = setTimeout(() => {
      setAnimation('idle');
      setFxCue('ambient');
      joyScoreRef.current = 20;
      setJoyScore(20);
    }, 2800);
  }, [pet, species, soundEnabled, t]);

  const bumpJoy = useCallback(
    (delta: number) => {
      const next = Math.min(100, joyScoreRef.current + delta);
      joyScoreRef.current = next;
      setJoyScore(next);
      if (next >= 100) {
        triggerFiesta();
      }
    },
    [triggerFiesta]
  );

  /** Direct tap on one of the 4 Pet Skills or Predefined Stage Moves (no scrolling required). */
  const handleActivateSkillButton = useCallback(
    (skillOrPrompt: string | PetSkillDefinition | PetStageActionDefinition) => {
      if (!pet || !species) return;
      const promptText =
        typeof skillOrPrompt === 'string' ? skillOrPrompt : skillOrPrompt.voicePrompt;
      const result = matchPetVoiceCommand(promptText, pet);

      const particles = result.matchedStageAction
        ? [...result.matchedStageAction.particles]
        : result.matchedSkill && result.isUnlocked
          ? [result.matchedSkill.emoji, species.emoji, '✨', '⭐']
          : !result.isUnlocked
            ? ['🔒', '⚡']
            : ['💖', '✨', species.emoji];

      playStagePerformance({
        anim: result.animation,
        sound: result.soundCue,
        speech: result.petReplyText,
        particles,
        durationMs: result.matchedStageAction?.durationMs ?? 2600,
      });
      if (result.isUnlocked) {
        bumpJoy(12);
      }
    },
    [pet, species, playStagePerformance, bumpJoy]
  );

  /** Kid talks WITH the pet -> AI generates an in-character conversational reply! */
  const handleTalkWithPetAi = useCallback(
    async (kidText: string) => {
      if (!pet || !species) return;
      const trimmed = kidText.trim();
      if (!trimmed) return;

      unlockSpeechSynthesisOnUserGesture();
      setLastHeardText(trimmed);
      setIsAiThinking(true);
      setAnimation('bounce');

      const reply = await generatePetAiReply({
        kidMessage: trimmed,
        pet,
        childNickname: activeChild?.localNickname || 'Hero',
        history: chatHistory,
        llmProvider,
      });

      setIsAiThinking(false);
      setChatHistory((prev) => [
        ...prev.slice(-6),
        { role: 'kid', text: trimmed },
        { role: 'pet', text: reply.replyText },
      ]);

      playStagePerformance({
        anim: reply.animation,
        sound: reply.soundCue,
        speech: reply.replyText,
        particles: ['💬', '✨', species.emoji, '💖'],
        durationMs: 2800,
      });
      bumpJoy(10);
    },
    [pet, species, activeChild?.localNickname, chatHistory, llmProvider, playStagePerformance, bumpJoy]
  );

  const handleFeedSnack = useCallback(() => {
    if (!pet || !species) return;
    playStagePerformance({
      anim: 'bounce',
      sound: 'snack_chomp',
      speech: `Yum! Crunchy star cookie! Thank you, ${activeChild.localNickname}! 😋🍪`,
      particles: ['🍪', '😋', '⭐', '💖'],
    });
    bumpJoy(14);
  }, [pet, species, activeChild?.localNickname, playStagePerformance, bumpJoy]);

  const handlePetCompanion = useCallback(() => {
    if (!pet || !species) return;
    playStagePerformance({
      anim: 'hug',
      sound: 'pet_purr',
      speech: `Purr-wiggle! Best cuddles ever, ${activeChild.localNickname}! 🥰💖`,
      particles: ['💖', '🥰', '✨', '🐾'],
    });
    bumpJoy(12);
  }, [pet, species, activeChild?.localNickname, playStagePerformance, bumpJoy]);

  const handleBoopPet = useCallback(() => {
    if (!pet || !species || !activeChild) return;
    burstSeqRef.current += 1;
    setBurstPoint({ x: 0.5, y: 0.45, seq: burstSeqRef.current, cue: 'heart' });
    playStagePerformance({
      anim: 'bounce',
      sound: 'high_five',
      speech: t('arena.boopGiggle', { name: activeChild.localNickname }),
      particles: ['💖', '✨', species.emoji],
      durationMs: 1800,
    });
    bumpJoy(8);
  }, [pet, species, activeChild, playStagePerformance, bumpJoy, t]);

  const handleRubPet = useCallback(
    (nx: number, ny: number) => {
      if (!pet || !species || !activeChild) return;
      burstSeqRef.current += 1;
      setBurstPoint({ x: nx, y: ny, seq: burstSeqRef.current, cue: 'heart' });
      const now = Date.now();
      if (now - rubAudioThrottleRef.current > 1400) {
        rubAudioThrottleRef.current = now;
        if (soundEnabled) {
          playPetSynthesizedSound('pet_purr', true);
        }
        setPetSpeech(t('arena.purrRub', { name: activeChild.localNickname }));
        setAnimation('hug');
        if (animTimerRef.current) clearTimeout(animTimerRef.current);
        animTimerRef.current = setTimeout(() => {
          setAnimation('idle');
        }, 1600);
      }
      bumpJoy(7);
    },
    [pet, species, activeChild, soundEnabled, bumpJoy, t]
  );

  const handleSnap3dToHubClick = useCallback(async () => {
    if (!onSnap3dToHub || !capture3dRef.current || isSnappingHub) return;
    setIsSnappingHub(true);
    try {
      const cap = await capture3dRef.current();
      if (cap) {
        await onSnap3dToHub(cap);
        burstSeqRef.current += 1;
        setBurstPoint({ x: 0.5, y: 0.45, seq: burstSeqRef.current, cue: 'sparkle' });
      }
    } finally {
      setIsSnappingHub(false);
    }
  }, [onSnap3dToHub, isSnappingHub]);

  const handlePickAccessory = useCallback(
    (nextId: PetAccessoryId) => {
      setSelectedAccessory(nextId);
      onSelectAccessory?.(nextId);
      burstSeqRef.current += 1;
      setBurstPoint({ x: 0.5, y: 0.36, seq: burstSeqRef.current, cue: 'sparkle' });
      if (soundEnabled) {
        playPetSynthesizedSound('skill_basic', true);
      }
      bumpJoy(4);
    },
    [onSelectAccessory, soundEnabled, bumpJoy]
  );

  const handlePlayComboRoutine = useCallback(() => {
    if (!pet || !species) return;
    for (const t of comboTimersRef.current) clearTimeout(t);
    comboTimersRef.current = [];

    if (isPlayingCombo) {
      setIsPlayingCombo(false);
      setAnimation('idle');
      setBurstParticles([]);
      return;
    }

    setIsPlayingCombo(true);
    const sequence = [
      UNIVERSAL_STAGE_ACTIONS[0], // Sing
      UNIVERSAL_STAGE_ACTIONS[1], // Flip
      UNIVERSAL_STAGE_ACTIONS[2], // Clap
      UNIVERSAL_STAGE_ACTIONS[5], // Bow
    ];

    sequence.forEach((act, idx) => {
      const t = setTimeout(() => {
        handleActivateSkillButton(act);
      }, idx * 2100);
      comboTimersRef.current.push(t);
    });

    const endT = setTimeout(() => {
      setIsPlayingCombo(false);
    }, sequence.length * 2100 + 300);
    comboTimersRef.current.push(endT);
  }, [pet, species, isPlayingCombo, handleActivateSkillButton]);

  /** Spoken or typed words: a named skill performs it, anything else is chat. */
  const handleKidUtterance = (text: string) => {
    if (routeKidUtterance(text, pet) === 'command') {
      setLastHeardText(text);
      handleActivateSkillButton(text);
      return;
    }
    void handleTalkWithPetAi(text);
  };
  const handleKidUtteranceRef = useRef(handleKidUtterance);
  handleKidUtteranceRef.current = handleKidUtterance;

  /**
   * Universal Web Audio + AI microphone capture fallback when browser SpeechRecognition
   * is missing or fails with 'network' / 'service-not-allowed' (Edge, Brave, Firefox, WebViews).
   */
  const startWebAudioVoiceCapture = useCallback(
    async (dispatchTranscriptOnce: (text: string) => void) => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setIsListening(false);
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setIsListening(true);
        setPetSpeech(t('arena.listeningSpeak', { name: activeChild?.localNickname || 'Hero' }));

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) {
          stream.getTracks().forEach((t) => t.stop());
          setIsListening(false);
          return;
        }

        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        const chunks: Float32Array[] = [];
        let heardVoice = false;
        let lastVoiceAt = Date.now();
        const startedAt = Date.now();
        let finished = false;

        const finishCapture = async () => {
          if (finished) return;
          finished = true;
          stopFallbackMicRef.current = null;
          try {
            processor.disconnect();
            source.disconnect();
          } catch {
            // Ignore
          }
          stream.getTracks().forEach((t) => t.stop());
          const sampleRate = ctx.sampleRate || 16000;
          void ctx.close().catch(() => {});
          setIsListening(false);

          const totalSamples = chunks.reduce((acc, c) => acc + c.length, 0);
          if (totalSamples === 0) return;

          const merged = new Float32Array(totalSamples);
          let offset = 0;
          for (const c of chunks) {
            merged.set(c, offset);
            offset += c.length;
          }

          setIsAiThinking(true);
          const wavBase64 = encodePcmToWavBase64(merged, sampleRate);
          const spokenText = await transcribeKidVoiceWavBase64(
            wavBase64,
            activeChild?.localNickname || 'Hero'
          );
          setIsAiThinking(false);
          if (spokenText) {
            capturedMicTranscriptRef.current = spokenText;
            setLastHeardText(spokenText);
            dispatchTranscriptOnce(spokenText);
          }
        };

        stopFallbackMicRef.current = () => {
          void finishCapture();
        };

        processor.onaudioprocess = (e) => {
          if (finished) return;
          const input = e.inputBuffer.getChannelData(0);
          const copy = new Float32Array(input.length);
          copy.set(input);
          chunks.push(copy);

          let sumSq = 0;
          for (let i = 0; i < input.length; i++) {
            sumSq += input[i] * input[i];
          }
          const rms = Math.sqrt(sumSq / Math.max(1, input.length));
          const now = Date.now();
          if (rms > 0.015) {
            heardVoice = true;
            lastVoiceAt = now;
          }

          const elapsed = now - startedAt;
          if ((heardVoice && now - lastVoiceAt > 950 && elapsed > 900) || elapsed > 4200) {
            void finishCapture();
          }
        };

        source.connect(processor);
        // Keep the graph pulling audio without playing the mic back through the speaker.
        const mute = ctx.createGain();
        mute.gain.value = 0;
        processor.connect(mute);
        mute.connect(ctx.destination);
      } catch {
        setIsListening(false);
      }
    },
    [activeChild?.localNickname]
  );

  const handleToggleMic = useCallback(() => {
    if (!pet) return;
    unlockSpeechSynthesisOnUserGesture();
    if (isListening) {
      if (micSilenceTimerRef.current) {
        clearTimeout(micSilenceTimerRef.current);
        micSilenceTimerRef.current = null;
      }
      if (stopFallbackMicRef.current) {
        stopFallbackMicRef.current();
        return;
      }
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore
      }
      setIsListening(false);
      // If the child spoke and then tapped the button to finish, dispatch what was captured!
      const pendingText = (capturedMicTranscriptRef.current || customVoiceInput).trim();
      if (pendingText && !dispatchedMicReplyRef.current) {
        dispatchedMicReplyRef.current = true;
        setCustomVoiceInput('');
        setTimeout(() => {
          handleKidUtteranceRef.current(pendingText);
        }, 140);
      }
      return;
    }

    stopPetVoiceEngine();
    capturedMicTranscriptRef.current = '';
    dispatchedMicReplyRef.current = false;

    const dispatchTranscriptOnce = (text: string) => {
      const cleanText = text.trim();
      if (dispatchedMicReplyRef.current || !cleanText) return;
      dispatchedMicReplyRef.current = true;
      setCustomVoiceInput('');
      handleKidUtteranceRef.current(cleanText);
    };

    const SpeechRecCtor =
      typeof window !== 'undefined'
        ? ((window as unknown as { SpeechRecognition?: new () => SpeechRecognitionInstance })
            .SpeechRecognition ??
          (
            window as unknown as {
              webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
            }
          ).webkitSpeechRecognition)
        : undefined;

    if (!SpeechRecCtor) {
      void startWebAudioVoiceCapture(dispatchTranscriptOnce);
      return;
    }

    try {
      const rec = new SpeechRecCtor();
      rec.lang = speechRecognitionLang(locale);
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;
      setIsListening(true);
      setPetSpeech(t('arena.listeningTell', { name: activeChild.localNickname }));

      rec.onresult = (event) => {
        let combined = '';
        let hasExplicitFinal = false;
        let hasImplicitTestFinal = false;
        const resultsList = event.results;
        if (resultsList) {
          for (let i = 0; i < resultsList.length; i++) {
            const item = resultsList[i];
            const piece = item?.[0]?.transcript ?? '';
            if (piece) combined += ` ${piece}`;
            const isFinalFlag = (item as unknown as { isFinal?: boolean })?.isFinal;
            if (isFinalFlag === true) {
              hasExplicitFinal = true;
            } else if (isFinalFlag === undefined) {
              hasImplicitTestFinal = true;
            }
          }
        }
        const transcript = combined.trim();
        if (transcript) {
          capturedMicTranscriptRef.current = transcript;
          setLastHeardText(transcript);
          setCustomVoiceInput(transcript);
        }

        if (micSilenceTimerRef.current) {
          clearTimeout(micSilenceTimerRef.current);
          micSilenceTimerRef.current = null;
        }

        if (hasImplicitTestFinal && transcript) {
          setIsListening(false);
          try {
            rec.stop();
          } catch {
            // Ignore
          }
          setTimeout(() => {
            dispatchTranscriptOnce(transcript);
          }, 150);
          return;
        }

        if (transcript) {
          const waitMs = hasExplicitFinal ? 550 : 1100;
          micSilenceTimerRef.current = setTimeout(() => {
            setIsListening(false);
            try {
              rec.stop();
            } catch {
              // Ignore
            }
            setTimeout(() => {
              dispatchTranscriptOnce(capturedMicTranscriptRef.current || transcript);
            }, 150);
          }, waitMs);
        }
      };

      rec.onerror = (errEvent) => {
        if (micSilenceTimerRef.current) {
          clearTimeout(micSilenceTimerRef.current);
          micSilenceTimerRef.current = null;
        }
        const errCode = errEvent?.error || '';
        const partial = capturedMicTranscriptRef.current.trim();
        if (partial && !dispatchedMicReplyRef.current) {
          setIsListening(false);
          setTimeout(() => {
            dispatchTranscriptOnce(partial);
          }, 150);
          return;
        }
        // In Edge, Brave, Firefox, or WebViews without Google Speech keys, SpeechRecognition
        // throws 'network' or 'service-not-allowed'. Seamlessly switch to Web Audio + AI voice capture!
        if (errCode === 'network' || errCode === 'service-not-allowed' || errCode === 'not-allowed') {
          void startWebAudioVoiceCapture(dispatchTranscriptOnce);
          return;
        }
        setIsListening(false);
      };

      rec.onend = () => {
        if (stopFallbackMicRef.current) return;
        setIsListening(false);
        const finalCaptured = capturedMicTranscriptRef.current.trim();
        if (finalCaptured && !dispatchedMicReplyRef.current) {
          setTimeout(() => {
            dispatchTranscriptOnce(finalCaptured);
          }, 120);
        }
      };
      rec.start();
    } catch {
      void startWebAudioVoiceCapture(dispatchTranscriptOnce);
    }
  }, [isListening, pet, activeChild?.localNickname, customVoiceInput, startWebAudioVoiceCapture]);

  const collection = React.useMemo(() => {
    if (!activeChild) return [];
    const list =
      activeChild.petCollection ?? (activeChild.petCompanion ? [activeChild.petCompanion] : []);
    const map = new Map<string, typeof list[0]>();
    for (const p of list) {
      if (p && isAiQuestPet(p)) {
        const key = p.id || p.speciesId;
        if (key) map.set(key, p);
      }
    }
    if (activeChild.petCompanion && isAiQuestPet(activeChild.petCompanion)) {
      const activeKey = activeChild.petCompanion.id || activeChild.petCompanion.speciesId;
      if (activeKey && !map.has(activeKey)) {
        map.set(activeKey, activeChild.petCompanion);
      }
    }
    return Array.from(map.values());
  }, [activeChild]);

  if (!activeChild) return null;

  const isDay = themeMode === 'day';

  const getAnimClassName = (): string => {
    switch (animation) {
      case 'sing':
        return 'pet-anim-sing';
      case 'flip':
        return 'pet-anim-flip';
      case 'clap':
        return 'pet-anim-clap';
      case 'dance':
        return 'pet-anim-dance';
      case 'spin':
        return 'pet-anim-spin';
      case 'bounce':
        return 'pet-anim-bounce';
      case 'zoom':
        return 'pet-anim-zoom';
      case 'sparkle':
        return 'pet-anim-sparkle';
      case 'hug':
        return 'pet-anim-hug';
      case 'bow':
        return 'pet-anim-bow';
      case 'idle':
      default:
        return 'pet-anim-idle';
    }
  };

  const resolvedPortraitSrc =
    cutoutPortraitUrl || pet?.portraitDataUrl || (pet ? getPet25dDefaultArtwork(pet.speciesId) : '');

  const actionTileClass = (active: boolean) =>
    `min-h-12 rounded-2xl border-2 flex flex-col items-center justify-center gap-0.5 px-1 py-1.5 cursor-pointer transition-all active:translate-y-0.5 ${
      active
        ? 'bg-[#FBBF24] text-slate-950 border-amber-200 shadow-[0_3px_0_#B45309] scale-[1.03]'
        : isDay
          ? 'bg-white border-[#DCE8F5] text-slate-800 shadow-[0_4px_0_#CBD5E1] hover:bg-sky-50'
          : 'bg-[#222E4D] border-[#354670] text-slate-100 shadow-[0_4px_0_#070B17] hover:bg-[#2A3960]'
    }`;

  return (
    <section
      data-testid="pet-companion-arena"
      data-theme-mode={themeMode}
      className={`relative overflow-hidden rounded-[2rem] transition-all duration-300 ring-[3px] ${
        isDay
          ? 'text-slate-900 ring-white/90 shadow-[0_18px_40px_rgba(14,116,144,0.18)]'
          : 'text-slate-50 ring-[#FBBF24]/40 shadow-[0_22px_50px_rgba(7,11,23,0.65)]'
      }`}
      style={{
        background: isDay
          ? 'linear-gradient(175deg, #CBEBFF 0%, #E6F4FE 48%, #FFF8EB 100%)'
          : species
            ? `linear-gradient(165deg, #0F172E 0%, #162035 50%, ${species.accentColor || '#38BDF8'}44 100%)`
            : 'linear-gradient(165deg, #0F172E 0%, #162035 55%, #1E294D 100%)',
      }}
    >
      <div className="relative z-10 p-3 sm:p-4 space-y-3">
        {/* Empty: Mystery egg — invite kids to hatch via quests */}
        {!pet || !species ? (
          <div
            data-testid="pet-mystery-egg-banner"
            className={`relative rounded-[1.75rem] p-6 sm:p-8 text-center border-2 overflow-hidden ${
              isDay
                ? 'bg-white/90 border-[#DCE8F5] shadow-[0_8px_0_#CBD5E1]'
                : 'bg-[#1A243F]/90 border-[#354670] shadow-[0_8px_0_#070B17]'
            }`}
          >
            <div className="relative z-10 max-w-md mx-auto space-y-3.5">
              <div
                className="inline-block relative cursor-pointer active:scale-95 transition-transform"
                onClick={() => {
                  playPetSynthesizedSound('egg_knock');
                  setBurstParticles(['🥚', '✨', '⭐']);
                  setFxCue('hatch');
                  if (animTimerRef.current) clearTimeout(animTimerRef.current);
                  animTimerRef.current = setTimeout(() => {
                    setBurstParticles([]);
                    setFxCue('ambient');
                  }, 1400);
                }}
                title={t('arena.tapEgg')}
              >
                <div className="animate-bounce" style={{ animationDuration: '2.2s' }}>
                  <MysteryEggArt className="w-28 h-36 mx-auto drop-shadow-lg" />
                </div>
              </div>

              <p
                className={`text-[11px] font-black uppercase tracking-[0.18em] ${
                  isDay ? 'text-amber-700' : 'text-[#FBBF24]'
                }`}
              >
                {t('arena.readyToHatch')}
              </p>
              <h3
                className={`text-xl sm:text-2xl font-black tracking-tight ${
                  isDay ? 'text-slate-900' : 'text-white'
                }`}
              >
                {t('arena.emptyTitle', { name: activeChild.localNickname })}
              </h3>
              <p
                className={`text-sm font-semibold leading-snug ${
                  isDay ? 'text-slate-600' : 'text-slate-300'
                }`}
              >
                {t('arena.emptyBody')}
              </p>

              {onStartFirstQuest && (
                <button
                  type="button"
                  onClick={onStartFirstQuest}
                  className="inline-flex items-center gap-2 min-h-12 px-6 rounded-2xl bg-[#FBBF24] hover:bg-amber-300 text-slate-950 font-black text-sm shadow-[0_6px_0_#B45309] active:translate-y-0.5 active:shadow-[0_3px_0_#B45309] transition-all cursor-pointer"
                >
                  <span>{t('arena.goToQuests')}</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        ) : (
          /* Play loop: interactive 3D diorama → touch care → skills → 2.5D hub sync */
          <div className="max-w-xl mx-auto space-y-2.5">
            {/* Buddy shelf: avatar circles + sound (hide technical IDs from kids) */}
            <div
              data-testid="pet-quick-switch-shelf"
              className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-[1.35rem] border-2 ${
                isDay
                  ? 'bg-white/90 border-[#DCE8F5] shadow-[0_4px_0_#CBD5E1]'
                  : 'bg-[#162038]/90 border-[#354670] shadow-[0_4px_0_#070B17]'
              }`}
            >
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-0.5">
                <span className="sr-only">
                  {activeChild.localNickname}&apos;s Pet Pack ({collection.length}):
                </span>
                {collection.map((ownedPet) => {
                  const s = getPetSpecies(ownedPet.speciesId);
                  const petKey = ownedPet.id || ownedPet.speciesId;
                  const isCurrent =
                    pet?.id && ownedPet.id
                      ? ownedPet.id === pet.id
                      : ownedPet.speciesId === pet.speciesId;
                  return (
                    <button
                      key={petKey}
                      type="button"
                      data-testid={`pet-pack-pill-${ownedPet.speciesId}`}
                      data-pet-id={petKey}
                      onClick={() => onSwitchActivePet?.(activeChild.id, petKey)}
                      title={isCurrent ? t('arena.activeOnHub', { name: s.name }) : s.name}
                      className={`inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full text-xs font-black transition-all shrink-0 active:scale-95 cursor-pointer ${
                        isCurrent
                          ? 'bg-[#FBBF24] text-slate-950 shadow-[0_4px_0_#B45309]'
                          : isDay
                            ? 'bg-sky-50 hover:bg-sky-100 text-slate-800 border border-[#DCE8F5]'
                            : 'bg-white/10 hover:bg-white/20 text-white'
                      }`}
                    >
                      <span
                        className="w-8 h-8 rounded-full flex items-center justify-center text-base leading-none ring-2 ring-white/50 overflow-hidden shrink-0"
                        style={{ background: s.bgGradient }}
                      >
                        {ownedPet.portraitDataUrl ? (
                          <img
                            src={ownedPet.portraitDataUrl}
                            alt=""
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span aria-hidden>{s.emoji}</span>
                        )}
                      </span>
                      <span className={isCurrent ? '' : 'hidden sm:inline'}>{s.name}</span>
                      {ownedPet.id && (
                        <span className="sr-only">
                          #{ownedPet.id.length > 8 ? ownedPet.id.slice(-4) : ownedPet.id}
                        </span>
                      )}
                      {isCurrent && (
                        <span className="sr-only">Active on Hub &amp; Quests</span>
                      )}
                    </button>
                  );
                })}

                {onOpenPetPack && (
                  <button
                    type="button"
                    data-testid="pet-pack-shelf-open-button"
                    onClick={() => onOpenPetPack()}
                    title={t('arena.openPetPack')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-black shrink-0 active:scale-95 cursor-pointer ${
                      isDay
                        ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                        : 'bg-[#FBBF24]/20 hover:bg-[#FBBF24]/30 text-[#FDE68A] ring-1 ring-[#FBBF24]/40'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('arena.petPack')}</span>
                    <span className="sr-only">Open Pet Pack</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {childrenList.length > 1 &&
                  onSelectChild &&
                  childrenList.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`pet-arena-child-${c.id}`}
                      onClick={() => onSelectChild(c.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black cursor-pointer ${
                        c.id === activeChild.id
                          ? 'bg-[#34D399] text-slate-950 shadow-[0_3px_0_#047857]'
                          : isDay
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-white/10 text-white/80'
                      }`}
                    >
                      {c.localNickname}
                    </button>
                  ))}

                <button
                  type="button"
                  onClick={() => setSoundEnabled((prev) => !prev)}
                  title={soundEnabled ? t('arena.mute') : t('arena.unmute')}
                  className={`p-2 rounded-xl active:scale-95 cursor-pointer ${
                    isDay
                      ? 'bg-sky-50 hover:bg-sky-100 text-slate-800'
                      : 'bg-white/10 hover:bg-white/20 text-white'
                  }`}
                >
                  {soundEnabled ? (
                    <Volume2 className={`w-4 h-4 ${isDay ? 'text-amber-600' : 'text-[#FBBF24]'}`} />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {soundEnabled && (
                  <button
                    type="button"
                    data-testid="pet-voice-mode-toggle"
                    data-voice-mode={voiceMode}
                    onClick={() =>
                      setVoiceMode((prev) =>
                        prev === 'hybrid'
                          ? 'animalese'
                          : prev === 'animalese'
                            ? 'speech'
                            : 'hybrid'
                      )
                    }
                    title={
                      voiceMode === 'hybrid'
                        ? 'Voice Mode: Hybrid (Cute Pet Chirp + Real Speech)'
                        : voiceMode === 'animalese'
                          ? 'Voice Mode: Cute Creature Animalese'
                          : 'Voice Mode: Natural Human Voice'
                    }
                    className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black active:scale-95 cursor-pointer ${
                      isDay
                        ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300'
                        : 'bg-[#FBBF24]/20 hover:bg-[#FBBF24]/30 ring-1 ring-[#FBBF24]/40 text-[#FDE68A]'
                    }`}
                  >
                    {voiceMode === 'hybrid'
                      ? 'Chirp+Talk'
                      : voiceMode === 'animalese'
                        ? 'Chirp'
                        : 'Talk'}
                  </button>
                )}
              </div>
            </div>

            {/* Hero 3D Stage Card */}
            <div
              className={`relative rounded-[1.85rem] p-3 sm:p-4 border-2 overflow-hidden flex flex-col items-center gap-2.5 ${
                isDay
                  ? 'bg-white/90 border-[#DCE8F5] shadow-[0_8px_0_#CBD5E1]'
                  : 'bg-[#1A243F]/95 border-[#354670] shadow-[0_8px_0_#070B17]'
              }`}
            >
              {/* Name + Level + Happy Hearts HUD */}
              <div className="w-full flex items-center justify-between gap-2 z-20 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <h3
                    className={`text-base sm:text-lg font-black truncate ${
                      isDay ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {pet.customNickname || species.title}
                  </h3>
                  <span
                    data-testid="pet-category-badge"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FBBF24] text-[11px] font-black text-slate-950 shrink-0 tabular-nums shadow-[0_3px_0_#B45309]"
                  >
                    <Flame className="w-3 h-3" />
                    <span>Lv.{pet.questsCompletedWithPet}</span>
                  </span>
                  {pet.id && (
                    <span
                      data-testid="pet-unique-id-badge"
                      className="sr-only"
                      title={`Pet ID: ${pet.id}`}
                    >
                      #{pet.id.length > 8 ? pet.id.slice(-6) : pet.id}
                    </span>
                  )}
                </div>

                {/* Action Pills: Showtime + Make 3D / Snap 2.5D to Hub + Glow Up */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <span data-testid="pet-combo-routine-studio">
                    <button
                      type="button"
                      data-testid="pet-combo-play-btn"
                      onClick={handlePlayComboRoutine}
                      title={t('arena.showtimeTitle')}
                      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-black active:scale-95 transition-all cursor-pointer ${
                        isPlayingCombo
                          ? 'bg-rose-500 text-white animate-pulse shadow-[0_3px_0_#9f1239]'
                          : 'bg-[#34D399] text-slate-950 shadow-[0_3px_0_#047857] hover:brightness-105'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>{isPlayingCombo ? t('arena.stop') : t('arena.showtime')}</span>
                    </button>
                  </span>

                  {pet.model3dStatus === 'generating' ? (
                    <span
                      data-testid="pet-3d-crafting-badge"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-black animate-pulse ${
                        isDay
                          ? 'bg-sky-100 text-sky-900 border border-sky-300'
                          : 'bg-[#38BDF8]/25 text-sky-200 ring-1 ring-[#38BDF8]/50'
                      }`}
                    >
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>{t('arena.crafting3d', { n: pet.model3dProgress ?? 10 })}</span>
                    </span>
                  ) : effectiveModel3dUrl && onSnap3dToHub ? (
                    <button
                      type="button"
                      data-testid="pet-snap-hub-btn"
                      disabled={isSnappingHub}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleSnap3dToHubClick();
                      }}
                      title={t('arena.snapToHubTitle')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-black active:scale-95 cursor-pointer ${
                        isDay
                          ? 'bg-sky-500 text-white shadow-[0_3px_0_#0369A1] hover:bg-sky-400'
                          : 'bg-[#38BDF8] text-slate-950 shadow-[0_3px_0_#0369A1] hover:brightness-110'
                      }`}
                    >
                      <SnapHubCameraIcon className="w-3.5 h-3.5" />
                      <span>{isSnappingHub ? t('arena.snappingHub') : t('arena.snapToHub')}</span>
                    </button>
                  ) : onCraft3dPet && canCraft3d ? (
                    <button
                      type="button"
                      data-testid="pet-craft-3d-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onCraft3dPet();
                      }}
                      title={t('arena.make3dTitle')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-black active:scale-95 cursor-pointer ${
                        isDay
                          ? 'bg-sky-500 text-white shadow-[0_3px_0_#0369A1] hover:bg-sky-400'
                          : 'bg-[#38BDF8] text-slate-950 shadow-[0_3px_0_#0369A1] hover:brightness-110'
                      }`}
                    >
                      <Cube3dIcon className="w-3.5 h-3.5" />
                      <span>{t('arena.make3d')}</span>
                    </button>
                  ) : null}

                  {pet.portraitStatus === 'generating' ? (
                    <span
                      data-testid="pet-crafting-badge"
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-black animate-pulse ${
                        isDay ? 'bg-amber-100 text-amber-900' : 'bg-[#FBBF24]/25 text-[#FDE68A]'
                      }`}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Glow…</span>
                      <span className="sr-only">2.5D...</span>
                    </span>
                  ) : onGenerateAiPortrait ? (
                    <button
                      type="button"
                      data-testid="pet-recraft-ai-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onGenerateAiPortrait(pet.speciesId);
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[10px] font-bold active:scale-95 cursor-pointer ${
                        isDay
                          ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                          : 'bg-white/12 hover:bg-white/20 ring-1 ring-white/20 text-white'
                      }`}
                      title={t('arena.glowUpTitle')}
                    >
                      <Sparkles className="w-3 h-3 text-[#F59E0B]" />
                      <span>{t('arena.glowUp')}</span>
                      <span className="sr-only">2.5D Art</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Happy Hearts Meter — positive interactive play reward bar */}
              <div
                data-testid="pet-joy-meter"
                role="progressbar"
                aria-label={t('arena.happyHearts')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={joyScore}
                className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-full border ${
                  isDay
                    ? 'bg-rose-50/90 border-rose-200'
                    : 'bg-[#162038] border-[#354670]'
                }`}
              >
                <Heart className="w-4 h-4 text-rose-500 fill-rose-500 shrink-0" />
                <div
                  className={`flex-1 h-2.5 rounded-full overflow-hidden ${
                    isDay ? 'bg-rose-100' : 'bg-black/35'
                  }`}
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#FB7185] via-[#FBBF24] to-[#34D399] transition-all duration-300"
                    style={{ width: `${joyScore}%` }}
                  />
                </div>
                <span
                  className={`text-[11px] font-black tabular-nums shrink-0 ${
                    isDay ? 'text-rose-700' : 'text-rose-200'
                  }`}
                >
                  {joyScore}%
                </span>
              </div>

              {/* Full-Bleed 3D Toybox Diorama Viewport */}
              <div
                className={`relative w-full h-64 sm:h-72 rounded-[1.5rem] overflow-hidden border-2 ${
                  isDay
                    ? 'border-[#BAE6FD] bg-gradient-to-b from-[#BAE6FD] via-[#E0F2FE] to-[#C6F0D8]'
                    : 'border-[#354670] bg-gradient-to-b from-[#0F172E] via-[#182240] to-[#131B34]'
                }`}
              >
                {burstParticles.length > 0 && (
                  <span className="sr-only">Pet stage effect: {fxCue}</span>
                )}

                <Pet3dWorldStage
                  portraitSrc={resolvedPortraitSrc}
                  model3dUrl={effectiveModel3dUrl}
                  accessoryId={selectedAccessory}
                  altText={pet.customNickname || species.title}
                  speciesEmoji={species.emoji}
                  speciesAccent={species.accentColor}
                  themeMode={themeMode}
                  animation={animation}
                  animClassName={getAnimClassName()}
                  mouthOpenness={mouthOpenness}
                  reducedMotion={reducedMotion}
                  onBoopPet={handleBoopPet}
                  onRubPet={handleRubPet}
                  onSnapshotReady={(fn) => {
                    capture3dRef.current = fn;
                  }}
                />

                <div className="absolute inset-0 pointer-events-none z-20">
                  <PetArenaPixelCanvas
                    cue={fxCue}
                    themeMode={themeMode}
                    burstPoint={burstPoint}
                    accent={species.accentColor || '#38BDF8'}
                    reducedMotion={reducedMotion}
                    className="w-full h-full"
                  />
                </div>

                {animation === 'sing' && (
                  <div
                    data-testid="pet-stage-sing-mic-prop"
                    className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 z-30 px-2.5 py-0.5 rounded-full bg-slate-950/90 border border-amber-300 flex items-end gap-1"
                  >
                    <Music className="w-3 h-3 text-amber-300 animate-bounce" />
                    {[10, 16, 12, 18, 13].map((h, i) => (
                      <span
                        key={i}
                        className="w-1 bg-amber-300 rounded-full animate-pulse"
                        style={{ height: `${h}px` }}
                      />
                    ))}
                  </div>
                )}

                {/* Subtle bottom play hint + Hub 2.5D mode indicator */}
                <div className="pointer-events-none absolute bottom-2 inset-x-2 flex items-center justify-between gap-2 z-20">
                  <span
                    className={`px-2.5 py-1 rounded-full text-[10px] font-black backdrop-blur-sm ${
                      isDay
                        ? 'bg-white/85 text-slate-700 shadow-sm'
                        : 'bg-slate-950/75 text-amber-200 border border-white/10'
                    }`}
                  >
                    {t('arena.rubToPetHint')}
                  </span>
                  <span
                    className={`px-2 py-1 rounded-full text-[10px] font-black backdrop-blur-sm ${
                      isDay
                        ? 'bg-white/85 text-sky-800 shadow-sm'
                        : 'bg-slate-950/75 text-sky-300 border border-white/10'
                    }`}
                  >
                    {effectiveModel3dUrl
                      ? catalogEntry && !pet.model3dUrl
                        ? `${t('arena.catalog3dBadge')} → Hub`
                        : '3D → 2.5D Hub'
                      : '2.5D'}
                  </span>
                </div>
              </div>

              {/* Modular 3D Dress-Up Bar ($0 AI cost — captured in Snap 2.5D Hub plate) */}
              <div
                data-testid="pet-accessory-bar"
                className={`w-full flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border overflow-x-auto scrollbar-none ${
                  isDay
                    ? 'bg-sky-50/85 border-sky-200'
                    : 'bg-[#121A30] border-[#2C3A63]'
                }`}
              >
                <span
                  className={`text-[10px] font-black uppercase tracking-wider shrink-0 px-1 ${
                    isDay ? 'text-sky-800' : 'text-sky-300'
                  }`}
                >
                  {t('arena.dressUp')}
                </span>
                {PET_3D_ACCESSORIES.map((acc) => {
                  const active = selectedAccessory === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      data-testid={`pet-accessory-btn-${acc.id}`}
                      aria-pressed={active}
                      onClick={() => handlePickAccessory(acc.id)}
                      className={`inline-flex items-center gap-1 min-h-8 px-2.5 rounded-xl text-[11px] font-black shrink-0 transition-all cursor-pointer active:scale-95 ${
                        active
                          ? 'bg-[#FBBF24] text-slate-950 shadow-[0_3px_0_#B45309]'
                          : isDay
                            ? 'bg-white text-slate-700 hover:bg-sky-100 border border-slate-200'
                            : 'bg-white/10 text-white/80 hover:bg-white/20'
                      }`}
                    >
                      <AccessoryBadgeIcon accessoryId={acc.id} className="w-4 h-4 shrink-0" />
                      <span>{t(acc.labelKey)}</span>
                    </button>
                  );
                })}
              </div>

              {/* Comic speech bubble */}
              <div
                data-testid="pet-speech-bubble"
                onClick={() => {
                  if (petSpeech && soundEnabled) {
                    speakReplyOutLoud(petSpeech);
                  }
                }}
                className={`relative w-full px-4 py-2.5 rounded-[1.25rem] cursor-pointer select-none flex items-center justify-between gap-2 border-2 ${
                  isDay
                    ? 'bg-white text-slate-900 border-[#38BDF8]/50 shadow-[0_6px_0_#BAE6FD]'
                    : 'bg-[#222E4D] text-slate-50 border-[#38BDF8]/40 shadow-[0_6px_0_#070B17]'
                }`}
                title={t('arena.tapToHear')}
              >
                <div
                  aria-hidden
                  className={`absolute -top-2 left-1/2 -translate-x-1/2 w-3 h-3 rotate-45 border-l-2 border-t-2 ${
                    isDay
                      ? 'bg-white border-[#38BDF8]/50'
                      : 'bg-[#222E4D] border-[#38BDF8]/40'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  {lastHeardText && (
                    <div
                      className={`text-[10px] font-extrabold truncate ${
                        isDay ? 'text-[#0369A1]' : 'text-sky-300'
                      }`}
                    >
                      {t('arena.youSaid', { text: lastHeardText })}
                    </div>
                  )}
                  <p
                    className={`text-sm font-black leading-snug line-clamp-2 ${
                      isDay ? 'text-slate-900' : 'text-white'
                    }`}
                  >
                    {isAiThinking ? t('arena.thinking') : `“${petSpeech}”`}
                  </p>
                </div>

                {soundEnabled && (
                  <div className={`shrink-0 ${isDay ? 'text-[#0369A1]' : 'text-sky-300'}`}>
                    {isSpeakingAnimation ? (
                      <div className="flex items-end gap-0.5 h-3.5">
                        <span
                          className="w-1 bg-current rounded-full animate-bounce"
                          style={{ height: '100%' }}
                        />
                        <span
                          className="w-1 bg-current rounded-full animate-bounce"
                          style={{ height: '70%', animationDelay: '120ms' }}
                        />
                        <span
                          className="w-1 bg-current rounded-full animate-bounce"
                          style={{ height: '90%', animationDelay: '240ms' }}
                        />
                      </div>
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </div>
                )}
              </div>

              {/* Clean Care & Stage Action Strip (Custom Kawaii Clay SVG Icons) */}
              <div
                data-testid="pet-predefined-action-pad"
                className="w-full grid grid-cols-6 gap-1.5"
              >
                <button
                  type="button"
                  data-testid="pet-action-snack"
                  onClick={handleFeedSnack}
                  title={t('arena.treat')}
                  className={actionTileClass(false)}
                >
                  <TreatCookieIcon className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  data-testid="pet-action-pet"
                  onClick={handlePetCompanion}
                  title={t('arena.cuddle')}
                  className={actionTileClass(animation === 'hug')}
                >
                  <HeartCuddleIcon className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  data-testid="pet-stage-action-stage_sing"
                  onClick={() => handleActivateSkillButton(UNIVERSAL_STAGE_ACTIONS[0])}
                  title={t('arena.sing')}
                  className={actionTileClass(animation === 'sing')}
                >
                  <MicSingIcon className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  data-testid="pet-stage-action-stage_flip"
                  onClick={() => handleActivateSkillButton(UNIVERSAL_STAGE_ACTIONS[1])}
                  title={t('arena.flip')}
                  className={actionTileClass(animation === 'flip')}
                >
                  <FlipStarIcon className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  data-testid="pet-stage-action-stage_clap"
                  onClick={() => handleActivateSkillButton(UNIVERSAL_STAGE_ACTIONS[2])}
                  title={t('arena.clap')}
                  className={actionTileClass(animation === 'clap')}
                >
                  <ClapSparkIcon className="w-7 h-7" />
                </button>
                <button
                  type="button"
                  data-testid="pet-stage-action-stage_bow"
                  onClick={() => handleActivateSkillButton(UNIVERSAL_STAGE_ACTIONS[5])}
                  title={t('arena.bow')}
                  className={actionTileClass(animation === 'bow')}
                >
                  <RoyalBowIcon className="w-7 h-7" />
                </button>
              </div>

              {/* Big claymorphic skill pads — the main game verbs */}
              <div
                data-testid="pet-skills-grid"
                className="w-full grid grid-cols-4 gap-2"
              >
                {species.basicSkills.map((skill) => {
                  const unlocked = pet.unlockedBasicSkillIds.includes(skill.id);
                  return (
                    <button
                      key={skill.id}
                      type="button"
                      data-testid={`pet-skill-btn-${skill.id}`}
                      data-unlocked={unlocked ? 'true' : 'false'}
                      onClick={() => handleActivateSkillButton(skill)}
                      title={skill.name}
                      className={`relative min-h-[4.75rem] p-2 rounded-[1.25rem] transition-all active:translate-y-0.5 flex flex-col items-center justify-center text-center gap-1 cursor-pointer ${
                        unlocked
                          ? 'bg-white text-slate-950 shadow-[0_6px_0_#B45309] ring-2 ring-[#FBBF24]'
                          : isDay
                            ? 'bg-slate-100/90 text-slate-500 ring-2 ring-dashed ring-slate-300 shadow-[0_5px_0_#CBD5E1]'
                            : 'bg-black/45 text-white/70 ring-2 ring-dashed ring-white/25 shadow-[0_6px_0_rgba(0,0,0,0.35)]'
                      }`}
                    >
                      <span className="absolute top-1.5 right-1.5">
                        {unlocked ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <span
                            className={`inline-flex items-center gap-0.5 text-[9px] font-black ${
                              isDay ? 'text-amber-700' : 'text-[#FBBF24]'
                            }`}
                          >
                            <Lock className="w-2.5 h-2.5" />1
                          </span>
                        )}
                      </span>
                      <span className="text-3xl leading-none select-none drop-shadow-sm">
                        {skill.emoji}
                      </span>
                      <span className="text-[11px] font-black leading-tight line-clamp-1 w-full">
                        {skill.name}
                      </span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  data-testid={`pet-special-skill-btn-${species.specialSkill.id}`}
                  data-unlocked={pet.specialSkillUnlocked ? 'true' : 'false'}
                  onClick={() => handleActivateSkillButton(species.specialSkill)}
                  title={species.specialSkill.name}
                  className={`relative min-h-[4.75rem] p-2 rounded-[1.25rem] transition-all active:translate-y-0.5 flex flex-col items-center justify-center text-center gap-1 cursor-pointer ${
                    pet.specialSkillUnlocked
                      ? 'bg-gradient-to-br from-[#FDE68A] via-[#FBBF24] to-[#F59E0B] text-slate-950 shadow-[0_6px_0_#B45309] ring-2 ring-white'
                      : isDay
                        ? 'bg-amber-50 text-amber-900 ring-2 ring-[#FBBF24]/70 shadow-[0_5px_0_#FDE68A]'
                        : 'bg-black/50 text-white ring-2 ring-[#FBBF24]/45 shadow-[0_6px_0_rgba(0,0,0,0.35)]'
                  }`}
                >
                  <span
                    data-testid="pet-special-skill-progress-badge"
                    className="absolute top-1.5 right-1.5 inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded-full bg-slate-950/75 text-[#FDE68A] tabular-nums"
                  >
                    {pet.specialSkillUnlocked ? (
                      <Star className="w-2.5 h-2.5 fill-[#FDE68A]" />
                    ) : (
                      <span>{t('arena.specialProgress', { n: pet.specialSkillQuestProgress })}</span>
                    )}
                  </span>
                  <span className="text-3xl leading-none select-none drop-shadow-sm">
                    {species.specialSkill.emoji}
                  </span>
                  <span className="text-[11px] font-black leading-tight line-clamp-1 w-full">
                    {species.specialSkill.name}
                  </span>
                </button>
              </div>

              {/* Talk dock — secondary to play/care, still one-tap friendly */}
              <div
                className={`w-full pt-2.5 border-t space-y-2 ${
                  isDay ? 'border-slate-200' : 'border-white/15'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="pet-voice-mic-btn"
                    onClick={handleToggleMic}
                    className={`min-h-11 py-2.5 px-4 rounded-2xl font-black text-xs sm:text-sm flex items-center justify-center gap-1.5 active:translate-y-0.5 transition-all shrink-0 cursor-pointer ${
                      isListening
                        ? 'bg-rose-500 text-white animate-pulse shadow-[0_4px_0_#9f1239]'
                        : 'bg-[#FBBF24] text-slate-950 shadow-[0_4px_0_#B45309]'
                    }`}
                  >
                    {isListening ? (
                      <>
                        <MicOff className="w-4 h-4 animate-bounce" />
                        <span>{t('arena.listening')}</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4" />
                        <span>{t('arena.talkTo', { name: species.name })}</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                    {[
                      { emoji: '👋', text: t('arena.starterHi') },
                      { emoji: '😂', text: t('arena.starterJoke') },
                      { emoji: '🏆', text: t('arena.starterQuest') },
                      { emoji: '💖', text: t('arena.starterLove') },
                    ].map((starter) => (
                      <button
                        key={starter.emoji}
                        type="button"
                        onClick={() => void handleTalkWithPetAi(starter.text)}
                        title={starter.text}
                        className={`w-10 h-10 rounded-2xl active:scale-90 flex items-center justify-center text-lg shrink-0 transition-all cursor-pointer ${
                          isDay
                            ? 'bg-sky-50 hover:bg-sky-100 border border-[#DCE8F5]'
                            : 'bg-white/15 hover:bg-white/25 shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]'
                        }`}
                      >
                        {starter.emoji}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!customVoiceInput.trim()) return;
                    handleKidUtterance(customVoiceInput.trim());
                    setCustomVoiceInput('');
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    data-testid="pet-voice-text-input"
                    value={customVoiceInput}
                    onChange={(e) => setCustomVoiceInput(e.target.value)}
                    placeholder={t('arena.askAnything', { name: species.name })}
                    className={`flex-1 min-h-10 rounded-2xl px-3.5 py-2 text-sm font-medium outline-none focus:ring-2 focus:ring-[#FBBF24] ${
                      isDay
                        ? 'bg-sky-50/70 ring-1 ring-[#DCE8F5] text-slate-900 placeholder-slate-400'
                        : 'bg-black/40 ring-1 ring-white/20 text-white placeholder-white/50'
                    }`}
                  />
                  <button
                    type="submit"
                    data-testid="pet-voice-send-btn"
                    title={t('arena.send')}
                    className={`min-h-10 min-w-10 p-2.5 rounded-2xl font-black active:scale-95 transition-all cursor-pointer ${
                      isDay
                        ? 'bg-[#0EA5E9] text-white hover:bg-[#0284C7] shadow-[0_3px_0_#0369A1]'
                        : 'bg-white text-slate-950 hover:bg-[#34D399] shadow-[0_3px_0_rgba(15,23,42,0.3)]'
                    }`}
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
        <p
          data-testid="incompetech-sfx-credit"
          className={`relative z-10 px-3 pb-1 text-[10px] leading-snug font-semibold ${
            isDay ? 'text-slate-500' : 'text-white/40'
          }`}
          title="https://creativecommons.org/licenses/by/4.0/"
        >
          {incompetechAttributionLine()}
        </p>
      </div>
    </section>
  );
};
