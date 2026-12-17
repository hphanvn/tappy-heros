import { describe, it, expect, beforeEach } from 'vitest';
import {
  COMPANION_SYNC_ACTIONS,
  buildCompanionRequestTopic,
  buildCompanionStateTopic,
  parseCompanionSyncMessage,
  serializeSnapshotForMqtt,
  shouldApplyCompanionSnapshot,
  type CompanionStateSnapshot,
} from '../domain/services/CompanionCrossSync.js';
import {
  getOrCreateDeviceClientId,
  resetDeviceClientIdForTests,
  setDeviceClientId,
  parseHubSetupDeepLink,
} from '../domain/entities/HubPairingContracts.js';
import {
  hasChosenBrowserMode,
  rememberBrowserModeChoice,
  InstallPromptManager,
} from '../adapters/pwa/installPrompt.js';
import { buildPairingStartUrl } from '../adapters/pwa/pairingHandoff.js';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const api = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: api,
    configurable: true,
  });
}

function makeSampleSnapshot(overrides: Partial<CompanionStateSnapshot> = {}): CompanionStateSnapshot {
  return {
    action: COMPANION_SYNC_ACTIONS.STATE_SYNC,
    schemaVersion: 1,
    householdId: 'hh-1',
    senderInstanceId: 'browser-tab-1',
    updatedAt: 1700000005000,
    configVersion: 3,
    hubId: 'HF-HUB-1',
    pairedHubId: 'HF-HUB-1',
    ownerClientId: 'pwa_shared_owner_12345',
    children: [
      {
        id: 'child-1',
        householdId: 'hh-1',
        localNickname: 'Leo',
        ageBracket: 'PRIMARY_6_8',
        activeHeroSlug: 'boy_6_8',
        activeCostumeId: 0,
        currentCycleIndex: 1,
        createdAt: 1700000000000,
      },
    ],
    tasks: [],
    bands: [],
    executions: [],
    ledgers: [
      {
        childId: 'child-1',
        householdId: 'hh-1',
        childBalance: 150,
        parentBalance: 99850,
        cycleIndex: 1,
        updatedAt: 1700000005000,
      },
    ],
    milestonesByChildId: {},
    weekendBoss: null,
    themeMode: 'auto',
    midnightAutoApprove: true,
    ...overrides,
  };
}

