/**
 * Factory: wire OpenAI-compatible gateway into CurriculumPlanner.
 * Parent Hero Coach is LLM-only — no Fake / Rules packs as “AI drafts”.
 */

import { FakeLlmAdapter } from '../../adapters/ai/FakeLlmAdapter.js';
import { LlmRouter } from '../../adapters/ai/LlmRouter.js';
import {
  coachLlmConfigFromEnv,
  OpenAiCompatibleAdapter,
} from '../../adapters/ai/OpenAiCompatibleAdapter.js';
import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { CurriculumPlanner } from './CurriculumPlanner.js';

/** True when PWA has a gateway base + bearer (Gemini / Meta / OpenAI-compat). */
export function isCoachLlmConfigured(
  env?: Record<string, string | undefined>
): boolean {
  return coachLlmConfigFromEnv(env) !== null;
}

/** LLM provider for suggest / voice — may include Fake offline fallback. */
export function createCoachLlmProvider(): ILlmProvider {
  const cfg = coachLlmConfigFromEnv();
  const fake = new FakeLlmAdapter();
  if (!cfg) return fake;
  return new LlmRouter([new OpenAiCompatibleAdapter(cfg), fake]);
}

/**
 * Parent Hero Coach planner — real gateway only.
 * Throws CoachLlmError when unset / unreachable / invalid AI JSON.
 */
export function createCoachPlanner(): CurriculumPlanner {
  const cfg = coachLlmConfigFromEnv();
  if (!cfg) {
    return new CurriculumPlanner(null, 'LLM_ONLY');
  }
  // Intentionally no FakeLlmAdapter — parents must only see live AI drafts.
  return new CurriculumPlanner(new OpenAiCompatibleAdapter(cfg), 'LLM_ONLY');
}
