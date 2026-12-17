/**
 * Orchestrates quest pack generation.
 * Parent Hero Coach uses LLM_ONLY — never ship prebuilt rules templates as “AI”.
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { planQuestPackWithLlm } from './LlmCurriculumPlanner.js';
import { planQuestPackRules } from './RulesCurriculumPlanner.js';
import type { QuestPackRequest, QuestPackResult } from './types.js';

export type CurriculumPlannerMode = 'RULES' | 'LLM_WITH_RULES_FALLBACK' | 'LLM_ONLY';

export class CoachLlmError extends Error {
  constructor(
    message: string,
    readonly code: 'NOT_CONFIGURED' | 'UNAVAILABLE' | 'PARSE_FAILED' | 'REQUEST_FAILED'
  ) {
    super(message);
    this.name = 'CoachLlmError';
  }
}

export class CurriculumPlanner {
  constructor(
    private readonly llm: ILlmProvider | null = null,
    private readonly mode: CurriculumPlannerMode = 'LLM_WITH_RULES_FALLBACK'
  ) {}

  async plan(request: QuestPackRequest): Promise<QuestPackResult> {
    if (this.mode === 'RULES') {
      return planQuestPackRules(request);
    }

    if (!this.llm) {
      if (this.mode === 'LLM_ONLY') {
        throw new CoachLlmError(
          'AI Coach needs a gateway. Set VITE_COACH_LLM_BASE_URL and VITE_COACH_LLM_API_KEY.',
          'NOT_CONFIGURED'
        );
      }
      return planQuestPackRules(request);
    }

    try {
      const ping = await this.llm.ping();
      if (!ping.ok || ping.detail === 'FakeLlmAdapter') {
        if (this.mode === 'LLM_ONLY') {
          throw new CoachLlmError(
            'AI gateway is not reachable. Check the Gemini Worker URL and token.',
            'UNAVAILABLE'
          );
        }
        return planQuestPackRules(request);
      }
      return await planQuestPackWithLlm(this.llm, request, {
        allowRulesFallback: this.mode !== 'LLM_ONLY',
      });
    } catch (e) {
      if (e instanceof CoachLlmError) throw e;
      if (this.mode === 'LLM_ONLY') {
        throw new CoachLlmError(
          e instanceof Error ? e.message : 'AI request failed',
          'REQUEST_FAILED'
        );
      }
      return planQuestPackRules(request);
    }
  }
}
