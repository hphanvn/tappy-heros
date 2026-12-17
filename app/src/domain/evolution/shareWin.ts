/**
 * Parent “Share win” payload (E4) — Geared plate only, never face raw (EV-P-08).
 * E5 story export (`storyExport.ts`) consumes this payload for IG/WhatsApp cards.
 */

import type { EvolutionManifest, TaskEvolutionState } from './types.js';

export interface EvolutionSharePayload {
  kind: 'geared';
  title: string;
  text: string;
  /** Public CDN URL of stylized Geared plate — never ephemeral face. */
  url: string;
  childId: string;
  questId: string;
  classLabel?: string;
}

export function buildShareWinPayload(opts: {
  childId: string;
  questId: string;
  questTitle: string;
  childNickname?: string;
  evolution?: TaskEvolutionState | null;
  manifest?: EvolutionManifest | null;
}): EvolutionSharePayload | null {
  const status = opts.evolution?.status;
  if (status && status !== 'ready' && status !== 'awaiting_approval') {
    return null;
  }
  const manifest = opts.manifest ?? opts.evolution?.manifest;
  const gearedUrl = manifest?.assets?.geared?.url;
  if (!gearedUrl || !/^https:\/\//i.test(gearedUrl)) return null;
  // Refuse anything that looks like an ephemeral face path (EV-P-08).
  if (/ephemeral|\/faces?\//i.test(gearedUrl)) return null;

  const nick = opts.childNickname?.trim() || 'Hero';
  const line = manifest?.congratsLine?.trim() || 'Quest complete!';
  return {
    kind: 'geared',
    title: `${nick} leveled up`,
    text: `${line} — ${opts.questTitle}`.slice(0, 120),
    url: gearedUrl,
    childId: opts.childId,
    questId: opts.questId,
    classLabel: manifest?.classLabel,
  };
}

/** Best-effort Web Share / clipboard helper for parent UI. */
export async function shareWinPayload(payload: EvolutionSharePayload): Promise<'shared' | 'copied' | 'opened'> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (nav && typeof nav.share === 'function') {
    try {
      await nav.share({ title: payload.title, text: payload.text, url: payload.url });
      return 'shared';
    } catch {
      // fall through — user cancel or unsupported fields
    }
  }
  if (nav?.clipboard?.writeText) {
    await nav.clipboard.writeText(`${payload.title}\n${payload.text}\n${payload.url}`);
    return 'copied';
  }
  if (typeof window !== 'undefined') {
    window.open(payload.url, '_blank', 'noopener,noreferrer');
    return 'opened';
  }
  return 'copied';
}
