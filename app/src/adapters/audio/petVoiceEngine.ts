/**
 * @file petVoiceEngine.ts
 * @description 100% Commercial-Safe (MIT / First-Party) Open-Source Hybrid Pet Voice &
 * Formant Animalese Sound Engine for Tappy Heroes.
 *
 * Implements the "Best of Both Worlds" Hybrid Pet Speech Architecture:
 * 1. Expressive Species Vocalization + Formant Syllable Synth ("Animalese"):
 *    - Synthesizes phoneme-tuned vowel formants (F1/F2 bandpass filtering + harmonic
 *      oscillators + vibrato) matched to each pet species' vocal timbre (pup, owl, bear,
 *      kitty, dragon, bunny, bird, etc.).
 *    - Drives a real-time mouth-openness & head-bob lip-sync envelope (`0..1`) at 60fps
 *      so the 2.5D skeletal pet model visibly talks syllable-by-syllable.
 * 2. Neural / Natural Speech Synthesis Layer (`hybrid` / `speech` / `animalese` modes):
 *    - In `hybrid` mode (default): Plays an adorable species-tuned introductory creature
 *      chirp/babble burst AND speaks the pet's reply out loud with word-boundary lip-sync
 *      events driving the 2.5D head/mouth animation in real time.
 *    - In `animalese` mode: Speaks the entire sentence in pure melodic *Animal Crossing*-style
 *      syllable vocalizations with phoneme pitch inflection (?, !, vowels) and lip-sync.
 *    - In `speech` mode: Clean natural human voice with real-time boundary lip-sync.
 */

import type { PetSpeciesId } from '../../domain/pets/PetTypes.js';
import {
  cancelSpeechSynthesisSafely,
  cleanSpeechText,
  getKidVoiceGenderForSpecies,
  isSpeechSynthesisSupported,
  speakNaturalHumanReply,
  VOICE_PERSONAS,
  type KidVoiceGender,
  type VoicePersona,
} from './speechVoiceHelper.js';

export type PetVoiceMode = 'hybrid' | 'animalese' | 'speech';

export interface PetVocalProfile {
  /** Base fundamental frequency in Hz (F0) */
  basePitchHz: number;
  /** Primary oscillator waveform */
  waveform: OscillatorType;
  /** First vowel formant center frequency (Hz) */
  formantF1Hz: number;
  /** Second vowel formant center frequency (Hz) */
  formantF2Hz: number;
  /** Syllable duration in seconds */
  syllableSec: number;
  /** Gap between syllables in seconds */
  gapSec: number;
  /** Vibrato depth in Hz */
  vibratoHz: number;
  /** Pitch bounce range in semitones */
  pitchVarianceSemitones: number;
}

export interface PetSyllableFrame {
  char: string;
  freqHz: number;
  f1Hz: number;
  f2Hz: number;
  durationSec: number;
  startSec: number;
  mouthOpen: number;
}

/**
 * Vowel formant table (F1 / F2 in Hz) scaled for cute small-creature vocal tracts.
 * Gives each vowel ('a', 'e', 'i', 'o', 'u') a distinct "wah / weh / wee / woh / woo"
 * vocal timbre instead of a flat electronic beep.
 */
const VOWEL_FORMANTS: Record<string, { f1: number; f2: number; pitchMult: number; mouth: number }> = {
  a: { f1: 880, f2: 1450, pitchMult: 1.04, mouth: 1.0 },
  e: { f1: 580, f2: 2100, pitchMult: 1.08, mouth: 0.78 },
  i: { f1: 390, f2: 2450, pitchMult: 1.14, mouth: 0.62 },
  o: { f1: 560, f2: 1050, pitchMult: 0.96, mouth: 0.88 },
  u: { f1: 410, f2: 920, pitchMult: 0.92, mouth: 0.68 },
  y: { f1: 420, f2: 2300, pitchMult: 1.12, mouth: 0.7 },
};

/**
 * Resolves a species-specific vocal tract profile for any of the 60+ pet species.
 */
