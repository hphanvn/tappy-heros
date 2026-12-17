/**
 * Decode a `data:` / https avatar URL into raw bytes for Evolution face → AI image.
 * Face bytes stay in RAM for the job only (never written to hub MQTT).
 */
export function dataUrlToBytes(dataUrl: string): Uint8Array | null {
  const trimmed = dataUrl.trim();
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/i.exec(trimmed);
  if (!m) return null;
  const isB64 = Boolean(m[2]);
  const payload = m[3] ?? '';
  try {
    if (isB64) {
      const bin = atob(payload);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    const decoded = decodeURIComponent(payload);
    const out = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) out[i] = decoded.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** MIME from a data URL, defaulting to image/jpeg for avatars. */
export function dataUrlMime(dataUrl: string): string {
  const m = /^data:([^;,]+)/i.exec(dataUrl.trim());
  return m?.[1]?.trim() || 'image/jpeg';
}

/**
 * Compress an image File to a JPEG data URL suitable for IndexedDB avatar storage.
 */
export async function fileToAvatarDataUrl(file: File, maxEdge = 256, quality = 0.72): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}
