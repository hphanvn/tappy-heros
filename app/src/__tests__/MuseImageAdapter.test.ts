import { describe, it, expect, vi } from 'vitest';
import {
  MuseImageAdapter,
  museImageConfigFromEnv,
  translateMusePrompt,
} from '../adapters/ai/image/MuseImageAdapter.js';
import { ClassKitAdapter } from '../adapters/ai/image/ClassKitAdapter.js';
import { ImageGenRouter } from '../adapters/ai/image/ImageGenRouter.js';

describe('MuseImageAdapter', () => {
  it('does not reuse Gemini coach gateway as Muse (avoids double quota burn)', () => {
    expect(
      museImageConfigFromEnv({
        VITE_COACH_LLM_PROVIDER: 'gemini',
        VITE_COACH_LLM_BASE_URL: 'https://tappyheroes-gemini-gateway.example/v1',
        VITE_COACH_LLM_API_KEY: 'tok',
      })
    ).toBeNull();
  });

  it('strips vendor weight syntax from prompts', () => {
    const out = translateMusePrompt('hero --v 6 ::2 sharp', 'tappy_25d_v1');
    expect(out).not.toMatch(/--v/);
    expect(out).toContain('tappy_25d_v1');
  });

  it('skips evo-kit-only so ClassKit can serve', async () => {
    const muse = new MuseImageAdapter({
      baseUrl: 'https://gw.example/v1',
      apiKey: 'tok',
    });
    await expect(
      muse.generate({
        modelAlias: 'evo-kit-only',
        brief: 'kid hero',
        stylePresetId: 'tappy_25d_v1',
        size: { w: 200, h: 240 },
        idempotencyKey: 'k1',
      })
    ).rejects.toThrow(/muse_image_skips_kit_alias/);
  });

  it('requires face for edit path', async () => {
    const muse = new MuseImageAdapter({
      baseUrl: 'https://gw.example/v1',
      apiKey: 'tok',
    });
    await expect(
      muse.generate({
        modelAlias: 'evo-face-25d',
        brief: 'kid hero',
        stylePresetId: 'tappy_25d_v1',
        size: { w: 200, h: 240 },
        idempotencyKey: 'k2',
      })
    ).rejects.toThrow(/muse_image_requires_face/);
  });

  it('posts edits and returns PNG bytes when gateway responds', async () => {
    const pngB64 = btoa('fake-png-bytes');
    const fetchImpl = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ b64_json: pngB64 }] }), { status: 200 })
    );
    const muse = new MuseImageAdapter(
      { baseUrl: 'https://gw.example/v1', apiKey: 'tok' },
      fetchImpl as unknown as typeof fetch
    );
    const result = await muse.generate({
      modelAlias: 'evo-face-25d',
      brief: 'kid warrior',
      stylePresetId: 'tappy_25d_v1',
      referenceFace: { bytes: new Uint8Array([1, 2, 3]), mime: 'image/jpeg' },
      size: { w: 200, h: 240 },
      idempotencyKey: 'k3',
    });
    expect(result.meta.providerId).toBe('muse-image');
    expect(result.meta.modelId).toBe('muse-image-1.0');
    expect(new TextDecoder().decode(result.pngOrWebp)).toBe('fake-png-bytes');
    expect(fetchImpl).toHaveBeenCalledOnce();
    const calls = fetchImpl.mock.calls as unknown as Array<[unknown, ...unknown[]]>;
    expect(String(calls[0]?.[0])).toContain('/images/edits');
  });

  it('router falls back to ClassKit when Muse lacks face', async () => {
    const muse = new MuseImageAdapter({
      baseUrl: 'https://gw.example/v1',
      apiKey: 'tok',
    });
    const router = new ImageGenRouter([muse, new ClassKitAdapter()], [
      'evo-face-25d',
      'evo-kit-only',
    ]);
    const result = await router.generate({
      modelAlias: 'evo-face-25d',
      brief: 'kid hero',
      stylePresetId: 'tappy_25d_v1',
      size: { w: 200, h: 240 },
      idempotencyKey: 'k4',
    });
    expect(result.meta.providerId).toBe('classkit');
  });
});
