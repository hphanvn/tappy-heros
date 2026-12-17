/**
 * Natural Human Speech Synthesis Voice Helper for Tappy Heroes.
 *
 * Ensures all spoken dialogue sounds warm, lifelike, and human rather than
 * metallic or robotic. Intelligently selects neural/natural voices (Edge Natural,
 * Chrome Neural, Apple Enhanced) and tunes pitch/rate to preserve natural human
 * formants and diction.
 */

export type KidVoiceGender = 'boy' | 'girl';

export interface VoicePersona {
  id: string;
  label: string;
  description: string;
  pitch: number;
  rate: number;
  gender?: KidVoiceGender;
}

export const VOICE_PERSONAS: readonly VoicePersona[] = [
  {
    id: 'girl_kid',
    label: '👧 Girl Kid Voice',
    description: 'Sweet, cheerful young girl companion voice',
    pitch: 1.08,
    rate: 0.9,
    gender: 'girl',
  },
  {
    id: 'boy_kid',
    label: '👦 Boy Kid Voice',
    description: 'Playful, energetic young boy companion voice',
    pitch: 1.04,
    rate: 0.9,
    gender: 'boy',
  },
  {
    id: 'warm_companion',
    label: 'Warm Companion',
    description: 'Natural, cheerful, and friendly voice',
    pitch: 1.02,
    rate: 0.9,
  },
];

let cachedVoices: SpeechSynthesisVoice[] = [];
/** Retained reference to prevent Chromium/WebKit GC from collecting an active utterance mid-speech. */
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;
let lastCancelTimestampMs = 0;
let activeSpeechSeq = 0;
const pendingSpeechTimers: Array<ReturnType<typeof setTimeout>> = [];

function clearPendingSpeechTimers(): void {
  while (pendingSpeechTimers.length > 0) {
    const t = pendingSpeechTimers.pop();
    if (t) clearTimeout(t);
  }
}

/**
 * Safely cancel any in-flight speech synthesis and record the cancel timestamp
 * so subsequent `speak()` calls wait for Chromium's async IPC cancel to settle.
 */
export function cancelSpeechSynthesisSafely(): void {
  clearPendingSpeechTimers();
  if (!isSpeechSynthesisSupported()) return;
  try {
    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      lastCancelTimestampMs = Date.now();
    }
  } catch {
    // Ignore
  }
}

/**
 * Call inside a synchronous user click/tap handler (e.g. Mic button or Send button)
 * to ensure browser audio/TTS state is resumed and voices are preloaded before async AI calls.
 */
export function unlockSpeechSynthesisOnUserGesture(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    loadVoices();
    if (window.speechSynthesis.paused && typeof window.speechSynthesis.resume === 'function') {
      window.speechSynthesis.resume();
    }
  } catch {
    // Ignore
  }
}

/** Check if Web Speech Synthesis is supported in the current environment. */
export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Refresh and return cached voices list. */
export function loadVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  try {
    const list = window.speechSynthesis.getVoices();
    if (list && list.length > 0) {
      cachedVoices = list;
    }
  } catch {
    // Ignore in non-browser or sandboxed test runs
  }
  return cachedVoices;
}

// Automatically preload voices as soon as the browser notifies they are ready
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  try {
    window.speechSynthesis.onvoiceschanged = () => {
      loadVoices();
    };
  } catch {
    // Ignore if onvoiceschanged is not assignable in mock environments
  }
}

/**
 * Score a voice candidate for human naturalness, warmth, and kid-friendliness.
 * Higher score = more natural, human sounding.
 */
