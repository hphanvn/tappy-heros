/**
 * Rewards / Progress kid roster helpers — household cap is 4.
 */

import {
  MAX_HOUSEHOLD_CHILDREN,
  type ChildProfile,
} from '../entities/ChildProfile.js';

/** Living kids shown on Rewards (and similar) — hard-capped at MVP max. */
export function rewardKidsRoster(
  childrenList: ChildProfile[],
  max = MAX_HOUSEHOLD_CHILDREN
): ChildProfile[] {
  if (!Array.isArray(childrenList) || childrenList.length === 0) return [];
  const limit = Math.max(1, Math.min(max, MAX_HOUSEHOLD_CHILDREN));
  return childrenList.slice(0, limit);
}

/** Resolve active kid id from URL / preference / first roster entry. */
export function resolveRewardChildId(
  kids: ChildProfile[],
  requestedChildId?: string | null,
  preferredChildId?: string | null
): string {
  if (kids.length === 0) return '';
  if (requestedChildId && kids.some((c) => c.id === requestedChildId)) {
    return requestedChildId;
  }
  if (preferredChildId && kids.some((c) => c.id === preferredChildId)) {
    return preferredChildId;
  }
  return kids[0]!.id;
}