export function getPetVocalProfile(speciesId: PetSpeciesId | string): PetVocalProfile {
  const id = String(speciesId).toLowerCase();

  if (id.includes('bear') || id.includes('panda') || id.includes('capybara') || id.includes('tortoise')) {
    return {
      basePitchHz: 255,
      waveform: 'triangle',
      formantF1Hz: 620,
      formantF2Hz: 1350,
      syllableSec: 0.135,
      gapSec: 0.045,
      vibratoHz: 6,
      pitchVarianceSemitones: 4,
    };
  }

  if (id.includes('owl') || id.includes('canary') || id.includes('nightingale') || id.includes('cockatoo') || id.includes('falcon') || id.includes('swan') || id.includes('duck') || id.includes('penguin') || id.includes('peacock')) {
    return {
      basePitchHz: 560,
      waveform: 'sine',
      formantF1Hz: 850,
      formantF2Hz: 2250,
      syllableSec: 0.115,
      gapSec: 0.036,
      vibratoHz: 10,
      pitchVarianceSemitones: 6,
    };
  }

  if (id.includes('kitty') || id.includes('bunny') || id.includes('chinchilla') || id.includes('axolotl') || id.includes('sprite') || id.includes('fawn') || id.includes('butterfly')) {
    return {
      basePitchHz: 490,
      waveform: 'triangle',
      formantF1Hz: 780,
      formantF2Hz: 2050,
      syllableSec: 0.118,
      gapSec: 0.038,
      vibratoHz: 8,
      pitchVarianceSemitones: 5,
    };
  }

  if (id.includes('dragon') || id.includes('phoenix') || id.includes('griffin') || id.includes('unicorn') || id.includes('pegasus') || id.includes('kitsune')) {
    return {
      basePitchHz: 440,
      waveform: 'triangle',
      formantF1Hz: 740,
      formantF2Hz: 1880,
      syllableSec: 0.122,
      gapSec: 0.04,
      vibratoHz: 9,
      pitchVarianceSemitones: 5,
    };
  }

  // Default playful pup / fox / otter / corgi / shiba vocal profile
  return {
    basePitchHz: 420,
    waveform: 'triangle',
    formantF1Hz: 720,
    formantF2Hz: 1750,
    syllableSec: 0.12,
    gapSec: 0.038,
    vibratoHz: 8,
    pitchVarianceSemitones: 5,
  };
}

/**
 * Converts a line of pet dialogue into a deterministic sequence of formant-tuned
 * Animalese syllable frames (with pitch inflection on '?' and '!').
 */
export function buildAnimaleseSyllableFrames(
  text: string,
  speciesId: PetSpeciesId | string,
  maxSyllables = 28
): PetSyllableFrame[] {
  const clean = cleanSpeechText(text);
  if (!clean) return [];

  const profile = getPetVocalProfile(speciesId);
  const isQuestion = clean.includes('?');
  const isExclamation = clean.includes('!');

  // Extract pronounceable clusters (vowels + voiced consonant leads)
  const frames: PetSyllableFrame[] = [];
  let cursorSec = 0;

  const words = clean.split(/\s+/).filter(Boolean);
  for (let wIdx = 0; wIdx < words.length; wIdx++) {
    const word = words[wIdx]!.toLowerCase().replace(/[^a-z?!]/g, '');
    if (!word) continue;

    // Sample 1 to 3 syllables per word so speech is snappy and musical, never dragging
    const step = Math.max(1, Math.ceil(word.length / 3));
    for (let cIdx = 0; cIdx < word.length && frames.length < maxSyllables; cIdx += step) {
      const ch = word[cIdx]!;
      if (ch === '?' || ch === '!') continue;

      // Find nearest vowel in word for natural formant coloring
      const nearVowel =
        VOWEL_FORMANTS[ch] ??
        VOWEL_FORMANTS[word[cIdx + 1] ?? ''] ??
        VOWEL_FORMANTS.a;

      // Deterministic melodic hash per character position
      const charCode = ch.charCodeAt(0);
      const semitoneOffset =
        (((charCode * 7 + frames.length * 3) % (profile.pitchVarianceSemitones * 2 + 1)) -
          profile.pitchVarianceSemitones) *
        0.5;
      const semitoneMult = Math.pow(2, semitoneOffset / 12);

      // Questions rise in pitch at the end; exclamations have an energetic lift
      const progress = frames.length / Math.max(1, maxSyllables);
      const contourMult = isQuestion && progress > 0.65
        ? 1 + (progress - 0.65) * 0.55
        : isExclamation
          ? 1.06
          : 1.0;

      const freqHz = Math.round(
        profile.basePitchHz * nearVowel.pitchMult * semitoneMult * contourMult
      );

      frames.push({
        char: ch,
        freqHz,
        f1Hz: Math.round((profile.formantF1Hz + nearVowel.f1) * 0.5),
        f2Hz: Math.round((profile.formantF2Hz + nearVowel.f2) * 0.5),
        durationSec: profile.syllableSec,
        startSec: Number(cursorSec.toFixed(4)),
        mouthOpen: nearVowel.mouth,
      });

      cursorSec += profile.syllableSec + profile.gapSec;
    }

    // Brief inter-word breath pause
    cursorSec += profile.gapSec * 1.35;
    if (frames.length >= maxSyllables) break;
  }

  return frames;
}

