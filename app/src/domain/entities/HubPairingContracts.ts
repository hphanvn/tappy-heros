/**
 * @file HubPairingContracts.ts
 * @description Exclusive one-phone-per-hub claim / release MQTT contracts + Pair QR deep links.
 * @see docs/tech-design/mqtt_protocol_vnext.md (HFMP dual-emit)
 */

import {
  HFMP_KINDS,
  buildOtaStartEnvelope,
  buildPairCommandEnvelope,
  phoneWallClockFields,
  readHfmpCorrOrId,
  readHfmpHouseholdId,
  readHfmpHubId,
  readHfmpTimestamp,
} from './HfmpContracts.js';
import {
  COMPANION_WIPED_AT_STORAGE_KEY,
  writeLocalCompanionWipedAt,
} from '../services/CompanionCrossSync.js';
import {
  broadcastWipeAndClose,
  closeRegisteredIndexedDbs,
  wipePreservingNonPiiLocalStorage,
} from '../services/PwaCleanRoomWipe.js';
import {
  computeClaimProof,
  computeCommandSig,
  computeRevocationSig,
} from './PairingCrypto.js';
import { getPhoneName } from './DeviceIdentity.js';
import { parseHubTelemetryFirmwareVersion } from './HubFirmwareUpdate.js';

export const DEVICE_CLIENT_ID_STORAGE_KEY = 'tappyheroes.clientId';
export const PAIRED_HUB_ID_STORAGE_KEY = 'tappyheroes.pairedHubId';
export const LOCAL_PAIR_EPOCH_STORAGE_KEY = 'tappyheroes.pairEpoch';
export const PENDING_CLAIM_NONCE_STORAGE_KEY = 'tappyheroes.pending_claim_nonce';
/** Set before reload when live IndexedDB connections may block deleteDatabase. */
export const PENDING_LOCAL_WIPE_STORAGE_KEY = 'tappyheroes.pendingLocalWipe';
/** Query flag mirrored into the reload URL — survives initScripts that clear localStorage. */
export const PENDING_LOCAL_WIPE_QUERY_PARAM = 'local_wipe';

export const HUB_PAIRING_ACTIONS = {
  HUB_CLAIM: 'HUB_CLAIM',
  HUB_CLAIM_ACK: 'HUB_CLAIM_ACK',
  HUB_RELEASE: 'HUB_RELEASE',
  HUB_RELEASE_ACK: 'HUB_RELEASE_ACK',
  FIRMWARE_UPDATE: 'FIRMWARE_UPDATE',
  FIRMWARE_UPDATE_ACK: 'FIRMWARE_UPDATE_ACK',
  OTA_PROGRESS: 'OTA_PROGRESS',
} as const;

/** Default CDN manifest used by one-tap parent OTA (no USB). */
/** Public CDN URL — hub HTTPS-GETs this (no CORS). Keep as the MQTT OTA payload. */
export const CDN_OTA_MANIFEST_URL = 'https://cdn.kiddoji.com/ota/manifest.json';

/**
 * Same-origin proxy used by the PWA browser check (More → Check Hub Software).
 * R2 custom domain lacks Access-Control-Allow-Origin; cross-origin fetch fails even
 * when the phone has internet. Hub downloads still use {@link CDN_OTA_MANIFEST_URL}.
 */
export const BROWSER_OTA_MANIFEST_URL = '/api/ota/manifest';

export const DEFAULT_OTA_MANIFEST_URL =
  (typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_OTA_MANIFEST_URL === 'string' &&
    import.meta.env.VITE_OTA_MANIFEST_URL.trim()) ||
  CDN_OTA_MANIFEST_URL;

/** Manifest URL for browser-side CDN checks (proxy unless VITE override). */
export function browserOtaManifestUrl(): string {
  if (
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_OTA_MANIFEST_URL === 'string' &&
    import.meta.env.VITE_OTA_MANIFEST_URL.trim()
  ) {
    return import.meta.env.VITE_OTA_MANIFEST_URL.trim();
  }
  return BROWSER_OTA_MANIFEST_URL;
}

export interface HubPairingAckPayload {
  action:
    | typeof HUB_PAIRING_ACTIONS.HUB_CLAIM_ACK
    | typeof HUB_PAIRING_ACTIONS.HUB_RELEASE_ACK
    | typeof HUB_PAIRING_ACTIONS.FIRMWARE_UPDATE_ACK
    | 'SYNC_SEATS_ACK'
    | 'FACTORY_RESET_ACK';
  request_id: string;
  hub_id?: string;
  household_id?: string;
  firmware_version?: string;
  ok: boolean;
  reason?: string;
  pair_epoch?: string;
  attestation?: string;
  seat_rev?: number;
  timestamp?: number;
}

