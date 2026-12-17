/**
 * @file ISyncOutboxPort.ts
 * @description Durable outbox for desired-state MQTT publishes.
 */

import type { SyncOutboxRecord } from '../entities/SyncContracts.js';

export interface ISyncOutboxPort {
  enqueue(record: SyncOutboxRecord): Promise<void>;
  peekAll(): Promise<SyncOutboxRecord[]>;
  markAttempt(idempotencyKey: string, error?: string): Promise<void>;
  acknowledge(idempotencyKey: string): Promise<void>;
  clear?(): Promise<void>;
}
