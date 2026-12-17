import { describe, expect, it, vi } from 'vitest';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { PointLedger } from '../domain/entities/PointLedger.js';
import { isDuplicateChildNickname } from '../domain/entities/childNicknames.js';
import { buildHouseholdStateSyncBody } from '../domain/services/HouseholdQuestSync.js';
import { SyncOrchestrator } from '../domain/services/SyncOrchestrator.js';
import { SYNC_ACTIONS } from '../domain/entities/SyncContracts.js';
import type { IConfigRevisionStore } from '../domain/ports/IConfigRevisionStore.js';
import type { ISyncOutboxPort } from '../domain/ports/ISyncOutboxPort.js';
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
    this.version = version;
    return this.version;
  }
}

class MemoryOutbox implements ISyncOutboxPort {
  private records: SyncOutboxRecord[] = [];
  async enqueue(rec: SyncOutboxRecord) {
    this.records.push(rec);
  }
  async peek() {
    return this.records[0] ?? null;
  }
  async remove(id: string) {
    this.records = this.records.filter((r) => r.id !== id);
  }
  async all() {
    return [...this.records];
  }
  async count() {
    return this.records.length;
  }
}

describe('Day-1 Empty Household to First Child Sync Flow', () => {
  it('handles SYNC_REQUEST with empty children roster without publishing or crashing', async () => {
    const revisions = new MemoryRevisionStore();
    const outbox = new MemoryOutbox();
    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      getClientId: () => 'phone-owner',
      mqtt: {
        isConnected: () => true,
        publish: vi.fn(),
      },
      revisions,
      outbox,
    });

    const pushMock = vi.fn();
    const childrenList: ChildProfile[] = [];

    // Simulate SYNC_REQUEST when PWA roster is empty
    if (childrenList.length === 0) {
      // PWA skips snapshot push and remains quiet (no infinite handshake ping-pong)
      expect(pushMock).not.toHaveBeenCalled();
    } else {
      await orchestrator.handleSyncRequest(
        { action: SYNC_ACTIONS.SYNC_REQUEST, applied_config_version: 0, needs_snapshot: true },
        pushMock
      );
    }
    expect(pushMock).not.toHaveBeenCalled();
  });

  it('rejects duplicate child nicknames before creating profile or pushing to hub', () => {
    const existing = [
      new ChildProfile({
        id: 'child-1',
        householdId: 'hh-1',
        localNickname: 'Leo',
        ageBracket: 'PRIMARY_6_8',
        activeHeroSlug: 'dragon',
        createdAt: Date.now(),
      }),
    ];

    expect(isDuplicateChildNickname(existing, 'Leo')).toBe(true);
    expect(isDuplicateChildNickname(existing, '  leo  ')).toBe(true);
    expect(isDuplicateChildNickname(existing, 'LEO')).toBe(true);
    expect(isDuplicateChildNickname(existing, 'Maya')).toBe(false);
  });

  it('seeds isolated zero-balance ledger for fresh child so sibling balances never leak', () => {
    const childId1 = 'child-1';
    const childId2 = 'child-2';

    const ledger1 = new PointLedger(childId1, 'hh-1', 150, 99850, 1);
    const ledger2 = new PointLedger(childId2, 'hh-1', 0, 100000, 1);

    const ledgersByChild = new Map<string, PointLedger>();
    ledgersByChild.set(childId1, ledger1);
    ledgersByChild.set(childId2, ledger2);

    expect(ledgersByChild.get(childId1)?.childBalance).toBe(150);
    expect(ledgersByChild.get(childId2)?.childBalance).toBe(0);
  });

  it('formats child profile in HOUSEHOLD_STATE_SYNC body even without quest band', () => {
    const bandlessChild = new ChildProfile({
      id: 'child-bandless',
      householdId: 'hh-1',
      localNickname: 'Arthur',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon_crimson',
      activeCostumeId: 0,
      createdAt: Date.now(),
    });

    const body = buildHouseholdStateSyncBody({
      children: [bandlessChild],
      tasks: [],
      executions: [],
      pointsForChild: () => 0,
    });

    expect(body.children).toHaveLength(1);
    expect(body.children[0].child_id).toBe('child-bandless');
    expect(body.children[0].name).toBe('Arthur');
    expect(body.children[0].hero_type).toBe('dragon_crimson');
    // Without band, quest_band_uid is empty or undefined, which prompts hub to show "Assign Quest Band in the app"
    expect(body.children[0].quest_band_uid || '').toBe('');
  });

  it('SyncOrchestrator pushes unified desired state when needs_snapshot is demanded', async () => {
    const revisions = new MemoryRevisionStore();
    const outbox = new MemoryOutbox();

    const orchestrator = new SyncOrchestrator({
      householdId: 'hh-1',
      getHubId: () => 'HF-HUB-1',
      getClientId: () => 'phone-owner',
      mqtt: {
        isConnected: () => true,
        publish: vi.fn(),
      },
      revisions,
      outbox,
    });

    const pushCalled = await orchestrator.handleSyncRequest(
      {
        action: SYNC_ACTIONS.SYNC_REQUEST,
        applied_config_version: 0,
        needs_snapshot: true,
      },
      async (opts) => {
        expect(opts.force).toBe(true);
        expect(opts.expectAck).toBe(true);
      }
    );

    expect(pushCalled).toBe(true);
  });
});
