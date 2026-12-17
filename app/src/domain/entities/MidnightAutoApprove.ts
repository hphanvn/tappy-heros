/**
 * Parent preference: settle leftover PENDING_APPROVAL taps at local midnight.
 * Default enabled (missing key === on) to preserve prior behavior.
 */

export const MIDNIGHT_AUTO_APPROVE_KEY = 'tappyheroes.midnightAutoApprove';

export function isMidnightAutoApproveEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  return localStorage.getItem(MIDNIGHT_AUTO_APPROVE_KEY) !== '0';
}

export function setMidnightAutoApproveEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(MIDNIGHT_AUTO_APPROVE_KEY, enabled ? '1' : '0');
}
