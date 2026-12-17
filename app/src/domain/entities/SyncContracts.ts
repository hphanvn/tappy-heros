/**
 * @file SyncContracts.ts
 * @description Desired-state / reported-state wire contracts (PWA ↔ Hub).
 * @see docs/tech-design/sync_desired_reported_architecture.md
 * @see docs/tech-design/mqtt_protocol_vnext.md (HFMP dual-emit)
 */

import {
  HFMP_KINDS,
  buildHandshakeRequestEnvelope,
  buildOutcomeAckEnvelope,
  readHfmpCorrOrId,
  readHfmpHouseholdId,
  readHfmpHubId,
  readHfmpRev,
  readHfmpTimestamp,
} from './HfmpContracts.js';
import { getPhoneName } from './DeviceIdentity.js';
import { parseHubTelemetryFirmwareVersion } from './HubFirmwareUpdate.js';

export type SyncChannel = 'household' | 'bands' | 'unified';

export const SYNC_ACTIONS = {
  HOUSEHOLD_STATE_SYNC: 'HOUSEHOLD_STATE_SYNC',
  HOUSEHOLD_STATE_SYNC_ACK: 'HOUSEHOLD_STATE_SYNC_ACK',
  BAND_REGISTRY_SYNC: 'BAND_REGISTRY_SYNC',
  BAND_REGISTRY_SYNC_ACK: 'BAND_REGISTRY_SYNC_ACK',
  SYNC_REQUEST: 'SYNC_REQUEST',
  /** PWA → Hub: confirm a tasks/inbound quest outcome was ingested (clears hub NVS outbox). */
  QUEST_OUTCOME_ACK: 'QUEST_OUTCOME_ACK',
  /** PWA → Hub: anti-entropy handshake request when opening app or reconnecting. */
  SYNC_HANDSHAKE_REQUEST: 'SYNC_HANDSHAKE_REQUEST',
  /** Hub → PWA: anti-entropy handshake response with pending unsynced records. */
  SYNC_HANDSHAKE_RESPONSE: 'SYNC_HANDSHAKE_RESPONSE',
} as const;

export interface QuestOutcomeAckPayload {
  action: typeof SYNC_ACTIONS.QUEST_OUTCOME_ACK;
  record_id: number;
  event_id?: string;
  client_id?: string;
  ok: boolean;
  timestamp?: number;
  /** HFMP Phase 1 dual-emit fields (optional for legacy readers). */
  schema?: string;
  mode?: string;
  kind?: string;
  id?: string;
  [key: string]: unknown;
}

export interface SyncAckPayload {
  action: typeof SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK | typeof SYNC_ACTIONS.BAND_REGISTRY_SYNC_ACK;
  request_id: string;
  hub_id?: string;
  household_id?: string;
  applied_config_version?: number;
  applied_lock_epoch?: number;
  firmware_version?: string;
  ok: boolean;
  reason?: string;
  timestamp?: number;
}

export interface SyncRequestPayload {
  action: typeof SYNC_ACTIONS.SYNC_REQUEST;
  hub_id?: string;
  household_id?: string;
  applied_config_version?: number;
  applied_lock_epoch?: number;
  firmware_version?: string;
  /** Hub has no in-RAM household snapshot this boot — always push even if versions match. */
  needs_snapshot?: boolean;
  timestamp?: number;
}

export interface SyncOutboxRecord {
  idempotencyKey: string;
  channel: SyncChannel;
  configVersion: number;
  topic: string;
  payloadJson: string;
  createdAt: number;
  attempts: number;
  lastError?: string;
}

export function buildTasksOutboundTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/tasks/outbound`;
}

export function buildTasksInboundTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/tasks/inbound`;
}

