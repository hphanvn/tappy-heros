import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  GEMINI_LLM_ALIAS_MODELS,
  GEMINI_MODELS,
  isGeminiLlmProvider,
  resolveLlmAliasModels,
} from '../adapters/ai/geminiModels.js';
import {
  coachLlmConfigFromEnv,
  coachLlmNetworkErrorMessage,
  normalizeCoachLlmBaseUrl,
} from '../adapters/ai/OpenAiCompatibleAdapter.js';
import {
  GeminiImageAdapter,
  geminiImageConfigFromEnv,
  translateGeminiImagePrompt,
} from '../adapters/ai/image/GeminiImageAdapter.js';

describe('geminiModels', () => {
  it('detects gemini provider from env', () => {
    expect(isGeminiLlmProvider({ VITE_COACH_LLM_PROVIDER: 'gemini' })).toBe(true);
    expect(isGeminiLlmProvider({ VITE_COACH_LLM_PROVIDER: 'google' })).toBe(true);
    expect(isGeminiLlmProvider({ VITE_COACH_LLM_PROVIDER: 'meta' })).toBe(false);
    expect(isGeminiLlmProvider({})).toBe(false);
  });

  it('resolves Gemini alias map for coach + evolution', () => {
    const aliases = resolveLlmAliasModels({ VITE_COACH_LLM_PROVIDER: 'gemini' });
    expect(aliases['evo-class-fast']).toBe(GEMINI_MODELS.flashLite);
    expect(aliases['evo-class-strong']).toBe(GEMINI_MODELS.flash);
    expect(aliases['coach-fast']).toBe(GEMINI_MODELS.flashLite);
    expect(aliases).toEqual(GEMINI_LLM_ALIAS_MODELS);
  });

  it('coachLlmConfigFromEnv attaches Gemini aliases', () => {
    const cfg = coachLlmConfigFromEnv({
      VITE_COACH_LLM_PROVIDER: 'gemini',
      VITE_COACH_LLM_BASE_URL: 'http://127.0.0.1:8787/v1',
      VITE_COACH_LLM_API_KEY: 'dev-gemini-token',
    });
    expect(cfg).not.toBeNull();
    expect(cfg?.aliasModels?.['evo-class-fast']).toBe('gemini-3.5-flash-lite');
    expect(cfg?.aliasModels?.['coach-strong']).toBe('gemini-3.8-flash');
  });

  it('coachLlmConfigFromEnv returns null without gateway env', () => {
    expect(coachLlmConfigFromEnv({})).toBeNull();
  });

  it('rewrites tappy-heroes PWA host to gemini-gateway on same account', () => {
    expect(
      normalizeCoachLlmBaseUrl(
        'https://tappy-heroes.example-account.workers.dev/v1'
      )
    ).toBe('https://tappyheroes-gemini-gateway.example-account.workers.dev/v1');

    const cfg = coachLlmConfigFromEnv({
      VITE_COACH_LLM_PROVIDER: 'gemini',
      VITE_COACH_LLM_BASE_URL:
        'https://tappy-heroes.example-account.workers.dev/v1',
      VITE_COACH_LLM_API_KEY: 'token',
    });
    expect(cfg?.baseUrl).toBe(
      'https://tappyheroes-gemini-gateway.example-account.workers.dev/v1'
    );
  });

  it('leaves a real gemini-gateway URL alone', () => {
    const url =
      'https://tappyheroes-gemini-gateway.example-account.workers.dev/v1';
    expect(normalizeCoachLlmBaseUrl(url)).toBe(url);
  });

  it('maps Safari Load failed to a clear gateway hint', () => {
    expect(coachLlmNetworkErrorMessage(new Error('Load failed'))).toMatch(
      /gemini-gateway/i
    );
  });
});

describe('GeminiImageAdapter', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('geminiImageConfigFromEnv requires base + key', () => {
    expect(geminiImageConfigFromEnv({})).toBeNull();
  });

  it('translates prompts without Midjourney weight syntax', () => {
    expect(translateGeminiImagePrompt('hero --ar 1:1 ::2', 'cel')).toContain('cel');
    expect(translateGeminiImagePrompt('hero --ar 1:1', 'cel')).not.toMatch(/--ar/);
    const facePrompt = translateGeminiImagePrompt('young scientist', 'tappy_25d_v1', {
      hasFace: true,
    });
    expect(facePrompt).toMatch(/same child/i);
    expect(facePrompt).toMatch(/comic\/anime/i);
    expect(facePrompt).toMatch(/dream-career/i);
    expect(facePrompt).toMatch(/not photorealistic/i);
  });

  it('sends face bytes and hub plate size to the gateway', async () => {
    const b64 = btoa('png-bytes');
    const fetchImpl = vi.fn(
      async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          image?: string;
          mime?: string;
          prompt?: string;
          size?: string;
        };
        expect(body.image).toBeTruthy();
        expect(body.mime).toBe('image/jpeg');
        expect(body.prompt).toMatch(/SAME CHILD/i);
        expect(body.size).toBe('160x240');
        return new Response(JSON.stringify({ data: [{ b64_json: b64, mime: 'image/png' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    );
    const adapter = new GeminiImageAdapter(
      { baseUrl: 'http://gw/v1', apiKey: 'token', modelId: GEMINI_MODELS.image },
      fetchImpl as unknown as typeof fetch
    );
    const result = await adapter.generate({
      modelAlias: 'evo-face-25d',
      brief: 'young knight celebrating',
      stylePresetId: 'tappy_25d_v1',
      referenceFace: { bytes: new Uint8Array([1, 2, 3, 4]), mime: 'image/jpeg' },
      size: { w: 160, h: 240 },
      idempotencyKey: 'face-1',
    });
    expect(result.meta.providerId).toBe('gemini-image');
    expect(fetchImpl).toHaveBeenCalled();
  });

  it('maps HTTP 429 to gemini_image_quota', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    const adapter = new GeminiImageAdapter(
      { baseUrl: 'http://gw/v1', apiKey: 'token', modelId: GEMINI_MODELS.image },
      fetchImpl as unknown as typeof fetch
    );
    await expect(
      adapter.generate({
        modelAlias: 'evo-face-25d',
        brief: 'scholar',
        stylePresetId: 'cel',
        size: { w: 160, h: 240 },
        idempotencyKey: 'q1',
      })
    ).rejects.toThrow(/gemini_image_quota/);
  });

  it('generate returns PNG bytes from gateway', async () => {
    const b64 = btoa('png-bytes');
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ b64_json: b64, mime: 'image/png' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );
    const adapter = new GeminiImageAdapter(
      {
        baseUrl: 'http://gw/v1',
        apiKey: 'token',
        modelId: GEMINI_MODELS.image,
      },
      fetchImpl as unknown as typeof fetch
    );

    const result = await adapter.generate({
      modelAlias: 'evo-face-25d',
      brief: 'Ember level 2',
      stylePresetId: 'cel',
      size: { w: 320, h: 240 },
      idempotencyKey: 'k1',
    });

    expect(result.mime).toBe('image/png');
    expect(new TextDecoder().decode(result.pngOrWebp)).toBe('png-bytes');
    expect(result.meta.providerId).toBe('gemini-image');
    expect(fetchImpl).toHaveBeenCalledWith(
      'http://gw/v1/images/generations',
      expect.objectContaining({ method: 'POST' })
    );
  });
});
