/**
 * @file SyncContracts.test.ts
 */

import { describe, it, expect, vi } from 'vitest';
import {
  SYNC_ACTIONS,
  buildBandsSyncTopic,
  buildQuestOutcomeAck,
  buildSyncHandshakeRequest,
  buildTasksOutboundTopic,
  parseSyncAck,
  parseSyncHandshakeResponse,
  parseSyncRequest,
} from '../domain/entities/SyncContracts.js';
import { SyncOrchestrator } from '../domain/services/SyncOrchestrator.js';
import type { ISyncOutboxPort } from '../domain/ports/ISyncOutboxPort.js';
import type { IConfigRevisionStore } from '../domain/ports/IConfigRevisionStore.js';
import type { SyncOutboxRecord } from '../domain/entities/SyncContracts.js';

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

describe('SyncContracts', () => {
  it('builds household and band topics', () => {
    expect(buildTasksOutboundTopic('hh-1', 'HF-HUB-1')).toBe(
      'households/hh-1/hubs/HF-HUB-1/tasks/outbound'
    );
    expect(buildBandsSyncTopic('hh-1', 'HF-HUB-1')).toBe(
      'households/hh-1/hubs/HF-HUB-1/bands/sync'
    );
  });

  it('parses ACK and SYNC_REQUEST payloads', () => {
    const ack = parseSyncAck({
      action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
      request_id: 'r1',
      applied_config_version: 7,
      firmware_version: '2026.10.29.2050',
      ok: true,
    });
    expect(ack?.request_id).toBe('r1');
    expect(ack?.applied_config_version).toBe(7);
    expect(ack?.firmware_version).toBe('2026.10.29.2050');

    const req = parseSyncRequest({
      action: SYNC_ACTIONS.SYNC_REQUEST,
      applied_config_version: 4,
      needs_snapshot: true,
      firmware_version: '2026.10.29.2050',
    });
    expect(req?.applied_config_version).toBe(4);
    expect(req?.needs_snapshot).toBe(true);
    expect(req?.firmware_version).toBe('2026.10.29.2050');
  });

  it('builds QUEST_OUTCOME_ACK for hub outbox clearance', () => {
    const ack = buildQuestOutcomeAck({
      recordId: 42,
      eventId: 'evt-qout-42',
      clientId: 'phone-a',
      timestamp: 1725580000,
    });
    expect(ack.action).toBe(SYNC_ACTIONS.QUEST_OUTCOME_ACK);
    expect(ack.record_id).toBe(42);
    expect(ack.event_id).toBe('evt-qout-42');
    expect(ack.client_id).toBe('phone-a');
    expect(ack.ok).toBe(true);
  });

  it('builds and parses SYNC_HANDSHAKE_REQUEST and SYNC_HANDSHAKE_RESPONSE', () => {
    const req = buildSyncHandshakeRequest({
      pwaConfigVersion: 12,
      householdId: 'hh-1',
      clientId: 'device-x',
      lastReceivedRecordId: 5,
    });
    expect(req.action).toBe(SYNC_ACTIONS.SYNC_HANDSHAKE_REQUEST);
    expect(req.pwa_config_version).toBe(12);
    expect(req.last_received_record_id).toBe(5);

    const parsed = parseSyncHandshakeResponse({
      action: SYNC_ACTIONS.SYNC_HANDSHAKE_RESPONSE,
      request_id: req.request_id,
      hub_id: 'HF-HUB-01',
      household_id: 'hh-1',
      applied_config_version: 12,
      firmware_version: '2026.10.29.2050',
      latest_record_id: 8,
      pending_records: [
        {
          record_id: 6,
          child_id: 'child-1',
          task_id: 'quest-teeth',
          points_awarded: 50,
          timestamp: 1728000000,
          outcome: 'completed',
        },
      ],
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.applied_config_version).toBe(12);
    expect(parsed?.firmware_version).toBe('2026.10.29.2050');
    expect(parsed?.latest_record_id).toBe(8);
    expect(parsed?.pending_records).toHaveLength(1);
    expect(parsed?.pending_records[0].record_id).toBe(6);
    expect(parsed?.pending_records[0].points_awarded).toBe(50);
  });

  it('parses sync handshake rejection when not owner or unpaired', () => {
    const rejected = parseSyncHandshakeResponse({
      action: SYNC_ACTIONS.SYNC_HANDSHAKE_RESPONSE,
      request_id: 'req_123',
      hub_id: 'HF-HUB-01',
      household_id: 'hh-1',
      ok: false,
      paired: false,
      reason: 'not_owner',
      pending_records: [],
    });
    expect(rejected).not.toBeNull();
    expect(rejected?.ok).toBe(false);
    expect(rejected?.paired).toBe(false);
    expect(rejected?.reason).toBe('not_owner');
    expect(rejected?.pending_records).toHaveLength(0);
  });
});

describe('SyncOrchestrator', () => {
  it('bumps revision, publishes with config_version, and clears outbox on ACK', async () => {
    const published: Array<{ topic: string; body: string }> = [];
    const revisions = new MemoryRevisionStore();
    const outbox = new MemoryOutbox();
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: {
        isConnected: () => true,
        publish: async (topic, payload) => {
          published.push({ topic, body: new TextDecoder().decode(payload) });
        },
      },
      outbox,
      revisions,
      ackTimeoutMs: 1000,
      getClientId: () => 'phone-test-1',
    });

    const version = await orchestrator.bumpRevision();
    expect(version).toBe(1);

    const ackPromise = orchestrator.publishDesired({
      channel: 'household',
      body: { children: [] },
      expectAck: true,
      configVersion: version,
    });

    // enqueue → optional reconnect wait (async) → publish
    await vi.waitFor(() => {
      expect(outbox.records.size).toBe(1);
      expect(published).toHaveLength(1);
    });
    expect(published[0].topic).toBe('households/hh-1/hubs/HF-HUB-1/cmd');
    const sent = JSON.parse(published[0].body);
    expect(sent.action).toBe(SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC);
    expect(sent.config_version).toBe(1);
    expect(sent.expect_ack).toBe(true);
    expect(typeof sent.request_id).toBe('string');
    expect(sent.client_id).toBe('phone-test-1');

    orchestrator.onInboundMessage({
      action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
      request_id: sent.request_id,
      applied_config_version: 1,
      ok: true,
    });

    const ack = await ackPromise;
    expect(ack?.applied_config_version).toBe(1);
    expect(outbox.records.size).toBe(0);
  });

  it('throws when expectAck and broker stays disconnected (no false success)', async () => {
    const revisions = new MemoryRevisionStore();
    const outbox = new MemoryOutbox();
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: {
        isConnected: () => false,
        publish: async () => {
          throw new Error('should not publish while offline');
        },
      },
      outbox,
      revisions,
      getClientId: () => 'phone-test-1',
    });

    const version = await orchestrator.bumpRevision();
    await expect(
      orchestrator.publishDesired({
        channel: 'household',
        body: { children: [] },
        expectAck: true,
        configVersion: version,
      })
    ).rejects.toThrow(/Cloud broker disconnected/i);
    expect(outbox.records.size).toBe(1);
  }, 10000);

  it('waits briefly for mqtt reconnect before failing publishDesired', async () => {
    const revisions = new MemoryRevisionStore();
    const outbox = new MemoryOutbox();
    let live = false;
    setTimeout(() => {
      live = true;
    }, 200);
    const published: string[] = [];
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: {
        isConnected: () => live,
        publish: async (topic) => {
          published.push(topic);
        },
      },
      outbox,
      revisions,
      ackTimeoutMs: 2000,
      getClientId: () => 'phone-reconnect',
    });

    const version = await orchestrator.bumpRevision();
    const ackPromise = orchestrator.publishDesired({
      channel: 'household',
      body: { children: [] },
      expectAck: true,
      configVersion: version,
    });
    // Let waitUntilMqttConnected observe the flip to live.
    await new Promise((r) => setTimeout(r, 350));
    expect(published.length).toBe(1);
    const sent = JSON.parse(
      (outbox.records.values().next().value as { payloadJson: string }).payloadJson
    );
    orchestrator.onInboundMessage({
      action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
      request_id: sent.request_id,
      ok: true,
    });
    await expect(ackPromise).resolves.toMatchObject({ ok: true });
  });

  it('calls class-method isConnected with correct this (MqttWebSocketAdapter shape)', async () => {
    // Regression: extracting mqtt.isConnected unbound throws
    // "undefined is not an object (evaluating 'this.client')" on Safari.
    class FakeMqttAdapter {
      client: { connected: boolean } | null = { connected: false };
      published: string[] = [];
      isConnected(): boolean {
        if (this.client) return Boolean(this.client.connected);
        return false;
      }
      async publish(topic: string): Promise<void> {
        this.published.push(topic);
      }
    }
    const mqtt = new FakeMqttAdapter();
    setTimeout(() => {
      mqtt.client = { connected: true };
    }, 150);
    const outbox = new MemoryOutbox();
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt,
      outbox,
      revisions: new MemoryRevisionStore(),
      ackTimeoutMs: 2000,
      getClientId: () => 'phone-this-bind',
    });

    const version = await orchestrator.bumpRevision();
    const ackPromise = orchestrator.publishDesired({
      channel: 'household',
      body: { children: [] },
      expectAck: true,
      configVersion: version,
    });
    await new Promise((r) => setTimeout(r, 300));
    expect(mqtt.published.length).toBe(1);
    const sent = JSON.parse(
      (outbox.records.values().next().value as { payloadJson: string }).payloadJson
    );
    orchestrator.onInboundMessage({
      action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
      request_id: sent.request_id,
      ok: true,
    });
    await expect(ackPromise).resolves.toMatchObject({ ok: true });
  });

  it('pushes on SYNC_REQUEST when local revision is ahead', async () => {
    const revisions = new MemoryRevisionStore();
    await revisions.setConfigVersion(5);
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: { publish: async () => undefined, isConnected: () => true },
      outbox: new MemoryOutbox(),
      revisions,
      getClientId: () => 'phone-test-1',
    });

    let pushed = false;
    const needed = await orchestrator.handleSyncRequest(
      { action: SYNC_ACTIONS.SYNC_REQUEST, applied_config_version: 3 },
      async () => {
        pushed = true;
      }
    );
    expect(needed).toBe(true);
    expect(pushed).toBe(true);

    const skipped = await orchestrator.handleSyncRequest(
      { action: SYNC_ACTIONS.SYNC_REQUEST, applied_config_version: 5 },
      async () => {
        pushed = false;
      }
    );
    expect(skipped).toBe(false);

    // Hub reboot: versions match but RAM has no snapshot — must still push.
    let snapshotPush = false;
    let snapshotVersion = 0;
    const forced = await orchestrator.handleSyncRequest(
      {
        action: SYNC_ACTIONS.SYNC_REQUEST,
        applied_config_version: 5,
        needs_snapshot: true,
      },
      async ({ configVersion }) => {
        snapshotPush = true;
        snapshotVersion = configVersion;
      }
    );
    expect(forced).toBe(true);
    expect(snapshotPush).toBe(true);
    expect(snapshotVersion).toBe(5);

    // PWA reinstall reclaim: local 0, hub applied 9, needs_snapshot — must advance past hub.
    const reinstall = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: { publish: async () => undefined, isConnected: () => true },
      outbox: new MemoryOutbox(),
      revisions: new MemoryRevisionStore(),
      getClientId: () => 'phone-reinstall',
    });
    let reinstallVersion = -1;
    const healed = await reinstall.handleSyncRequest(
      {
        action: SYNC_ACTIONS.SYNC_REQUEST,
        applied_config_version: 9,
        needs_snapshot: true,
      },
      async ({ configVersion }) => {
        reinstallVersion = configVersion;
      }
    );
    expect(healed).toBe(true);
    expect(reinstallVersion).toBe(9);
    expect(await reinstall.getConfigVersion()).toBe(9);
  });

  it('pushes SSOT when phone config_version lags hub without needs_snapshot', async () => {
    const revisions = new MemoryRevisionStore();
    await revisions.setConfigVersion(2);
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: { publish: async () => undefined, isConnected: () => true },
      outbox: new MemoryOutbox(),
      revisions,
      getClientId: () => 'phone-lag',
    });
    let pushed = -1;
    const didPush = await orchestrator.handleSyncRequest(
      {
        action: SYNC_ACTIONS.SYNC_REQUEST,
        applied_config_version: 9,
      },
      async ({ configVersion }) => {
        pushed = configVersion;
      }
    );
    expect(didPush).toBe(true);
    expect(pushed).toBe(9);
    expect(await orchestrator.getConfigVersion()).toBe(9);
  });

  it('republishes at hub applied after stale_version ACK (empty wipe catch-up)', async () => {
    const revisions = new MemoryRevisionStore();
    await revisions.setConfigVersion(1);
    const published: string[] = [];
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: {
        isConnected: () => true,
        publish: async (_topic, payload) => {
          const body = new TextDecoder().decode(payload);
          published.push(body);
          const msg = JSON.parse(body) as { request_id: string; config_version: number };
          queueMicrotask(() => {
            if (published.length === 1) {
              orchestrator.onInboundMessage({
                action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
                request_id: msg.request_id,
                ok: false,
                reason: 'stale_version',
                applied_config_version: 9,
              });
            } else {
              orchestrator.onInboundMessage({
                action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
                request_id: msg.request_id,
                ok: true,
                applied_config_version: msg.config_version,
              });
            }
          });
        },
      },
      outbox: new MemoryOutbox(),
      revisions,
      getClientId: () => 'phone-stale-retry',
    });

    const ack = await orchestrator.publishDesired({
      channel: 'household',
      body: {
        children: [{ child_id: 'c1', name: 'stephen', quests: [] }],
      },
      expectAck: true,
      configVersion: 1,
    });

    expect(published.length).toBe(2);
    expect(JSON.parse(published[0]!).config_version).toBe(1);
    expect(JSON.parse(published[1]!).config_version).toBe(9);
    expect(JSON.parse(published[1]!).children[0].quests).toEqual([]);
    expect(ack?.ok).toBe(true);
    expect(await orchestrator.getConfigVersion()).toBe(9);
  });

  it('rejects oversized household sync before publish (hub 16 KiB RX)', async () => {
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: { publish: async () => undefined, isConnected: () => true },
      outbox: new MemoryOutbox(),
      revisions: new MemoryRevisionStore(),
      getClientId: () => 'phone-budget',
    });
    const hugeChildren = Array.from({ length: 40 }, (_, i) => ({
      child_id: `c${i}`,
      name: `Kid${i}`,
      quests: Array.from({ length: 20 }, (_, q) => ({
        quest_id: `q${i}_${q}`,
        quest_name: 'x'.repeat(80),
        evolution: {
          schema_version: 1,
          status: 'ready',
          assets: {
            l1: { url: `https://cdn.example/${i}/${q}/l1.bin`, sha256: 'a'.repeat(64), bytes: 1 },
            geared: {
              url: `https://cdn.example/${i}/${q}/geared.bin`,
              sha256: 'b'.repeat(64),
              bytes: 1,
            },
          },
        },
      })),
    }));
    await expect(
      orchestrator.publishDesired({
        channel: 'household',
        body: { schema_version: 3, children: hugeChildren },
        expectAck: true,
        configVersion: 1,
      })
    ).rejects.toThrow(/payload too large/i);
  });

  it('continues draining outbox after a single publish failure (M7)', async () => {
    const outbox = new MemoryOutbox();
    const published: string[] = [];
    let failFirst = true;
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      mqtt: {
        isConnected: () => true,
        publish: async (topic) => {
          if (failFirst) {
            failFirst = false;
            throw new Error('transient mqtt failure');
          }
          published.push(topic);
        },
      },
      outbox,
      revisions: new MemoryRevisionStore(),
      getClientId: () => 'phone-drain-test',
    });

    await outbox.enqueue({
      idempotencyKey: 'bad-1',
      channel: 'household',
      configVersion: 1,
      topic: 'households/hh-1/hubs/HF-HUB-1/tasks/outbound',
      payloadJson: JSON.stringify({ action: 'HOUSEHOLD_STATE_SYNC', expect_ack: false }),
      createdAt: 1,
      attempts: 0,
    });
    await outbox.enqueue({
      idempotencyKey: 'good-2',
      channel: 'bands',
      configVersion: 1,
      topic: 'households/hh-1/hubs/HF-HUB-1/bands/sync',
      payloadJson: JSON.stringify({ action: 'BANDS_SYNC', expect_ack: false }),
      createdAt: 2,
      attempts: 0,
    });

    const drained = await orchestrator.drainOutbox();
    expect(drained).toBe(1);
    expect(published).toEqual(['households/hh-1/hubs/HF-HUB-1/bands/sync']);
    expect(outbox.records.has('bad-1')).toBe(true);
    expect(outbox.records.get('bad-1')?.attempts).toBe(1);
    expect(outbox.records.has('good-2')).toBe(false);
  });
});
