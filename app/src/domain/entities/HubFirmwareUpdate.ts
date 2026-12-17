/**
 * @file HubFirmwareUpdate.ts
 * @description Compare hub telemetry firmware_version vs CDN OTA manifest,
 * parent-readable CalVer labels, and industrial-style update reminders.
 *
 * Canonical version string: CalVer `YYYY.MM.DD.HHMM` (e.g. `2026.10.25.2115`).
 * Parents see the date; the HHMM build stamp distinguishes same-day builds.
 */

import { browserOtaManifestUrl } from './HubPairingContracts.js';

export const DISMISSED_OTA_VERSION_KEY = 'tappyheroes.dismissedOtaVersion';
export const LAST_SEEN_HUB_FW_KEY = 'tappyheroes.hubFirmwareVersion';
/** Soft snooze after “Not now” — remind again when elapsed (industrial default). */
export const OTA_SNOOZE_UNTIL_KEY = 'tappyheroes.otaSnoozeUntil';
export const OTA_SNOOZE_VERSION_KEY = 'tappyheroes.otaSnoozeVersion';
/** 24h snooze — typical soft-update remind cadence for consumer/IoT apps. */
export const OTA_SNOOZE_MS = 24 * 60 * 60 * 1000;

export type OtaManifest = {
  version: string;
  downloadUrl: string;
  releaseNotes?: string;
  /** Binary size from CDN manifest (`size` / `file_size`), when present. */
  fileSizeBytes?: number;
};

/** Conservative ESP32 HTTPS write throughput for OTA ETA (home Wi‑Fi + TLS). */
export const OTA_ESTIMATE_BYTES_PER_SEC = 35_000;
/** Extra time for flash verify + reboot + MQTT reconnect after the binary lands. */
export const OTA_REBOOT_MARGIN_MS = 90_000;
export const OTA_WATCHDOG_MIN_MS = 3 * 60 * 1000;
export const OTA_WATCHDOG_MAX_MS = 10 * 60 * 1000;
/** When CDN omits size, match the hub OTA presence grace (5 min). */
export const OTA_WATCHDOG_DEFAULT_MS = 5 * 60 * 1000;

/**
 * How long the PWA must keep watching before declaring OTA timed out.
 * A 5.6 MB hub image easily exceeds a 75 s phone watchdog on real Wi‑Fi —
 * early timeout clears `isOtaUpdatingRef` and hides a successful reboot.
 */
export function estimateOtaWatchdogMs(fileSizeBytes?: number | null): number {
  const size = typeof fileSizeBytes === 'number' && fileSizeBytes > 0 ? fileSizeBytes : 0;
  if (!size) return OTA_WATCHDOG_DEFAULT_MS;
  const downloadMs = Math.ceil((size / OTA_ESTIMATE_BYTES_PER_SEC) * 1000);
  const total = downloadMs + OTA_REBOOT_MARGIN_MS;
  return Math.min(OTA_WATCHDOG_MAX_MS, Math.max(OTA_WATCHDOG_MIN_MS, total));
}

/**
 * Time-based percent while MQTTS is paused mid-download (no live OTA_PROGRESS).
 * Holds under 92% so the bar never claims “done” before reboot telemetry.
 */
export function estimateOtaDownloadPercent(
  elapsedMs: number,
  fileSizeBytes: number | null | undefined,
  lastLivePercent = 0
): number {
  const floor = Math.max(0, Math.min(90, Math.round(lastLivePercent)));
  const watchdog = estimateOtaWatchdogMs(fileSizeBytes);
  // Spend most of the bar on download; leave headroom for reboot wait.
  const downloadWindow = Math.max(30_000, watchdog - OTA_REBOOT_MARGIN_MS);
  const t = Math.max(0, elapsedMs) / downloadWindow;
  const curved = 1 - Math.pow(1 - Math.min(1, t), 1.35);
  const estimated = Math.round(floor + (92 - floor) * curved);
  return Math.max(floor, Math.min(92, estimated));
}

