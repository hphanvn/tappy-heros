/**
 * Parent-facing PNG preview from hub THIMG1 plates.
 * Hub assets are .bin (not browser-displayable); parents need a data URL.
 */

import { rgbaToPngBytes } from './storyExport.js';
import { thimg1ToRgba } from './thimg1Rgba.js';
import type { EvolutionClassId } from './types.js';
import { evoDebug } from './evoDebug.js';

/**
 * Safari blows up on `String.fromCharCode(...bigUint8Array)` (arg limit /
 * call-stack). Encode one byte at a time.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

/** True when bytes look like a PNG (so we can show them directly). */
export function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  );
}

/** JPEG SOI marker — Gemini image models often return JPEG, not PNG. */
export function isJpegBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
}

export function isWebpBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

/** Browser-displayable raster from AI image bytes (PNG / JPEG / WebP). */
export function detectRasterMime(
  bytes: Uint8Array
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (isPngBytes(bytes)) return 'image/png';
  if (isJpegBytes(bytes)) return 'image/jpeg';
  if (isWebpBytes(bytes)) return 'image/webp';
  return null;
}

export function pngBytesToDataUrl(bytes: Uint8Array): string {
  return `data:image/png;base64,${bytesToBase64(bytes)}`;
}

export function rasterBytesToDataUrl(
  bytes: Uint8Array,
  mime?: string | null
): string | null {
  const resolved =
    mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp'
      ? mime
      : detectRasterMime(bytes);
  if (!resolved) return null;
  return `data:${resolved};base64,${bytesToBase64(bytes)}`;
}

