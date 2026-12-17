/**
 * Phone storage contracts — Safari “clear cache” ≠ wipe; Unpair / Clear phone data must.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  PWA_INDEXED_DB_NAMES,
  PENDING_LOCAL_WIPE_STORAGE_KEY,
  PENDING_LOCAL_WIPE_QUERY_PARAM,
  wipeLocalPwaStateAfterUnpair,
  scheduleLocalPwaWipeForNextBoot,
  applyPendingLocalPwaWipeIfNeeded,
  reloadForPendingLocalPwaWipe,
  setPairedHubId,
  getPairedHubId,
  getOrCreateDeviceClientId,
  resetDeviceClientIdForTests,
  DEVICE_CLIENT_ID_STORAGE_KEY,
  PAIRED_HUB_ID_STORAGE_KEY,
} from '../domain/entities/HubPairingContracts.js';
import { COMPANION_WIPED_AT_STORAGE_KEY } from '../domain/services/CompanionCrossSync.js';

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
  Object.defineProperty(globalThis, 'sessionStorage', {
    value: api,
    configurable: true,
  });
}

function installIndexedDbMock(opts?: { blocked?: boolean }) {
  const deleted: string[] = [];
  const blocked: string[] = [];
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      deleteDatabase: (name: string) => {
        deleted.push(name);
        const req = {
          onsuccess: null as null | (() => void),
          onerror: null as null | (() => void),
          onblocked: null as null | (() => void),
        };
        queueMicrotask(() => {
          if (opts?.blocked) {
            blocked.push(name);
            req.onblocked?.();
            return;
          }
          req.onsuccess?.();
        });
        return req;
      },
    },
  });
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      keys: async () => ['images-cache', 'api-cache'],
      delete: async () => true,
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      serviceWorker: {
        getRegistrations: async () => [{ unregister: async () => true }],
      },
    },
  });
  return { deleted, blocked };
}

describe('PWA storage wipe contracts', () => {
  beforeEach(() => {
    resetDeviceClientIdForTests();
    installMemoryLocalStorage();
    vi.useRealTimers();
  });

  it('persists pairing keys that Safari cache clear does not remove', () => {
    const id = getOrCreateDeviceClientId();
    setPairedHubId('HF-HUB-1');
    expect(localStorage.getItem(DEVICE_CLIENT_ID_STORAGE_KEY)).toBe(id);
    expect(localStorage.getItem(PAIRED_HUB_ID_STORAGE_KEY)).toBe('HF-HUB-1');
    expect(getPairedHubId()).toBe('HF-HUB-1');
  });

  it('wipe removes pairing + deletes every known IndexedDB name', async () => {
    getOrCreateDeviceClientId();
    setPairedHubId('HF-HUB-WIPE');
    localStorage.setItem('tappyheroes.parentPin', '1234');
    const { deleted } = installIndexedDbMock();

    await wipeLocalPwaStateAfterUnpair();

    expect(getPairedHubId()).toBeNull();
    expect(localStorage.getItem('tappyheroes.parentPin')).toBeNull();
    expect(PWA_INDEXED_DB_NAMES).toEqual(
      expect.arrayContaining([
        'kidoji_companion_db',
        'kidoji_sync_meta_db',
        'kidoji_sync_outbox_db',
        'tappyheroes_coach_db',
      ])
    );
    for (const name of PWA_INDEXED_DB_NAMES) {
      expect(deleted).toContain(name);
    }
  });

  it('scheduleLocalPwaWipeForNextBoot clears storage but keeps pending flag (no IDB delete yet)', async () => {
    getOrCreateDeviceClientId();
    setPairedHubId('HF-HUB-DEFER');
    localStorage.setItem('tappyheroes.parentPin', '9999');
    localStorage.setItem(COMPANION_WIPED_AT_STORAGE_KEY, '1700000001000');
    const { deleted } = installIndexedDbMock();

    await scheduleLocalPwaWipeForNextBoot();

    expect(getPairedHubId()).toBeNull();
    expect(localStorage.getItem('tappyheroes.parentPin')).toBeNull();
    expect(localStorage.getItem(PENDING_LOCAL_WIPE_STORAGE_KEY)).toBe('1');
    // Tombstone must survive clear — otherwise retained companion sync restores ghost kids.
    expect(localStorage.getItem(COMPANION_WIPED_AT_STORAGE_KEY)).toBe('1700000001000');
    // Live App still holds openDB — schedule must not rely on deleteDatabase.
    expect(deleted).toEqual([]);
  });

  it('scheduleLocalPwaWipeForNextBoot stamps wipedAt when none was set yet', async () => {
    installIndexedDbMock();
    const before = Date.now();
    await scheduleLocalPwaWipeForNextBoot();
    const stamped = Number(localStorage.getItem(COMPANION_WIPED_AT_STORAGE_KEY));
    expect(stamped).toBeGreaterThanOrEqual(before);
  });

  it('applyPendingLocalPwaWipeIfNeeded finishes IDB wipe on next boot', async () => {
    localStorage.setItem(PENDING_LOCAL_WIPE_STORAGE_KEY, '1');
    localStorage.setItem(COMPANION_WIPED_AT_STORAGE_KEY, '1700000002000');
    localStorage.setItem('stale-kid', 'Leo');
    const { deleted } = installIndexedDbMock();

    const wiped = await applyPendingLocalPwaWipeIfNeeded();

    expect(wiped).toBe(true);
    expect(localStorage.getItem(PENDING_LOCAL_WIPE_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem('stale-kid')).toBeNull();
    expect(localStorage.getItem(COMPANION_WIPED_AT_STORAGE_KEY)).toBe('1700000002000');
    for (const name of PWA_INDEXED_DB_NAMES) {
      expect(deleted).toContain(name);
    }
  });

  it('applyPendingLocalPwaWipeIfNeeded is a no-op without pending flag', async () => {
    localStorage.setItem('keep', '1');
    const { deleted } = installIndexedDbMock();

    const wiped = await applyPendingLocalPwaWipeIfNeeded();

    expect(wiped).toBe(false);
    expect(localStorage.getItem('keep')).toBe('1');
    expect(deleted).toEqual([]);
  });

  it('applyPendingLocalPwaWipeIfNeeded honors ?local_wipe=1 when LS was cleared', async () => {
    localStorage.setItem('stale-kid', 'Leo');
    const { deleted } = installIndexedDbMock();
    let href = `http://localhost/?${PENDING_LOCAL_WIPE_QUERY_PARAM}=1`;
    const replaceState = (state: unknown, title: string, url: string) => {
      href = `http://localhost${url}`;
    };
    vi.stubGlobal('window', {
      location: {
        get href() {
          return href;
        },
      },
      history: { replaceState },
    });

    const wiped = await applyPendingLocalPwaWipeIfNeeded();

    expect(wiped).toBe(true);
    expect(localStorage.getItem('stale-kid')).toBeNull();
    expect(href).not.toContain(PENDING_LOCAL_WIPE_QUERY_PARAM);
    for (const name of PWA_INDEXED_DB_NAMES) {
      expect(deleted).toContain(name);
    }
    vi.unstubAllGlobals();
  });

  it('reloadForPendingLocalPwaWipe navigates with local_wipe query', () => {
    const calls: string[] = [];
    vi.stubGlobal('window', {
      location: {
        href: 'http://localhost/home',
        replace: (url: string) => {
          calls.push(String(url));
        },
        reload: () => {
          calls.push('reload');
        },
      },
    });
    try {
      reloadForPendingLocalPwaWipe();
      expect(calls).toHaveLength(1);
      expect(calls[0]).toContain(`${PENDING_LOCAL_WIPE_QUERY_PARAM}=1`);
      expect(calls[0]).toContain('/home');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('blocked deleteDatabase does not resolve as immediate success', async () => {
    vi.useFakeTimers();
    getOrCreateDeviceClientId();
    const { deleted, blocked } = installIndexedDbMock({ blocked: true });

    const wipePromise = wipeLocalPwaStateAfterUnpair();
    // Allow microtasks to fire onblocked handlers.
    await Promise.resolve();
    await Promise.resolve();

    expect(blocked.length).toBe(PWA_INDEXED_DB_NAMES.length);
    expect(deleted.length).toBe(PWA_INDEXED_DB_NAMES.length);

    // Still pending until the bounded timeout — previously onblocked resolved instantly.
    let settled = false;
    void wipePromise.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(1500);
    await wipePromise;
    expect(settled).toBe(true);
  });
});
