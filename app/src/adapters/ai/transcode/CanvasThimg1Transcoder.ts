/**
 * Browser transcoder: decode PNG/JPEG → scale → RGB565 / RGB565A8 THIMG1 for the hub.
 * Adventure art uses RGB565A8: magenta / edge cutout → alpha so plates blend on Standby.
 * Falls back to SyntheticThimg1Transcoder when Canvas / createImageBitmap is unavailable.
 */

import type { IAssetTranscoder } from '../../../domain/ports/IAssetTranscoder.js';
import {
  ADVENTURE_ART_CHROMA_HEX,
  cutoutAdventureArtInPlace,
} from '../../../domain/evolution/chromaKey.js';
import { encodeThimg1 } from '../../../domain/evolution/Thimg1.js';
import { SyntheticThimg1Transcoder } from './SyntheticThimg1Transcoder.js';

function mimeFromBytes(input: Uint8Array): string {
  if (input.length >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    input.length >= 8 &&
    input[0] === 0x89 &&
    input[1] === 0x50 &&
    input[2] === 0x4e &&
    input[3] === 0x47
  ) {
    return 'image/png';
  }
  if (input.length >= 4 && input[0] === 0x52 && input[1] === 0x49 && input[2] === 0x46) {
    return 'image/webp';
  }
  return 'image/png';
}

function rgbaToRgb565(rgba: Uint8ClampedArray, pixelCount: number): Uint8Array {
  const out = new Uint8Array(pixelCount * 2);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const r = rgba[o]! >> 3;
    const g = rgba[o + 1]! >> 2;
    const b = rgba[o + 2]! >> 3;
    const v = (r << 11) | (g << 5) | b;
    out[i * 2] = v & 0xff;
    out[i * 2 + 1] = (v >> 8) & 0xff;
  }
  return out;
}

/** LVGL TRUE_COLOR_ALPHA / THIMG1 RGB565A8: RGB565 LE + A8 per pixel. */
function rgbaToRgb565A8(rgba: Uint8ClampedArray, pixelCount: number): Uint8Array {
  const out = new Uint8Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    const o = i * 4;
    const r = rgba[o]! >> 3;
    const g = rgba[o + 1]! >> 2;
    const b = rgba[o + 2]! >> 3;
    const v = (r << 11) | (g << 5) | b;
    const p = i * 3;
    out[p] = v & 0xff;
    out[p + 1] = (v >> 8) & 0xff;
    out[p + 2] = rgba[o + 3]!;
  }
  return out;
}

export class CanvasThimg1Transcoder implements IAssetTranscoder {
  private readonly fallback = new SyntheticThimg1Transcoder();

  async toThimg1(
    input: Uint8Array,
    opts: { w: number; h: number; cf: 'RGB565' | 'RGB565A8' }
  ): Promise<Uint8Array> {
    if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
      return this.fallback.toThimg1(input, opts);
    }

    try {
      const copy = new Uint8Array(input.byteLength);
      copy.set(input);
      const blob = new Blob([copy], { type: mimeFromBytes(input) });
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = opts.w;
      canvas.height = opts.h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        bitmap.close();
        return this.fallback.toThimg1(input, opts);
      }

      // Alpha plates: magenta fill + contain-fit so margins key out cleanly.
      // Opaque RGB565: black fill + cover-fit (legacy).
      if (opts.cf === 'RGB565A8') {
        ctx.fillStyle = ADVENTURE_ART_CHROMA_HEX;
        ctx.fillRect(0, 0, opts.w, opts.h);
        const scale = Math.min(opts.w / bitmap.width, opts.h / bitmap.height);
        const dw = bitmap.width * scale;
        const dh = bitmap.height * scale;
        const dx = (opts.w - dw) / 2;
        const dy = (opts.h - dh) / 2;
        ctx.drawImage(bitmap, dx, dy, dw, dh);
      } else {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, opts.w, opts.h);
        const scale = Math.max(opts.w / bitmap.width, opts.h / bitmap.height);
        const dw = bitmap.width * scale;
        const dh = bitmap.height * scale;
        const dx = (opts.w - dw) / 2;
        const dy = (opts.h - dh) / 2;
        ctx.drawImage(bitmap, dx, dy, dw, dh);
      }
      bitmap.close();

      const imageData = ctx.getImageData(0, 0, opts.w, opts.h);
      const pixels = opts.w * opts.h;

      if (opts.cf === 'RGB565A8') {
        cutoutAdventureArtInPlace(imageData.data, opts.w, opts.h);
        const rgb565a8 = rgbaToRgb565A8(imageData.data, pixels);
        return encodeThimg1(rgb565a8, opts.w, opts.h, 'RGB565A8');
      }

      const rgb565 = rgbaToRgb565(imageData.data, pixels);
      return encodeThimg1(rgb565, opts.w, opts.h, 'RGB565');
    } catch (e) {
      console.warn('[CanvasThimg1] decode failed — synthetic fallback', e);
      return this.fallback.toThimg1(input, opts);
    }
  }
}
