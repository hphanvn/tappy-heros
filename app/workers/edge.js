/**
 * Cloudflare Worker edge for the Tappy Heroes PWA (static assets + API).
 *
 * Why /api/ota/manifest and /api/cdn/asset exist:
 *   R2 custom domain (cdn.kiddoji.com) serves objects without CORS headers, so a
 *   cross-origin fetch from app.kiddoji.com fails even when the phone has internet
 *   and the hub can download the same URL (hubs ignore CORS).
 *   Same-origin proxies keep browser checks / adventure-art rehydrate working;
 *   hub MQTT payloads still use the public CDN URL.
 *
 *   <img src="https://cdn…/preview.jpg"> does not need CORS; fetch() of .bin for
 *   THIMG1→PNG rehydrate does.
 */
import { HouseholdCoordinatorDO } from './householdCoordinatorDO.mjs';
export { HouseholdCoordinatorDO };

const OTA_MANIFEST_CDN = 'https://cdn.kiddoji.com/ota/manifest.json';
const CDN_PUBLIC_PREFIX = 'https://cdn.kiddoji.com/';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/internal/hub-event') {
      return handleInternalHubEvent(request, env);
    }

    if (url.pathname.startsWith('/api/household/')) {
      const match = url.pathname.match(/^\/api\/household\/([^/]+)(\/.*)?$/);
      if (!match || !match[1]) {
        return new Response(JSON.stringify({ ok: false, reason: 'missing_hub_id' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json', ...corsHeaders() },
        });
      }
      const subPath = match[2] || '/';
      if (subPath === '/internal/hub-event') {
        return new Response(JSON.stringify({ ok: false, reason: 'forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json', ...corsHeaders() },
        });
      }
      if (!env.HOUSEHOLD_COORDINATOR) {
        return new Response(JSON.stringify({ ok: false, reason: 'do_not_bound' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json', ...corsHeaders() },
        });
      }
      const hubId = decodeURIComponent(match[1]).trim().toUpperCase();
      const id = env.HOUSEHOLD_COORDINATOR.idFromName(hubId);
      const stub = env.HOUSEHOLD_COORDINATOR.get(id);
      return stub.fetch(request);
    }

    if (url.pathname === '/api/ota/manifest') {
      return proxyOtaManifest(request);
    }

    if (url.pathname === '/api/cdn/asset') {
      return proxyCdnAsset(request);
    }

    if (url.pathname === '/api/version') {
      const meta = env.CF_VERSION_METADATA || {};
      return new Response(
        JSON.stringify({
          versionId: meta.id || null,
          tag: meta.tag || null,
          timestamp: meta.timestamp || null,
        }),
        {
          headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            ...corsHeaders(),
          },
        }
      );
    }

    // SPA / static files
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Not found', { status: 404 });
  },
};

async function proxyCdnAsset(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }

  const target = new URL(request.url).searchParams.get('url') || '';
  if (!target.startsWith(CDN_PUBLIC_PREFIX)) {
    return new Response(JSON.stringify({ error: 'url must be under cdn.kiddoji.com' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }

  try {
    const upstream = await fetch(target, {
      method: request.method,
      cache: 'default',
    });
    const headers = new Headers(corsHeaders());
    headers.set(
      'Content-Type',
      upstream.headers.get('Content-Type') || 'application/octet-stream'
    );
    headers.set('Cache-Control', upstream.headers.get('Cache-Control') || 'public, max-age=3600');
    if (request.method === 'HEAD') {
      return new Response(null, { status: upstream.status, headers });
    }
    const body = await upstream.arrayBuffer();
    return new Response(body, { status: upstream.status, headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: 'cdn_unreachable', detail: message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
}

async function proxyOtaManifest(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }

  try {
    const upstream = await fetch(OTA_MANIFEST_CDN, {
      method: request.method,
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    const headers = new Headers(corsHeaders());
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'application/json');
    headers.set('Cache-Control', 'no-store');
    if (request.method === 'HEAD') {
      return new Response(null, { status: upstream.status, headers });
    }
    const body = await upstream.arrayBuffer();
    return new Response(body, { status: upstream.status, headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: 'cdn_unreachable', detail: message }), {
      status: 502,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
}

function constTimeEqualStr(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (sa.length !== sb.length || sa.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

async function handleInternalHubEvent(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ ok: false, reason: 'method_not_allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
  const expectedSecret = env.EMQX_WEBHOOK_SECRET;
  if (!expectedSecret) {
    return new Response(JSON.stringify({ ok: false, reason: 'webhook_not_configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
  const provided = request.headers.get('X-Webhook-Secret') || '';
  if (!constTimeEqualStr(provided, expectedSecret)) {
    return new Response(JSON.stringify({ ok: false, reason: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
  if (!env.HOUSEHOLD_COORDINATOR) {
    return new Response(JSON.stringify({ ok: false, reason: 'do_not_bound' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
  let rawBody;
  try {
    rawBody = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, reason: 'invalid_json' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
  let evt = rawBody && typeof rawBody.payload === 'string'
    ? JSON.parse(rawBody.payload)
    : rawBody && typeof rawBody.payload === 'object' && rawBody.payload
      ? { ...rawBody.payload, topic: rawBody.topic || rawBody.payload.topic }
      : rawBody;
  let hubId = String(evt?.hub_id || evt?.hubId || '').trim().toUpperCase();
  if (!hubId && typeof evt?.topic === 'string') {
    const m = evt.topic.match(/\/hubs\/([^/]+)\/pairing$/);
    if (m && m[1]) hubId = m[1].trim().toUpperCase();
  }
  if (!hubId) {
    return new Response(JSON.stringify({ ok: false, reason: 'missing_hub_id' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders() },
    });
  }
  const id = env.HOUSEHOLD_COORDINATOR.idFromName(hubId);
  const stub = env.HOUSEHOLD_COORDINATOR.get(id);
  const doUrl = new URL(request.url);
  doUrl.pathname = `/api/household/${encodeURIComponent(hubId)}/internal/hub-event`;
  return stub.fetch(new Request(doUrl.toString(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Internal-Webhook-Secret': expectedSecret,
    },
    body: JSON.stringify({ ...evt, hubId }),
  }));
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Webhook-Secret',
  };
}
