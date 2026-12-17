import { describe, it, expect } from 'vitest';
import {
  CoachLlmError,
  CurriculumPlanner,
} from '../domain/coach/CurriculumPlanner.js';
import { buildCapabilityProfile } from '../domain/coach/PersonalityEngine.js';
import type {
  ILlmProvider,
  LlmCompletionRequest,
  LlmCompletionResult,
} from '../domain/ports/ILlmProvider.js';
import type { QuestPackRequest } from '../domain/coach/types.js';

function sampleRequest(): QuestPackRequest {
  const profile = buildCapabilityProfile({
    childId: 'c1',
    householdId: 'hh-1',
    ageBracket: 'PRIMARY_6_8',
    outcomes: [],
  });
  profile.strengths = ['CARE'];
  profile.growthAreas = ['INITIATIVE'];
  return {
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
      maxQuests: 4,
      existingTaskIds: [],
      timezone: 'UTC',
      weekStartEpoch: 0,
    },
    policy: { growthShare: 0.6, strengthShare: 0.4, tone: 'ENCOURAGING' },
  };
}

class DeadLlm implements ILlmProvider {
  readonly providerId = 'dead';
  async ping() {
    return { ok: false, detail: 'down' };
  }
  async complete(_req: LlmCompletionRequest): Promise<LlmCompletionResult> {
    throw new Error('should not complete');
  }
}

class FakeDetailLlm implements ILlmProvider {
  readonly providerId = 'fake-detail';
  async ping() {
    return { ok: true, detail: 'FakeLlmAdapter' };
  }
  async complete(_req: LlmCompletionRequest): Promise<LlmCompletionResult> {
    throw new Error('should not complete');
  }
}

describe('CurriculumPlanner LLM_ONLY', () => {
  it('throws NOT_CONFIGURED when no LLM is wired', async () => {
    const planner = new CurriculumPlanner(null, 'LLM_ONLY');
    await expect(planner.plan(sampleRequest())).rejects.toMatchObject({
      name: 'CoachLlmError',
      code: 'NOT_CONFIGURED',
    } satisfies Partial<CoachLlmError>);
  });

  it('throws UNAVAILABLE when ping fails', async () => {
    const planner = new CurriculumPlanner(new DeadLlm(), 'LLM_ONLY');
    await expect(planner.plan(sampleRequest())).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
  });

  it('rejects FakeLlmAdapter ping detail (no mock drafts as AI)', async () => {
    const planner = new CurriculumPlanner(new FakeDetailLlm(), 'LLM_ONLY');
    await expect(planner.plan(sampleRequest())).rejects.toMatchObject({
      code: 'UNAVAILABLE',
    });
  });

  it('RULES mode still returns deterministic templates for tests', async () => {
    const planner = new CurriculumPlanner(null, 'RULES');
    const result = await planner.plan(sampleRequest());
    expect(result.providerMeta.providerId).toBe('rules');
    expect(result.drafts.length).toBeGreaterThan(0);
  });
});