export type HubSetupDeepLink = {
  hubId: string;
  nonce: string;
  pairEpoch?: string;
  pairSecret?: string;
  clientId?: string;
  paired?: boolean;
  mode?: 'primary' | 'coparent';
  householdGen?: number;
};

export const DO_SESSION_STORAGE_KEY = 'tappyheroes.doSession';

export interface PersistedDoSession {
  hubId: string;
  householdId: string;
  parentId: string;
  seat: 0 | 1;
  authToken: string;
  householdGen: number;
  displayName: string;
  pairEpoch?: string;
  hubCmdKey?: string;
}

export function readDoSession(): PersistedDoSession | null {
  try {
    const raw = localStorage.getItem(DO_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.hubId !== 'string' ||
      typeof parsed.parentId !== 'string' ||
      typeof parsed.authToken !== 'string' ||
      (parsed.seat !== 0 && parsed.seat !== 1)
    ) {
      return null;
    }
    return {
      hubId: parsed.hubId.trim().toUpperCase(),
      householdId: typeof parsed.householdId === 'string' ? parsed.householdId : 'hh-1',
      parentId: parsed.parentId,
      seat: parsed.seat,
      authToken: parsed.authToken,
      householdGen: typeof parsed.householdGen === 'number' ? parsed.householdGen : 1,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : 'Parent',
      ...(typeof parsed.pairEpoch === 'string' && parsed.pairEpoch ? { pairEpoch: parsed.pairEpoch } : {}),
      ...(typeof parsed.hubCmdKey === 'string' && parsed.hubCmdKey ? { hubCmdKey: parsed.hubCmdKey } : {}),
    };
  } catch {
    return null;
  }
}

export function writeDoSession(session: PersistedDoSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(DO_SESSION_STORAGE_KEY);
      return;
    }
    localStorage.setItem(DO_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* ignore */
  }
}

export function clearDoSession(): void {
  writeDoSession(null);
}

export function buildHubAdminTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/admin`;
}

export function buildHubPairingTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/pairing`;
}

export function buildHubRevocationTopic(householdId: string, hubId: string): string {
  return `households/${householdId}/hubs/${hubId}/revocation`;
}

export function isPairEpochRevoked(opts: {
  localPairEpoch?: string | null;
  hubPairEpoch?: string | null;
  hubPaired?: boolean;
}): boolean {
  const localEp = (opts.localPairEpoch || '').trim();
  const hubEp = (opts.hubPairEpoch || '').trim();
  if (opts.hubPaired === false && hubEp) return true;
  if (localEp && hubEp && localEp !== hubEp) return true;
  return false;
}

export interface HubPairingStatusPayload {
  action: 'HUB_PAIRING_STATUS';
  state?: 'paired' | 'unpaired';
  hubId: string;
  householdId: string;
  ownerClientId: string;
  paired: boolean;
  phoneName?: string;
  coParentClientId?: string;
  coParentPhoneName?: string;
  pairEpoch?: string;
  claimVerifier?: string;
  seat0Hash?: string;
  seatRev?: number;
  seatCount?: number;
  householdGen?: number;
  appliedLockEpoch?: number;
  ts?: number;
}

export function parseHubPairingStatus(raw: unknown): HubPairingStatusPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action = typeof obj.action === 'string' ? obj.action : '';
  const type = typeof obj.type === 'string' ? obj.type : '';
  if (action !== 'HUB_PAIRING_STATUS' && type !== 'PAIRING_STATE') return null;
  const hubId = typeof obj.hub_id === 'string' ? obj.hub_id.trim() : '';
  const householdId = typeof obj.household_id === 'string' ? obj.household_id.trim() : '';
  const ownerClientId = typeof obj.owner_client_id === 'string' ? obj.owner_client_id.trim() : '';
  const state = obj.state === 'paired' || obj.state === 'unpaired' ? obj.state : undefined;
  const paired = typeof obj.paired === 'boolean' ? obj.paired : state === 'paired';
  const phoneName = typeof obj.phone_name === 'string' ? obj.phone_name.trim() : undefined;
  const coParentClientId =
    typeof obj.coparent_client_id === 'string' ? obj.coparent_client_id.trim() : undefined;
  const coParentPhoneName =
    typeof obj.coparent_phone_name === 'string' ? obj.coparent_phone_name.trim() : undefined;
  const pairEpoch = typeof obj.pair_epoch === 'string' ? obj.pair_epoch.trim() : undefined;
  const claimVerifier =
    typeof obj.claim_verifier === 'string' ? obj.claim_verifier.trim() : undefined;
  const seat0Hash = typeof obj.seat0_hash === 'string' ? obj.seat0_hash.trim() : undefined;
  const seatRev = typeof obj.seat_rev === 'number' ? obj.seat_rev : undefined;
  const seatCount = typeof obj.seat_count === 'number' ? obj.seat_count : undefined;
  const householdGen = typeof obj.household_gen === 'number' ? obj.household_gen : undefined;
  const appliedLockEpoch =
    typeof obj.applied_lock_epoch === 'number' ? obj.applied_lock_epoch : undefined;
  const ts = typeof obj.ts === 'number' ? obj.ts : undefined;
  return {
    action: 'HUB_PAIRING_STATUS',
    state,
    hubId,
    householdId,
    ownerClientId,
    paired,
    phoneName,
    coParentClientId,
    coParentPhoneName,
    pairEpoch,
    claimVerifier,
    seat0Hash,
    seatRev,
    seatCount,
    householdGen,
    appliedLockEpoch,
    ts,
  };
}

