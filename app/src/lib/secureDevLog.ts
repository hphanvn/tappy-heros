/**
 * Persistent developer audit log.
 *
 * - Always appends (release + developer mode).
 * - Ciphertext only in phone storage (AES-GCM, device-bound key).
 * - Plaintext read-back is refused unless developer mode is on.
 */

import { isDevModeEnabled } from './devMode.js';

export const SECURE_DEV_LOG_STORAGE_KEY = 'tappyheroes.secureDevLog.v1';

export type SecureDevLogLevel = 'debug' | 'info' | 'warn' | 'error';
export type SecureDevLogSource = 'pwa' | 'hub';

export interface SecureDevLogEntry {
  id: string;
  at: number;
  level: SecureDevLogLevel;
  source: SecureDevLogSource;
  message: string;
}

const MAX_ENTRIES = 500;
const MAX_MESSAGE_CHARS = 2000;
const PBKDF2_ITERATIONS = 120_000;
/** Key-stretching salt — not a password; ciphertext still needs WebCrypto + this app. */
const KEY_STRETCH_SALT = 'tappy-heroes-secure-dev-log-v1';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function deviceBoundMaterial(): string {
  try {
    return localStorage.getItem('tappyheroes.clientId') || 'anonymous-device';
  } catch {
    return 'anonymous-device';
  }
}

function newEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `log-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function deriveAesKey(): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(`${KEY_STRETCH_SALT}:${deviceBoundMaterial()}`),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: textEncoder.encode(KEY_STRETCH_SALT),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptPayload(plaintext: string): Promise<string> {
  const key = await deriveAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    textEncoder.encode(plaintext)
  );
  const packed = new Uint8Array(iv.length + cipher.byteLength);
  packed.set(iv, 0);
  packed.set(new Uint8Array(cipher), iv.length);
  return bytesToBase64(packed);
}

async function decryptPayload(blob: string): Promise<string> {
  const packed = base64ToBytes(blob);
  if (packed.length < 13) throw new Error('secureDevLog: truncated blob');
  const iv = packed.slice(0, 12);
  const data = packed.slice(12);
  const key = await deriveAesKey();
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  return textDecoder.decode(plain);
}

function readCiphertext(): string | null {
  try {
    return localStorage.getItem(SECURE_DEV_LOG_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeCiphertext(blob: string): void {
  try {
    localStorage.setItem(SECURE_DEV_LOG_STORAGE_KEY, blob);
  } catch {
    /* quota / private mode — drop persistence, caller still has in-memory path */
  }
}

async function loadEntriesUnlocked(): Promise<SecureDevLogEntry[]> {
  const blob = readCiphertext();
  if (!blob) return [];
  try {
    const raw = await decryptPayload(blob);
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((row): row is SecureDevLogEntry => {
        if (!row || typeof row !== 'object') return false;
        const r = row as SecureDevLogEntry;
        return (
          typeof r.id === 'string' &&
          typeof r.at === 'number' &&
          typeof r.message === 'string' &&
          (r.level === 'debug' ||
            r.level === 'info' ||
            r.level === 'warn' ||
            r.level === 'error') &&
          (r.source === 'pwa' || r.source === 'hub')
        );
      })
      .slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

async function persistEntries(entries: SecureDevLogEntry[]): Promise<void> {
  const blob = await encryptPayload(JSON.stringify(entries.slice(0, MAX_ENTRIES)));
  writeCiphertext(blob);
}

/** Append one audit line. Always records (release included). */
export async function appendSecureDevLog(
  message: string,
  level: SecureDevLogLevel = 'info',
  source: SecureDevLogSource = 'pwa'
): Promise<SecureDevLogEntry | null> {
  const trimmed = message.trim();
  if (!trimmed) return null;
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }
  const entry: SecureDevLogEntry = {
    id: newEntryId(),
    at: Date.now(),
    level,
    source,
    message: trimmed.slice(0, MAX_MESSAGE_CHARS),
  };
  const prev = await loadEntriesUnlocked();
  await persistEntries([entry, ...prev]);
  return entry;
}

/**
 * Decrypt + return entries for the in-app Log page.
 * Returns [] when developer mode is off — ciphertext stays unread.
 */
export async function readSecureDevLogForDisplay(): Promise<readonly SecureDevLogEntry[]> {
  if (!isDevModeEnabled()) return [];
  if (typeof crypto === 'undefined' || !crypto.subtle) return [];
  return loadEntriesUnlocked();
}

/** Wipe persisted ciphertext (More → Clear log, or phone wipe). */
export async function clearSecureDevLog(): Promise<void> {
  try {
    localStorage.removeItem(SECURE_DEV_LOG_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** Test helper — peek raw storage without decrypting. */
export function peekSecureDevLogCiphertextForTests(): string | null {
  return readCiphertext();
}
