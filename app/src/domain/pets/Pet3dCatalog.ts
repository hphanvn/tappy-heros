/**
 * Static Pre-Generated 3D Pet Catalog Loader.
 * Resolves pre-built animated .glb models (from R2 CDN or bundled /pets/catalog/v1/catalog.json)
 * in <1s at $0 runtime AI cost, before falling back to live Image-to-3D AI generation.
 */

import type { PetSpeciesId } from './PetTypes.js';

export interface Pet3dCatalogEntry {
  speciesId: string;
  model3dUrl: string;
  model3dBytes?: number;
  model3dSha256?: string;
  l1Url?: string;
  gearedUrl?: string;
  previewUrl?: string;
  source?: string;
  animations?: string[];
}

export interface Pet3dCatalogManifest {
  schemaVersion: number;
  generatedAt?: string;
  defaultBaseUrl?: string;
  entries: Record<string, Pet3dCatalogEntry>;
}

const LOCAL_CATALOG_PATH = '/pets/catalog/v1/catalog.json';

let cachedManifest: Pet3dCatalogManifest | null | undefined;
let inflightPromise: Promise<Pet3dCatalogManifest | null> | null = null;

export function resetPet3dCatalogCache(): void {
  cachedManifest = undefined;
  inflightPromise = null;
}

export function getCatalogManifestUrls(
  env?: Record<string, string | undefined>
): string[] {
  const remoteUrl = (
    env?.VITE_PET3D_CATALOG_URL ??
    (typeof import.meta !== 'undefined'
      ? (import.meta.env as Record<string, unknown> | undefined)
          ?.VITE_PET3D_CATALOG_URL
      : undefined) ??
    ''
  )
    .toString()
    .trim();

  const urls: string[] = [];
  if (remoteUrl) {
    urls.push(remoteUrl);
  }
  urls.push(LOCAL_CATALOG_PATH);
  return urls;
}

function resolveEntryUrl(rawUrl: string, manifestUrl: string): string {
  if (!rawUrl) return rawUrl;
  if (
    rawUrl.startsWith('http://') ||
    rawUrl.startsWith('https://') ||
    rawUrl.startsWith('data:') ||
    rawUrl.startsWith('blob:') ||
    rawUrl.startsWith('/')
  ) {
    return rawUrl;
  }
  const slashIdx = manifestUrl.lastIndexOf('/');
  const base = slashIdx >= 0 ? manifestUrl.slice(0, slashIdx + 1) : '/';
  return `${base}${rawUrl}`;
}

export async function loadPet3dCatalog(opts?: {
  fetchImpl?: typeof fetch;
  manifestUrls?: string[];
  forceRefresh?: boolean;
}): Promise<Pet3dCatalogManifest | null> {
  if (opts?.forceRefresh) {
    cachedManifest = undefined;
  }
  if (cachedManifest !== undefined && !opts?.manifestUrls && !opts?.fetchImpl) {
    return cachedManifest;
  }
  if (inflightPromise && !opts?.manifestUrls && !opts?.fetchImpl && !opts?.forceRefresh) {
    return inflightPromise;
  }

  const doLoad = async (): Promise<Pet3dCatalogManifest | null> => {
    const fetchFn =
      opts?.fetchImpl ||
      (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
    if (!fetchFn) {
      return null;
    }
    const candidates = opts?.manifestUrls ?? getCatalogManifestUrls();
    for (const candidate of candidates) {
      try {
        const res = await fetchFn(candidate, { method: 'GET' });
        if (!res.ok) continue;
        const data = (await res.json()) as Pet3dCatalogManifest;
        if (!data || typeof data !== 'object' || !data.entries) continue;

        const normalizedEntries: Record<string, Pet3dCatalogEntry> = {};
        for (const [k, entry] of Object.entries(data.entries)) {
          if (!entry || !entry.model3dUrl) continue;
          normalizedEntries[k] = {
            ...entry,
            model3dUrl: resolveEntryUrl(entry.model3dUrl, candidate),
            ...(entry.l1Url ? { l1Url: resolveEntryUrl(entry.l1Url, candidate) } : {}),
            ...(entry.gearedUrl
              ? { gearedUrl: resolveEntryUrl(entry.gearedUrl, candidate) }
              : {}),
            ...(entry.previewUrl
              ? { previewUrl: resolveEntryUrl(entry.previewUrl, candidate) }
              : {}),
          };
        }

        const manifest: Pet3dCatalogManifest = {
          schemaVersion: Number(data.schemaVersion || 1),
          generatedAt: data.generatedAt,
          defaultBaseUrl: data.defaultBaseUrl,
          entries: normalizedEntries,
        };
        if (!opts?.manifestUrls && !opts?.fetchImpl) {
          cachedManifest = manifest;
        }
        return manifest;
      } catch {
        // Try next candidate URL
      }
    }
    if (!opts?.manifestUrls && !opts?.fetchImpl) {
      cachedManifest = null;
    }
    return null;
  };

  if (!opts?.manifestUrls && !opts?.fetchImpl) {
    inflightPromise = doLoad().finally(() => {
      inflightPromise = null;
    });
    return inflightPromise;
  }
  return doLoad();
}

export function resolveCatalogEntryForSpecies(
  manifest: Pet3dCatalogManifest | null | undefined,
  speciesId: PetSpeciesId | string | undefined
): Pet3dCatalogEntry | null {
  if (!manifest || !speciesId) return null;
  return manifest.entries[speciesId] ?? null;
}