export function scoreVoice(voice: SpeechSynthesisVoice): number {
  let score = 0;
  const name = voice.name.toLowerCase();
  const lang = (voice.lang || '').toLowerCase();

  // English preference for primary game audio
  if (lang.startsWith('en')) {
    score += 150;
    if (lang === 'en-us' || lang === 'en_us') score += 30;
    else if (lang === 'en-gb' || lang === 'en_gb') score += 20;
  }

  // Neural / Natural deep-learning voice models (Edge, Windows OneCore, Cloud)
  if (name.includes('natural')) score += 500;
  if (name.includes('neural')) score += 450;
  if (name.includes('online')) score += 300;

  // Google neural/wavenet voices (Chrome / Android)
  if (name.includes('google') && (name.includes('us english') || name.includes('english'))) {
    score += 420;
  }

  // Apple high-fidelity voices (iOS / macOS / iPadOS)
  if (name.includes('enhanced') || name.includes('premium')) score += 420;
  if (name.includes('siri')) score += 380;

  // Specific warm, kid-friendly companion voices
  // Microsoft Ana is specifically a youth/child neural voice — ideal for kid companions!
  if (name.includes('ana')) score += 180;
  if (name.includes('jenny')) score += 160;
  if (name.includes('aria')) score += 140;
  if (name.includes('guy')) score += 130;
  if (name.includes('christopher')) score += 130;
  if (name.includes('sonia') || name.includes('michelle')) score += 120;

  // Pleasant local desktop voices (fallback if offline)
  if (name.includes('zira') || name.includes('linda') || name.includes('samantha')) {
    score += 90;
  }

  // Penalize legacy mechanical/robotic synthesizers
  if (
    name.includes('espeak') ||
    name.includes('festival') ||
    name.includes('david desktop') ||
    name.includes('hazel desktop') ||
    name.includes('george desktop')
  ) {
    score -= 300;
  }

  return score;
}

/**
 * Find the highest-quality human natural voice available.
 */
