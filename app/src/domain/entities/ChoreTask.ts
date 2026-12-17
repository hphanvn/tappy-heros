/**
 * @file ChoreTask.ts
 * @description Pure TypeScript Domain Entity representing chore definitions and execution states,
 * with estimate-duration windows and the parental verification lifecycle.
 */

import { PointLedger } from './PointLedger.js';
import type { TaskAssessmentMeta } from '../coach/types.js';
import type { TaskEvolutionState } from '../evolution/types.js';
import { CLASS_CATALOG } from '../evolution/types.js';
import { isPersistedPreviewUrl } from '../evolution/rehydratePreview.js';

export type TaskCategory = 'HYGIENE' | 'NUTRITION' | 'RESPONSIBILITY' | 'ACADEMIC' | 'CUSTOM';
export type TaskStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REVOKED' | 'AUTO_APPROVED';
export type { TaskAssessmentMeta };

/** 0=Mon … 6=Sun — matches Quests UI checkbox order. */
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export const ALL_WEEKDAYS: WeekdayIndex[] = [0, 1, 2, 3, 4, 5, 6];

export interface TaskDefinition {
  id: string; // UUIDv4
  householdId: string;
  category: TaskCategory;
  /** Display name (UI label: "Task name") */
  title: string;
  basePoints: number;
  cooldownSeconds: number; // legacy; unused — one-shot tap + estimate window replace cooldowns
  /** Parent estimate of how long the kid has to complete the quest (minutes). Default 15. */
  estimateDurationMinutes: number;
  iconSlug: string;
  isActive: boolean;
  /** Local reminder time `HH:mm` — becomes hub `start_time` via nextReminderUnixSeconds on sync. */
  reminderTime: string;
  /**
   * Weekdays this quest repeats (0=Mon … 6=Sun). Empty = one-shot next reminder only.
   */
  repeatWeekdays: WeekdayIndex[];
  /**
   * Child UUIDs this task applies to.
   * Empty array = unassigned (stays off the hub). Must pick ≥1 kid to sync.
   * @see docs/tech-design/quest-system-architecture.md
   */
  assignedChildIds: string[];
  hasVoiceNote: boolean;
  /** IndexedDB / future R2 object id for the voice blob */
  voiceNoteId?: string;
  /** Public HTTPS CDN URL after upload (synced to hub as voice_cdn_url). */
  voiceCdnUrl?: string;
  /**
   * AI Hero Coach assessment metadata (PWA-only).
   * Not required on the hub wire format — ignored by firmware if absent.
   */
  assessment?: TaskAssessmentMeta;
  /**
   * Local calendar day (`YYYY-MM-DD`) a dated one-time quest runs on (e.g. Hero Mirror
   * Week probes). Paired with a single `repeatWeekdays` entry so hub `start_time` lands
   * on that day; settles off the hub like a one-shot once approved or expired.
   */
  scheduledDate?: string;
  /** Kid-facing hero line from an AI Hero Coach draft (PWA-only). */
  heroLine?: string;
  /** Optional AI-polished hero voice script (PWA-only; parent-editable). */
  voiceHeroScript?: string;
  /**
   * AI Hero Evolution — per-child art/class state (PWA IDB).
   * Hub wire built via evolutionSyncFragmentForChild when syncing.
   */
  evolutionByChildId?: Record<string, TaskEvolutionState>;
}

export interface TaskExecution {
  executionId: string;
  taskId: string;
  childId: string;
  hubId?: string;
  status: TaskStatus;
  pointsAwarded: number;
  completedAt: number; // Unix Epoch ms
  verifiedAt?: number;
  revokedReason?: string;
  idempotencyKey: string;
  /**
   * Quest title at completion time (PWA-only).
   * Survives deleted / legacy / not-yet-hydrated task defs so Review never shows
   * "Unknown quest" when the live TaskDefinition is missing.
   */
  taskTitle?: string;
  /**
   * AI Hero Coach battery checklist answers (PWA-only).
   * Keys are ProbeChecklistItem.id → parent yes/no at approve time.
   */
  checklistAnswers?: Record<string, boolean>;
  /** Kid start tap (Unix ms) when the hub reports it; drives Coach start latency. */
  startedAt?: number;
  /** Scheduled quest start (Unix ms, hub `start_time`) this execution belongs to. */
  questStartAt?: number;
  /** Hub outcome: `timeout` = countdown expired without a finish tap. */
  outcome?: 'completed' | 'timeout';
}

