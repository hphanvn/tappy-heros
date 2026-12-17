import { describe, it, expect } from 'vitest';
import {
  buildAuditHints,
  hintForPendingExecution,
} from '../domain/coach/AuditCopilotService.js';
import {
  normalizeTaskDefinition,
  type TaskDefinition,
  type TaskExecution,
} from '../domain/entities/ChoreTask.js';

function task(
  partial: Partial<TaskDefinition> & { id: string; title?: string }
): TaskDefinition {
  return normalizeTaskDefinition({
    title: 'Quest',
    reminderTime: '08:00',
    estimateDurationMinutes: 15,
    ...partial,
  });
}

function ex(
  partial: Partial<TaskExecution> & {
    executionId: string;
    status: TaskExecution['status'];
  }
): TaskExecution {
  const { executionId, status, ...rest } = partial;
  return {
    executionId,
    taskId: 't1',
    childId: 'c1',
    status,
    pointsAwarded: 40,
    completedAt: Date.now(),
    idempotencyKey: executionId,
    ...rest,
  };
}

describe('AuditCopilotService', () => {
  it('flags high revoke rate as caution', () => {
    const t = task({ id: 't1' });
    const history = [
      ex({ executionId: 'h1', status: 'REVOKED', completedAt: Date.now() - 1000 }),
      ex({ executionId: 'h2', status: 'REVOKED', completedAt: Date.now() - 2000 }),
      ex({ executionId: 'h3', status: 'APPROVED', completedAt: Date.now() - 3000 }),
    ];
    const pending = ex({ executionId: 'p1', status: 'PENDING_APPROVAL' });
    const hint = hintForPendingExecution(pending, t, history);
    expect(hint.tone).toBe('caution');
    expect(hint.label).toMatch(/undone/i);
  });

  it('marks clean history as solid', () => {
    const t = task({ id: 't1', reminderTime: '08:00', estimateDurationMinutes: 30 });
    const nearReminder = new Date();
    nearReminder.setHours(8, 2, 0, 0);
    const history = [
      ex({
        executionId: 'h1',
        status: 'APPROVED',
        completedAt: nearReminder.getTime() - 86_400_000,
      }),
      ex({
        executionId: 'h2',
        status: 'AUTO_APPROVED',
        completedAt: nearReminder.getTime() - 172_800_000,
      }),
    ];
    const pending = ex({
      executionId: 'p1',
      status: 'PENDING_APPROVAL',
      completedAt: nearReminder.getTime(),
    });
    const hint = hintForPendingExecution(pending, t, history);
    expect(hint.tone).toBe('solid');
  });

  it('buildAuditHints maps pending ids', () => {
    const tasks = [task({ id: 't1' })];
    const all = [
      ex({ executionId: 'p1', status: 'PENDING_APPROVAL' }),
      ex({ executionId: 'h1', status: 'APPROVED', completedAt: Date.now() - 5000 }),
    ];
    const map = buildAuditHints([all[0]], tasks, all);
    expect(map.has('p1')).toBe(true);
    expect(map.get('p1')!.label.length).toBeGreaterThan(0);
  });
});
