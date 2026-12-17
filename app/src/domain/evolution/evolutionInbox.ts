/**
 * Parent-facing Evolution inbox — pending art approvals across quests.
 * Arch §1.1 step 7–8: parent Approve before READY sync to hub.
 */

import {
  livingAssignedChildIds,
  type TaskDefinition,
} from '../entities/ChoreTask.js';
import type { TaskEvolutionState, TaskEvolutionUiStatus } from './types.js';

export interface EvolutionInboxItem {
  taskId: string;
  questTitle: string;
  childId: string;
  status: TaskEvolutionUiStatus;
  classLabel?: string;
  congratsLine?: string;
  classId?: string;
  /** Parent modal PNG data URL when available. */
  previewDataUrl?: string;
  /** TEMP EVO DEBUG */
  imageDebug?: string;
  usedKitFallback?: boolean;
  imageWarning?: string;
  error?: string;
  updatedAt: number;
}

export function collectEvolutionInbox(
  tasks: TaskDefinition[],
  livingChildIds: string[],
  statuses: TaskEvolutionUiStatus[] = ['awaiting_approval', 'generating', 'failed']
): EvolutionInboxItem[] {
  const living = new Set(livingChildIds.filter(Boolean));
  const want = new Set(statuses);
  const items: EvolutionInboxItem[] = [];

  for (const task of tasks) {
    const assignees = livingAssignedChildIds(task, living);
    for (const childId of assignees) {
      const evo = task.evolutionByChildId?.[childId] as TaskEvolutionState | undefined;
      if (!evo || !want.has(evo.status)) continue;
      items.push({
        taskId: task.id,
        questTitle: task.title,
        childId,
        status: evo.status,
        classLabel: evo.classLabel,
        congratsLine: evo.congratsLine,
        classId: evo.classId,
        previewDataUrl: evo.previewDataUrl,
        imageDebug: evo.imageDebug,
        usedKitFallback: evo.usedKitFallback,
        imageWarning: evo.imageWarning,
        error: evo.error,
        updatedAt: evo.updatedAt ?? 0,
      });
    }
  }

  return items.sort((a, b) => {
    const rank = (s: TaskEvolutionUiStatus) =>
      s === 'awaiting_approval' ? 0 : s === 'failed' ? 1 : 2;
    const dr = rank(a.status) - rank(b.status);
    if (dr !== 0) return dr;
    return b.updatedAt - a.updatedAt;
  });
}

export function countAwaitingEvolutionApproval(
  tasks: TaskDefinition[],
  livingChildIds: string[]
): number {
  return collectEvolutionInbox(tasks, livingChildIds, ['awaiting_approval']).length;
}

export function countGeneratingEvolution(
  tasks: TaskDefinition[],
  livingChildIds: string[]
): number {
  return collectEvolutionInbox(tasks, livingChildIds, ['generating']).length;
}
