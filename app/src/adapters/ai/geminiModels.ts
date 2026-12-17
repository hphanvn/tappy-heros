/**
 * Google Gemini model ids + logical alias maps for Coach / Evolution.
 * Secrets stay on the gateway — PWA only holds VITE_* bearer + base URL.
 */

import type { LlmModelAlias } from '../../domain/ports/ILlmProvider.js';

/** OpenAI-compatible Gemini API base (no trailing slash). */
export const GEMINI_OPENAI_COMPAT_BASE =
  'https://generativelanguage.googleapis.com/v1beta/openai';

/** Native Gemini generateContent API root. */
export const GEMINI_API_ROOT = 'https://generativelanguage.googleapis.com/v1beta';

export const GEMINI_MODELS = {
  /** Quest dialogue / class-assign / coach-fast */
  flashLite: 'gemini-3.5-flash-lite',
  /** Weekly scheduling / coach-strong / evo-class-strong */
  flash: 'gemini-3.8-flash',
  /** I2S voice feedback (gateway TTS path) */
  ttsLite: 'gemini-3.8-flash-lite-tts',
  /** Hero evolution / custom sprites */
  image: 'gemini-3.1-flash-lite-image',
} as const;

/** Alias → concrete Gemini model for OpenAiCompatibleAdapter. */
export const GEMINI_LLM_ALIAS_MODELS: Record<LlmModelAlias, string> = {
  'coach-fast': GEMINI_MODELS.flashLite,
  'coach-strong': GEMINI_MODELS.flash,
  'coach-local': GEMINI_MODELS.flashLite,
  'evo-class-fast': GEMINI_MODELS.flashLite,
  'evo-class-strong': GEMINI_MODELS.flash,
  'evo-class-local': GEMINI_MODELS.flashLite,
};

/** Default (Meta / OpenAI-shaped) aliases when Gemini is not selected. */
export const DEFAULT_LLM_ALIAS_MODELS: Record<LlmModelAlias, string> = {
  'coach-fast': 'gpt-4o-mini',
  'coach-strong': 'gpt-4o',
  'coach-local': 'gpt-4o-mini',
  'evo-class-fast': 'muse-spark-1.3',
  'evo-class-strong': 'muse-spark-1.3',
  'evo-class-local': 'gpt-4o-mini',
};

function readViteEnv(key: string, env?: Record<string, string | undefined>): string {
  if (env) return String(env[key] ?? '').trim();
  if (typeof import.meta === 'undefined') return '';
  const v = (import.meta.env as Record<string, unknown> | undefined)?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

/** True when PWA is configured to use Gemini via gateway. */
export function isGeminiLlmProvider(
  env?: Record<string, string | undefined>
): boolean {
  const provider = readViteEnv('VITE_COACH_LLM_PROVIDER', env).toLowerCase();
  return provider === 'gemini' || provider === 'google' || provider === 'google-gemini';
}

export function resolveLlmAliasModels(
  env?: Record<string, string | undefined>
): Record<LlmModelAlias, string> {
  return isGeminiLlmProvider(env)
    ? { ...GEMINI_LLM_ALIAS_MODELS }
    : { ...DEFAULT_LLM_ALIAS_MODELS };
}
