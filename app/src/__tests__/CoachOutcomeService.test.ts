import { describe, it, expect } from 'vitest';
import {
  checklistRatioFromAnswers,
  executionToProbeOutcome,
  rebuildProfileFromExecutions,
} from '../domain/coach/CoachOutcomeService.js';
import { buildMirrorWeekATasks } from '../domain/coach/probeToTask.js';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';

describe('CoachOutcomeService', () => {
  it('computes checklist ratio from answers', () => {
    expect(
      checklistRatioFromAnswers([{ id: 'a' }, { id: 'b' }], { a: true, b: false })
    ).toBe(0.5);
  });

  it('maps approved battery execution to probe outcome', () => {
    const tasks = buildMirrorWeekATasks({
      householdId: 'hh-1',
      childId: 'c1',
      ageBracket: 'PRIMARY_6_8',
    });
    const task = tasks[0];
    const ex: TaskExecution = {
      executionId: 'e1',
      taskId: task.id,
      childId: 'c1',
      status: 'APPROVED',
      pointsAwarded: task.basePoints,
      completedAt: Date.now(),
      idempotencyKey: 'k1',
      checklistAnswers: Object.fromEntries(
        (task.assessment?.checklist ?? []).map((c) => [c.id, true])
      ),
    };
    const outcome = executionToProbeOutcome(ex, task, 'PRIMARY_6_8');
    expect(outcome).not.toBeNull();
    expect(outcome!.probeId).toBe(task.assessment!.probeId);
    expect(outcome!.completed).toBe(true);
    expect(outcome!.checklistRatio).toBe(1);
  });

  it('rebuilds profile from reviewed mirror executions', () => {
    const tasks = buildMirrorWeekATasks({
      householdId: 'hh-1',
      childId: 'c1',
      ageBracket: 'PRIMARY_6_8',
    });
    const executions: TaskExecution[] = tasks.map((task, i) => ({
      executionId: `e-${i}`,
      taskId: task.id,
      childId: 'c1',
      status: i === 0 ? 'REVOKED' : 'APPROVED',
      pointsAwarded: task.basePoints,
      completedAt: Date.now() - i * 1000,
      idempotencyKey: `k-${i}`,
      revokedReason: i === 0 ? 'spot check failed' : undefined,
      checklistAnswers: Object.fromEntries(
        (task.assessment?.checklist ?? []).map((c, j) => [c.id, j === 0])
      ),
    }));

    const profile = rebuildProfileFromExecutions({
      childId: 'c1',
      householdId: 'hh-1',
      ageBracket: 'PRIMARY_6_8',
      executions,
      tasks,
    });
    expect(profile.traits).toHaveLength(7);
    expect(profile.batteryComplete).toBe(true);
  });
});
