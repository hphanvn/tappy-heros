import { describe, expect, it } from 'vitest';
import {
  buildMirrorWeekATasks,
  MIRROR_WEEK_PROBES_PER_DAY,
  planMirrorWeekSchedule,
} from '../domain/coach/probeToTask.js';
import { getMirrorWeekAProbes } from '../domain/coach/batteries/mirrorWeekA.js';
import {
  isOneShotQuestSettledByParent,
  localDayStartMs,
  localIsoDate,
  nextReminderUnixSeconds,
  normalizeTaskDefinition,
  shouldHideQuestFromQuestsPage,
  type TaskExecution,
} from '../domain/entities/ChoreTask.js';

const BRACKETS = ['EARLY_3_5', 'PRIMARY_6_8', 'PRETEEN_9_12'] as const;
const STARTS = [
  new Date(2026, 9, 14, 6, 0).getTime(),
  new Date(2026, 9, 14, 12, 30).getTime(),
  new Date(2026, 9, 14, 17, 10).getTime(),
  new Date(2026, 9, 14, 23, 50).getTime(),
];

describe('Mirror Week probes spread across the week (COACH-08)', () => {
  for (const bracket of BRACKETS) {
    for (const startMs of STARTS) {
      it(`${bracket} from ${new Date(startMs).toTimeString().slice(0, 5)}: 2/day on 7 distinct weekdays, each hub start_time on its own day`, () => {
        const tasks = buildMirrorWeekATasks({
          householdId: 'hh',
          childId: 'kid',
          ageBracket: bracket,
          startMs,
        });
        expect(tasks).toHaveLength(14);

        const perDate = new Map<string, number>();
        const perWeekday = new Map<number, number>();
        for (const t of tasks) {
          expect(t.repeatWeekdays).toHaveLength(1);
          expect(t.scheduledDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          perDate.set(t.scheduledDate!, (perDate.get(t.scheduledDate!) ?? 0) + 1);
          perWeekday.set(t.repeatWeekdays[0]!, (perWeekday.get(t.repeatWeekdays[0]!) ?? 0) + 1);

          // The hub start_time computed by sync must land on the probe's own date.
          const startAt = nextReminderUnixSeconds(t.reminderTime, t.repeatWeekdays, startMs);
          expect(localIsoDate(startAt * 1000)).toBe(t.scheduledDate);
          const dayStart = localDayStartMs(t.scheduledDate!);
          expect(dayStart).toBeGreaterThanOrEqual(localDayStartMs(localIsoDate(startMs)));
        }
        expect(perWeekday.size).toBe(7);
        for (const n of perWeekday.values()) expect(n).toBe(MIRROR_WEEK_PROBES_PER_DAY);
        for (const n of perDate.values()) expect(n).toBeLessThanOrEqual(MIRROR_WEEK_PROBES_PER_DAY);
        expect(perDate.size).toBeGreaterThanOrEqual(7);
      });
    }
  }

  it('places consistency repeats after their first trial', () => {
    const probes = getMirrorWeekAProbes('EARLY_3_5');
    const slots = planMirrorWeekSchedule(probes, STARTS[0]);
    const byId = new Map(slots.map((s) => [s.probeId, s]));
    const firstByGroup = new Map<string, number>();
    for (const p of probes) {
      if (!p.isomorphicGroup) continue;
      const offset = byId.get(p.probeId)!.dayOffset;
      const first = firstByGroup.get(p.isomorphicGroup);
      if (first === undefined) firstByGroup.set(p.isomorphicGroup, offset);
      else expect(offset).toBeGreaterThan(first);
    }
    expect(firstByGroup.size).toBeGreaterThan(0);
  });

  it('a dated probe settles off the hub once approved on its day, and does not repeat next week', () => {
    const startMs = STARTS[0];
    const task = buildMirrorWeekATasks({
      householdId: 'hh',
      childId: 'kid',
      ageBracket: 'PRIMARY_6_8',
      startMs,
    })[0]!;
    const dayStart = localDayStartMs(task.scheduledDate!);
    const approved: TaskExecution = {
      executionId: 'e1',
      taskId: task.id,
      childId: 'kid',
      status: 'APPROVED',
      pointsAwarded: 5,
      completedAt: dayStart + 9 * 3600_000,
      idempotencyKey: 'k1',
    };
    expect(isOneShotQuestSettledByParent(task, [], ['kid'], dayStart + 3600_000)).toBe(false);
    expect(isOneShotQuestSettledByParent(task, [approved], ['kid'], dayStart + 10 * 3600_000)).toBe(true);
    expect(shouldHideQuestFromQuestsPage(task, [approved], ['kid'], dayStart + 10 * 3600_000)).toBe(true);

    // An approval from before this run (stable probe ids) does not settle the new day.
    const stale = { ...approved, completedAt: dayStart - 3 * 24 * 3600_000 };
    expect(isOneShotQuestSettledByParent(task, [stale], ['kid'], dayStart + 3600_000)).toBe(false);

    // Missed probes expire after the grace day instead of recurring weekly.
    expect(isOneShotQuestSettledByParent(task, [], ['kid'], dayStart + 3 * 24 * 3600_000)).toBe(true);
  });

  it('persists scheduledDate through normalizeTaskDefinition and leaves undated quests unchanged', () => {
    const task = buildMirrorWeekATasks({
      householdId: 'hh',
      childId: 'kid',
      ageBracket: 'PRIMARY_6_8',
      startMs: STARTS[1],
    })[3]!;
    expect(normalizeTaskDefinition(JSON.parse(JSON.stringify(task))).scheduledDate).toBe(
      task.scheduledDate
    );
    const plain = normalizeTaskDefinition({ id: 'x', title: 'Brush', repeatWeekdays: [] });
    expect(plain.scheduledDate).toBeUndefined();
  });
});
