import type { AppLocale } from './preference.js';
import type { MessageTree } from './format.js';
import { en, type EnMessages } from './locales/en.js';
import { vi } from './locales/vi.js';

export type { EnMessages };

export const messagesByLocale: Record<AppLocale, MessageTree> = {
  en: en as unknown as MessageTree,
  vi: vi as MessageTree,
};

/** Native-script labels for the language picker (always shown in that language). */
export const LOCALE_OPTIONS: Array<{
  locale: AppLocale;
  labelKey: 'language.en' | 'language.vi';
  hintKey: 'language.enHint' | 'language.viHint';
}> = [
  { locale: 'en', labelKey: 'language.en', hintKey: 'language.enHint' },
  { locale: 'vi', labelKey: 'language.vi', hintKey: 'language.viHint' },
];
