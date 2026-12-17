/**
 * @file IndexedDbOfflineCacheAdapter.ts
 * @description Offline-first persistence adapter using IndexedDB (via 'idb').
 * Implements IHouseholdDataStore so a future D1/API adapter can swap in cleanly.
 */

import { openDB, DBSchema, IDBPDatabase } from 'idb';
import type { IHouseholdDataStore, VoiceNoteRecord } from '../../domain/ports/IHouseholdDataStore.js';
import type { TaskDefinition, TaskExecution } from '../../domain/entities/ChoreTask.js';
import { normalizeTaskDefinition } from '../../domain/entities/ChoreTask.js';
import type { ChildProfileProps } from '../../domain/entities/ChildProfile.js';

interface KidojiDBSchema extends DBSchema {
  households: {
    key: string;
    value: any;
  };
  child_profiles: {
    key: string;
    value: ChildProfileProps;
    indexes: { 'by-household': string };
  };
  quest_bands: {
    key: string;
    value: any;
    indexes: { 'by-child': string };
  };
  task_definitions: {
    key: string;
    value: TaskDefinition;
  };
  task_executions: {
    key: string;
    value: TaskExecution;
    indexes: { 'by-child-status': [string, string] };
  };
  ledger_balances: {
    key: string;
    value: {
      childId: string;
      householdId: string;
      childBalance: number;
      parentBalance: number;
      cycleIndex: number;
      updatedAt: number;
    };
  };
  pending_sync_queue: {
    key: string;
    value: {
      idempotencyKey: string;
      action: string;
      payload: any;
      createdAt: number;
    };
  };
  voice_notes: {
    key: string;
    value: VoiceNoteRecord;
    indexes: { 'by-task': string };
  };
}

const DB_NAME = 'kidoji_companion_db';
const DB_VERSION = 2;

export class IndexedDbOfflineCacheAdapter implements IHouseholdDataStore {
  private dbPromise: Promise<IDBPDatabase<KidojiDBSchema>> | null = null;

  private getDb(): Promise<IDBPDatabase<KidojiDBSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<KidojiDBSchema>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('households')) {
            db.createObjectStore('households', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('child_profiles')) {
            const store = db.createObjectStore('child_profiles', { keyPath: 'id' });
            store.createIndex('by-household', 'householdId');
          }
          if (!db.objectStoreNames.contains('quest_bands')) {
            const store = db.createObjectStore('quest_bands', { keyPath: 'uid' });
            store.createIndex('by-child', 'childId');
          }
          if (!db.objectStoreNames.contains('task_definitions')) {
            db.createObjectStore('task_definitions', { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains('task_executions')) {
            const store = db.createObjectStore('task_executions', { keyPath: 'executionId' });
            store.createIndex('by-child-status', ['childId', 'status']);
          }
          if (!db.objectStoreNames.contains('ledger_balances')) {
            db.createObjectStore('ledger_balances', { keyPath: 'childId' });
          }
          if (!db.objectStoreNames.contains('pending_sync_queue')) {
            db.createObjectStore('pending_sync_queue', { keyPath: 'idempotencyKey' });
          }
          if (!db.objectStoreNames.contains('voice_notes')) {
            const store = db.createObjectStore('voice_notes', { keyPath: 'id' });
            store.createIndex('by-task', 'taskId');
          }
        }
      });
    }
    return this.dbPromise;
  }

  public async saveHousehold(household: any): Promise<void> {
    const db = await this.getDb();
    await db.put('households', household);
  }

  public async getHousehold(id: string): Promise<any> {
    const db = await this.getDb();
    return db.get('households', id);
  }

  public async saveChildProfile(child: ChildProfileProps): Promise<void> {
    const db = await this.getDb();
    await db.put('child_profiles', child);
  }

  public async getAllChildren(): Promise<ChildProfileProps[]> {
    const db = await this.getDb();
    return db.getAll('child_profiles');
  }

  public async deleteChildProfile(childId: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('child_profiles', childId);
  }

  public async saveBand(band: any): Promise<void> {
    const db = await this.getDb();
    await db.put('quest_bands', band);
  }

  public async getAllBands(): Promise<any[]> {
    const db = await this.getDb();
    return db.getAll('quest_bands');
  }

  public async deleteBand(uid: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('quest_bands', uid);
  }

  public async saveTaskDefinition(task: TaskDefinition): Promise<void> {
    const db = await this.getDb();
    await db.put('task_definitions', normalizeTaskDefinition(task));
  }

  public async getAllTaskDefinitions(): Promise<TaskDefinition[]> {
    const db = await this.getDb();
    const rows = await db.getAll('task_definitions');
    return rows.map((r) => normalizeTaskDefinition(r));
  }

  public async deleteTaskDefinition(taskId: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('task_definitions', taskId);
  }


  public async saveExecution(execution: TaskExecution): Promise<void> {
    const db = await this.getDb();
    await db.put('task_executions', execution);
  }

  public async getAllExecutions(): Promise<TaskExecution[]> {
    const db = await this.getDb();
    return db.getAll('task_executions');
  }

  public async deleteExecution(executionId: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('task_executions', executionId);
  }

  public async saveLedgerBalance(balance: {
    childId: string;
    householdId: string;
    childBalance: number;
    parentBalance: number;
    cycleIndex: number;
    updatedAt: number;
  }): Promise<void> {
    const db = await this.getDb();
    await db.put('ledger_balances', balance);
  }

  public async getLedgerBalance(childId: string): Promise<any> {
    const db = await this.getDb();
    return db.get('ledger_balances', childId);
  }

  public async getAllLedgerBalances(): Promise<Array<{
    childId: string;
    householdId: string;
    childBalance: number;
    parentBalance: number;
    cycleIndex: number;
    updatedAt: number;
  }>> {
    const db = await this.getDb();
    return db.getAll('ledger_balances');
  }

  public async deleteLedgerBalance(childId: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('ledger_balances', childId);
  }

  public async enqueueSyncAction(idempotencyKey: string, action: string, payload: any): Promise<void> {
    const db = await this.getDb();
    await db.put('pending_sync_queue', {
      idempotencyKey,
      action,
      payload,
      createdAt: Date.now()
    });
  }

  public async getPendingSyncActions(): Promise<any[]> {
    const db = await this.getDb();
    return db.getAll('pending_sync_queue');
  }

  public async removeSyncAction(idempotencyKey: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('pending_sync_queue', idempotencyKey);
  }

  public async saveVoiceNote(note: VoiceNoteRecord): Promise<void> {
    const db = await this.getDb();
    await db.put('voice_notes', note);
  }

  public async getVoiceNote(id: string): Promise<VoiceNoteRecord | undefined> {
    const db = await this.getDb();
    return db.get('voice_notes', id);
  }

  public async deleteVoiceNote(id: string): Promise<void> {
    const db = await this.getDb();
    await db.delete('voice_notes', id);
  }

  public async close(): Promise<void> {
    if (!this.dbPromise) return;
    try {
      const db = await this.dbPromise;
      db.close();
    } catch {
      /* ignore failed open during wipe */
    } finally {
      this.dbPromise = null;
    }
  }
}
