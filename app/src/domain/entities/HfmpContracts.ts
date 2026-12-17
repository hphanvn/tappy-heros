/**
 * @file HfmpContracts.ts
 * @description HFMP wire types, dual-emit stamp, and intent builders.
 * Domain services call builders — they should not assemble mode/kind by hand.
 * @see docs/tech-design/mqtt_protocol_vnext.md
 */

/** Wire schema id — bump major only on breaking header changes. */
export const HFMP_SCHEMA = 'hfmp/1' as const;

/** Product modes only — pair | sync | ota | normal. */
export const HFMP_MODES = {
  PAIR: 'pair',
  SYNC: 'sync',
  OTA: 'ota',
  NORMAL: 'normal',
} as const;

export type HfmpMode = (typeof HFMP_MODES)[keyof typeof HFMP_MODES];

export const HFMP_KINDS = {
  CLAIM: 'claim',
  CLAIM_ACK: 'claim_ack',
  RELEASE: 'release',
  RELEASE_ACK: 'release_ack',
  SHOW_QR: 'show_qr',
  SHOW_QR_ACK: 'show_qr_ack',
  FACTORY_RESET: 'factory_reset',
  DESIRED: 'desired',
  DESIRED_ACK: 'desired_ack',
  WANT_DESIRED: 'want_desired',
  HANDSHAKE: 'handshake',
  HANDSHAKE_ACK: 'handshake_ack',
  OUTCOME: 'outcome',
  OUTCOME_ACK: 'outcome_ack',
  BAND_SCAN: 'band_scan',
  BAND_ASSIGN: 'band_assign',
  AUDIO: 'audio',
  POINTS_RECONCILE: 'points_reconcile',
  OTA_START: 'ota_start',
  OTA_ACK: 'ota_ack',
  OTA_PROGRESS: 'ota_progress',
  /** PWA → Hub: enable/disable remote Serial tee to Log page. */
  DIAG_SUBSCRIBE: 'diag_subscribe',
  /** Hub → PWA: batched debug lines (`body.lines`). */
  DIAG_LOG: 'diag_log',
  /** Dual-parent: arm co-parent invite nonce on Hub. */
  ARM_COPARENT_INVITE: 'arm_coparent_invite',
  /** Dual-parent: register Seat 1 co-parent onto Hub. */
  REGISTER_COPARENT: 'register_coparent',
  /** Dual-parent: live parent presence/editing summary for Hub top-left badge. */
  PARENT_PRESENCE: 'parent_presence',
  /** Dual-parent: ACK for invite / co-parent registration / Seat 2 QR. */
  INVITE_ACK: 'invite_ack',
  /** v2 Pair: primary syncs household seats onto hub. */
  SYNC_SEATS: 'sync_seats',
  SYNC_SEATS_ACK: 'sync_seats_ack',
} as const;

export type HfmpKind = (typeof HFMP_KINDS)[keyof typeof HFMP_KINDS];

export type HfmpIdentity = {
  id: string;
  hh?: string;
  hub?: string;
  cid?: string;
  ts?: number;
  /** ACK correlation → command id. */
  corr?: string;
  /** Config revision (mirrors config_version / applied). */
  rev?: number;
};

export type HfmpStampOpts = HfmpIdentity & {
  mode: HfmpMode;
  kind: HfmpKind;
};

/**
 * Low-level dual-emit stamp. Prefer intent builders below from call sites.
 * Keeps legacy action / request_id / config_version when already present.
 */
