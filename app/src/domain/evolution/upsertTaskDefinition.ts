/**
 * Pure task list upsert: normalize + merge per-kid evolution without clobbering
 * a newer in-flight look. Callers commit the result eagerly (ref + setState).
 */

import {
  normalizeTaskDefinition,
  type TaskDefinition,
} from '../entities/ChoreTask.js';
import { mergeEvolutionByChildId } from './mergeEvolution.js';

export function upsertTaskDefinition(
  prev: TaskDefinition[],
  incoming: TaskDefinition
): { tasks: TaskDefinition[]; saved: TaskDefinition } {
  const normalized = normalizeTaskDefinition(incoming);
  const idx = prev.findIndex((t) => t.id === normalized.id);

  let saved = normalized;
  if (idx !== -1) {
    const current = prev[idx]!;
    saved = normalizeTaskDefinition({
      ...normalized,
      evolutionByChildId: mergeEvolutionByChildId(
        current.evolutionByChildId,
        normalized.evolutionByChildId
      ),
    });
  }

  const tasks =
    idx === -1
      ? [...prev, saved]
      : prev.map((t, i) => (i === idx ? saved : t));

  return { tasks, saved };
}
