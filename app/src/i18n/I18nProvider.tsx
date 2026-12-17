import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { messagesByLocale } from './catalog.js';
import { formatMessage } from './format.js';
import {
  applyDocumentLocale,
  DEFAULT_LOCALE,
  readLocale,
  writeLocale,
  type AppLocale,
} from './preference.js';

export type TranslateFn = (
  path: string,
  vars?: Record<string, string | number>
) => string;

interface I18nContextValue {
  locale: AppLocale;
  setLocale: (locale: AppLocale) => void;
  t: TranslateFn;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<AppLocale>(() => {
    const initial = readLocale();
    applyDocumentLocale(initial);
    return initial;
  });

  const setLocale = useCallback((next: AppLocale) => {
    writeLocale(next);
    applyDocumentLocale(next);
    setLocaleState(next);
  }, []);

  const t = useCallback<TranslateFn>(
    (path, vars) => {
      const primary = messagesByLocale[locale] ?? messagesByLocale[DEFAULT_LOCALE];
      const fallback = messagesByLocale[DEFAULT_LOCALE];
      return formatMessage(primary, fallback, path, vars);
    },
    [locale]
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

const fallbackT: TranslateFn = (path, vars) =>
  formatMessage(messagesByLocale[DEFAULT_LOCALE], messagesByLocale[DEFAULT_LOCALE], path, vars);

/** Outside a provider (isolated component tests) components render in English. */
const FALLBACK_CONTEXT: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  t: fallbackT,
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext) ?? FALLBACK_CONTEXT;
}

/** Shorthand — most screens only need `t`. */
export function useT(): TranslateFn {
  return useI18n().t;
}
