import { describe, expect, it } from 'vitest';
import {
  amazonProductUrl,
  amazonSearchUrl,
  amazonThumbnailUrl,
  resolveAffiliateLink,
} from '../domain/coach/RewardAffiliate.js';

describe('RewardAffiliate', () => {
  it('builds tagged product and search links', () => {
    expect(amazonProductUrl('B00NHQF65S')).toContain('tag=kidoji-20');
    expect(amazonProductUrl('B00NHQF65S')).toContain('/dp/B00NHQF65S');
    expect(amazonSearchUrl('science kit')).toContain('tag=kidoji-20');
    expect(amazonThumbnailUrl('B00NHQF65S')).toContain('B00NHQF65S');
  });

  it('prefers asin product url then search fallback', () => {
    expect(resolveAffiliateLink({ affiliateAsin: 'B00NHQF65S', title: 'LEGO' })).toContain(
      '/dp/B00NHQF65S'
    );
    expect(resolveAffiliateLink({ title: 'Family board game' })).toContain('/s?k=');
  });
});
