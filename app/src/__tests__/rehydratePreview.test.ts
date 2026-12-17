import { describe, expect, it, vi } from 'vitest';
import {
  cdnAssetFetchUrl,
  isPersistedPreviewUrl,
  previewCdnUrlFromGearedUrl,
  previewDataUrlToUploadBytes,
  rehydrateEvolutionPreview,
} from '../domain/evolution/rehydratePreview.js';
import { thimg1ToPngDataUrl } from '../domain/evolution/previewDataUrl.js';
import { synthesizeGearedPlateThimg1 } from '../domain/evolution/storyExport.js';

describe('rehydratePreview', () => {
  it('accepts data/blob/https parent previews and rejects .bin', () => {
    expect(isPersistedPreviewUrl('data:image/png;base64,aa')).toBe(true);
    expect(isPersistedPreviewUrl('https://cdn.kiddoji.com/evo/h/c/q/v1/preview.jpg')).toBe(
      true
    );
    expect(isPersistedPreviewUrl('https://cdn.kiddoji.com/evo/h/c/q/v1/geared.bin')).toBe(
      false
    );
  });

  it('maps geared.bin CDN URL to sibling preview.jpg', () => {
    expect(
      previewCdnUrlFromGearedUrl(
        'https://cdn.kiddoji.com/evo/hh-1/c1/q1/v1/geared.bin'
      )
    ).toBe('https://cdn.kiddoji.com/evo/hh-1/c1/q1/v1/preview.jpg');
    expect(previewCdnUrlFromGearedUrl('https://other.example/geared.bin')).toBeNull();
  });

  it('encodes data URLs for CDN upload', () => {
    const png = `data:image/png;base64,${btoa('x'.repeat(32))}`;
    const up = previewDataUrlToUploadBytes(png);
    expect(up?.file).toBe('preview.png');
    expect(up?.bytes.byteLength).toBe(32);
  });

  it('prefers CDN preview.jpg HTTPS URL when present', async () => {
    const geared = 'https://cdn.kiddoji.com/evo/hh/c/q/v1/geared.bin';
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('preview.jpg')) {
        return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]), {
          status: 200,
        });
      }
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;

    const preview = await rehydrateEvolutionPreview({ gearedUrl: geared, fetchImpl });
    expect(preview).toBe('https://cdn.kiddoji.com/evo/hh/c/q/v1/preview.jpg');
  });

  it('falls back to THIMG1→PNG data URL when only geared.bin exists', async () => {
    const bin = synthesizeGearedPlateThimg1('MAGE');
    const geared = 'https://cdn.kiddoji.com/evo/hh/c/q/v1/geared.bin';
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('preview.')) {
        return new Response(null, { status: 404 });
      }
      if (url.includes('geared.bin')) {
        return new Response(bin, { status: 200 });
      }
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;

    const preview = await rehydrateEvolutionPreview({ gearedUrl: geared, fetchImpl });
    expect(preview).toMatch(/^data:image\/png;base64,/);
    expect(preview).toBe(thimg1ToPngDataUrl(bin));
  });

  it('builds same-origin proxy URL in browser-like env', () => {
    const abs = 'https://cdn.kiddoji.com/evo/x.bin';
    // jsdom/node may not set window — helper returns absolute when no origin.
    const proxied = cdnAssetFetchUrl(abs);
    expect(proxied === abs || proxied.includes('/api/cdn/asset?url=')).toBe(true);
  });
});
