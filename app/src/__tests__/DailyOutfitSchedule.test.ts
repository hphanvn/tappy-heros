import { describe, it, expect } from 'vitest';
import {
  ADVENTURE_ART_DAILY_LEAD_SEC,
  adventureArtStartForGenAt,
  nextAdventureArtGenUnixSeconds,
  nextReminderUnixSeconds,
  normalizeTaskDefinition,
} from '../domain/entities/ChoreTask.js';
import {
  alreadyHasDailyOutfitForStart,
  listDueDailyOutfitJobs,
  nextDailyOutfitFireMs,
} from '../domain/evolution/dailyOutfitSchedule.js';
import type { TaskEvolutionState } from '../domain/evolution/types.js';

function readySeed(partial?: Partial<TaskEvolutionState>): TaskEvolutionState {
  return {
    status: 'ready',
    updatedAt: 1,
    classId: 'WARRIOR',
    classLabel: 'Firefighter',
    seedPreviewDataUrl: 'data:image/png;base64,aaa',
    previewDataUrl: 'data:image/png;base64,bbb',
    manifest: {
      schemaVersion: 1,
      status: 'ready',
      classId: 'WARRIOR',
      classLabel: 'Firefighter',
      manifestVersion: 1,
      congratsLine: 'You did it!',
      plate: { w: 160, h: 240, cf: 'RGB565A8' },
      assets: {
        l1: { url: 'https://cdn.example/l1.bin', sha256: 'a', bytes: 10 },
        geared: { url: 'https://cdn.example/g.bin', sha256: 'b', bytes: 10 },
      },
    },
    ...partial,
  };
}

describe('nextAdventureArtGenUnixSeconds', () => {
  it('is null for one-shot quests', () => {
    expect(nextAdventureArtGenUnixSeconds('08:00', [], Date.now())).toBeNull();
  });

  it('is exactly 1 hour before the next occurrence start', () => {
    // Wednesday 2026-09-16 10:00 — next Mon 07:30 start → gen Mon 06:30
    const wed = new Date(2026, 8, 16, 10, 0, 0).getTime();
    const start = nextReminderUnixSeconds('07:30', [0], wed);
    const gen = nextAdventureArtGenUnixSeconds('07:30', [0], wed)!;
    expect(gen).toBe(start - ADVENTURE_ART_DAILY_LEAD_SEC);
    expect(adventureArtStartForGenAt(gen)).toBe(start);
    const genDate = new Date(gen * 1000);
    expect(genDate.getDay()).toBe(1); // Monday
    expect(genDate.getHours()).toBe(6);
    expect(genDate.getMinutes()).toBe(30);
  });

  it('skips a past T−1h window and schedules the following occurrence', () => {
    // Monday 07:00 — start is today 08:00, but T−1h (07:00) is not strictly future.
    // nextAdventureArtGenUnixSeconds requires genAt * 1000 > nowMs.
    const mon0700 = new Date(2026, 8, 14, 7, 0, 0).getTime(); // Mon Sep 14 2026
    const gen = nextAdventureArtGenUnixSeconds('08:00', [0, 1, 2, 3, 4], mon0700)!;
    // At exactly 07:00, genAt for today equals now → walk to Tuesday 07:00
    const tue0700 = Math.floor(new Date(2026, 8, 15, 7, 0, 0).getTime() / 1000);
    expect(gen).toBe(tue0700);
  });

  it('fires today when now is before T−1h', () => {
    const mon0600 = new Date(2026, 8, 14, 6, 0, 0).getTime();
    const gen = nextAdventureArtGenUnixSeconds('08:00', [0, 1, 2, 3, 4], mon0600)!;
    expect(gen).toBe(Math.floor(new Date(2026, 8, 14, 7, 0, 0).getTime() / 1000));
  });
});

describe('listDueDailyOutfitJobs / catch-up', () => {
  const living = ['child-leo'];

  function recurringTask(evo: TaskEvolutionState) {
    return normalizeTaskDefinition({
      id: 'task-brush',
      title: 'Brush teeth',
      category: 'HYGIENE',
      reminderTime: '08:00',
      repeatWeekdays: [0, 1, 2, 3, 4],
      assignedChildIds: ['child-leo'],
      evolutionByChildId: { 'child-leo': evo },
    });
  }

  it('returns empty when outside the lead window', () => {
    const mon1000 = new Date(2026, 8, 14, 10, 0, 0).getTime();
    const due = listDueDailyOutfitJobs([recurringTask(readySeed())], living, mon1000);
    expect(due).toEqual([]);
  });

  it('catch-up fires inside [start−1h, start) when not yet baked', () => {
    const mon0730 = new Date(2026, 8, 14, 7, 30, 0).getTime();
    const due = listDueDailyOutfitJobs([recurringTask(readySeed())], living, mon0730);
    expect(due).toHaveLength(1);
    expect(due[0]!.taskId).toBe('task-brush');
    expect(due[0]!.childId).toBe('child-leo');
    expect(due[0]!.forStartAt).toBe(
      Math.floor(new Date(2026, 8, 14, 8, 0, 0).getTime() / 1000)
    );
    expect(due[0]!.genAt).toBe(due[0]!.forStartAt - ADVENTURE_ART_DAILY_LEAD_SEC);
  });

  it('skips when dailyOutfitForStartAt already matches', () => {
    const mon0730 = new Date(2026, 8, 14, 7, 30, 0).getTime();
    const start = Math.floor(new Date(2026, 8, 14, 8, 0, 0).getTime() / 1000);
    const due = listDueDailyOutfitJobs(
      [recurringTask(readySeed({ dailyOutfitForStartAt: start }))],
      living,
      mon0730
    );
    expect(due).toEqual([]);
    expect(alreadyHasDailyOutfitForStart(readySeed({ dailyOutfitForStartAt: start }), start)).toBe(
      true
    );
  });

  it('skips one-shot and pending-in-flight kids', () => {
    const mon0730 = new Date(2026, 8, 14, 7, 30, 0).getTime();
    const oneShot = normalizeTaskDefinition({
      id: 'once',
      title: 'Park',
      reminderTime: '08:00',
      repeatWeekdays: [],
      assignedChildIds: ['child-leo'],
      evolutionByChildId: { 'child-leo': readySeed() },
    });
    const pending = recurringTask(readySeed({ dailyOutfitPendingStartAt: 1 }));
    expect(listDueDailyOutfitJobs([oneShot, pending], living, mon0730)).toEqual([]);
  });

  it('nextDailyOutfitFireMs points at the upcoming T−1h', () => {
    const mon0600 = new Date(2026, 8, 14, 6, 0, 0).getTime();
    const fire = nextDailyOutfitFireMs([recurringTask(readySeed())], living, mon0600)!;
    expect(fire).toBe(new Date(2026, 8, 14, 7, 0, 0).getTime());
  });
});
