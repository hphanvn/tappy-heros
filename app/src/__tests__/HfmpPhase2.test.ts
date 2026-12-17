/**
 * @file HfmpPhase2.test.ts — unified desired sections + content-hash short-circuit
 */

import { describe, it, expect, vi } from 'vitest';
import {
  HFMP_SCHEMA,
  buildUnifiedDesiredEnvelope,
  contentHashHex,
  canonicalJson,
} from '../domain/entities/HfmpContracts.js';
import { SyncOrchestrator } from '../domain/services/SyncOrchestrator.js';
import type { SyncOutboxRecord } from '../domain/entities/SyncContracts.js';
import type { ISyncOutboxPort } from '../domain/ports/ISyncOutboxPort.js';
import type { IConfigRevisionStore } from '../domain/ports/IConfigRevisionStore.js';

class MemoryRevisionStore implements IConfigRevisionStore {
  private version = 0;
  async getConfigVersion() {
    return this.version;
  }
  async bumpConfigVersion() {
    this.version += 1;
    return this.version;
  }
  async setConfigVersion(version: number) {
    this.version = Math.max(0, Math.floor(version));
    return this.version;
  }
}

class MemoryOutbox implements ISyncOutboxPort {
  records = new Map<string, SyncOutboxRecord>();
  async enqueue(record: SyncOutboxRecord) {
    this.records.set(record.idempotencyKey, record);
  }
  async peekAll() {
    return [...this.records.values()].sort((a, b) => a.createdAt - b.createdAt);
  }
  async markAttempt(key: string, error?: string) {
    const row = this.records.get(key);
    if (!row) return;
    this.records.set(key, { ...row, attempts: row.attempts + 1, lastError: error });
  }
  async acknowledge(key: string) {
    this.records.delete(key);
  }
}

describe('HFMP Phase 2 unified desired', () => {
  it('buildUnifiedDesiredEnvelope dual-emits sections + legacy children', () => {
    const env = buildUnifiedDesiredEnvelope({
      sections: {
        household: {
          schema_version: 3,
          version: 3,
          children: [{ id: 'c1', local_nickname: 'Leo', quests: [] }],
        },
        bands: {
          version: 2,
          bands: [{ nfc_uid: 'AABB', child_id: 'c1', is_active: true }],
        },
      },
      requestId: 'u1',
      configVersion: 5,
      expectAck: true,
      householdId: 'hh-1',
      hubId: 'HF-HUB-1',
      clientId: 'phone-a',
      hash: 'deadbeef',
    });
    expect(env.schema).toBe(HFMP_SCHEMA);
    expect(env.kind).toBe('desired');
    expect(env.action).toBe('HOUSEHOLD_STATE_SYNC');
    expect(env.config_version).toBe(5);
    expect(env.hash).toBe('deadbeef');
    expect((env.sections as { household: { children: unknown[] } }).household.children).toHaveLength(
      1
    );
    expect((env.sections as { bands: { bands: unknown[] } }).bands.bands).toHaveLength(1);
    expect(Array.isArray(env.children)).toBe(true);
  });

  it('contentHashHex is stable for key order', () => {
    expect(contentHashHex({ a: 1, b: 2 })).toBe(contentHashHex({ b: 2, a: 1 }));
    expect(canonicalJson({ z: 1, a: { y: 2, x: 3 } })).toBe(
      '{"a":{"x":3,"y":2},"z":1}'
    );
  });

  it('publishUnifiedDesired skips when hash matches last ACK', async () => {
    const revisions = new MemoryRevisionStore();
    await revisions.setConfigVersion(3);
    const outbox = new MemoryOutbox();
    const published: string[] = [];
    const orch = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      getClientId: () => 'phone-a',
      revisions,
      outbox,
      mqtt: {
        isConnected: () => true,
        publish: async (_t, body) => {
          published.push(new TextDecoder().decode(body));
        },
      },
      ackTimeoutMs: 500,
    });

    const sections = {
      household: { schema_version: 3, children: [] },
      bands: { bands: [] },
    };

    const first = orch.publishUnifiedDesired({
      sections,
      expectAck: true,
      configVersion: 3,
      force: true,
    });
    await vi.waitFor(() => expect(published.length).toBe(1));
    const msg = JSON.parse(published[0]!) as { request_id: string; hash: string };
    orch.onInboundMessage({
      action: 'HOUSEHOLD_STATE_SYNC_ACK',
      request_id: msg.request_id,
      ok: true,
      applied_config_version: 3,
    });
    await first;
    expect(msg.hash).toBe(contentHashHex(sections));

    published.length = 0;
    const second = await orch.publishUnifiedDesired({
      sections,
      expectAck: true,
      configVersion: 3,
    });
    expect(published.length).toBe(0);
    expect(second?.reason).toBe('already_in_sync');
  });
});
