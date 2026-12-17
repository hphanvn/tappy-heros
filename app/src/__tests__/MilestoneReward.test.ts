import { describe, it, expect } from 'vitest';
import { MilestoneReward } from '../domain/entities/MilestoneReward.js';

describe('MilestoneReward Domain Entity', () => {
  it('instantiates valid 10,000-point interval milestone tiers', () => {
    const ms = new MilestoneReward({
      milestoneId: 'ms-1',
      childId: 'child-1',
      pointThreshold: 50000,
      tier: 5,
      virtualReward: 'Mid-Cycle Evolution',
      physicalRewardTitle: 'LEGO Space Shuttle',
      isClaimed: false
    });

    expect(ms.pointThreshold).toBe(50000);
    expect(ms.tier).toBe(5);
    expect(ms.isClaimed).toBe(false);
  });

  it('rejects thresholds that are not multiples of 10,000 or outside 10k-100k', () => {
    expect(() => new MilestoneReward({
      milestoneId: 'ms-bad',
      childId: 'child-1',
      pointThreshold: 15000,
      tier: 1,
      virtualReward: 'Bad',
      physicalRewardTitle: 'Bad',
      isClaimed: false
    })).toThrowError(/multiple of 10,000/);

    expect(() => new MilestoneReward({
      milestoneId: 'ms-bad',
      childId: 'child-1',
      pointThreshold: 110000,
      tier: 11,
      virtualReward: 'Bad',
      physicalRewardTitle: 'Bad',
      isClaimed: false
    })).toThrowError();
  });

  it('evaluates unlocked state against child point balances correctly', () => {
    const ms = new MilestoneReward({
      milestoneId: 'ms-3',
      childId: 'child-1',
      pointThreshold: 30000,
      tier: 3,
      virtualReward: 'Silver Shield Frame',
      physicalRewardTitle: 'Science Kit',
      isClaimed: false
    });

    expect(ms.isUnlocked(25000)).toBe(false);
    expect(ms.isUnlocked(30000)).toBe(true);
    expect(ms.isUnlocked(45000)).toBe(true);
  });

  it('allows claiming once and records claim timestamp', () => {
    const ms = new MilestoneReward({
      milestoneId: 'ms-1',
      childId: 'child-1',
      pointThreshold: 10000,
      tier: 1,
      virtualReward: 'Bronze Badge',
      physicalRewardTitle: 'Sticker Pack',
      isClaimed: false
    });

    ms.claim();
    expect(ms.isClaimed).toBe(true);
    expect(ms.claimedAt).toBeDefined();

    expect(() => ms.claim()).toThrowError(/already been claimed/);
  });

  it('generates 10 default milestone tiers for child profiles', () => {
    const defaults = MilestoneReward.getDefaultMilestonesForChild('child-leo');
    expect(defaults).toHaveLength(10);
    expect(defaults[0].pointThreshold).toBe(10000);
    expect(defaults[9].pointThreshold).toBe(100000);
    expect(defaults[4].tier).toBe(5);
  });
});
