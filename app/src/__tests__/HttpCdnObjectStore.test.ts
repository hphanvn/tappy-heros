import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  evoUploadPathFromKey,
  HttpCdnObjectStore,
  isEvoCdnUploadConfigured,
} from '../adapters/ai/storage/HttpCdnObjectStore.js';

describe('HttpCdnObjectStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports CDN upload configured only when uploadUrl is present', () => {
    expect(isEvoCdnUploadConfigured({ uploadUrl: '' })).toBe(false);
    expect(isEvoCdnUploadConfigured({ uploadUrl: 'https://upload.example' })).toBe(true);
  });

  it('maps orchestrator keys to worker PUT paths', () => {
    expect(evoUploadPathFromKey('evo/hh/c1/q1/v1/l1.bin')).toBe('/evo/hh/c1/q1/l1.bin');
    expect(evoUploadPathFromKey('voice/hh/n1.wav')).toBeNull();
  });

  it('PUTs bytes and returns the worker public URL', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ url: 'https://cdn.kiddoji.com/evo/hh/c1/q1/v1/l1.bin' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const store = new HttpCdnObjectStore({
      uploadUrl: 'https://upload.example',
      uploadToken: 'secret',
      publicBase: 'https://cdn.kiddoji.com',
    });
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const { url } = await store.putPublicAsset(
      'evo/hh/c1/q1/v1/l1.bin',
      bytes,
      'application/octet-stream'
    );
    expect(url).toBe('https://cdn.kiddoji.com/evo/hh/c1/q1/v1/l1.bin');
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(String(fetchMock.mock.calls.at(0)?.at(0))).toBe(
      'https://upload.example/evo/hh/c1/q1/l1.bin'
    );
    const init = fetchMock.mock.calls.at(0)?.at(1) as RequestInit | undefined;
    expect(init?.method).toBe('PUT');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer secret');
  });
});
