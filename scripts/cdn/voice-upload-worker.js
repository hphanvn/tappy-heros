/**
 * Cloudflare Worker — voice note + evolution asset upload → R2 → public CDN URL
 *
 * Bindings (wrangler.toml):
 *   VOICE_BUCKET  R2 bucket (e.g. tappyheroes-ota)
 *   UPLOAD_TOKEN  shared secret (Bearer) — optional but recommended
 *   CDN_PUBLIC_BASE  e.g. https://cdn.kiddoji.com
 *
 * PUT /voice/:householdId/:noteId
 *   Authorization: Bearer <UPLOAD_TOKEN>
 *   Content-Type: audio/wav
 *   Body: raw WAV bytes (≤ 480 KB)
 *
 * PUT /evo/:householdId/:childId/:questId/:file
 *   file = l1.bin | geared.bin | congrats.wav | preview.jpg | preview.png
 *   Content-Type: application/octet-stream | audio/wav | image/jpeg | image/png
 *   Body: ≤ 400 KB
 *
 * Response: { "url": "https://cdn.kiddoji.com/...", "key": "...", "bytes": N }
 */

const MAX_VOICE_BYTES = 480 * 1024;
const MAX_EVO_BYTES = 400 * 1024;
const MAX_GLB_BYTES = 12 * 1024 * 1024;
const MAX_CATALOG_JSON_BYTES = 512 * 1024;
const EVO_FILES = new Set([
  'l1.bin',
  'geared.bin',
  'congrats.wav',
  // Parent-facing look — short HTTPS URL survives companion MQTT (data: URLs get stripped).
  'preview.jpg',
  'preview.png',
  // Full 3D GLB model for phone Pet Arena (never synced to ESP32-S3 hub).
  'model.glb',
]);
const PET_CATALOG_FILES = new Set([
  'model.glb',
  'l1.bin',
  'geared.bin',
  'preview.png',
  'preview.jpg',
]);

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    if (request.method !== 'PUT') {
      return json({ error: 'Use PUT /voice/..., /evo/..., or /pets/v1/...' }, 404);
    }

    const token = env.UPLOAD_TOKEN;
    if (token) {
      const auth = request.headers.get('Authorization') || '';
      if (auth !== `Bearer ${token}`) {
        return json({ error: 'Unauthorized' }, 401);
      }
    }

    if (url.pathname === '/pets/v1/catalog.json') {
      return handlePetCatalogManifestPut(request, env);
    }

    const petCatalogMatch = url.pathname.match(
      /^\/pets\/v1\/([^/]+)\/([^/]+)\/?$/
    );
    if (petCatalogMatch) {
      return handlePetCatalogAssetPut(request, env, petCatalogMatch);
    }

    const voiceMatch = url.pathname.match(/^\/voice\/([^/]+)\/([^/]+)\/?$/);
    if (voiceMatch) {
      return handleVoicePut(request, env, voiceMatch);
    }

    const evoMatch = url.pathname.match(
      /^\/evo\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)\/?$/
    );
    if (evoMatch) {
      return handleEvoPut(request, env, evoMatch);
    }

    return json(
      {
        error:
          'Use PUT /voice/:householdId/:noteId, PUT /evo/:hh/:child/:quest/:file, or PUT /pets/v1/...',
      },
      404
    );
  },
};

async function handleVoicePut(request, env, match) {
  const householdId = decodeURIComponent(match[1]);
  const noteId = decodeURIComponent(match[2]).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!householdId || !noteId) {
    return json({ error: 'Invalid path' }, 400);
  }

  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > MAX_VOICE_BYTES) {
    return json({ error: `WAV must be 1..${MAX_VOICE_BYTES} bytes` }, 413);
  }

  const key = `voice/${householdId}/${noteId}.wav`;
  await env.VOICE_BUCKET.put(key, buf, {
    httpMetadata: { contentType: 'audio/wav' },
  });

  const publicUrl = publicUrlFor(env, key);
  return json(
    {
      url: publicUrl,
      wav_cdn_url: publicUrl,
      key,
      bytes: buf.byteLength,
    },
    200
  );
}

