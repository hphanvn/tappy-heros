import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildChildProgressSnapshot } from '../domain/coach/ProgressAnalytics.js';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';

describe('buildChildProgressSnapshot week buckets across DST', () => {
  const originalTz = process.env.TZ;

  beforeAll(() => {
    // Vancouver moved to permanent daylight time in late 2026 tzdata; LA still shifts.
    process.env.TZ = 'America/Los_Angeles';
  });

  afterAll(() => {
    if (originalTz === undefined) delete process.env.TZ;
    else process.env.TZ = originalTz;
  });

  it('runs in a DST zone', () => {
    const winter = new Date(2026, 0, 15).getTimezoneOffset();
    const summer = new Date(2026, 6, 15).getTimezoneOffset();
    expect(winter).not.toBe(summer);
  });

  it('counts completions from the week before the fall-back change', () => {
    // 2026-11-01 02:00 PDT → PST. "Now" is in the week after; the prior week is PDT.
    const now = new Date(2026, 10, 4, 12, 0, 0).getTime();
    const priorWeekCompletion = new Date(2026, 9, 28, 9, 0, 0).getTime();
    const executions: TaskExecution[] = [
      {
        executionId: 'e1',
        taskId: 't1',
        childId: 'c1',
        status: 'APPROVED',
        pointsAwarded: 10,
        completedAt: priorWeekCompletion,
        idempotencyKey: 'k1',
      },
    ];
    const snap = buildChildProgressSnapshot({
      childId: 'c1',
      executions,
      tasks: [],
      profile: null,
      weekCount: 4,
      nowMs: now,
    });
    for (const w of snap.weeks) {
      const d = new Date(w.weekStartMs);
      expect(d.getHours()).toBe(0);
      expect(d.getMinutes()).toBe(0);
      expect((d.getDay() + 6) % 7).toBe(0);
    }
    const priorWeek = snap.weeks[snap.weeks.length - 2];
    expect(new Date(priorWeek.weekStartMs).getDate()).toBe(26);
    expect(priorWeek.completed).toBe(1);
    expect(snap.weeks.reduce((a, w) => a + w.completed, 0)).toBe(1);
  });

  it('counts completions from the week before the spring-forward change', () => {
    // 2026-03-08 02:00 PST → PDT.
    const now = new Date(2026, 2, 11, 12, 0, 0).getTime();
    const priorWeekCompletion = new Date(2026, 2, 3, 9, 0, 0).getTime();
    const snap = buildChildProgressSnapshot({
      childId: 'c1',
      executions: [
        {
          executionId: 'e1',
          taskId: 't1',
          childId: 'c1',
          status: 'APPROVED',
          pointsAwarded: 10,
          completedAt: priorWeekCompletion,
          idempotencyKey: 'k1',
        },
      ],
      tasks: [],
      profile: null,
      weekCount: 3,
      nowMs: now,
    });
    expect(snap.weeks[snap.weeks.length - 2].completed).toBe(1);
  });
});
