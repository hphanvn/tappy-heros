/**
 * @file HfmpContracts.test.ts
 */

import { describe, it, expect, vi } from 'vitest';
import {
  HFMP_KINDS,
  HFMP_SCHEMA,
  buildDesiredEnvelope,
  isHfmpPayload,
  readHfmpCorrOrId,
  readHfmpRev,
} from '../domain/entities/HfmpContracts.js';
import { SyncOrchestrator } from '../domain/services/SyncOrchestrator.js';
import {
  parseSyncAck,
  parseSyncRequest,
  buildSyncHandshakeRequest,
  type SyncOutboxRecord,
} from '../domain/entities/SyncContracts.js';
import {
  buildHubClaimPayload,
  parseHubPairingAck,
} from '../domain/entities/HubPairingContracts.js';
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

describe('HfmpContracts Phase 1 dual-emit', () => {
  it('buildDesiredEnvelope dual-emits without call-site mode/kind wiring', () => {
    const stamped = buildDesiredEnvelope({
      body: { children: [] },
      action: 'HOUSEHOLD_STATE_SYNC',
      requestId: 'req-1',
      configVersion: 9,
      expectAck: true,
      householdId: 'hh-1',
      hubId: 'HF-HUB-1',
      clientId: 'pwa_abc',
    });
    expect(stamped.schema).toBe(HFMP_SCHEMA);
    expect(stamped.mode).toBe('sync');
    expect(stamped.kind).toBe('desired');
    expect(stamped.id).toBe('req-1');
    expect(stamped.request_id).toBe('req-1');
    expect(stamped.rev).toBe(9);
    expect(stamped.config_version).toBe(9);
    expect(stamped.action).toBe('HOUSEHOLD_STATE_SYNC');
    expect(stamped.client_id).toBe('pwa_abc');
    expect(isHfmpPayload(stamped)).toBe(true);
  });

  it('parses ACK via HFMP corr/rev without legacy request_id', () => {
    const ack = parseSyncAck({
      schema: HFMP_SCHEMA,
      kind: HFMP_KINDS.DESIRED_ACK,
      corr: 'r-hfmp',
      rev: 11,
      ok: true,
    });
    expect(ack?.request_id).toBe('r-hfmp');
    expect(ack?.applied_config_version).toBe(11);
  });

  it('parses want_desired SYNC_REQUEST via kind', () => {
    const req = parseSyncRequest({
      schema: HFMP_SCHEMA,
      kind: HFMP_KINDS.WANT_DESIRED,
      rev: 4,
      need_snapshot: true,
    });
    expect(req?.applied_config_version).toBe(4);
    expect(req?.needs_snapshot).toBe(true);
  });

  it('handshake request is HFMP dual-emit', () => {
    const req = buildSyncHandshakeRequest({
      pwaConfigVersion: 3,
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'hs-1',
    });
    expect(req.schema).toBe(HFMP_SCHEMA);
    expect(req.mode).toBe('sync');
    expect(req.kind).toBe('handshake');
    expect(req.action).toBe('SYNC_HANDSHAKE_REQUEST');
    expect(req.rev).toBe(3);
    expect(typeof req.tz_offset_minutes).toBe('number');
    expect(typeof req.phone_local_epoch).toBe('number');
    expect(req.phone_local_epoch).toBe(
      (req.timestamp as number) + (req.tz_offset_minutes as number) * 60
    );
  });

  it('claim payload is HFMP dual-emit', () => {
    const claim = buildHubClaimPayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'claim-1',
      nonce: 'aabbcc',
    });
    expect(claim.schema).toBe(HFMP_SCHEMA);
    expect(claim.mode).toBe('pair');
    expect(claim.kind).toBe('claim');
    expect(claim.action).toBe('HUB_CLAIM');
    expect(claim.nonce).toBe('aabbcc');
  });

  it('parses pairing ACK via HFMP kind', () => {
    const ack = parseHubPairingAck({
      schema: HFMP_SCHEMA,
      kind: HFMP_KINDS.CLAIM_ACK,
      corr: 'claim-1',
      ok: true,
      reason: 'claimed',
    });
    expect(ack?.action).toBe('HUB_CLAIM_ACK');
    expect(ack?.request_id).toBe('claim-1');
  });

  it('SyncOrchestrator publishes desired with HFMP + legacy fields', async () => {
    const revisions = new MemoryRevisionStore();
    const outbox = new MemoryOutbox();
    let published: string | null = null;
    const orch = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      getClientId: () => 'phone-a',
      revisions,
      outbox,
      mqtt: {
        isConnected: () => true,
        publish: async (_topic, body) => {
          published = new TextDecoder().decode(body);
        },
      },
      ackTimeoutMs: 200,
    });

    const ackPromise = orch.publishDesired({
      channel: 'household',
      body: { children: [] },
      configVersion: 1,
      expectAck: true,
    });

    await vi.waitFor(() => {
      expect(published).toBeTruthy();
    });
    const msg = JSON.parse(published!) as Record<string, unknown>;
    expect(msg.schema).toBe(HFMP_SCHEMA);
    expect(msg.mode).toBe('sync');
    expect(msg.kind).toBe('desired');
    expect(msg.action).toBe('HOUSEHOLD_STATE_SYNC');
    expect(typeof msg.request_id).toBe('string');
    expect(msg.id).toBe(msg.request_id);
    expect(msg.rev).toBe(msg.config_version);

    orch.onInboundMessage({
      action: 'HOUSEHOLD_STATE_SYNC_ACK',
      schema: HFMP_SCHEMA,
      kind: HFMP_KINDS.DESIRED_ACK,
      corr: msg.request_id,
      request_id: msg.request_id,
      ok: true,
      applied_config_version: msg.config_version,
      rev: msg.config_version,
    });
    await ackPromise;
  });

  it('readHfmp helpers prefer HFMP fields', () => {
    expect(readHfmpRev({ rev: 5, config_version: 1 })).toBe(5);
    expect(readHfmpCorrOrId({ corr: 'c', request_id: 'r' })).toBe('c');
    expect(readHfmpCorrOrId({ id: 'i' })).toBe('i');
  });
});
