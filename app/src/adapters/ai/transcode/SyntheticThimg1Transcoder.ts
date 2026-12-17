import type { IAssetTranscoder } from '../../../domain/ports/IAssetTranscoder.js';
import { encodeThimg1, synthesizeRgb565Plate } from '../../../domain/evolution/Thimg1.js';

/**
 * Test/prod-stub transcoder: ignores input raster bytes and emits deterministic THIMG1.
 * Real Sharp/libvips adapter replaces this in E1.
 */
export class SyntheticThimg1Transcoder implements IAssetTranscoder {
  async toThimg1(
    _input: Uint8Array,
    opts: { w: number; h: number; cf: 'RGB565' | 'RGB565A8' }
  ): Promise<Uint8Array> {
    if (opts.cf !== 'RGB565') {
      // A8 path: expand RGB565 + opaque alpha
      const rgb = synthesizeRgb565Plate(opts.w, opts.h);
      const withA = new Uint8Array(opts.w * opts.h * 3);
      for (let i = 0; i < opts.w * opts.h; i++) {
        withA[i * 3] = rgb[i * 2]!;
        withA[i * 3 + 1] = rgb[i * 2 + 1]!;
        withA[i * 3 + 2] = 0xff;
      }
      return encodeThimg1(withA, opts.w, opts.h, 'RGB565A8');
    }
    return encodeThimg1(synthesizeRgb565Plate(opts.w, opts.h), opts.w, opts.h, 'RGB565');
  }
}
