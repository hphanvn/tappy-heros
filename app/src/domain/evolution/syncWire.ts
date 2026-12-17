/**
 * Build HOUSEHOLD_STATE_SYNC `quests[].evolution` from per-child TaskEvolutionState.
 */

import { toEvolutionSyncWire } from './schemas.js';
import type { EvolutionSyncWire, TaskEvolutionState } from './types.js';

/**
 * Only parent-approved `ready` looks sync to the hub (with assets).
 * generating / awaiting_approval / failed / rejected return undefined —
 * HouseholdQuestSync omits that kid’s quest row unless today’s completion
 * is open (keeps is_completed on the wire after hub NFC).
 */
export function evolutionSyncFragmentForChild(
  state: TaskEvolutionState | undefined,
  opts?: { includeAssets?: boolean; inCollection?: boolean }
): EvolutionSyncWire | undefined {
  if (!state || state.status === 'idle') return undefined;

  if ((state.status === 'ready' || opts?.inCollection) && state.manifest) {
    return toEvolutionSyncWire({ ...state.manifest, status: 'ready' }, opts);
  }

  // Pending (baking / waiting on parent) and terminal non-ready — do not sync art.
  return undefined;
}
