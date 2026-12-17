/**
 * Provider-agnostic image generation port for Hero Evolution.
 */

import type { EvoImageAlias } from '../evolution/types.js';

export interface ImageGenRequest {
  modelAlias: EvoImageAlias;
  brief: string;
  stylePresetId: string;
  referenceFace?: { bytes: Uint8Array; mime: string };
  /**
   * First-approved adventure-art plate for daily outfit/gear variations.
   * When set, adapters prefer this over `referenceFace` as the identity anchor.
   */
  referencePlate?: { bytes: Uint8Array; mime: string };
  size: { w: number; h: number };
  idempotencyKey: string;
  timeoutMs?: number;
}

export interface ImageGenResult {
  pngOrWebp: Uint8Array;
  /** Gemini often returns JPEG; PNG/WebP from other adapters. */
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  meta: {
    providerId: string;
    modelId: string;
    latencyMs: number;
    requestId: string;
  };
  moderation?: { flagged: boolean; labels?: string[] };
}

export interface IImageGenProvider {
  readonly providerId: string;
  generate(req: ImageGenRequest): Promise<ImageGenResult>;
  ping(): Promise<{ ok: boolean; detail?: string }>;
}
