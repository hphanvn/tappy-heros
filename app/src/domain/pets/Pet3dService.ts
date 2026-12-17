/**
 * Orchestrates turning a Pet Arena companion into a Full-3D GLB model on the phone
 * and baking its 2.5D `160×240 RGB565A8 THIMG1` snapshot for the ESP32-S3 Hero Hub.
 */

import type * as THREE from 'three';
import type { IModel3dGenProvider } from '../ports/IModel3dGenProvider.js';
import type { IObjectStore } from '../ports/IObjectStore.js';
import { getPetSpecies, type PetCompanionState } from './PetCompanion.js';
import type { Pet3dCatalogEntry } from './Pet3dCatalog.js';
import {
  snapshotGlbBytesToHubPlate,
  snapshotThreeObjectToHubPlate,
  type Hub25dSnapshotBundle,
} from '../../adapters/ai/transcode/WebGl3dToThimg1Snapshotter.js';

export interface CraftPet3dResult {
  model3dUrl: string;
  taskId: string;
  l1Url?: string;
  l1Sha256?: string;
  l1Bytes?: number;
  gearedUrl?: string;
  previewDataUrl?: string;
  syncedToHub: boolean;
}

export type GlbSnapshotFn = (
  glbBytes: Uint8Array
) => Promise<Hub25dSnapshotBundle | null>;

export type Object3dSnapshotFn = (
  obj: THREE.Object3D
) => Promise<Hub25dSnapshotBundle | null>;

function sanitizeKeyPart(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_') || 'pet';
}

function glbBytesToLocalUrl(glbBytes: Uint8Array): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    const copy = new Uint8Array(glbBytes.byteLength);
    copy.set(glbBytes);
    return URL.createObjectURL(new Blob([copy], { type: 'model/gltf-binary' }));
  }
  return '';
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(t);
        reject(new Error('aborted'));
      },
      { once: true }
    );
  });
}

/**
 * Generates a full 3D GLB pet model from the pet's 2D/2.5D portrait, uploads it
 * (when objectStore is configured), snapshots a crisp 2.5D THIMG1 plate for the
 * Hero Hub, and returns all updated asset URLs.
 */
export async function craftPet3dAndHubPlate(opts: {
  pet: PetCompanionState;
  childId: string;
  householdId: string;
  portraitDataUrl: string;
  model3dProvider: IModel3dGenProvider;
  preGeneratedEntry?: Pet3dCatalogEntry | null;
  forceAi?: boolean;
  objectStore?: IObjectStore | null;
  snapshotGlb?: GlbSnapshotFn;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
}): Promise<CraftPet3dResult> {
  // Fast zero-cost path: resolve from pre-generated R2/static 3D catalog first
  if (opts.preGeneratedEntry?.model3dUrl && !opts.forceAi) {
    opts.onProgress?.(100);
    return {
      model3dUrl: opts.preGeneratedEntry.model3dUrl,
      taskId: `catalog_${opts.preGeneratedEntry.speciesId}`,
      ...(opts.preGeneratedEntry.l1Url ? { l1Url: opts.preGeneratedEntry.l1Url } : {}),
      ...(opts.preGeneratedEntry.gearedUrl ? { gearedUrl: opts.preGeneratedEntry.gearedUrl } : {}),
      ...(opts.preGeneratedEntry.previewUrl
        ? { previewDataUrl: opts.preGeneratedEntry.previewUrl }
        : {}),
      syncedToHub: Boolean(opts.preGeneratedEntry.l1Url),
    };
  }

  const species = getPetSpecies(opts.pet.speciesId);
  const created = await opts.model3dProvider.startImageTo3d({
    image: opts.portraitDataUrl,
    prompt: species.ai25dPromptBrief,
  });
  opts.onProgress?.(Math.max(8, created.progress));

  const pollInterval = opts.pollIntervalMs ?? 2500;
  const maxAttempts = opts.maxPollAttempts ?? 72; // ~3 min ceiling
  let status = await opts.model3dProvider.pollTask(
    created.taskId,
    created.provider
  );
  opts.onProgress?.(Math.max(12, status.progress));

  for (let attempt = 0; attempt < maxAttempts && status.status !== 'succeeded'; attempt++) {
    if (status.status === 'failed') {
      throw new Error(status.error || 'model3d_generation_failed');
    }
    await waitMs(pollInterval, opts.signal);
    status = await opts.model3dProvider.pollTask(
      created.taskId,
      created.provider
    );
    opts.onProgress?.(Math.max(15, Math.min(92, status.progress)));
  }

  if (status.status !== 'succeeded') {
    throw new Error(status.error || 'model3d_generation_timeout');
  }

  opts.onProgress?.(94);
  const glbBytes = await opts.model3dProvider.downloadGlb(
    created.taskId,
    status.provider,
    status.glbProxyPath
  );

  const hh = sanitizeKeyPart(opts.householdId || 'hh-1');
  const ch = sanitizeKeyPart(opts.childId);
  const questPart = sanitizeKeyPart(
    opts.pet.sourceQuestId || opts.pet.id || opts.pet.speciesId
  );
  const keyBase = `evo/${hh}/${ch}/${questPart}/v1`;

  let model3dUrl = '';
  if (opts.objectStore) {
    try {
      const putGlb = await opts.objectStore.putPublicAsset(
        `${keyBase}/model.glb`,
        glbBytes,
        'model/gltf-binary'
      );
      model3dUrl = putGlb.url;
    } catch {
      model3dUrl = glbBytesToLocalUrl(glbBytes);
    }
  } else {
    model3dUrl = glbBytesToLocalUrl(glbBytes);
  }

  if (!model3dUrl) {
    throw new Error('model3d_url_unavailable');
  }

  opts.onProgress?.(97);
  let snapshot: Hub25dSnapshotBundle | null = null;
  try {
    if (opts.snapshotGlb) {
      snapshot = await opts.snapshotGlb(glbBytes);
    } else if (typeof document !== 'undefined') {
      snapshot = await snapshotGlbBytesToHubPlate(glbBytes);
    }
  } catch {
    // 3D model still works on phone even if offscreen WebGL snapshot wasn't available.
    snapshot = null;
  }

  let l1Url: string | undefined;
  let gearedUrl: string | undefined;
  let previewDataUrl: string | undefined;
  let syncedToHub = false;

  if (snapshot) {
    previewDataUrl = snapshot.previewPngDataUrl;
    if (opts.objectStore) {
      const [l1Put, gearedPut, previewPut] = await Promise.all([
        opts.objectStore.putPublicAsset(
          `${keyBase}/l1.bin`,
          snapshot.thimg1Bytes,
          'application/octet-stream'
        ),
        opts.objectStore.putPublicAsset(
          `${keyBase}/geared.bin`,
          snapshot.thimg1Bytes,
          'application/octet-stream'
        ),
        opts.objectStore
          .putPublicAsset(
            `${keyBase}/preview.png`,
            snapshot.previewPngBytes,
            'image/png'
          )
          .catch(() => null),
      ]);
      l1Url = l1Put.url;
      gearedUrl = gearedPut.url;
      if (previewPut?.url) {
        previewDataUrl = previewPut.url;
      }
      syncedToHub = true;
    }
  }

  opts.onProgress?.(100);
  return {
    model3dUrl,
    taskId: created.taskId,
    l1Url,
    l1Sha256: snapshot?.sha256,
    l1Bytes: snapshot?.bytes,
    gearedUrl,
    previewDataUrl,
    syncedToHub,
  };
}