/** Prefer snapshotted title, then live task def — never blank in Review. */
export function resolveQuestTitle(
  execution: Pick<TaskExecution, 'taskId' | 'taskTitle'>,
  tasks: Iterable<Pick<TaskDefinition, 'id' | 'title'>>
): string {
  const snap = typeof execution.taskTitle === 'string' ? execution.taskTitle.trim() : '';
  if (snap) return snap;
  for (const t of tasks) {
    if (t.id === execution.taskId && t.title?.trim()) return t.title.trim();
  }
  return 'Unknown quest';
}

/** Normalize legacy IndexedDB / hard-coded tasks missing v2 fields. */
export function normalizeTaskDefinition(raw: Partial<TaskDefinition> & Pick<TaskDefinition, 'id' | 'title'>): TaskDefinition {
  return {
    id: raw.id,
    householdId: raw.householdId ?? 'hh-1',
    category: raw.category ?? 'CUSTOM',
    title: raw.title,
    basePoints: (() => {
      const rawPts = typeof raw.basePoints === 'number' && Number.isFinite(raw.basePoints)
        ? Math.floor(raw.basePoints)
        : 50;
      return Math.max(1, Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, rawPts));
    })(),
    cooldownSeconds: typeof raw.cooldownSeconds === 'number' ? raw.cooldownSeconds : 0,
    estimateDurationMinutes: (() => {
      if (typeof raw.estimateDurationMinutes !== 'number' || !Number.isFinite(raw.estimateDurationMinutes) || raw.estimateDurationMinutes <= 0) {
        return 15;
      }
      return Math.max(1, Math.min(240, Math.round(raw.estimateDurationMinutes)));
    })(),
    iconSlug: raw.iconSlug ?? 'star',
    isActive: raw.isActive !== false,
    reminderTime: raw.reminderTime && /^\d{2}:\d{2}$/.test(raw.reminderTime) ? raw.reminderTime : '08:00',
    repeatWeekdays: normalizeRepeatWeekdays(raw.repeatWeekdays),
    assignedChildIds: Array.isArray(raw.assignedChildIds) ? raw.assignedChildIds : [],
    hasVoiceNote: Boolean(raw.hasVoiceNote),
    voiceNoteId: raw.voiceNoteId,
    ...(typeof raw.voiceCdnUrl === 'string' && raw.voiceCdnUrl.startsWith('http')
      ? { voiceCdnUrl: raw.voiceCdnUrl }
      : {}),
    ...(raw.assessment && typeof raw.assessment === 'object' && raw.assessment.probeId
      ? { assessment: raw.assessment }
      : {}),
    ...(typeof raw.scheduledDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.scheduledDate)
      ? { scheduledDate: raw.scheduledDate }
      : {}),
    ...(typeof raw.heroLine === 'string' && raw.heroLine.trim()
      ? { heroLine: raw.heroLine.trim().slice(0, 160) }
      : {}),
    ...(typeof raw.voiceHeroScript === 'string' && raw.voiceHeroScript.trim()
      ? { voiceHeroScript: raw.voiceHeroScript.trim().slice(0, 280) }
      : {}),
    ...(raw.evolutionByChildId && typeof raw.evolutionByChildId === 'object'
      ? { evolutionByChildId: normalizeEvolutionByChildId(raw.evolutionByChildId) }
      : {}),
  };
}

