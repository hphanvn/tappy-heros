/**
 * Affiliate product thumbnail with ASIN image fallbacks.
 */

import { useMemo, useState } from 'react';
import { Gift } from 'lucide-react';
import {
  resolveAffiliateThumbnail,
  resolveAffiliateThumbnailFallback,
} from '../../domain/coach/RewardAffiliate.js';
import { useT } from '../../i18n/index.js';

export function ProductThumb({
  asin,
  title,
  href,
  soft,
  fill,
  size = 64,
  asLink = true,
}: {
  asin?: string;
  title: string;
  href?: string;
  soft: string;
  fill: string;
  size?: number;
  asLink?: boolean;
}) {
  const sources = useMemo(() => {
    if (!asin) return [] as string[];
    const primary = resolveAffiliateThumbnail({ affiliateAsin: asin });
    const fallback = resolveAffiliateThumbnailFallback(asin);
    return [primary, fallback].filter(Boolean) as string[];
  }, [asin]);

  const t = useT();
  const [idx, setIdx] = useState(0);
  const src = sources[idx];

  const inner = src ? (
    <img
      key={src}
      src={src}
      alt=""
      className="w-full h-full object-cover bg-white"
      loading="lazy"
      onError={() => setIdx((i) => i + 1)}
    />
  ) : (
    <span
      className="flex h-full w-full items-center justify-center"
      style={{ background: soft, color: fill }}
    >
      <Gift className="w-7 h-7" aria-hidden />
    </span>
  );

  const className =
    'shrink-0 block rounded-2xl overflow-hidden ring-1 ring-cream-border bg-cream-lavender';
  const style = { width: size, height: size };

  if (asLink && href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className={className}
        style={style}
        aria-label={t('rewards.openOnAmazon', { title })}
      >
        {inner}
      </a>
    );
  }

  return (
    <span className={className} style={style} aria-hidden>
      {inner}
    </span>
  );
}
