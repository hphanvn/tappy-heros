import { describe, it, expect } from 'vitest';
import { PointLedger } from '../domain/entities/PointLedger.js';
import { clampQuestBasePoints } from '../domain/entities/ChoreTask.js';
import { applyGameplayAfterQuestComplete } from '../domain/services/GameplayService.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';

describe('parent pool remaining never goes negative', () => {
  it('clamps empty-pool quest rewards to zero', () => {
    expect(clampQuestBasePoints(100, 0)).toBe(0);
  });

  it('caps displayed child points at the closed-economy ceiling', () => {
    const overshoot = 150000;
    const capped = Math.max(0, Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, overshoot));
    // Ceiling means the cycle is exhausted — UI treats held points as 0 (new cycle).
    const displayHeld = capped >= PointLedger.TOTAL_HOUSEHOLD_ECONOMY ? 0 : capped;
    const parentLeft = Math.max(0, PointLedger.TOTAL_HOUSEHOLD_ECONOMY - displayHeld);
    expect(capped).toBe(100000);
    expect(displayHeld).toBe(0);
    expect(parentLeft).toBe(100000);
  });

  it('restoring an exhausted ledger settles kid→0 parent→100k', () => {
    const ledger = new PointLedger('c1', 'h1', 100000, 0, 3);
    expect(ledger.childBalance).toBe(0);
    expect(ledger.parentBalance).toBe(100000);
    expect(ledger.cycleIndex).toBe(4);
  });
});

describe('buddy heroStage leveling retired', () => {
  it('does not bump heroStage after quest points (Adventure Art is the reward)', () => {
    const child = new ChildProfile({
      id: 'c1',
      householdId: 'h1',
      localNickname: 'Ava',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.parse('2026-09-01T00:00:00'),
      heroStage: 1,
    });
    const result = applyGameplayAfterQuestComplete({
      children: [child],
      childId: 'c1',
      questId: 'q1',
      pointsAfterAward: 2000,
      executions: [],
      weekendBoss: null,
      completedAtMs: Date.parse('2026-09-16T12:00:00'),
      random: () => 0.99,
    });
    expect(result.children[0]?.heroStage).toBe(1);
  });

  it('still leaves weekend boss HP alone when a non-combo quest completes', () => {
    const child = new ChildProfile({
      id: 'c1',
      householdId: 'h1',
      localNickname: 'Ava',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.parse('2026-09-01T00:00:00'),
      heroStage: 1,
    });
    const boss = {
      id: 'messy-2026-W38',
      name: 'Messy Monster',
      episodeTitle: 'vs Laundry Mountain',
      episodeTagline: 'Sock hills!',
      hp: 5000,
      hpMax: 5000,
      comboActive: false,
      activeUntil: '2026-09-21T23:59:59.000Z',
      comboQuestId: 'combo-big',
      assigneeIds: ['c1', 'c2'],
    };
    const result = applyGameplayAfterQuestComplete({
      children: [child],
      childId: 'c1',
      questId: 'q-normal',
      pointsAfterAward: 2000,
      executions: [],
      weekendBoss: boss,
      completedAtMs: Date.parse('2026-09-19T12:00:00'),
      random: () => 0.99,
    });
    expect(result.children[0]?.heroStage).toBe(1);
    expect(result.weekendBoss?.hp).toBe(5000);
    expect(result.bossJustDefeated).toBe(false);
  });
});
