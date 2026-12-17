/**
 * @file MidnightAutoApprove.test.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  MIDNIGHT_AUTO_APPROVE_KEY,
  isMidnightAutoApproveEnabled,
  setMidnightAutoApproveEnabled,
} from '../domain/entities/MidnightAutoApprove.js';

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
    writable: true,
  });
}

describe('MidnightAutoApprove preference', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('defaults to enabled when unset', () => {
    expect(isMidnightAutoApproveEnabled()).toBe(true);
  });

  it('persists opt-out and opt-in', () => {
    setMidnightAutoApproveEnabled(false);
    expect(localStorage.getItem(MIDNIGHT_AUTO_APPROVE_KEY)).toBe('0');
    expect(isMidnightAutoApproveEnabled()).toBe(false);

    setMidnightAutoApproveEnabled(true);
    expect(localStorage.getItem(MIDNIGHT_AUTO_APPROVE_KEY)).toBe('1');
    expect(isMidnightAutoApproveEnabled()).toBe(true);
  });
});
