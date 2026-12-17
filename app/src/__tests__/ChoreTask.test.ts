import { describe, it, expect } from 'vitest';
import {
  ChoreTask,
  TaskDefinition,
  TaskExecution,
  formatAssigneeSummary,
  formatRepeatSummary,
  nextReminderUnixSeconds,
  repeatWeekdaysToMask,
  livingAssignedChildIds,
  normalizeTaskDefinition,
  questAccordionSectionId,
  questNeedsAdventureArtKick,
  scrubChildFromTasks,
  taskAppliesToChild,
  clampQuestBasePoints,
  isOneShotQuestSettledByParent,
  isQuestPendingAdventureArt,
  resolveQuestTitle,
  shouldHideQuestFromQuestsPage,
} from '../domain/entities/ChoreTask.js';
import { PointLedger } from '../domain/entities/PointLedger.js';

describe('ChoreTask Domain Entity', () => {
  const sampleDef: TaskDefinition = {
    id: 'task-teeth-101',
    householdId: 'hh-1',
    category: 'HYGIENE',
    title: 'Morning Teeth Brushing',
    basePoints: 50,
    cooldownSeconds: 0,
    estimateDurationMinutes: 15,
    iconSlug: 'sparkle-teeth',
    isActive: true,
    reminderTime: '07:30',
    repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
    assignedChildIds: [],
    hasVoiceNote: false,
  };

  it('validates base points against the closed-economy pool', () => {
    expect(() => new ChoreTask({ ...sampleDef, basePoints: 0 })).toThrow(/between 1 and 100000/);
    expect(() => new ChoreTask({ ...sampleDef, basePoints: 100001 })).toThrow(/between 1 and 100000/);
    expect(() => new ChoreTask({ ...sampleDef, basePoints: 5000 })).not.toThrow();
    expect(() => new ChoreTask({ ...sampleDef, basePoints: 100 })).not.toThrow();
  });

  it('defaults estimate duration to 15 minutes when missing', () => {
    const normalized = normalizeTaskDefinition({
      id: 'task-1',
      title: 'Brush',
    });
    expect(normalized.estimateDurationMinutes).toBe(15);
    expect(normalized.cooldownSeconds).toBe(0);
  });

  it('clamps estimate duration to 1..240 minutes', () => {
    expect(
      normalizeTaskDefinition({ id: 'a', title: 'A', estimateDurationMinutes: 0 }).estimateDurationMinutes
    ).toBe(15);
    expect(
      normalizeTaskDefinition({ id: 'b', title: 'B', estimateDurationMinutes: 999 }).estimateDurationMinutes
    ).toBe(240);
  });

  it('creates task execution in PENDING_APPROVAL status with idempotency key', () => {
    const task = new ChoreTask(sampleDef);
    const execution = task.createExecution('child-leo', 'idemp-tx-44', 'HF-HUB-1');

    expect(execution.executionId).toBeDefined();
    expect(execution.taskId).toBe(sampleDef.id);
    expect(execution.childId).toBe('child-leo');
    expect(execution.hubId).toBe('HF-HUB-1');
    expect(execution.status).toBe('PENDING_APPROVAL');
    expect(execution.pointsAwarded).toBe(50);
    expect(execution.idempotencyKey).toBe('idemp-tx-44');
    expect(execution.completedAt).toBeGreaterThan(0);
    expect(execution.taskTitle).toBe(sampleDef.title);
  });

  it('treats empty assignedChildIds as unassigned (applies to no one)', () => {
    expect(taskAppliesToChild(sampleDef, 'child-leo')).toBe(false);
    expect(taskAppliesToChild(sampleDef, 'child-mia')).toBe(false);
  });

  it('limits assignment when assignedChildIds is set', () => {
    const assigned = { ...sampleDef, assignedChildIds: ['child-leo'] };
    expect(taskAppliesToChild(assigned, 'child-leo')).toBe(true);
    expect(taskAppliesToChild(assigned, 'child-mia')).toBe(false);
  });

  it('counts only living children in assignee summary', () => {
    const task = {
      ...sampleDef,
      assignedChildIds: ['child-leo', 'child-gone', 'child-mia', 'child-gone'],
    };
    expect(livingAssignedChildIds(task, ['child-leo', 'child-mia'])).toEqual([
      'child-leo',
      'child-mia',
    ]);
    expect(formatAssigneeSummary(task, ['child-leo', 'child-mia'])).toBe('2 children');
    expect(formatAssigneeSummary(sampleDef, ['child-leo'])).toBe('Unassigned');
    expect(formatAssigneeSummary(task, [])).toBe('Unassigned');
    expect(
      formatAssigneeSummary(
        { ...sampleDef, assignedChildIds: ['child-leo'] },
        ['child-leo']
      )
    ).toBe('1 child');
  });

  it('flags pending adventure art for UI without implying hub omit', () => {
    const pending = {
      ...sampleDef,
      assignedChildIds: ['child-mia'],
      evolutionByChildId: {
        'child-mia': { status: 'awaiting_approval' as const, updatedAt: 1 },
      },
    };
    expect(isQuestPendingAdventureArt(pending, 'child-mia')).toBe(true);
    expect(isQuestPendingAdventureArt(pending, 'child-leo')).toBe(false);
  });

  it('kicks adventure art on Save for template quests with no look yet', () => {
    const living = ['child-leo'];
    const templateFresh = {
      ...sampleDef,
      title: 'Brush teeth',
      assignedChildIds: ['child-leo'],
    };
    expect(questNeedsAdventureArtKick(templateFresh, living)).toBe(true);

    const idleOnly = {
      ...templateFresh,
      evolutionByChildId: {
        'child-leo': { status: 'idle' as const, updatedAt: 1 },
      },
    };
    expect(questNeedsAdventureArtKick(idleOnly, living)).toBe(true);

    const alreadyReady = {
      ...templateFresh,
      evolutionByChildId: {
        'child-leo': { status: 'ready' as const, updatedAt: 1 },
      },
    };
    expect(questNeedsAdventureArtKick(alreadyReady, living)).toBe(false);

    const unassigned = { ...sampleDef, assignedChildIds: [] as string[] };
    expect(questNeedsAdventureArtKick(unassigned, living)).toBe(false);
  });

  it('maps quests to accordion section ids', () => {
    const living = ['child-leo', 'child-mia'];
    expect(questAccordionSectionId(sampleDef, living)).toBe('unassigned');
    expect(
      questAccordionSectionId({ ...sampleDef, assignedChildIds: ['child-leo'] }, living)
    ).toBe('child-leo');
    expect(
      questAccordionSectionId(
        { ...sampleDef, assignedChildIds: ['child-leo', 'child-mia'] },
        living
      )
    ).toBe('shared');
  });

  it('scrubs a removed child from assignee lists', () => {
    const tasks = [
      { ...sampleDef, id: 't1', assignedChildIds: ['child-leo', 'child-mia'] },
      { ...sampleDef, id: 't2', assignedChildIds: ['child-mia'] },
      { ...sampleDef, id: 't3', assignedChildIds: [] },
    ];
    const next = scrubChildFromTasks(tasks, 'child-mia');
    expect(next[0].assignedChildIds).toEqual(['child-leo']);
    expect(next[1].assignedChildIds).toEqual([]);
    expect(next[2].assignedChildIds).toEqual([]);
  });

  it('defaults missing repeatWeekdays to every day', () => {
    const normalized = normalizeTaskDefinition({ id: 't', title: 'X' });
    expect(normalized.repeatWeekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps https voiceCdnUrl and drops non-http values', () => {
    expect(
      normalizeTaskDefinition({
        id: 't',
        title: 'X',
        voiceCdnUrl: 'https://cdn.example/voice/a.wav',
      }).voiceCdnUrl
    ).toBe('https://cdn.example/voice/a.wav');
    expect(
      normalizeTaskDefinition({
        id: 't',
        title: 'X',
        voiceCdnUrl: 'data:audio/wav;base64,AAA',
      }).voiceCdnUrl
    ).toBeUndefined();
  });

  it('normalizes evolutionByChildId and drops invalid statuses', () => {
    const normalized = normalizeTaskDefinition({
      id: 't',
      title: 'X',
      evolutionByChildId: {
        'child-leo': {
          status: 'awaiting_approval',
          classId: 'WARRIOR',
          classLabel: 'Way too long class label here',
          congratsLine: 'x'.repeat(50),
          previewDataUrl: 'data:image/jpeg;base64,/9j/abc',
          usedKitFallback: false,
          imageDebug: 'provider=gemini-image',
          updatedAt: 42,
        },
        'child-bad': {
          // @ts-expect-error intentional invalid status
          status: 'not-a-status',
          updatedAt: 1,
        },
      },
    });
    expect(normalized.evolutionByChildId?.['child-leo']?.status).toBe('awaiting_approval');
    expect(normalized.evolutionByChildId?.['child-leo']?.previewDataUrl).toBe(
      'data:image/jpeg;base64,/9j/abc'
    );
    expect(normalized.evolutionByChildId?.['child-leo']?.imageDebug).toBe(
      'provider=gemini-image'
    );
    expect(normalized.evolutionByChildId?.['child-leo']?.classLabel?.length).toBeLessThanOrEqual(
      16
    );
    expect(normalized.evolutionByChildId?.['child-leo']?.congratsLine?.length).toBeLessThanOrEqual(
      36
    );
    expect(normalized.evolutionByChildId?.['child-bad']).toBeUndefined();
  });

  it('keeps HTTPS CDN preview URLs on normalize (companion MQTT-safe)', () => {
    const cdn = 'https://cdn.kiddoji.com/evo/hh/c/q/v1/preview.jpg';
    const normalized = normalizeTaskDefinition({
      id: 't',
      title: 'X',
      evolutionByChildId: {
        'child-leo': {
          status: 'ready',
          classId: 'MAGE',
          previewDataUrl: cdn,
          updatedAt: 1,
        },
      },
    });
    expect(normalized.evolutionByChildId?.['child-leo']?.previewDataUrl).toBe(cdn);
  });

  it('drops hub .bin URLs from previewDataUrl on normalize', () => {
    const normalized = normalizeTaskDefinition({
      id: 't',
      title: 'X',
      evolutionByChildId: {
        'child-leo': {
          status: 'ready',
          previewDataUrl: 'https://cdn.kiddoji.com/evo/hh/c/q/v1/geared.bin',
          updatedAt: 1,
        },
      },
    });
    expect(normalized.evolutionByChildId?.['child-leo']?.previewDataUrl).toBeUndefined();
  });

  it('formats repeat summaries', () => {
    expect(formatRepeatSummary([])).toBe('Once');
    expect(formatRepeatSummary([0, 1, 2, 3, 4, 5, 6])).toBe('Every day');
    expect(formatRepeatSummary([0, 1, 2, 3, 4])).toBe('Weekdays');
    expect(formatRepeatSummary([5, 6])).toBe('Weekends');
  });

  it('computes next reminder on a selected weekday', () => {
    // Wednesday 2026-09-16 10:00 local — next Monday 07:30
    const wed = new Date(2026, 8, 16, 10, 0, 0).getTime();
    const unix = nextReminderUnixSeconds('07:30', [0], wed); // Monday only
    const next = new Date(unix * 1000);
    expect(next.getDay()).toBe(1); // JS Monday
    expect(next.getHours()).toBe(7);
    expect(next.getMinutes()).toBe(30);
    expect(unix).toBeGreaterThan(Math.floor(wed / 1000));
  });

  it('builds Mon=bit0 weekday mask', () => {
    expect(repeatWeekdaysToMask([])).toBe(0);
    expect(repeatWeekdaysToMask([0])).toBe(1);
    expect(repeatWeekdaysToMask([0, 1, 2, 3, 4, 5, 6])).toBe(0x7f);
  });

  it('clamps quest points to remaining parent-pool balance', () => {
    expect(clampQuestBasePoints(5000, 1200)).toBe(1200);
    expect(clampQuestBasePoints(10, 1200)).toBe(10);
    expect(clampQuestBasePoints(0, 1200)).toBe(1);
    expect(clampQuestBasePoints(999999, PointLedger.TOTAL_HOUSEHOLD_ECONOMY)).toBe(
      PointLedger.TOTAL_HOUSEHOLD_ECONOMY
    );
    // Empty pool must not invent a 1pt overspend that drives remaining negative.
    expect(clampQuestBasePoints(50, 0)).toBe(0);
    expect(clampQuestBasePoints(50, -10)).toBe(0);
  });
});

describe('Quests hide after parent approval', () => {
  const living = ['c-leo'];
  const todayMs = Date.parse('2026-10-16T15:00:00');

  function ex(
    partial: Partial<TaskExecution> & Pick<TaskExecution, 'status'>
  ): TaskExecution {
    return {
      executionId: 'e1',
      taskId: 'q1',
      childId: 'c-leo',
      pointsAwarded: 50,
      completedAt: todayMs,
      idempotencyKey: 'k1',
      ...partial,
    };
  }

  it('hides one-shot forever after APPROVED', () => {
    const task = normalizeTaskDefinition({
      id: 'q1',
      title: 'Park day',
      assignedChildIds: ['c-leo'],
      repeatWeekdays: [],
    });
    expect(
      isOneShotQuestSettledByParent(task, [ex({ status: 'APPROVED' })], living)
    ).toBe(true);
    expect(
      shouldHideQuestFromQuestsPage(task, [ex({ status: 'APPROVED' })], living, todayMs)
    ).toBe(true);
    expect(
      shouldHideQuestFromQuestsPage(
        task,
        [ex({ status: 'PENDING_APPROVAL' })],
        living,
        todayMs
      )
    ).toBe(false);
  });

  it('hides recurring quests only for the local day after APPROVED', () => {
    const task = normalizeTaskDefinition({
      id: 'q1',
      title: 'Brush teeth',
      assignedChildIds: ['c-leo'],
      repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
    });
    expect(isOneShotQuestSettledByParent(task, [ex({ status: 'APPROVED' })], living)).toBe(
      false
    );
    expect(
      shouldHideQuestFromQuestsPage(task, [ex({ status: 'APPROVED' })], living, todayMs)
    ).toBe(true);
    // Next calendar day → show again for the next occurrence.
    const tomorrowMs = Date.parse('2026-10-17T08:00:00');
    expect(
      shouldHideQuestFromQuestsPage(task, [ex({ status: 'APPROVED' })], living, tomorrowMs)
    ).toBe(false);
  });

  it('resolveQuestTitle prefers snapshot then live task def', () => {
    const tasks = [normalizeTaskDefinition({ id: 'q1', title: 'Live title' })];
    expect(
      resolveQuestTitle({ taskId: 'q1', taskTitle: 'Snapshotted' }, tasks)
    ).toBe('Snapshotted');
    expect(resolveQuestTitle({ taskId: 'q1' }, tasks)).toBe('Live title');
    expect(resolveQuestTitle({ taskId: 'missing' }, tasks)).toBe('Unknown quest');
  });
});
