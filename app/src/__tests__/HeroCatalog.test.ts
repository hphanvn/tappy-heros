import { describe, expect, it } from 'vitest';
import {
  BUDDY_LOOKS,
  DEFAULT_STOCK_HERO_SLUG,
  HERO_CATALOG,
  genderFromHeroSlug,
  heroBySlug,
  heroCompanionName,
  heroLabel,
  heroStageArtUrl,
  lookFromHeroSlug,
  normalizeHeroSlug,
  stockBuddySlug,
} from '../domain/heroes/HeroCatalog.js';

describe('HeroCatalog', () => {
  it('defaults stock buddy to boy_primary', () => {
    expect(DEFAULT_STOCK_HERO_SLUG).toBe('boy_primary');
    expect(normalizeHeroSlug(undefined)).toBe('boy_primary');
  });

  it('ships boy/girl nest buddies for each look and age bracket', () => {
    expect(BUDDY_LOOKS).toEqual([
      'fair',
      'se_asian',
      'east_asian',
      'south_asian',
      'black',
      'latine',
      'mena',
    ]);
    // 2 genders × 7 looks × 3 ages
    expect(HERO_CATALOG).toHaveLength(42);
    expect(HERO_CATALOG[0].slug).toBe('boy_early');
    expect(HERO_CATALOG[0].artStage1).toBe('/heroes/boy_early/stage1.png');
    expect(HERO_CATALOG.some((h) => h.slug === 'girl_black_primary')).toBe(true);
    expect(HERO_CATALOG.some((h) => h.slug === 'boy_se_asian_early')).toBe(true);
  });

  it('maps gender + age (+ look) to the matching nest slug', () => {
    expect(stockBuddySlug('boy', 'EARLY_3_5')).toBe('boy_early');
    expect(stockBuddySlug('girl', 'PRIMARY_6_8')).toBe('girl_primary');
    expect(stockBuddySlug('girl', 'PRETEEN_9_12')).toBe('girl_preteen');
    expect(stockBuddySlug('boy', 'PRIMARY_6_8', 'fair')).toBe('boy_primary');
    expect(stockBuddySlug('girl', 'PRIMARY_6_8', 'black')).toBe('girl_black_primary');
    expect(stockBuddySlug('boy', 'EARLY_3_5', 'se_asian')).toBe('boy_se_asian_early');
    expect(genderFromHeroSlug('girl_early')).toBe('girl');
    expect(lookFromHeroSlug('boy_primary')).toBe('fair');
    expect(lookFromHeroSlug('girl_latine_preteen')).toBe('latine');
  });

  it('maps legacy creature / dragon slugs to boy_primary', () => {
    expect(normalizeHeroSlug('dragon')).toBe('boy_primary');
    expect(normalizeHeroSlug('phoenix')).toBe('boy_primary');
    expect(normalizeHeroSlug('unicorn')).toBe('boy_primary');
    expect(normalizeHeroSlug('kitsune')).toBe('boy_primary');
    expect(heroBySlug('phoenix').slug).toBe('boy_primary');
    expect(heroLabel('unicorn')).toBe('Boy · 6–8');
  });

  it('uses single-frame stock art regardless of stage', () => {
    expect(heroStageArtUrl('boy_primary', 1)).toBe('/heroes/boy_primary/stage1.png');
    expect(heroStageArtUrl('boy_primary', 5)).toBe('/heroes/boy_primary/stage1.png');
    expect(heroStageArtUrl('dragon', 3)).toBe('/heroes/boy_primary/stage1.png');
    expect(heroStageArtUrl('boy_black_primary', 1)).toBe('/heroes/boy_black_primary/stage1.png');
    expect(heroCompanionName('girl_primary')).toBe('Buddy');
  });
});
