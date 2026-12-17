import { describe, expect, it } from 'vitest';
import { coachDraftToTask } from '../domain/coach/coachDraftToTask.js';
import { rebuildProfileFromExecutions } from '../domain/coach/CoachOutcomeService.js';
import { normalizeTaskDefinition, type TaskExecution } from '../domain/entities/ChoreTask.js';
import { upsertTaskDefinition } from '../domain/evolution/upsertTaskDefinition.js';
import type { GeneratedQuestDraft } from '../domain/coach/types.js';
import { en } from '../i18n/locales/en.js';
import { vi } from '../i18n/locales/vi.js';

const draft: GeneratedQuestDraft = {
  clientDraftId: 'd1',
  title: 'Start homework before the timer',
  category: 'ACADEMIC',
  basePoints: 20,
  estimateDurationMinutes: 15,
  reminderTime: '16:00',
  repeatWeekdays: [0, 2, 4],
  trainingGoal: { primaryTrait: 'INITIATIVE', mode: 'GROWTH', scaffoldLevel: 2 },
  heroLine: 'Heroes start before the bell!',
  parentRationale: 'Builds starting strong.',
};

const NOW = Date.parse('2026-10-20T18:00:00');

function makeTask() {
  return coachDraftToTask(draft, { id: 'coach-task-1', householdId: 'hh', childId: 'kid' });
}

describe('Coach pack apply keeps training goal and hero line (COACH-02)', () => {
  it('stores an assessment derived from the training goal and the hero line', () => {
    const task = makeTask();
    expect(task.assessment).toMatchObject({
      primaryTrait: 'INITIATIVE',
      battery: 'LIFE',
      coachGoal: { mode: 'GROWTH', scaffoldLevel: 2 },
    });
    expect(task.assessment!.probeId).toBeTruthy();
    expect(task.assessment!.checklist.length).toBeGreaterThan(0);
    expect(task.heroLine).toBe(draft.heroLine);
    expect(task.repeatWeekdays).toEqual([0, 2, 4]);
    expect(task.assignedChildIds).toEqual(['kid']);
  });

  it('assessment and heroLine survive persistence (normalize / upsert round-trip)', () => {
    const task = makeTask();
    const roundTrip = normalizeTaskDefinition(JSON.parse(JSON.stringify(task)));
    expect(roundTrip.assessment).toEqual(task.assessment);
    expect(roundTrip.heroLine).toBe(task.heroLine);
    const { saved } = upsertTaskDefinition([], task);
    expect(saved.assessment?.primaryTrait).toBe('INITIATIVE');
    expect(saved.heroLine).toBe(draft.heroLine);
  });

  it('completing a Coach quest moves the personality profile', () => {
    const task = makeTask();
    const base = {
      childId: 'kid',
      householdId: 'hh',
      ageBracket: 'PRIMARY_6_8' as const,
      tasks: [task],
      nowMs: NOW,
    };
    const before = rebuildProfileFromExecutions({ ...base, executions: [] });
    const approved: TaskExecution[] = [0, 1, 2].map((i) => ({
      executionId: `e${i}`,
      taskId: task.id,
      childId: 'kid',
      status: 'APPROVED',
      pointsAwarded: 20,
      completedAt: NOW - i * 24 * 3600_000,
      idempotencyKey: `k${i}`,
      checklistAnswers: Object.fromEntries(task.assessment!.checklist.map((c) => [c.id, true])),
    }));
    const after = rebuildProfileFromExecutions({ ...base, executions: approved });

    const b = before.traits.find((t) => t.traitId === 'INITIATIVE')!;
    const a = after.traits.find((t) => t.traitId === 'INITIATIVE')!;
    expect(a.score).toBeGreaterThan(b.score);
    expect(a.confidence).toBeGreaterThan(b.confidence);
    expect(a.evidence.length).toBeGreaterThan(0);
    expect(after.batteryComplete).toBe(false);
  });

  it('Coach checklist rows have en + vi labels', () => {
    const task = makeTask();
    const enChecklist = en.probes.checklist as Record<string, string>;
    const viChecklist = vi.probes.checklist as Record<string, string>;
    for (const item of task.assessment!.checklist) {
      expect(enChecklist[item.id]).toBe(item.label);
      expect(viChecklist[item.id]).toBeTruthy();
      expect(viChecklist[item.id]).not.toBe(item.label);
    }
  });
});