export type FirmwareVersionDisplay = {
  /** Parent-facing primary label, e.g. `2026.10.29` */
  label: string;
  /** Full comparable string, e.g. `20261029.2205.105` */
  full: string;
  /** Same-day build stamp when present, e.g. `22:05 Build #105` or `21:15` */
  buildStamp: string | null;
};

// Matches both YYYYMMDD.HHMM[.BUILD#] (canonical) and YYYY.MM.DD[.HHMM][.BUILD#]
const CALVER_CORE = /^(\d{4})\.?(\d{2})\.?(\d{2})(?:[.-](\d{1,4}))?(?:[.-](\d+))?/;

export function parseHubTelemetryFirmwareVersion(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const v = obj.firmware_version ?? obj.firmwareVersion;
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function parseOtaManifest(raw: unknown): OtaManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const version =
    (typeof obj.version === 'string' && obj.version.trim()) ||
    (typeof obj.firmware_version === 'string' && obj.firmware_version.trim()) ||
    '';
  const downloadUrl =
    (typeof obj.url === 'string' && obj.url.trim()) ||
    (typeof obj.download_url === 'string' && obj.download_url.trim()) ||
    '';
  if (!version || !downloadUrl) return null;
  const sizeRaw = obj.size ?? obj.file_size ?? obj.fileSize;
  let fileSizeBytes: number | undefined;
  if (typeof sizeRaw === 'number' && Number.isFinite(sizeRaw) && sizeRaw > 0) {
    fileSizeBytes = Math.floor(sizeRaw);
  } else if (typeof sizeRaw === 'string' && sizeRaw.trim()) {
    const n = parseInt(sizeRaw.trim(), 10);
    if (Number.isFinite(n) && n > 0) fileSizeBytes = n;
  }
  return {
    version,
    downloadUrl,
    releaseNotes:
      (typeof obj.releaseNotes === 'string' && obj.releaseNotes) ||
      (typeof obj.release_notes === 'string' && obj.release_notes) ||
      undefined,
    fileSizeBytes,
  };
}

/**
 * Parent-readable CalVer display.
 * `20261029.2205.105` → label `2026.10.29`, buildStamp `22:05 Build #105`
 * `2026.10.25.2115` → label `2026.10.25`, buildStamp `21:15`
 * Legacy `V000.000.001-…` → show cleaned full string as label.
 */
export function formatFirmwareVersionDisplay(raw: string): FirmwareVersionDisplay {
  const full = raw.trim();
  if (!full) {
    return { label: '', full: '', buildStamp: null };
  }
  const m = full.match(CALVER_CORE);
  if (!m) {
    const cleaned = full.replace(/^v/i, '');
    return { label: cleaned, full: cleaned, buildStamp: null };
  }
  const y = m[1]!;
  const mo = m[2]!.padStart(2, '0');
  const d = m[3]!.padStart(2, '0');
  const label = `${y}.${mo}.${d}`;
  const timeOrRun = m[4];
  const otaBuildNum = m[5];

  let buildStamp: string | null = null;
  if (timeOrRun && otaBuildNum) {
    // Canonical: 20261029.2205.105 -> 22:05 Build #105
    if (timeOrRun.length === 4) {
      buildStamp = `${timeOrRun.slice(0, 2)}:${timeOrRun.slice(2, 4)} Build #${otaBuildNum}`;
    } else {
      buildStamp = `${timeOrRun} Build #${otaBuildNum}`;
    }
  } else if (timeOrRun) {
    if (timeOrRun.length === 4) {
      const hh = parseInt(timeOrRun.slice(0, 2), 10);
      const mm = parseInt(timeOrRun.slice(2, 4), 10);
      if (Number.isFinite(hh) && Number.isFinite(mm) && hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        buildStamp = `${timeOrRun.slice(0, 2)}:${timeOrRun.slice(2, 4)}`;
      } else {
        buildStamp = `#${timeOrRun}`;
      }
    } else {
      buildStamp = `#${timeOrRun}`;
    }
  }

  return { label, full, buildStamp };
}