export function buildBandsSyncTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/bands/sync`;
}

/**
 * Extract hub id from `households/{hh}/hubs/{hubId}/…` topics (telemetry, inbound, setup).
 */
export function hubIdFromHouseholdTopic(topic: string): string | null {
  const match = /^households\/[^/]+\/hubs\/([^/]+)\//.exec(topic);
  const id = match?.[1]?.trim();
  return id || null;
}

export function newSyncRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function parseSyncAck(raw: unknown): SyncAckPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action = obj.action;
  const kind = obj.kind;
  const isDesiredAck =
    action === SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK ||
    action === SYNC_ACTIONS.BAND_REGISTRY_SYNC_ACK ||
    action === 'CHILD_PROFILE_SYNC_ACK' ||
    kind === HFMP_KINDS.DESIRED_ACK;
  if (!isDesiredAck) return null;
  const requestId = readHfmpCorrOrId(obj) ?? null;
  if (!requestId) return null;
  return {
    action:
      action === SYNC_ACTIONS.BAND_REGISTRY_SYNC_ACK
        ? SYNC_ACTIONS.BAND_REGISTRY_SYNC_ACK
        : SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
    request_id: requestId,
    hub_id: readHfmpHubId(obj),
    household_id: readHfmpHouseholdId(obj),
    applied_config_version: readHfmpRev(obj),
    applied_lock_epoch:
      typeof obj.applied_lock_epoch === 'number' && Number.isFinite(obj.applied_lock_epoch)
        ? Math.floor(obj.applied_lock_epoch)
        : undefined,
    firmware_version: parseHubTelemetryFirmwareVersion(obj) ?? undefined,
    ok: obj.ok !== false,
    reason: typeof obj.reason === 'string' ? obj.reason : undefined,
    timestamp: readHfmpTimestamp(obj),
  };
}

export function parseSyncRequest(raw: unknown): SyncRequestPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.action !== SYNC_ACTIONS.SYNC_REQUEST && obj.kind !== HFMP_KINDS.WANT_DESIRED) {
    return null;
  }
  return {
    action: SYNC_ACTIONS.SYNC_REQUEST,
    hub_id: readHfmpHubId(obj),
    household_id: readHfmpHouseholdId(obj),
    applied_config_version: readHfmpRev(obj) ?? 0,
    applied_lock_epoch:
      typeof obj.applied_lock_epoch === 'number' && Number.isFinite(obj.applied_lock_epoch)
        ? Math.floor(obj.applied_lock_epoch)
        : undefined,
    firmware_version: parseHubTelemetryFirmwareVersion(obj) ?? undefined,
    needs_snapshot: obj.needs_snapshot === true || obj.need_snapshot === true,
    timestamp: readHfmpTimestamp(obj),
  };
}

/** Build QUEST_OUTCOME_ACK for hub NVS outbox clearance after inbound ingest. */
export function buildQuestOutcomeAck(opts: {
  recordId: number;
  eventId?: string;
  clientId?: string;
  ok?: boolean;
  timestamp?: number;
}): QuestOutcomeAckPayload {
  return buildOutcomeAckEnvelope(opts) as QuestOutcomeAckPayload;
}

export interface CompletedTaskRecordWire {
  record_id: number;
  child_id: string;
  task_id: string;
  nfc_uid?: string;
  points_awarded: number;
  timestamp: number;
  outcome?: string;
  status?: string;
  current_points_after?: number;
  /** Same id the hub uses on the live QUEST_OUTCOME publish (newer hubs). */
  event_id?: string;
}

export interface SyncHandshakeRequestPayload {
  action: typeof SYNC_ACTIONS.SYNC_HANDSHAKE_REQUEST;
  request_id: string;
  household_id?: string;
  client_id?: string;
  pwa_config_version: number;
  last_received_record_id?: number;
  timestamp?: number;
  /** HFMP Phase 1 dual-emit fields (optional for legacy readers). */
  schema?: string;
  mode?: string;
  kind?: string;
  id?: string;
  rev?: number;
  [key: string]: unknown;
}

export interface SyncHandshakeResponsePayload {
  action: typeof SYNC_ACTIONS.SYNC_HANDSHAKE_RESPONSE;
  request_id: string;
  hub_id?: string;
  household_id?: string;
  applied_config_version: number;
  applied_lock_epoch?: number;
  firmware_version?: string;
  latest_record_id: number;
  pending_records: CompletedTaskRecordWire[];
  /** Hub had more unsynced records than fit in this reply. */
  more?: boolean;
  /** Pass back as `after_record_id` to fetch the next page. */
  next_after_record_id?: number;
  timestamp?: number;
  ok?: boolean;
  paired?: boolean;
  reason?: string;
}

export function buildSyncHandshakeRequest(opts: {
  pwaConfigVersion: number;
  householdId?: string;
  clientId?: string;
  phoneName?: string;
  lastReceivedRecordId?: number;
  /** Page cursor from a previous reply's `next_after_record_id`. */
  afterRecordId?: number;
  requestId?: string;
}): SyncHandshakeRequestPayload {
  const requestId = opts.requestId ?? newSyncRequestId();
  return buildHandshakeRequestEnvelope({
    requestId,
    pwaConfigVersion: opts.pwaConfigVersion,
    householdId: opts.householdId,
    clientId: opts.clientId,
    phoneName: opts.phoneName ?? getPhoneName(),
    lastReceivedRecordId: opts.lastReceivedRecordId,
    afterRecordId: opts.afterRecordId,
  }) as SyncHandshakeRequestPayload;
}

export function parseSyncHandshakeResponse(raw: unknown): SyncHandshakeResponsePayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    obj.action !== SYNC_ACTIONS.SYNC_HANDSHAKE_RESPONSE &&
    obj.kind !== HFMP_KINDS.HANDSHAKE_ACK
  ) {
    return null;
  }
  const requestId = readHfmpCorrOrId(obj) ?? '';
  const pendingRaw = Array.isArray(obj.pending_records)
    ? obj.pending_records
    : Array.isArray(obj.pending)
      ? obj.pending
      : [];
  const pendingRecords: CompletedTaskRecordWire[] = [];

  for (const item of pendingRaw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const recId = typeof r.record_id === 'number' ? r.record_id : Number(r.record_id);
    if (!Number.isFinite(recId) || recId <= 0) continue;
    pendingRecords.push({
      record_id: recId,
      child_id: typeof r.child_id === 'string' ? r.child_id : '',
      task_id: typeof r.task_id === 'string' ? r.task_id : (typeof r.quest_id === 'string' ? r.quest_id : ''),
      nfc_uid: typeof r.nfc_uid === 'string' ? r.nfc_uid : undefined,
      points_awarded: typeof r.points_awarded === 'number' ? r.points_awarded : 50,
      timestamp: typeof r.timestamp === 'number' ? r.timestamp : Math.floor(Date.now() / 1000),
      outcome: typeof r.outcome === 'string' ? r.outcome : undefined,
      status: typeof r.status === 'string' ? r.status : undefined,
      ...(typeof r.event_id === 'string' && r.event_id ? { event_id: r.event_id } : {}),
    });
  }

  return {
    action: SYNC_ACTIONS.SYNC_HANDSHAKE_RESPONSE,
    request_id: requestId,
    hub_id: readHfmpHubId(obj),
    household_id: readHfmpHouseholdId(obj),
    applied_config_version: readHfmpRev(obj) ?? 0,
    applied_lock_epoch:
      typeof obj.applied_lock_epoch === 'number' && Number.isFinite(obj.applied_lock_epoch)
        ? Math.floor(obj.applied_lock_epoch)
        : undefined,
    firmware_version: parseHubTelemetryFirmwareVersion(obj) ?? undefined,
    latest_record_id: typeof obj.latest_record_id === 'number' ? obj.latest_record_id : 0,
    pending_records: pendingRecords,
    ...(obj.more === true ? { more: true } : {}),
    ...(typeof obj.next_after_record_id === 'number' && obj.next_after_record_id > 0
      ? { next_after_record_id: obj.next_after_record_id }
      : {}),
    timestamp: readHfmpTimestamp(obj),
    ok: typeof obj.ok === 'boolean' ? obj.ok : undefined,
    paired: typeof obj.paired === 'boolean' ? obj.paired : undefined,
    reason: typeof obj.reason === 'string' ? obj.reason : undefined,
  };
}
