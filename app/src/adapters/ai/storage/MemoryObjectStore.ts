import type { IObjectStore } from '../../../domain/ports/IObjectStore.js';

/**
 * In-process CDN stand-in for unit/e2e — publishes public https URLs under a fake CDN host.
 * Bytes stay in RAM for test inspection; hub sim still uses synthetic THIMG1 fetch by URL.
 */
export class MemoryObjectStore implements IObjectStore {
  readonly storeId = 'memory-object-store';
  readonly objects = new Map<string, { bytes: Uint8Array; contentType: string; url: string }>();
  private faces = new Map<string, Uint8Array>();

  constructor(private readonly publicBase = 'https://cdn.kiddoji.com') {}

  async putPublicAsset(
    key: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<{ url: string }> {
    const clean = key.replace(/^\/+/, '');
    const url = `${this.publicBase}/${clean}`;
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    this.objects.set(clean, { bytes: copy, contentType, url });
    return { url };
  }

  async deleteAssets(prefix: string): Promise<void> {
    const p = prefix.replace(/^\/+/, '');
    for (const k of [...this.objects.keys()]) {
      if (k.startsWith(p)) this.objects.delete(k);
    }
  }

  async putEphemeralFace(jobId: string, bytes: Uint8Array, _ttlSec: number): Promise<void> {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    this.faces.set(jobId, copy);
  }

  async deleteEphemeralFace(jobId: string): Promise<void> {
    this.faces.delete(jobId);
  }

  getFace(jobId: string): Uint8Array | undefined {
    return this.faces.get(jobId);
  }

  get(key: string) {
    return this.objects.get(key.replace(/^\/+/, ''));
  }
}
