/**
 * Cloudflare Worker — public OTA CDN reads + authenticated firmware uploads → R2
 *
 * Bindings (wrangler.ota-cdn.toml):
 *   OTA_BUCKET       R2 bucket (tappyheroes-ota)
 *   UPLOAD_TOKEN     shared secret (Bearer) for PUT
 *   CDN_PUBLIC_BASE  e.g. https://cdn.kiddoji.com
 *
 * GET  /ota/*                         → public object from R2 (hub firmware download)
 * PUT  /ota/manifest.json             → publish manifest (Authorization: Bearer)
 * PUT  /ota/firmware-v….signed.bin    → publish binary
 *
 * Deploy:
 *   wrangler deploy -c scripts/cdn/wrangler.ota-cdn.toml
 *   wrangler secret put UPLOAD_TOKEN -c scripts/cdn/wrangler.ota-cdn.toml
 *
 * Route cdn.kiddoji.com/ota/* to this worker (or rely on R2 custom domain GETs).
 */

const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_FIRMWARE_BYTES = 8 * 1024 * 1024;

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    if (!url.pathname.startsWith('/ota/')) {
      return json({ error: 'Not found' }, 404);
    }

    const key = url.pathname.replace(/^\/+/, '');
    if (!key.startsWith('ota/') || key.includes('..')) {
      return json({ error: 'Invalid path' }, 400);
    }

    if (request.method === 'GET' || request.method === 'HEAD') {
      const obj = await env.OTA_BUCKET.get(key);
      if (!obj) {
        return new Response('Object Not Found', {
          status: 404,
          headers: { 'Content-Type': 'text/plain;charset=UTF-8', ...corsHeaders() },
        });
      }
      const headers = new Headers(corsHeaders());
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      headers.set('Cache-Control', 'public, max-age=60');
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers });
      }
      return new Response(obj.body, { status: 200, headers });
    }

    if (request.method === 'PUT') {
      const token = env.UPLOAD_TOKEN;
      if (token) {
        const auth = request.headers.get('Authorization') || '';
        if (auth !== `Bearer ${token}`) {
          return json({ error: 'Unauthorized' }, 401);
        }
      }

      const buf = await request.arrayBuffer();
      const isManifest = key.endsWith('manifest.json');
      const max = isManifest ? MAX_MANIFEST_BYTES : MAX_FIRMWARE_BYTES;
      if (buf.byteLength === 0 || buf.byteLength > max) {
        return json({ error: `Body must be 1..${max} bytes` }, 413);
      }

      const contentType =
        request.headers.get('Content-Type') ||
        (isManifest ? 'application/json' : 'application/octet-stream');

      await env.OTA_BUCKET.put(key, buf, {
        httpMetadata: { contentType },
      });

      const base = (env.CDN_PUBLIC_BASE || 'https://cdn.kiddoji.com').replace(/\/$/, '');
      return json(
        {
          url: `${base}/${key}`,
          key,
          bytes: buf.byteLength,
        },
        200
      );
    }

    return json({ error: 'Method not allowed' }, 405);
  },
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  };
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...corsHeaders(),
    },
  });
}
