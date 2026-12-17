/**
 * Merge TaskExecution lists (IDB hydrate + in-memory MQTT) without losing Review rows.
 *
 * Same-day re-complete after parent approve creates a *new* PENDING_APPROVAL with a
 * new event_id. Never let an older APPROVED/AUTO_APPROVED row collapse that pending
 * away during hydrate merge (hub may ACK while Review stays empty).
 */
import type { TaskExecution, TaskStatus } from './ChoreTask.js';

function localDayKey(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function taskExecutionStatusRank(status: TaskStatus): number {
  switch (status) {
    case 'REVOKED':
      return 4;
    case 'APPROVED':
      return 3;
    case 'AUTO_APPROVED':
      return 2;
    case 'PENDING_APPROVAL':
      return 1;
    default:
      return 0;
  }
}

/** Prefer higher status rank (REVOKED > APPROVED > …), then newer completedAt. */
export function preferTaskExecution(a: TaskExecution, b: TaskExecution): TaskExecution {
  const rankA = taskExecutionStatusRank(a.status);
  const rankB = taskExecutionStatusRank(b.status);
  const winner =
    rankA !== rankB
      ? rankA > rankB
        ? a
        : b
      : a.completedAt >= b.completedAt
        ? a
        : b;
  const other = winner === a ? b : a;
  // Keep a snapshotted title from either side so Review never loses the name.
  const taskTitle = winner.taskTitle?.trim() || other.taskTitle?.trim() || undefined;
  if (taskTitle && taskTitle !== winner.taskTitle) {
    return { ...winner, taskTitle };
  }
  return winner;
}

function dayKey(ex: TaskExecution): string {
  return `${ex.childId}|${ex.taskId}|${localDayKey(ex.completedAt)}`;
}

/**
 * Merge execution lists without losing MQTT rows that landed before IDB hydrate
 * (or vice versa).
 *
 * Dedup rules:
 * 1. Same executionId → preferTaskExecution
 * 2. PENDING_APPROVAL: at most one per child+task+local-day (live + handshake race)
 * 3. Settled rows (APPROVED / AUTO_APPROVED / REVOKED): collapse per child+task+day
 *    among settled only — never eat a distinct PENDING Review row
 */
export function mergeTaskExecutions(...lists: TaskExecution[][]): TaskExecution[] {
  const byId = new Map<string, TaskExecution>();
  for (const list of lists) {
    for (const ex of list) {
      if (!ex?.executionId) continue;
      const prev = byId.get(ex.executionId);
      byId.set(ex.executionId, prev ? preferTaskExecution(ex, prev) : ex);
    }
  }

  const pendingByDay = new Map<string, TaskExecution>();
  const settledByDay = new Map<string, TaskExecution>();

  for (const ex of byId.values()) {
    const key = dayKey(ex);
    if (ex.status === 'PENDING_APPROVAL') {
      const prev = pendingByDay.get(key);
      pendingByDay.set(key, prev ? preferTaskExecution(ex, prev) : ex);
    } else {
      const prev = settledByDay.get(key);
      settledByDay.set(key, prev ? preferTaskExecution(ex, prev) : ex);
    }
  }

  return [...pendingByDay.values(), ...settledByDay.values()].sort(
    (a, b) => b.completedAt - a.completedAt
  );
}
