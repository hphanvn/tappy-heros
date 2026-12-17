import React from 'react';
import { CheckCircle2, AlertTriangle, Smartphone, Radio } from 'lucide-react';
import type { ClearHouseholdReport } from '../../domain/services/ClearHouseholdReport.js';
import { useT } from '../../i18n/index.js';

interface ClearHouseholdReportModalProps {
  report: ClearHouseholdReport;
  onContinue: () => void;
}

/**
 * Shown after Clear phone data finishes hub force-sync (and before local wipe+reload)
 * so parents see exact phone vs hub outcomes.
 */
export const ClearHouseholdReportModal: React.FC<ClearHouseholdReportModalProps> = ({
  report,
  onContinue,
}) => {
  const t = useT();
  const { phone, hub } = report;
  const kidList =
    phone.kidNames.length > 0
      ? phone.kidNames.join(', ')
      : t('clearReport.none');

  const hubStatusLabel = (() => {
    switch (hub.status) {
      case 'cleared':
        return t('clearReport.hubCleared');
      case 'failed':
        return t('clearReport.hubFailed', { detail: hub.detail || t('common.unknownError') });
      case 'skipped_offline':
        return t('clearReport.hubSkippedOffline');
      case 'skipped_unpaired':
        return t('clearReport.hubSkippedUnpaired');
      default:
        return t('clearReport.hubUnknown');
    }
  })();

  const hubOk = hub.status === 'cleared' || hub.status === 'skipped_unpaired';

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-cream-ink/45 backdrop-blur-sm p-4 animate-in fade-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="clear-report-title"
        className="w-full max-w-md rounded-3xl bg-cream-card ring-1 ring-black/5 shadow-xl p-5 space-y-4"
      >
        <div>
          <h2 id="clear-report-title" className="text-lg font-extrabold text-cream-ink tracking-tight">
            {t('clearReport.title')}
          </h2>
          <p className="text-sm text-cream-inkSoft mt-1 leading-snug">
            {t('clearReport.subtitle')}
          </p>
        </div>

        <section className="rounded-2xl bg-cream ring-1 ring-black/5 p-4 space-y-2">
          <div className="flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-vibrant-mint" aria-hidden />
            <p className="text-xs font-extrabold uppercase tracking-wider text-cream-inkSoft">
              {t('clearReport.phoneHeading')}
            </p>
            <CheckCircle2 className="w-4 h-4 text-vibrant-mint ml-auto" aria-hidden />
          </div>
          <ul className="text-sm text-cream-ink space-y-1 font-semibold">
            <li>{t('clearReport.phoneKids', { count: phone.kidsRemoved, names: kidList })}</li>
            <li>{t('clearReport.phoneQuests', { count: phone.questsRemoved })}</li>
            <li>{t('clearReport.phoneBands', { count: phone.bandsRemoved })}</li>
            <li>
              {phone.pairingCleared
                ? t('clearReport.phonePairingCleared')
                : t('clearReport.phonePairingNone')}
            </li>
          </ul>
        </section>

        <section
          className={`rounded-2xl p-4 space-y-2 ring-1 ${
            hubOk
              ? 'bg-cream ring-black/5'
              : 'bg-cream-peach/80 ring-vibrant-coral/30'
          }`}
        >
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-cream-inkSoft" aria-hidden />
            <p className="text-xs font-extrabold uppercase tracking-wider text-cream-inkSoft">
              {t('clearReport.hubHeading')}
            </p>
            {hubOk ? (
              <CheckCircle2 className="w-4 h-4 text-vibrant-mint ml-auto" aria-hidden />
            ) : (
              <AlertTriangle className="w-4 h-4 text-vibrant-coral ml-auto" aria-hidden />
            )}
          </div>
          <p className="text-sm font-semibold text-cream-ink leading-snug">{hubStatusLabel}</p>
          {hub.status === 'cleared' && hub.configVersion != null ? (
            <p className="text-xs text-cream-inkSoft">
              {t('clearReport.hubRevision', { version: hub.configVersion })}
            </p>
          ) : null}
        </section>

        <button
          type="button"
          onClick={onContinue}
          className="w-full py-3 rounded-2xl bg-vibrant-mint text-white text-sm font-extrabold shadow-forge active:scale-[0.99] transition-transform"
        >
          {t('clearReport.continue')}
        </button>
      </div>
    </div>
  );
};
