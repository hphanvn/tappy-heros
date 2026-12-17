import { describe, expect, it } from 'vitest';
import { parseLlmPackJson, planQuestPackWithLlm } from '../domain/coach/LlmCurriculumPlanner.js';
import { buildCapabilityProfile } from '../domain/coach/PersonalityEngine.js';
import { describeParentPrior } from '../domain/coach/parentPriors.js';
import { analyzeChildCharacter } from '../domain/coach/CharacterInsightService.js';
import { buildChildProgressSnapshot } from '../domain/coach/ProgressAnalytics.js';
import { TRAIT_LABELS, traitLabel, type QuestPackRequest } from '../domain/coach/types.js';
import type {
  ILlmProvider,
  LlmCompletionRequest,
  LlmCompletionResult,
} from '../domain/ports/ILlmProvider.js';

const PACK_JSON = {
  weeklyNarrativeForParent: 'Tuần rèn luyện nhẹ nhàng.',
  drafts: [
    {
      title: 'Tự dọn giày',
      category: 'RESPONSIBILITY',
      basePoints: 20,
      estimateDurationMinutes: 5,
      reminderTime: '08:00',
      trainingMode: 'GROWTH',
      primaryTrait: 'INITIATIVE',
      scaffoldLevel: 1,
      heroLine: 'Bắt đầu thật mạnh nhé!',
      parentRationale: 'Hỗ trợ chủ động.',
    },
  ],
};

function recordingLlm(json: unknown): { llm: ILlmProvider; calls: LlmCompletionRequest[] } {
  const calls: LlmCompletionRequest[] = [];
  const llm = {
    providerId: 'test-gateway',
    async complete(req: LlmCompletionRequest): Promise<LlmCompletionResult> {
      calls.push(req);
      return {
        text: JSON.stringify(json),
        json,
        meta: { providerId: 'test-gateway', modelId: 'm', latencyMs: 1, requestId: 'r' },
      };
    },
    async ping() {
      return { ok: true, latencyMs: 1, detail: 'TestGateway' };
    },
  } as unknown as ILlmProvider;
  return { llm, calls };
}

function request(locale: 'en' | 'vi'): QuestPackRequest {
  const profile = buildCapabilityProfile({
    childId: 'c1',
    householdId: 'hh',
    ageBracket: 'PRIMARY_6_8',
    outcomes: [],
    parentPriors: ['MORNING_HARD', 'SHY_NEW'],
  });
  profile.growthAreas = ['INITIATIVE'];
  profile.strengths = ['CARE'];
  return {
    schemaVersion: 1,
    child: { childId: 'c1', name: 'An', ageBracket: 'PRIMARY_6_8', heroSlug: 'dragon', heroStage: 1 },
    profile,
    householdConstraints: { maxQuests: 1, existingTaskIds: [], timezone: 'UTC', weekStartEpoch: 1 },
    policy: { growthShare: 0.6, strengthShare: 0.4, tone: 'ENCOURAGING' },
    parentFocusTopic: 'Tử tế',
    locale,
  };
}

describe('Coach prompts use household-locale trait labels and readable priors (COACH-11)', () => {
  it('vi prompt uses Vietnamese trait labels and prior sentences, not English labels or raw codes', async () => {
    const { llm, calls } = recordingLlm(PACK_JSON);
    await planQuestPackWithLlm(llm, request('vi'), { allowRulesFallback: false });
    const user = calls[0]!.messages.find((m) => m.role === 'user')!.content;
    expect(user).toContain(traitLabel('INITIATIVE', 'vi'));
    expect(user).toContain(traitLabel('CARE', 'vi'));
    expect(user).not.toContain(TRAIT_LABELS.INITIATIVE);
    expect(user).not.toContain(TRAIT_LABELS.CARE);
    expect(user).toContain(describeParentPrior('MORNING_HARD', 'vi'));
    expect(user).toContain(describeParentPrior('SHY_NEW', 'vi'));
    expect(user).not.toMatch(/MORNING_HARD|SHY_NEW/);
  });

  it('en prompt expands prior codes into English sentences', async () => {
    const { llm, calls } = recordingLlm(PACK_JSON);
    await planQuestPackWithLlm(llm, request('en'), { allowRulesFallback: false });
    const user = calls[0]!.messages.find((m) => m.role === 'user')!.content;
    expect(user).toContain(describeParentPrior('MORNING_HARD', 'en'));
    expect(user).not.toMatch(/MORNING_HARD|SHY_NEW/);
    expect(user).toContain(TRAIT_LABELS.INITIATIVE);
  });

  it('unknown prior text passes through unchanged', () => {
    expect(describeParentPrior('Loves dinosaurs', 'vi')).toBe('Loves dinosaurs');
  });

  it('fallback hero line / rationale follow the request locale', () => {
    const parsed = parseLlmPackJson(
      { drafts: [{ ...PACK_JSON.drafts[0], heroLine: '', parentRationale: '' }] },
      request('vi'),
      { providerId: 'p', modelId: 'm', latencyMs: 1, requestId: 'r' }
    )!;
    expect(parsed.drafts[0]!.heroLine).toContain(traitLabel('INITIATIVE', 'vi').toLowerCase());
    expect(parsed.drafts[0]!.parentRationale).toContain(traitLabel('INITIATIVE', 'vi'));
    expect(parsed.drafts[0]!.heroLine).not.toContain(TRAIT_LABELS.INITIATIVE.toLowerCase());
  });

  it('Progress insight prompt uses localized trait labels', async () => {
    const { llm, calls } = recordingLlm({
      characterSummary: 'x',
      strengthsNarrative: 'y',
      growthNarrative: 'z',
      coachHints: ['a', 'b'],
    });
    const profile = buildCapabilityProfile({
      childId: 'c1',
      householdId: 'hh',
      ageBracket: 'PRIMARY_6_8',
      outcomes: [],
    });
    const snapshot = buildChildProgressSnapshot({ childId: 'c1', executions: [], tasks: [], profile });
    await analyzeChildCharacter({ childName: 'An', ageBracket: 'PRIMARY_6_8', snapshot, llm, locale: 'vi' });
    const user = calls[0]!.messages.find((m) => m.role === 'user')!.content;
    expect(user).toContain(traitLabel('FOCUS', 'vi'));
    expect(user).not.toContain(TRAIT_LABELS.FOCUS);
  });
});