/** Single-line parent label: `2026.10.29 · 22:05 Build #105` or `2026.10.25 · build 21:15` */
export function formatFirmwareVersionLabel(raw: string): string {
  const d = formatFirmwareVersionDisplay(raw);
  if (!d.label) return '';
  if (d.buildStamp) {
    if (d.buildStamp.includes('Build #')) {
      return `${d.label} · ${d.buildStamp}`;
    }
    return `${d.label} · build ${d.buildStamp}`;
  }
  return d.label;
}

/**
 * True only when CDN version is strictly newer than hub (numeric dotted segments).
 * Equal, older, empty, or non-numeric versions → false (do not prompt).
 */
export function isFirmwareNewer(cdnVersion: string, hubVersion: string): boolean {
  const a = cdnVersion.trim();
  const b = hubVersion.trim();
  if (!a || !b || a === b) return false;
  const cleanA = a.replace(/^[vV]/, '');
  const cleanB = b.replace(/^[vV]/, '');

  // Never offer OTA updates for simulator, dev, or unversioned placeholder builds
  if (
    /^(sim|dev)/i.test(cleanA) ||
    /^(sim|dev)/i.test(cleanB) ||
    cleanA.toLowerCase().includes('sim') ||
    cleanB.toLowerCase().includes('sim') ||
    cleanA.toLowerCase().includes('dev') ||
    cleanB.toLowerCase().includes('dev') ||
    cleanB.startsWith('000.000.001') ||
    cleanB === '0.0.1'
  ) {
    return false;
  }

  const ma = cleanA.match(CALVER_CORE);
  const mb = cleanB.match(CALVER_CORE);

  // If both match CalVer (either YYYYMMDD or YYYY.MM.DD), compare [date, time, build]
  if (ma && mb) {
    const dateA = parseInt(`${ma[1]}${ma[2].padStart(2, '0')}${ma[3].padStart(2, '0')}`, 10);
    const dateB = parseInt(`${mb[1]}${mb[2].padStart(2, '0')}${mb[3].padStart(2, '0')}`, 10);
    if (dateA > dateB) return true;
    if (dateA < dateB) return false;

    const timeA = ma[4] ? parseInt(ma[4], 10) : 0;
    const timeB = mb[4] ? parseInt(mb[4], 10) : 0;
    if (timeA > timeB) return true;
    if (timeA < timeB) return false;

    const buildA = ma[5] ? parseInt(ma[5], 10) : 0;
    const buildB = mb[5] ? parseInt(mb[5], 10) : 0;
    if (buildA > buildB) return true;
    if (buildA < buildB) return false;

    return false;
  }

  const pa = cleanA.split(/[.-]/).map((p) => parseInt(p, 10));
  const pb = cleanB.split(/[.-]/).map((p) => parseInt(p, 10));
  if (!pa.some((n) => Number.isFinite(n)) || !pb.some((n) => Number.isFinite(n))) return false;
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = Number.isFinite(pa[i]) ? pa[i]! : 0;
    const y = Number.isFinite(pb[i]) ? pb[i]! : 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

/** Auto-prompt / “new version” badge — requires both versions and a strict upgrade. */
export function shouldOfferFirmwareUpdate(cdnVersion: string, hubVersion: string): boolean {
  return isFirmwareNewer(cdnVersion, hubVersion);
}

export async function fetchOtaManifest(
  url: string = browserOtaManifestUrl(),
  fetchImpl: typeof fetch = fetch
): Promise<OtaManifest | null> {
  const urlsToTry = [url];
  if (url !== 'https://cdn.kiddoji.com/ota/manifest.json') {
    urlsToTry.push('https://cdn.kiddoji.com/ota/manifest.json');
  }

  for (const targetUrl of urlsToTry) {
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 6000) : null;
      const res = await fetchImpl(targetUrl, {
        cache: 'no-store',
        signal: controller?.signal,
      });
      if (timer) clearTimeout(timer);
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      const parsed = parseOtaManifest(json);
      if (parsed) return parsed;
    } catch (e) {
      console.warn(`[OTA] Manifest fetch failed for ${targetUrl}:`, e);
    }
  }
  return null;
}

