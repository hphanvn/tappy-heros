/**
 * @file IHouseholdSessionPort.ts
 * @description Domain port and wire types for the $0 Cloudflare SQLite Durable Object
 * household coordinator (`HouseholdCoordinatorDO`).
 */

export type HouseholdEntityType =
  | 'child'
  | 'task'
  | 'band'
  | 'execution'
  | 'ledger'
  | 'milestone'
  | 'boss'
  | 'coach_profile'
  | 'coach_pack'
  | 'coach_focus'
  | 'coach_insight'
  | 'settings';

export interface ParentSeatSummary {
  seat: 0 | 1;
  parentId: string;
  displayName: string;
  role: 'primary' | 'coparent';
  hubSynced: boolean;
  online: boolean;
  editing: boolean;
  sessionCount: number;
  presenceOwnerSessionId: string | null;
}

export interface EditLockState {
  locked: boolean;
  holderParentId: string | null;
  holderSessionId: string | null;
  holderSeat: 0 | 1 | null;
  holderDisplayName: string | null;
  lockEpoch: number;
  expiresAt: number | null;
  reason: string | null;
}

export interface HouseholdPresence {
  hubId: string;
  householdId: string;
  householdGen: number;
  pairEpoch?: string;
  seatRev?: number;
  hubSeatsSynced?: boolean;
  hasRecoveryCode?: boolean;
  stateRev: number;
  lockEpoch: number;
  hubRelaySessionId: string | null;
  lock: EditLockState;
  seats: ParentSeatSummary[];
}

export interface HouseholdEntityRow {
  entityType: HouseholdEntityType;
  entityId: string;
  payload: unknown;
  rev: number;
  updatedAt: number;
  updatedByParentId: string | null;
}

export interface HouseholdDelta {
  upserts: HouseholdEntityRow[];
  deletes: Array<{ entityType: HouseholdEntityType; entityId: string }>;
}

export type HouseholdSingleCommitOp =
  | {
      type: 'UPSERT_ENTITY';
      entityType: HouseholdEntityType;
      entityId: string;
      payload: unknown;
    }
  | {
      type: 'DELETE_ENTITY';
      entityType: HouseholdEntityType;
      entityId: string;
    }
  | {
      type: 'REPLACE_SNAPSHOT';
      snapshot: HouseholdSnapshotPayload;
    };

export type HouseholdCommitOp =
  | HouseholdSingleCommitOp
  | {
      type: 'BATCH';
      ops: HouseholdSingleCommitOp[];
    };

export interface HouseholdSnapshotPayload {
  children: unknown[];
  tasks: unknown[];
  bands: unknown[];
  executions: unknown[];
  ledgers: unknown[];
  milestonesByChildId: Record<string, unknown[]>;
  weekendBoss: unknown | null;
  coachProfiles: unknown[];
  coachPacks: unknown[];
  coachFocusByChildId: Record<string, unknown>;
  coachInsightByChildId: Record<string, unknown>;
  settings: {
    midnightAutoApprove: boolean;
  };
}

export interface HouseholdSnapshotResponse {
  meta: {
    hubId: string;
    householdId: string;
    householdGen: number;
    pairEpoch?: string;
    seatRev?: number;
    hubSeatsSynced?: boolean;
    hasRecoveryCode?: boolean;
    stateRev: number;
    lockEpoch: number;
    updatedAt: number;
  };
  presence: HouseholdPresence;
  entities: HouseholdEntityRow[];
}

export interface LockAcquireResult {
  ok: boolean;
  status?: number;
  reason?: string;
  holderParentId?: string;
  holderSeat?: 0 | 1;
  holderDisplayName?: string;
  lockEpoch?: number;
  expiresAt?: number;
  stateRev?: number;
  presence?: HouseholdPresence;
}

export interface CommitResult {
  ok: boolean;
  status?: number;
  reason?: string;
  stateRev?: number;
  lockEpoch?: number;
  expiresAt?: number;
  delta?: HouseholdDelta;
}

export interface OutcomeIngestResult {
  ok: boolean;
  status?: number;
  reason?: string;
  duplicate?: boolean;
  timedOut?: boolean;
  ackHub?: boolean;
  stateRev?: number;
  lockEpoch?: number;
  delta?: HouseholdDelta;
  petEvent?: { type: string; speciesId?: string } | null;
}

export interface DoCredentials {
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

export interface StatePatchEvent {
  type: 'STATE_PATCH';
  stateRev: number;
  lockEpoch: number;
  actorParentId: string;
  delta: HouseholdDelta;
  petEvent?: { type: string; speciesId?: string } | null;
}

export interface LockRevokedEvent {
  type: 'LOCK_REVOKED';
  parentId: string;
  sessionId: string;
  byDisplayName: string;
  newLockEpoch: number;
}

export interface IHouseholdSessionPort {
  getSession(): DoCredentials | null;
  getSessionId(): string;
  getPresence(): HouseholdPresence | null;
  getStateRev(): number;
  getLockEpoch(): number;
  isConnected(): boolean;
  isBridgeLeader(): boolean;
  isSeatPresenceOwner(): boolean;

  connect(creds: DoCredentials): Promise<void>;
  disconnect(): void;

  acquireLock(reason?: string): Promise<LockAcquireResult>;
  heartbeatLock(lockEpoch?: number): Promise<{ ok: boolean; reason?: string; lockEpoch?: number }>;
  releaseLock(lockEpoch?: number): Promise<{ ok: boolean; reason?: string }>;
  takeoverLock(reason?: string): Promise<LockAcquireResult>;
  commitOp(op: HouseholdCommitOp, baseStateRev?: number, lockEpoch?: number): Promise<CommitResult>;
  ingestHubOutcome(outcome: {
    eventId: string;
    recordId?: number;
    hubId?: string;
    childId: string;
    taskId: string;
    pointsAwarded?: number;
    timestamp?: number;
    outcome?: string;
    status?: string;
  }): Promise<OutcomeIngestResult>;
}
