/**
 * E5 — Instagram / WhatsApp story export of Geared plate only (no face raw).
 *
 * Composes a 1080×1920 story card in RGBA, then exports via Web Share / download /
 * WhatsApp deep link. Hub THIMG1 stays off Meta surfaces unless decoded here client-side.
 */

import { encodeThimg1, synthesizeRgb565Plate } from './Thimg1.js';
import { thimg1ToRgba } from './thimg1Rgba.js';
import type { EvolutionSharePayload } from './shareWin.js';
import type { EvolutionClassId } from './types.js';
import type { IEvolutionMetrics } from '../ports/IEvolutionMetrics.js';

export const STORY_W = 1080;
export const STORY_H = 1920;

export type StoryShareChannel = 'instagram' | 'whatsapp' | 'system';

export type StoryExportResult =
  | 'shared_file'
  | 'whatsapp_link'
  | 'downloaded'
  | 'copied'
  | 'opened';

const CLASS_SEED: Record<EvolutionClassId, number> = {
  WARRIOR: 0x41,
  MAGE: 0x62,
  ALCHEMIST: 0x83,
};

/** Refuse face / ephemeral URLs before any export (EV-P-08). */
export function assertGearedOnlyShareUrl(url: string): void {
  if (!/^https:\/\//i.test(url)) {
    throw new Error('share url must be https');
  }
  if (/ephemeral|\/faces?\//i.test(url)) {
    throw new Error('share refused: face or ephemeral path');
  }
}