export function shouldRevokeLocalPairing(opts: {
  currentPairedHubId: string | null;
  incomingHubId: string;
  ownerClientId: string;
  coParentClientId?: string;
  paired: boolean;
  myClientId: string;
}): boolean {
  const current = (opts.currentPairedHubId || '').trim();
  const incoming = (opts.incomingHubId || '').trim();
  if (!current || !incoming) return false;
  if (current.toLowerCase() !== incoming.toLowerCase()) return false;
  if (!opts.paired) return true;
  if (opts.myClientId && opts.ownerClientId && opts.ownerClientId === opts.myClientId) return false;
  if (opts.myClientId && opts.coParentClientId && opts.coParentClientId === opts.myClientId) {
    return false;
  }
  if (opts.ownerClientId && opts.ownerClientId !== opts.myClientId) return true;
  return false;
}

/** Session fallback when localStorage is unavailable (private mode / quota). */
let memoryDeviceClientId: string | null = null;

/** Clears in-memory client id (unit tests only). */
export function resetDeviceClientIdForTests(): void {
  memoryDeviceClientId = null;
}

/**
 * Adopt an authoritative client_id from another companion surface (Browser <-> Home Screen PWA)
 * so both surfaces share exclusive hub ownership seamlessly.
 */
export function setDeviceClientId(clientId: string): void {
  const trimmed = clientId.trim();
  if (trimmed.length < 8) return;
  memoryDeviceClientId = trimmed;
  try {
    localStorage.setItem(DEVICE_CLIENT_ID_STORAGE_KEY, trimmed);
  } catch {
    /* keep memoryDeviceClientId for session */
  }
}

/**
 * Stable PWA pairing identity for exclusive hub ownership.
 * This is NOT hardware/device identity — a reinstall, storage clear, different
 * origin (http vs https), browser profile, or private mode without persistence
 * yields a NEW client_id and looks like a second phone to the hub.
 */
