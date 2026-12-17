/**
 * Pre-pipeline safety checks (architecture §0.5.6 stage 1).
 * Face moderation is optional — missing provider = allow (ClassKit path has no face).
 */

import type { IModerationProvider } from '../ports/IModerationProvider.js';

export type SafetyGateResult =
  | { ok: true }
  | { ok: false; stage: 'face' | 'text'; reason?: string };

export async function runSafetyGate(opts: {
  moderation?: IModerationProvider | null;
  faceBytes?: Uint8Array;
  faceMime?: string;
  questTitle?: string;
}): Promise<SafetyGateResult> {
  const mod = opts.moderation;
  if (!mod) return { ok: true };

  if (opts.faceBytes && opts.faceBytes.byteLength > 0 && mod.checkImage) {
    const face = await mod.checkImage(opts.faceBytes, opts.faceMime ?? 'image/png');
    if (!face.allowed) {
      return { ok: false, stage: 'face', reason: face.reason ?? 'face_blocked' };
    }
  }

  if (opts.questTitle && mod.checkText) {
    const text = await mod.checkText(opts.questTitle);
    if (!text.allowed) {
      return { ok: false, stage: 'text', reason: text.reason ?? 'text_blocked' };
    }
  }

  return { ok: true };
}
