/**
 * Affiliate helpers for reward destinations.
 * Soft presentation — commission disclosure, never hard-sell CTAs.
 */

const AFFILIATE_TAG = 'kidoji-20';

/** Amazon product image by ASIN (public CDN pattern). */
export function amazonThumbnailUrl(asin: string, size = 240): string {
  const clean = asin.trim().toUpperCase();
  return `https://images-na.ssl-images-amazon.com/images/P/${clean}.01._AC_SL${size}_.jpg`;
}

export function amazonProductUrl(asin: string): string {
  return `https://www.amazon.com/dp/${asin.trim()}?tag=${AFFILIATE_TAG}`;
}

/** Search link when we only have a gift title (still tagged). */
export function amazonSearchUrl(title: string): string {
  const q = encodeURIComponent(title.trim().slice(0, 80));
  return `https://www.amazon.com/s?k=${q}&tag=${AFFILIATE_TAG}`;
}

export function resolveAffiliateLink(input: {
  affiliateUrl?: string;
  affiliateAsin?: string;
  title: string;
}): string {
  if (input.affiliateUrl?.startsWith('http')) return ensureAffiliateTag(input.affiliateUrl);
  if (input.affiliateAsin) return amazonProductUrl(input.affiliateAsin);
  return amazonSearchUrl(input.title);
}

export function resolveAffiliateThumbnail(input: {
  affiliateAsin?: string;
}): string | null {
  if (!input.affiliateAsin) return null;
  const a = input.affiliateAsin.trim().toUpperCase();
  // Prefer Associate image widget (reliable for real ASINs), then P/ CDN.
  return `https://ws-na.amazon-adsystem.com/widgets/q?_encoding=UTF8&MarketPlace=US&ASIN=${a}&ServiceVersion=20070822&ID=AsinImage&WS=1&Format=_SL250_&tag=${AFFILIATE_TAG}`;
}

export function resolveAffiliateThumbnailFallback(asin: string): string {
  return amazonThumbnailUrl(asin, 250);
}

function ensureAffiliateTag(url: string): string {
  try {
    const u = new URL(url);
    if (!u.searchParams.has('tag')) u.searchParams.set('tag', AFFILIATE_TAG);
    return u.toString();
  } catch {
    return url;
  }
}

export const AFFILIATE_DISCLOSURE =
  'We may earn a small commission if you buy through our gift links — at no extra cost to you.';