/** Safari-safe base64 → bytes (avoid Uint8Array.from(atob) on multi‑MB payloads). */
export function base64ToBytes(b64: string): Uint8Array {
  const cleaned = b64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Decode THIMG1 RGB565(+A) → PNG data URL for the Adventure art modal. */
export function thimg1ToPngDataUrl(thimg1: Uint8Array): string {
  const { width, height, rgba } = thimg1ToRgba(thimg1);
  const png = rgbaToPngBytes(rgba, width, height);
  return pngBytesToDataUrl(png);
}

const CLASS_COLORS: Record<
  EvolutionClassId,
  { bg: [number, number, number]; accent: [number, number, number]; mid: [number, number, number] }
> = {
  WARRIOR: { bg: [28, 55, 72], accent: [46, 196, 182], mid: [255, 196, 90] },
  MAGE: { bg: [48, 32, 78], accent: [168, 130, 255], mid: [120, 210, 255] },
  ALCHEMIST: { bg: [42, 58, 36], accent: [120, 200, 90], mid: [255, 180, 70] },
};

function fillRect(
  rgba: Uint8ClampedArray,
  width: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  color: [number, number, number],
  a = 255
) {
  const height = rgba.length / (width * 4);
  for (let y = y0; y < y0 + h && y < height; y++) {
    if (y < 0) continue;
    for (let x = x0; x < x0 + w && x < width; x++) {
      if (x < 0) continue;
      const o = (y * width + x) * 4;
      rgba[o] = color[0];
      rgba[o + 1] = color[1];
      rgba[o + 2] = color[2];
      rgba[o + 3] = a;
    }
  }
}

/** Deterministic cute 2.5D pet companion plate PNG when AI image / THIMG1 preview is unavailable. */
export function classPlatePngBytes(
  classId: EvolutionClassId = 'WARRIOR',
  width = 160,
  height = 240
): Uint8Array {
  const colors = CLASS_COLORS[classId] ?? CLASS_COLORS.WARRIOR;
  // Transparent backdrop so kit fallback also blends on hub / parent UI.
  const rgba = new Uint8ClampedArray(width * height * 4);
  const cx = Math.floor(width / 2);
  // Fluffy pet tail on right
  fillRect(rgba, width, cx + 26, 118, 22, 34, colors.accent);
  fillRect(rgba, width, cx + 36, 104, 16, 20, [255, 245, 225]);
  // Cute pet ears
  fillRect(rgba, width, cx - 32, 34, 18, 28, colors.mid);
  fillRect(rgba, width, cx + 14, 34, 18, 28, colors.mid);
  fillRect(rgba, width, cx - 28, 40, 10, 18, colors.accent);
  fillRect(rgba, width, cx + 18, 40, 10, 18, colors.accent);
  // Chibi round pet head
  fillRect(rgba, width, cx - 30, 56, 60, 50, colors.mid);
  // Cute pet body + tummy patch
  fillRect(rgba, width, cx - 26, 104, 52, 62, colors.mid);
  fillRect(rgba, width, cx - 16, 114, 32, 42, [255, 245, 225]);
  // Heroic skill collar & star gem
  fillRect(rgba, width, cx - 28, 102, 56, 8, colors.accent);
  fillRect(rgba, width, cx - 6, 106, 12, 12, [255, 225, 90]);
  // Big sparkling eyes + cute nose
  fillRect(rgba, width, cx - 18, 72, 10, 12, [24, 28, 44]);
  fillRect(rgba, width, cx + 8, 72, 10, 12, [24, 28, 44]);
  fillRect(rgba, width, cx - 16, 74, 4, 4, [255, 255, 255]);
  fillRect(rgba, width, cx + 10, 74, 4, 4, [255, 255, 255]);
  fillRect(rgba, width, cx - 4, 84, 8, 5, colors.bg);
  // Cute paws
  fillRect(rgba, width, cx - 24, 162, 18, 16, colors.bg);
  fillRect(rgba, width, cx + 6, 162, 18, 16, colors.bg);
  return rgbaToPngBytes(rgba, width, height);
}

export function classPlateDataUrl(classId?: EvolutionClassId | string): string {
  const id =
    classId === 'MAGE' || classId === 'ALCHEMIST' || classId === 'WARRIOR'
      ? classId
      : 'WARRIOR';
  return pngBytesToDataUrl(classPlatePngBytes(id));
}

/**
 * Downscale AI raster for the parent modal. Safari often fails to paint multi‑MB
 * `data:image/jpeg` URLs (img onError → ClassKit silhouette) even when generation
 * succeeded. Keep previews small (~hub aspect, ≤384px long edge).
 */
export async function compactRasterToPreviewDataUrl(
  bytes: Uint8Array,
  mimeHint?: string | null,
  maxEdge = 384,
  quality = 0.82
): Promise<string | null> {
  const mime = detectRasterMime(bytes) ?? (
    mimeHint === 'image/png' || mimeHint === 'image/jpeg' || mimeHint === 'image/webp'
      ? mimeHint
      : null
  );
  if (!mime) return null;

  // Node / unit tests: no canvas — keep original data URL.
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    evoDebug('preview.compact.passthrough', { reason: 'no-canvas', bytes: bytes.byteLength, mime });
    return rasterBytesToDataUrl(bytes, mime);
  }

  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mime });
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      evoDebug('preview.compact.no-ctx', { bytes: bytes.byteLength });
      return rasterBytesToDataUrl(bytes, mime);
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const out = canvas.toDataURL('image/jpeg', quality);
    evoDebug('preview.compact.ok', {
      inBytes: bytes.byteLength,
      inMime: mime,
      outSize: `${w}x${h}`,
      outChars: out.length,
    });
    return out;
  } catch (e) {
    evoDebug('preview.compact.fail', {
      error: e instanceof Error ? e.message : 'compact_failed',
      bytes: bytes.byteLength,
    });
    return rasterBytesToDataUrl(bytes, mime);
  }
}

/**
 * Prefer the hub THIMG1 plate (RGB565A8 cutout with real alpha) so parents see
 * character-only art that matches Standby. Fall back to compacting the raw AI
 * raster only when THIMG1 decode fails. Never throws — class plate last resort.
 */
export async function buildEvolutionPreviewDataUrl(opts: {
  gearedPngOrWebp?: Uint8Array;
  gearedThimg1: Uint8Array;
  classId?: EvolutionClassId;
}): Promise<string> {
  try {
    if (opts.gearedThimg1?.byteLength) {
      try {
        const cutout = thimg1ToPngDataUrl(opts.gearedThimg1);
        evoDebug('preview.thimg1.cutout', {
          bytes: opts.gearedThimg1.byteLength,
          chars: cutout.length,
        });
        return cutout;
      } catch (e) {
        evoDebug('preview.thimg1.fail', {
          error: e instanceof Error ? e.message : 'thimg1_preview_failed',
        });
      }
    }
    if (opts.gearedPngOrWebp?.byteLength) {
      const dataUrl = await compactRasterToPreviewDataUrl(opts.gearedPngOrWebp);
      if (dataUrl) return dataUrl;
    }
    return classPlateDataUrl(opts.classId);
  } catch {
    return classPlateDataUrl(opts.classId);
  }
}
