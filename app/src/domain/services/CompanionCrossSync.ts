/**
 * @file CompanionCrossSync.ts
 * @description Real-time & cross-session 100% state synchronization between the mobile/desktop
 * Browser and the installed Home Screen App (PWA).
 *
 * Why this exists:
 * - On iOS (Safari vs. Home Screen standalone WebClip) and across browser contexts,
 *   IndexedDB and localStorage are partitioned separately.
 * - The physical Hub enforces single-owner authorization (`client_id === m_ownerClientId`).
 * - By synchronizing the authoritative `ownerClientId`, `pairedHubId`, `hubId`, `configVersion`,
 *   and all household entities (`children`, `tasks`, `bands`, `executions`, `ledgers`,
 *   `milestonesByChildId`, `weekendBoss`, `themeMode`, `midnightAutoApprove`) via both
 *   `BroadcastChannel` (same-partition 0ms sync) and retained MQTT messages on
 *   `households/<id>/companion/state`, the user can freely use the Browser, the Home Screen App,
 *   or both interchangeably with 100% synchronization.
 */

import type { ChildProfileProps } from '../entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import type { QuestBandProps } from '../entities/QuestBand.js';
import type { MilestonePersistRow } from '../coach/MilestonePersistence.js';
import type { WeekendBoss } from '../entities/HeroProgression.js';
import type { ThemeMode } from '../entities/ThemePreference.js';

export const COMPANION_SYNC_ACTIONS = {
  STATE_SYNC: 'COMPANION_STATE_SYNC',
  STATE_REQUEST: 'COMPANION_STATE_REQUEST',
  STATE_WIPED: 'COMPANION_STATE_WIPED',
} as const;

export const COMPANION_BROADCAST_CHANNEL = 'tappyheroes.companion.sync';
export const COMPANION_UPDATED_AT_STORAGE_KEY = 'tappyheroes.companion.updatedAt';
export const COMPANION_WIPED_AT_STORAGE_KEY = 'tappyheroes.companion.wipedAt';

/** Safe MQTT payload ceiling (bytes) before stripping heavy base64 previewDataUrl fields. */
const MQTT_SAFE_PAYLOAD_BYTES = 180 * 1024;

export interface CompanionLedgerSnapshot {
  childId: string;
  householdId: string;
  childBalance: number;
  parentBalance: number;
  cycleIndex: number;
  updatedAt: number;
}

export type MilestoneSnapshot = MilestonePersistRow;

export interface CompanionStateSnapshot {
  action: typeof COMPANION_SYNC_ACTIONS.STATE_SYNC;
  schemaVersion: 1;
  householdId: string;
  senderInstanceId: string;
  updatedAt: number;
  configVersion: number;
  hubId: string;
  pairedHubId: string | null;
  ownerClientId: string;
  children: ChildProfileProps[];
  tasks: TaskDefinition[];
  bands: QuestBandProps[];
  executions: TaskExecution[];
  ledgers: CompanionLedgerSnapshot[];
  milestonesByChildId: Record<string, MilestoneSnapshot[]>;
  weekendBoss: WeekendBoss | null;
  themeMode: ThemeMode;
  midnightAutoApprove: boolean;
}

export interface CompanionStateRequest {
  action: typeof COMPANION_SYNC_ACTIONS.STATE_REQUEST;
  schemaVersion: 1;
  householdId: string;
  senderInstanceId: string;
  requestedAt: number;
}

export interface CompanionStateWiped {
  action: typeof COMPANION_SYNC_ACTIONS.STATE_WIPED;
  schemaVersion: 1;
  householdId: string;
  senderInstanceId: string;
  wipedAt: number;
}

export type CompanionInboundMessage =
  | CompanionStateSnapshot
  | CompanionStateRequest
  | CompanionStateWiped;

export function buildCompanionStateTopic(householdId: string): string {
  return `households/${householdId}/companion/state`;
}

export function buildCompanionRequestTopic(householdId: string): string {
  return `households/${householdId}/companion/request`;
}

