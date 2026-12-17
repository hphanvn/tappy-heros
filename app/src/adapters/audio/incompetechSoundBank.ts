/**
 * Pet / UI SFX bank sourced from Kevin MacLeod (incompetech.com) stings.
 * License: Creative Commons Attribution 4.0 — see docs/licenses/INCOMPETECH.md
 */

import type { PetSoundCue } from '../../domain/pets/PetTypes.js';

export type UiSoundCue =
  | PetSoundCue
  | 'quest_success'
  | 'welcome'
  | 'quest_alert'
  | 'tap_feedback'
  | 'level_up';

const CUE_FILES: Record<UiSoundCue, string> = {
  bark_happy: 'bark_happy.ogg',
  hoot_star: 'hoot_star.ogg',
  bear_drum: 'bear_drum.ogg',
  kitty_purr: 'kitty_purr.ogg',
  dragon_spark: 'dragon_spark.ogg',
  skill_basic: 'skill_basic.ogg',
  skill_special: 'skill_special.ogg',
  locked_hint: 'locked_hint.ogg',
  snack_chomp: 'snack_chomp.ogg',
  pet_purr: 'pet_purr.ogg',
  high_five: 'high_five.ogg',
  dance_tune: 'dance_tune.ogg',
  egg_knock: 'egg_knock.ogg',
  sing_melody: 'sing_melody.ogg',
  backflip_whoosh: 'backflip_whoosh.ogg',
  clap_rhythm: 'clap_rhythm.ogg',
  stage_applause: 'stage_applause.ogg',
  quest_success: 'quest_success.ogg',
  welcome: 'welcome.ogg',
  quest_alert: 'quest_alert.ogg',
  tap_feedback: 'tap_feedback.ogg',
  level_up: 'level_up.ogg',
};

const PUBLIC_BASE = '/sounds/incompetech';

let sharedCtx: AudioContext | null = null;
const bufferCache = new Map<string, AudioBuffer | null>();
const inflight = new Map<string, Promise<AudioBuffer | null>>();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedCtx || sharedCtx.state === 'closed') {
    sharedCtx = new Ctor();
  }
  return sharedCtx;
}

async function loadCueBuffer(cue: UiSoundCue): Promise<AudioBuffer | null> {
  const file = CUE_FILES[cue];
  if (!file) return null;
  if (bufferCache.has(file)) return bufferCache.get(file) ?? null;
  const existing = inflight.get(file);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const ctx = getAudioContext();
      if (!ctx) return null;
      const res = await fetch(`${PUBLIC_BASE}/${file}`);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = await ctx.decodeAudioData(arr.slice(0));
      bufferCache.set(file, buf);
      return buf;
    } catch {
      bufferCache.set(file, null);
      return null;
    } finally {
      inflight.delete(file);
    }
  })();

  inflight.set(file, promise);
  return promise;
}

/** Warm the most common Arena cues so first skill taps feel instant. */
export function prefetchIncompetechSfx(cues: UiSoundCue[] = [
  'skill_basic',
  'skill_special',
  'dance_tune',
  'sing_melody',
  'stage_applause',
  'high_five',
  'egg_knock',
]): void {
  for (const cue of cues) void loadCueBuffer(cue);
}

/**
 * Play a MacLeod sting mapped to a cue.
 * @returns true when a sample started; false if caller should use synth fallback.
 */
export async function playIncompetechSfx(
  cue: UiSoundCue,
  opts?: { duckForSpeech?: boolean; gain?: number }
): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      /* ignore */
    }
  }

  const buf = await loadCueBuffer(cue);
  if (!buf) return false;

  const src = ctx.createBufferSource();
  const gain = ctx.createGain();
  src.buffer = buf;
  const peak = Math.max(0.02, Math.min(1, (opts?.gain ?? 0.85) * (opts?.duckForSpeech ? 0.28 : 1)));
  gain.gain.setValueAtTime(0.001, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(peak, ctx.currentTime + 0.02);
  gain.gain.setValueAtTime(peak, ctx.currentTime + Math.max(0.05, buf.duration - 0.12));
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + buf.duration);
  src.connect(gain);
  gain.connect(ctx.destination);
  src.start();
  return true;
}

export function incompetechAttributionLine(): string {
  return 'Sound effects based on music by Kevin MacLeod (incompetech.com) · CC BY 4.0';
}