export function readDismissedOtaVersion(): string {
  try {
    return localStorage.getItem(DISMISSED_OTA_VERSION_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function dismissOtaVersion(version: string): void {
  try {
    localStorage.setItem(DISMISSED_OTA_VERSION_KEY, version.trim());
  } catch {
    /* ignore */
  }
}

/** Soft “Not now” — remind again after {@link OTA_SNOOZE_MS}. */
export function snoozeOtaPrompt(version: string, nowMs: number = Date.now()): void {
  try {
    localStorage.setItem(OTA_SNOOZE_VERSION_KEY, version.trim());
    localStorage.setItem(OTA_SNOOZE_UNTIL_KEY, String(nowMs + OTA_SNOOZE_MS));
  } catch {
    /* ignore */
  }
}

export function isOtaPromptSnoozed(version: string, nowMs: number = Date.now()): boolean {
  try {
    const snoozedVer = localStorage.getItem(OTA_SNOOZE_VERSION_KEY)?.trim() || '';
    if (!snoozedVer || snoozedVer !== version.trim()) return false;
    const until = Number(localStorage.getItem(OTA_SNOOZE_UNTIL_KEY) || '0');
    if (!Number.isFinite(until) || until <= 0) return false;
    return nowMs < until;
  } catch {
    return false;
  }
}

export function clearOtaSnooze(): void {
  try {
    localStorage.removeItem(OTA_SNOOZE_VERSION_KEY);
    localStorage.removeItem(OTA_SNOOZE_UNTIL_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Whether the auto-remind modal may open for this CDN version.
 * Permanent dismiss (post-start) still wins; otherwise soft snooze applies.
 */
export function shouldAutoRemindFirmwareUpdate(
  cdnVersion: string,
  hubVersion: string,
  nowMs: number = Date.now()
): boolean {
  if (!shouldOfferFirmwareUpdate(cdnVersion, hubVersion)) return false;
  if (readDismissedOtaVersion() === cdnVersion.trim()) return false;
  if (isOtaPromptSnoozed(cdnVersion, nowMs)) return false;
  return true;
}

/**
 * Hard gate: OTA remind / home banner / Accept must wait until exclusive pair
 * is durable and the pair UI is not mid-flight (QR, auto-claim, reclaim nonce).
 * Claim ACK alone is not enough while HardwareOnboardingModal is still open.
 */
export function isPhoneFullyPairedForOta(opts: {
  isHubPaired: boolean;
  pairFlowOpen?: boolean;
  pendingClaimNonce?: string | null;
  autoClaimStatus?: 'idle' | 'pairing' | 'success' | 'error';
}): boolean {
  if (!opts.isHubPaired) return false;
  if (opts.pairFlowOpen) return false;
  if ((opts.pendingClaimNonce ?? '').trim()) return false;
  if (opts.autoClaimStatus === 'pairing') return false;
  return true;
}

export function rememberHubFirmwareVersion(_version: string): void {
  // Never persist hub firmware version to localStorage: only live verified hub
  // responses are authoritative, and unverified states must display 'N/A'.
  try {
    localStorage.removeItem(LAST_SEEN_HUB_FW_KEY);
  } catch {
    /* ignore */
  }
}

export function readRememberedHubFirmwareVersion(): string {
  try {
    localStorage.removeItem(LAST_SEEN_HUB_FW_KEY);
  } catch {
    /* ignore */
  }
  return '';
}

/**
 * Returns true only when an inbound message's hub identity belongs to the
 * currently paired/expected hub (or when no hub is paired yet during discovery).
 * Prevents foreign hubs or unattributed messages on a shared household topic
 * from overwriting the paired hub's firmware version.
 */
export function isFirmwareFromExpectedHub(opts: {
  expectedHubId: string | null | undefined;
  messageHubId: string | null | undefined;
}): boolean {
  const expected = (opts.expectedHubId ?? '').trim();
  const message = (opts.messageHubId ?? '').trim();
  if (!expected) {
    return Boolean(message);
  }
  if (!message) {
    return false;
  }
  return expected.toLowerCase() === message.toLowerCase();
}
