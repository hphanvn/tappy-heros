import { describe, it, expect } from 'vitest';
import {
  buildChildTaskHistory,
  emptyProfileHint,
  strengthImprovementFromProfile,
} from '../domain/coach/ChildActivityView.js';
import type { ChildCapabilityProfile } from '../domain/coach/types.js';
import {
  normalizeTaskDefinition,
  type TaskExecution,
} from '../domain/entities/ChoreTask.js';

describe('ChildActivityView', () => {
  it('builds history with date/time and finish labels', () => {
    const tasks = [
      normalizeTaskDefinition({
        id: 't1',
        title: 'Brush teeth',
        basePoints: 40,
        estimateDurationMinutes: 10,
        reminderTime: '08:00',
      }),
    ];
    const completedAt = new Date();
    completedAt.setHours(8, 12, 0, 0);
    const executions: TaskExecution[] = [
      {
        executionId: 'e1',
        taskId: 't1',
        childId: 'c1',
        status: 'APPROVED',
        pointsAwarded: 40,
        completedAt: completedAt.getTime(),
        idempotencyKey: 'k1',
      },
    ];
    const rows = buildChildTaskHistory('c1', executions, tasks);
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Brush teeth');
    expect(rows[0].completedLabel.length).toBeGreaterThan(0);
    expect(rows[0].finishMinutes).toBe(12);
    expect(rows[0].finishLabel).toMatch(/Finished in ~12 min/);
  });

  it('maps profile to Strength and Improvement (no weakness wording)', () => {
    const profile: ChildCapabilityProfile = {
      schemaVersion: 1,
      childId: 'c1',
      householdId: 'hh',
      ageBracket: 'PRIMARY_6_8',
      lookbackDays: 14,
      traits: [
        {
          traitId: 'INITIATIVE',
          score: 0.8,
          confidence: 0.7,
          evidence: [],
          trend: 'RISING',
          updatedAt: Date.now(),
        },
        {
          traitId: 'FOCUS',
          score: 0.4,
          confidence: 0.6,
          evidence: [],
          trend: 'FALLING',
          updatedAt: Date.now(),
        },
        {
          traitId: 'CONSISTENCY',
          score: 0.5,
          confidence: 0.5,
          evidence: [],
          trend: 'STABLE',
          updatedAt: Date.now(),
        },
        {
          traitId: 'CARE',
          score: 0.5,
          confidence: 0.4,
          evidence: [],
          trend: 'STABLE',
          updatedAt: Date.now(),
        },
        {
          traitId: 'RESPONSIBILITY',
          score: 0.5,
          confidence: 0.4,
          evidence: [],
          trend: 'STABLE',
          updatedAt: Date.now(),
        },
        {
          traitId: 'COURAGE',
          score: 0.5,
          confidence: 0.4,
          evidence: [],
          trend: 'STABLE',
          updatedAt: Date.now(),
        },
        {
          traitId: 'COOPERATION',
          score: 0.5,
          confidence: 0.4,
          evidence: [],
          trend: 'STABLE',
          updatedAt: Date.now(),
        },
      ],
      strengths: ['INITIATIVE'],
      growthAreas: ['FOCUS'],
      parentPriors: [],
      batteryComplete: true,
      modelMeta: {
        featureExtractorVersion: '1',
        inferenceMode: 'RULES',
      },
      updatedAt: Date.now(),
    };
    const view = strengthImprovementFromProfile(profile);
    expect(view.hasProfile).toBe(true);
    expect(view.strengths[0].label).toBe('Starting strong');
    expect(view.strengths[0].scorePct).toBe(80);
    expect(view.improvements[0].label).toBe('Finishing what you start');
    const blob = JSON.stringify(view).toLowerCase();
    expect(blob).not.toContain('weakness');
  });

  it('empty profile hint avoids negative framing', () => {
    const hint = emptyProfileHint('PRIMARY_6_8');
    expect(hint.toLowerCase()).not.toContain('weakness');
    expect(hint).toMatch(/Strength/);
  });
});
