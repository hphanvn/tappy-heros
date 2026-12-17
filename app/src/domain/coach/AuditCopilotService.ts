/**
 * Parent audit hints — rule-based likelihood signals (not accusations).
 */

import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import { estimateCompletionLagSeconds } from './CoachOutcomeService.js';

export type AuditHintTone = 'solid' | 'review' | 'caution';

export type AuditHintCode =
  | 'oftenUndone'
  | 'lateNight'
  | 'lateStart'
  | 'cleanHistory'
  | 'quickTap'
  | 'quickCheck';

export interface AuditHint {
  tone: AuditHintTone;
  /** Stable id for UI translation (`audit.hints.<code>`). */
  code: AuditHintCode;
  /** Interpolation values for the translated detail line. */
  vars?: Record<string, number>;
  /** Parent-facing short label */
  label: string;
  /** One-line why */
  detail: string;
}

function hourOf(ms: number): number {
  return new Date(ms).getHours();
}

/**
 * Score a pending execution for parent Review UI.
 * Uses history for the same child+task when available.
 */
export function hintForPendingExecution(
  execution: TaskExecution,
  task: TaskDefinition | undefined,
  history: TaskExecution[]
): AuditHint {
  const sameTaskHistory = history.filter(
    (h) =>
      h.childId === execution.childId &&
      h.taskId === execution.taskId &&
      h.executionId !== execution.executionId &&
      (h.status === 'APPROVED' ||
        h.status === 'AUTO_APPROVED' ||
        h.status === 'REVOKED')
  );
  const recent = sameTaskHistory.slice(0, 8);
  const revokes = recent.filter((h) => h.status === 'REVOKED').length;
  const completes = recent.filter(
    (h) => h.status === 'APPROVED' || h.status === 'AUTO_APPROVED'
  ).length;
  const revokeRate = recent.length > 0 ? revokes / recent.length : 0;

  const latency = estimateCompletionLagSeconds(task, execution.completedAt);
  const lateNight = hourOf(execution.completedAt) >= 22 || hourOf(execution.completedAt) < 5;
  const windowMin = task?.estimateDurationMinutes ?? 15;
  const veryLateStart = latency != null && latency > windowMin * 60;

  if (revokeRate >= 0.5 && recent.length >= 2) {
    return {
      tone: 'caution',
      code: 'oftenUndone',
      vars: { revokes, total: recent.length },
      label: 'Often undone lately',
      detail: `${revokes} of last ${recent.length} for this quest were undone — worth a quick check.`,
    };
  }
  if (veryLateStart && lateNight) {
    return {
      tone: 'review',
      code: 'lateNight',
      label: 'Worth a look',
      detail: 'Finished long after the reminder, late at night — confirm it was a real finish.',
    };
  }
  if (veryLateStart) {
    return {
      tone: 'review',
      code: 'lateStart',
      label: 'Worth a look',
      detail: 'Started well after the reminder time — still may be fine.',
    };
  }
  if (completes >= 2 && revokeRate === 0) {
    return {
      tone: 'solid',
      code: 'cleanHistory',
      label: 'Looks solid',
      detail: 'Recent history for this quest has been clean.',
    };
  }
  if (latency != null && latency <= 120) {
    return {
      tone: 'solid',
      code: 'quickTap',
      label: 'Looks solid',
      detail: 'Tapped soon after the reminder — typical honest finish.',
    };
  }
  return {
    tone: 'review',
    code: 'quickCheck',
    label: 'Quick check',
    detail: 'No strong signal either way — approve if it matches what you saw.',
  };
}

export function buildAuditHints(
  pending: TaskExecution[],
  tasks: TaskDefinition[],
  allExecutions: TaskExecution[]
): Map<string, AuditHint> {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const map = new Map<string, AuditHint>();
  for (const ex of pending) {
    map.set(
      ex.executionId,
      hintForPendingExecution(ex, taskById.get(ex.taskId), allExecutions)
    );
  }
  return map;
}
