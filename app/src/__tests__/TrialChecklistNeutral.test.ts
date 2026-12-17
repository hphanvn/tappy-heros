import { describe, expect, it } from 'vitest';
import { checklistAnswersAfterTap } from '../ui/components/AuditTab.js';
import {
  checklistRatioFromAnswers,
  executionToProbeOutcome,
} from '../domain/coach/CoachOutcomeService.js';
import { buildMirrorWeekATasks } from '../domain/coach/probeToTask.js';
import { ParentalAuditService } from '../domain/services/ParentalAuditService.js';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';

const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];

describe('Review trial checklist starts unanswered (COACH-03)', () => {
  it('unanswered checklist scores neutral, not all-done', () => {
    expect(checklistRatioFromAnswers(items, {})).toBe(0.5);
  });

  it('unanswered items are neither yes nor no', () => {
    expect(checklistRatioFromAnswers(items, { a: true })).toBeCloseTo((1 + 0.5 * 3) / 4);
    expect(checklistRatioFromAnswers(items, { a: false })).toBeCloseTo((0.5 * 3) / 4);
    expect(checklistRatioFromAnswers(items, { a: true, b: true, c: true, d: true })).toBe(1);
    expect(checklistRatioFromAnswers(items, { a: false, b: false, c: false, d: false })).toBe(0);
  });

  it('tapping sets yes/no and tapping the same choice clears to unanswered', () => {
    let answers: Record<string, boolean> = {};
    answers = checklistAnswersAfterTap(answers, 'a', true);
    expect(answers).toEqual({ a: true });
    answers = checklistAnswersAfterTap(answers, 'a', false);
    expect(answers).toEqual({ a: false });
    answers = checklistAnswersAfterTap(answers, 'a', false);
    expect(answers).toEqual({});
  });

  it('approving with no answers still approves and scores the checklist neutral', () => {
    const task = buildMirrorWeekATasks({
      householdId: 'hh-1',
      childId: 'c1',
      ageBracket: 'PRIMARY_6_8',
    })[0];
    const pending: TaskExecution = {
      executionId: 'e1',
      taskId: task.id,
      childId: 'c1',
      status: 'PENDING_APPROVAL',
      pointsAwarded: task.basePoints,
      completedAt: Date.now(),
      idempotencyKey: 'k1',
    };
    const approved = { ...ParentalAuditService.approveTask({ ...pending, checklistAnswers: {} }), checklistAnswers: {} };
    expect(approved.status).toBe('APPROVED');
    const outcome = executionToProbeOutcome(approved, task, 'PRIMARY_6_8');
    expect(outcome!.completed).toBe(true);
    expect(outcome!.checklistRatio).toBe(0.5);
  });
});
