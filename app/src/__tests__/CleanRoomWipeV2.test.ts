import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLEAN_ROOM_INDEXED_DB_NAMES,
  LIFECYCLE_CHANNEL_NAME,
  executeCleanRoomWipe,
  registerClosableIndexedDb,
} from '../domain/services/PwaCleanRoomWipe.js';

function installMemoryStorage(targetName: 'localStorage' | 'sessionStorage') {
  const store = new Map<string, string>();
  const mock: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k) => (store.has(k) ? store.get(k)! : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    key: (idx) => Array.from(store.keys())[idx] ?? null,
  };
  Object.defineProperty(globalThis, targetName, {
    value: mock,
    configurable: true,
    writable: true,
  });
}

describe('PwaCleanRoomWipe v2 clean-room teardown', () => {
  const originalLocalStorage = globalThis.localStorage;
  const originalSessionStorage = globalThis.sessionStorage;
  const originalIndexedDb = globalThis.indexedDB;
  const originalCaches = globalThis.caches;
  const originalBroadcast = globalThis.BroadcastChannel;

  beforeEach(() => {
    installMemoryStorage('localStorage');
    installMemoryStorage('sessionStorage');
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'sessionStorage', {
      value: originalSessionStorage,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'caches', {
      value: originalCaches,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      value: originalBroadcast,
      configurable: true,
      writable: true,
    });
  });

  it('closes registered IDBs first, deletes all household+workbox DBs, clears caches & sessionStorage, and preserves only non-PII prefs', async () => {
    localStorage.setItem('tappyheroes.locale', 'vi');
    localStorage.setItem('tappyheroes.themeMode', 'night');
    localStorage.setItem('tappyheroes.pairedHubId', 'HF-HUB-123');
    localStorage.setItem('tappyheroes.doSession', '{"authToken":"secret"}');
    localStorage.setItem('tappyheroes.pairEpoch', 'ep_old');
    localStorage.setItem('tappyheroes.deviceClientId', 'pwa_abc');
    sessionStorage.setItem('draft_secret', '1234');

    const callOrder: string[] = [];
    const unreg = registerClosableIndexedDb(async () => {
      callOrder.push('close_db');
    });

    const deletedDbs: string[] = [];
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: {
        databases: async () => [
          { name: 'kidoji_companion_db' },
          { name: 'kidoji_sync_meta_db' },
          { name: 'kidoji_sync_outbox_db' },
          { name: 'tappyheroes_coach_db' },
          { name: 'workbox-expiration' },
        ],
        deleteDatabase: (name: string) => {
          callOrder.push(`delete:${name}`);
          deletedDbs.push(name);
          const req: Record<string, unknown> = {};
          queueMicrotask(() => {
            if (typeof req.onsuccess === 'function') {
              (req.onsuccess as () => void)();
            }
          });
          return req;
        },
      },
    });

    const deletedCaches: string[] = [];
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      writable: true,
      value: {
        keys: async () => ['workbox-precache-v2-abc', 'api-cache', 'avatar-thumbs'],
        delete: async (name: string) => {
          deletedCaches.push(name);
          return true;
        },
      },
    });

    const postedMessages: Array<{ channel: string; data: unknown }> = [];
    class MockBroadcastChannel {
      name: string;
      constructor(name: string) {
        this.name = name;
      }
      postMessage(data: unknown) {
        callOrder.push('broadcast');
        postedMessages.push({ channel: this.name, data });
      }
      addEventListener() {}
      removeEventListener() {}
      close() {}
    }
    Object.defineProperty(globalThis, 'BroadcastChannel', {
      configurable: true,
      writable: true,
      value: MockBroadcastChannel,
    });

    try {
      const result = await executeCleanRoomWipe({ broadcast: true });

      expect(result.allIndexedDbsDeleted).toBe(true);
      expect(result.blockedDbNames).toEqual([]);
      for (const dbName of CLEAN_ROOM_INDEXED_DB_NAMES) {
        expect(deletedDbs).toContain(dbName);
      }
      // Registered IDB closers MUST finish before deleteDatabase runs
      expect(callOrder.indexOf('close_db')).toBeGreaterThan(-1);
      expect(callOrder.indexOf('close_db')).toBeLessThan(
        callOrder.indexOf('delete:kidoji_companion_db')
      );

      // Strictly preserve non-PII UX prefs + wipedAt tombstone; purge PII/tokens
      expect(localStorage.getItem('tappyheroes.locale')).toBe('vi');
      expect(localStorage.getItem('tappyheroes.themeMode')).toBe('night');
      expect(localStorage.getItem('tappyheroes.companion.wipedAt')).toBeTruthy();
      expect(localStorage.getItem('tappyheroes.pairedHubId')).toBeNull();
      expect(localStorage.getItem('tappyheroes.doSession')).toBeNull();
      expect(localStorage.getItem('tappyheroes.pairEpoch')).toBeNull();
      expect(localStorage.getItem('tappyheroes.deviceClientId')).toBeNull();
      expect(sessionStorage.getItem('draft_secret')).toBeNull();

      // Workbox precache preserved; runtime caches wiped
      expect(deletedCaches).toContain('api-cache');
      expect(deletedCaches).toContain('avatar-thumbs');
      expect(deletedCaches).not.toContain('workbox-precache-v2-abc');

      // Peer tabs notified on tappyheroes.lifecycle
      expect(
        postedMessages.some(
          (m) =>
            m.channel === LIFECYCLE_CHANNEL_NAME &&
            (m.data as { type?: string })?.type === 'WIPE_AND_CLOSE'
        )
      ).toBe(true);
    } finally {
      unreg();
    }
  });
});
