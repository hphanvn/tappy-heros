/**
 * Build PersonalityEngine inputs from real TaskExecution + TaskDefinition.assessment.
 */

import type { AgeBracket } from '../entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import { findProbeById } from './batteries/mirrorWeekA.js';
import { buildCapabilityProfile } from './PersonalityEngine.js';
import type {
  ChildCapabilityProfile,
  ProbeOutcomeInput,
  TaskAssessmentMeta,
} from './types.js';

export function checklistRatioFromAnswers(
  checklist: Array<{ id: string }> | undefined,
  answers: Record<string, boolean> | undefined
): number {
  if (!checklist || checklist.length === 0) {
    return 0.5;
  }
  if (!answers) {
    return 0.5;
  }
  // Unanswered items are neutral (0.5): a skipped answer is neither yes nor no.
  let sum = 0;
  for (const item of checklist) {
    const answer = answers[item.id];
    if (answer === true) sum += 1;
    else if (answer !== false) sum += 0.5;
  }
  return sum / checklist.length;
}

export function resolveAssessment(
  task: TaskDefinition | undefined
): TaskAssessmentMeta | undefined {
  if (task?.assessment?.probeId) return task.assessment;
  return undefined;
}

/**
 * Seconds from today's reminder time to completion (finish lag), or null.
 * For Review/Activity copy only — not a start-latency signal for scoring.
 */
export function estimateCompletionLagSeconds(
  task: TaskDefinition | undefined,
  completedAtMs: number
): number | null {
  if (!task?.reminderTime || !/^\d{2}:\d{2}$/.test(task.reminderTime)) return null;
  const [hh, mm] = task.reminderTime.split(':').map((x) => parseInt(x, 10));
  const start = new Date(completedAtMs);
  start.setHours(hh, mm, 0, 0);
  if (start.getTime() > completedAtMs + 5 * 60 * 1000) {
    start.setDate(start.getDate() - 1);
  }
  const lag = Math.round((completedAtMs - start.getTime()) / 1000);
  if (!Number.isFinite(lag)) return null;
  if (lag < -300) return null;
  return Math.max(0, lag);
}

function isTimestamp(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

/**
 * Start latency (seconds) = kid start tap − quest start time.
 * Completion time is not a start signal, so without a recorded start tap → null
 * (PersonalityEngine scores unknown latency as neutral).
 */
export function estimateStartLatencySeconds(
  task: TaskDefinition | undefined,
  execution: Pick<TaskExecution, 'startedAt' | 'questStartAt'>
): number | null {
  const startedAt = execution.startedAt;
  if (!isTimestamp(startedAt)) return null;

  let questStart: number | null = isTimestamp(execution.questStartAt)
    ? execution.questStartAt
    : null;
  if (questStart == null) {
    if (!task?.reminderTime || !/^\d{2}:\d{2}$/.test(task.reminderTime)) return null;
    const [hh, mm] = task.reminderTime.split(':').map((x) => parseInt(x, 10));
    const start = new Date(startedAt);
    start.setHours(hh, mm, 0, 0);
    // Tap shortly before midnight-wrapped reminder belongs to the previous day's start.
    if (start.getTime() > startedAt + 5 * 60 * 1000) {
      start.setDate(start.getDate() - 1);
    }
    questStart = start.getTime();
  }

  const latency = Math.round((startedAt - questStart) / 1000);
  if (!Number.isFinite(latency)) return null;
  if (latency < -300) return null;
  return Math.max(0, latency);
}

/** Hub countdown expired without a finish tap. */
export function isTimedOutExecution(execution: Pick<TaskExecution, 'outcome'>): boolean {
  return execution.outcome === 'timeout';
}

export function executionToProbeOutcome(
  execution: TaskExecution,
  task: TaskDefinition | undefined,
  ageBracket: AgeBracket
): ProbeOutcomeInput | null {
  const assessment = resolveAssessment(task);
  if (!assessment) return null;

  const probe = findProbeById(assessment.probeId);
  const windowMinutes =
    task?.estimateDurationMinutes ?? probe?.estimateDurationMinutes ?? 10;
  const timedOut = isTimedOutExecution(execution);
  const revoked = execution.status === 'REVOKED';
  const completed =
    !timedOut &&
    (execution.status === 'APPROVED' || execution.status === 'AUTO_APPROVED');

  return {
    probeId: assessment.probeId,
    taskId: execution.taskId,
    executionId: execution.executionId,
    completed,
    timedOut,
    revoked,
    startLatencySeconds: estimateStartLatencySeconds(task, execution),
    checklistRatio: checklistRatioFromAnswers(
      assessment.checklist,
      execution.checklistAnswers
    ),
    windowMinutes,
    primaryTrait: assessment.primaryTrait,
    secondaryTrait: assessment.secondaryTrait,
    ageBracket,
    observedAt: execution.completedAt,
    battery: assessment.battery,
  };
}

export function rebuildProfileFromExecutions(input: {
  childId: string;
  householdId: string;
  ageBracket: AgeBracket;
  executions: TaskExecution[];
  tasks: TaskDefinition[];
  parentPriors?: string[];
  nowMs?: number;
}): ChildCapabilityProfile {
  const taskById = new Map(input.tasks.map((t) => [t.id, t]));
  const outcomes: ProbeOutcomeInput[] = [];
  for (const ex of input.executions) {
    if (ex.childId !== input.childId) continue;
    if (
      ex.status !== 'APPROVED' &&
      ex.status !== 'AUTO_APPROVED' &&
      ex.status !== 'REVOKED' &&
      !isTimedOutExecution(ex)
    ) {
      continue;
    }
    const outcome = executionToProbeOutcome(ex, taskById.get(ex.taskId), input.ageBracket);
    if (outcome) outcomes.push(outcome);
  }
  return buildCapabilityProfile({
    childId: input.childId,
    householdId: input.householdId,
    ageBracket: input.ageBracket,
    parentPriors: input.parentPriors,
    outcomes,
    nowMs: input.nowMs,
  });
}
