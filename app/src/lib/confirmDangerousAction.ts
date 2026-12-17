/**
 * Confirm-only gate for destructive / sensitive parent actions.
 * Replaces the former Parental PIN modal: ask once, audit to the secure dev log.
 */

import { pushAppLog } from './appEventLog.js';
import { appendSecureDevLog } from './secureDevLog.js';

export type DangerousActionOutcome = 'confirmed' | 'cancelled';

function auditMessage(actionTitle: string, outcome: DangerousActionOutcome): string {
  const label = actionTitle.trim() || 'Sensitive action';
  return outcome === 'confirmed'
    ? `Confirmed dangerous action: ${label}`
    : `Cancelled dangerous action: ${label}`;
}

/** Persist + mirror (UI Log only opens in developer mode). */
function recordOutcome(actionTitle: string, outcome: DangerousActionOutcome): void {
  const message = auditMessage(actionTitle, outcome);
  const level = outcome === 'confirmed' ? 'warn' : 'info';
  pushAppLog(message, level, 'pwa');
  void appendSecureDevLog(message, level, 'pwa');
}

/**
 * Ask the user to confirm, always write the outcome to the secure dev log,
 * then run `onConfirmed` only when they accept.
 */
export function confirmDangerousAction(
  actionTitle: string,
  onConfirmed: () => void | Promise<void>
): void {
  const ask: ((message?: string) => boolean) | null =
    typeof window !== 'undefined' && typeof window.confirm === 'function'
      ? window.confirm.bind(window)
      : typeof globalThis.confirm === 'function'
        ? globalThis.confirm.bind(globalThis)
        : null;
  const ok = ask ? Boolean(ask(actionTitle)) : false;
  recordOutcome(actionTitle, ok ? 'confirmed' : 'cancelled');
  if (!ok) return;
  void Promise.resolve(onConfirmed()).catch((err) => {
    const detail = err instanceof Error ? err.message : String(err);
    pushAppLog(`Dangerous action failed: ${detail}`, 'error', 'pwa');
    void appendSecureDevLog(`Dangerous action failed: ${detail}`, 'error', 'pwa');
  });
}
