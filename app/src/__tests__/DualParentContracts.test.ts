import { describe, expect, it } from 'vitest';
import {
  buildHubClaimPayload,
  buildHubReleasePayload,
  parseHubSetupDeepLink,
  shouldRevokeLocalPairing,
} from '../domain/entities/HubPairingContracts.js';
import { shouldIgnoreRetainedBrokerTopic } from '../adapters/mqtt/MqttWebSocketAdapter.js';
import {
  buildHouseholdSnapshot,
  diffEntityMapsToOps,
  entityMapToHouseholdState,
  snapshotToEntityMap,
} from '../domain/services/HouseholdSnapshotCodec.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { normalizeTaskDefinition } from '../domain/entities/ChoreTask.js';
import { SyncOrchestrator, SyncRejectedError } from '../domain/services/SyncOrchestrator.js';
import { SYNC_ACTIONS, type SyncOutboxRecord } from '../domain/entities/SyncContracts.js';
import type { ISyncOutboxPort } from '../domain/ports/ISyncOutboxPort.js';
import type { IConfigRevisionStore } from '../domain/ports/IConfigRevisionStore.js';

class MemoryOutbox implements ISyncOutboxPort {
  public records = new Map<string, SyncOutboxRecord>();
  async enqueue(record: SyncOutboxRecord): Promise<void> {
    this.records.set(record.idempotencyKey, { ...record });
  }
  async peekAll(): Promise<SyncOutboxRecord[]> {
    return [...this.records.values()];
  }
  async markAttempt(idempotencyKey: string, error?: string): Promise<void> {
    const rec = this.records.get(idempotencyKey);
    if (rec) {
      rec.attempts += 1;
      if (error) rec.lastError = error;
    }
  }
  async acknowledge(idempotencyKey: string): Promise<void> {
    this.records.delete(idempotencyKey);
  }
  async clear(): Promise<void> {
    this.records.clear();
  }
}

class MemoryRevisionStore implements IConfigRevisionStore {
  public version = 0;
  async getConfigVersion(): Promise<number> {
    return this.version;
  }
  async bumpConfigVersion(): Promise<number> {
    this.version += 1;
    return this.version;
  }
  async setConfigVersion(version: number): Promise<number> {
    this.version = Math.max(this.version, version);
    return this.version;
  }
}

