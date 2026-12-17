/**
 * @file HouseholdSnapshotCodec.ts
 * @description Serializes, diffs, strips oversized base64 previews, and hydrates all 12
 * household entity types stored in HouseholdCoordinatorDO.
 */

import { ChildProfile, normalizeChildProfileProps, type ChildProfileProps } from '../entities/ChildProfile.js';
import { normalizeTaskDefinition, type TaskDefinition, type TaskExecution } from '../entities/ChoreTask.js';
import type { QuestBandProps } from '../entities/QuestBand.js';
import type { CompanionLedgerSnapshot } from './CompanionCrossSync.js';
import {
  normalizeWeekendBoss,
  type WeekendBoss,
} from '../entities/HeroProgression.js';
import type { MilestonePersistRow } from '../coach/MilestonePersistence.js';
import type { ChildCapabilityProfile } from '../coach/types.js';
import type { CoachPackRecord } from '../ports/ICoachStore.js';
import type {
  HouseholdDelta,
  HouseholdEntityRow,
  HouseholdEntityType,
  HouseholdSingleCommitOp,
  HouseholdSnapshotPayload,
} from '../ports/IHouseholdSessionPort.js';
import type { PetCompanionState } from '../pets/PetTypes.js';

export const COACH_FOCUS_STORAGE_PREFIX = 'tappyheroes.coachFocus.v1.';
export const PROGRESS_INSIGHT_STORAGE_PREFIX = 'tappyheroes.progressInsight.';
const MAX_INLINE_DATA_URI_CHARS = 32 * 1024;

function stripLargeDataUri(url: string | undefined): string | undefined {
  if (!url || typeof url !== 'string') return url;
  if (url.startsWith('data:') && url.length > MAX_INLINE_DATA_URI_CHARS) {
    return undefined;
  }
  return url;
}

function sanitizePetForDo(pet: PetCompanionState | undefined): PetCompanionState | undefined {
  if (!pet) return undefined;
  const portrait = stripLargeDataUri(pet.portraitDataUrl);
  return {
    ...pet,
    ...(portrait !== undefined ? { portraitDataUrl: portrait } : {}),
    ...(portrait === undefined && pet.portraitDataUrl ? { portraitDataUrl: undefined } : {}),
  };
}

function sanitizeChildPropsForDo(props: ChildProfileProps): ChildProfileProps {
  const avatarDataUrl = stripLargeDataUri(props.avatarDataUrl);
  const petCompanion = sanitizePetForDo(props.petCompanion);
  const petCollection = props.petCollection?.map((p) => sanitizePetForDo(p)!) ?? undefined;
  return {
    ...props,
    ...(avatarDataUrl !== undefined ? { avatarDataUrl } : { avatarDataUrl: undefined }),
    ...(petCompanion ? { petCompanion } : {}),
    ...(petCollection ? { petCollection } : {}),
  };
}

function sanitizeTaskForDo(task: TaskDefinition): TaskDefinition {
  if (!task.evolutionByChildId) return task;
  const nextEvo: NonNullable<TaskDefinition['evolutionByChildId']> = {};
  for (const [cid, evo] of Object.entries(task.evolutionByChildId)) {
    const cleanPreview = stripLargeDataUri((evo as any).previewDataUrl);
    nextEvo[cid] = {
      ...evo,
      ...((evo as any).previewDataUrl
        ? { previewDataUrl: cleanPreview }
        : {}),
    };
  }
  return { ...task, evolutionByChildId: nextEvo };
}

export function readCoachLocalStates(childIds: string[]): {
  coachFocusByChildId: Record<string, unknown>;
  coachInsightByChildId: Record<string, unknown>;
} {
  const coachFocusByChildId: Record<string, unknown> = {};
  const coachInsightByChildId: Record<string, unknown> = {};
  if (typeof localStorage === 'undefined') {
    return { coachFocusByChildId, coachInsightByChildId };
  }
  for (const cid of childIds) {
    try {
      const fRaw = localStorage.getItem(COACH_FOCUS_STORAGE_PREFIX + cid);
      if (fRaw) {
        try {
          coachFocusByChildId[cid] = JSON.parse(fRaw);
        } catch {
          // coachFocus is frequently stored as a plain capability/focus string rather than JSON.
          coachFocusByChildId[cid] = fRaw;
        }
      }
    } catch {
      /* ignore malformed local entry */
    }
    try {
      const iRaw = localStorage.getItem(PROGRESS_INSIGHT_STORAGE_PREFIX + cid);
      if (iRaw) {
        try {
          coachInsightByChildId[cid] = JSON.parse(iRaw);
        } catch {
          coachInsightByChildId[cid] = iRaw;
        }
      }
    } catch {
      /* ignore malformed local entry */
    }
  }
  return { coachFocusByChildId, coachInsightByChildId };
}