export interface SpeakPetDialogueOptions {
  speciesId: PetSpeciesId | string;
  mode?: PetVoiceMode;
  persona?: VoicePersona;
  kidGender?: KidVoiceGender;
  voice?: SpeechSynthesisVoice | null;
  /** Called at ~60fps or on syllable/word boundaries with mouth openness (0..1) */
  onMouthFrame?: (mouthOpenness: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
}

let activeStopCallback: (() => void) | null = null;

/** Stop any active pet voice or Animalese playback immediately. */
export function stopPetVoiceEngine(): void {
  if (activeStopCallback) {
    activeStopCallback();
    activeStopCallback = null;
  }
  cancelSpeechSynthesisSafely();
}

/**
 * Play synthesized formant Animalese syllables over Web Audio API and drive
 * real-time mouth-openness frames (`0..1`).
 */
function playAnimaleseAudioStream(
  frames: PetSyllableFrame[],
  profile: PetVocalProfile,
  onMouthFrame?: (openness: number) => void,
  onDone?: () => void,
  peakGain = 0.36
): () => void {
  if (typeof window === 'undefined' || frames.length === 0) {
    onMouthFrame?.(0);
    onDone?.();
    return () => {};
  }

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  let cancelled = false;
  const timers: Array<ReturnType<typeof setTimeout>> = [];
  let ctx: AudioContext | null = null;

  try {
    if (AudioCtx) {
      ctx = new AudioCtx();
      const now = ctx.currentTime;

      for (const frame of frames) {
        const start = now + frame.startSec;
        const dur = frame.durationSec;

        // Primary glottal oscillator
        const osc = ctx.createOscillator();
        osc.type = profile.waveform;
        osc.frequency.setValueAtTime(frame.freqHz * 0.95, start);
        osc.frequency.exponentialRampToValueAtTime(frame.freqHz * 1.04, start + dur * 0.55);
        osc.frequency.exponentialRampToValueAtTime(frame.freqHz * 0.99, start + dur);

        // Warm vowel formant filter (peaking filter preserves full fundamental warmth + loudness)
        const formantFilter = ctx.createBiquadFilter();
        formantFilter.type = 'peaking';
        formantFilter.frequency.setValueAtTime(frame.f1Hz, start);
        formantFilter.frequency.linearRampToValueAtTime(frame.f2Hz * 0.75, start + dur);
        formantFilter.Q.setValueAtTime(1.5, start);

        // Full-bodied ADSR syllable envelope
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(peakGain, start + Math.min(0.022, dur * 0.28));
        gain.gain.exponentialRampToValueAtTime(0.001, start + dur);

        osc.connect(formantFilter);
        formantFilter.connect(gain);
        gain.connect(ctx.destination);

        osc.start(start);
        osc.stop(start + dur + 0.02);
      }
    }
  } catch {
    // Ignore Web Audio autoplay blocks in headless tests
  }

  // Schedule lip-sync mouth openness frames for the 2.5D rig
  for (const frame of frames) {
    const openTimer = setTimeout(() => {
      if (!cancelled) onMouthFrame?.(frame.mouthOpen);
    }, Math.round(frame.startSec * 1000));
    timers.push(openTimer);

    const closeTimer = setTimeout(() => {
      if (!cancelled) onMouthFrame?.(0.14);
    }, Math.round((frame.startSec + frame.durationSec * 0.82) * 1000));
    timers.push(closeTimer);
  }

  const lastFrame = frames[frames.length - 1]!;
  const totalMs = Math.round((lastFrame.startSec + lastFrame.durationSec + 0.1) * 1000);
  const finishTimer = setTimeout(() => {
    if (cancelled) return;
    onMouthFrame?.(0);
    onDone?.();
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  }, totalMs);
  timers.push(finishTimer);

  return () => {
    cancelled = true;
    for (const t of timers) clearTimeout(t);
    onMouthFrame?.(0);
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  };
}

/**
 * Speaks the pet's dialogue using the Open-Source Hybrid Pet Voice Engine:
 * - Always speaks natural, warm, full-volume (`1.0`), unhurried (`rate: 0.85`) spoken words
 *   immediately (no `setTimeout` delay before `speechSynthesis.speak()`) so the child can
 *   clearly hear and understand every single word.
 * - Drives real-time 2.5D jaw/head lip-sync from speech word boundaries + syllable cadence.
 * - Falls back to warm formant syllables when Web Speech API is unavailable.
 */
export function speakPetWithVoiceEngine(
  text: string,
  options: SpeakPetDialogueOptions
): void {
  stopPetVoiceEngine();

  const clean = cleanSpeechText(text);
  if (!clean) {
    options.onMouthFrame?.(0);
    options.onEnd?.();
    return;
  }

  const mode: PetVoiceMode = options.mode ?? 'hybrid';
  const profile = getPetVocalProfile(options.speciesId);
  options.onStart?.();

  // If Web Speech Synthesis is not available (e.g. headless test or unsupported device),
  // or if explicitly running in pure headless animalese mode without speechSynthesis:
  if (!isSpeechSynthesisSupported()) {
    const frames = buildAnimaleseSyllableFrames(clean, options.speciesId, 16);
    activeStopCallback = playAnimaleseAudioStream(
      frames,
      profile,
      options.onMouthFrame,
      options.onEnd,
      0.36
    );
    return;
  }

  // Run natural, clear, full-volume spoken voice immediately (synchronously within user gesture)
  // with real-time word-boundary + syllable lip-sync!
  let pulseInterval: ReturnType<typeof setInterval> | null = null;
  let boundaryCloseTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let stopAccompaniment: (() => void) | null = null;
  let finished = false;

  const cleanup = () => {
    if (finished) return;
    finished = true;
    if (pulseInterval) clearInterval(pulseInterval);
    if (boundaryCloseTimer) clearTimeout(boundaryCloseTimer);
    if (fallbackTimer) clearTimeout(fallbackTimer);
    if (stopAccompaniment) {
      stopAccompaniment();
      stopAccompaniment = null;
    }
    options.onMouthFrame?.(0);
    options.onEnd?.();
  };

  // Gentle syllable lip-sync cadence (165ms = relaxed, natural speaking rhythm)
  let tick = 0;
  options.onMouthFrame?.(0.75);
  pulseInterval = setInterval(() => {
    tick += 1;
    const openness = tick % 2 === 0 ? 0.82 : 0.24;
    options.onMouthFrame?.(openness);
  }, 165);

  // Estimate speaking duration at relaxed 0.85x rate (~440ms per word)
  const wordCount = clean.split(/\s+/).length;
  const estimatedMs = Math.min(9500, Math.max(1800, wordCount * 460));
  fallbackTimer = setTimeout(cleanup, estimatedMs);

  const persona = options.persona ?? VOICE_PERSONAS[0];
  // Use a clear, unhurried kid-friendly speaking rate (~0.85) so every word is easy to hear
  const clearSpeakingRate =
    mode === 'animalese'
      ? 0.88
      : Math.max(0.82, Math.min(0.88, persona.rate * 0.94));
  const naturalPitch =
    mode === 'animalese'
      ? Math.min(1.08, persona.pitch + 0.04)
      : persona.pitch;

  // In 'animalese' mode, play a very soft melodic harmony underneath the clear spoken voice
  if (mode === 'animalese') {
    const softFrames = buildAnimaleseSyllableFrames(clean, options.speciesId, 6);
    stopAccompaniment = playAnimaleseAudioStream(softFrames, profile, undefined, undefined, 0.05);
  }

  const assignedKidGender: KidVoiceGender =
    options.kidGender ?? getKidVoiceGenderForSpecies(String(options.speciesId));

  speakNaturalHumanReply(clean, {
    persona,
    kidGender: assignedKidGender,
    speciesId: String(options.speciesId),
    voice: options.voice,
    pitch: naturalPitch,
    rate: clearSpeakingRate,
    volume: 1.0,
    onBoundary: (charIdx) => {
      if (finished) return;
      const ch = clean[charIdx]?.toLowerCase() ?? 'a';
      const vowelOpen = VOWEL_FORMANTS[ch]?.mouth ?? 0.85;
      options.onMouthFrame?.(vowelOpen);
      if (boundaryCloseTimer) clearTimeout(boundaryCloseTimer);
      boundaryCloseTimer = setTimeout(() => {
        if (!finished) options.onMouthFrame?.(0.2);
      }, 110);
    },
    onEnd: cleanup,
    onError: cleanup,
  });

  activeStopCallback = cleanup;
}

