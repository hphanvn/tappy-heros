/**
 * Rebuild a parent-facing preview when companion MQTT stripped the data URL.
 * Prefer a CDN preview.jpg/png next to geared.bin; else fetch THIMG1 .bin via
 * the same-origin /api/cdn/asset proxy (R2 has no CORS) and convert to PNG.
 */

import {
  base64ToBytes,
  thimg1ToPngDataUrl,
} from './previewDataUrl.js';
import type { EvolutionClassId } from './types.js';

const CDN_PUBLIC_PREFIX = 'https://cdn.kiddoji.com/';

/** True for browser <img> / syncable parent preview URLs (data, blob, or CDN raster). */
export function isPersistedPreviewUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('data:image/')) return true;
  if (url.startsWith('blob:')) return true;
  if (/\.bin(\?|$)/i.test(url)) return false;
  return /^https?:\/\//i.test(url);
}

/** Map hub geared.bin CDN URL → sibling preview.jpg (uploaded for parent UI). */
export function previewCdnUrlFromGearedUrl(gearedUrl: string): string | null {
  const trimmed = gearedUrl.trim();
  if (!trimmed.startsWith(CDN_PUBLIC_PREFIX)) return null;
  if (!/\/geared\.bin(\?|$)/i.test(trimmed)) return null;
  return trimmed.replace(/\/geared\.bin(\?|$)/i, '/preview.jpg$1');
}

export function cdnAssetFetchUrl(absoluteCdnUrl: string): string {
  if (
    typeof window !== 'undefined' &&
    window.location?.origin &&
    absoluteCdnUrl.startsWith(CDN_PUBLIC_PREFIX)
  ) {
    return `${window.location.origin}/api/cdn/asset?url=${encodeURIComponent(absoluteCdnUrl)}`;
  }
  return absoluteCdnUrl;
}

async function fetchCdnBytes(
  absoluteCdnUrl: string,
  fetchImpl: typeof fetch
): Promise<Uint8Array | null> {
  try {
    const res = await fetchImpl(cdnAssetFetchUrl(absoluteCdnUrl), {
      method: 'GET',
      cache: 'force-cache',
    });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > 0 ? buf : null;
  } catch {
    return null;
  }
}

/**
 * Resolve a syncable parent preview for a look that already has CDN hub plates.
 * Returns null when nothing usable is on the CDN (caller keeps ClassKit fallback).
 */
export async function rehydrateEvolutionPreview(opts: {
  gearedUrl?: string;
  classId?: EvolutionClassId | string;
  fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const gearedUrl = (opts.gearedUrl ?? '').trim();
  if (!gearedUrl.startsWith('https://') && !gearedUrl.startsWith('http://')) {
    return null;
  }
  const fetchImpl = opts.fetchImpl ?? fetch.bind(globalThis);

  // 1) Sibling preview.jpg / preview.png written at generation time (MQTT-safe HTTPS).
  const previewJpg = previewCdnUrlFromGearedUrl(gearedUrl);
  if (previewJpg) {
    for (const candidate of [
      previewJpg,
      previewJpg.replace(/\/preview\.jpg(\?|$)/i, '/preview.png$1'),
    ]) {
      const bytes = await fetchCdnBytes(candidate, fetchImpl);
      if (bytes && bytes.byteLength > 16) {
        // Keep the HTTPS URL — <img src> does not need CORS; stays small in IDB/MQTT.
        return candidate;
      }
    }
  }

  // 2) Legacy: only geared.bin on CDN — decode THIMG1 → local PNG data URL.
  if (/\.bin(\?|$)/i.test(gearedUrl)) {
    const bin = await fetchCdnBytes(gearedUrl, fetchImpl);
    if (bin && bin.byteLength > 32) {
      try {
        return thimg1ToPngDataUrl(bin);
      } catch {
        /* invalid plate */
      }
    }
  }

  return null;
}

/** Encode a data:image URL to raw bytes for CDN upload. */
export function previewDataUrlToUploadBytes(
  previewDataUrl: string
): { bytes: Uint8Array; file: 'preview.jpg' | 'preview.png'; contentType: string } | null {
  if (!previewDataUrl.startsWith('data:image/')) return null;
  try {
    const bytes = base64ToBytes(previewDataUrl);
    if (bytes.byteLength < 16) return null;
    if (previewDataUrl.startsWith('data:image/jpeg')) {
      return { bytes, file: 'preview.jpg', contentType: 'image/jpeg' };
    }
    return { bytes, file: 'preview.png', contentType: 'image/png' };
  } catch {
    return null;
  }
}
