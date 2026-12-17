/**
 * HTTPS CDN object store — PUT bytes to the voice/evo upload worker (R2),
 * return public https://cdn… URLs the hub can fetch.
 */

import type { IObjectStore } from '../../../domain/ports/IObjectStore.js';

export interface HttpCdnObjectStoreConfig {
  uploadUrl: string;
  uploadToken?: string;
  publicBase?: string;
}

const MAX_ASSET_BYTES = 400 * 1024;
const MAX_GLB_BYTES = 12 * 1024 * 1024;

function envConfig(): HttpCdnObjectStoreConfig | null {
  const uploadUrl =
    (import.meta.env.VITE_EVO_CDN_UPLOAD_URL as string | undefined)?.trim() ||
    (import.meta.env.VITE_VOICE_CDN_UPLOAD_URL as string | undefined)?.trim() ||
    '';
  if (!uploadUrl) return null;
  return {
    uploadUrl,
    uploadToken:
      (import.meta.env.VITE_EVO_CDN_UPLOAD_TOKEN as string | undefined)?.trim() ||
      (import.meta.env.VITE_VOICE_CDN_UPLOAD_TOKEN as string | undefined)?.trim() ||
      '',
    publicBase:
      (import.meta.env.VITE_EVO_CDN_PUBLIC_BASE as string | undefined)?.trim() ||
      (import.meta.env.VITE_VOICE_CDN_PUBLIC_BASE as string | undefined)?.trim() ||
      'https://cdn.kiddoji.com',
  };
}

/** True when CDN upload env is set (voice or evo-specific). */
export function isEvoCdnUploadConfigured(cfg?: HttpCdnObjectStoreConfig): boolean {
  return Boolean(cfg?.uploadUrl ?? envConfig()?.uploadUrl);
}

export function httpCdnObjectStoreFromEnv(): HttpCdnObjectStore | null {
  const cfg = envConfig();
  if (!cfg) return null;
  return new HttpCdnObjectStore(cfg);
}

/**
 * Map orchestrator key `evo/{hh}/{child}/{quest}/v1/{file}` →
 * worker path `PUT /evo/{hh}/{child}/{quest}/{file}` (worker stores under …/v1/).
 */
export function evoUploadPathFromKey(key: string): string | null {
  const clean = key.replace(/^\/+/, '');
  const m = clean.match(/^evo\/([^/]+)\/([^/]+)\/([^/]+)\/v1\/([^/]+)$/);
  if (!m) return null;
  return `/evo/${encodeURIComponent(m[1]!)}/${encodeURIComponent(m[2]!)}/${encodeURIComponent(m[3]!)}/${encodeURIComponent(m[4]!)}`;
}

export class HttpCdnObjectStore implements IObjectStore {
  readonly storeId = 'http-cdn-object-store';

  constructor(private readonly cfg: HttpCdnObjectStoreConfig) {
    if (!cfg.uploadUrl) {
      throw new Error('HttpCdnObjectStore requires uploadUrl');
    }
  }

  async putPublicAsset(
    key: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<{ url: string }> {
    const clean = key.replace(/^\/+/, '');
    const maxBytes = clean.endsWith('.glb') ? MAX_GLB_BYTES : MAX_ASSET_BYTES;
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
      throw new Error(
        `CDN asset size ${bytes.byteLength} outside 1..${maxBytes}`
      );
    }

    const path = evoUploadPathFromKey(clean);
    if (!path) {
      throw new Error(`HttpCdnObjectStore only supports evo/…/v1/{file} keys (got ${clean})`);
    }
    const putUrl = this.cfg.uploadUrl.replace(/\/$/, '') + path;

    const headers: Record<string, string> = {
      'Content-Type': contentType || 'application/octet-stream',
    };
    if (this.cfg.uploadToken) {
      headers.Authorization = `Bearer ${this.cfg.uploadToken}`;
    }

    const body = new Uint8Array(bytes.byteLength);
    body.set(bytes);

    const res = await fetch(putUrl, {
      method: 'PUT',
      headers,
      body,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`CDN upload failed ${res.status}: ${text.slice(0, 160)}`);
    }

    let publicUrl: string | undefined;
    try {
      const json = (await res.json()) as { url?: string };
      publicUrl = json.url;
    } catch {
      // synthesize below
    }

    if (!publicUrl) {
      const base = (this.cfg.publicBase || 'https://cdn.kiddoji.com').replace(/\/$/, '');
      publicUrl = `${base}/${clean}`;
    }
    if (!publicUrl.startsWith('https://') && !publicUrl.startsWith('http://')) {
      throw new Error('CDN upload returned non-HTTP URL');
    }
    return { url: publicUrl };
  }
}