export function writeCoachLocalStates(
  focusByChildId: Record<string, unknown>,
  insightByChildId: Record<string, unknown>
): void {
  if (typeof localStorage === 'undefined') return;
  for (const [cid, val] of Object.entries(focusByChildId)) {
    try {
      if (val !== undefined && val !== null) {
        localStorage.setItem(
          COACH_FOCUS_STORAGE_PREFIX + cid,
          typeof val === 'string' ? val : JSON.stringify(val)
        );
      }
    } catch {
      /* ignore quota */
    }
  }
  for (const [cid, val] of Object.entries(insightByChildId)) {
    try {
      if (val !== undefined && val !== null) {
        localStorage.setItem(
          PROGRESS_INSIGHT_STORAGE_PREFIX + cid,
          typeof val === 'string' ? val : JSON.stringify(val)
        );
      }
    } catch {
      /* ignore quota */
    }
  }
}

export function buildHouseholdSnapshot(input: {
  children: ChildProfile[];
  tasks: TaskDefinition[];
  bands: QuestBandProps[];
  executions: TaskExecution[];
  ledgers: CompanionLedgerSnapshot[];
  milestonesByChildId: Record<string, MilestonePersistRow[]>;
  weekendBoss: WeekendBoss | null;
  coachProfiles?: ChildCapabilityProfile[];
  coachPacks?: CoachPackRecord[];
  coachFocusByChildId?: Record<string, unknown>;
  coachInsightByChildId?: Record<string, unknown>;
  midnightAutoApprove: boolean;
}): HouseholdSnapshotPayload {
  const childIds = input.children.map((c) => c.id);
  const localCoach =
    input.coachFocusByChildId && input.coachInsightByChildId
      ? {
          coachFocusByChildId: input.coachFocusByChildId,
          coachInsightByChildId: input.coachInsightByChildId,
        }
      : readCoachLocalStates(childIds);

  return {
    children: input.children.map((c) => sanitizeChildPropsForDo(c.toJSON())),
    tasks: input.tasks.map((t) => sanitizeTaskForDo(t)),
    bands: input.bands,
    executions: input.executions,
    ledgers: input.ledgers,
    milestonesByChildId: input.milestonesByChildId,
    weekendBoss: input.weekendBoss,
    coachProfiles: input.coachProfiles ?? [],
    coachPacks: input.coachPacks ?? [],
    coachFocusByChildId: input.coachFocusByChildId ?? localCoach.coachFocusByChildId,
    coachInsightByChildId: input.coachInsightByChildId ?? localCoach.coachInsightByChildId,
    settings: {
      midnightAutoApprove: Boolean(input.midnightAutoApprove),
    },
  };
}

export type EntityKey = string;
export type HouseholdEntityMap = Map<
  EntityKey,
  { entityType: HouseholdEntityType; entityId: string; payload: unknown }
>;

export function makeEntityKey(type: HouseholdEntityType, id: string): EntityKey {
  return `${type}\u0000${id}`;
}

export function snapshotToEntityMap(snapshot: HouseholdSnapshotPayload): HouseholdEntityMap {
  const map: HouseholdEntityMap = new Map();
  const put = (entityType: HouseholdEntityType, entityId: string, payload: unknown) => {
    if (!entityId || payload === undefined || payload === null) return;
    map.set(makeEntityKey(entityType, entityId), { entityType, entityId, payload });
  };

  for (const c of snapshot.children as Array<{ id?: string }>) {
    if (c?.id) put('child', c.id, c);
  }
  for (const t of snapshot.tasks as Array<{ id?: string }>) {
    if (t?.id) put('task', t.id, t);
  }
  for (const b of snapshot.bands as Array<{ uid?: string }>) {
    if (b?.uid) put('band', b.uid, b);
  }
  for (const e of snapshot.executions as Array<{ executionId?: string }>) {
    if (e?.executionId) put('execution', e.executionId, e);
  }
  for (const l of snapshot.ledgers as Array<{ childId?: string }>) {
    if (l?.childId) put('ledger', l.childId, l);
  }
  for (const [cid, rows] of Object.entries(snapshot.milestonesByChildId || {})) {
    if (cid && Array.isArray(rows)) {
      put('milestone', cid, { childId: cid, rows });
    }
  }
  if (snapshot.weekendBoss) {
    put('boss', 'current', snapshot.weekendBoss);
  }
  for (const cp of (snapshot.coachProfiles || []) as Array<{ childId?: string }>) {
    if (cp?.childId) put('coach_profile', cp.childId, cp);
  }
  for (const pk of (snapshot.coachPacks || []) as Array<{ id?: string; packId?: string }>) {
    const id = pk?.id || pk?.packId;
    if (id) put('coach_pack', id, pk);
  }
  for (const [cid, focus] of Object.entries(snapshot.coachFocusByChildId || {})) {
    if (cid && focus) put('coach_focus', cid, focus);
  }
  for (const [cid, insight] of Object.entries(snapshot.coachInsightByChildId || {})) {
    if (cid && insight) put('coach_insight', cid, insight);
  }
  if (snapshot.settings) {
    put('settings', 'household', snapshot.settings);
  }
  return map;
}

export function rowsToEntityMap(rows: HouseholdEntityRow[]): HouseholdEntityMap {
  const map: HouseholdEntityMap = new Map();
  for (const r of rows || []) {
    map.set(makeEntityKey(r.entityType, r.entityId), {
      entityType: r.entityType,
      entityId: r.entityId,
      payload: r.payload,
    });
  }
  return map;
}