export function stampHfmpEnvelope<T extends Record<string, unknown>>(
  body: T,
  opts: HfmpStampOpts
): T & Record<string, unknown> {
  const ts = opts.ts ?? Math.floor(Date.now() / 1000);
  const out: Record<string, unknown> = {
    ...body,
    schema: HFMP_SCHEMA,
    v: 1,
    mode: opts.mode,
    kind: opts.kind,
    id: opts.id,
    ts,
  };
  if (opts.corr) out.corr = opts.corr;
  if (typeof opts.rev === 'number' && Number.isFinite(opts.rev)) {
    const rev = Math.floor(opts.rev);
    out.rev = rev;
    if (typeof out.config_version !== 'number') out.config_version = rev;
  }
  if (opts.hh) {
    out.hh = opts.hh;
    if (typeof out.household_id !== 'string') out.household_id = opts.hh;
  }
  if (opts.hub) {
    out.hub = opts.hub;
    if (typeof out.hub_id !== 'string') out.hub_id = opts.hub;
  }
  if (opts.cid) {
    out.cid = opts.cid;
    if (typeof out.client_id !== 'string') out.client_id = opts.cid;
  }
  if (typeof out.request_id !== 'string' || !out.request_id) {
    out.request_id = opts.corr || opts.id;
  }
  if (typeof out.timestamp !== 'number') out.timestamp = ts;
  return out as T & Record<string, unknown>;
}

export function isHfmpPayload(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  return (raw as Record<string, unknown>).schema === HFMP_SCHEMA;
}

/** Resolve revision from HFMP `rev` or legacy version fields. */
export function readHfmpRev(raw: Record<string, unknown>): number | undefined {
  for (const key of ['rev', 'applied_config_version', 'config_version', 'pwa_config_version'] as const) {
    const v = raw[key];
    if (typeof v === 'number' && Number.isFinite(v)) return Math.floor(v);
  }
  return undefined;
}

/** Resolve correlation / request id from HFMP or legacy fields. */
export function readHfmpCorrOrId(raw: Record<string, unknown>): string | undefined {
  for (const key of ['corr', 'request_id', 'id'] as const) {
    const v = raw[key];
    if (typeof v === 'string' && v) return v;
  }
  return undefined;
}

export function readHfmpHubId(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.hub_id === 'string') return raw.hub_id;
  if (typeof raw.hub === 'string') return raw.hub;
  return undefined;
}

export function readHfmpHouseholdId(raw: Record<string, unknown>): string | undefined {
  if (typeof raw.household_id === 'string') return raw.household_id;
  if (typeof raw.hh === 'string') return raw.hh;
  return undefined;
}

export function readHfmpTimestamp(raw: Record<string, unknown>): number | undefined {
  if (typeof raw.timestamp === 'number') return raw.timestamp;
  if (typeof raw.ts === 'number') return raw.ts;
  return undefined;
}

/** Preferred PWA → Hub topic (HFMP Phase 3). */
export function buildHubCmdTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/cmd`;
}

/** Preferred Hub → PWA topic (HFMP Phase 3). */
export function buildHubEvtTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/evt`;
}

// --- Intent builders (call sites use these; keeps mode/kind mapping in one place) ---

export type DesiredEnvelopeInput = {
  body: Record<string, unknown>;
  action: string;
  requestId: string;
  configVersion: number;
  expectAck: boolean;
  householdId: string;
  hubId: string;
  clientId: string;
  lockEpoch?: number;
  phoneName?: string;
};

/** PWA → Hub desired-state (household or bands channel). */
export function buildDesiredEnvelope(input: DesiredEnvelopeInput): Record<string, unknown> {
  const wall = phoneWallClockFields();
  return stampHfmpEnvelope(
    {
      tz_offset_minutes: wall.tz_offset_minutes,
      phone_local_epoch: wall.phone_local_epoch,
      ...input.body,
      action: input.action,
      config_version: input.configVersion,
      request_id: input.requestId,
      expect_ack: input.expectAck,
      client_id: input.clientId,
      ...(typeof input.lockEpoch === 'number' && Number.isFinite(input.lockEpoch) && input.lockEpoch > 0
        ? { lock_epoch: Math.floor(input.lockEpoch) }
        : {}),
      ...(input.phoneName && input.phoneName.trim()
        ? { phone_name: input.phoneName.trim() }
        : {}),
      timestamp: wall.timestamp,
    },
    {
      mode: HFMP_MODES.SYNC,
      kind: HFMP_KINDS.DESIRED,
      id: input.requestId,
      rev: input.configVersion,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts: wall.timestamp,
    }
  );
}

