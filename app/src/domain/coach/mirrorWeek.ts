/**
 * Hero Mirror Week progress for one child — which probe trials are done, waiting
 * for review, missed, or still ahead. Drives the Coach tab card and the
 * one-week-at-a-time guard.
 * @see docs/tech-design/ai-hero-coach-personality-quest-battery.md §7.2
 */

import {
  DATED_QUEST_GRACE_DAYS,
  localDayStartMs,
  localIsoDate,
  type TaskDefinition,
  type TaskExecution,
} from '../entities/ChoreTask.js';
import { probeTaskId } from './probeToTask.js';

export type MirrorProbeStatus = 'done' | 'review' | 'today' | 'upcoming' | 'missed';

export interface MirrorProbeProgress {
  taskId: string;
  probeId: string;
  title: string;
  scheduledDate: string;
  reminderTime: string;
  status: MirrorProbeStatus;
}

export interface MirrorWeekProgress {
  childId: string;
  startDate: string;
  endDate: string;
  /** True while any trial is still ahead or waiting for parent review. */
  active: boolean;
  total: number;
  doneCount: number;
  reviewCount: number;
  missedCount: number;
  probes: MirrorProbeProgress[];
}

function isMirrorProbeTaskForChild(task: TaskDefinition, childId: string): boolean {
  const a = task.assessment;
  if (!a || a.battery !== 'MIRROR_WEEK_A' || !task.scheduledDate) return false;
  if (!task.assignedChildIds.includes(childId)) return false;
  return task.id === probeTaskId(childId, a.probeId);
}

function probeStatus(
  task: TaskDefinition,
  childId: string,
  executions: TaskExecution[],
  nowMs: number
): MirrorProbeStatus {
  const dayStart = localDayStartMs(task.scheduledDate!);
  const mine = executions.filter(
    (e) => e.taskId === task.id && e.childId === childId && e.completedAt >= dayStart
  );
  if (mine.some((e) => e.status === 'APPROVED' || e.status === 'AUTO_APPROVED')) return 'done';
  if (mine.some((e) => e.status === 'PENDING_APPROVAL')) return 'review';
  const expiry = new Date(dayStart);
  expiry.setDate(expiry.getDate() + 1 + DATED_QUEST_GRACE_DAYS);
  if (nowMs >= expiry.getTime()) return 'missed';
  if (localIsoDate(nowMs) === task.scheduledDate) return 'today';
  return nowMs < dayStart ? 'upcoming' : 'missed';
}

/** Latest Mirror Week for a child, or null when none was ever started. */
export function mirrorWeekProgress(
  childId: string,
  tasks: TaskDefinition[],
  executions: TaskExecution[],
  nowMs: number = Date.now()
): MirrorWeekProgress | null {
  const probeTasks = tasks
    .filter((t) => isMirrorProbeTaskForChild(t, childId))
    .sort(
      (a, b) =>
        a.scheduledDate!.localeCompare(b.scheduledDate!) ||
        a.reminderTime.localeCompare(b.reminderTime)
    );
  if (probeTasks.length === 0) return null;

  const probes: MirrorProbeProgress[] = probeTasks.map((task) => ({
    taskId: task.id,
    probeId: task.assessment!.probeId,
    title: task.title,
    scheduledDate: task.scheduledDate!,
    reminderTime: task.reminderTime,
    status: probeStatus(task, childId, executions, nowMs),
  }));

  const count = (s: MirrorProbeStatus) => probes.filter((p) => p.status === s).length;
  return {
    childId,
    startDate: probes[0]!.scheduledDate,
    endDate: probes[probes.length - 1]!.scheduledDate,
    active: probes.some(
      (p) => p.status === 'upcoming' || p.status === 'today' || p.status === 'review'
    ),
    total: probes.length,
    doneCount: count('done'),
    reviewCount: count('review'),
    missedCount: count('missed'),
    probes,
  };
}

/** One Mirror Week at a time per child. */
export function canStartMirrorWeek(
  childId: string,
  tasks: TaskDefinition[],
  executions: TaskExecution[],
  nowMs: number = Date.now()
): boolean {
  return !mirrorWeekProgress(childId, tasks, executions, nowMs)?.active;
}
