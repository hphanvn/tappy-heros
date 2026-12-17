import { describe, it, expect } from 'vitest';
import { parseLlmPackJson } from '../domain/coach/LlmCurriculumPlanner.js';
import { buildCapabilityProfile } from '../domain/coach/PersonalityEngine.js';
import type { QuestPackRequest } from '../domain/coach/types.js';

function sampleRequest(): QuestPackRequest {
  const profile = buildCapabilityProfile({
    childId: 'c1',
    householdId: 'hh-1',
    ageBracket: 'PRIMARY_6_8',
    outcomes: [],
  });
  profile.growthAreas = ['INITIATIVE'];
  profile.strengths = ['CARE'];
  return {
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
      maxQuests: 4,
      existingTaskIds: [],
      timezone: 'UTC',
      weekStartEpoch: 1,
    },
    policy: { growthShare: 0.6, strengthShare: 0.4, tone: 'ENCOURAGING' },
  };
}

describe('LlmCurriculumPlanner parseLlmPackJson', () => {
  it('accepts valid pack JSON and clamps to maxQuests', () => {
    const req = sampleRequest();
    const parsed = parseLlmPackJson(
      {
        weeklyNarrativeForParent: 'A kind week of training.',
        drafts: [
          {
            title: 'Micro start',
            category: 'RESPONSIBILITY',
            basePoints: 30,
            estimateDurationMinutes: 5,
            reminderTime: '08:00',
            trainingMode: 'GROWTH',
            primaryTrait: 'INITIATIVE',
            scaffoldLevel: 1,
            heroLine: 'Start strong, little dragon.',
            parentRationale: 'Scaffold initiative.',
          },
          {
            title: 'Care spotlight',
            category: 'HYGIENE',
            basePoints: 40,
            estimateDurationMinutes: 8,
            reminderTime: '16:30',
            trainingMode: 'STRENGTH',
            primaryTrait: 'CARE',
            scaffoldLevel: 2,
            heroLine: 'Your care shines.',
            parentRationale: 'Amplify care.',
          },
          {
            title: 'Extra',
            category: 'CUSTOM',
            basePoints: 20,
            estimateDurationMinutes: 5,
            reminderTime: '09:00',
            trainingMode: 'GROWTH',
            primaryTrait: 'FOCUS',
            scaffoldLevel: 1,
            heroLine: 'Focus island.',
            parentRationale: 'Bonus.',
          },
          {
            title: 'Extra 2',
            category: 'CUSTOM',
            basePoints: 20,
            estimateDurationMinutes: 5,
            reminderTime: '09:30',
            trainingMode: 'STRENGTH',
            primaryTrait: 'CARE',
            scaffoldLevel: 2,
            heroLine: 'Care again.',
            parentRationale: 'Bonus.',
          },
          {
            title: 'Dropped by max',
            category: 'CUSTOM',
            basePoints: 20,
            estimateDurationMinutes: 5,
            reminderTime: '10:00',
            trainingMode: 'GROWTH',
            primaryTrait: 'CONSISTENCY',
            scaffoldLevel: 1,
            heroLine: 'Show up.',
            parentRationale: 'Bonus.',
          },
        ],
      },
      req,
      {
        providerId: 'test',
        modelId: 'm',
        latencyMs: 1,
        requestId: 'r1',
      }
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.drafts).toHaveLength(4);
    expect(parsed!.drafts[0].trainingGoal.primaryTrait).toBe('INITIATIVE');
  });

  it('accepts a single daily quest when maxQuests is 1', () => {
    const req = sampleRequest();
    req.householdConstraints.maxQuests = 1;
    const parsed = parseLlmPackJson(
      {
        weeklyNarrativeForParent: 'One kindness quest each day.',
        drafts: [
          {
            title: 'Kindness check-in',
            category: 'CUSTOM',
            basePoints: 30,
            estimateDurationMinutes: 5,
            reminderTime: '08:00',
            trainingMode: 'GROWTH',
            primaryTrait: 'CARE',
            scaffoldLevel: 1,
            heroLine: 'Share a kind moment today.',
            parentRationale: 'Daily practice for the kindness topic.',
          },
        ],
      },
      req,
      {
        providerId: 'test',
        modelId: 'm',
        latencyMs: 1,
        requestId: 'r-daily',
      }
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.drafts).toHaveLength(1);
    expect(parsed!.drafts[0].title).toBe('Kindness check-in');
    expect(parsed!.drafts[0].repeatWeekdays).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('rejects shame language in hero lines by substituting fallback', () => {
    const req = sampleRequest();
    const parsed = parseLlmPackJson(
      {
        weeklyNarrativeForParent: 'ok',
        drafts: [
          {
            title: 'A',
            category: 'CUSTOM',
            basePoints: 10,
            estimateDurationMinutes: 5,
            reminderTime: '08:00',
            trainingMode: 'GROWTH',
            primaryTrait: 'INITIATIVE',
            scaffoldLevel: 1,
            heroLine: 'Stop being lazy',
            parentRationale: 'fine',
          },
          {
            title: 'B',
            category: 'CUSTOM',
            basePoints: 10,
            estimateDurationMinutes: 5,
            reminderTime: '08:00',
            trainingMode: 'STRENGTH',
            primaryTrait: 'CARE',
            scaffoldLevel: 2,
            heroLine: 'Nice work',
            parentRationale: 'fine',
          },
        ],
      },
      req,
      { providerId: 't', modelId: 'm', latencyMs: 1, requestId: 'r' }
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.drafts[0].heroLine.toLowerCase()).not.toContain('lazy');
  });
});