export function getBestNaturalHumanVoice(
  preferredVoiceName?: string,
  voicesList?: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const list = voicesList && voicesList.length > 0 ? voicesList : loadVoices();
  if (!list || list.length === 0) return null;

  if (preferredVoiceName) {
    const directMatch = list.find((v) =>
      v.name.toLowerCase().includes(preferredVoiceName.toLowerCase())
    );
    if (directMatch) return directMatch;
  }

  const scored = list.map((v) => ({ voice: v, score: scoreVoice(v) }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.voice ?? null;
}

const GIRL_VOICE_TOKENS = [
  'ana',
  'maisie',
  'jenny',
  'aria',
  'sara',
  'michelle',
  'sonia',
  'libby',
  'clara',
  'molly',
  'natasha',
  'samantha',
  'zira',
  'linda',
  'victoria',
  'karen',
  'tessa',
  'moira',
  'fiona',
  'female',
  'google us english',
];

const BOY_VOICE_TOKENS = [
  'liam',
  'luke',
  'connor',
  'ryan',
  'benjamin',
  'guy',
  'christopher',
  'andrew',
  'brian',
  'eric',
  'roger',
  'steffan',
  'aaron',
  'nicky',
  'daniel',
  'mark',
  'david',
  'alex',
  'google uk english male',
  'male',
];

function isMaleVoiceName(nameLower: string): boolean {
  if (nameLower.includes('female')) return false;
  return BOY_VOICE_TOKENS.some((tok) =>
    tok === 'male' ? /\bmale\b/.test(nameLower) : nameLower.includes(tok)
  );
}

function isGirlVoiceName(nameLower: string): boolean {
  if (/\bmale\b/.test(nameLower)) return false;
  return GIRL_VOICE_TOKENS.some((tok) => nameLower.includes(tok));
}

/**
 * Score a voice specifically for a Boy Kid (`'boy'`) or Girl Kid (`'girl'`) pet companion voice.
 *
 * Crucial acoustic insight:
 * - Pre-pubescent boys and girls both have short, bright soprano/child vocal tracts (250–340 Hz).
 * - Adult male baritone voices (`Microsoft David`, `Microsoft Mark`, `Guy`, `Google UK English Male`)
 *   have low vocal-tract formants (~110 Hz) that ALWAYS sound like a grown man even when pitched up.
 * - Chrome's remote `Google US/UK English` voices (`localService: false`) ignore `utter.pitch`
 *   in Chromium and always speak at flat `1.0` adult pitch.
 * - True child neural voices (`Ana`, `Maisie`) and pitch-responsive local soprano voices
 *   (`Zira`, `Samantha`, `Karen`, `Tessa`, `Victoria`, `Moira`) or bright neural voices (`Jenny`, `Aria`)
 *   shift cleanly into an authentic young kid voice when pitched to `1.36–1.62`.
 */
export function scoreKidVoice(voice: SpeechSynthesisVoice, gender: KidVoiceGender): number {
  const name = voice.name.toLowerCase();
  const lang = (voice.lang || '').toLowerCase();
  let score = 0;

  if (!lang.startsWith('en')) {
    score -= 500;
  } else {
    score += 150;
    if (lang === 'en-us' || lang === 'en_us') score += 35;
  }

  if (name.includes('espeak') || name.includes('festival')) {
    score -= 800;
  }

  // Never use deep adult baritone male voices for a young kid / cute pet companion!
  if (isMaleVoiceName(name)) {
    score -= 750;
  }

  // Chrome's remote "Google ..." voices ignore SpeechSynthesisUtterance.pitch in desktop Chrome,
  // forcing flat 1.0 adult newsreader pitch. Deprioritize them in favor of pitch-responsive voices.
  if (name.includes('google')) {
    score -= 220;
  }

  // True child neural voices (Microsoft Ana, Maisie) are natively recorded by child voice actors
  const isTrueChildVoice =
    name.includes('ana') ||
    name.includes('maisie') ||
    name.includes('child') ||
    name.includes('kid');

  // Local OS soprano voices (Zira, Samantha, Karen, Tessa, Victoria, Moira, Linda)
  // faithfully apply utter.pitch (1.36 - 1.62) in Chrome, Edge, and Safari
  const isPitchResponsiveLocalSoprano =
    voice.localService &&
    (name.includes('zira') ||
      name.includes('samantha') ||
      name.includes('karen') ||
      name.includes('tessa') ||
      name.includes('victoria') ||
      name.includes('moira') ||
      name.includes('fiona') ||
      name.includes('linda') ||
      name.includes('hazel') ||
      name.includes('susan') ||
      name.includes('catherine'));

  if (gender === 'girl') {
    if (isTrueChildVoice) score += 900;
    else if (isPitchResponsiveLocalSoprano) score += 680;
    else if (name.includes('clara') || name.includes('libby') || name.includes('molly') || name.includes('sara')) {
      score += 620;
    } else if (isGirlVoiceName(name)) {
      score += 480;
    }
  } else {
    // Young Boy Kid voice (like Ash Ketchum / Tails / Paw Patrol):
    // Prefer bright youthful voice timbres (`Jenny`, `Aria`, `Zira`, `Samantha`, `Tessa`)
    // that shift cleanly to a 1.38x energetic young boy voice, distinct from the Girl Kid voice!
    if (name.includes('jenny') || name.includes('aria') || name.includes('michelle') || name.includes('tessa') || name.includes('karen')) {
      score += 820;
    } else if (isPitchResponsiveLocalSoprano) {
      score += 720;
    } else if (isTrueChildVoice) {
      score += 660;
    } else if (isGirlVoiceName(name)) {
      score += 450;
    }
  }

  if (name.includes('natural') || name.includes('neural') || name.includes('enhanced') || name.includes('premium')) {
    score += 180;
  }

  return score;
}

/**
 * Select the best kid-friendly voice for `'boy'` or `'girl'`.
 */
export function getBestKidVoice(
  gender: KidVoiceGender,
  voicesList?: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const list = voicesList && voicesList.length > 0 ? voicesList : loadVoices();
  if (!list || list.length === 0) return null;

  const scored = list.map((v) => ({ voice: v, score: scoreKidVoice(v, gender) }));
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.voice ?? null;
}

/**
 * Computes true child-pitched prosody (`pitch` and `rate`) so the pet ALWAYS sounds
 * like an adorable young kid / cute pet companion and never like an adult:
 * - Native child neural voices (`Ana`, `Maisie`) use a bright `1.16–1.26` pitch.
 * - Adult female/soprano base voices (`Zira`, `Jenny`, `Samantha`) are shifted up to
 *   `1.38–1.60` so their vocal formants rise into the 7–9 year-old child range.
 * - If only an adult male voice exists on the device, it shifts up to `1.68`.
 * - Optional `speciesId` adds per-pet-species vocal variety so different pet types
 *   have their own cute kid pitch and cadence.
 */
export function resolveKidVoiceProsody(
  gender: KidVoiceGender,
  voice: SpeechSynthesisVoice | null,
  speciesId?: string
): { pitch: number; rate: number } {
  const name = (voice?.name || '').toLowerCase();
  const isTrueChildVoice = name.includes('ana') || name.includes('maisie');
  const backedByMale = isMaleVoiceName(name);

  // Deterministic per-species micro-offset (-0.04 to +0.06) so each pet species has a unique kid voice
  let speciesPitchOffset = 0;
  let speciesRateOffset = 0;
  if (speciesId) {
    let h = 0;
    for (let i = 0; i < speciesId.length; i++) {
      h = (h * 31 + speciesId.charCodeAt(i)) >>> 0;
    }
    speciesPitchOffset = ((h % 11) - 4) * 0.01; // -0.04 .. +0.06
    speciesRateOffset = ((h % 5) - 2) * 0.01; // -0.02 .. +0.02
  }

  if (backedByMale) {
    return {
      pitch: Math.min(1.8, 1.65 + speciesPitchOffset),
      rate: Math.max(0.86, Math.min(0.91, 0.89 + speciesRateOffset)),
    };
  }

  if (gender === 'girl') {
    const basePitch = isTrueChildVoice ? 1.24 : 1.56;
    return {
      pitch: Number(Math.max(1.2, Math.min(1.72, basePitch + speciesPitchOffset)).toFixed(2)),
      rate: Number(Math.max(0.85, Math.min(0.91, 0.88 + speciesRateOffset)).toFixed(2)),
    };
  }

  // Energetic young boy kid voice (bright, playful 8-year-old boy tone):
  const baseBoyPitch = isTrueChildVoice ? 1.16 : 1.42;
  return {
    pitch: Number(Math.max(1.16, Math.min(1.62, baseBoyPitch + speciesPitchOffset)).toFixed(2)),
    rate: Number(Math.max(0.86, Math.min(0.91, 0.89 + speciesRateOffset)).toFixed(2)),
  };
}

/**
 * Deterministically assigns either a `'boy'` or `'girl'` kid voice to each pet species
 * (~50/50 split across all pet types) so every pet species automatically has its own
 * distinct kid voice without requiring manual voice selection in the UI.
 */
export function getKidVoiceGenderForSpecies(speciesId: string): KidVoiceGender {
  const clean = (speciesId || 'cyber_pup').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % 2 === 0 ? 'boy' : 'girl';
}

/**
 * Filter and return the top natural human voices for selection UI.
 */
export function getAvailableHumanVoices(): SpeechSynthesisVoice[] {
  const list = loadVoices();
  if (!list || list.length === 0) return [];

  // Filter to English voices that have a positive natural score
  const english = list.filter(
    (v) => (v.lang || '').toLowerCase().startsWith('en') && scoreVoice(v) > 0
  );

  english.sort((a, b) => scoreVoice(b) - scoreVoice(a));
  return english;
}

/**
 * Clean spoken dialogue text to prevent awkward robotic TTS behavior:
 * - Strips emojis (e.g. 🐾, ✨, 🐶)
 * - Strips roleplay stage directions inside asterisks (e.g. *spins happily*, *woof*)
 * - Strips markdown formatting (*, _, ~, #)
 * - Normalizes whitespace and punctuation for human breath pauses
 */
export function cleanSpeechText(text: string): string {
  if (!text) return '';

  return (
    text
      // Unwrap bold markdown like **super** -> super, __cool__ -> cool
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/__([^_]+)__/g, '$1')
      // Strip action descriptions in asterisks like *pant pant* or *sparks fly*
      .replace(/\*[^*]+\*/g, '')
      // Strip action descriptions in brackets like [barks happily]
      .replace(/\[[^\]]+\]/g, '')
      // Strip unicode emojis
      .replace(
        /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E0}-\u{1F1FF}]/gu,
        ''
      )
      // Strip remaining markdown characters
      .replace(/[*_~#>`]/g, '')
      // Normalize spacing
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Prepares cleaned text for natural, unhurried TTS diction so the child can hear every word:
 * - Replaces synthetic hyphenated SFX ("Woof-bzzt", "PAW-SOME", "Purr-wiggle") with natural words
 * - Compresses stretched vowels ("Wheeeee" -> "Whee", "WOOOOOSH" -> "Woosh") so TTS doesn't spell them
 * - Replaces em-dashes and multiple exclamations with natural breath pauses
 */
export function formatForNaturalSpokenCadence(text: string): string {
  const base = cleanSpeechText(text);
  if (!base) return '';

  return base
    .replace(/\bwoof-bzz+t\b/gi, 'Woof')
    .replace(/\bbzz+t\b/gi, '')
    .replace(/\bpaw-some\b/gi, 'Pawsome')
    .replace(/\bbark-off\b/gi, 'Bark off')
    .replace(/\bpurr-wiggle\b/gi, 'Aww')
    .replace(/\bwiggle-wiggle\b/gi, 'wiggle')
    .replace(/\bhoot-hoot\b/gi, 'Hoot hoot')
    .replace(/([a-zA-Z])\1{3,}/g, '$1$1')
    .replace(/\b([A-Z])([A-Z]{2,})\b/g, (_m, first: string, rest: string) => first + rest.toLowerCase())
    .replace(/["""]/g, '')
    .replace(/\s*—\s*/g, ', ')
    .replace(/!+/g, '! ')
    .replace(/\?+/g, '? ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface SpeakOptions {
  voice?: SpeechSynthesisVoice | null;
  preferredVoiceName?: string;
  persona?: VoicePersona;
  kidGender?: KidVoiceGender;
  speciesId?: string;
  pitch?: number;
  rate?: number;
  volume?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
  onBoundary?: (charIndex: number) => void;
}

/**
 * Speak dialogue with high-quality natural human vocalization.
 * Includes Chromium IPC cancel-race protection and an automatic local-voice retry watchdog
 * so async AI replies always speak out loud without requiring a manual speaker button tap.
 */
export function speakNaturalHumanReply(text: string, options?: SpeakOptions): void {
  if (!isSpeechSynthesisSupported()) return;

  try {
    const spokenText = formatForNaturalSpokenCadence(text);
    if (!spokenText) return;

    const seq = ++activeSpeechSeq;
    clearPendingSpeechTimers();

    if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
      window.speechSynthesis.cancel();
      lastCancelTimestampMs = Date.now();
    }
    if (window.speechSynthesis.paused && typeof window.speechSynthesis.resume === 'function') {
      window.speechSynthesis.resume();
    }

    const persona = options?.persona ?? VOICE_PERSONAS[0];
    const effectiveGender: KidVoiceGender | undefined = options?.kidGender ?? persona.gender;
    const targetVolume = Math.max(0.1, Math.min(1.0, options?.volume ?? 1.0));

    let hasStarted = false;
    let hasFinished = false;
    let retriedWithFallback = false;

    const dispatchUtterance = (useFallbackDefaultVoice: boolean) => {
      if (seq !== activeSpeechSeq || hasFinished) return;

      try {
        if (window.speechSynthesis.paused && typeof window.speechSynthesis.resume === 'function') {
          window.speechSynthesis.resume();
        }

        const utter = new SpeechSynthesisUtterance(spokenText);
        activeUtteranceRef = utter;

        let chosenVoice: SpeechSynthesisVoice | null = null;
        if (!useFallbackDefaultVoice) {
          chosenVoice =
            options?.voice ??
            (effectiveGender
              ? getBestKidVoice(effectiveGender)
              : getBestNaturalHumanVoice(options?.preferredVoiceName));
        } else {
          // Fallback to a fast local service voice matching the requested kid gender
          const voices = loadVoices().filter(
            (v) => v.localService && (v.lang || '').toLowerCase().startsWith('en')
          );
          chosenVoice = effectiveGender
            ? getBestKidVoice(effectiveGender, voices)
            : voices[0] ?? null;
        }

        if (chosenVoice) {
          utter.voice = chosenVoice;
          utter.lang = chosenVoice.lang;
        } else {
          utter.lang = 'en-US';
        }

        const kidProsody = effectiveGender
          ? resolveKidVoiceProsody(effectiveGender, chosenVoice, options?.speciesId)
          : null;
        utter.pitch = kidProsody ? kidProsody.pitch : (options?.pitch ?? persona.pitch);
        utter.rate = kidProsody ? kidProsody.rate : (options?.rate ?? persona.rate);
        utter.volume = targetVolume;

        utter.onstart = () => {
          hasStarted = true;
          options?.onStart?.();
        };
        if (options?.onBoundary) {
          utter.onboundary = (ev) => {
            hasStarted = true;
            options.onBoundary?.(typeof ev?.charIndex === 'number' ? ev.charIndex : 0);
          };
        }
        utter.onend = () => {
          if (seq !== activeSpeechSeq || hasFinished) return;
          hasFinished = true;
          if (activeUtteranceRef === utter) activeUtteranceRef = null;
          options?.onEnd?.();
        };
        utter.onerror = () => {
          if (seq !== activeSpeechSeq || hasFinished) return;
          if (!hasStarted && !retriedWithFallback) {
            retriedWithFallback = true;
            const retryTimer = setTimeout(() => dispatchUtterance(true), 80);
            pendingSpeechTimers.push(retryTimer);
            return;
          }
          hasFinished = true;
          if (activeUtteranceRef === utter) activeUtteranceRef = null;
          options?.onError?.();
        };

        window.speechSynthesis.speak(utter);
        if (typeof window.speechSynthesis.resume === 'function') {
          window.speechSynthesis.resume();
        }
      } catch {
        options?.onError?.();
      }
    };

    // If cancel() was called within the last 85ms, wait 85ms for Chromium's async IPC cancel
    // to finish before queuing the new utterance; otherwise speak synchronously (0ms).
    const msSinceCancel = Date.now() - lastCancelTimestampMs;
    if (msSinceCancel < 85) {
      const startTimer = setTimeout(() => dispatchUtterance(false), 85 - msSinceCancel);
      pendingSpeechTimers.push(startTimer);
    } else {
      dispatchUtterance(false);
    }

    // Watchdog: if the utterance hasn't started speaking within 420ms (e.g. after mic release
    // or if an online voice stalled), automatically retry with a local/default voice.
    const watchdogTimer = setTimeout(() => {
      if (seq !== activeSpeechSeq || hasFinished || hasStarted) return;
      if (window.speechSynthesis.speaking) {
        hasStarted = true;
        return;
      }
      if (!retriedWithFallback) {
        retriedWithFallback = true;
        try {
          window.speechSynthesis.cancel();
          lastCancelTimestampMs = Date.now();
        } catch {
          // Ignore
        }
        const retryTimer = setTimeout(() => dispatchUtterance(true), 85);
        pendingSpeechTimers.push(retryTimer);
      }
    }, 420);
    pendingSpeechTimers.push(watchdogTimer);
  } catch {
    // Ignore TTS runtime failures
  }
}
