export type HubPresence = 'connecting' | 'online' | 'offline';

/**
 * Hub telemetry `transport` object — emitted before MQTTS pauses for CDN/OTA HTTPS
 * so the PWA can arm a grace window instead of flipping Offline.
 */
export type HubTransportBusy = {
  mode: string;
  busyReason: string | null;
  leaseAgeMs: number;
};

/**
 * Premium / sensitive surfaces (AI Hero Coach, Rewards, LLM assists)
 * require an exclusively paired hub that is currently online (telemetry heartbeat).
 * Broker-up alone is not enough; never-paired + online telemetry is not enough.
 */
export function isHubReadyForPremium(
  isHubPaired: boolean,
  hubPresence: HubPresence
): boolean {
  return isHubPaired && hubPresence === 'online';
}

/**
 * Parse `transport` from a live hub telemetry payload.
 * Returns null when absent / malformed (normal heartbeats may omit busy_reason).
 */
export function parseHubTransportBusy(raw: unknown): HubTransportBusy | null {
  if (!raw || typeof raw !== 'object') return null;
  const transport = (raw as Record<string, unknown>).transport;
  if (!transport || typeof transport !== 'object') return null;
  const obj = transport as Record<string, unknown>;
  const mode = typeof obj.mode === 'string' ? obj.mode.trim() : '';
  if (!mode) return null;
  const busyRaw = obj.busy_reason ?? obj.busyReason;
  const busyReason =
    typeof busyRaw === 'string' && busyRaw.trim() ? busyRaw.trim() : null;
  const ageRaw = obj.lease_age_ms ?? obj.leaseAgeMs;
  let leaseAgeMs = 0;
  if (typeof ageRaw === 'number' && Number.isFinite(ageRaw) && ageRaw >= 0) {
    leaseAgeMs = Math.floor(ageRaw);
  } else if (typeof ageRaw === 'string' && ageRaw.trim()) {
    const n = parseInt(ageRaw.trim(), 10);
    if (Number.isFinite(n) && n >= 0) leaseAgeMs = n;
  }
  return { mode, busyReason, leaseAgeMs };
}

/** Grace budget for a hub HTTPS lease busy_reason (matches hub adapter budgets). */
export function hubBusyReasonGraceMs(busyReason: string | null | undefined): number {
  const reason = (busyReason ?? '').trim();
  if (!reason) return 0;
  if (reason === 'ota_binary' || reason === 'ota_manifest') return 5 * 60 * 1000;
  if (reason === 'evo_prefetch') return 90 * 1000;
  if (reason === 'evo_congrats' || reason === 'voice_cdn') return 60 * 1000;
  return 90 * 1000;
}

/**
 * Offline silence timer must cover intentional HTTPS leases, not just heartbeat gaps.
 * Hub steady telemetry is ~25s; base offline window is ~90s (~3 missed beats).
 */
export function hubOfflineTimerDelayMs(opts: {
  baseOfflineMs: number;
  otaRemainingMs?: number;
  busyRemainingMs?: number;
}): number {
  const ota = Math.max(0, opts.otaRemainingMs ?? 0);
  const busy = Math.max(0, opts.busyRemainingMs ?? 0);
  return Math.max(opts.baseOfflineMs, ota, busy);
}

/**
 * Homescreen / standalone PWAs (esp. iOS) suspend JS and kill the MQTT WebSocket
 * while backgrounded. The offline silence timer must not fire mid-suspend.
 *
 * On foreground resume:
 * - If we have not heard from the hub for longer than the offline window, show
 *   connecting (re-check) instead of a stuck offline chip.
 * - Brief app switches keep the prior online/connecting state.
 * - A stale offline chip always clears to connecting so resume can re-probe.
 */
export function presenceOnForegroundResume(
  current: HubPresence,
  silentMs: number,
  offlineAfterMs: number
): HubPresence {
  if (silentMs >= offlineAfterMs) return 'connecting';
  if (current === 'offline') return 'connecting';
  return current;
}

/**
 * Wall-clock silence during OS suspension is not evidence the hub is down.
 * Only arm / fire the offline timer while the document is visible.
 */
export function shouldArmHubOfflineTimer(documentHidden: boolean): boolean {
  return !documentHidden;
}

/**
 * After the cloud broker socket comes back, a stale offline chip should not stick
 * until the next hub heartbeat — flip to connecting unless we already know online.
 */
export function presenceOnBrokerReconnect(current: HubPresence): HubPresence {
  return current === 'online' ? 'online' : 'connecting';
}

/**
 * window `focus` fires often while the document stays visible. Only the first
 * foreground after a real background suspend should rewrite presence / re-arm
 * the offline timer — otherwise the chip stays on Connecting forever.
 */
export function shouldHandleForegroundResume(opts: {
  resumePending: boolean;
  visibilityState: string;
}): boolean {
  if (opts.visibilityState === 'hidden') return false;
  return opts.resumePending;
}

/**
 * Presence chip must track the paired/selected hub, not any device on the shared
 * household tenant (hh-1). Unpaired discovery (no expected hub yet) still accepts
 * any hub heartbeat so onboarding can see "Online".
 *
 * When an expected hub is set, unattributed messages must not flip the chip —
 * otherwise a foreign hub on the same household keeps the PWA green while
 * quest sync to the real device times out / rejects.
 */
export function shouldCountHubPresence(opts: {
  expectedHubId: string | null | undefined;
  messageHubId: string | null | undefined;
}): boolean {
  const expected = (opts.expectedHubId ?? '').trim();
  if (!expected) return true;
  const message = (opts.messageHubId ?? '').trim();
  if (!message) return false;
  return message === expected;
}

/** Adopt a discovered hub id only when unpaired, or when it matches the expected device. */
export function shouldAdoptDiscoveredHubId(opts: {
  expectedHubId: string | null | undefined;
  incomingHubId: string | null | undefined;
}): boolean {
  const incoming = (opts.incomingHubId ?? '').trim();
  if (!incoming) return false;
  const expected = (opts.expectedHubId ?? '').trim();
  if (!expected) return true;
  return expected === incoming;
}