export function buildWhatsAppShareUrl(payload: EvolutionSharePayload): string {
  assertGearedOnlyShareUrl(payload.url);
  const text = `${payload.title}\n${payload.text}\n${payload.url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Deterministic Geared-style plate for story cards when CDN .bin isn't fetchable. */
export function synthesizeGearedPlateThimg1(
  classId: EvolutionClassId = 'WARRIOR',
  w = 160,
  h = 240
): Uint8Array {
  const pixels = synthesizeRgb565Plate(w, h, CLASS_SEED[classId] ?? 0x5a);
  return encodeThimg1(pixels, w, h, 'RGB565');
}

function fillRect(
  rgba: Uint8ClampedArray,
  stride: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  color: [number, number, number, number]
) {
  const [r, g, b, a] = color;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= STORY_W || y >= STORY_H) continue;
      const o = (y * stride + x) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = a;
    }
  }
}

function blitScaled(
  dest: Uint8ClampedArray,
  destStride: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number
) {
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(srcH - 1, Math.floor((y * srcH) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(srcW - 1, Math.floor((x * srcW) / dw));
      const so = (sy * srcW + sx) * 4;
      const tx = dx + x;
      const ty = dy + y;
      if (tx < 0 || ty < 0 || tx >= STORY_W || ty >= STORY_H) continue;
      const o = (ty * destStride + tx) * 4;
      dest[o] = src[so]!;
      dest[o + 1] = src[so + 1]!;
      dest[o + 2] = src[so + 2]!;
      dest[o + 3] = src[so + 3]!;
    }
  }
}

/** 5×7 uppercase glyph bitmaps for a tiny story caption (no canvas text API). */
const GLYPHS: Record<string, number[]> = {
  A: [0b010, 0b101, 0b101, 0b111, 0b101],
  B: [0b110, 0b101, 0b110, 0b101, 0b110],
  C: [0b011, 0b100, 0b100, 0b100, 0b011],
  D: [0b110, 0b101, 0b101, 0b101, 0b110],
  E: [0b111, 0b100, 0b110, 0b100, 0b111],
  F: [0b111, 0b100, 0b110, 0b100, 0b100],
  G: [0b011, 0b100, 0b101, 0b101, 0b011],
  H: [0b101, 0b101, 0b111, 0b101, 0b101],
  I: [0b111, 0b010, 0b010, 0b010, 0b111],
  J: [0b001, 0b001, 0b001, 0b101, 0b010],
  K: [0b101, 0b101, 0b110, 0b101, 0b101],
  L: [0b100, 0b100, 0b100, 0b100, 0b111],
  M: [0b101, 0b111, 0b111, 0b101, 0b101],
  N: [0b101, 0b111, 0b111, 0b111, 0b101],
  O: [0b010, 0b101, 0b101, 0b101, 0b010],
  P: [0b110, 0b101, 0b110, 0b100, 0b100],
  Q: [0b010, 0b101, 0b101, 0b111, 0b011],
  R: [0b110, 0b101, 0b110, 0b101, 0b101],
  S: [0b011, 0b100, 0b010, 0b001, 0b110],
  T: [0b111, 0b010, 0b010, 0b010, 0b010],
  U: [0b101, 0b101, 0b101, 0b101, 0b111],
  V: [0b101, 0b101, 0b101, 0b101, 0b010],
  W: [0b101, 0b101, 0b111, 0b111, 0b101],
  X: [0b101, 0b101, 0b010, 0b101, 0b101],
  Y: [0b101, 0b101, 0b010, 0b010, 0b010],
  Z: [0b111, 0b001, 0b010, 0b100, 0b111],
  ' ': [0, 0, 0, 0, 0],
  '!': [0b010, 0b010, 0b010, 0, 0b010],
  '.': [0, 0, 0, 0, 0b010],
  '-': [0, 0, 0b111, 0, 0],
  "'": [0b010, 0b010, 0, 0, 0],
  '0': [0b111, 0b101, 0b101, 0b101, 0b111],
  '1': [0b010, 0b110, 0b010, 0b010, 0b111],
  '2': [0b110, 0b001, 0b010, 0b100, 0b111],
  '3': [0b111, 0b001, 0b011, 0b001, 0b111],
  '4': [0b101, 0b101, 0b111, 0b001, 0b001],
  '5': [0b111, 0b100, 0b110, 0b001, 0b110],
  '6': [0b011, 0b100, 0b110, 0b101, 0b010],
  '7': [0b111, 0b001, 0b010, 0b010, 0b010],
  '8': [0b010, 0b101, 0b010, 0b101, 0b010],
  '9': [0b010, 0b101, 0b011, 0b001, 0b110],
};

function drawText(
  rgba: Uint8ClampedArray,
  text: string,
  x: number,
  y: number,
  scale: number,
  color: [number, number, number, number]
) {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const rows = GLYPHS[ch] ?? GLYPHS[' ']!;
    for (let row = 0; row < 5; row++) {
      const bits = rows[row]!;
      for (let col = 0; col < 3; col++) {
        if (bits & (1 << (2 - col))) {
          fillRect(rgba, STORY_W, cx + col * scale, y + row * scale, scale, scale, color);
        }
      }
    }
    cx += 4 * scale;
    if (cx > STORY_W - 40) break;
  }
}

export interface ComposeStoryCardInput {
  payload: EvolutionSharePayload;
  /** Geared THIMG1 bytes; if omitted, synthesizes from classId. */
  gearedThimg1?: Uint8Array;
  classId?: EvolutionClassId;
}

/** Pure compositor — no DOM. Returns RGBA8888 story card. */
export function composeStoryCardRgba(input: ComposeStoryCardInput): Uint8ClampedArray {
  assertGearedOnlyShareUrl(input.payload.url);
  const rgba = new Uint8ClampedArray(STORY_W * STORY_H * 4);
  // Warm editorial backdrop (not purple/cream AI defaults — deep ink + mint accent bars).
  fillRect(rgba, STORY_W, 0, 0, STORY_W, STORY_H, [18, 28, 36, 255]);
  fillRect(rgba, STORY_W, 0, 0, STORY_W, 24, [46, 196, 182, 255]);
  fillRect(rgba, STORY_W, 0, STORY_H - 24, STORY_W, 24, [46, 196, 182, 255]);

  const thimg =
    input.gearedThimg1 ??
    synthesizeGearedPlateThimg1(input.classId ?? 'WARRIOR');
  const plate = thimg1ToRgba(thimg);
  const plateH = 1100;
  const plateW = Math.round((plate.width / plate.height) * plateH);
  const dx = Math.floor((STORY_W - plateW) / 2);
  const dy = 280;
  blitScaled(rgba, STORY_W, plate.rgba, plate.width, plate.height, dx, dy, plateW, plateH);

  drawText(rgba, 'TAPPY HEROES', 72, 80, 6, [255, 255, 255, 255]);
  drawText(rgba, input.payload.title.slice(0, 28), 72, 1480, 5, [255, 248, 240, 255]);
  drawText(rgba, input.payload.text.slice(0, 32), 72, 1560, 4, [180, 210, 205, 255]);
  if (input.payload.classLabel) {
    drawText(rgba, input.payload.classLabel.slice(0, 16), 72, 1640, 4, [46, 196, 182, 255]);
  }
  return rgba;
}

/** Minimal uncompressed PNG (RGBA) for story download / Web Share files. */
export function rgbaToPngBytes(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  if (rgba.byteLength !== width * height * 4) {
    throw new Error('rgba size mismatch');
  }
  // Build raw image with filter byte 0 per row
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), rowStart + 1);
  }
  const compressed = zlibStore(raw);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = new Uint8Array(13);
  writeU32(ihdr, 0, width);
  writeU32(ihdr, 4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const chunks = [
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', new Uint8Array(0)),
  ];
  let total = signature.byteLength;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  out.set(signature, 0);
  let o = signature.byteLength;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

function writeU32(buf: Uint8Array, offset: number, v: number) {
  buf[offset] = (v >>> 24) & 0xff;
  buf[offset + 1] = (v >>> 16) & 0xff;
  buf[offset + 2] = (v >>> 8) & 0xff;
  buf[offset + 3] = v & 0xff;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const out = new Uint8Array(12 + data.byteLength);
  writeU32(out, 0, data.byteLength);
  out.set(typeBytes, 4);
  out.set(data, 8);
  const crc = crc32Png(typeBytes, data);
  writeU32(out, 8 + data.byteLength, crc);
  return out;
}

function crc32Png(type: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff;
  const feed = (b: number) => {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  };
  for (let i = 0; i < type.length; i++) feed(type[i]!);
  for (let i = 0; i < data.length; i++) feed(data[i]!);
  return (c ^ 0xffffffff) >>> 0;
}

/** zlib stored (no compression) block(s) — valid for PNG IDAT. */
function zlibStore(data: Uint8Array): Uint8Array {
  const blocks: Uint8Array[] = [];
  const max = 65535;
  let offset = 0;
  while (offset < data.byteLength) {
    const len = Math.min(max, data.byteLength - offset);
    const last = offset + len >= data.byteLength;
    const block = new Uint8Array(5 + len);
    block[0] = last ? 1 : 0;
    block[1] = len & 0xff;
    block[2] = (len >> 8) & 0xff;
    block[3] = ~len & 0xff;
    block[4] = (~len >> 8) & 0xff;
    block.set(data.subarray(offset, offset + len), 5);
    blocks.push(block);
    offset += len;
  }
  const bodyLen = blocks.reduce((n, b) => n + b.byteLength, 0);
  const out = new Uint8Array(2 + bodyLen + 4);
  out[0] = 0x78; // CMF
  out[1] = 0x01; // FLG (stored)
  let o = 2;
  for (const b of blocks) {
    out.set(b, o);
    o += b.byteLength;
  }
  writeU32(out, o, adler32(data));
  return out;
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.byteLength; i++) {
    a = (a + data[i]!) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

export interface StoryExportDeps {
  openUrl?: (url: string) => void;
  shareFiles?: (file: File, payload: EvolutionSharePayload) => Promise<boolean>;
  downloadBlob?: (blob: Blob, filename: string) => void;
  clipboardWrite?: (text: string) => Promise<void>;
  metrics?: IEvolutionMetrics | null;
  /** Optional geared THIMG1; otherwise synthetic from classId. */
  gearedThimg1?: Uint8Array;
  classId?: EvolutionClassId;
}

export async function exportEvolutionStory(
  payload: EvolutionSharePayload,
  channel: StoryShareChannel,
  deps: StoryExportDeps = {}
): Promise<StoryExportResult> {
  assertGearedOnlyShareUrl(payload.url);
  deps.metrics?.record({
    name: 'evo.share.prepared',
    childId: payload.childId,
    questId: payload.questId,
    assetKind: 'geared',
  });

  if (channel === 'whatsapp') {
    const wa = buildWhatsAppShareUrl(payload);
    (deps.openUrl ?? defaultOpenUrl)(wa);
    deps.metrics?.record({
      name: 'evo.share.exported',
      childId: payload.childId,
      questId: payload.questId,
      channel: 'whatsapp',
    });
    return 'whatsapp_link';
  }

  const rgba = composeStoryCardRgba({
    payload,
    gearedThimg1: deps.gearedThimg1,
    classId: deps.classId,
  });
  const png = rgbaToPngBytes(rgba, STORY_W, STORY_H);
  // Copy into a fresh ArrayBuffer so BlobPart typing accepts it (TS 5.x DOM libs).
  const pngCopy = Uint8Array.from(png);
  const blob = new Blob([pngCopy], { type: 'image/png' });
  const file = new File([blob], `tappy-heroes-${payload.questId.slice(0, 8)}.png`, {
    type: 'image/png',
  });

  const shareFiles = deps.shareFiles ?? defaultShareFiles;
  const shared = await shareFiles(file, payload);
  if (shared) {
    deps.metrics?.record({
      name: 'evo.share.exported',
      childId: payload.childId,
      questId: payload.questId,
      channel,
    });
    return 'shared_file';
  }

  if (channel === 'instagram' || channel === 'system') {
    (deps.downloadBlob ?? defaultDownloadBlob)(blob, file.name);
    deps.metrics?.record({
      name: 'evo.share.exported',
      childId: payload.childId,
      questId: payload.questId,
      channel,
    });
    return 'downloaded';
  }

  return 'copied';
}

function defaultOpenUrl(url: string) {
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

async function defaultShareFiles(file: File, payload: EvolutionSharePayload): Promise<boolean> {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (!nav || typeof nav.share !== 'function') return false;
  const data: ShareData = {
    files: [file],
    title: payload.title,
    text: payload.text,
  };
  if (typeof nav.canShare === 'function' && !nav.canShare(data)) {
    return false;
  }
  try {
    await nav.share(data);
    return true;
  } catch {
    return false;
  }
}

function defaultDownloadBlob(blob: Blob, filename: string) {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
