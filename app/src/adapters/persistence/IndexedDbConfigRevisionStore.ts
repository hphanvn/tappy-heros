/**
 * @file IndexedDbConfigRevisionStore.ts
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { IConfigRevisionStore } from '../../domain/ports/IConfigRevisionStore.js';

interface SyncMetaSchema extends DBSchema {
  sync_meta: {
    key: string;
    value: { id: string; configVersion: number; updatedAt: number };
  };
}

const DB_NAME = 'kidoji_sync_meta_db';
const META_KEY = 'household_config';

export class IndexedDbConfigRevisionStore implements IConfigRevisionStore {
  private dbPromise: Promise<IDBPDatabase<SyncMetaSchema>> | null = null;

  private db(): Promise<IDBPDatabase<SyncMetaSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<SyncMetaSchema>(DB_NAME, 1, {
        upgrade(database) {
          if (!database.objectStoreNames.contains('sync_meta')) {
            database.createObjectStore('sync_meta', { keyPath: 'id' });
          }
        },
      });
    }
    return this.dbPromise;
  }

  public async getConfigVersion(): Promise<number> {
    const row = await (await this.db()).get('sync_meta', META_KEY);
    return row?.configVersion ?? 0;
  }

  public async bumpConfigVersion(): Promise<number> {
    return this.setConfigVersion((await this.getConfigVersion()) + 1);
  }

  public async setConfigVersion(version: number): Promise<number> {
    const next = Math.max(0, Math.floor(version));
    await (await this.db()).put('sync_meta', {
      id: META_KEY,
      configVersion: next,
      updatedAt: Date.now(),
    });
    return next;
  }

  public async close(): Promise<void> {
    if (!this.dbPromise) return;
    try {
      const database = await this.dbPromise;
      database.close();
    } catch {
      /* ignore failed open during wipe */
    } finally {
      this.dbPromise = null;
    }
  }
}