function normalizeEvolutionByChildId(
  raw: Record<string, TaskEvolutionState>
): Record<string, TaskEvolutionState> | undefined {
  const out: Record<string, TaskEvolutionState> = {};
  for (const [childId, state] of Object.entries(raw)) {
    if (!childId || !state || typeof state !== 'object') continue;
    const status = state.status;
    if (
      status !== 'idle' &&
      status !== 'generating' &&
      status !== 'awaiting_approval' &&
      status !== 'ready' &&
      status !== 'failed' &&
      status !== 'rejected'
    ) {
      continue;
    }
    out[childId] = {
      status,
      updatedAt: typeof state.updatedAt === 'number' ? state.updatedAt : Date.now(),
      ...(typeof state.jobId === 'string' ? { jobId: state.jobId } : {}),
      ...(state.classId && (CLASS_CATALOG as string[]).includes(state.classId)
        ? { classId: state.classId }
        : {}),
      ...(typeof state.classLabel === 'string' ? { classLabel: state.classLabel.slice(0, 16) } : {}),
      ...(typeof state.congratsLine === 'string'
        ? { congratsLine: state.congratsLine.slice(0, 36) }
        : {}),
      ...(state.manifest && typeof state.manifest === 'object' ? { manifest: state.manifest } : {}),
      // Parent modal AI look — data URL, blob, or short CDN https (MQTT-safe).
      ...(typeof state.previewDataUrl === 'string' && isPersistedPreviewUrl(state.previewDataUrl)
        ? { previewDataUrl: state.previewDataUrl }
        : {}),
      ...(state.usedKitFallback === true ? { usedKitFallback: true } : {}),
      ...(typeof state.imageWarning === 'string'
        ? { imageWarning: state.imageWarning.slice(0, 280) }
        : {}),
      ...(typeof state.imageDebug === 'string'
        ? { imageDebug: state.imageDebug.slice(0, 2000) }
        : {}),
      ...(typeof state.error === 'string' ? { error: state.error.slice(0, 200) } : {}),
      ...(typeof state.facePurgedAt === 'number' ? { facePurgedAt: state.facePurgedAt } : {}),
      // First parent-approved look — base plate for daily outfit/gear variations.
      ...(typeof state.seedPreviewDataUrl === 'string' &&
      isPersistedPreviewUrl(state.seedPreviewDataUrl)
        ? { seedPreviewDataUrl: state.seedPreviewDataUrl }
        : {}),
      ...(typeof state.dailyOutfitForStartAt === 'number' &&
      Number.isFinite(state.dailyOutfitForStartAt)
        ? { dailyOutfitForStartAt: Math.floor(state.dailyOutfitForStartAt) }
        : {}),
      ...(typeof state.lastDailyOutfitGenAt === 'number' &&
      Number.isFinite(state.lastDailyOutfitGenAt)
        ? { lastDailyOutfitGenAt: Math.floor(state.lastDailyOutfitGenAt) }
        : {}),
      ...(typeof state.dailyOutfitPendingStartAt === 'number' &&
      Number.isFinite(state.dailyOutfitPendingStartAt)
        ? { dailyOutfitPendingStartAt: Math.floor(state.dailyOutfitPendingStartAt) }
        : {}),
    };
  }
  return Object.keys(out).length ? out : undefined;
}

export function compareTasksByReminderTime(a: TaskDefinition, b: TaskDefinition): number {
  return a.reminderTime.localeCompare(b.reminderTime) || a.title.localeCompare(b.title);
}

/** Empty assignee list means unassigned (applies to no one) — prevents shared-quest fan-out races. */
export function taskAppliesToChild(task: TaskDefinition, childId: string): boolean {
  if (task.assignedChildIds.length === 0) return false;
  return task.assignedChildIds.includes(childId);
}

