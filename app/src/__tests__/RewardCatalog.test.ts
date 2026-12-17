import { describe, expect, it } from 'vitest';
import { TIER_GIFTS, catalogAffiliateUrl } from '../domain/coach/RewardCatalog.js';
import { MilestoneReward } from '../domain/entities/MilestoneReward.js';

describe('RewardCatalog', () => {
  it('has 10 tiers with real /dp/ affiliate URLs', () => {
    expect(TIER_GIFTS).toHaveLength(10);
    for (const gift of TIER_GIFTS) {
      expect(gift.asin).toMatch(/^[A-Z0-9]{10}$/);
      expect(catalogAffiliateUrl(gift.asin)).toContain(`/dp/${gift.asin}`);
      expect(catalogAffiliateUrl(gift.asin)).toContain('tag=kidoji-20');
    }
  });

  it('default milestones use catalog ASINs and product titles', () => {
    const ms = MilestoneReward.getDefaultMilestonesForChild('c1');
    expect(ms).toHaveLength(10);
    expect(ms[0].affiliateAsin).toBe(TIER_GIFTS[0].asin);
    expect(ms[0].affiliateUrl).toContain(`/dp/${TIER_GIFTS[0].asin}`);
    expect(ms[4].physicalRewardTitle).toMatch(/LEGO/i);
  });
});
