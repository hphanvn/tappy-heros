import { describe, expect, it } from 'vitest';
import { MilestoneReward } from '../domain/entities/MilestoneReward.js';
import {
  buildRoadFocusWindow,
  progressAlongThresholds,
  selectClosestMilestones,
} from '../domain/coach/RewardRoadFocus.js';

function defaults(): MilestoneReward[] {
  return MilestoneReward.getDefaultMilestonesForChild('c1');
}

describe('selectClosestMilestones', () => {
  it('returns three nearest contiguous destinations mid-cycle', () => {
    const pick = selectClosestMilestones(defaults(), 25_000, 3);
    expect(pick.map((m) => m.pointThreshold)).toEqual([20_000, 30_000, 40_000]);
  });

  it('shows the first three when still before tier 1', () => {
    const pick = selectClosestMilestones(defaults(), 500, 3);
    expect(pick.map((m) => m.pointThreshold)).toEqual([10_000, 20_000, 30_000]);
  });

  it('shows the last three near cycle end', () => {
    const pick = selectClosestMilestones(defaults(), 97_000, 3);
    expect(pick.map((m) => m.pointThreshold)).toEqual([80_000, 90_000, 100_000]);
  });
});

describe('progressAlongThresholds', () => {
  it('maps midpoints across multi-segment polyline', () => {
    expect(progressAlongThresholds([10_000, 20_000, 30_000], 15_000)).toBeCloseTo(0.25, 5);
    expect(progressAlongThresholds([10_000, 20_000, 30_000], 25_000)).toBeCloseTo(0.75, 5);
  });
});

describe('buildRoadFocusWindow', () => {
  it('builds a 3-pin window with primary ahead', () => {
    const win = buildRoadFocusWindow(defaults(), 25_000);
    expect(win.focused).toHaveLength(3);
    expect(win.stance).toBe('between');
    expect(win.focused[win.primaryIndex].pointThreshold).toBe(30_000);
    expect(win.pointsToPrimary).toBe(5_000);
  });
});
