/**
 * @file HubPairingContracts.test.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildHubAdminTopic,
  buildHubPairingTopic,
  parseHubPairingStatus,
  shouldRevokeLocalPairing,
  buildHubClaimPayload,
  buildHubReleasePayload,
  buildFirmwareUpdatePayload,
  DEFAULT_OTA_MANIFEST_URL,
  getOrCreateDeviceClientId,
  parseHubPairingAck,
  parseOtaProgressEvent,
  HUB_PAIRING_ACTIONS,
  parseHubSetupDeepLink,
  pairingBusyMessage,
  setPairedHubId,
  getPairedHubId,
  rememberPendingClaimNonce,
  readPendingClaimNonce,
  clearPendingClaimNonce,
  resetDeviceClientIdForTests,
  wipeLocalPwaStateAfterUnpair,
  PWA_INDEXED_DB_NAMES,
  DEVICE_CLIENT_ID_STORAGE_KEY,
  PAIRED_HUB_ID_STORAGE_KEY,
} from '../domain/entities/HubPairingContracts.js';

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

describe('HubPairingContracts', () => {
  beforeEach(() => {
    resetDeviceClientIdForTests();
    installMemoryLocalStorage();
  });

  it('builds admin topic and claim/release payloads with client_id and nonce', () => {
    expect(buildHubAdminTopic('hh-1', 'HF-HUB-1')).toBe('households/hh-1/hubs/HF-HUB-1/admin');
    const claim = buildHubClaimPayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'req-1',
      nonce: 'a1b2c3',
      tzOffsetMinutes: -420,
    });
    expect(claim.action).toBe('HUB_CLAIM');
    expect(claim.client_id).toBe('phone-a');
    expect(claim.request_id).toBe('req-1');
    expect(claim.nonce).toBe('a1b2c3');
    expect(claim.tz_offset_minutes).toBe(-420);
    expect(typeof claim.timestamp).toBe('number');
    expect(claim.phone_local_epoch).toBe(
      (claim.timestamp as number) + (claim.tz_offset_minutes as number) * 60
    );

    const release = buildHubReleasePayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'req-2',
    });
    expect(release.action).toBe('HUB_RELEASE');
    expect(release.client_id).toBe('phone-a');
    expect(release.confirm_code).toBeUndefined();

    const confirm = buildHubReleasePayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'req-3',
      confirmCode: '4821',
    });
    expect(confirm.confirm_code).toBe('4821');

    const cancel = buildHubReleasePayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'req-4',
      cancel: true,
    });
    expect(cancel.cancel).toBe(true);
    expect(cancel.confirm_code).toBeUndefined();
  });

  it('parses Pair QR deep links with hub_id and nonce', () => {
    const link = parseHubSetupDeepLink('?hub_id=hf-hub-1&nonce=cafe01');
    expect(link).toEqual({ hubId: 'HF-HUB-1', nonce: 'cafe01' });
    expect(parseHubSetupDeepLink('', '#/setup?hub_id=HF-HUB-2&token=claim-aabbcc')).toEqual({
      hubId: 'HF-HUB-2',
      nonce: 'claim-aabbcc',
    });
  });

  it('persists pending claim nonce and a stable device client id', () => {
    rememberPendingClaimNonce('deadbe');
    expect(readPendingClaimNonce()).toBe('deadbe');
    clearPendingClaimNonce();
    expect(readPendingClaimNonce()).toBe('');

    const a = getOrCreateDeviceClientId();
    const b = getOrCreateDeviceClientId();
    expect(a).toBe(b);
    expect(localStorage.getItem(DEVICE_CLIENT_ID_STORAGE_KEY)).toBe(a);
  });

  it('keeps one client_id for the session when localStorage cannot persist', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
        clear: () => undefined,
        key: () => null,
        length: 0,
      },
      configurable: true,
    });
    const a = getOrCreateDeviceClientId();
    const b = getOrCreateDeviceClientId();
    expect(a).toBe(b);
    expect(a.startsWith('pwa_')).toBe(true);
  });

  it('builds FIRMWARE_UPDATE payload with default CDN manifest and expect_ack', () => {
    const payload = buildFirmwareUpdatePayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'ota-1',
    });
    expect(payload.action).toBe('FIRMWARE_UPDATE');
    expect(payload.client_id).toBe('phone-a');
    expect(payload.request_id).toBe('ota-1');
    expect(payload.url).toBe(DEFAULT_OTA_MANIFEST_URL);
    expect(payload.expect_ack).toBe(true);

    const custom = buildFirmwareUpdatePayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'phone-a',
      requestId: 'ota-2',
      url: 'https://cdn.example.com/fw.bin',
    });
    expect(custom.url).toBe('https://cdn.example.com/fw.bin');
  });

  it('parses FIRMWARE_UPDATE_ACK and explains OTA failure reasons', () => {
    const ack = parseHubPairingAck({
      action: 'FIRMWARE_UPDATE_ACK',
      request_id: 'ota-1',
      ok: false,
      reason: 'ota_busy',
    });
    expect(ack?.ok).toBe(false);
    expect(ack?.reason).toBe('ota_busy');
    expect(pairingBusyMessage('ota_unavailable')).toMatch(/USB/i);
    expect(pairingBusyMessage('ota_busy')).toMatch(/already running/i);
    expect(pairingBusyMessage('manifest_failed')).toMatch(/Firmware download failed/i);
    expect(pairingBusyMessage('manifest_not_published')).toMatch(/deploy_ota|CDN/i);
  });

  it('parses live OTA_PROGRESS events with percentage, status, and stage', () => {
    const prog1 = parseOtaProgressEvent({
      action: HUB_PAIRING_ACTIONS.OTA_PROGRESS,
      request_id: 'ota-42',
      percent: 45,
      status: "Pouring in magic... don't unplug!",
      stage: 'downloading',
    });
    expect(prog1).not.toBeNull();
    expect(prog1?.percent).toBe(45);
    expect(prog1?.status).toBe("Pouring in magic... don't unplug!");
    expect(prog1?.stage).toBe('downloading');
    expect(prog1?.request_id).toBe('ota-42');

    // Also supports HFMP kind format
    const prog2 = parseOtaProgressEvent({
      kind: 'ota_progress',
      corr: 'ota-99',
      percent: 150, // clamps to 100
      status: 'All set! Restarting the hub...',
      stage: 'restarting',
    });
    expect(prog2).not.toBeNull();
    expect(prog2?.percent).toBe(100);
    expect(prog2?.stage).toBe('restarting');
    expect(prog2?.request_id).toBe('ota-99');

    // Failure stage (hub resumes MQTT after download/manifest error)
    const progFail = parseOtaProgressEvent({
      action: HUB_PAIRING_ACTIONS.OTA_PROGRESS,
      request_id: 'ota-fail',
      percent: 0,
      status: 'download_connect_failed',
      stage: 'failed',
    });
    expect(progFail).not.toBeNull();
    expect(progFail?.stage).toBe('failed');
    expect(progFail?.status).toBe('download_connect_failed');

    // Rejects invalid / non-progress events
    expect(parseOtaProgressEvent(null)).toBeNull();
    expect(parseOtaProgressEvent({ action: 'SOME_OTHER_ACTION' })).toBeNull();
  });

  it('parses claim ack and explains already_paired / invalid_nonce', () => {
    const ack = parseHubPairingAck({
      action: 'HUB_CLAIM_ACK',
      request_id: 'r1',
      ok: false,
      reason: 'already_paired',
    });
    expect(ack?.ok).toBe(false);
    expect(ack?.reason).toBe('already_paired');
    expect(pairingBusyMessage('already_paired')).toMatch(/Pair QR|Forget phone|another phone|old install/i);
    expect(pairingBusyMessage('invalid_nonce')).toMatch(/expired|fresh/i);
    expect(pairingBusyMessage('wrong_code')).toMatch(/does not match|glass/i);
    expect(pairingBusyMessage('code_expired')).toMatch(/expired|fresh/i);
    expect(pairingBusyMessage('awaiting_code')).toMatch(/hub screen|unpair code/i);

    // Legacy / older hub builds with empty or absent request_id should still parse
    const legacyAck = parseHubPairingAck({
      action: 'HUB_CLAIM_ACK',
      ok: true,
      reason: 'claimed',
    });
    expect(legacyAck).not.toBeNull();
    expect(legacyAck?.ok).toBe(true);
    expect(legacyAck?.reason).toBe('claimed');
    expect(legacyAck?.request_id).toBe('');

    // Older hub builds returning id with ack_ prefix without corr
    const prefixedAck = parseHubPairingAck({
      action: 'HUB_CLAIM_ACK',
      id: 'ack_req_123',
      ok: true,
      reason: 'already_owner',
    });
    expect(prefixedAck).not.toBeNull();
    expect(prefixedAck?.request_id).toBe('ack_req_123');
    expect(prefixedAck?.reason).toBe('already_owner');
  });

  it('tracks paired hub id locally', () => {
    setPairedHubId('HF-HUB-9');
    expect(getPairedHubId()).toBe('HF-HUB-9');
    expect(localStorage.getItem(PAIRED_HUB_ID_STORAGE_KEY)).toBe('HF-HUB-9');
    setPairedHubId(null);
    expect(getPairedHubId()).toBeNull();
  });

  it('lists companion IndexedDB names Safari cache clear does not remove', () => {
    expect(PWA_INDEXED_DB_NAMES).toContain('kidoji_companion_db');
    expect(PWA_INDEXED_DB_NAMES).toContain('tappyheroes_coach_db');
  });

  it('wipeLocalPwaStateAfterUnpair clears localStorage and deletes known DBs', async () => {
    localStorage.setItem('keep-me', '1');
    setPairedHubId('HF-HUB-WIPE');
    const deleted: string[] = [];
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {
        deleteDatabase: (name: string) => {
          deleted.push(name);
          const req = {
            onsuccess: null as null | (() => void),
            onerror: null as null | (() => void),
            onblocked: null as null | (() => void),
          };
          queueMicrotask(() => req.onsuccess?.());
          return req;
        },
      },
    });
    Object.defineProperty(globalThis, 'caches', {
      configurable: true,
      value: {
        keys: async () => ['images-cache'],
        delete: async () => true,
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        serviceWorker: {
          getRegistrations: async () => [{ unregister: async () => true }],
        },
      },
    });

    await wipeLocalPwaStateAfterUnpair();
    expect(localStorage.getItem('keep-me')).toBeNull();
    expect(getPairedHubId()).toBeNull();
    for (const name of PWA_INDEXED_DB_NAMES) {
      expect(deleted).toContain(name);
    }
  });

  it('buildHubPairingTopic builds correct retained pairing status topic', () => {
    expect(buildHubPairingTopic('hh-1', 'HF-HUB-1')).toBe('households/hh-1/hubs/HF-HUB-1/pairing');
  });

  it('parseHubPairingStatus parses valid retained pairing status', () => {
    const raw = {
      schema: 'hfmp/1',
      action: 'HUB_PAIRING_STATUS',
      hub_id: 'HF-HUB-1',
      household_id: 'hh-1',
      owner_client_id: 'phone-b',
      paired: true,
      phone_name: 'Mom Phone',
      ts: 1700000000,
    };
    const parsed = parseHubPairingStatus(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.hubId).toBe('HF-HUB-1');
    expect(parsed?.ownerClientId).toBe('phone-b');
    expect(parsed?.paired).toBe(true);
    expect(parsed?.phoneName).toBe('Mom Phone');

    expect(parseHubPairingStatus({ action: 'OTHER' })).toBeNull();
    expect(parseHubPairingStatus(null)).toBeNull();
  });

  it('shouldRevokeLocalPairing identifies when an unpaired phone must clear its pairing state', () => {
    // Current phone is phone-a, currently paired to HF-HUB-1
    const base = {
      currentPairedHubId: 'HF-HUB-1',
      incomingHubId: 'HF-HUB-1',
      ownerClientId: 'phone-a',
      paired: true,
      myClientId: 'phone-a',
    };

    // Still owned by phone-a -> keep pairing
    expect(shouldRevokeLocalPairing(base)).toBe(false);

    // Case-insensitive hub ID matching
    expect(
      shouldRevokeLocalPairing({
        ...base,
        currentPairedHubId: 'hf-hub-1',
        incomingHubId: 'HF-HUB-1',
      })
    ).toBe(false);

    // Hub is unpaired on glass (paired: false)
    expect(
      shouldRevokeLocalPairing({
        ...base,
        paired: false,
        ownerClientId: '',
      })
    ).toBe(true);

    // Hub is claimed by another phone (phone-b)
    expect(
      shouldRevokeLocalPairing({
        ...base,
        ownerClientId: 'phone-b',
        paired: true,
      })
    ).toBe(true);

    // Different hub entirely -> do not revoke
    expect(
      shouldRevokeLocalPairing({
        ...base,
        incomingHubId: 'HF-HUB-2',
        paired: false,
      })
    ).toBe(false);
  });
});