export function getOrCreateDeviceClientId(): string {
  if (memoryDeviceClientId && memoryDeviceClientId.length >= 8) {
    return memoryDeviceClientId;
  }
  try {
    const existing = localStorage.getItem(DEVICE_CLIENT_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) {
      memoryDeviceClientId = existing;
      return existing;
    }
  } catch {
    /* private mode */
  }
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `pwa_${crypto.randomUUID()}`
      : `pwa_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  memoryDeviceClientId = id;
  try {
    localStorage.setItem(DEVICE_CLIENT_ID_STORAGE_KEY, id);
  } catch {
    /* keep memoryDeviceClientId so claim + sync use the same id this session */
  }
  return id;
}

export function getPairedHubId(): string | null {
  try {
    return localStorage.getItem(PAIRED_HUB_ID_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setPairedHubId(hubId: string | null): void {
  try {
    if (!hubId) localStorage.removeItem(PAIRED_HUB_ID_STORAGE_KEY);
    else localStorage.setItem(PAIRED_HUB_ID_STORAGE_KEY, hubId);
  } catch {
    /* ignore */
  }
}

export function rememberPendingClaimNonce(nonce: string): void {
  const trimmed = nonce.trim();
  try {
    if (!trimmed) localStorage.removeItem(PENDING_CLAIM_NONCE_STORAGE_KEY);
    else localStorage.setItem(PENDING_CLAIM_NONCE_STORAGE_KEY, trimmed);
  } catch {
    /* ignore */
  }
}

export function readPendingClaimNonce(): string {
  try {
    return localStorage.getItem(PENDING_CLAIM_NONCE_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function clearPendingClaimNonce(): void {
  try {
    localStorage.removeItem(PENDING_CLAIM_NONCE_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Parse pairing deep links:
 * - v2 fragment: /pair#h=<HUB>&e=<EPOCH>&s=<SECRET>
 * - v2 coparent fragment: /join#h=<HUB>&e=<EPOCH>&i=<INVITE>
 * - legacy query/hash: /setup?hub_id=&nonce= or #/setup?hub_id=&token=
 */
export function parseHubSetupDeepLink(search: string, hash = ''): HubSetupDeepLink | null {
  const fromQuery = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  let hubId = (fromQuery.get('hub_id') || fromQuery.get('hubId') || fromQuery.get('h') || '')
    .trim()
    .toUpperCase();
  let nonce = (fromQuery.get('nonce') || fromQuery.get('token') || fromQuery.get('i') || '').trim();
  let pairEpoch = (fromQuery.get('pair_epoch') || fromQuery.get('e') || '').trim();
  let pairSecret = (fromQuery.get('pair_secret') || fromQuery.get('s') || '').trim();
  let clientId = (fromQuery.get('client_id') || fromQuery.get('clientId') || '').trim();
  let pairedRaw = (fromQuery.get('paired') || '').trim();
  let modeRaw = (fromQuery.get('mode') || '').trim().toLowerCase();
  let hhGenRaw = (fromQuery.get('hh_gen') || fromQuery.get('household_gen') || '').trim();

  let hashParamsStr = '';
  if (hash.includes('?')) {
    hashParamsStr = hash.slice(hash.indexOf('?') + 1);
  } else if (hash) {
    const cleanHash = hash.startsWith('#') ? hash.slice(1) : hash;
    if (cleanHash.includes('h=') || cleanHash.includes('hub_id=') || cleanHash.includes('hubId=')) {
      hashParamsStr = cleanHash.startsWith('/') ? cleanHash.replace(/^\/[^&]*/, '').replace(/^&/, '') : cleanHash;
    }
  }

  if (hashParamsStr) {
    const fromHash = new URLSearchParams(hashParamsStr);
    if (!hubId) {
      hubId = (fromHash.get('hub_id') || fromHash.get('hubId') || fromHash.get('h') || '')
        .trim()
        .toUpperCase();
    }
    const hashInvite = (fromHash.get('i') || '').trim();
    if (!nonce) {
      nonce = (fromHash.get('nonce') || fromHash.get('token') || hashInvite || '').trim();
    }
    if (!pairEpoch) {
      pairEpoch = (fromHash.get('pair_epoch') || fromHash.get('e') || '').trim();
    }
    if (!pairSecret) {
      pairSecret = (fromHash.get('pair_secret') || fromHash.get('s') || '').trim();
    }
    if (!clientId) {
      clientId = (fromHash.get('client_id') || fromHash.get('clientId') || '').trim();
    }
    if (!pairedRaw) {
      pairedRaw = (fromHash.get('paired') || '').trim();
    }
    if (!modeRaw) {
      modeRaw = (fromHash.get('mode') || (hashInvite ? 'coparent' : '')).trim().toLowerCase();
    }
    if (!hhGenRaw) {
      hhGenRaw = (fromHash.get('hh_gen') || fromHash.get('household_gen') || '').trim();
    }
  }

  if (!hubId && !nonce && !pairSecret) return null;
  if (!hubId) return null;
  const result: HubSetupDeepLink = { hubId, nonce };
  if (pairEpoch) result.pairEpoch = pairEpoch;
  if (pairSecret) result.pairSecret = pairSecret;
  if (clientId && clientId.length >= 8) {
    result.clientId = clientId;
  }
  if (pairedRaw === '1' || pairedRaw === 'true') {
    result.paired = true;
  }
  if (modeRaw === 'coparent') {
    result.mode = 'coparent';
  } else if (modeRaw === 'primary' || pairSecret) {
    result.mode = 'primary';
  }
  const parsedGen = Number(hhGenRaw);
  if (hhGenRaw && Number.isFinite(parsedGen) && parsedGen > 0) {
    result.householdGen = Math.floor(parsedGen);
  }
  return result;
}

export function signV2CommandFields(opts: {
  hubId: string;
  pairEpoch?: string;
  hubCmdKey?: string;
  action: string;
  requestId: string;
  clientId: string;
}): { pair_epoch?: string; sig?: string } {
  const ep = (opts.pairEpoch || '').trim();
  const key = (opts.hubCmdKey || '').trim().toLowerCase();
  if (!ep || !key) return {};
  return {
    pair_epoch: ep,
    sig: computeCommandSig(key, opts.hubId, ep, opts.action, opts.requestId, opts.clientId),
  };
}

export function newPairingRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pair_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function buildHubClaimPayload(opts: {
  hubId: string;
  householdId: string;
  clientId: string;
  phoneName?: string;
  requestId?: string;
  nonce?: string;
  pairEpoch?: string;
  pairSecret?: string;
  joinMode?: 'primary' | 'coparent';
  /** Minutes east of UTC for glass clock; defaults to this phone's local offset. */
  tzOffsetMinutes?: number;
}): Record<string, unknown> {
  const requestId = opts.requestId ?? newPairingRequestId();
  const nonce = opts.nonce?.trim();
  const pairEpoch = opts.pairEpoch?.trim();
  const pairSecret = opts.pairSecret?.trim();
  const wall = phoneWallClockFields();
  const tz =
    typeof opts.tzOffsetMinutes === 'number' ? opts.tzOffsetMinutes : wall.tz_offset_minutes;
  const phoneName = (opts.phoneName || getPhoneName()).trim();
  const extra: Record<string, unknown> = {
    tz_offset_minutes: tz,
    // Civil local for glass HH:MM (hub displays with tz=0 when this is present).
    phone_local_epoch: wall.timestamp + tz * 60,
    phone_name: phoneName,
  };
  if (nonce) extra.nonce = nonce;
  if (pairEpoch) extra.pair_epoch = pairEpoch;
  if (pairEpoch && pairSecret && opts.joinMode !== 'coparent') {
    extra.claim_proof = computeClaimProof(pairSecret, opts.hubId, pairEpoch, opts.clientId);
  }
  if (opts.joinMode === 'coparent') extra.join_mode = 'coparent';
  return buildPairCommandEnvelope({
    action: HUB_PAIRING_ACTIONS.HUB_CLAIM,
    kind: HFMP_KINDS.CLAIM,
    requestId,
    householdId: opts.householdId,
    hubId: opts.hubId,
    clientId: opts.clientId,
    extra,
  });
}

export const buildV2HubClaimPayload = buildHubClaimPayload;

export function buildHubReleasePayload(opts: {
  hubId: string;
  householdId: string;
  clientId: string;
  requestId?: string;
  confirmCode?: string;
  cancel?: boolean;
  direct?: boolean;
  pairEpoch?: string;
  hubCmdKey?: string;
  targetSeat?: 0 | 1;
  transferPrimary?: boolean;
}): Record<string, unknown> {
  const requestId = opts.requestId ?? newPairingRequestId();
  const extra: Record<string, unknown> = {
    ...signV2CommandFields({
      hubId: opts.hubId,
      pairEpoch: opts.pairEpoch,
      hubCmdKey: opts.hubCmdKey,
      action: HUB_PAIRING_ACTIONS.HUB_RELEASE,
      requestId,
      clientId: opts.clientId,
    }),
  };
  const code = opts.confirmCode?.trim();
  if (code) extra.confirm_code = code;
  if (opts.cancel) extra.cancel = true;
  if (opts.direct) extra.direct = true;
  if (typeof opts.targetSeat === 'number') extra.target_seat = opts.targetSeat;
  if (opts.transferPrimary) extra.transfer_primary = true;
  return buildPairCommandEnvelope({
    action: HUB_PAIRING_ACTIONS.HUB_RELEASE,
    kind: HFMP_KINDS.RELEASE,
    requestId,
    householdId: opts.householdId,
    hubId: opts.hubId,
    clientId: opts.clientId,
    extra: Object.keys(extra).length ? extra : undefined,
  });
}

export function buildV2DirectReleasePayload(opts: {
  hubId: string;
  householdId: string;
  clientId: string;
  pairEpoch?: string;
  hubCmdKey?: string;
  targetSeat?: 0 | 1;
  transferPrimary?: boolean;
  requestId?: string;
}): Record<string, unknown> {
  return buildHubReleasePayload({ ...opts, direct: true });
}

export function buildV2SyncSeatsPayload(opts: {
  hubId: string;
  householdId: string;
  clientId: string;
  pairEpoch?: string;
  hubCmdKey?: string;
  seatRev: number;
  seat0Name?: string;
  seat1ClientId?: string;
  seat1Name?: string;
  requestId?: string;
}): Record<string, unknown> {
  const requestId = opts.requestId ?? newPairingRequestId();
  const extra: Record<string, unknown> = {
    seat_rev: opts.seatRev,
    ...(opts.seat0Name ? { seat0_name: opts.seat0Name } : {}),
    seat1_client_id: opts.seat1ClientId || '',
    seat1_name: opts.seat1Name || '',
    ...signV2CommandFields({
      hubId: opts.hubId,
      pairEpoch: opts.pairEpoch,
      hubCmdKey: opts.hubCmdKey,
      action: 'SYNC_SEATS',
      requestId,
      clientId: opts.clientId,
    }),
  };
  return buildPairCommandEnvelope({
    action: 'SYNC_SEATS',
    kind: HFMP_KINDS.SYNC_SEATS,
    requestId,
    householdId: opts.householdId,
    hubId: opts.hubId,
    clientId: opts.clientId,
    extra,
  });
}

export function buildV2RevocationTombstone(opts: {
  hubId: string;
  revokedPairEpoch: string;
  hubCmdKey: string;
}): Record<string, unknown> {
  return {
    type: 'REVOCATION_TOMBSTONE',
    hub_id: opts.hubId.trim().toUpperCase(),
    revoked_pair_epoch: opts.revokedPairEpoch.trim(),
    sig: computeRevocationSig(opts.hubCmdKey, opts.hubId, opts.revokedPairEpoch),
    ts: Math.floor(Date.now() / 1000),
  };
}

/** Parent/dev remote OTA — hub downloads from CDN without USB. */
export function buildFirmwareUpdatePayload(opts: {
  hubId: string;
  householdId: string;
  clientId: string;
  url?: string;
  pairEpoch?: string;
  hubCmdKey?: string;
  requestId?: string;
}): Record<string, unknown> {
  const requestId = opts.requestId ?? newPairingRequestId();
  const base = buildOtaStartEnvelope({
    action: HUB_PAIRING_ACTIONS.FIRMWARE_UPDATE,
    requestId,
    householdId: opts.householdId,
    hubId: opts.hubId,
    clientId: opts.clientId,
    url: opts.url?.trim() || DEFAULT_OTA_MANIFEST_URL,
  });
  return {
    ...base,
    ...signV2CommandFields({
      hubId: opts.hubId,
      pairEpoch: opts.pairEpoch,
      hubCmdKey: opts.hubCmdKey,
      action: HUB_PAIRING_ACTIONS.FIRMWARE_UPDATE,
      requestId,
      clientId: opts.clientId,
    }),
  };
}

export function parseHubPairingAck(raw: unknown): HubPairingAckPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action = obj.action;
  const kind = obj.kind;
  let resolvedAction: HubPairingAckPayload['action'] | null = null;
  if (
    action === HUB_PAIRING_ACTIONS.HUB_CLAIM_ACK ||
    action === HUB_PAIRING_ACTIONS.HUB_RELEASE_ACK ||
    action === HUB_PAIRING_ACTIONS.FIRMWARE_UPDATE_ACK ||
    action === 'SYNC_SEATS_ACK' ||
    action === 'FACTORY_RESET_ACK'
  ) {
    resolvedAction = action;
  } else if (kind === HFMP_KINDS.CLAIM_ACK) {
    resolvedAction = HUB_PAIRING_ACTIONS.HUB_CLAIM_ACK;
  } else if (kind === HFMP_KINDS.RELEASE_ACK) {
    resolvedAction = HUB_PAIRING_ACTIONS.HUB_RELEASE_ACK;
  } else if (kind === HFMP_KINDS.OTA_ACK) {
    resolvedAction = HUB_PAIRING_ACTIONS.FIRMWARE_UPDATE_ACK;
  } else if (kind === 'sync_seats_ack') {
    resolvedAction = 'SYNC_SEATS_ACK';
  }
  if (!resolvedAction) return null;
  const requestId = readHfmpCorrOrId(obj) ?? '';
  return {
    action: resolvedAction,
    request_id: requestId,
    hub_id: readHfmpHubId(obj),
    household_id: readHfmpHouseholdId(obj),
    firmware_version: parseHubTelemetryFirmwareVersion(obj) ?? undefined,
    ok: obj.ok !== false,
    reason: typeof obj.reason === 'string' ? obj.reason : undefined,
    pair_epoch: typeof obj.pair_epoch === 'string' ? obj.pair_epoch : undefined,
    attestation: typeof obj.attestation === 'string' ? obj.attestation : undefined,
    seat_rev: typeof obj.seat_rev === 'number' ? obj.seat_rev : undefined,
    timestamp: readHfmpTimestamp(obj),
  };
}

export interface OtaProgressEvent {
  action: string;
  kind?: string;
  request_id?: string;
  hub_id?: string;
  household_id?: string;
  percent: number;
  status: string;
  stage: string;
  timestamp?: number;
}

export function parseOtaProgressEvent(raw: unknown): OtaProgressEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action = typeof obj.action === 'string' ? obj.action : '';
  const kind = typeof obj.kind === 'string' ? obj.kind : '';
  if (action !== HUB_PAIRING_ACTIONS.OTA_PROGRESS && kind !== HFMP_KINDS.OTA_PROGRESS) {
    return null;
  }
  const percent =
    typeof obj.percent === 'number'
      ? Math.max(0, Math.min(100, Math.round(obj.percent)))
      : 0;
  const status = typeof obj.status === 'string' ? obj.status : '';
  const stage = typeof obj.stage === 'string' ? obj.stage : 'downloading';
  return {
    action: HUB_PAIRING_ACTIONS.OTA_PROGRESS,
    kind: HFMP_KINDS.OTA_PROGRESS,
    request_id: readHfmpCorrOrId(obj) ?? undefined,
    hub_id: readHfmpHubId(obj) ?? undefined,
    household_id: readHfmpHouseholdId(obj) ?? undefined,
    percent,
    status,
    stage,
    timestamp: readHfmpTimestamp(obj),
  };
}

export function pairingBusyMessage(reason?: string): string {
  if (reason === 'household_full') {
    return 'This Hero Hub already has 2 parents connected (max 2).';
  }
  if (reason === 'stale_lock_epoch') {
    return 'A newer parent edit superseded this sync. Your screen will refresh automatically.';
  }
  if (reason === 'already_paired' || reason === 'busy') {
    return 'Already paired to another phone (or old install). Best: scan the Pair QR on the hub (reclaims this phone). Or hold the hub clock twice to Forget phone, then scan again.';
  }
  if (reason === 'invalid_nonce') {
    return 'This Pair QR code expired or was already used. Open Pair mode on the hub again and scan a fresh code.';
  }
  if (reason === 'not_paired') {
    return 'Hub is not paired to this phone yet. Open Hub setup and pair this phone first.';
  }
  if (reason === 'not_owner' || reason === 'mismatch') {
    return 'Only the paired phone can unpair this hub.';
  }
  if (reason === 'awaiting_code') {
    return 'Look at the hub screen and enter the unpair code shown there.';
  }
  if (reason === 'wrong_code') {
    return 'That code does not match the hub screen. Check the number on the glass and try again.';
  }
  if (reason === 'ota_unavailable') {
    return 'This hub build cannot update over the air. Flash once by USB, then try again.';
  }
  if (reason === 'ota_busy') {
    return 'A firmware update is already running on the hub. Wait for it to finish.';
  }
  if (reason === 'downloading' || reason === 'downloading_binary' || reason === 'queued_manifest' ||
      reason === 'queued_binary') {
    return 'Firmware update is downloading on the hub. Watch the glass until it reboots.';
  }
  if (reason === 'manifest_not_published') {
    return 'No firmware is published on the CDN yet. Run scripts/ota/deploy_ota.sh, then try Update hub firmware again.';
  }
  if (reason === 'manifest_forbidden') {
    return 'The hub could not read the firmware CDN (access denied). Check the R2 public domain, then try again.';
  }
  if (
    reason === 'manifest_connect_failed' ||
    reason === 'download_connect_failed' ||
    reason === 'manifest_oom' ||
    reason === 'download_oom' ||
    reason === 'manifest_begin_failed' ||
    reason === 'download_begin_failed'
  ) {
    return 'The hub could not open a secure connection to the firmware CDN. Keep the hub online and try again in a moment.';
  }
  if (
    reason === 'bad_url' ||
    reason === 'manifest_failed' ||
    reason === 'download_failed' ||
    (typeof reason === 'string' &&
      (reason.startsWith('Manifest HTTP error') ||
        reason.startsWith('manifest_http_') ||
        reason.startsWith('download_http_')))
  ) {
    return 'Firmware download failed. Check that the hub is online, then try Update hub firmware again.';
  }
  if (reason === 'code_expired' || reason === 'unpair_timeout') {
    return 'The hub unpair code expired. Tap Unpair again to show a fresh code on the hub.';
  }
  if (reason === 'cancelled') {
    return 'Unpair cancelled. The hub code was cleared.';
  }
  if (reason === 'bad_request' || reason === 'missing_client_id') {
    return 'Pairing request was incomplete. Scan the Pair QR again.';
  }
  return reason ? `Hub pairing failed (${reason}).` : 'Hub pairing failed.';
}

export function getLocalPairEpoch(): string {
  try {
    return localStorage.getItem(LOCAL_PAIR_EPOCH_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function setLocalPairEpoch(pairEpoch: string | null): void {
  try {
    const clean = (pairEpoch || '').trim();
    if (!clean) localStorage.removeItem(LOCAL_PAIR_EPOCH_STORAGE_KEY);
    else localStorage.setItem(LOCAL_PAIR_EPOCH_STORAGE_KEY, clean);
  } catch {
    /* ignore */
  }
}

/** IndexedDB names owned by this PWA — Safari “clear cache” does not delete these. */
export const PWA_INDEXED_DB_NAMES = [
  'kidoji_companion_db',
  'kidoji_sync_meta_db',
  'kidoji_sync_outbox_db',
  'tappyheroes_coach_db',
  'workbox-expiration',
] as const;

function deleteIndexedDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    try {
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = () => done();
      req.onerror = () => done();
      // Open connections (idb openDB while App is mounted) block deletion.
      // Do not treat blocked as success — callers that must wipe while live
      // should scheduleLocalPwaWipeForNextBoot() and reload instead.
      req.onblocked = () => {
        void closeRegisteredIndexedDbs();
      };
      // Bound wait so a stuck blocked request cannot hang Clear/Unpair forever.
      setTimeout(() => done(), 1500);
    } catch {
      done();
    }
  });
}

async function clearCacheStorage(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => !key.startsWith('workbox-precache'))
        .map((key) => caches.delete(key))
    );
  } catch {
    /* ignore */
  }
}

async function unregisterServiceWorkers(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((reg) => reg.unregister()));
  } catch {
    /* ignore */
  }
}

function readCompanionWipedAtMs(): number {
  try {
    const raw = Number(localStorage.getItem(COMPANION_WIPED_AT_STORAGE_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

function stampCompanionWipeTombstone(existingMs = 0): void {
  writeLocalCompanionWipedAt(existingMs > 0 ? existingMs : Date.now());
}

function clearWebStoragePreservingPendingWipeFlag(): void {
  resetDeviceClientIdForTests();
  const wipedAtMs = readCompanionWipedAtMs();
  wipePreservingNonPiiLocalStorage([PENDING_LOCAL_WIPE_STORAGE_KEY]);
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  try {
    localStorage.setItem(PENDING_LOCAL_WIPE_STORAGE_KEY, '1');
  } catch {
    /* private mode */
  }
  // Keep / stamp wipe tombstone so empty-boot companion hydrate cannot resurrect roster.
  stampCompanionWipeTombstone(wipedAtMs);
}

/**
 * Clean-Room Wipe for this browser / Home Screen surface's PWA local state so
 * the next open is a clean install while preserving non-PII `locale` & `themeMode`.
 */
export async function wipeLocalPwaStateAfterUnpair(): Promise<void> {
  resetDeviceClientIdForTests();
  const wipedAtMs = readCompanionWipedAtMs();
  broadcastWipeAndClose();
  void closeRegisteredIndexedDbs();
  wipePreservingNonPiiLocalStorage();
  try {
    sessionStorage.clear();
  } catch {
    /* ignore */
  }
  await Promise.all([
    ...PWA_INDEXED_DB_NAMES.map((name) => deleteIndexedDb(name)),
    clearCacheStorage(),
    unregisterServiceWorkers(),
  ]);
  stampCompanionWipeTombstone(wipedAtMs);
}

/**
 * Clear web storage now and leave a pending-wipe flag. Does not call
 * deleteDatabase while the App still holds openDB connections (that only
 * fires onblocked). Caller must {@link reloadForPendingLocalPwaWipe}; {@link
 * applyPendingLocalPwaWipeIfNeeded} deletes IndexedDBs on the next boot before
 * any openDB.
 */
export async function scheduleLocalPwaWipeForNextBoot(): Promise<void> {
  clearWebStoragePreservingPendingWipeFlag();
  const wipedAtMs = readCompanionWipedAtMs();
  await Promise.all([clearCacheStorage(), unregisterServiceWorkers()]);
  // Caches/SW clear must not drop the boot flag or companion wipe tombstone.
  try {
    localStorage.setItem(PENDING_LOCAL_WIPE_STORAGE_KEY, '1');
  } catch {
    /* private mode */
  }
  stampCompanionWipeTombstone(wipedAtMs);
}

/** Reload with a query flag so the wipe survives localStorage.clear() initScripts. */
export function reloadForPendingLocalPwaWipe(): void {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set(PENDING_LOCAL_WIPE_QUERY_PARAM, '1');
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
}

function consumeLocalWipeQueryFlag(): boolean {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get(PENDING_LOCAL_WIPE_QUERY_PARAM) !== '1') return false;
    url.searchParams.delete(PENDING_LOCAL_WIPE_QUERY_PARAM);
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', next);
    return true;
  } catch {
    return false;
  }
}

/**
 * Run from main.tsx before React mount / any IndexedDB open. Returns true when
 * a deferred Clear / Unpair wipe was applied.
 *
 * Accepts either the localStorage flag or `?local_wipe=1` (needed when an
 * e2e/initScript clears localStorage before module boot).
 */
export async function applyPendingLocalPwaWipeIfNeeded(): Promise<boolean> {
  let pendingLs = false;
  try {
    pendingLs = localStorage.getItem(PENDING_LOCAL_WIPE_STORAGE_KEY) === '1';
  } catch {
    pendingLs = false;
  }
  const pendingQuery = consumeLocalWipeQueryFlag();
  if (!pendingLs && !pendingQuery) return false;
  await wipeLocalPwaStateAfterUnpair();
  return true;
}
