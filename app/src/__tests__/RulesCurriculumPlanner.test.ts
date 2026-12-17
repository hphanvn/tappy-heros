import { describe, it, expect } from 'vitest';
import { planQuestPackRules } from '../domain/coach/RulesCurriculumPlanner.js';
import { buildCapabilityProfile } from '../domain/coach/PersonalityEngine.js';
import type { QuestPackRequest } from '../domain/coach/types.js';

describe('RulesCurriculumPlanner', () => {
  it('emits one daily quest when maxQuests is 1', () => {
    const profile = buildCapabilityProfile({
      childId: 'c1',
      householdId: 'hh-1',
      ageBracket: 'PRIMARY_6_8',
      outcomes: [],
    });
    profile.strengths = ['CARE'];
    profile.growthAreas = ['INITIATIVE'];

    const result = planQuestPackRules({
      schemaVersion: 1,
      child: {
        childId: 'c1',
        name: 'Ava',
        ageBracket: 'PRIMARY_6_8',
        heroSlug: 'dragon',
        heroStage: 1,
      },
      profile,
      householdConstraints: {
        maxQuests: 1,
        existingTaskIds: [],
        timezone: 'UTC',
        weekStartEpoch: 1,
      },
      policy: { growthShare: 0.6, strengthShare: 0.4, tone: 'ENCOURAGING' },
    });
    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0].repeatWeekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('emits ~60/40 growth/strength drafts within maxQuests', () => {
    const profile = buildCapabilityProfile({
      childId: 'c1',
      householdId: 'hh-1',
      ageBracket: 'PRIMARY_6_8',
      outcomes: [],
    });
    // Seed strengths / growth for deterministic mix
    profile.strengths = ['CARE'];
    profile.growthAreas = ['INITIATIVE', 'CONSISTENCY'];

    const request: QuestPackRequest = {
      schemaVersion: 1,
      child: {
        childId: 'c1',
        name: 'Ava',
        ageBracket: 'PRIMARY_6_8',
        heroSlug: 'dragon',
        heroStage: 2,
      },
      profile,
      householdConstraints: {
        maxQuests: 6,
        existingTaskIds: [],
        timezone: 'UTC',
        weekStartEpoch: 0,
      },
      policy: { growthShare: 0.6, strengthShare: 0.4, tone: 'ENCOURAGING' },
    };

    const result = planQuestPackRules(request);
    expect(result.drafts).toHaveLength(6);
    const growth = result.drafts.filter((d) => d.trainingGoal.mode === 'GROWTH');
    const strength = result.drafts.filter((d) => d.trainingGoal.mode === 'STRENGTH');
    expect(growth.length).toBe(4);
    expect(strength.length).toBe(2);
    expect(result.drafts.every((d) => d.heroLine.length > 0)).toBe(true);
    expect(result.providerMeta.providerId).toBe('rules');
  });
});
