/**
 * Parent-facing "developer mode" — unlock via Settings (7 taps on the
 * build line). Dev/Vite builds are always unlocked.
 */
import { IS_DEV } from './env.js';

export const DEV_MODE_STORAGE_KEY = 'tappyheroes.devMode';
export const DEV_MODE_TAP_THRESHOLD = 7;

export function isDevModeEnabled(): boolean {
  if (IS_DEV) return true;
  try {
    return localStorage.getItem(DEV_MODE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDevModeEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(DEV_MODE_STORAGE_KEY, '1');
    else localStorage.removeItem(DEV_MODE_STORAGE_KEY);
  } catch {
    /* ignore quota / private mode */
  }
}