/** Assignees that still exist in the household (drops deleted-child orphans). */
export function livingAssignedChildIds(
  task: TaskDefinition,
  livingChildIds: Iterable<string>
): string[] {
  const living = livingChildIds instanceof Set ? livingChildIds : new Set(livingChildIds);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of task.assignedChildIds) {
    if (!living.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * True when Save should start Adventure Art for this quest.
 * Pre-defined templates keep their title unchanged — still need a first look.
 * beginForTask is idempotent for kids who already have generating/ready/etc.
 */
export function questNeedsAdventureArtKick(
  task: TaskDefinition,
  livingChildIds: Iterable<string>
): boolean {
  const assignees = livingAssignedChildIds(task, livingChildIds);
  if (assignees.length === 0) return false;
  return assignees.some((id) => {
    const status = task.evolutionByChildId?.[id]?.status;
    return !status || status === 'idle';
  });
}

/**
 * Quests accordion section id for a task (multi-kid household).
 * Single living assignee → that child id; 2+ → `shared`; none → `unassigned`.
 */
export function questAccordionSectionId(
  task: TaskDefinition,
  livingChildIds: Iterable<string>
): string {
  const living = livingAssignedChildIds(task, livingChildIds);
  if (living.length === 0) return 'unassigned';
  if (living.length >= 2) return 'shared';
  return living[0]!;
}

/**
 * Adventure art still baking or waiting on parent “Use this”.
 * UI / inbox helper — hub membership is gated separately by
 * evolutionSyncFragmentForChild (ready + manifest) in HouseholdQuestSync (I2).
 */
export function isQuestPendingAdventureArt(
  task: TaskDefinition,
  childId: string
): boolean {
  const status = task.evolutionByChildId?.[childId]?.status;
  return status === 'generating' || status === 'awaiting_approval';
}

function isParentApprovedExecution(e: TaskExecution): boolean {
  return e.status === 'APPROVED' || e.status === 'AUTO_APPROVED';
}

/**
 * One-shot quest fully settled by parent approval in Review.
 * Omit from hub sync + Quests — history lives on the Review page.
 */
export function isOneShotQuestSettledByParent(
  task: TaskDefinition,
  executions: TaskExecution[],
  livingChildIds: Iterable<string>,
  nowMs: number = Date.now()
): boolean {
  if (task.scheduledDate) {
    return isDatedQuestSettled(task, task.scheduledDate, executions, livingChildIds, nowMs);
  }
  if (task.repeatWeekdays.length > 0) return false;
  const living = livingAssignedChildIds(task, livingChildIds);
  if (living.length === 0) return false;
  return living.every((childId) =>
    executions.some(
      (e) =>
        e.taskId === task.id &&
        e.childId === childId &&
        isParentApprovedExecution(e)
    )
  );
}

/** Local midnight (ms) of a `YYYY-MM-DD` day, or NaN. */
export function localDayStartMs(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return NaN;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

/** `YYYY-MM-DD` for the local calendar day containing `ms`. */
export function localIsoDate(ms: number): string {
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

/** Days after a dated quest's day that a late finish/review still keeps it on the hub. */
export const DATED_QUEST_GRACE_DAYS = 1;

/**
 * A dated quest (single weekday + scheduledDate) is done once every assignee has an
 * approved completion on/after its day, or once its day + grace has passed — so the
 * weekday repeat used to pin `start_time` never fires it again next week.
 */
function isDatedQuestSettled(
  task: TaskDefinition,
  scheduledDate: string,
  executions: TaskExecution[],
  livingChildIds: Iterable<string>,
  nowMs: number
): boolean {
  const dayStart = localDayStartMs(scheduledDate);
  if (!Number.isFinite(dayStart)) return false;
  const expiry = new Date(dayStart);
  expiry.setDate(expiry.getDate() + 1 + DATED_QUEST_GRACE_DAYS);
  if (nowMs >= expiry.getTime()) return true;
  const living = livingAssignedChildIds(task, livingChildIds);
  if (living.length === 0) return false;
  return living.every((childId) =>
    executions.some(
      (e) =>
        e.taskId === task.id &&
        e.childId === childId &&
        isParentApprovedExecution(e) &&
        e.completedAt >= dayStart
    )
  );
}

/**
 * Hide from the Quests page after parent approves a completion:
 * - One-shot → gone for good (Review history)
 * - Recurring → hidden for the rest of the local day; back tomorrow
 */
export function shouldHideQuestFromQuestsPage(
  task: TaskDefinition,
  executions: TaskExecution[],
  livingChildIds: Iterable<string>,
  nowMs: number = Date.now()
): boolean {
  if (isOneShotQuestSettledByParent(task, executions, livingChildIds, nowMs)) {
    return true;
  }
  if (task.repeatWeekdays.length === 0) return false;

  const living = livingAssignedChildIds(task, livingChildIds);
  if (living.length === 0) return false;
  const today = new Date(nowMs).toDateString();
  return living.every((childId) =>
    executions.some(
      (e) =>
        e.taskId === task.id &&
        e.childId === childId &&
        isParentApprovedExecution(e) &&
        new Date(e.completedAt).toDateString() === today
    )
  );
}

/** Summary for Quests list chrome — never counts kids who left the household. */
export function formatAssigneeSummary(
  task: TaskDefinition,
  livingChildIds: Iterable<string>
): string {
  if (task.assignedChildIds.length === 0) return 'Unassigned';
  const living = livingAssignedChildIds(task, livingChildIds);
  if (living.length === 0) return 'Unassigned';
  if (living.length === 1) return '1 child';
  return `${living.length} children`;
}

/** Drop a removed child from every task; empty list means unassigned. */
export function scrubChildFromTasks(
  tasks: TaskDefinition[],
  removedChildId: string
): TaskDefinition[] {
  return tasks.map((task) => {
    if (!task.assignedChildIds.includes(removedChildId)) return task;
    return normalizeTaskDefinition({
      ...task,
      assignedChildIds: task.assignedChildIds.filter((id) => id !== removedChildId),
    });
  });
}


function normalizeRepeatWeekdays(raw: unknown): WeekdayIndex[] {
  if (!Array.isArray(raw)) return [...ALL_WEEKDAYS];
  const seen = new Set<WeekdayIndex>();
  const out: WeekdayIndex[] = [];
  for (const v of raw) {
    const n = typeof v === 'number' ? v : Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 6) continue;
    const day = n as WeekdayIndex;
    if (seen.has(day)) continue;
    seen.add(day);
    out.push(day);
  }
  out.sort((a, b) => a - b);
  return out;
}

/** Bit0=Mon … bit6=Sun for hub MQTT payload. */
export function repeatWeekdaysToMask(days: Iterable<WeekdayIndex>): number {
  let mask = 0;
  for (const d of days) {
    if (d >= 0 && d <= 6) mask |= 1 << d;
  }
  return mask & 0x7f;
}

export function formatRepeatSummary(days: WeekdayIndex[]): string {
  if (days.length === 0) return 'Once';
  if (days.length === 7) return 'Every day';
  const set = new Set(days);
  const weekdays = [0, 1, 2, 3, 4];
  const weekend = [5, 6];
  if (weekdays.every((d) => set.has(d as WeekdayIndex)) && days.length === 5) return 'Weekdays';
  if (weekend.every((d) => set.has(d as WeekdayIndex)) && days.length === 2) return 'Weekends';
  return days.map((d) => WEEKDAY_LABELS[d]).join(' ');
}

/**
 * Next Unix seconds for HH:mm on a selected weekday (local TZ).
 * Empty days → next clock time today/tomorrow (one-shot).
 * JS Date.getDay(): 0=Sun…6=Sat → convert to Mon=0…Sun=6.
 */
export function nextReminderUnixSeconds(
  reminderTime: string,
  repeatWeekdays: WeekdayIndex[],
  nowMs: number = Date.now()
): number {
  const match = /^(\d{2}):(\d{2})$/.exec(reminderTime);
  const hour = match ? Number(match[1]) : 8;
  const minute = match ? Number(match[2]) : 0;
  const now = new Date(nowMs);

  const jsDayToMonIndex = (jsDay: number): WeekdayIndex =>
    (((jsDay + 6) % 7) as WeekdayIndex); // Sun0→6, Mon1→0, …

  if (repeatWeekdays.length === 0) {
    const target = new Date(now);
    target.setHours(hour, minute, 0, 0);
    if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
    return Math.floor(target.getTime() / 1000);
  }

  const allowed = new Set(repeatWeekdays);
  for (let offset = 0; offset < 8; offset++) {
    const candidate = new Date(now);
    candidate.setDate(now.getDate() + offset);
    candidate.setHours(hour, minute, 0, 0);
    if (candidate.getTime() <= now.getTime()) continue;
    if (allowed.has(jsDayToMonIndex(candidate.getDay()))) {
      return Math.floor(candidate.getTime() / 1000);
    }
  }
  // Fallback: one week out
  const fallback = new Date(now);
  fallback.setDate(now.getDate() + 7);
  fallback.setHours(hour, minute, 0, 0);
  return Math.floor(fallback.getTime() / 1000);
}

/** Lead time before quest start to bake a fresh daily outfit (exactly 1 hour). */
export const ADVENTURE_ART_DAILY_LEAD_SEC = 60 * 60;

/**
 * Next Unix seconds when a recurring quest should regenerate outfit/gear art.
 * = next occurrence start − 1 hour. One-shot quests → null (no daily regen).
 * If that slot is already past, walks forward to the following occurrence.
 */
export function nextAdventureArtGenUnixSeconds(
  reminderTime: string,
  repeatWeekdays: WeekdayIndex[],
  nowMs: number = Date.now()
): number | null {
  if (repeatWeekdays.length === 0) return null;
  let searchFromMs = nowMs;
  for (let i = 0; i < 16; i++) {
    const startAt = nextReminderUnixSeconds(reminderTime, repeatWeekdays, searchFromMs);
    const genAt = startAt - ADVENTURE_ART_DAILY_LEAD_SEC;
    if (genAt * 1000 > nowMs) {
      return genAt;
    }
    // Past the T−1h window for this start — try the occurrence after it.
    searchFromMs = startAt * 1000 + 1;
  }
  return null;
}

/**
 * Quest start (Unix seconds) that a daily outfit genAt belongs to.
 * genAt is always start − ADVENTURE_ART_DAILY_LEAD_SEC.
 */
export function adventureArtStartForGenAt(genAtUnix: number): number {
  return genAtUnix + ADVENTURE_ART_DAILY_LEAD_SEC;
}

/** Clamp a quest reward to the closed-economy parent pool remaining for assignees.
 *  When the pool is empty, returns 0 so callers can block creating/saving overspend. */
export function clampQuestBasePoints(points: number, parentPointsRemaining: number): number {
  const remaining = Math.max(
    0,
    Math.min(
      PointLedger.TOTAL_HOUSEHOLD_ECONOMY,
      Math.floor(Number.isFinite(parentPointsRemaining) ? parentPointsRemaining : 0)
    )
  );
  if (remaining <= 0) return 0;
  const raw = Number.isFinite(points) ? Math.floor(points) : 1;
  return Math.max(1, Math.min(remaining, raw));
}

export class ChoreTask {
  constructor(public readonly def: TaskDefinition) {
    if (
      !Number.isFinite(def.basePoints) ||
      def.basePoints < 1 ||
      def.basePoints > PointLedger.TOTAL_HOUSEHOLD_ECONOMY
    ) {
      throw new Error(
        `Base points must be between 1 and ${PointLedger.TOTAL_HOUSEHOLD_ECONOMY}`
      );
    }
  }

  public isCooldownActive(lastCompletionEpochMs: number, currentEpochMs: number): boolean {
    const elapsedSeconds = Math.floor((currentEpochMs - lastCompletionEpochMs) / 1000);
    return elapsedSeconds < this.def.cooldownSeconds;
  }

  public createExecution(
    childId: string,
    idempotencyKey: string,
    hubId?: string
  ): TaskExecution {
    return {
      executionId: crypto.randomUUID(),
      taskId: this.def.id,
      childId,
      hubId,
      status: 'PENDING_APPROVAL',
      pointsAwarded: this.def.basePoints,
      completedAt: Date.now(),
      idempotencyKey,
      taskTitle: this.def.title,
    };
  }
}
