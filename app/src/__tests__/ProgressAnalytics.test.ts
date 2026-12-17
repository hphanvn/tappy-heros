import { describe, expect, it } from 'vitest';
import { buildChildProgressSnapshot } from '../domain/coach/ProgressAnalytics.js';
import type { TaskDefinition, TaskExecution } from '../domain/entities/ChoreTask.js';
import type { ChildCapabilityProfile } from '../domain/coach/types.js';
import { ALL_TRAITS } from '../domain/coach/types.js';

function makeTask(id: string, category: TaskDefinition['category'] = 'HYGIENE'): TaskDefinition {
  return {
    id,
    householdId: 'h1',
    title: `Quest ${id}`,
    category,
    basePoints: 10,
    cooldownSeconds: 0,
    estimateDurationMinutes: 10,
    iconSlug: 'sparkle',
    isActive: true,
    reminderTime: '08:00',
    repeatWeekdays: [0, 1, 2, 3, 4],
    assignedChildIds: ['c1'],
    hasVoiceNote: false,
  };
}

function makeEx(
  partial: Partial<TaskExecution> & Pick<TaskExecution, 'executionId' | 'status' | 'completedAt'>
): TaskExecution {
  return {
    taskId: 't1',
    childId: 'c1',
    pointsAwarded: 10,
    ...partial,
  } as TaskExecution;
}

describe('buildChildProgressSnapshot', () => {
  it('computes completion rate, weeks, and hero score', () => {
    const now = Date.parse('2026-10-17T12:00:00');
    const profile: ChildCapabilityProfile = {
      schemaVersion: 1,
      childId: 'c1',
      householdId: 'h1',
      ageBracket: 'PRIMARY_6_8',
      lookbackDays: 7,
      traits: ALL_TRAITS.map((traitId) => ({
        traitId,
        score: traitId === 'CARE' ? 0.8 : 0.55,
        confidence: 0.7,
        evidence: [],
        trend: 'STABLE',
        updatedAt: now,
      })),
      strengths: ['CARE'],
      growthAreas: [],
      parentPriors: [],
      batteryComplete: false,
      modelMeta: { featureExtractorVersion: 'battery-v1', inferenceMode: 'RULES' },
      updatedAt: now,
    };

    const snap = buildChildProgressSnapshot({
      childId: 'c1',
      tasks: [makeTask('t1'), makeTask('t2', 'RESPONSIBILITY')],
      executions: [
        makeEx({
          executionId: 'e1',
          status: 'APPROVED',
          completedAt: now - 2 * 24 * 3600 * 1000,
          pointsAwarded: 20,
        }),
        makeEx({
          executionId: 'e2',
          status: 'APPROVED',
          completedAt: now - 1 * 24 * 3600 * 1000,
          taskId: 't2',
          pointsAwarded: 15,
        }),
        makeEx({
          executionId: 'e3',
          status: 'REVOKED',
          completedAt: now - 3 * 24 * 3600 * 1000,
          pointsAwarded: 0,
        }),
      ],
      profile,
      nowMs: now,
      weekCount: 4,
    });

    expect(snap.totalCompleted).toBe(2);
    expect(snap.totalRevoked).toBe(1);
    expect(snap.completionRate).toBeCloseTo(2 / 3, 5);
    expect(snap.weeks).toHaveLength(4);
    expect(snap.heroScore).toBeGreaterThan(0);
    expect(snap.heroScore).toBeLessThanOrEqual(100);
    expect(snap.categories.length).toBeGreaterThan(0);
    expect(snap.traitBars).toHaveLength(ALL_TRAITS.length);
  });

  it('stays at zero Hero Score, traits, and pts when no quests are done', () => {
    const now = Date.parse('2026-10-17T12:00:00');
    const emptyProfile: ChildCapabilityProfile = {
      schemaVersion: 1,
      childId: 'c1',
      householdId: 'h1',
      ageBracket: 'PRIMARY_6_8',
      lookbackDays: 7,
      traits: ALL_TRAITS.map((traitId) => ({
        traitId,
        score: 0.5, // PersonalityEngine neutral — must not inflate Progress UI
        confidence: 0,
        evidence: [],
        trend: 'STABLE',
        updatedAt: now,
      })),
      strengths: [],
      growthAreas: [],
      parentPriors: [],
      batteryComplete: false,
      modelMeta: { featureExtractorVersion: 'battery-v1', inferenceMode: 'RULES' },
      updatedAt: now,
    };

    const snap = buildChildProgressSnapshot({
      childId: 'c1',
      tasks: [makeTask('t1')],
      executions: [],
      profile: emptyProfile,
      pointsBalance: 120, // stale ledger must not invent pts before any completion
      nowMs: now,
      weekCount: 4,
    });

    expect(snap.totalCompleted).toBe(0);
    expect(snap.totalPoints).toBe(0);
    expect(snap.heroScore).toBe(0);
    expect(snap.traitBars.every((t) => t.scorePct === 0)).toBe(true);
    expect(snap.traitBars.every((t) => t.confidencePct === 0)).toBe(true);
  });

  it('zeros trait bars when profile is missing', () => {
    const snap = buildChildProgressSnapshot({
      childId: 'c1',
      tasks: [],
      executions: [],
      profile: null,
      nowMs: Date.parse('2026-10-17T12:00:00'),
    });
    expect(snap.heroScore).toBe(0);
    expect(snap.totalPoints).toBe(0);
    expect(snap.traitBars.every((t) => t.scorePct === 0 && t.confidencePct === 0)).toBe(true);
  });
});
