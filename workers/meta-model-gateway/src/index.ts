/**
 * Meta model gateway — path-routes chat + image edits so PWA/hub never hold META_MODEL_API_KEY.
 *
 * Paths:
 *   POST /v1/chat/completions  → Meta muse-spark-1.3 (class assign)
 *   POST /v1/images/edits      → Meta muse-image-1.0
 *   POST /v1/images/generations → Meta muse-image-1.0
 */

export interface Env {
  META_UPSTREAM_BASE: string;
  META_MODEL_API_KEY: string;
  META_GATEWAY_TOKEN: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

function unauthorized(): Response {
  return json(401, { error: 'unauthorized' });
}

function routePath(pathname: string): 'chat' | 'images_edits' | 'images_generations' | null {
  if (pathname.endsWith('/chat/completions')) return 'chat';
  if (pathname.endsWith('/images/edits')) return 'images_edits';
  if (pathname.endsWith('/images/generations')) return 'images_generations';
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS });
    }

    const url = new URL(request.url);
    const route = routePath(url.pathname);
    if (request.method !== 'POST' || !route) {
      return json(404, { error: 'not_found' });
    }

    const auth = request.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    if (!env.META_GATEWAY_TOKEN || token !== env.META_GATEWAY_TOKEN) {
      return unauthorized();
    }

    const upstreamBase = (env.META_UPSTREAM_BASE || '').replace(/\/$/, '');
    if (!upstreamBase || !env.META_MODEL_API_KEY) {
      return json(500, { error: 'gateway_misconfigured' });
    }

    const upstreamPath =
      route === 'chat'
        ? '/chat/completions'
        : route === 'images_edits'
          ? '/images/edits'
          : '/images/generations';

    const contentType = request.headers.get('Content-Type') || 'application/json';
    const body = await request.arrayBuffer();

    const upstream = await fetch(`${upstreamBase}${upstreamPath}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.META_MODEL_API_KEY}`,
        ...(contentType.includes('multipart')
          ? { 'Content-Type': contentType }
          : { 'Content-Type': 'application/json' }),
      },
      body,
    });

    const headers = new Headers(upstream.headers);
    headers.set('Access-Control-Allow-Origin', '*');
    // Never echo upstream auth.
    headers.delete('Authorization');
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
