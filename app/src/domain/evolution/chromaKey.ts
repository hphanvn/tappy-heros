/**
 * Recover alpha from Gemini/Muse rasters that cannot emit a real transparent channel.
 * Prompt asks for a flat magenta (#FF00FF) backdrop; we key it out here.
 * JPEG destroys pure magenta, so we also match “magenta-family” pixels and
 * flood-fill edge-connected backdrop when the model paints white/sky instead.
 */

/** Magenta chromakey — rare in kid skin/hair/costume, easy to prompt. */
export const ADVENTURE_ART_CHROMA_RGB = { r: 255, g: 0, b: 255 } as const;

export const ADVENTURE_ART_CHROMA_HEX = '#FF00FF';

/** Hard-key distance (0–441 RGB Euclidean). Below → fully transparent. */
export const CHROMA_HARD_RADIUS = 72;

/** Soft edge width beyond hard radius (feathers fringes). */
export const CHROMA_SOFT_WIDTH = 36;

/**
 * JPEG-safe magenta: min(R,B) − G. Pure #FF00FF → 255; skin/costume rarely score high.
 * Threshold tuned for Gemini JPEG chroma bleed.
 */
export const MAGENTA_FAMILY_SCORE = 70;

/** Min clear fraction after magenta key before we trust it alone. */
export const CHROMA_MIN_CLEAR_RATIO = 0.12;

/** Edge flood-fill RGB distance to seed backdrop colors. */
export const EDGE_FLOOD_TOLERANCE = 42;

function rgbDist(r: number, g: number, b: number, kr: number, kg: number, kb: number): number {
  const dr = r - kr;
  const dg = g - kg;
  const db = b - kb;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/** True when pixel looks like magenta / hot-pink key (survives JPEG). */
export function isMagentaFamily(r: number, g: number, b: number): boolean {
  if (Math.min(r, b) - g >= MAGENTA_FAMILY_SCORE) return true;
  return rgbDist(r, g, b, ADVENTURE_ART_CHROMA_RGB.r, ADVENTURE_ART_CHROMA_RGB.g, ADVENTURE_ART_CHROMA_RGB.b) <=
    CHROMA_HARD_RADIUS;
}

/**
 * Mutate RGBA in place: pixels near the chromakey become transparent.
 * Existing low-alpha pixels are left alone (already-transparent PNG).
 */
export function applyChromaKeyInPlace(
  rgba: Uint8ClampedArray,
  opts?: {
    key?: { r: number; g: number; b: number };
    hardRadius?: number;
    softWidth?: number;
  }
): void {
  const key = opts?.key ?? ADVENTURE_ART_CHROMA_RGB;
  const hard = opts?.hardRadius ?? CHROMA_HARD_RADIUS;
  const soft = opts?.softWidth ?? CHROMA_SOFT_WIDTH;
  const softEnd = hard + soft;

  for (let i = 0; i < rgba.length; i += 4) {
    const existingA = rgba[i + 3]!;
    // Preserve real alpha when the decoder already supplied it.
    if (existingA < 250) continue;

    const r = rgba[i]!;
    const g = rgba[i + 1]!;
    const b = rgba[i + 2]!;

    // JPEG-safe magenta family → hard clear (before soft Euclidean band).
    if (Math.min(r, b) - g >= MAGENTA_FAMILY_SCORE) {
      rgba[i + 3] = 0;
      continue;
    }

    const d = rgbDist(r, g, b, key.r, key.g, key.b);
    if (d <= hard) {
      rgba[i + 3] = 0;
    } else if (d < softEnd) {
      const t = (d - hard) / soft;
      rgba[i + 3] = Math.round(255 * t);
    }
  }
}

/** Fraction of pixels that are fully transparent after keying (0..1). */
export function transparentPixelRatio(rgba: Uint8ClampedArray): number {
  if (rgba.length < 4) return 0;
  let clear = 0;
  const n = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < 16) clear++;
  }
  return clear / n;
}

function sampleCornerMedian(rgba: Uint8ClampedArray, w: number, h: number): {
  r: number;
  g: number;
  b: number;
} {
  const pts = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
    [Math.floor(w / 2), 0],
    [Math.floor(w / 2), h - 1],
    [0, Math.floor(h / 2)],
    [w - 1, Math.floor(h / 2)],
  ] as const;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (const [x, y] of pts) {
    const o = (y * w + x) * 4;
    if (rgba[o + 3]! < 16) continue; // already keyed
    rs.push(rgba[o]!);
    gs.push(rgba[o + 1]!);
    bs.push(rgba[o + 2]!);
  }
  if (rs.length === 0) return { r: 255, g: 0, b: 255 };
  const mid = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)]!;
  };
  return { r: mid(rs), g: mid(gs), b: mid(bs) };
}

function nearBackdrop(
  r: number,
  g: number,
  b: number,
  seeds: Array<{ r: number; g: number; b: number }>,
  tol: number
): boolean {
  if (isMagentaFamily(r, g, b)) return true;
  // Near-white / light gray plate fill (common Gemini default).
  if (r > 228 && g > 228 && b > 228) return true;
  for (const s of seeds) {
    if (rgbDist(r, g, b, s.r, s.g, s.b) <= tol) return true;
  }
  return false;
}

/**
 * Flood-fill from image edges: clear backdrop that touches the border.
 * Safe for character plates — costume interior colors are not edge-connected.
 */
export function applyEdgeFloodKeyInPlace(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts?: { tolerance?: number }
): void {
  const tol = opts?.tolerance ?? EDGE_FLOOD_TOLERANCE;
  const n = width * height;
  if (n === 0) return;

  const corner = sampleCornerMedian(rgba, width, height);
  const seeds = [corner, ADVENTURE_ART_CHROMA_RGB, { r: 255, g: 255, b: 255 }];

  const visited = new Uint8Array(n);
  const queue = new Int32Array(n);
  let qh = 0;
  let qt = 0;

  const enqueue = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = y * width + x;
    if (visited[idx]) return;
    const o = idx * 4;
    if (rgba[o + 3]! < 16) {
      visited[idx] = 1;
      return;
    }
    if (!nearBackdrop(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, seeds, tol)) return;
    visited[idx] = 1;
    queue[qt++] = idx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (qh < qt) {
    const idx = queue[qh++]!;
    const o = idx * 4;
    rgba[o + 3] = 0;
    const x = idx % width;
    const y = (idx / width) | 0;
    enqueue(x - 1, y);
    enqueue(x + 1, y);
    enqueue(x, y - 1);
    enqueue(x, y + 1);
  }
}

/**
 * Full cutout pass for adventure-art plates: magenta key, then edge flood if needed.
 */
export function cutoutAdventureArtInPlace(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): { clearRatio: number; usedEdgeFlood: boolean } {
  applyChromaKeyInPlace(rgba);
  let clearRatio = transparentPixelRatio(rgba);
  let usedEdgeFlood = false;
  if (clearRatio < CHROMA_MIN_CLEAR_RATIO) {
    applyEdgeFloodKeyInPlace(rgba, width, height);
    usedEdgeFlood = true;
    clearRatio = transparentPixelRatio(rgba);
  }
  return { clearRatio, usedEdgeFlood };
}
