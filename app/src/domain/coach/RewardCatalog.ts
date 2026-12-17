/**
 * Curated real Amazon products for milestone gifts (affiliate-tagged).
 * Each ASIN maps to a real /dp/ product page parents can open.
 */

import { amazonProductUrl, amazonThumbnailUrl } from './RewardAffiliate.js';

export interface CatalogGift {
  title: string;
  asin: string;
  /** Soft planning budget in cents */
  priceCents: number;
  virtualReward: string;
}

/** Tier 1..10 — real catalog products for affiliate earnings. */
export const TIER_GIFTS: CatalogGift[] = [
  {
    title: 'Melissa & Doug Favorite Things Scratch Art Notes',
    asin: 'B000CBSNKQ',
    priceCents: 999,
    virtualReward: 'Quest cheer badge',
  },
  {
    title: 'National Geographic Kids First Big Book of Why',
    asin: 'B00A2HD40U',
    priceCents: 1499,
    virtualReward: 'Quest streak stamp',
  },
  {
    title: 'National Geographic Mega Science Kit',
    asin: 'B08CJ6B7XX',
    priceCents: 2499,
    virtualReward: 'Adventure art theme pack',
  },
  {
    title: 'Ticket to Ride — First Journey board game',
    asin: 'B01LXCS9YQ',
    priceCents: 2999,
    virtualReward: 'Weekend raid badge pack',
  },
  {
    title: 'LEGO Classic Large Creative Brick Box 10698',
    asin: 'B00NHQF65S',
    priceCents: 4999,
    virtualReward: 'Adventure celebration',
  },
  {
    title: 'Osmo Genius Starter Kit for iPad',
    asin: 'B01B1VCISQ',
    priceCents: 5999,
    virtualReward: 'Shelf-worthy hero badge',
  },
  {
    title: 'Adjustable kids inline skates',
    asin: 'B07G5J5L7M',
    priceCents: 4500,
    virtualReward: 'Mythic quest chime',
  },
  {
    title: 'Makeblock mBot robot kit',
    asin: 'B07PP5W7HT',
    priceCents: 7500,
    virtualReward: 'Weekend raid banner',
  },
  {
    title: 'Donner soprano ukulele beginner kit',
    asin: 'B07Q9MCLRZ',
    priceCents: 8500,
    virtualReward: 'Diamond quest title',
  },
  {
    title: 'LEGO City police adventure set',
    asin: 'B09SW1BJ4K',
    priceCents: 15000,
    virtualReward: 'Grand Champion crown',
  },
];

export function catalogGiftForTier(tier: number): CatalogGift {
  const idx = Math.max(0, Math.min(TIER_GIFTS.length - 1, tier - 1));
  return TIER_GIFTS[idx];
}

export function catalogAffiliateUrl(asin: string): string {
  return amazonProductUrl(asin);
}

/** Associate image widget — works for real catalog ASINs. */
export function catalogThumbnailUrl(asin: string): string {
  const a = asin.trim().toUpperCase();
  return `https://ws-na.amazon-adsystem.com/widgets/q?_encoding=UTF8&MarketPlace=US&ASIN=${a}&ServiceVersion=20070822&ID=AsinImage&WS=1&Format=_SL250_&tag=kidoji-20`;
}

export function catalogThumbnailCandidates(asin: string): string[] {
  const a = asin.trim().toUpperCase();
  return [catalogThumbnailUrl(a), amazonThumbnailUrl(a, 250)];
}
