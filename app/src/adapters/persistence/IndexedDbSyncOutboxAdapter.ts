/**
 * @file IndexedDbSyncOutboxAdapter.ts
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ISyncOutboxPort } from '../../domain/ports/ISyncOutboxPort.js';
import type { SyncOutboxRecord } from '../../domain/entities/SyncContracts.js';

interface OutboxSchema extends DBSchema {
  pending_sync_queue: {
    key: string;
    value: SyncOutboxRecord;
  };
}

const DB_NAME = 'kidoji_sync_outbox_db';

export class IndexedDbSyncOutboxAdapter implements ISyncOutboxPort {
  private dbPromise: Promise<IDBPDatabase<OutboxSchema>> | null = null;

  private db(): Promise<IDBPDatabase<OutboxSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<OutboxSchema>(DB_NAME, 1, {
        upgrade(database) {
          if (!database.objectStoreNames.contains('pending_sync_queue')) {
            database.createObjectStore('pending_sync_queue', { keyPath: 'idempotencyKey' });
          }
        },
      });
    }
    return this.dbPromise;
  }

  public async enqueue(record: SyncOutboxRecord): Promise<void> {
    await (await this.db()).put('pending_sync_queue', record);
  }

  public async peekAll(): Promise<SyncOutboxRecord[]> {
    const rows = await (await this.db()).getAll('pending_sync_queue');
    return rows.sort((a, b) => a.createdAt - b.createdAt);
  }

  public async markAttempt(idempotencyKey: string, error?: string): Promise<void> {
    const database = await this.db();
    const existing = await database.get('pending_sync_queue', idempotencyKey);
    if (!existing) return;
    await database.put('pending_sync_queue', {
      ...existing,
      attempts: existing.attempts + 1,
      lastError: error,
    });
  }

  public async acknowledge(idempotencyKey: string): Promise<void> {
    await (await this.db()).delete('pending_sync_queue', idempotencyKey);
  }

  public async clear(): Promise<void> {
    await (await this.db()).clear('pending_sync_queue');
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
