/**
 * Merge per-child evolution maps without clobbering a newer in-flight look.
 * Prefer the entry with the greater `updatedAt` (generation / approve wins over stale edits).
 *
 * When the newer entry omitted parent rasters (companion MQTT strip / .bin-only
 * snapshot), keep the loser's preview / seed so Chrome→homescreen does not wipe
 * a look that was already generated on this device.
 */

import type { TaskEvolutionState } from './types.js';
import { isPersistedPreviewUrl } from './rehydratePreview.js';

function withPreservedPreviews(
  winner: TaskEvolutionState,
  loser: TaskEvolutionState
): TaskEvolutionState {
  let next = winner;
  if (!isPersistedPreviewUrl(winner.previewDataUrl) && isPersistedPreviewUrl(loser.previewDataUrl)) {
    next = { ...next, previewDataUrl: loser.previewDataUrl };
  }
  if (
    !isPersistedPreviewUrl(winner.seedPreviewDataUrl) &&
    isPersistedPreviewUrl(loser.seedPreviewDataUrl)
  ) {
    next = { ...next, seedPreviewDataUrl: loser.seedPreviewDataUrl };
  }
  return next;
}

export function mergeEvolutionByChildId(
  base?: Record<string, TaskEvolutionState>,
  incoming?: Record<string, TaskEvolutionState>
): Record<string, TaskEvolutionState> | undefined {
  if (!base && !incoming) return undefined;
  if (!base) return { ...incoming };
  if (!incoming) return { ...base };

  const keys = new Set([...Object.keys(base), ...Object.keys(incoming)]);
  const out: Record<string, TaskEvolutionState> = {};
  for (const key of keys) {
    const left = base[key];
    const right = incoming[key];
    if (!left) {
      out[key] = right!;
      continue;
    }
    if (!right) {
      out[key] = left;
      continue;
    }
    const preferRight = (right.updatedAt ?? 0) >= (left.updatedAt ?? 0);
    const winner = preferRight ? right : left;
    const loser = preferRight ? left : right;
    out[key] = withPreservedPreviews(winner, loser);
  }
  return out;
}
