/**
 * AI Hero Coach gateway — proxies /v1/chat/completions to an upstream OpenAI-compatible API.
 */

export interface Env {
  COACH_UPSTREAM_BASE: string;
  COACH_UPSTREAM_API_KEY: string;
  COACH_GATEWAY_TOKEN: string;
}

function unauthorized(): Response {
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
        },
      });
    }

    if (request.method !== 'POST' || !url.pathname.endsWith('/chat/completions')) {
      return new Response(JSON.stringify({ error: 'not_found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const auth = request.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!env.COACH_GATEWAY_TOKEN || token !== env.COACH_GATEWAY_TOKEN) {
      return unauthorized();
    }

    const upstreamBase = (env.COACH_UPSTREAM_BASE || '').replace(/\/$/, '');
    if (!upstreamBase || !env.COACH_UPSTREAM_API_KEY) {
      return new Response(JSON.stringify({ error: 'gateway_misconfigured' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const upstreamUrl = `${upstreamBase}/chat/completions`;
    const body = await request.text();
    const upstream = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.COACH_UPSTREAM_API_KEY}`,
      },
      body,
    });

    const headers = new Headers(upstream.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