export type UnifiedDesiredSections = {
  /** Household roster/quests body (schema_version 3 children…). */
  household?: Record<string, unknown>;
  /** Band registry body (`bands` array + optional version). */
  bands?: Record<string, unknown>;
};

export type UnifiedDesiredEnvelopeInput = {
  sections: UnifiedDesiredSections;
  requestId: string;
  configVersion: number;
  expectAck: boolean;
  householdId: string;
  hubId: string;
  clientId: string;
  /** Optional content hash (hex) for short-circuit / ACK echo. */
  hash?: string;
  lockEpoch?: number;
  phoneName?: string;
};

/**
 * Phase 2: one desired message with optional household + bands sections.
 * Legacy hubs still see flat `children` / HOUSEHOLD_STATE_SYNC when household is present.
 * Bands-only unified messages use BAND_REGISTRY_SYNC action for older topic peers.
 */
export function buildUnifiedDesiredEnvelope(
  input: UnifiedDesiredEnvelopeInput
): Record<string, unknown> {
  const hasHousehold = Boolean(input.sections.household);
  const hasBands = Boolean(input.sections.bands);
  if (!hasHousehold && !hasBands) {
    throw new Error('Unified desired requires household and/or bands section');
  }

  const action = hasHousehold
    ? 'HOUSEHOLD_STATE_SYNC'
    : 'BAND_REGISTRY_SYNC';

  const body: Record<string, unknown> = {
    sections: {
      ...(hasHousehold ? { household: input.sections.household } : {}),
      ...(hasBands ? { bands: input.sections.bands } : {}),
    },
  };

  // Legacy flat mirrors — household apply still reads top-level children / tz.
  if (hasHousehold && input.sections.household) {
    const hh = input.sections.household;
    if (hh.children !== undefined) body.children = hh.children;
    if (hh.schema_version !== undefined) body.schema_version = hh.schema_version;
    if (hh.version !== undefined) body.version = hh.version;
    if (hh.weekend_boss !== undefined) body.weekend_boss = hh.weekend_boss;
    if (hh.tz_offset_minutes !== undefined) body.tz_offset_minutes = hh.tz_offset_minutes;
    if (hh.phone_local_epoch !== undefined) body.phone_local_epoch = hh.phone_local_epoch;
    if (hh.phone_name !== undefined) body.phone_name = hh.phone_name;
  }
  // Nested bands only (avoid top-level version clash with household schema version).

  const stamped = buildDesiredEnvelope({
    body,
    action,
    requestId: input.requestId,
    configVersion: input.configVersion,
    expectAck: input.expectAck,
    householdId: input.householdId,
    hubId: input.hubId,
    clientId: input.clientId,
    lockEpoch: input.lockEpoch,
    phoneName: input.phoneName,
  });
  if (input.hash) stamped.hash = input.hash;
  return stamped;
}

