import React from 'react';
import { Check, RefreshCw, Sparkles } from 'lucide-react';
import { careerJobIntro } from '../../domain/evolution/CareerCatalog.js';
import type { EvolutionInboxItem } from '../../domain/evolution/evolutionInbox.js';
import { AiWorkingBanner } from './ai/AiWorkingBanner.js';
import { useI18n } from '../../i18n/index.js';

interface AdventureArtInboxProps {
  items: EvolutionInboxItem[];
  nicknameFor: (childId: string) => string;
  onApprove: (taskId: string, childId: string) => void;
  /** Parent said no → generate a new look (not permanent skip). */
  onRegenerate: (taskId: string, childId: string) => void;
  onOpenQuest?: (taskId: string) => void;
}

export const AdventureArtInbox: React.FC<AdventureArtInboxProps> = ({
  items,
  nicknameFor,
  onApprove,
  onRegenerate,
  onOpenQuest,
}) => {
  const { t, locale } = useI18n();
  if (items.length === 0) return null;

  const awaiting = items.filter((i) => i.status === 'awaiting_approval');
  const generating = items.filter((i) => i.status === 'generating');
  const failed = items.filter((i) => i.status === 'failed');

  return (
    <section className="space-y-3" aria-label={t('adventureArt.sectionAria')}>
      {generating.length > 0 ? (
        <AiWorkingBanner
          trackLive
          title={
            generating.length === 1
              ? t('adventureArt.creatingOne', { name: nicknameFor(generating[0].childId) })
              : t('adventureArt.creatingMany', { count: generating.length })
          }
          steps={[
            t('adventureArt.stepPreparing'),
            t('adventureArt.stepCalling'),
            t('adventureArt.stepWaiting'),
          ]}
        />
      ) : null}

      <ul className="space-y-2">
        {[...awaiting, ...failed, ...generating].map((item) => {
          const nick = nicknameFor(item.childId);
          const jobIntro = locale === 'en' ? careerJobIntro(item.classLabel) : undefined;
          return (
            <li
              key={`${item.taskId}:${item.childId}`}
              className={`rounded-2xl bg-cream-card ring-1 px-3 py-3 space-y-2 ${
                item.status === 'generating'
                  ? 'ring-vibrant-sky/35 bg-cream-sky/30'
                  : 'ring-black/5'
              }`}
            >
              <button
                type="button"
                className="w-full text-left min-w-0"
                onClick={() => onOpenQuest?.(item.taskId)}
              >
                <p className="text-sm font-extrabold text-cream-ink truncate">
                  {nick}
                  {item.classLabel ? (
                    <span className="font-bold text-cream-inkSoft">
                      {' '}
                      · {item.classLabel}
                      {jobIntro ? ` — ${jobIntro}` : ''}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-cream-inkSoft truncate mt-0.5">{item.questTitle}</p>
                {item.status === 'generating' ? (
                  <p className="mt-1.5 text-xs font-extrabold text-vibrant-sky">{t('adventureArt.creating')}</p>
                ) : null}
                {item.status === 'failed' ? (
                  <p className="mt-1.5 text-xs font-bold text-vibrant-coral">{t('adventureArt.failed')}</p>
                ) : null}
              </button>

              {item.status === 'awaiting_approval' || item.status === 'failed' ? (
                <div className="flex items-center gap-2">
                  {item.status === 'awaiting_approval' ? (
                    <button
                      type="button"
                      onClick={() => onApprove(item.taskId, item.childId)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-vibrant-mint text-white text-xs font-extrabold active:scale-[0.98] transition-transform"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {t('adventureArt.useThis')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onRegenerate(item.taskId, item.childId)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-cream-lavender text-cream-ink text-xs font-extrabold active:scale-[0.98] transition-transform"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {item.status === 'failed' ? t('common.tryAgain') : t('adventureArt.tryAnother')}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      {awaiting.length === 0 && generating.length === 0 && failed.length === 0 ? (
        <div className="rounded-2xl bg-cream-card ring-1 ring-black/5 p-6 flex items-center gap-3">
          <Sparkles className="w-5 h-5 text-vibrant-mint shrink-0" aria-hidden />
          <p className="text-sm font-bold text-cream-ink">{t('adventureArt.allClear')}</p>
        </div>
      ) : null}
    </section>
  );
};
