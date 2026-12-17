/**
 * Kid detail presentation: completed quests timeline + Strength / Improvement labels.
 */

import type { AgeBracket } from '../entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import { estimateCompletionLagSeconds } from './CoachOutcomeService.js';
import { TRAIT_LABELS, type ChildCapabilityProfile, type TraitId } from './types.js';

export interface ChildTaskHistoryItem {
  executionId: string;
  taskId: string;
  title: string;
  status: TaskExecution['status'];
  pointsAwarded: number;
  completedAt: number;
  /** Human label for when it finished */
  completedLabel: string;
  /**
   * Estimated minutes from reminder → completion when known;
   * otherwise quest window minutes as allotted time.
   */
  finishMinutes: number | null;
  finishLabel: string;
  isAssessment: boolean;
}

function formatWhen(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function buildChildTaskHistory(
  childId: string,
  executions: TaskExecution[],
  tasks: TaskDefinition[],
  limit = 40
): ChildTaskHistoryItem[] {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const rows = executions
    .filter((ex) => ex.childId === childId)
    .filter(
      (ex) =>
        ex.status === 'APPROVED' ||
        ex.status === 'AUTO_APPROVED' ||
        ex.status === 'REVOKED' ||
        ex.status === 'PENDING_APPROVAL'
    )
    .sort((a, b) => b.completedAt - a.completedAt)
    .slice(0, limit);

  return rows.map((ex) => {
    const task = taskById.get(ex.taskId);
    const latencySec = estimateCompletionLagSeconds(task, ex.completedAt);
    const finishMinutes =
      latencySec != null ? Math.max(1, Math.round(latencySec / 60)) : null;
    const allotted = task?.estimateDurationMinutes ?? null;
    let finishLabel: string;
    if (finishMinutes != null) {
      finishLabel = `Finished in ~${finishMinutes} min`;
    } else if (allotted != null) {
      finishLabel = `Window ${allotted} min`;
    } else {
      finishLabel = 'Time n/a';
    }
    return {
      executionId: ex.executionId,
      taskId: ex.taskId,
      title: task?.title ?? 'Quest',
      status: ex.status,
      pointsAwarded: ex.pointsAwarded,
      completedAt: ex.completedAt,
      completedLabel: formatWhen(ex.completedAt),
      finishMinutes,
      finishLabel,
      isAssessment: Boolean(task?.assessment?.probeId),
    };
  });
}

export interface StrengthImprovementView {
  strengths: Array<{ traitId: TraitId; label: string; scorePct: number }>;
  improvements: Array<{ traitId: TraitId; label: string; scorePct: number }>;
  hasProfile: boolean;
}

/** Map coach profile → parent-safe Strength / Improvement chips (never “weakness”). */
export function strengthImprovementFromProfile(
  profile: ChildCapabilityProfile | null | undefined
): StrengthImprovementView {
  if (!profile) {
    return { strengths: [], improvements: [], hasProfile: false };
  }
  const byId = new Map(profile.traits.map((t) => [t.traitId, t]));
  const strengths = profile.strengths.map((id) => {
    const t = byId.get(id);
    return {
      traitId: id,
      label: TRAIT_LABELS[id],
      scorePct: Math.round((t?.score ?? 0) * 100),
    };
  });
  const improvements = profile.growthAreas.map((id) => {
    const t = byId.get(id);
    return {
      traitId: id,
      label: TRAIT_LABELS[id],
      scorePct: Math.round((t?.score ?? 0) * 100),
    };
  });
  return { strengths, improvements, hasProfile: true };
}

export function emptyProfileHint(ageBracket: AgeBracket): string {
  void ageBracket;
  return 'Run Hero Mirror Week in AI Hero Coach, then approve trials in Review to unlock Strength & Improvement.';
}
