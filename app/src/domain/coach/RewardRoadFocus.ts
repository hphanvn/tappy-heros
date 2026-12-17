/**
 * Reward road focus window — keep the map readable on mobile.
 *
 * Show the three milestone destinations closest to current points so the
 * horizontal road can stay curvy without listing all 10 tiers.
 */

import type { MilestoneReward } from '../entities/MilestoneReward.js';

export const ROAD_FOCUS_COUNT = 3;

export interface RoadFocusWindow {
  /** Up to three milestones nearest the traveler. */
  focused: MilestoneReward[];
  /** Index of the next destination to chase within `focused`. */
  primaryIndex: number;
  /**
   * 0..1 progress along the focused polyline (pin0 → pin1 → pin2),
   * derived from balance vs thresholds.
   */
  segmentProgress: number;
  /** Points still needed to reach the primary destination; 0 if unlocked. */
  pointsToPrimary: number;
  stance: 'before' | 'between' | 'at' | 'beyond';
}

function byThreshold(a: MilestoneReward, b: MilestoneReward): number {
  return a.pointThreshold - b.pointThreshold;
}

/**
 * Pick a contiguous window of N milestones centered on the traveler.
 * Keeps the curvy road readable and always spans “behind → ahead” when possible.
 */
export function selectClosestMilestones(
  milestones: MilestoneReward[],
  balance: number,
  count = ROAD_FOCUS_COUNT
): MilestoneReward[] {
  const sorted = [...milestones].sort(byThreshold);
  if (sorted.length <= count) return sorted;

  // First threshold strictly ahead of balance (or past the end).
  let aheadIdx = sorted.findIndex((m) => m.pointThreshold > balance);
  if (aheadIdx < 0) aheadIdx = sorted.length;

  // Anchor just behind the traveler, then take `count` contiguous pins.
  let start = Math.max(0, Math.min(sorted.length - count, aheadIdx - 1));
  // At the very start, keep the opening trio.
  if (balance < sorted[0].pointThreshold) start = 0;
  return sorted.slice(start, start + count);
}

/** Map balance onto progress 0..1 across an ordered threshold polyline. */
export function progressAlongThresholds(thresholds: number[], balance: number): number {
  if (thresholds.length === 0) return 0;
  if (thresholds.length === 1) {
    return balance >= thresholds[0] ? 1 : Math.min(0.95, balance / Math.max(1, thresholds[0]));
  }
  const lo = thresholds[0];
  const hi = thresholds[thresholds.length - 1];
  if (balance <= lo) return 0;
  if (balance >= hi) return 1;

  const segs = thresholds.length - 1;
  for (let i = 0; i < segs; i++) {
    const a = thresholds[i];
    const b = thresholds[i + 1];
    if (balance <= b || i === segs - 1) {
      const local = (balance - a) / Math.max(1, b - a);
      return (i + Math.max(0, Math.min(1, local))) / segs;
    }
  }
  return 1;
}

export function buildRoadFocusWindow(
  milestones: MilestoneReward[],
  balance: number
): RoadFocusWindow {
  const focused = selectClosestMilestones(milestones, balance, ROAD_FOCUS_COUNT);
  if (focused.length === 0) {
    return {
      focused: [],
      primaryIndex: 0,
      segmentProgress: 0,
      pointsToPrimary: 0,
      stance: 'before',
    };
  }

  const thresholds = focused.map((m) => m.pointThreshold);
  const lo = thresholds[0];
  const hi = thresholds[thresholds.length - 1];
  const segmentProgress = progressAlongThresholds(thresholds, balance);

  let stance: RoadFocusWindow['stance'] = 'between';
  if (balance < lo) stance = 'before';
  else if (balance > hi) stance = 'beyond';
  else if (thresholds.includes(balance)) stance = 'at';

  const aheadIdx = focused.findIndex((m) => m.pointThreshold > balance);
  const primaryIndex = aheadIdx >= 0 ? aheadIdx : focused.length - 1;
  const primaryMs = focused[primaryIndex];

  return {
    focused,
    primaryIndex,
    segmentProgress,
    pointsToPrimary: Math.max(0, primaryMs.pointThreshold - balance),
    stance,
  };
}