/**
 * Captures the live 3D Pet object at its current viewing angle and converts it
 * to a 2.5D THIMG1 plate for the ESP32-S3 Hero Hub.
 */
export async function syncLive3dSnapshotToHub(opts: {
  pet: PetCompanionState;
  childId: string;
  householdId: string;
  object3d: THREE.Object3D;
  objectStore?: IObjectStore | null;
  snapshotObject?: Object3dSnapshotFn;
  yawRad?: number;
}): Promise<{
  l1Url?: string;
  l1Sha256: string;
  l1Bytes: number;
  gearedUrl?: string;
  previewDataUrl: string;
  syncedToHub: boolean;
}> {
  const bundle = opts.snapshotObject
    ? await opts.snapshotObject(opts.object3d)
    : await snapshotThreeObjectToHubPlate(opts.object3d, {
        yawRad: opts.yawRad ?? 0.15,
      });

  if (!bundle) {
    throw new Error('snapshot_failed');
  }

  let l1Url: string | undefined;
  let gearedUrl: string | undefined;
  let previewDataUrl = bundle.previewPngDataUrl;
  let syncedToHub = false;

  if (opts.objectStore) {
    const hh = sanitizeKeyPart(opts.householdId || 'hh-1');
    const ch = sanitizeKeyPart(opts.childId);
    const questPart = sanitizeKeyPart(
      opts.pet.sourceQuestId || opts.pet.id || opts.pet.speciesId
    );
    const keyBase = `evo/${hh}/${ch}/${questPart}/v1`;
    const [l1Put, gearedPut, previewPut] = await Promise.all([
      opts.objectStore.putPublicAsset(
        `${keyBase}/l1.bin`,
        bundle.thimg1Bytes,
        'application/octet-stream'
      ),
      opts.objectStore.putPublicAsset(
        `${keyBase}/geared.bin`,
        bundle.thimg1Bytes,
        'application/octet-stream'
      ),
      opts.objectStore
        .putPublicAsset(
          `${keyBase}/preview.png`,
          bundle.previewPngBytes,
          'image/png'
        )
        .catch(() => null),
    ]);
    l1Url = l1Put.url;
    gearedUrl = gearedPut.url;
    if (previewPut?.url) {
      previewDataUrl = previewPut.url;
    }
    syncedToHub = true;
  }

  return {
    l1Url,
    l1Sha256: bundle.sha256,
    l1Bytes: bundle.bytes,
    gearedUrl,
    previewDataUrl,
    syncedToHub,
  };
}
