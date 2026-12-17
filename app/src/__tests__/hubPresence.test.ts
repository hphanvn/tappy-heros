import { describe, expect, it } from 'vitest';
import {
  hubBusyReasonGraceMs,
  hubOfflineTimerDelayMs,
  isHubReadyForPremium,
  parseHubTransportBusy,
  presenceOnBrokerReconnect,
  presenceOnForegroundResume,
  shouldAdoptDiscoveredHubId,
  shouldArmHubOfflineTimer,
  shouldCountHubPresence,
  shouldHandleForegroundResume,
} from '../ui/components/hubPresence.js';
import { hubIdFromHouseholdTopic } from '../domain/entities/SyncContracts.js';

describe('isHubReadyForPremium', () => {
  it('requires exclusive pair and online presence', () => {
    expect(isHubReadyForPremium(true, 'online')).toBe(true);
    expect(isHubReadyForPremium(true, 'offline')).toBe(false);
    expect(isHubReadyForPremium(true, 'connecting')).toBe(false);
    expect(isHubReadyForPremium(false, 'online')).toBe(false);
    expect(isHubReadyForPremium(false, 'offline')).toBe(false);
  });
});

describe('homescreen resume / broker reconnect presence', () => {
  const OFFLINE_AFTER = 90_000;

  it('keeps online across a brief foreground resume', () => {
    expect(presenceOnForegroundResume('online', 5_000, OFFLINE_AFTER)).toBe('online');
    expect(presenceOnForegroundResume('connecting', 1_000, OFFLINE_AFTER)).toBe(
      'connecting'
    );
  });

  it('clears stale offline and long-silence presence to connecting', () => {
    expect(presenceOnForegroundResume('offline', 1_000, OFFLINE_AFTER)).toBe(
      'connecting'
    );
    expect(presenceOnForegroundResume('online', OFFLINE_AFTER, OFFLINE_AFTER)).toBe(
      'connecting'
    );
    expect(presenceOnForegroundResume('offline', OFFLINE_AFTER + 1, OFFLINE_AFTER)).toBe(
      'connecting'
    );
  });

  it('does not arm the offline timer while the document is hidden', () => {
    expect(shouldArmHubOfflineTimer(true)).toBe(false);
    expect(shouldArmHubOfflineTimer(false)).toBe(true);
  });

  it('clears stale offline on broker reconnect but keeps online', () => {
    expect(presenceOnBrokerReconnect('offline')).toBe('connecting');
    expect(presenceOnBrokerReconnect('connecting')).toBe('connecting');
    expect(presenceOnBrokerReconnect('online')).toBe('online');
  });

  it('only handles the first foreground after a real suspend', () => {
    expect(
      shouldHandleForegroundResume({ resumePending: true, visibilityState: 'visible' })
    ).toBe(true);
    expect(
      shouldHandleForegroundResume({ resumePending: false, visibilityState: 'visible' })
    ).toBe(false);
    expect(
      shouldHandleForegroundResume({ resumePending: true, visibilityState: 'hidden' })
    ).toBe(false);
  });
});

describe('hub transport busy / offline grace', () => {
  it('parses transport.busy_reason from telemetry', () => {
    expect(
      parseHubTransportBusy({
        device_id: 'HF-HUB-A',
        transport: { mode: 'https_lease', busy_reason: 'ota_binary', lease_age_ms: 12 },
      })
    ).toEqual({ mode: 'https_lease', busyReason: 'ota_binary', leaseAgeMs: 12 });
    expect(parseHubTransportBusy({ transport: { mode: 'normal' } })).toEqual({
      mode: 'normal',
      busyReason: null,
      leaseAgeMs: 0,
    });
    expect(parseHubTransportBusy({})).toBeNull();
  });

  it('maps busy_reason to hub lease grace budgets', () => {
    expect(hubBusyReasonGraceMs('ota_binary')).toBe(5 * 60 * 1000);
    expect(hubBusyReasonGraceMs('evo_prefetch')).toBe(90_000);
    expect(hubBusyReasonGraceMs('voice_cdn')).toBe(60_000);
    expect(hubBusyReasonGraceMs(null)).toBe(0);
  });

  it('extends offline timer for OTA / HTTPS leases', () => {
    expect(
      hubOfflineTimerDelayMs({
        baseOfflineMs: 90_000,
        otaRemainingMs: 0,
        busyRemainingMs: 0,
      })
    ).toBe(90_000);
    expect(
      hubOfflineTimerDelayMs({
        baseOfflineMs: 90_000,
        otaRemainingMs: 120_000,
        busyRemainingMs: 30_000,
      })
    ).toBe(120_000);
  });
});

describe('hub presence scoping (shared household tenancy)', () => {
  it('parses hub id from household topics', () => {
    expect(hubIdFromHouseholdTopic('households/hh-1/hubs/HF-HUB-A/telemetry')).toBe('HF-HUB-A');
    expect(hubIdFromHouseholdTopic('households/hh-1/hubs/HF-HUB-B/tasks/inbound')).toBe(
      'HF-HUB-B'
    );
    expect(hubIdFromHouseholdTopic('households/hh-1/companion/state')).toBeNull();
  });

  it('accepts any hub while unpaired; only expected hub once selected', () => {
    expect(
      shouldCountHubPresence({ expectedHubId: '', messageHubId: 'HF-HUB-A' })
    ).toBe(true);
    expect(
      shouldCountHubPresence({ expectedHubId: 'HF-HUB-A', messageHubId: 'HF-HUB-A' })
    ).toBe(true);
    expect(
      shouldCountHubPresence({ expectedHubId: 'HF-HUB-A', messageHubId: 'HF-HUB-B' })
    ).toBe(false);
    expect(
      shouldCountHubPresence({ expectedHubId: 'HF-HUB-A', messageHubId: null })
    ).toBe(false);
  });

  it('adopts discovered hub id only when unpaired or matching', () => {
    expect(
      shouldAdoptDiscoveredHubId({ expectedHubId: '', incomingHubId: 'HF-HUB-A' })
    ).toBe(true);
    expect(
      shouldAdoptDiscoveredHubId({ expectedHubId: 'HF-HUB-A', incomingHubId: 'HF-HUB-A' })
    ).toBe(true);
    expect(
      shouldAdoptDiscoveredHubId({ expectedHubId: 'HF-HUB-A', incomingHubId: 'HF-HUB-B' })
    ).toBe(false);
    expect(
      shouldAdoptDiscoveredHubId({ expectedHubId: 'HF-HUB-A', incomingHubId: '' })
    ).toBe(false);
  });
});
