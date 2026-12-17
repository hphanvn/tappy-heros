import React from 'react';
import { Languages } from 'lucide-react';
import { LOCALE_OPTIONS, useI18n, type AppLocale } from '../../i18n/index.js';

/**
 * Segmented language control — native labels (English / Tiếng Việt).
 * Lives in More → Settings; preference is phone-local.
 */
export const LanguagePicker: React.FC = () => {
  const { locale, setLocale, t } = useI18n();

  return (
    <section className="animate-forge-rise rounded-4xl forge-surface p-5 space-y-3">
      <div className="flex items-start gap-3">
        <span className="w-10 h-10 rounded-2xl bg-cream-sky text-vibrant-sky flex items-center justify-center shrink-0 shadow-forge">
          <Languages className="w-5 h-5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="ui-headline">{t('language.title')}</p>
          <p className="text-xs text-cream-inkSoft mt-0.5 leading-relaxed">
            {t('language.subtitle')}
          </p>
        </div>
      </div>
      <div
        className="grid grid-cols-2 gap-2"
        role="radiogroup"
        aria-label={t('language.title')}
      >
        {LOCALE_OPTIONS.map((opt) => {
          const active = locale === opt.locale;
          return (
            <button
              key={opt.locale}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setLocale(opt.locale as AppLocale)}
              className={`forge-press flex flex-col items-start gap-0.5 rounded-2xl px-3.5 py-3 text-left transition-colors duration-200 ease-soft ${
                active
                  ? 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/45 shadow-forge'
                  : 'bg-cream-lavender text-cream-inkSoft ring-1 ring-cream-border'
              }`}
            >
              <span className="text-sm font-extrabold tracking-tight">{t(opt.labelKey)}</span>
              <span
                className={`text-xs font-semibold ${
                  active ? 'text-vibrant-mint/80' : 'text-cream-inkSoft'
                }`}
              >
                {t(opt.hintKey)}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
