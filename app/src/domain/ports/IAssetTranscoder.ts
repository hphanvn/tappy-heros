import type { Thimg1ColorFormat } from '../evolution/Thimg1.js';

export interface IAssetTranscoder {
  /** Stylized raster (or synthetic RGB565) → hub THIMG1 bytes. */
  toThimg1(
    input: Uint8Array,
    opts: { w: number; h: number; cf: Thimg1ColorFormat }
  ): Promise<Uint8Array>;
}
