/**
 * THIMG1 — hub-native RGB565(+A8) container (see architecture §2.2).
 *
 * Layout: magic[4]='THI1' | width:u16le | height:u16le | cf:u8 | reserved:u8 | crc32:u32le | payload
 */

import { MAX_THIMG1_BYTES } from './types.js';

export const THIMG1_MAGIC = new Uint8Array([0x54, 0x48, 0x49, 0x31]); // THI1
export const THIMG1_HEADER_SIZE = 14;

export type Thimg1ColorFormat = 'RGB565' | 'RGB565A8';

export interface Thimg1Header {
  width: number;
  height: number;
  cf: Thimg1ColorFormat;
  payloadCrc32: number;
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i]!;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (0xedb88320 ^ (c >>> 1)) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function cfByte(cf: Thimg1ColorFormat): number {
  return cf === 'RGB565A8' ? 1 : 0;
}

function cfFromByte(b: number): Thimg1ColorFormat {
  return b === 1 ? 'RGB565A8' : 'RGB565';
}

function bpp(cf: Thimg1ColorFormat): number {
  return cf === 'RGB565A8' ? 3 : 2;
}

/** Encode raw pixel bytes into THIMG1. */
export function encodeThimg1(
  pixels: Uint8Array,
  width: number,
  height: number,
  cf: Thimg1ColorFormat = 'RGB565'
): Uint8Array {
  const expected = width * height * bpp(cf);
  if (pixels.byteLength !== expected) {
    throw new Error(`pixel length ${pixels.byteLength} != ${expected}`);
  }
  const crc = crc32(pixels);
  const fixed = new Uint8Array(THIMG1_HEADER_SIZE + pixels.byteLength);
  fixed.set(THIMG1_MAGIC, 0);
  fixed[4] = width & 0xff;
  fixed[5] = (width >> 8) & 0xff;
  fixed[6] = height & 0xff;
  fixed[7] = (height >> 8) & 0xff;
  fixed[8] = cfByte(cf);
  fixed[9] = 0;
  fixed[10] = crc & 0xff;
  fixed[11] = (crc >> 8) & 0xff;
  fixed[12] = (crc >> 16) & 0xff;
  fixed[13] = (crc >> 24) & 0xff;
  fixed.set(pixels, THIMG1_HEADER_SIZE);
  if (fixed.byteLength > MAX_THIMG1_BYTES) {
    throw new Error('THIMG1 exceeds MAX_THIMG1_BYTES');
  }
  return fixed;
}

export function parseThimg1Header(buf: Uint8Array): Thimg1Header {
  if (buf.byteLength < THIMG1_HEADER_SIZE) throw new Error('THIMG1 too short');
  if (
    buf[0] !== THIMG1_MAGIC[0] ||
    buf[1] !== THIMG1_MAGIC[1] ||
    buf[2] !== THIMG1_MAGIC[2] ||
    buf[3] !== THIMG1_MAGIC[3]
  ) {
    throw new Error('bad THIMG1 magic');
  }
  const width = buf[4]! | (buf[5]! << 8);
  const height = buf[6]! | (buf[7]! << 8);
  const cf = cfFromByte(buf[8]!);
  const payloadCrc32 =
    buf[10]! | (buf[11]! << 8) | (buf[12]! << 16) | (buf[13]! << 24);
  return { width, height, cf, payloadCrc32: payloadCrc32 >>> 0 };
}

export function validateThimg1(buf: Uint8Array): Thimg1Header {
  if (buf.byteLength > MAX_THIMG1_BYTES) throw new Error('THIMG1 too large');
  const header = parseThimg1Header(buf);
  const payload = buf.subarray(THIMG1_HEADER_SIZE);
  const expected = header.width * header.height * bpp(header.cf);
  if (payload.byteLength !== expected) {
    throw new Error('THIMG1 payload size mismatch');
  }
  const crc = crc32(payload);
  if (crc !== header.payloadCrc32) throw new Error('THIMG1 crc mismatch');
  return header;
}

/** Deterministic synthetic RGB565 plate for Fake adapters / Class Kit. */
export function synthesizeRgb565Plate(
  width: number,
  height: number,
  seed = 0x5a
): Uint8Array {
  const out = new Uint8Array(width * height * 2);
  for (let i = 0; i < width * height; i++) {
    const v = (seed + i * 17) & 0xffff;
    out[i * 2] = v & 0xff;
    out[i * 2 + 1] = (v >> 8) & 0xff;
  }
  return out;
}
