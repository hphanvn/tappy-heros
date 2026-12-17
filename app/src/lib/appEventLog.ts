/**
 * In-app event log for background / diagnostic status that should not
 * interrupt parents as toasts. Visible only when developer mode is on.
 * Captures PWA `log.*` / console tees, hub `diag_log` MQTT batches, and
 * dangerous-action confirms (also persisted via secureDevLog).
 */

import { isDevModeEnabled } from './devMode.js';
import {
  clearSecureDevLog,
  readSecureDevLogForDisplay,
  type SecureDevLogEntry,
} from './secureDevLog.js';

export type AppLogLevel = 'debug' | 'info' | 'warn' | 'error';
export type AppLogSource = 'pwa' | 'hub';

export interface AppLogEntry {
  id: number;
  at: number;
  level: AppLogLevel;
  source: AppLogSource;
  message: string;
  /** Stable id from secure storage when hydrated (dedupe). */
  secureId?: string;
}

const MAX_ENTRIES = 500;
/** Keep enough for full hub Serial lines and verbose PWA debug. */
const MAX_MESSAGE_CHARS = 2000;

let nextId = 1;
let entries: AppLogEntry[] = [];
const listeners = new Set<() => void>();
const seenSecureIds = new Set<string>();

function emit(): void {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      /* listener errors must not break logging */
    }
  }
}

export function getAppLogEntries(): readonly AppLogEntry[] {
  return entries;
}

export function clearAppLog(): void {
  entries = [];
  seenSecureIds.clear();
  emit();
  void clearSecureDevLog();
}

export function subscribeAppLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Append a diagnostic line for the More → Log page. */
export function pushAppLog(
  message: string,
  level: AppLogLevel = 'info',
  source: AppLogSource = 'pwa'
): void {
  const trimmed = message.trim();
  if (!trimmed) return;
  const entry: AppLogEntry = {
    id: nextId++,
    at: Date.now(),
    level,
    source,
    message: trimmed.slice(0, MAX_MESSAGE_CHARS),
  };
  entries = [entry, ...entries].slice(0, MAX_ENTRIES);
  emit();
}

/** Append many hub lines (batch arrives oldest→newest). */
export function pushAppLogBatch(
  messages: readonly string[],
  level: AppLogLevel = 'debug',
  source: AppLogSource = 'hub'
): void {
  const cleaned = messages.map((m) => m.trim()).filter(Boolean);
  if (cleaned.length === 0) return;
  const batch: AppLogEntry[] = cleaned.map((message) => ({
    id: nextId++,
    at: Date.now(),
    level,
    source,
    message: message.slice(0, MAX_MESSAGE_CHARS),
  }));
  // Reverse so newest of the batch sits at the top of the list.
  entries = [...batch.reverse(), ...entries].slice(0, MAX_ENTRIES);
  emit();
}

function fromSecure(row: SecureDevLogEntry): AppLogEntry {
  return {
    id: nextId++,
    at: row.at,
    level: row.level,
    source: row.source,
    message: row.message,
    secureId: row.id,
  };
}

/**
 * Pull encrypted phone-storage audit lines into the in-memory Log UI.
 * No-op when developer mode is off (secure read refuses plaintext).
 */
export async function hydrateAppLogFromSecureStore(): Promise<void> {
  if (!isDevModeEnabled()) return;
  const stored = await readSecureDevLogForDisplay();
  if (stored.length === 0) return;
  const fresh: AppLogEntry[] = [];
  for (const row of stored) {
    if (seenSecureIds.has(row.id)) continue;
    // Same confirm may already sit in the session buffer from pushAppLog.
    const alreadyLive = entries.some(
      (e) => e.message === row.message && Math.abs(e.at - row.at) < 5000
    );
    seenSecureIds.add(row.id);
    if (alreadyLive) continue;
    fresh.push(fromSecure(row));
  }
  if (fresh.length === 0) return;
  // Keep newest-first ordering across session + persisted lines.
  entries = [...entries, ...fresh]
    .sort((a, b) => b.at - a.at || b.id - a.id)
    .slice(0, MAX_ENTRIES);
  emit();
}
