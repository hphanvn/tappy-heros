import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEV_MODE_STORAGE_KEY,
  DEV_MODE_TAP_THRESHOLD,
  setDevModeEnabled,
} from '../lib/devMode.js';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const api = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: api,
    configurable: true,
  });
}

describe('devMode', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  afterEach(() => {
    localStorage.removeItem(DEV_MODE_STORAGE_KEY);
  });

  it('persists unlock flag for release builds to read', () => {
    expect(DEV_MODE_TAP_THRESHOLD).toBe(7);
    setDevModeEnabled(true);
    expect(localStorage.getItem(DEV_MODE_STORAGE_KEY)).toBe('1');
    setDevModeEnabled(false);
    expect(localStorage.getItem(DEV_MODE_STORAGE_KEY)).toBeNull();
  });
});