describe('CompanionCrossSync (Browser <-> Home Screen App 100% Sync)', () => {
  beforeEach(() => {
    resetDeviceClientIdForTests();
    installMemoryLocalStorage();
  });

  it('builds companion state and request MQTT topics', () => {
    expect(buildCompanionStateTopic('hh-1')).toBe('households/hh-1/companion/state');
    expect(buildCompanionRequestTopic('hh-1')).toBe('households/hh-1/companion/request');
  });

  it('parses COMPANION_STATE_SYNC, COMPANION_STATE_REQUEST, and COMPANION_STATE_WIPED messages', () => {
    const snap = makeSampleSnapshot();
    const parsedSnap = parseCompanionSyncMessage(snap);
    expect(parsedSnap).not.toBeNull();
    expect(parsedSnap?.action).toBe(COMPANION_SYNC_ACTIONS.STATE_SYNC);
    if (parsedSnap?.action === COMPANION_SYNC_ACTIONS.STATE_SYNC) {
      expect(parsedSnap.ownerClientId).toBe('pwa_shared_owner_12345');
      expect(parsedSnap.pairedHubId).toBe('HF-HUB-1');
      expect(parsedSnap.children).toHaveLength(1);
      expect(parsedSnap.ledgers[0]?.childBalance).toBe(150);
    }

    const req = parseCompanionSyncMessage({
      action: COMPANION_SYNC_ACTIONS.STATE_REQUEST,
      schemaVersion: 1,
      householdId: 'hh-1',
      senderInstanceId: 'homescreen-pwa-1',
      requestedAt: 1700000006000,
    });
    expect(req?.action).toBe(COMPANION_SYNC_ACTIONS.STATE_REQUEST);

    const wiped = parseCompanionSyncMessage({
      action: COMPANION_SYNC_ACTIONS.STATE_WIPED,
      schemaVersion: 1,
      householdId: 'hh-1',
      senderInstanceId: 'browser-tab-1',
      wipedAt: 1700000009000,
    });
    expect(wiped?.action).toBe(COMPANION_SYNC_ACTIONS.STATE_WIPED);
  });

  it('hydrates an empty Home Screen or Browser instance and syncs newer updates while ignoring self-echoes', () => {
    const incoming = makeSampleSnapshot();

    // Ignore self-echo
    expect(
      shouldApplyCompanionSnapshot(incoming, {
        instanceId: 'browser-tab-1',
        updatedAt: 0,
        configVersion: 0,
        isEmptyLocal: true,
      })
    ).toBe(false);

    // Hydrate empty peer instance (e.g. Home Screen app opened after Browser paired)
    expect(
      shouldApplyCompanionSnapshot(incoming, {
        instanceId: 'homescreen-pwa-1',
        updatedAt: 0,
        configVersion: 0,
        isEmptyLocal: true,
      })
    ).toBe(true);

    // Apply when incoming updatedAt is newer
    expect(
      shouldApplyCompanionSnapshot(incoming, {
        instanceId: 'homescreen-pwa-1',
        updatedAt: 1700000001000,
        configVersion: 3,
        isEmptyLocal: false,
      })
    ).toBe(true);

    // Skip when local state is already at or ahead of incoming
    expect(
      shouldApplyCompanionSnapshot(incoming, {
        instanceId: 'homescreen-pwa-1',
        updatedAt: 1700000005000,
        configVersion: 3,
        isEmptyLocal: false,
      })
    ).toBe(false);

    // Skip stale retained snapshot that predates an unpair/wipe
    expect(
      shouldApplyCompanionSnapshot(incoming, {
        instanceId: 'homescreen-pwa-1',
        updatedAt: 0,
        configVersion: 0,
        isEmptyLocal: true,
        wipedAt: 1700000006000,
      })
    ).toBe(false);
  });

  it('shares client_id across Browser and Home Screen via setDeviceClientId and manifest start_url', () => {
    setDeviceClientId('pwa_shared_owner_12345');
    expect(getOrCreateDeviceClientId()).toBe('pwa_shared_owner_12345');

    const startUrl = buildPairingStartUrl('HF-HUB-1', '', 'https://app.kiddoji.com', {
      clientId: 'pwa_shared_owner_12345',
      paired: true,
    });
    expect(startUrl).toBe(
      'https://app.kiddoji.com/home?hub_id=HF-HUB-1&client_id=pwa_shared_owner_12345&paired=1&v=1'
    );

    const parsed = parseHubSetupDeepLink(new URL(startUrl).search);
    expect(parsed).toEqual({
      hubId: 'HF-HUB-1',
      nonce: '',
      clientId: 'pwa_shared_owner_12345',
      paired: true,
    });
  });

  it('allows user to choose continuing in Browser without blocking Pair flow', () => {
    expect(hasChosenBrowserMode()).toBe(false);
    rememberBrowserModeChoice();
    expect(hasChosenBrowserMode()).toBe(true);

    const mgr = new InstallPromptManager();
    expect(mgr.mustInstallBeforePair()).toBe(false);
  });

  it('strips oversized previewDataUrl only when MQTT payload exceeds 180KB', () => {
    const smallSnap = makeSampleSnapshot();
    expect(serializeSnapshotForMqtt(smallSnap)).toContain('"ownerClientId":"pwa_shared_owner_12345"');

    const hugeBase64 = `data:image/png;base64,${'A'.repeat(200_000)}`;
    const hugeSnap = makeSampleSnapshot({
      tasks: [
        {
          id: 'task-1',
          householdId: 'hh-1',
          category: 'CUSTOM',
          title: 'Brush Teeth',
          basePoints: 50,
          cooldownSeconds: 0,
          estimateDurationMinutes: 15,
          iconSlug: 'tooth',
          isActive: true,
          reminderTime: '08:00',
          repeatWeekdays: [0, 1, 2, 3, 4],
          assignedChildIds: ['child-1'],
          hasVoiceNote: false,
          evolutionByChildId: {
            'child-1': {
              status: 'ready',
              classId: 'WARRIOR',
              classLabel: 'Knight',
              previewDataUrl: hugeBase64,
              updatedAt: 1700000005000,
            },
          },
        },
      ],
    });
    const serialized = serializeSnapshotForMqtt(hugeSnap);
    expect(serialized.length).toBeLessThan(180 * 1024);
    const reparsed = JSON.parse(serialized) as CompanionStateSnapshot;
    expect(reparsed.tasks[0]?.evolutionByChildId?.['child-1']?.classLabel).toBe('Knight');
    expect(reparsed.tasks[0]?.evolutionByChildId?.['child-1']?.previewDataUrl).toBeUndefined();
  });
});

