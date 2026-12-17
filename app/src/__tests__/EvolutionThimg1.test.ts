import { describe, it, expect } from 'vitest';
import {
  encodeThimg1,
  validateThimg1,
  synthesizeRgb565Plate,
  parseThimg1Header,
} from '../domain/evolution/Thimg1.js';

describe('THIMG1 (EV-U-08 / EV-H-11)', () => {
  it('round-trips RGB565 plate', () => {
    const pixels = synthesizeRgb565Plate(160, 240, 0x42);
    const bin = encodeThimg1(pixels, 160, 240, 'RGB565');
    const header = validateThimg1(bin);
    expect(header.width).toBe(160);
    expect(header.height).toBe(240);
    expect(header.cf).toBe('RGB565');
  });

  it('round-trips RGB565A8 plate (alpha blend on hub)', () => {
    const w = 8;
    const h = 8;
    const pixels = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      pixels[i * 3] = 0x1f;
      pixels[i * 3 + 1] = 0x7e;
      pixels[i * 3 + 2] = i < 16 ? 0 : 0xff; // top half transparent
    }
    const bin = encodeThimg1(pixels, w, h, 'RGB565A8');
    const header = validateThimg1(bin);
    expect(header.cf).toBe('RGB565A8');
    expect(bin.byteLength).toBe(14 + w * h * 3);
  });

  it('rejects bad magic', () => {
    const pixels = synthesizeRgb565Plate(8, 8);
    const bin = encodeThimg1(pixels, 8, 8);
    bin[0] = 0;
    expect(() => validateThimg1(bin)).toThrow(/magic/);
  });

  it('rejects crc mismatch', () => {
    const pixels = synthesizeRgb565Plate(8, 8);
    const bin = encodeThimg1(pixels, 8, 8);
    bin[14] ^= 0xff;
    expect(() => validateThimg1(bin)).toThrow(/crc/);
    // header still parseable
    expect(parseThimg1Header(bin).width).toBe(8);
  });
});
