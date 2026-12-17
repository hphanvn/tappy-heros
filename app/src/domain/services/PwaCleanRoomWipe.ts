/**
 * @file PwaCleanRoomWipe.ts
 * @description Atomic Clean-Room Wipe for the Companion PWA across tabs, IndexedDB,
 * CacheStorage, localStorage, and sessionStorage while preserving strictly non-PII
 * UX preferences (`locale`, `themeMode`).
 */

export const LIFECYCLE_CHANNEL_NAME = 'tappyheroes.lifecycle';

export const PRESERVED_NON_PII_KEYS = [
  'tappyheroes.locale',
  'tappyheroes.themeMode',
] as const;

export const CLEAN_ROOM_INDEXED_DB_NAMES = [
  'kidoji_companion_db',
  'kidoji_sync_meta_db',
  'kidoji_sync_outbox_db',
  'tappyheroes_coach_db',
  'workbox-expiration',
] as const;

const PENDING_WIPE_KEY = 'tappyheroes.pendingLocalWipe';
const WIPED_AT_KEY = 'tappyheroes.companion.wipedAt';

type CloseFn = () => Promise<void> | void;
const registeredClosers = new Set<CloseFn>();

export function registerClosableIndexedDb(closeFn: CloseFn): () => void {
  registeredClosers.add(closeFn);
  return () => {
    registeredClosers.delete(closeFn);
  };
}

export async function closeRegisteredIndexedDbs(): Promise<void> {
  const tasks: Array<Promise<void>> = [];
  for (const fn of registeredClosers) {
    tasks.push(
      Promise.resolve()
        .then(() => fn())
        .catch(() => {})
    );
  }
  await Promise.all(tasks);
}

let activeChannel: BroadcastChannel | null = null;

export function initLifecycleChannel(onPeerWipe?: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') {
    return () => {};
  }
  try {
    if (!activeChannel) {
      activeChannel = new BroadcastChannel(LIFECYCLE_CHANNEL_NAME);
    }
    const handler = (ev: MessageEvent) => {
      if (ev?.data?.type !== 'WIPE_AND_CLOSE') return;
      void closeRegisteredIndexedDbs().finally(() => {
        try {
          onPeerWipe?.();
        } catch {
          /* ignore */
        }
        try {
          if (typeof window !== 'undefined' && typeof window.location?.reload === 'function') {
            window.location.reload();
          }
        } catch {
          /* ignore */
        }
      });
    };
    activeChannel.addEventListener('message', handler);
    return () => {
      activeChannel?.removeEventListener('message', handler);
    };
  } catch {
    return () => {};
  }
}

export function broadcastWipeAndClose(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = activeChannel ?? new BroadcastChannel(LIFECYCLE_CHANNEL_NAME);
    ch.postMessage({ type: 'WIPE_AND_CLOSE', ts: Date.now() });
    if (!activeChannel) ch.close();
  } catch {
    /* ignore */
  }
}

export function wipePreservingNonPiiLocalStorage(extraPreserve: readonly string[] = []): void {
  if (typeof localStorage === 'undefined') return;
  const keepSet = new Set<string>([...PRESERVED_NON_PII_KEYS, ...extraPreserve]);
  const preserved = new Map<string, string>();
  for (const key of keepSet) {
    try {
      const v = localStorage.getItem(key);
      if (v !== null) preserved.set(key, v);
    } catch {
      /* ignore */
    }
  }
  try {
    localStorage.clear();
  } catch {
    try {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) keys.push(k);
      }
      for (const k of keys) localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
  for (const [k, v] of preserved.entries()) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  }
}

async function deleteSingleIndexedDb(name: string, timeoutMs = 1500): Promise<boolean> {
  if (typeof indexedDB === 'undefined') return true;
  for (let attempt = 0; attempt < 3; attempt++) {
    const clean = await new Promise<boolean>((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, timeoutMs);
      try {
        const req = indexedDB.deleteDatabase(name);
        req.onsuccess = () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(true);
          }
        };
        req.onerror = () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(false);
          }
        };
        req.onblocked = () => {
          void closeRegisteredIndexedDbs();
        };
      } catch {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(false);
        }
      }
    });
    if (clean) return true;
    await new Promise((r) => setTimeout(r, 60));
  }
  return false;
}

export async function wipeNonPrecacheCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((n) => !n.startsWith('workbox-precache'))
        .map((n) => caches.delete(n).catch(() => false))
    );
  } catch {
    /* ignore */
  }
}

export interface CleanRoomWipeResult {
  allIndexedDbsDeleted: boolean;
  deletedDbNames: string[];
  blockedDbNames: string[];
}

export async function executeCleanRoomWipe(opts?: {
  broadcast?: boolean;
  extraPreserveKeys?: readonly string[];
}): Promise<CleanRoomWipeResult> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PENDING_WIPE_KEY, '1');
    }
  } catch {
    /* ignore */
  }

  if (opts?.broadcast !== false) {
    broadcastWipeAndClose();
    await new Promise((r) => setTimeout(r, 40));
  }

  await closeRegisteredIndexedDbs();

  const preserveDuringWipe = [PENDING_WIPE_KEY, ...(opts?.extraPreserveKeys ?? [])];
  wipePreservingNonPiiLocalStorage(preserveDuringWipe);

  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.clear();
    }
  } catch {
    /* ignore */
  }

  const dbSet = new Set<string>(CLEAN_ROOM_INDEXED_DB_NAMES);
  try {
    const listFn = (indexedDB as unknown as { databases?: () => Promise<Array<{ name?: string }>> })
      ?.databases;
    if (typeof listFn === 'function') {
      const list = await listFn.call(indexedDB);
      for (const entry of list || []) {
        const nm = entry?.name;
        if (nm && (nm.startsWith('kidoji') || nm.startsWith('tappyheroes') || nm.startsWith('workbox'))) {
          dbSet.add(nm);
        }
      }
    }
  } catch {
    /* Safari private mode / mock without indexedDB.databases() */
  }

  const deletedDbNames: string[] = [];
  const blockedDbNames: string[] = [];
  for (const name of dbSet) {
    const ok = await deleteSingleIndexedDb(name);
    if (ok) deletedDbNames.push(name);
    else blockedDbNames.push(name);
  }

  await wipeNonPrecacheCaches();

  const allDeleted = blockedDbNames.length === 0;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(WIPED_AT_KEY, String(Date.now()));
      if (allDeleted) {
        localStorage.removeItem(PENDING_WIPE_KEY);
      }
    }
  } catch {
    /* ignore */
  }

  return {
    allIndexedDbsDeleted: allDeleted,
    deletedDbNames,
    blockedDbNames,
  };
}