export function readLocalCompanionUpdatedAt(): number {
  try {
    const raw = Number(localStorage.getItem(COMPANION_UPDATED_AT_STORAGE_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function writeLocalCompanionUpdatedAt(ts: number): number {
  const next = Math.max(Date.now(), Math.floor(ts));
  try {
    localStorage.setItem(COMPANION_UPDATED_AT_STORAGE_KEY, String(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function readLocalCompanionWipedAt(): number {
  try {
    const raw = Number(localStorage.getItem(COMPANION_WIPED_AT_STORAGE_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function writeLocalCompanionWipedAt(ts: number): void {
  try {
    localStorage.setItem(COMPANION_WIPED_AT_STORAGE_KEY, String(Math.floor(ts)));
  } catch {
    /* ignore */
  }
}

/**
 * Serialize a CompanionStateSnapshot for MQTT transport.
 * Keeps `previewDataUrl` intact when the payload fits comfortably within broker limits,
 * and gracefully strips base64 `previewDataUrl` fields only if the packet exceeds 180KB.
 */
export function serializeSnapshotForMqtt(snapshot: CompanionStateSnapshot): string {
  const fullJson = JSON.stringify(snapshot);
  if (fullJson.length <= MQTT_SAFE_PAYLOAD_BYTES) {
    return fullJson;
  }
  const slimTasks: TaskDefinition[] = snapshot.tasks.map((task) => {
    if (!task.evolutionByChildId) return task;
    const slimEvo: NonNullable<TaskDefinition['evolutionByChildId']> = {};
    for (const [childId, evo] of Object.entries(task.evolutionByChildId)) {
      if (evo && typeof evo.previewDataUrl === 'string' && evo.previewDataUrl.length > 4096) {
        const { previewDataUrl: _drop, ...rest } = evo;
        slimEvo[childId] = rest;
      } else {
        slimEvo[childId] = evo;
      }
    }
    return {
      ...task,
      evolutionByChildId: slimEvo,
    };
  });
  return JSON.stringify({
    ...snapshot,
    tasks: slimTasks,
  });
}

export function parseCompanionSyncMessage(raw: unknown): CompanionInboundMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const action = obj.action;
  const senderInstanceId = typeof obj.senderInstanceId === 'string' ? obj.senderInstanceId : '';
  const householdId = typeof obj.householdId === 'string' ? obj.householdId : '';
  if (!senderInstanceId || !householdId) return null;

  if (action === COMPANION_SYNC_ACTIONS.STATE_REQUEST) {
    return {
      action: COMPANION_SYNC_ACTIONS.STATE_REQUEST,
      schemaVersion: 1,
      householdId,
      senderInstanceId,
      requestedAt: typeof obj.requestedAt === 'number' ? obj.requestedAt : Date.now(),
    };
  }

  if (action === COMPANION_SYNC_ACTIONS.STATE_WIPED) {
    const wipedAt = typeof obj.wipedAt === 'number' ? obj.wipedAt : 0;
    if (wipedAt <= 0) return null;
    return {
      action: COMPANION_SYNC_ACTIONS.STATE_WIPED,
      schemaVersion: 1,
      householdId,
      senderInstanceId,
      wipedAt,
    };
  }

  if (action === COMPANION_SYNC_ACTIONS.STATE_SYNC) {
    const updatedAt = typeof obj.updatedAt === 'number' ? obj.updatedAt : 0;
    if (updatedAt <= 0) return null;
    const configVersion = typeof obj.configVersion === 'number' ? obj.configVersion : 0;
    const hubId = typeof obj.hubId === 'string' ? obj.hubId.trim().toUpperCase() : '';
    const pairedHubId =
      typeof obj.pairedHubId === 'string' && obj.pairedHubId.trim()
        ? obj.pairedHubId.trim().toUpperCase()
        : null;
    const ownerClientId = typeof obj.ownerClientId === 'string' ? obj.ownerClientId.trim() : '';

    return {
      action: COMPANION_SYNC_ACTIONS.STATE_SYNC,
      schemaVersion: 1,
      householdId,
      senderInstanceId,
      updatedAt,
      configVersion,
      hubId,
      pairedHubId,
      ownerClientId,
      children: Array.isArray(obj.children) ? (obj.children as ChildProfileProps[]) : [],
      tasks: Array.isArray(obj.tasks) ? (obj.tasks as TaskDefinition[]) : [],
      bands: Array.isArray(obj.bands) ? (obj.bands as QuestBandProps[]) : [],
      executions: Array.isArray(obj.executions) ? (obj.executions as TaskExecution[]) : [],
      ledgers: Array.isArray(obj.ledgers) ? (obj.ledgers as CompanionLedgerSnapshot[]) : [],
      milestonesByChildId:
        obj.milestonesByChildId && typeof obj.milestonesByChildId === 'object'
          ? (obj.milestonesByChildId as Record<string, MilestoneSnapshot[]>)
          : {},
      weekendBoss:
        obj.weekendBoss && typeof obj.weekendBoss === 'object'
          ? (obj.weekendBoss as WeekendBoss)
          : null,
      themeMode:
        obj.themeMode === 'day' || obj.themeMode === 'night' || obj.themeMode === 'auto'
          ? obj.themeMode
          : 'auto',
      midnightAutoApprove: obj.midnightAutoApprove !== false,
    };
  }

  return null;
}

/**
 * Decide whether an incoming companion snapshot should be applied to local state.
 */
export function shouldApplyCompanionSnapshot(
  incoming: CompanionStateSnapshot,
  localMeta: {
    instanceId: string;
    updatedAt: number;
    configVersion: number;
    isEmptyLocal: boolean;
    wipedAt?: number;
  }
): boolean {
  // Never re-apply our own tab's broadcast.
  if (incoming.senderInstanceId === localMeta.instanceId) {
    return false;
  }
  // Ignore stale retained snapshots that predate an explicit unpair/wipe.
  // Critical after Factory Reset / Clear phone: localStorage is empty (isEmptyLocal)
  // but wipedAt must still block ghost roster rehydrate (kids often fall back to
  // display name "Hero" on the hub glass).
  if (localMeta.wipedAt && incoming.updatedAt <= localMeta.wipedAt) {
    return false;
  }
  // If this surface is a fresh/empty install (e.g. newly opened Home Screen app or Browser tab)
  // and the incoming snapshot has paired hub identity or household data, always hydrate!
  // (Skipped when wipedAt is newer — see above.)
  const incomingHasData =
    Boolean(incoming.pairedHubId) ||
    incoming.children.length > 0 ||
    incoming.tasks.length > 0 ||
    incoming.bands.length > 0;
  if (localMeta.isEmptyLocal && incomingHasData) {
    return true;
  }
  // Apply when incoming snapshot has a newer configVersion or a strictly newer updatedAt timestamp.
  if (incoming.configVersion > localMeta.configVersion) {
    return true;
  }
  if (incoming.updatedAt > localMeta.updatedAt) {
    return true;
  }
  return false;
}