export function applyDeltaToEntityMap(
  current: HouseholdEntityMap,
  delta: HouseholdDelta
): HouseholdEntityMap {
  const next: HouseholdEntityMap = new Map(current);
  for (const del of delta.deletes || []) {
    next.delete(makeEntityKey(del.entityType, del.entityId));
  }
  for (const up of delta.upserts || []) {
    next.set(makeEntityKey(up.entityType, up.entityId), {
      entityType: up.entityType,
      entityId: up.entityId,
      payload: up.payload,
    });
  }
  return next;
}

function stableEquals(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export function diffEntityMapsToOps(
  prevMap: HouseholdEntityMap,
  nextMap: HouseholdEntityMap
): HouseholdSingleCommitOp[] {
  const ops: HouseholdSingleCommitOp[] = [];
  for (const [key, prev] of prevMap.entries()) {
    if (!nextMap.has(key)) {
      ops.push({
        type: 'DELETE_ENTITY',
        entityType: prev.entityType,
        entityId: prev.entityId,
      });
    }
  }
  for (const [key, next] of nextMap.entries()) {
    const prev = prevMap.get(key);
    if (!prev || !stableEquals(prev.payload, next.payload)) {
      ops.push({
        type: 'UPSERT_ENTITY',
        entityType: next.entityType,
        entityId: next.entityId,
        payload: next.payload,
      });
    }
  }
  return ops;
}

export interface HydratedHouseholdState {
  children: ChildProfile[];
  tasks: TaskDefinition[];
  bands: QuestBandProps[];
  executions: TaskExecution[];
  ledgers: CompanionLedgerSnapshot[];
  milestonesByChildId: Record<string, MilestonePersistRow[]>;
  weekendBoss: WeekendBoss | null;
  coachProfiles: ChildCapabilityProfile[];
  coachPacks: CoachPackRecord[];
  coachFocusByChildId: Record<string, unknown>;
  coachInsightByChildId: Record<string, unknown>;
  midnightAutoApprove: boolean;
}

export function entityMapToHouseholdState(map: HouseholdEntityMap): HydratedHouseholdState {
  const children: ChildProfile[] = [];
  const tasks: TaskDefinition[] = [];
  const bands: QuestBandProps[] = [];
  const executions: TaskExecution[] = [];
  const ledgers: CompanionLedgerSnapshot[] = [];
  const milestonesByChildId: Record<string, MilestonePersistRow[]> = {};
  let weekendBoss: WeekendBoss | null = null;
  const coachProfiles: ChildCapabilityProfile[] = [];
  const coachPacks: CoachPackRecord[] = [];
  const coachFocusByChildId: Record<string, unknown> = {};
  const coachInsightByChildId: Record<string, unknown> = {};
  let midnightAutoApprove = true;

  for (const row of map.values()) {
    switch (row.entityType) {
      case 'child': {
        try {
          children.push(
            new ChildProfile(normalizeChildProfileProps(row.payload as ChildProfileProps))
          );
        } catch {
          /* skip invalid child record */
        }
        break;
      }
      case 'task': {
        tasks.push(normalizeTaskDefinition(row.payload as TaskDefinition));
        break;
      }
      case 'band': {
        bands.push(row.payload as QuestBandProps);
        break;
      }
      case 'execution': {
        executions.push(row.payload as TaskExecution);
        break;
      }
      case 'ledger': {
        ledgers.push(row.payload as CompanionLedgerSnapshot);
        break;
      }
      case 'milestone': {
        const m = row.payload as { childId?: string; rows?: MilestonePersistRow[] };
        const cid = m?.childId || row.entityId;
        if (cid && Array.isArray(m?.rows)) {
          milestonesByChildId[cid] = m.rows;
        }
        break;
      }
      case 'boss': {
        weekendBoss = normalizeWeekendBoss(row.payload as WeekendBoss);
        break;
      }
      case 'coach_profile': {
        coachProfiles.push(row.payload as ChildCapabilityProfile);
        break;
      }
      case 'coach_pack': {
        coachPacks.push(row.payload as CoachPackRecord);
        break;
      }
      case 'coach_focus': {
        coachFocusByChildId[row.entityId] = row.payload;
        break;
      }
      case 'coach_insight': {
        coachInsightByChildId[row.entityId] = row.payload;
        break;
      }
      case 'settings': {
        const s = row.payload as { midnightAutoApprove?: boolean };
        if (typeof s?.midnightAutoApprove === 'boolean') {
          midnightAutoApprove = s.midnightAutoApprove;
        }
        break;
      }
    }
  }

  children.sort((a, b) => a.createdAt - b.createdAt);
  executions.sort((a, b) => b.completedAt - a.completedAt);

  return {
    children,
    tasks,
    bands,
    executions,
    ledgers,
    milestonesByChildId,
    weekendBoss,
    coachProfiles,
    coachPacks,
    coachFocusByChildId,
    coachInsightByChildId,
    midnightAutoApprove,
  };
}
