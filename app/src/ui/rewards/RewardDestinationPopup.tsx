/**
 * Destination detail popup — matches product card; soft affiliate browse CTA.
 */

import React, { useEffect, useId } from 'react';
import {
  Check,
  ExternalLink,
  Gift,
  Loader2,
  Lock,
  Pencil,
  Wand2,
  X,
} from 'lucide-react';
import type { MilestoneReward } from '../../domain/entities/MilestoneReward.js';
import type { RewardItemSuggestion } from '../../domain/coach/RewardSuggestService.js';
import { resolveAffiliateLink } from '../../domain/coach/RewardAffiliate.js';
import { destinationTone, virtualRewardLabel } from './RewardRoadMap.js';
import { ProductThumb } from './ProductThumb.js';
import { useT, type TranslateFn } from '../../i18n/index.js';

function softBudget(t: TranslateFn, cents?: number): string | null {
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents <= 0) return null;
  return t('rewards.softBudget', {
    amount: `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`,
  });
}

export interface RewardDestinationPopupProps {
  ms: MilestoneReward;
  balance: number;
  open: boolean;
  onClose: () => void;
  isEditing: boolean;
  draftTitle: string;
  suggestions: RewardItemSuggestion[];
  suggesting: boolean;
  claimFlash: boolean;
  onDraftChange: (v: string) => void;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onSuggest: () => void;
  onPickSuggestion: (s: RewardItemSuggestion) => void;
  onClaim: () => void;
  /** True while Save is auto-refreshing the Amazon browse link */
  savingLink?: boolean;
  /** Persist affiliate fields when parent picks a suggested product */
  onApplyAffiliate?: (patch: {
    physicalRewardTitle: string;
    affiliateAsin?: string;
    affiliateUrl?: string;
    targetPriceCents?: number;
  }) => void;
}

