/**
 * Upload a voice-note WAV to the HTTPS CDN (Cloudflare R2 via upload worker).
 * Returns a public https:// URL for MQTT `wav_cdn_url`, or null when upload
 * is not configured / fails (hub then plays WELCOME cue).
 *
 * Hard rule: never put WAV bytes / base64 / data:audio on MQTT — only this URL.
 */

export interface VoiceCdnUploadConfig {
  uploadUrl?: string;
  uploadToken?: string;
  publicBase?: string;
}

const MAX_WAV_BYTES = 480 * 1024;

function envConfig(): Required<VoiceCdnUploadConfig> {
  return {
    uploadUrl: (import.meta.env.VITE_VOICE_CDN_UPLOAD_URL as string | undefined)?.trim() || '',
    uploadToken: (import.meta.env.VITE_VOICE_CDN_UPLOAD_TOKEN as string | undefined)?.trim() || '',
    publicBase:
      (import.meta.env.VITE_VOICE_CDN_PUBLIC_BASE as string | undefined)?.trim() ||
      'https://cdn.kiddoji.com',
  };
}

function dataUrlToWavBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) throw new Error('Invalid voice data URL');
  const meta = dataUrl.slice(0, comma);
  const b64 = dataUrl.slice(comma + 1);
  if (!meta.includes('base64')) {
    throw new Error('Expected base64 voice data URL');
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: 'audio/wav' });
}

function bytesToBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: 'audio/wav' });
}

export function isVoiceCdnUploadConfigured(cfg?: VoiceCdnUploadConfig): boolean {
  return Boolean((cfg?.uploadUrl ?? envConfig().uploadUrl));
}

/**
 * @param voiceNoteId stable id used as object key
 * @param wav data URL (IndexedDB) or raw PCM WAV bytes
 * @param householdId optional path segment for multi-tenant R2 keys
 * @param cfg optional overrides (tests / non-Vite callers)
 */
export async function uploadVoiceNoteToCdn(
  voiceNoteId: string,
  wav: string | Uint8Array,
  householdId?: string,
  cfg?: VoiceCdnUploadConfig
): Promise<string | null> {
  const resolved = { ...envConfig(), ...cfg };
  if (!resolved.uploadUrl) {
    console.info('[VoiceCDN] Upload URL not configured — hub will use WELCOME cue until set');
    return null;
  }
  if (!voiceNoteId) return null;

  const blob = typeof wav === 'string' ? dataUrlToWavBlob(wav) : bytesToBlob(wav);
  if (blob.size > MAX_WAV_BYTES) {
    console.warn('[VoiceCDN] Refusing upload — WAV exceeds 480KB cap', blob.size);
    return null;
  }

  const hh = encodeURIComponent(householdId || 'default');
  const id = encodeURIComponent(voiceNoteId);
  const endpoint = resolved.uploadUrl.replace(/\/$/, '') + `/voice/${hh}/${id}`;

  const headers: Record<string, string> = {
    'Content-Type': 'audio/wav',
  };
  if (resolved.uploadToken) {
    headers.Authorization = `Bearer ${resolved.uploadToken}`;
  }

  const res = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: blob,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.warn('[VoiceCDN] Upload failed', res.status, text.slice(0, 200));
    return null;
  }

  let publicUrl: string | undefined;
  try {
    const json = (await res.json()) as { url?: string; wav_cdn_url?: string };
    publicUrl = json.url || json.wav_cdn_url;
  } catch {
    // Worker may return empty body — synthesize from public CDN base.
  }

  if (!publicUrl) {
    publicUrl = `${resolved.publicBase.replace(/\/$/, '')}/voice/${hh}/${id}.wav`;
  }

  if (!publicUrl.startsWith('https://') && !publicUrl.startsWith('http://')) {
    console.warn('[VoiceCDN] Rejected non-HTTP URL from upload response');
    return null;
  }
  if (publicUrl.startsWith('data:')) {
    console.warn('[VoiceCDN] Rejected data: URL — must be CDN HTTPS');
    return null;
  }

  console.info('[VoiceCDN] Uploaded', { voiceNoteId, publicUrl, bytes: blob.size });
  return publicUrl;
}
