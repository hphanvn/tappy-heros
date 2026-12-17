import type { TaskDefinition, TaskExecution } from '../domain/entities/ChoreTask.js';
import { taskAppliesToChild } from '../domain/entities/ChoreTask.js';

function startOfLocalDay(ms: number = Date.now()): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function endOfLocalDay(ms: number = Date.now()): number {
  const d = new Date(ms);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/** Active tasks that apply to this child (empty assignee list = unassigned / none). */
export function tasksForChild(tasks: TaskDefinition[], childId: string): TaskDefinition[] {
  return tasks.filter((t) => t.isActive && taskAppliesToChild(t, childId));
}

export function todayProgressForChild(
  tasks: TaskDefinition[],
  executions: TaskExecution[],
  childId: string,
  now = Date.now()
): { completed: number; total: number } {
  const assigned = tasksForChild(tasks, childId);
  const total = assigned.length;
  const dayStart = startOfLocalDay(now);
  const dayEnd = endOfLocalDay(now);
  const completedIds = new Set<string>();
  for (const ex of executions) {
    if (ex.childId !== childId) continue;
    if (ex.status === 'REVOKED') continue;
    if (ex.completedAt < dayStart || ex.completedAt > dayEnd) continue;
    if (!assigned.some((t) => t.id === ex.taskId)) continue;
    completedIds.add(ex.taskId);
  }
  return { completed: completedIds.size, total };
}
