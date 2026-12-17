/**
 * Recurring-quest daily outfit/gear schedule — pure helpers (no React / timers).
 * Gen fires exactly 1 hour before the next occurrence start, from the first
 * parent-approved seed plate.
 */

import type { TaskDefinition } from '../entities/ChoreTask.js';
import {
  ADVENTURE_ART_DAILY_LEAD_SEC,
  adventureArtStartForGenAt,
  livingAssignedChildIds,
  nextAdventureArtGenUnixSeconds,
  nextReminderUnixSeconds,
} from '../entities/ChoreTask.js';
import type { TaskEvolutionState } from './types.js';

export { ADVENTURE_ART_DAILY_LEAD_SEC, adventureArtStartForGenAt, nextAdventureArtGenUnixSeconds };

export interface DailyOutfitJob {
  taskId: string;
  childId: string;
  /** Unix seconds when generation should fire (start − 1h). */
  genAt: number;
  /** Unix seconds of the quest start this outfit is for. */
  forStartAt: number;
}

function isRecurringReadyWithSeed(
  task: TaskDefinition,
  childId: string
): TaskEvolutionState | null {
  if (task.repeatWeekdays.length === 0) return null;
  if (!task.isActive) return null;
  if (!task.assignedChildIds.includes(childId)) return null;
  const state = task.evolutionByChildId?.[childId];
  if (!state || state.status !== 'ready') return null;
  if (!state.seedPreviewDataUrl?.startsWith('data:image/')) return null;
  if (!state.manifest) return null;
  // Silent daily job already running for some start — don't double-queue.
  if (typeof state.dailyOutfitPendingStartAt === 'number') return null;
  return state;
}

/**
 * When now is inside [start−1h, start) and we have no outfit for that start,
 * fire immediately (tab was asleep past the exact timer).
 */
function findCatchUpJob(
  task: TaskDefinition,
  childId: string,
  state: TaskEvolutionState,
  nowSec: number,
  nowMs: number
): DailyOutfitJob | null {
  const nextStart = nextReminderUnixSeconds(task.reminderTime, task.repeatWeekdays, nowMs);
  const windowOpen = nextStart - ADVENTURE_ART_DAILY_LEAD_SEC;
  if (nowSec < windowOpen || nowSec >= nextStart) return null;
  if (state.dailyOutfitForStartAt === nextStart) return null;
  return {
    taskId: task.id,
    childId,
    genAt: windowOpen,
    forStartAt: nextStart,
  };
}

/**
 * Jobs whose T−1h window is due now and not yet baked for that start.
 * Prefer catch-up inside [start−1h, start); otherwise a genAt ≤ now.
 */
export function listDueDailyOutfitJobs(
  tasks: ReadonlyArray<TaskDefinition>,
  livingChildIds: Iterable<string>,
  nowMs: number = Date.now()
): DailyOutfitJob[] {
  const living = livingChildIds instanceof Set ? livingChildIds : new Set(livingChildIds);
  const nowSec = Math.floor(nowMs / 1000);
  const out: DailyOutfitJob[] = [];
  const seen = new Set<string>();

  for (const task of tasks) {
    for (const childId of livingAssignedChildIds(task, living)) {
      const state = isRecurringReadyWithSeed(task, childId);
      if (!state) continue;

      const key = `${task.id}:${childId}`;
      const catchUp = findCatchUpJob(task, childId, state, nowSec, nowMs);
      if (catchUp) {
        if (!seen.has(key)) {
          seen.add(key);
          out.push(catchUp);
        }
        continue;
      }

      const genAt = nextAdventureArtGenUnixSeconds(
        task.reminderTime,
        task.repeatWeekdays,
        nowMs
      );
      if (genAt == null || genAt > nowSec) continue;
      if (state.dailyOutfitForStartAt === adventureArtStartForGenAt(genAt)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        taskId: task.id,
        childId,
        genAt,
        forStartAt: adventureArtStartForGenAt(genAt),
      });
    }
  }
  return out;
}

/**
 * Earliest future genAt across all recurring ready+seed kids (for setTimeout).
 * null when nothing scheduled.
 */
export function nextDailyOutfitFireMs(
  tasks: ReadonlyArray<TaskDefinition>,
  livingChildIds: Iterable<string>,
  nowMs: number = Date.now()
): number | null {
  const living = livingChildIds instanceof Set ? livingChildIds : new Set(livingChildIds);
  let soonest: number | null = null;
  for (const task of tasks) {
    for (const childId of livingAssignedChildIds(task, living)) {
      if (!isRecurringReadyWithSeed(task, childId)) continue;
      const genAt = nextAdventureArtGenUnixSeconds(
        task.reminderTime,
        task.repeatWeekdays,
        nowMs
      );
      if (genAt == null) continue;
      const ms = genAt * 1000;
      if (ms <= nowMs) continue;
      if (soonest == null || ms < soonest) soonest = ms;
    }
  }
  return soonest;
}

/** True when this child already has a daily outfit for the given start. */
export function alreadyHasDailyOutfitForStart(
  state: TaskEvolutionState | undefined,
  forStartAt: number
): boolean {
  return state?.dailyOutfitForStartAt === forStartAt;
}
