import { describe, expect, it } from 'vitest';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';
import { mergeTaskExecutions } from '../domain/entities/TaskExecutionMerge.js';

function ex(partial: Partial<TaskExecution> & Pick<TaskExecution, 'executionId' | 'taskId' | 'childId'>): TaskExecution {
  return {
    status: 'PENDING_APPROVAL',
    pointsAwarded: 50,
    completedAt: Date.now(),
    idempotencyKey: `k_${partial.executionId}`,
    ...partial,
  };
}

describe('mergeTaskExecutions', () => {
  it('keeps MQTT memory rows when IDB hydrate is stale/empty', () => {
    const memory = [
      ex({
        executionId: 'mqtt-1',
        taskId: 'q1',
        childId: 'c1',
        status: 'PENDING_APPROVAL',
        completedAt: 1_700_000_000_000,
      }),
    ];
    const fromDb: TaskExecution[] = [];
    const merged = mergeTaskExecutions(fromDb, memory);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.executionId).toBe('mqtt-1');
  });

  it('does not let empty/stale IDB wipe a newer pending inbound', () => {
    const fromDb = [
      ex({
        executionId: 'old',
        taskId: 'q1',
        childId: 'c1',
        status: 'APPROVED',
        completedAt: 1_700_000_000_000 - 86_400_000,
      }),
    ];
    const memory = [
      ex({
        executionId: 'mqtt-new',
        taskId: 'q2',
        childId: 'c1',
        status: 'PENDING_APPROVAL',
        completedAt: 1_700_000_000_000,
      }),
    ];
    const merged = mergeTaskExecutions(fromDb, memory);
    expect(merged.map((e) => e.executionId).sort()).toEqual(['mqtt-new', 'old']);
  });

  it('keeps same-day PENDING after APPROVED (re-complete must stay in Review)', () => {
    // Hub ACKs the new NFC; IDB hydrate must not collapse it under the prior approve.
    const day = 1_700_000_000_000;
    const approved = ex({
      executionId: 'evt-approved',
      taskId: 'q1',
      childId: 'c1',
      status: 'APPROVED',
      completedAt: day,
    });
    const pending = ex({
      executionId: 'evt-live-nfc',
      taskId: 'q1',
      childId: 'c1',
      status: 'PENDING_APPROVAL',
      completedAt: day + 60_000,
    });
    const merged = mergeTaskExecutions([approved], [pending]);
    expect(merged).toHaveLength(2);
    expect(merged.some((e) => e.status === 'PENDING_APPROVAL')).toBe(true);
    expect(merged.some((e) => e.status === 'APPROVED')).toBe(true);
  });

  it('collapses duplicate PENDING for the same child/task/day', () => {
    const day = 1_700_000_000_000;
    const a = ex({
      executionId: 'evt-a',
      taskId: 'q1',
      childId: 'c1',
      status: 'PENDING_APPROVAL',
      completedAt: day,
      taskTitle: 'Brush teeth',
    });
    const b = ex({
      executionId: 'evt-b',
      taskId: 'q1',
      childId: 'c1',
      status: 'PENDING_APPROVAL',
      completedAt: day + 1000,
    });
    const merged = mergeTaskExecutions([a], [b]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.status).toBe('PENDING_APPROVAL');
    expect(merged[0]?.taskTitle).toBe('Brush teeth');
  });

  it('prefers REVOKED over approved among settled rows for the same day', () => {
    const day = 1_700_000_000_000;
    const approved = ex({
      executionId: 'a',
      taskId: 'q1',
      childId: 'c1',
      status: 'APPROVED',
      completedAt: day,
    });
    const revoked = ex({
      executionId: 'b',
      taskId: 'q1',
      childId: 'c1',
      status: 'REVOKED',
      completedAt: day + 500,
    });
    const merged = mergeTaskExecutions([approved], [revoked]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.status).toBe('REVOKED');
    expect(merged[0]?.executionId).toBe('b');
  });

  it('keeps the newer settled row when status rank ties', () => {
    const day = 1_700_000_000_000;
    const older = ex({
      executionId: 'old',
      taskId: 'q1',
      childId: 'c1',
      status: 'APPROVED',
      completedAt: day,
    });
    const newer = ex({
      executionId: 'new',
      taskId: 'q1',
      childId: 'c1',
      status: 'APPROVED',
      completedAt: day + 2000,
    });
    const merged = mergeTaskExecutions([older], [newer]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.executionId).toBe('new');
  });

  it('keeps snapshotted taskTitle when merging same-id duplicates', () => {
    const withTitle = ex({
      executionId: 'same',
      taskId: 'q1',
      childId: 'c1',
      status: 'PENDING_APPROVAL',
      completedAt: 1_700_000_000_000,
      taskTitle: 'Brush teeth',
    });
    const withoutTitle = ex({
      executionId: 'same',
      taskId: 'q1',
      childId: 'c1',
      status: 'APPROVED',
      completedAt: 1_700_000_000_000 + 1000,
    });
    const merged = mergeTaskExecutions([withTitle], [withoutTitle]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.status).toBe('APPROVED');
    expect(merged[0]?.taskTitle).toBe('Brush teeth');
  });
});