/** Stable JSON for content-hash (sorted object keys, no whitespace variance). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/** FNV-1a 32-bit hex — fast, no crypto dependency; enough for SSOT short-circuit. */
export function contentHashHex(value: unknown): string {
  const s = canonicalJson(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export type PairCommandInput = {
  action: string;
  requestId: string;
  householdId: string;
  hubId: string;
  clientId: string;
  extra?: Record<string, unknown>;
};

export function buildPairCommandEnvelope(
  input: PairCommandInput & {
    kind:
      | typeof HFMP_KINDS.CLAIM
      | typeof HFMP_KINDS.RELEASE
      | typeof HFMP_KINDS.SHOW_QR
      | typeof HFMP_KINDS.FACTORY_RESET
      | typeof HFMP_KINDS.SYNC_SEATS;
  }
): Record<string, unknown> {
  const ts = Math.floor(Date.now() / 1000);
  return stampHfmpEnvelope(
    {
      action: input.action,
      hub_id: input.hubId,
      household_id: input.householdId,
      client_id: input.clientId,
      request_id: input.requestId,
      timestamp: ts,
      ...(input.extra ?? {}),
    },
    {
      mode: HFMP_MODES.PAIR,
      kind: input.kind,
      id: input.requestId,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts,
    }
  );
}

export function buildOtaStartEnvelope(input: {
  requestId: string;
  householdId: string;
  hubId: string;
  clientId: string;
  url: string;
  action: string;
}): Record<string, unknown> {
  const ts = Math.floor(Date.now() / 1000);
  return stampHfmpEnvelope(
    {
      action: input.action,
      hub_id: input.hubId,
      household_id: input.householdId,
      client_id: input.clientId,
      request_id: input.requestId,
      url: input.url,
      expect_ack: true,
      timestamp: ts,
    },
    {
      mode: HFMP_MODES.OTA,
      kind: HFMP_KINDS.OTA_START,
      id: input.requestId,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts,
    }
  );
}

/** Minutes east of UTC + civil-local epoch for hub glass clock (matches phone HH:MM). */
export function phoneWallClockFields(nowMs: number = Date.now()): {
  tz_offset_minutes: number;
  phone_local_epoch: number;
  timestamp: number;
} {
  const timestamp = Math.floor(nowMs / 1000);
  const tzOffsetMinutes = -new Date(nowMs).getTimezoneOffset();
  return {
    tz_offset_minutes: tzOffsetMinutes,
    // Civil local time encoded as a unix-like value (UTC + east offset) for tz=0 display.
    phone_local_epoch: timestamp + tzOffsetMinutes * 60,
    timestamp,
  };
}

export function buildHandshakeRequestEnvelope(input: {
  requestId: string;
  pwaConfigVersion: number;
  householdId?: string;
  clientId?: string;
  phoneName?: string;
  lastReceivedRecordId?: number;
  afterRecordId?: number;
}): Record<string, unknown> {
  const wall = phoneWallClockFields();
  return stampHfmpEnvelope(
    {
      action: 'SYNC_HANDSHAKE_REQUEST',
      request_id: input.requestId,
      household_id: input.householdId,
      client_id: input.clientId,
      ...(input.phoneName ? { phone_name: input.phoneName } : {}),
      pwa_config_version: input.pwaConfigVersion,
      last_received_record_id: input.lastReceivedRecordId ?? 0,
      ...(input.afterRecordId && input.afterRecordId > 0
        ? { after_record_id: input.afterRecordId }
        : {}),
      timestamp: wall.timestamp,
      tz_offset_minutes: wall.tz_offset_minutes,
      phone_local_epoch: wall.phone_local_epoch,
    },
    {
      mode: HFMP_MODES.SYNC,
      kind: HFMP_KINDS.HANDSHAKE,
      id: input.requestId,
      rev: input.pwaConfigVersion,
      hh: input.householdId,
      cid: input.clientId,
      ts: wall.timestamp,
    }
  );
}

export function buildOutcomeAckEnvelope(input: {
  recordId: number;
  eventId?: string;
  clientId?: string;
  ok?: boolean;
  timestamp?: number;
}): Record<string, unknown> {
  const ts = input.timestamp ?? Math.floor(Date.now() / 1000);
  const id = `qack_${input.recordId}_${ts}`;
  return stampHfmpEnvelope(
    {
      action: 'QUEST_OUTCOME_ACK',
      record_id: input.recordId,
      event_id: input.eventId,
      client_id: input.clientId,
      ok: input.ok !== false,
      timestamp: ts,
    },
    {
      mode: HFMP_MODES.NORMAL,
      kind: HFMP_KINDS.OUTCOME_ACK,
      id,
      cid: input.clientId,
      ts,
    }
  );
}

export function buildDiagSubscribeEnvelope(input: {
  requestId: string;
  householdId: string;
  hubId: string;
  clientId: string;
  enabled: boolean;
  /** Stream TTL on hub; refreshed by each enable. Default 300s. */
  ttlSec?: number;
}): Record<string, unknown> {
  const ts = Math.floor(Date.now() / 1000);
  return stampHfmpEnvelope(
    {
      action: 'DIAG_LOG_SUBSCRIBE',
      hub_id: input.hubId,
      household_id: input.householdId,
      client_id: input.clientId,
      request_id: input.requestId,
      enabled: input.enabled,
      ttl_sec: input.ttlSec ?? 300,
      timestamp: ts,
    },
    {
      mode: HFMP_MODES.NORMAL,
      kind: HFMP_KINDS.DIAG_SUBSCRIBE,
      id: input.requestId,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts,
    }
  );
}

/** Parse hub → PWA `diag_log` batch (HFMP or legacy action). */
export function parseDiagLogEvent(raw: unknown): { lines: string[] } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const kind = typeof obj.kind === 'string' ? obj.kind : '';
  const action = typeof obj.action === 'string' ? obj.action : '';
  if (kind !== HFMP_KINDS.DIAG_LOG && action !== 'DIAG_LOG') return null;
  const linesRaw = obj.lines;
  if (!Array.isArray(linesRaw)) return null;
  const lines = linesRaw
    .filter((l): l is string => typeof l === 'string')
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 0 ? { lines } : null;
}

export function buildParentPresenceTopic(
  householdId: string,
  hubId: string,
  seat: 0 | 1
): string {
  return `households/${householdId}/hubs/${hubId}/parents/${seat}/presence`;
}

export function buildParentPresenceSummaryEnvelope(input: {
  requestId: string;
  householdId: string;
  hubId: string;
  clientId: string;
  seats: Array<{ s: 0 | 1; n: string; on: boolean; ed: boolean }>;
}): Record<string, unknown> {
  const ts = Math.floor(Date.now() / 1000);
  const compactSeats = input.seats.slice(0, 2).map((seat) => ({
    s: seat.s,
    n: String(seat.n || (seat.s === 0 ? 'Parent 1' : 'Parent 2')).slice(0, 32),
    on: Boolean(seat.on),
    ed: Boolean(seat.on && seat.ed),
  }));
  return stampHfmpEnvelope(
    {
      action: 'PARENT_PRESENCE',
      hub_id: input.hubId,
      household_id: input.householdId,
      client_id: input.clientId,
      request_id: input.requestId,
      seats: compactSeats,
      timestamp: ts,
    },
    {
      mode: HFMP_MODES.NORMAL,
      kind: HFMP_KINDS.PARENT_PRESENCE,
      id: input.requestId,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts,
    }
  );
}

export function buildArmCoparentInviteEnvelope(input: {
  requestId: string;
  householdId: string;
  hubId: string;
  clientId: string;
  inviteNonce: string;
  ttlSec?: number;
}): Record<string, unknown> {
  const ts = Math.floor(Date.now() / 1000);
  return stampHfmpEnvelope(
    {
      action: 'ARM_COPARENT_INVITE',
      hub_id: input.hubId,
      household_id: input.householdId,
      client_id: input.clientId,
      request_id: input.requestId,
      invite_nonce: input.inviteNonce,
      ttl_sec: input.ttlSec ?? 600,
      timestamp: ts,
    },
    {
      mode: HFMP_MODES.PAIR,
      kind: HFMP_KINDS.ARM_COPARENT_INVITE,
      id: input.requestId,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts,
    }
  );
}

export function buildRegisterCoparentEnvelope(input: {
  requestId: string;
  householdId: string;
  hubId: string;
  clientId: string;
  coParentClientId: string;
  coParentName: string;
}): Record<string, unknown> {
  const ts = Math.floor(Date.now() / 1000);
  return stampHfmpEnvelope(
    {
      action: 'REGISTER_COPARENT',
      hub_id: input.hubId,
      household_id: input.householdId,
      client_id: input.clientId,
      request_id: input.requestId,
      coparent_cid: input.coParentClientId,
      coparent_name: input.coParentName.slice(0, 32),
      timestamp: ts,
    },
    {
      mode: HFMP_MODES.PAIR,
      kind: HFMP_KINDS.REGISTER_COPARENT,
      id: input.requestId,
      hh: input.householdId,
      hub: input.hubId,
      cid: input.clientId,
      ts,
    }
  );
}
