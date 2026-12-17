import { describe, expect, it } from 'vitest';
import {
  refreshRewardAffiliate,
  suggestRewardItemsRules,
} from '../domain/coach/RewardSuggestService.js';
import { TIER_GIFTS } from '../domain/coach/RewardCatalog.js';

describe('suggestRewardItemsRules', () => {
  it('returns age-fit suggestions for a primary-age tier', () => {
    const list = suggestRewardItemsRules({
      tier: 5,
      ageBracket: 'PRIMARY_6_8',
      childName: 'Ava',
      count: 4,
    });
    expect(list).toHaveLength(4);
    expect(list[0].title.length).toBeGreaterThan(3);
    expect(list[0].budgetHintCents).toBeGreaterThan(0);
    expect(list.every((s) => s.source === 'rules')).toBe(true);
  });

  it('skips the current title when provided', () => {
    const first = suggestRewardItemsRules({
      tier: 3,
      ageBracket: 'EARLY_3_5',
      childName: 'Sam',
      count: 1,
    })[0];
    const next = suggestRewardItemsRules({
      tier: 3,
      ageBracket: 'EARLY_3_5',
      childName: 'Sam',
      currentTitle: first.title,
      count: 2,
    });
    expect(next.every((s) => s.title !== first.title)).toBe(true);
  });
});

describe('refreshRewardAffiliate', () => {
  it('matches catalog titles to real /dp/ ASINs', async () => {
    const gift = TIER_GIFTS[4];
    const result = await refreshRewardAffiliate({
      title: gift.title,
      tier: 5,
      ageBracket: 'PRIMARY_6_8',
      childName: 'Ava',
      pointThreshold: 50000,
    });
    expect(result.source).toBe('catalog');
    expect(result.affiliateAsin).toBe(gift.asin);
    expect(result.affiliateUrl).toContain(`/dp/${gift.asin}`);
  });

  it('falls back to a tagged Amazon search for custom titles', async () => {
    const result = await refreshRewardAffiliate({
      title: 'Glow-in-the-dark constellation projector',
      tier: 4,
      ageBracket: 'PRIMARY_6_8',
      childName: 'Leo',
      pointThreshold: 40000,
    });
    expect(result.source).toBe('search');
    expect(result.affiliateAsin).toBeUndefined();
    expect(result.affiliateUrl).toContain('/s?k=');
    expect(result.affiliateUrl).toContain('tag=kidoji-20');
    expect(result.affiliateUrl.toLowerCase()).toContain('constellation');
  });
});
