import { describe, it, expect } from 'vitest';
import { encodeThimg1, synthesizeRgb565Plate } from '../domain/evolution/Thimg1.js';
import {
  buildEvolutionPreviewDataUrl,
  bytesToBase64,
  classPlateDataUrl,
  classPlatePngBytes,
  isPngBytes,
  pngBytesToDataUrl,
  thimg1ToPngDataUrl,
} from '../domain/evolution/previewDataUrl.js';

describe('previewDataUrl', () => {
  it('encodes large buffers without String.fromCharCode spread', () => {
    const big = new Uint8Array(100_000);
    big[0] = 65;
    big[99_999] = 90;
    const b64 = bytesToBase64(big);
    expect(b64.length).toBeGreaterThan(1000);
    expect(atob(b64).charCodeAt(0)).toBe(65);
    expect(atob(b64).charCodeAt(99_999)).toBe(90);
  });

  it('converts THIMG1 plates to PNG data URLs parents can display', () => {
    const rgb = synthesizeRgb565Plate(16, 24, 0x42);
    const bin = encodeThimg1(rgb, 16, 24, 'RGB565');
    const url = thimg1ToPngDataUrl(bin);
    expect(url.startsWith('data:image/png;base64,')).toBe(true);
    expect(url.length).toBeGreaterThan(64);
  });

  it('prefers keyed THIMG1 cutout PNG over raw AI raster', async () => {
    const png = classPlatePngBytes('WARRIOR', 32, 48);
    expect(isPngBytes(png)).toBe(true);
    const rgb = synthesizeRgb565Plate(8, 8);
    const bin = encodeThimg1(rgb, 8, 8, 'RGB565');
    const url = await buildEvolutionPreviewDataUrl({
      gearedPngOrWebp: png,
      gearedThimg1: bin,
      classId: 'WARRIOR',
    });
    expect(url).toMatch(/^data:image\/png;base64,/);
    // Must come from THIMG1 decode, not the ClassKit/raw PNG path.
    expect(url).not.toBe(pngBytesToDataUrl(png));
  });

  it('falls back to Gemini JPEG only when THIMG1 is invalid', async () => {
    // Minimal JPEG SOI + filler (magic bytes are enough for mime detect).
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
    const url = await buildEvolutionPreviewDataUrl({
      gearedPngOrWebp: jpeg,
      gearedThimg1: new Uint8Array([1, 2, 3]),
      classId: 'WARRIOR',
    });
    expect(url).toMatch(/^data:image\/jpeg;base64,/);
    expect(url).not.toBe(classPlateDataUrl('WARRIOR'));
  });

  it('falls back to a class plate when THIMG1 decode fails', async () => {
    const url = await buildEvolutionPreviewDataUrl({
      gearedThimg1: new Uint8Array([1, 2, 3]),
      classId: 'MAGE',
    });
    expect(url).toBe(classPlateDataUrl('MAGE'));
  });

  it('builds distinct class plate data URLs', () => {
    expect(classPlateDataUrl('WARRIOR')).not.toBe(classPlateDataUrl('MAGE'));
    expect(isPngBytes(classPlatePngBytes('ALCHEMIST'))).toBe(true);
  });
});