describe('Dual-Parent Contracts, Codec & Lock Epoch Sync', () => {
  it('parseHubSetupDeepLink handles mode=coparent & hh_gen and defaults safely', () => {
    const coparent = parseHubSetupDeepLink(
      '?hub_id=hf-hub-sim01&nonce=abc123&mode=coparent&hh_gen=2'
    );
    expect(coparent).toEqual({
      hubId: 'HF-HUB-SIM01',
      nonce: 'abc123',
      mode: 'coparent',
      householdGen: 2,
    });

    const primary = parseHubSetupDeepLink('?hub_id=HF-HUB-01&nonce=999999');
    expect(primary).toEqual({
      hubId: 'HF-HUB-01',
      nonce: '999999',
    });
  });

  it('shouldRevokeLocalPairing allows Seat 0 and Seat 1 while revoking unseated phones or paired:false', () => {
    expect(
      shouldRevokeLocalPairing({
        currentPairedHubId: 'HF-HUB-01',
        incomingHubId: 'HF-HUB-01',
        ownerClientId: 'mom_1',
        coParentClientId: 'dad_2',
        paired: true,
        myClientId: 'mom_1',
      })
    ).toBe(false);

    expect(
      shouldRevokeLocalPairing({
        currentPairedHubId: 'HF-HUB-01',
        incomingHubId: 'HF-HUB-01',
        ownerClientId: 'mom_1',
        coParentClientId: 'dad_2',
        paired: true,
        myClientId: 'dad_2',
      })
    ).toBe(false);

    expect(
      shouldRevokeLocalPairing({
        currentPairedHubId: 'HF-HUB-01',
        incomingHubId: 'HF-HUB-01',
        ownerClientId: 'mom_1',
        coParentClientId: 'dad_2',
        paired: true,
        myClientId: 'stranger_3',
      })
    ).toBe(true);

    expect(
      shouldRevokeLocalPairing({
        currentPairedHubId: 'HF-HUB-01',
        incomingHubId: 'HF-HUB-01',
        ownerClientId: 'mom_1',
        coParentClientId: 'dad_2',
        paired: false,
        myClientId: 'dad_2',
      })
    ).toBe(true);
  });

  it('buildHubClaimPayload and buildHubReleasePayload encode dual-parent fields cleanly', () => {
    const claim = buildHubClaimPayload({
      hubId: 'HF-HUB-01',
      householdId: 'hh-1',
      clientId: 'dad_2',
      phoneName: 'Dad',
      nonce: 'cp1234',
      joinMode: 'coparent',
    });
    expect(claim.action).toBe('HUB_CLAIM');
    expect(claim.join_mode).toBe('coparent');
    expect(claim.nonce).toBe('cp1234');
    expect(claim.phone_name).toBe('Dad');

    const removeSeat1 = buildHubReleasePayload({
      hubId: 'HF-HUB-01',
      householdId: 'hh-1',
      clientId: 'mom_1',
      targetSeat: 1,
    });
    expect(removeSeat1.target_seat).toBe(1);
    expect(removeSeat1.transfer_primary).toBeUndefined();

    const transfer = buildHubReleasePayload({
      hubId: 'HF-HUB-01',
      householdId: 'hh-1',
      clientId: 'mom_1',
      confirmCode: '4821',
      transferPrimary: true,
    });
    expect(transfer.confirm_code).toBe('4821');
    expect(transfer.transfer_primary).toBe(true);
  });

  it('shouldIgnoreRetainedBrokerTopic permits retained /parents/{0|1}/presence while dropping retained /evt and /telemetry', () => {
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-01/parents/0/presence', true)).toBe(false);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-01/parents/1/presence', true)).toBe(false);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-01/pairing', true)).toBe(false);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-01/telemetry', true)).toBe(true);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-01/evt', true)).toBe(true);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-01/evt', false)).toBe(false);
  });

  it('HouseholdSnapshotCodec round-trips all 12 entity domains, strips >32KiB data URIs, and computes minimal diffs', () => {
    const hugeDataUri = `data:image/png;base64,${'A'.repeat(40 * 1024)}`;
    const child = new ChildProfile({
      id: 'c1',
      householdId: 'hh-1',
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: 1700000000000,
      avatarDataUrl: hugeDataUri,
      questBandUid: '04AABBCC',
    });
    const task = normalizeTaskDefinition({
      id: 't1',
      householdId: 'hh-1',
      category: 'CUSTOM',
      title: 'Read Book',
      basePoints: 25,
      cooldownSeconds: 0,
      estimateDurationMinutes: 15,
      iconSlug: 'book',
      isActive: true,
      reminderTime: '17:00',
      repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
      assignedChildIds: ['c1'],
      hasVoiceNote: false,
      evolutionByChildId: {
        c1: {
          jobId: 'job1',
          classId: 'owl',
          classLabel: 'Wise Owl',
          status: 'ready',
          updatedAt: 1700000001000,
          previewDataUrl: hugeDataUri,
          manifest: {
            version: 1,
            questId: 't1',
            childId: 'c1',
            classId: 'owl',
            classLabel: 'Wise Owl',
            status: 'ready',
            assets: {
              l1: { url: 'https://cdn.example.com/l1.bin', sha256: 'aa', size: 10 },
            },
          },
        },
      },
    });

    const snap = buildHouseholdSnapshot({
      children: [child],
      tasks: [task],
      bands: [{ uid: '04AABBCC', householdId: 'hh-1', childId: 'c1', color: 'mint', assignedAt: 100 }],
      executions: [
        {
          executionId: 'ex1',
          taskId: 't1',
          childId: 'c1',
          hubId: 'HF-HUB-01',
          status: 'PENDING_APPROVAL',
          pointsAwarded: 25,
          completedAt: 1700000002000,
          idempotencyKey: 'k1',
        },
      ],
      ledgers: [
        {
          childId: 'c1',
          householdId: 'hh-1',
          childBalance: 25,
          parentBalance: 99975,
          cycleIndex: 1,
          updatedAt: 1700000002000,
        },
      ],
      milestonesByChildId: {
        c1: [{ id: 'm1', title: 'Park Trip', pointThreshold: 100, status: 'LOCKED' } as never],
      },
      weekendBoss: {
        id: 'b1',
        episodeKey: 'e1',
        name: 'Messy Monster',
        title: 'vs Laundry',
        tagline: 'Clean!',
        hp: 80,
        hpMax: 100,
        assigneeIds: ['c1'],
        defeated: false,
        weekendKey: '2026-W47',
      },
      coachProfiles: [{ childId: 'c1', householdId: 'hh-1', ageBracket: 'PRIMARY_6_8', traitScores: {} } as never],
      coachPacks: [{ id: 'pk1', householdId: 'hh-1', childId: 'c1', title: 'Pack', drafts: [], createdAt: 100 } as never],
      coachFocusByChildId: { c1: { theme: 'reading' } },
      coachInsightByChildId: { c1: { summary: 'Doing great' } },
      midnightAutoApprove: false,
    });

    const map1 = snapshotToEntityMap(snap);
    expect(map1.size).toBe(12);
    const hydrated = entityMapToHouseholdState(map1);
    expect(hydrated.children[0]!.avatarDataUrl).toBeUndefined();
    expect(hydrated.tasks[0]!.evolutionByChildId?.c1?.previewDataUrl).toBeUndefined();
    expect(hydrated.tasks[0]!.evolutionByChildId?.c1?.manifest?.assets?.l1?.url).toBe(
      'https://cdn.example.com/l1.bin'
    );
    expect(hydrated.midnightAutoApprove).toBe(false);
    expect(hydrated.coachPacks).toHaveLength(1);
    expect(hydrated.weekendBoss?.id).toBe('b1');

    // Diff detects updated task and deleted boss cleanly
    const nextSnap = buildHouseholdSnapshot({
      children: [child],
      tasks: [{ ...task, title: 'Read 2 Books' }],
      bands: [{ uid: '04AABBCC', householdId: 'hh-1', childId: 'c1', color: 'mint', assignedAt: 100 }],
      executions: [],
      ledgers: [
        {
          childId: 'c1',
          householdId: 'hh-1',
          childBalance: 25,
          parentBalance: 99975,
          cycleIndex: 1,
          updatedAt: 1700000002000,
        },
      ],
      milestonesByChildId: {
        c1: [{ id: 'm1', title: 'Park Trip', pointThreshold: 100, status: 'LOCKED' } as never],
      },
      weekendBoss: null,
      coachProfiles: [{ childId: 'c1', householdId: 'hh-1', ageBracket: 'PRIMARY_6_8', traitScores: {} } as never],
      coachPacks: [{ id: 'pk1', householdId: 'hh-1', childId: 'c1', title: 'Pack', drafts: [], createdAt: 100 } as never],
      coachFocusByChildId: { c1: { theme: 'reading' } },
      coachInsightByChildId: { c1: { summary: 'Doing great' } },
      midnightAutoApprove: false,
    });
    const ops = diffEntityMapsToOps(map1, snapshotToEntityMap(nextSnap));
    expect(ops).toEqual(
      expect.arrayContaining([
        { type: 'DELETE_ENTITY', entityType: 'boss', entityId: 'current' },
        { type: 'DELETE_ENTITY', entityType: 'execution', entityId: 'ex1' },
        expect.objectContaining({ type: 'UPSERT_ENTITY', entityType: 'task', entityId: 't1' }),
      ])
    );
  });

  it('SyncOrchestrator stamps lock_epoch + phone_name and drops outbox row on stale_lock_epoch ACK', async () => {
    const published: Array<{ topic: string; body: Record<string, unknown> }> = [];
    const outbox = new MemoryOutbox();
    const revisions = new MemoryRevisionStore();
    const orch = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-01',
      mqtt: {
        isConnected: () => true,
        publish: async (topic, payload) => {
          const text = typeof payload === 'string' ? payload : new TextDecoder().decode(payload);
          published.push({ topic, body: JSON.parse(text) });
        },
      },
      outbox,
      revisions,
      ackTimeoutMs: 2000,
      getClientId: () => 'mom_client',
      getLockEpoch: () => 5,
      getPhoneName: () => 'Mom',
    });

    const publishPromise = orch.publishDesired({
      channel: 'household',
      body: { children: [] },
      expectAck: true,
      configVersion: 1,
    });

    // Wait a tick for async enqueue + publish
    await new Promise((r) => setTimeout(r, 10));
    expect(published).toHaveLength(1);
    expect(published[0]!.body.lock_epoch).toBe(5);
    expect(published[0]!.body.phone_name).toBe('Mom');
    const reqId = String(published[0]!.body.request_id);

    orch.onInboundMessage({
      action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
      request_id: reqId,
      ok: false,
      reason: 'stale_lock_epoch',
    });

    await expect(publishPromise).rejects.toBeInstanceOf(SyncRejectedError);
    expect(await outbox.peekAll()).toHaveLength(0);
  });
});
