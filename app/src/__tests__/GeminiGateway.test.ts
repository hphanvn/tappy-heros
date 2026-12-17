import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker from '../../../workers/gemini-gateway/src/index.ts';

describe('gemini-gateway', () => {
  const env = {
    GEMINI_API_KEY: 'gemini-secret',
    GEMINI_GATEWAY_TOKEN: 'gw-token',
    GEMINI_OPENAI_BASE: 'https://gemini.example/v1beta/openai',
    GEMINI_API_BASE: 'https://gemini.example/v1beta',
    GEMINI_QUEST_MODEL: 'gemini-3.5-flash-lite',
    GEMINI_IMAGE_MODEL: 'gemini-3.1-flash-lite-image',
  };

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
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

  it('proxies chat completions to Gemini OpenAI-compat', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: '{"model":"gemini-3.5-flash-lite"}',
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://gemini.example/v1beta/openai/chat/completions',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('returns structured JSON from quest-tap', async () => {
    const payload = {
      questDialogue: 'Great brushing, Leo!',
      xpAwarded: 20,
      shouldEvolve: true,
      animationId: 'LEVEL_UP',
      ledHexColor: '00FF88',
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );

    const res = await worker.fetch(
      new Request('https://gw/v1/quest-tap', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          childName: 'Leo',
          heroName: 'Ember',
          heroStage: 2,
          completedChore: 'Brush Teeth',
          currentStreak: 5,
        }),
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(payload);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://gemini.example/v1beta/models/gemini-3.5-flash-lite:generateContent',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('rejects quest-tap without required fields', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/quest-tap', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ childName: 'Leo' }),
      }),
      env
    );
    expect(res.status).toBe(400);
  });

  it('returns OpenAI-shaped image generations', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );

    const res = await worker.fetch(
      new Request('https://gw/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'hero plate', size: '160x240' }),
      }),
      env
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ b64_json: string }> };
    expect(body.data[0].b64_json).toBe('aGVsbG8=');
    const upstreamInit = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[1] as { body?: string };
    const upstreamBody = JSON.parse(String(upstreamInit?.body ?? '{}')) as {
      generationConfig?: {
        imageConfig?: { aspectRatio?: string; imageSize?: string };
      };
    };
    // Hub 160×240 → 2:3; Lite image model is 1K-only.
    expect(upstreamBody.generationConfig?.imageConfig).toEqual({
      aspectRatio: '2:3',
      imageSize: '1K',
    });
  });

  it('uses 0.5K when Flash Image model can cover the hub plate', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      )
    );

    const res = await worker.fetch(
      new Request('https://gw/v1/images/generations', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'hero plate',
          size: '160x240',
          model: 'gemini-3.1-flash-image',
        }),
      }),
      env
    );
    expect(res.status).toBe(200);
    const upstreamInit = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[1] as { body?: string };
    const upstreamBody = JSON.parse(String(upstreamInit?.body ?? '{}')) as {
      generationConfig?: {
        imageConfig?: { aspectRatio?: string; imageSize?: string };
      };
    };
    expect(upstreamBody.generationConfig?.imageConfig).toEqual({
      aspectRatio: '2:3',
      imageSize: '0.5K',
    });
  });

  it('parses text command via POST /v1/quest-command', async () => {
    const payload = {
      transcript: 'Add brush teeth for Leo at 7:30 am',
      actions: [
        {
          kind: 'create',
          title: 'Brush teeth',
          category: 'HYGIENE',
          reminderTime: '07:30',
          repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
          basePoints: 40,
          estimateDurationMinutes: 10,
          assignedChildIds: ['c-leo'],
          summary: 'Brush teeth · 07:30',
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const res = await worker.fetch(
      new Request('https://gw/v1/quest-command', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: 'Add brush teeth for Leo at 7:30 am',
          children: [{ id: 'c-leo', name: 'Leo' }],
          existingQuests: [],
        }),
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(payload);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://gemini.example/v1beta/models/gemini-3.5-flash-lite:generateContent',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('forwards inline audio data on POST /v1/quest-command', async () => {
    const payload = {
      transcript: 'Delete make bed',
      actions: [
        {
          kind: 'delete',
          targetQuestId: 'q-bed',
          summary: 'Delete Make bed',
        },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const res = await worker.fetch(
      new Request('https://gw/v1/quest-command', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64: 'data:audio/wav;base64,UklGRg==',
          audioMime: 'audio/wav',
          children: [{ id: 'c-leo', name: 'Leo' }],
          existingQuests: [{ id: 'q-bed', title: 'Make bed' }],
        }),
      }),
      env
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(payload);
    const upstreamInit = (globalThis.fetch as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[1] as { body?: string };
    const upstreamBody = JSON.parse(String(upstreamInit?.body ?? '{}')) as {
      contents?: Array<{ parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> }>;
    };
    expect(upstreamBody.contents?.[0]?.parts?.[0]?.inlineData).toEqual({
      mimeType: 'audio/wav',
      data: 'UklGRg==',
    });
  });

  it('rejects quest-command without transcript or audio', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/quest-command', {
        method: 'POST',
        headers: { Authorization: 'Bearer gw-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ children: [] }),
      }),
      env
    );
    expect(res.status).toBe(400);
  });

  it('rejects quest-command without bearer', async () => {
    const res = await worker.fetch(
      new Request('https://gw/v1/quest-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: 'Add brush teeth' }),
      }),
      env
    );
    expect(res.status).toBe(401);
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