export const RewardDestinationPopup: React.FC<RewardDestinationPopupProps> = ({
  ms,
  balance,
  open,
  onClose,
  isEditing,
  draftTitle,
  suggestions,
  suggesting,
  claimFlash,
  onDraftChange,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
  onSuggest,
  onPickSuggestion,
  onClaim,
  savingLink = false,
  onApplyAffiliate,
}) => {
  const t = useT();
  const titleId = useId();
  const unlocked = ms.isUnlocked(balance);
  const claimed = ms.isClaimed;
  const tone = destinationTone(ms.tier);
  const budget = softBudget(t, ms.targetPriceCents);
  const link = resolveAffiliateLink({
    affiliateUrl: ms.affiliateUrl,
    affiliateAsin: ms.affiliateAsin,
    title: ms.physicalRewardTitle,
  });
  const isAmazonDp = /amazon\.com\/dp\//i.test(link);
  /** Always show the ASIN that the live href actually opens. */
  const displayAsin =
    link.match(/\/dp\/([A-Z0-9]{8,12})/i)?.[1]?.toUpperCase() ?? ms.affiliateAsin;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const statusLabel = claimed
    ? t('rewards.statusReached')
    : unlocked
      ? t('rewards.statusOpen')
      : t('rewards.statusLocked');

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-4"
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 bg-cream-ink/40 backdrop-blur-[2px]"
        aria-label={t('rewards.closeDetails')}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative w-full max-w-md rounded-[1.75rem] forge-surface shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)] overflow-hidden animate-forge-rise max-h-[90vh] overflow-y-auto"
      >
        {/* Top — status */}
        <div
          className="px-5 pt-5 pb-4"
          style={{
            background: `linear-gradient(145deg, ${tone.soft} 0%, color-mix(in srgb, var(--cream-card) 55%, transparent) 80%)`,
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
                {t('rewards.destinationStatus', { tier: ms.tier, status: statusLabel })}
              </p>
              <h2
                id={titleId}
                className="text-xl font-extrabold text-cream-ink tracking-tight mt-1 leading-tight"
              >
                {virtualRewardLabel(ms, t)}
              </h2>
              <p className="text-sm text-cream-inkSoft tabular-nums mt-1.5">
                {t('rewards.pointsValue', { points: ms.pointThreshold.toLocaleString() })}
                {budget ? ` · ${budget}` : ''}
              </p>
            </div>
            <div className="flex items-start gap-2 shrink-0">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-full"
                style={{ background: tone.soft, color: tone.fill }}
              >
                {claimed ? (
                  <Check className="w-6 h-6" aria-hidden />
                ) : unlocked ? (
                  <Gift className="w-6 h-6" aria-hidden />
                ) : (
                  <Lock className="w-6 h-6" aria-hidden />
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="forge-press rounded-full p-2 text-cream-inkSoft hover:bg-cream-lavender/80"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {!unlocked && !claimed && (
            <p className="mt-3 text-sm text-cream-inkSoft leading-relaxed">
              {t('rewards.unlocksAt', { points: ms.pointThreshold.toLocaleString() })}
            </p>
          )}
        </div>

        {/* Bottom — reward item + affiliate */}
        <div className="px-5 py-4 border-t border-cream-border/70 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-vibrant-mint">
                {t('rewards.rewardItem')}
              </p>
              {!isEditing && (
                <div className="mt-2 flex gap-3 items-start">
                  <ProductThumb
                    asin={ms.affiliateAsin}
                    title={ms.physicalRewardTitle}
                    href={link}
                    soft={tone.soft}
                    fill={tone.fill}
                    size={72}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-extrabold text-cream-ink tracking-tight leading-snug">
                      {ms.physicalRewardTitle}
                    </p>
                    {displayAsin && (
                      <p className="text-xs font-semibold text-cream-inkSoft mt-1 tabular-nums truncate">
                        amazon.com/dp/{displayAsin}
                      </p>
                    )}
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer sponsored"
                      className="mt-2 inline-flex items-center gap-1.5 text-xs font-extrabold text-vibrant-sky hover:underline"
                    >
                      {isAmazonDp ? t('rewards.openAmazon') : t('rewards.viewGiftIdea')}
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden />
                    </a>
                  </div>
                </div>
              )}
            </div>
            {!isEditing && (
              <button
                type="button"
                onClick={onStartEdit}
                className="forge-press forge-btn-mint inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold shrink-0 rounded-full"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden />
                {t('rewards.define')}
              </button>
            )}
          </div>

          {isEditing && (
            <div className="space-y-3 rounded-2xl bg-cream-lavender/50 p-3.5 ring-1 ring-cream-border">
              <label className="block space-y-1.5">
                <span className="text-xs font-bold uppercase tracking-[0.12em] text-cream-inkSoft">
                  {t('rewards.whatIsGift')}
                </span>
                <input
                  value={draftTitle}
                  onChange={(e) => onDraftChange(e.target.value)}
                  className="w-full rounded-2xl bg-cream-card px-3.5 py-3 text-sm font-semibold text-cream-ink ring-1 ring-cream-border outline-none focus:ring-2 focus:ring-vibrant-mint/40"
                  placeholder={t('rewards.giftPlaceholder')}
                  maxLength={80}
                  autoFocus
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={suggesting || savingLink}
                  onClick={onSuggest}
                  className="forge-press forge-btn-mint inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold disabled:opacity-50 rounded-full"
                >
                  {suggesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" aria-hidden />
                  )}
                  {t('rewards.suggestIdeas')}
                </button>
                <button
                  type="button"
                  onClick={onSaveEdit}
                  disabled={!draftTitle.trim() || savingLink || suggesting}
                  className="forge-press forge-btn-solid inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-extrabold disabled:opacity-50 rounded-full"
                >
                  {savingLink ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
                      {t('rewards.updatingLink')}
                    </>
                  ) : (
                    t('common.save')
                  )}
                </button>
                <button
                  type="button"
                  onClick={onCancelEdit}
                  className="forge-press text-xs font-bold text-cream-inkSoft px-2 py-2"
                >
                  {t('common.cancel')}
                </button>
              </div>
              {suggestions.length > 0 && (
                <ul className="space-y-2">
                  {suggestions.map((s) => (
                    <li key={s.title}>
                      <button
                        type="button"
                        onClick={() => {
                          onPickSuggestion(s);
                          onApplyAffiliate?.({
                            physicalRewardTitle: s.title,
                            affiliateAsin: s.affiliateAsin,
                            affiliateUrl: s.affiliateUrl,
                            targetPriceCents: s.budgetHintCents,
                          });
                        }}
                        className={`forge-press w-full text-left rounded-2xl px-3 py-2.5 ring-1 flex gap-3 items-center ${
                          draftTitle === s.title
                            ? 'bg-cream-mint ring-vibrant-mint/35'
                            : 'bg-cream-card ring-cream-border'
                        }`}
                      >
                        <ProductThumb
                          asin={s.affiliateAsin}
                          title={s.title}
                          soft="var(--cream-mint)"
                          fill="var(--vibrant-mint)"
                          size={48}
                          asLink={false}
                        />
                        <span className="min-w-0">
                          <span className="block text-sm font-extrabold text-cream-ink truncate">
                            {s.title}
                          </span>
                          <span className="block text-xs text-cream-inkSoft line-clamp-2">
                            {s.rationale}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <p className="text-xs text-cream-inkSoft leading-relaxed">{t('rewards.affiliateDisclosure')}</p>

          {claimFlash && (
            <p className="text-xs font-semibold text-vibrant-mint">{t('rewards.markedReached')}</p>
          )}

          {unlocked && !claimed && (
            <button
              type="button"
              onClick={onClaim}
              className="forge-press forge-btn-solid w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-extrabold rounded-full"
            >
              <Check className="w-4 h-4" aria-hidden />
              {t('rewards.markReached')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
