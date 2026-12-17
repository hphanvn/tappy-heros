import { describe, expect, it } from 'vitest';
import {
  estimateStartLatencySeconds,
  executionToProbeOutcome,
  rebuildProfileFromExecutions,
} from '../domain/coach/CoachOutcomeService.js';
import { buildMirrorWeekATasks } from '../domain/coach/probeToTask.js';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';

function mirrorTask() {
  return buildMirrorWeekATasks({
    householdId: 'hh-1',
    childId: 'c1',
    ageBracket: 'PRIMARY_6_8',
  })[0];
}

function exec(over: Partial<TaskExecution> = {}): TaskExecution {
  const task = mirrorTask();
  return {
    executionId: 'e1',
    taskId: task.id,
    childId: 'c1',
    status: 'APPROVED',
    pointsAwarded: task.basePoints,
    completedAt: Date.parse('2026-10-14T19:45:00'),
    idempotencyKey: 'k1',
    ...over,
  };
}

describe('CoachOutcomeService start latency (COACH-04)', () => {
  it('returns null when the execution has no start tap — completion is not a start', () => {
    const task = mirrorTask();
    expect(estimateStartLatencySeconds(task, exec())).toBeNull();
    const outcome = executionToProbeOutcome(exec(), task, 'PRIMARY_6_8');
    expect(outcome!.startLatencySeconds).toBeNull();
  });

  it('uses start tap minus the recorded quest start time', () => {
    const questStartAt = Date.parse('2026-10-14T19:00:00');
    const e = exec({ questStartAt, startedAt: questStartAt + 75_000 });
    expect(estimateStartLatencySeconds(mirrorTask(), e)).toBe(75);
  });

  it('falls back to the task reminder time on the start-tap day', () => {
    const task = { ...mirrorTask(), reminderTime: '19:00' };
    const startedAt = Date.parse('2026-10-14T19:02:00');
    expect(estimateStartLatencySeconds(task, exec({ startedAt }))).toBe(120);
  });

  it('ignores completion time even when it is long after the start', () => {
    const questStartAt = Date.parse('2026-10-14T19:00:00');
    const e = exec({
      questStartAt,
      startedAt: questStartAt + 30_000,
      completedAt: questStartAt + 40 * 60_000,
    });
    expect(estimateStartLatencySeconds(mirrorTask(), e)).toBe(30);
  });
});

describe('CoachOutcomeService timeout mapping (COACH-05)', () => {
  it('maps hub timeout outcome to timedOut and not completed', () => {
    const outcome = executionToProbeOutcome(
      exec({ outcome: 'timeout', status: 'PENDING_APPROVAL' }),
      mirrorTask(),
      'PRIMARY_6_8'
    );
    expect(outcome!.timedOut).toBe(true);
    expect(outcome!.completed).toBe(false);
  });

  it('keeps timedOut false for normal completions', () => {
    const outcome = executionToProbeOutcome(exec(), mirrorTask(), 'PRIMARY_6_8');
    expect(outcome!.timedOut).toBe(false);
    expect(outcome!.completed).toBe(true);
  });

  it('timed-out probes count as evidence and score lower than completions', () => {
    const task = mirrorTask();
    const base = {
      childId: 'c1',
      householdId: 'hh-1',
      ageBracket: 'PRIMARY_6_8' as const,
      tasks: [task],
      nowMs: Date.parse('2026-10-15T12:00:00'),
    };
    const timedOut = rebuildProfileFromExecutions({
      ...base,
      executions: [
        exec({ executionId: 'a', outcome: 'timeout', status: 'PENDING_APPROVAL' }),
        exec({ executionId: 'b', outcome: 'timeout', status: 'PENDING_APPROVAL' }),
      ],
    });
    const done = rebuildProfileFromExecutions({
      ...base,
      executions: [exec({ executionId: 'a' }), exec({ executionId: 'b' })],
    });
    const trait = task.assessment!.primaryTrait;
    const t1 = timedOut.traits.find((t) => t.traitId === trait)!;
    const t2 = done.traits.find((t) => t.traitId === trait)!;
    expect(t1.evidence.length).toBeGreaterThan(0);
    expect(t1.score).toBeLessThan(t2.score);
  });
});
