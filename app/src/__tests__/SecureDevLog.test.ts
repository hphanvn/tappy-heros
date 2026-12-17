import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAppLog, getAppLogEntries } from '../lib/appEventLog.js';
import { confirmDangerousAction } from '../lib/confirmDangerousAction.js';
import * as devMode from '../lib/devMode.js';
import {
  SECURE_DEV_LOG_STORAGE_KEY,
  appendSecureDevLog,
  clearSecureDevLog,
  peekSecureDevLogCiphertextForTests,
  readSecureDevLogForDisplay,
} from '../lib/secureDevLog.js';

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

describe('secureDevLog', () => {
  beforeEach(async () => {
    installMemoryLocalStorage();
    localStorage.setItem('tappyheroes.clientId', 'test-client');
    clearAppLog();
    await clearSecureDevLog();
  });

  afterEach(async () => {
    clearAppLog();
    await clearSecureDevLog();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('persists ciphertext that is not plaintext', async () => {
    await appendSecureDevLog('Confirmed dangerous action: Wipe', 'warn');
    const blob = peekSecureDevLogCiphertextForTests();
    expect(blob).toBeTruthy();
    expect(blob!).not.toContain('Wipe');
    expect(blob!).not.toContain('Confirmed');
    expect(localStorage.getItem(SECURE_DEV_LOG_STORAGE_KEY)).toBe(blob);
  });

  it('refuses plaintext read when developer mode is off', async () => {
    vi.spyOn(devMode, 'isDevModeEnabled').mockReturnValue(false);
    await appendSecureDevLog('secret-audit-line', 'info');
    expect(await readSecureDevLogForDisplay()).toEqual([]);
    // Ciphertext remains on the phone even though plaintext is refused.
    expect(peekSecureDevLogCiphertextForTests()).toBeTruthy();
  });

  it('decrypts for display only when developer mode is on', async () => {
    vi.spyOn(devMode, 'isDevModeEnabled').mockReturnValue(true);
    await appendSecureDevLog('Factory Reset confirmed', 'warn');
    const rows = await readSecureDevLogForDisplay();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.message).toContain('Factory Reset confirmed');
  });
});

describe('confirmDangerousAction', () => {
  beforeEach(async () => {
    installMemoryLocalStorage();
    localStorage.setItem('tappyheroes.clientId', 'test-client');
    clearAppLog();
    await clearSecureDevLog();
    vi.spyOn(devMode, 'isDevModeEnabled').mockReturnValue(true);
  });

  afterEach(async () => {
    clearAppLog();
    await clearSecureDevLog();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('runs callback only when confirm accepts and audits either way', async () => {
    let ran = 0;
    vi.stubGlobal('confirm', () => false);
    confirmDangerousAction('Unpair hub', () => {
      ran += 1;
    });
    await vi.waitFor(async () => {
      const rows = await readSecureDevLogForDisplay();
      expect(rows.some((r) => /Cancelled dangerous action: Unpair hub/.test(r.message))).toBe(
        true
      );
    });
    expect(ran).toBe(0);

    vi.stubGlobal('confirm', () => true);
    confirmDangerousAction('Unpair hub', () => {
      ran += 1;
    });
    await vi.waitFor(() => {
      expect(ran).toBe(1);
    });
    await vi.waitFor(async () => {
      const rows = await readSecureDevLogForDisplay();
      expect(rows.some((r) => /Confirmed dangerous action: Unpair hub/.test(r.message))).toBe(
        true
      );
    });
    expect(getAppLogEntries().some((e) => e.message.includes('Unpair hub'))).toBe(true);
  });
});
