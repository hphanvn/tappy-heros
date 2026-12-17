/**
 * @file HubFirmwareUpdate.test.ts
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  BROWSER_OTA_MANIFEST_URL,
  browserOtaManifestUrl,
  CDN_OTA_MANIFEST_URL,
} from '../domain/entities/HubPairingContracts.js';
import {
  clearOtaSnooze,
  dismissOtaVersion,
  estimateOtaDownloadPercent,
  estimateOtaWatchdogMs,
  fetchOtaManifest,
  formatFirmwareVersionDisplay,
  formatFirmwareVersionLabel,
  isFirmwareFromExpectedHub,
  isFirmwareNewer,
  isOtaPromptSnoozed,
  isPhoneFullyPairedForOta,
  LAST_SEEN_HUB_FW_KEY,
  parseHubTelemetryFirmwareVersion,
  parseOtaManifest,
  readDismissedOtaVersion,
  readRememberedHubFirmwareVersion,
  rememberHubFirmwareVersion,
  shouldAutoRemindFirmwareUpdate,
  shouldOfferFirmwareUpdate,
  snoozeOtaPrompt,
  DISMISSED_OTA_VERSION_KEY,
  OTA_SNOOZE_MS,
  OTA_WATCHDOG_DEFAULT_MS,
  OTA_WATCHDOG_MIN_MS,
} from '../domain/entities/HubFirmwareUpdate.js';
import { shouldIgnoreRetainedBrokerTopic } from '../adapters/mqtt/MqttWebSocketAdapter.js';

describe('HubFirmwareUpdate', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
      },
      configurable: true,
    });
  });

  it('parses telemetry firmware_version', () => {
    expect(
      parseHubTelemetryFirmwareVersion({
        device_id: 'HF-1',
        firmware_version: '2026.10.03.12',
      })
    ).toBe('2026.10.03.12');
    expect(
      parseHubTelemetryFirmwareVersion({
        device_id: 'HF-1',
        firmware_version: '2026.10.25.2115',
      })
    ).toBe('2026.10.25.2115');
    expect(parseHubTelemetryFirmwareVersion({})).toBeNull();
  });

  it('formats CalVer for parents (date + build stamp)', () => {
    expect(formatFirmwareVersionDisplay('20261029.2205.105')).toEqual({
      label: '2026.10.29',
      full: '20261029.2205.105',
      buildStamp: '22:05 Build #105',
    });
    expect(formatFirmwareVersionLabel('20261029.2205.105')).toBe('2026.10.29 · 22:05 Build #105');

    expect(formatFirmwareVersionDisplay('2026.10.25.2115')).toEqual({
      label: '2026.10.25',
      full: '2026.10.25.2115',
      buildStamp: '21:15',
    });
    expect(formatFirmwareVersionLabel('2026.10.25.2115')).toBe('2026.10.25 · build 21:15');
    expect(formatFirmwareVersionDisplay('2026.10.29.96')).toEqual({
      label: '2026.10.29',
      full: '2026.10.29.96',
      buildStamp: '#96',
    });
    expect(formatFirmwareVersionLabel('2026.10.25')).toBe('2026.10.25');
  });

  it('compares CalVer firmware versions', () => {
    expect(isFirmwareNewer('20261029.2205.105', '20261029.2200.104')).toBe(true);
    expect(isFirmwareNewer('20261029.2205.105', '20261029.2205.104')).toBe(true);
    expect(isFirmwareNewer('20261029.2205.104', '20261029.2205.105')).toBe(false);
    expect(isFirmwareNewer('20261030.0100.106', '20261029.2205.105')).toBe(true);
    expect(isFirmwareNewer('20261029.2205.105', '2026.10.29.2200')).toBe(true);

    expect(isFirmwareNewer('2026.10.03', '1.0.0')).toBe(true);
    expect(isFirmwareNewer('2026.10.03.12', '2026.10.03.11')).toBe(true);
    expect(isFirmwareNewer('2026.10.25.2115', '2026.10.25.2100')).toBe(true);
    expect(isFirmwareNewer('2026.10.29.2205', '2026.10.28.2115')).toBe(true);
    expect(isFirmwareNewer('2026.10.28.2115', '2026.10.29.96')).toBe(false);
    expect(isFirmwareNewer('20261106.0936.130', '20261106.1105.130')).toBe(false);
    expect(isFirmwareNewer('20261106.0936.130', 'sim-1.0.0')).toBe(false);
    expect(isFirmwareNewer('20261106.0936.130', 'V000.000.001')).toBe(false);
    expect(isFirmwareNewer('2026.10.02', '2026.10.03')).toBe(false);
    expect(isFirmwareNewer('2026.10.03', '2026.10.03')).toBe(false);
    expect(isFirmwareNewer('2026.10.05.1', '2026.10.04.2359')).toBe(true);
  });

  it('never offers update unless CDN is strictly newer', () => {
    expect(shouldOfferFirmwareUpdate('2026.10.03', '2026.10.03')).toBe(false);
    expect(shouldOfferFirmwareUpdate('2026.10.02', '2026.10.03')).toBe(false);
    expect(shouldOfferFirmwareUpdate('', '2026.10.03')).toBe(false);
    expect(shouldOfferFirmwareUpdate('2026.10.03', '')).toBe(false);
    expect(shouldOfferFirmwareUpdate('latest', '2026.10.03')).toBe(false);
    expect(shouldOfferFirmwareUpdate('2026.10.03', 'dev')).toBe(false);
    expect(shouldOfferFirmwareUpdate('2026.10.03.12', '2026.10.03.11')).toBe(true);
  });

  it('soft-snoozes auto-remind for 24h then reminds again', () => {
    const ver = '2026.10.25.2115';
    const hub = '2026.10.20.1000';
    const t0 = Date.parse('2026-10-25T12:00:00Z');
    expect(shouldAutoRemindFirmwareUpdate(ver, hub, t0)).toBe(true);

    snoozeOtaPrompt(ver, t0);
    expect(isOtaPromptSnoozed(ver, t0 + 1000)).toBe(true);
    expect(shouldAutoRemindFirmwareUpdate(ver, hub, t0 + 1000)).toBe(false);

    expect(isOtaPromptSnoozed(ver, t0 + OTA_SNOOZE_MS + 1)).toBe(false);
    expect(shouldAutoRemindFirmwareUpdate(ver, hub, t0 + OTA_SNOOZE_MS + 1)).toBe(true);

    clearOtaSnooze();
    expect(isOtaPromptSnoozed(ver, t0 + 1000)).toBe(false);
  });

  it('parses dual-key CDN manifest and fetches', async () => {
    const parsed = parseOtaManifest({
      firmware_version: '2026.10.03',
      download_url: 'https://cdn.kiddoji.com/ota/fw.bin',
      release_notes: 'fixes',
      file_size: 5630784,
    });
    expect(parsed).toEqual({
      version: '2026.10.03',
      downloadUrl: 'https://cdn.kiddoji.com/ota/fw.bin',
      releaseNotes: 'fixes',
      fileSizeBytes: 5630784,
    });

    const fetchImpl = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        version: '2026.10.04.1200',
        url: 'https://cdn.kiddoji.com/ota/x.bin',
      }),
    })) as unknown as typeof fetch;
    const m = await fetchOtaManifest('https://example/manifest.json', fetchImpl);
    expect(m?.version).toBe('2026.10.04.1200');
  });

  it('sizes the OTA watchdog for multi‑MB hub binaries (not a 75s phone fail)', () => {
    expect(estimateOtaWatchdogMs(undefined)).toBe(OTA_WATCHDOG_DEFAULT_MS);
    expect(estimateOtaWatchdogMs(0)).toBe(OTA_WATCHDOG_DEFAULT_MS);
    // Current CDN image ~5.6 MB — must stay well above the old 75s hard fail.
    const forRealBin = estimateOtaWatchdogMs(5_630_784);
    expect(forRealBin).toBeGreaterThanOrEqual(OTA_WATCHDOG_MIN_MS);
    expect(forRealBin).toBeGreaterThan(75_000);

    expect(estimateOtaDownloadPercent(0, 5_630_784, 10)).toBe(10);
    expect(estimateOtaDownloadPercent(60_000, 5_630_784, 5)).toBeGreaterThan(20);
    expect(estimateOtaDownloadPercent(60_000, 5_630_784, 5)).toBeLessThanOrEqual(92);
    expect(estimateOtaDownloadPercent(10 * 60_000, 5_630_784, 5)).toBe(92);
  });

  it('persists dismissed OTA version (post-start)', () => {
    dismissOtaVersion('2026.10.05.1200');
    expect(readDismissedOtaVersion()).toBe('2026.10.05.1200');
    expect(localStorage.getItem(DISMISSED_OTA_VERSION_KEY)).toBe('2026.10.05.1200');
    expect(shouldAutoRemindFirmwareUpdate('2026.10.05.1200', '2026.10.01.0000')).toBe(false);
  });

  it('uses same-origin proxy for browser OTA checks; CDN URL for hub downloads', () => {
    expect(browserOtaManifestUrl()).toBe(BROWSER_OTA_MANIFEST_URL);
    expect(BROWSER_OTA_MANIFEST_URL).toBe('/api/ota/manifest');
    expect(CDN_OTA_MANIFEST_URL).toMatch(/^https:\/\/cdn\.kiddoji\.com\//);
  });

  it('blocks OTA UI until exclusive pair is durable (not mid Pair / reclaim)', () => {
    expect(
      isPhoneFullyPairedForOta({
        isHubPaired: false,
        pairFlowOpen: false,
      })
    ).toBe(false);

    expect(
      isPhoneFullyPairedForOta({
        isHubPaired: true,
        pairFlowOpen: true,
      })
    ).toBe(false);

    expect(
      isPhoneFullyPairedForOta({
        isHubPaired: true,
        pairFlowOpen: false,
        pendingClaimNonce: 'a1b2c3',
      })
    ).toBe(false);

    expect(
      isPhoneFullyPairedForOta({
        isHubPaired: true,
        pairFlowOpen: false,
        autoClaimStatus: 'pairing',
      })
    ).toBe(false);

    // Claim ACK success while Pair sheet still open must not unlock OTA.
    expect(
      isPhoneFullyPairedForOta({
        isHubPaired: true,
        pairFlowOpen: true,
        autoClaimStatus: 'success',
      })
    ).toBe(false);

    expect(
      isPhoneFullyPairedForOta({
        isHubPaired: true,
        pairFlowOpen: false,
        pendingClaimNonce: '',
        autoClaimStatus: 'success',
      })
    ).toBe(true);
  });

  it('correctly validates whether an in-flight OTA target was applied', () => {
    const initial = '2026.10.20.100';
    const target = '2026.11.06.200';

    // Same initial version must not count as applied
    expect(isFirmwareNewer(initial, initial)).toBe(false);
    expect(initial === target).toBe(false);

    // Newer version or target version counts as applied
    expect(isFirmwareNewer(target, initial)).toBe(true);
    expect(target === '2026.11.06.200').toBe(true);

    // Stale/older version must not count as applied
    const older = '2026.10.15.050';
    expect(isFirmwareNewer(older, initial)).toBe(false);
  });

  it('ignores broker-retained telemetry/events so stale Build 124 messages never fake live firmware', () => {
    // Broker-retained telemetry (e.g. Build #124 cached on EMQX) must be ignored
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/telemetry', true)).toBe(true);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/evt', true)).toBe(true);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/tasks/inbound', true)).toBe(true);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/admin', true)).toBe(true);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/setup', true)).toBe(true);

    // Non-retained live telemetry/events must be processed normally
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/telemetry', false)).toBe(false);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/evt', false)).toBe(false);

    // Legitimately retained topics (/pairing and /companion/state) must NOT be ignored
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/hubs/HF-HUB-1/pairing', true)).toBe(false);
    expect(shouldIgnoreRetainedBrokerTopic('households/hh-1/companion/state', true)).toBe(false);
  });

  it('accepts firmware version only from the paired/expected hub and never persists to localStorage', () => {
    localStorage.setItem(LAST_SEEN_HUB_FW_KEY, '20261106.1000.124');
    expect(readRememberedHubFirmwareVersion()).toBe('');
    expect(localStorage.getItem(LAST_SEEN_HUB_FW_KEY)).toBeNull();

    rememberHubFirmwareVersion('20261107.1800.160');
    expect(localStorage.getItem(LAST_SEEN_HUB_FW_KEY)).toBeNull();

    // When paired to HF-HUB-AAA, unattributed or foreign hub messages must be rejected
    expect(
      isFirmwareFromExpectedHub({ expectedHubId: 'HF-HUB-AAA', messageHubId: '' })
    ).toBe(false);
    expect(
      isFirmwareFromExpectedHub({ expectedHubId: 'HF-HUB-AAA', messageHubId: 'HF-HUB-BBB' })
    ).toBe(false);
    expect(
      isFirmwareFromExpectedHub({ expectedHubId: 'HF-HUB-AAA', messageHubId: 'hf-hub-aaa' })
    ).toBe(true);
  });
});
