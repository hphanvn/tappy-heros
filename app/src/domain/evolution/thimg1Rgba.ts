/**
 * THIMG1 → RGBA8888 for parent story cards (never used on hub NFC path).
 */

import { THIMG1_HEADER_SIZE, validateThimg1, type Thimg1ColorFormat } from './Thimg1.js';

function rgb565ToRgba(lo: number, hi: number): [number, number, number, number] {
  const v = lo | (hi << 8);
  const r5 = (v >> 11) & 0x1f;
  const g6 = (v >> 5) & 0x3f;
  const b5 = v & 0x1f;
  return [(r5 * 255) / 31, (g6 * 255) / 63, (b5 * 255) / 31, 255];
}

/** Decode validated THIMG1 payload into tightly packed RGBA (row-major). */
export function thimg1ToRgba(buf: Uint8Array): {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  cf: Thimg1ColorFormat;
} {
  const header = validateThimg1(buf);
  const { width, height, cf } = header;
  const payload = buf.subarray(THIMG1_HEADER_SIZE);
  const rgba = new Uint8ClampedArray(width * height * 4);
  if (cf === 'RGB565') {
    for (let i = 0, p = 0; i < width * height; i++, p += 2) {
      const [r, g, b, a] = rgb565ToRgba(payload[p]!, payload[p + 1]!);
      const o = i * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = a;
    }
  } else {
    for (let i = 0, p = 0; i < width * height; i++, p += 3) {
      const [r, g, b] = rgb565ToRgba(payload[p]!, payload[p + 1]!);
      const o = i * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = payload[p + 2]!;
    }
  }
  return { width, height, rgba, cf };
}
