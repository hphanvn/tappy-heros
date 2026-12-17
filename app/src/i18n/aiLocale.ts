/**
 * Language instructions for LLM / image-adjacent prose.
 * JSON keys stay English; all parent- and kid-facing prose follows locale.
 */

import { readLocale, type AppLocale } from './preference.js';

export function languageName(locale: AppLocale): string {
  return locale === 'vi' ? 'Vietnamese (Tiếng Việt)' : 'English';
}

/**
 * Append to every LLM system (or user) prompt that produces parent/kid text.
 */
export function aiOutputLanguageClause(locale: AppLocale = readLocale()): string {
  if (locale === 'vi') {
    return [
      'LANGUAGE (required): Write ALL parent-facing and kid-facing prose in Vietnamese (Tiếng Việt).',
      'This includes titles, narratives, hero lines, insights, rationales, voice scripts, gift names, and congrats lines.',
      'Keep JSON keys and enum values (category, trait ids, mode) in English exactly as specified.',
      'Do not mix English prose into Vietnamese fields.',
    ].join(' ');
  }
  return [
    'LANGUAGE (required): Write ALL parent-facing and kid-facing prose in English.',
    'Keep JSON keys and enum values in English exactly as specified.',
  ].join(' ');
}

/** For image prompts — keep art direction English (models are English-tuned). */
export function aiImagePromptLanguageNote(locale: AppLocale = readLocale()): string {
  if (locale === 'vi') {
    return 'Art direction stays in English. Any on-image text must be avoided; congrats/voice lines are generated separately in Vietnamese.';
  }
  return '';
}

export function resolveAiLocale(explicit?: AppLocale): AppLocale {
  return explicit ?? readLocale();
}
