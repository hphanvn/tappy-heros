import { describe, it, expect } from 'vitest';
import {
  heroStageFromPoints,
  stageTitle,
  pointsToNextStage,
  createMessyMonsterFromComboQuest,
  applyComboQuestProgress,
  findComboQuest,
  isComboQuest,
  isWeekendBossWindow,
  COMBO_QUEST_MIN_POINTS,
  messyMonsterEpisodeIndex,
  normalizeWeekendBoss,
} from '../domain/entities/HeroProgression.js';
import { applyGameplayAfterQuestComplete, ensureWeekendBoss } from '../domain/services/GameplayService.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import type { TaskDefinition } from '../domain/entities/ChoreTask.js';

describe('HeroProgression', () => {
  it('maps points to stages 1..5 for buddy art', () => {
    expect(heroStageFromPoints(0)).toBe(1);
    expect(heroStageFromPoints(1999)).toBe(1);
    expect(heroStageFromPoints(2000)).toBe(2);
    expect(heroStageFromPoints(9999)).toBe(2);
    expect(heroStageFromPoints(10000)).toBe(3);
    expect(heroStageFromPoints(30000)).toBe(4);
    expect(heroStageFromPoints(60000)).toBe(5);
    expect(heroStageFromPoints(999999)).toBe(5);
  });

  it('stage titles for art labels', () => {
    expect(stageTitle(1)).toBe('Hatchling');
    expect(stageTitle(5)).toBe('Majestic');
  });

  it('pointsToNextStage progress', () => {
    const p = pointsToNextStage(1000);
    expect(p.stage).toBe(1);
    expect(p.nextStage).toBe(2);
    expect(p.pointsNeeded).toBe(1000);
    expect(p.progress01).toBeCloseTo(0.5);
  });

  it('combo quest requires ≥5000 pts and 2+ living assignees', () => {
    const living = ['a', 'b'];
    expect(
      isComboQuest({ id: 'q1', basePoints: 4999, assignedChildIds: ['a', 'b'] }, living)
    ).toBe(false);
    expect(
      isComboQuest({ id: 'q1', basePoints: 5000, assignedChildIds: ['a'] }, living)
    ).toBe(false);
    expect(
      isComboQuest({ id: 'q1', basePoints: 5000, assignedChildIds: ['a', 'b'] }, living)
    ).toBe(true);
    const best = findComboQuest(
      [
        { id: 'small', basePoints: 100, assignedChildIds: ['a', 'b'] },
        { id: 'big', basePoints: 8000, assignedChildIds: ['a', 'b'] },
        { id: 'mid', basePoints: 6000, assignedChildIds: ['a', 'b'] },
      ],
      living
    );
    expect(best?.id).toBe('big');
  });

  it('creates Messy Monster from combo quest (HP = quest points)', () => {
    const boss = createMessyMonsterFromComboQuest({
      weekId: '2026-W38',
      questId: 'combo-1',
      questPoints: 7500,
      assigneeIds: ['a', 'b'],
    });
    expect(boss.name).toBe('Messy Monster');
    expect(boss.episodeTitle).toMatch(/^vs /);
    expect(boss.hpMax).toBe(7500);
    expect(boss.hp).toBe(7500);
    expect(boss.comboQuestId).toBe('combo-1');
    expect(boss.assigneeIds).toEqual(['a', 'b']);
    expect(messyMonsterEpisodeIndex('2026-W01')).toBe(messyMonsterEpisodeIndex('2026-W01'));
  });

  it('defeats boss when every assignee finishes the combo quest', () => {
    const boss = createMessyMonsterFromComboQuest({
      weekId: '2026-W40',
      questId: 'combo-1',
      questPoints: COMBO_QUEST_MIN_POINTS,
      assigneeIds: ['a', 'b'],
    });
    const mid = applyComboQuestProgress({
      boss,
      completedChildId: 'a',
      completedAssigneeIds: ['a'],
      nowMs: Date.parse('2026-09-19T12:00:00Z'),
    });
    expect(mid.justDefeated).toBe(false);
    expect(mid.boss.hp).toBe(Math.round(COMBO_QUEST_MIN_POINTS / 2));

    const done = applyComboQuestProgress({
      boss: mid.boss,
      completedChildId: 'b',
      completedAssigneeIds: ['a', 'b'],
      nowMs: Date.parse('2026-09-19T13:00:00Z'),
    });
    expect(done.justDefeated).toBe(true);
    expect(done.boss.hp).toBe(0);
    expect(done.boss.defeatedAt).toBeTruthy();
  });

  it('normalizeWeekendBoss ignores legacy defeat_loot_granted', () => {
    const boss = normalizeWeekendBoss({
      id: 'messy-2026-W38',
      name: 'Messy Monster',
      hp: 0,
      hp_max: 5000,
      combo_active: false,
      active_until: new Date(Date.now() + 86400000).toISOString(),
      defeat_loot_granted: true,
    });
    expect(boss?.defeatedAt).toBeTruthy();
    expect((boss as { defeatLootGranted?: boolean } | null)?.defeatLootGranted).toBeUndefined();
    expect((boss as { capsuleAwardsGranted?: boolean } | null)?.capsuleAwardsGranted).toBeUndefined();
  });

  it('ensureWeekendBoss spawns only with combo quest in weekend window', () => {
    const sat = Date.parse('2026-09-19T12:00:00');
    const comboTask: TaskDefinition = {
      id: 'combo-1',
      householdId: 'hh-1',
      category: 'CUSTOM',
      title: 'Big Clean',
      basePoints: 5000,
      cooldownSeconds: 0,
      estimateDurationMinutes: 30,
      iconSlug: 'star',
      isActive: true,
      reminderTime: '10:00',
      repeatWeekdays: [5, 6],
      assignedChildIds: ['a', 'b'],
      hasVoiceNote: false,
    };
    const boss = ensureWeekendBoss(null, {
      tasks: [comboTask],
      livingChildIds: ['a', 'b'],
      nowMs: sat,
    });
    expect(boss?.comboQuestId).toBe('combo-1');
    expect(boss?.hpMax).toBe(5000);

    const none = ensureWeekendBoss(null, {
      tasks: [{ ...comboTask, basePoints: 100 }],
      livingChildIds: ['a', 'b'],
      nowMs: sat,
    });
    expect(none).toBeNull();
  });

  it('completing combo quest as last assignee banishes the boss', () => {
    const kids = ['a', 'b'].map(
      (id) =>
        new ChildProfile({
          id,
          householdId: 'h1',
          localNickname: id === 'a' ? 'Ava' : 'Leo',
          ageBracket: 'PRIMARY_6_8',
          activeHeroSlug: 'dragon',
          activeCostumeId: 0,
          currentCycleIndex: 1,
          createdAt: Date.parse('2026-09-01T00:00:00'),
          heroStage: 1,
        })
    );
    const boss = createMessyMonsterFromComboQuest({
      weekId: '2026-W38',
      questId: 'combo-1',
      questPoints: 5000,
      assigneeIds: ['a', 'b'],
    });
    const afterA = applyGameplayAfterQuestComplete({
      children: kids,
      childId: 'a',
      questId: 'combo-1',
      pointsAfterAward: 5000,
      executions: [],
      weekendBoss: boss,
      completedAtMs: Date.parse('2026-09-19T12:00:00'),
      random: () => 0.99,
    });
    expect(afterA.bossJustDefeated).toBe(false);
    expect(afterA.weekendBoss?.hp).toBe(2500);

    const afterB = applyGameplayAfterQuestComplete({
      children: afterA.children,
      childId: 'b',
      questId: 'combo-1',
      pointsAfterAward: 5000,
      executions: [
        {
          executionId: 'e1',
          taskId: 'combo-1',
          childId: 'a',
          status: 'APPROVED',
          pointsAwarded: 5000,
          completedAt: Date.parse('2026-09-19T12:00:00'),
          idempotencyKey: 'k1',
        },
      ],
      weekendBoss: afterA.weekendBoss,
      completedAtMs: Date.parse('2026-09-19T13:00:00'),
      random: () => 0.99,
    });
    expect(afterB.bossJustDefeated).toBe(true);
    expect(afterB.weekendBoss?.hp).toBe(0);
  });

  it('detects weekend boss window', () => {
    expect(isWeekendBossWindow(new Date('2026-09-19T12:00:00').getTime())).toBe(true);
    expect(isWeekendBossWindow(new Date('2026-09-18T17:00:00').getTime())).toBe(false);
    expect(isWeekendBossWindow(new Date('2026-09-18T18:00:00').getTime())).toBe(true);
  });
});
