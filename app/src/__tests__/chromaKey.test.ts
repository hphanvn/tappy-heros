import { describe, it, expect } from 'vitest';
import {
  ADVENTURE_ART_CHROMA_RGB,
  applyChromaKeyInPlace,
  applyEdgeFloodKeyInPlace,
  cutoutAdventureArtInPlace,
  isMagentaFamily,
  transparentPixelRatio,
} from '../domain/evolution/chromaKey.js';

function rgbaPixel(r: number, g: number, b: number, a = 255): Uint8ClampedArray {
  return new Uint8ClampedArray([r, g, b, a]);
}

describe('adventure art chroma key', () => {
  it('keys pure magenta to fully transparent', () => {
    const rgba = rgbaPixel(
      ADVENTURE_ART_CHROMA_RGB.r,
      ADVENTURE_ART_CHROMA_RGB.g,
      ADVENTURE_ART_CHROMA_RGB.b
    );
    applyChromaKeyInPlace(rgba);
    expect(rgba[3]).toBe(0);
  });

  it('keys JPEG-bleeding magenta family (high R/B, low G)', () => {
    expect(isMagentaFamily(240, 40, 230)).toBe(true);
    const rgba = rgbaPixel(240, 40, 230);
    applyChromaKeyInPlace(rgba);
    expect(rgba[3]).toBe(0);
  });

  it('leaves distant colors opaque', () => {
    const rgba = rgbaPixel(40, 180, 90);
    applyChromaKeyInPlace(rgba);
    expect(rgba[3]).toBe(255);
  });

  it('preserves existing real alpha (PNG transparency)', () => {
    const rgba = rgbaPixel(255, 0, 255, 128);
    applyChromaKeyInPlace(rgba);
    expect(rgba[3]).toBe(128);
  });

  it('soft-feathers near-key fringe pixels for a custom key', () => {
    // Soft band is for non-magenta keys (e.g. studio green); magenta uses family hard-clear.
    const rgba = rgbaPixel(40, 200, 40);
    applyChromaKeyInPlace(rgba, {
      key: { r: 0, g: 255, b: 0 },
      hardRadius: 48,
      softWidth: 40,
    });
    expect(rgba[3]!).toBeGreaterThan(0);
    expect(rgba[3]!).toBeLessThan(255);
  });

  it('reports transparent pixel ratio after keying a plate', () => {
    const w = 4;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (i < 8) {
        rgba[o] = 255;
        rgba[o + 1] = 0;
        rgba[o + 2] = 255;
        rgba[o + 3] = 255;
      } else {
        rgba[o] = 20;
        rgba[o + 1] = 160;
        rgba[o + 2] = 40;
        rgba[o + 3] = 255;
      }
    }
    applyChromaKeyInPlace(rgba);
    expect(transparentPixelRatio(rgba)).toBeCloseTo(0.5, 2);
  });

  it('edge-flood clears white backdrop around a centered character', () => {
    const w = 8;
    const h = 8;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const inChar = x >= 3 && x <= 4 && y >= 3 && y <= 4;
        if (inChar) {
          rgba[o] = 40;
          rgba[o + 1] = 140;
          rgba[o + 2] = 80;
          rgba[o + 3] = 255;
        } else {
          rgba[o] = 250;
          rgba[o + 1] = 250;
          rgba[o + 2] = 250;
          rgba[o + 3] = 255;
        }
      }
    }
    applyEdgeFloodKeyInPlace(rgba, w, h);
    // Character stays
    expect(rgba[(3 * w + 3) * 4 + 3]).toBe(255);
    // Corner BG cleared
    expect(rgba[3]).toBe(0);
    expect(transparentPixelRatio(rgba)).toBeGreaterThan(0.5);
  });

  it('cutoutAdventureArt falls back to edge flood when magenta is absent', () => {
    const w = 6;
    const h = 6;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        const inChar = x >= 2 && x <= 3 && y >= 2 && y <= 3;
        rgba[o] = inChar ? 30 : 245;
        rgba[o + 1] = inChar ? 120 : 245;
        rgba[o + 2] = inChar ? 60 : 245;
        rgba[o + 3] = 255;
      }
    }
    const result = cutoutAdventureArtInPlace(rgba, w, h);
    expect(result.usedEdgeFlood).toBe(true);
    expect(result.clearRatio).toBeGreaterThan(0.4);
    expect(rgba[(2 * w + 2) * 4 + 3]).toBe(255);
  });
});
