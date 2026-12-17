import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker from '../../../workers/meta-model-gateway/src/index.ts';

describe('meta-model-gateway', () => {
  const env = {
    META_UPSTREAM_BASE: 'https://meta.example/v1',
    META_MODEL_API_KEY: 'meta-secret',
    META_GATEWAY_TOKEN: 'gw-token',
  };

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects missing bearer', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/chat/completions', { method: 'POST', body: '{}' }),
      env
    );
    expect(res.status).toBe(401);
  });

  it('routes chat completions upstream', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: '{"model":"muse-spark-1.3"}',
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://meta.example/v1/chat/completions',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('routes images/edits upstream', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/images/edits', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'multipart/form-data' },
        body: new ArrayBuffer(8),
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://meta.example/v1/images/edits',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('404s unknown paths', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/unknown', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token' },
        body: '{}',
      }),
      env
    );
    expect(res.status).toBe(404);
  });
});