async function handleEvoPut(request, env, match) {
  const householdId = sanitizeSegment(decodeURIComponent(match[1]));
  const childId = sanitizeSegment(decodeURIComponent(match[2]));
  const questId = sanitizeSegment(decodeURIComponent(match[3]));
  const file = sanitizeSegment(decodeURIComponent(match[4]));
  if (!householdId || !childId || !questId || !EVO_FILES.has(file)) {
    return json(
      {
        error:
          'Invalid path — file must be l1.bin, geared.bin, congrats.wav, preview.jpg, preview.png, or model.glb',
      },
      400
    );
  }

  const maxBytes = file === 'model.glb' ? MAX_GLB_BYTES : MAX_EVO_BYTES;
  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
    return json({ error: `Body must be 1..${maxBytes} bytes` }, 413);
  }

  const contentType = file.endsWith('.glb')
    ? 'model/gltf-binary'
    : file.endsWith('.wav')
      ? 'audio/wav'
      : file.endsWith('.jpg')
        ? 'image/jpeg'
        : file.endsWith('.png')
          ? 'image/png'
          : request.headers.get('Content-Type') || 'application/octet-stream';

  // Keys match PWA EvolutionOrchestrator: evo/{hh}/{child}/{quest}/v1/{file}
  const key = `evo/${householdId}/${childId}/${questId}/v1/${file}`;
  await env.VOICE_BUCKET.put(key, buf, {
    httpMetadata: { contentType },
  });

  const publicUrl = publicUrlFor(env, key);
  return json({ url: publicUrl, key, bytes: buf.byteLength }, 200);
}

async function handlePetCatalogManifestPut(request, env) {
  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > MAX_CATALOG_JSON_BYTES) {
    return json({ error: `Body must be 1..${MAX_CATALOG_JSON_BYTES} bytes` }, 413);
  }
  const key = 'pets/v1/catalog.json';
  await env.VOICE_BUCKET.put(key, buf, {
    httpMetadata: {
      contentType: 'application/json',
      cacheControl: 'public, max-age=300',
    },
  });
  const publicUrl = publicUrlFor(env, key);
  return json({ url: publicUrl, key, bytes: buf.byteLength }, 200);
}

async function handlePetCatalogAssetPut(request, env, match) {
  const speciesId = sanitizeSegment(decodeURIComponent(match[1]));
  const file = sanitizeSegment(decodeURIComponent(match[2]));
  if (!speciesId || !PET_CATALOG_FILES.has(file)) {
    return json(
      {
        error:
          'Invalid path — file must be model.glb, l1.bin, geared.bin, preview.png, or preview.jpg',
      },
      400
    );
  }
  const maxBytes = file === 'model.glb' ? MAX_GLB_BYTES : MAX_EVO_BYTES;
  const buf = await request.arrayBuffer();
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
    return json({ error: `Body must be 1..${maxBytes} bytes` }, 413);
  }
  const contentType = file.endsWith('.glb')
    ? 'model/gltf-binary'
    : file.endsWith('.jpg')
      ? 'image/jpeg'
      : file.endsWith('.png')
        ? 'image/png'
        : request.headers.get('Content-Type') || 'application/octet-stream';

  const key = `pets/v1/${speciesId}/${file}`;
  await env.VOICE_BUCKET.put(key, buf, {
    httpMetadata: {
      contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
  });
  const publicUrl = publicUrlFor(env, key);
  return json({ url: publicUrl, key, bytes: buf.byteLength }, 200);
}

function sanitizeSegment(s) {
  return String(s || '').replace(/[^a-zA-Z0-9._-]/g, '_');
}

function publicUrlFor(env, key) {
  const base = (env.CDN_PUBLIC_BASE || 'https://cdn.kiddoji.com').replace(/\/$/, '');
  return `${base}/${key}`;
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'PUT, OPTIONS',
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
