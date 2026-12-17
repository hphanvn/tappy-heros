/**
 * Locale preference — local to this phone (not household-synced).
 * Mirrors ThemePreference: localStorage + document lang attribute.
 */

export const LOCALE_PREF_KEY = 'tappyheroes.locale';

export const SUPPORTED_LOCALES = ['en', 'vi'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: AppLocale = 'en';

export function isAppLocale(value: unknown): value is AppLocale {
  return value === 'en' || value === 'vi';
}

export function readLocale(): AppLocale {
  if (typeof localStorage === 'undefined') return DEFAULT_LOCALE;
  const raw = localStorage.getItem(LOCALE_PREF_KEY);
  return isAppLocale(raw) ? raw : DEFAULT_LOCALE;
}

export function writeLocale(locale: AppLocale): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LOCALE_PREF_KEY, locale);
}

/** Apply BCP-47 lang on <html> for a11y / browser chrome. */
export function applyDocumentLocale(locale: AppLocale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale === 'vi' ? 'vi' : 'en';
}

export function syncLocaleFromPreference(): AppLocale {
  const locale = readLocale();
  applyDocumentLocale(locale);
  return locale;
}
