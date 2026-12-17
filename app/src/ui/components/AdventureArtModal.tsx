/**
 * Inline Adventure art approval — popup when a look is generating / ready.
 * One image per assigned kid; parent Use / Try another per look.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { petSkillIntro as careerJobIntro } from '../../domain/evolution/PetCatalog.js';
import type { EvolutionInboxItem } from '../../domain/evolution/evolutionInbox.js';
import { classPlateDataUrl } from '../../domain/evolution/previewDataUrl.js';
import { AiWorkingBanner } from './ai/AiWorkingBanner.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { useI18n, useT } from '../../i18n/index.js';

export type AdventureArtRegenerateOpts = { parentPrompt?: string };

export type AdventureArtChildFace = {
  avatarDataUrl?: string;
  heroSlug?: string | null;
  letter?: string;
};

export interface AdventureArtModalProps {
  open: boolean;
  onClose: () => void;
  items: EvolutionInboxItem[];
  nicknameFor: (childId: string) => string;
  /** Optional face photo for the approval card header. */
  faceFor?: (childId: string) => AdventureArtChildFace | undefined;
  previewUrlFor?: (taskId: string, childId: string) => string | undefined;
  onApprove: (taskId: string, childId: string) => void;
  onRegenerate: (
    taskId: string,
    childId: string,
    opts?: AdventureArtRegenerateOpts
  ) => void;
}

export const AdventureArtModal: React.FC<AdventureArtModalProps> = ({
  open,
  onClose,
  items,
  nicknameFor,
  faceFor,
  previewUrlFor,
  onApprove,
  onRegenerate,
}) => {
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const awaiting = items.filter((i) => i.status === 'awaiting_approval');
  const generating = items.filter((i) => i.status === 'generating');
  const failed = items.filter((i) => i.status === 'failed');
  const multiKid = awaiting.length + generating.length + failed.length > 1;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adventure-art-modal-title"
    >
      <button
        type="button"
        className="absolute inset-0 bg-cream-ink/40 backdrop-blur-[2px]"
        aria-label={t('common.close')}
        onClick={onClose}
      />

      <div className="relative w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl forge-surface shadow-forge-lift p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-vibrant-mint">
              {t('adventureArt.questLook')}
            </p>
            <h2
              id="adventure-art-modal-title"
              className="text-xl font-extrabold tracking-tight text-cream-ink"
            >
              {generating.length > 0 && awaiting.length === 0
                ? multiKid
                  ? t('adventureArt.creatingEachKid')
                  : t('adventureArt.creatingArt')
                : multiKid
                  ? t('adventureArt.useTheseLooks')
                  : t('adventureArt.useThisLook')}
            </h2>
            {multiKid ? (
              <p className="text-xs text-cream-inkSoft mt-1">
                {t('adventureArt.eachKidOwn')}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-cream-lavender text-cream-inkSoft shrink-0 ring-1 ring-black/5"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {generating.length > 0 ? (
          <AiWorkingBanner
            trackLive
            title={
              generating.length === 1
                ? t('adventureArt.creatingOne', { name: nicknameFor(generating[0].childId) })
                : t('adventureArt.creatingMany', { count: generating.length })
            }
            detail={
              generating.length > 1
                ? generating.map((g) => nicknameFor(g.childId)).join(' · ')
                : undefined
            }
            steps={[
              t('adventureArt.stepPreparing'),
              t('adventureArt.stepCalling'),
              t('adventureArt.stepWaiting'),
            ]}
          />
        ) : null}

        {awaiting.map((item) => (
          <FocusLookCard
            key={`${item.taskId}:${item.childId}`}
            item={item}
            nickname={nicknameFor(item.childId)}
            face={faceFor?.(item.childId)}
            previewUrl={previewUrlFor?.(item.taskId, item.childId)}
            compact={multiKid}
            onApprove={() => onApprove(item.taskId, item.childId)}
            onRegenerate={(opts) => onRegenerate(item.taskId, item.childId, opts)}
          />
        ))}

        {failed.map((item) => (
          <div
            key={`fail-${item.taskId}:${item.childId}`}
            className="rounded-2xl bg-cream-peach ring-1 ring-black/5 px-4 py-4 space-y-3"
          >
            <p className="text-sm font-bold text-cream-ink">
              {t('adventureArt.couldNotCreate', { name: nicknameFor(item.childId) })}
            </p>
            <p className="text-xs text-cream-inkSoft">{item.questTitle}</p>
            {item.error ? (
              <p className="text-xs font-mono text-vibrant-coral break-all">{item.error}</p>
            ) : null}
            <button
              type="button"
              onClick={() => onRegenerate(item.taskId, item.childId)}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-2xl forge-btn-solid text-sm font-extrabold"
            >
              <RefreshCw className="w-4 h-4" aria-hidden />
              {t('common.tryAgain')}
            </button>
          </div>
        ))}

        {awaiting.length === 0 && generating.length === 0 && failed.length === 0 ? (
          <p className="text-sm text-cream-inkSoft text-center py-4">{t('adventureArt.allHandled')}</p>
        ) : null}
      </div>
    </div>
  );
};

function isBrowserImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('data:image/')) return true;
  if (url.startsWith('blob:')) return true;
  // Hub THIMG1 plates are .bin — browsers cannot render them as <img>.
  if (/\.bin(\?|$)/i.test(url)) return false;
  return /^https?:\/\//i.test(url);
}

function FocusLookCard({
  item,
  nickname,
  face,
  previewUrl,
  compact = false,
  onApprove,
  onRegenerate,
}: {
  item: EvolutionInboxItem;
  nickname: string;
  face?: AdventureArtChildFace;
  previewUrl?: string;
  compact?: boolean;
  onApprove: () => void;
  onRegenerate: (opts?: AdventureArtRegenerateOpts) => void;
}) {
  const { t, locale } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);
  const [parentPrompt, setParentPrompt] = useState('');
  const [showCustomPrompt, setShowCustomPrompt] = useState(false);
  const classFallback = useMemo(
    () => classPlateDataUrl(item.classId),
    [item.classId]
  );
  const jobIntro = useMemo(
    () => (locale === 'en' ? careerJobIntro(item.classLabel) : undefined),
    [item.classLabel, locale]
  );
  const customReady = parentPrompt.trim().length >= 3;
  const src = useMemo(() => {
    if (item.previewDataUrl && isBrowserImageUrl(item.previewDataUrl)) {
      return item.previewDataUrl;
    }
    if (isBrowserImageUrl(previewUrl)) return previewUrl!;
    return classFallback;
  }, [item.previewDataUrl, previewUrl, classFallback]);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  useEffect(() => {
    setParentPrompt('');
    setShowCustomPrompt(false);
  }, [item.taskId, item.childId]);

  return (
    <div className="rounded-2xl bg-cream ring-1 ring-black/5 overflow-hidden">
      <div
        className={`${
          compact ? 'aspect-[5/3] max-h-40' : 'aspect-[4/3]'
        } bg-cream-lavender/60 flex items-center justify-center overflow-hidden relative`}
      >
        {!imgFailed ? (
          <img
            src={src}
            alt={t('adventureArt.lookAlt', { name: nickname, label: item.classLabel ?? t('adventureArt.hero') })}
            className="w-full h-full object-contain"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <img
            src={classFallback}
            alt={t('adventureArt.lookAlt', { name: nickname, label: item.classLabel ?? t('adventureArt.hero') })}
            className="w-full h-full object-contain"
          />
        )}
      </div>
      <div className={`p-4 space-y-3 ${compact ? 'pt-3' : ''}`}>
        {imgFailed && src !== classFallback ? (
          <p className="text-xs text-vibrant-sun bg-cream-butter rounded-xl px-3 py-2 ring-1 ring-black/5">
            {t('adventureArt.displayFailed')}
          </p>
        ) : null}
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <ChildHeroAvatar
              heroSlug={face?.heroSlug}
              avatarDataUrl={face?.avatarDataUrl}
              stage={1}
              fallbackLetter={face?.letter ?? nickname.charAt(0)}
              className="w-9 h-9 rounded-full"
              imgClassName="w-full h-full object-contain p-0.5"
            />
            <p className="text-xs font-bold uppercase tracking-wider text-cream-inkSoft">
              {nickname}
            </p>
          </div>
          {item.classLabel ? (
            <p className="text-base font-extrabold tracking-tight text-cream-ink leading-snug">
              {item.classLabel}
              {jobIntro ? (
                <span className="font-semibold text-cream-inkSoft"> — {jobIntro}</span>
              ) : null}
            </p>
          ) : (
            <p className="text-base font-extrabold tracking-tight text-cream-ink">{t('adventureArt.heroLook')}</p>
          )}
          <p className="text-xs font-medium text-cream-inkSoft">{item.questTitle}</p>
          {item.congratsLine ? (
            <p className="text-sm font-medium text-cream-ink mt-1.5 leading-snug">
              “{item.congratsLine}”
            </p>
          ) : null}
        </div>
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowCustomPrompt((v) => !v)}
            className="text-xs font-bold text-vibrant-mint underline-offset-2 hover:underline"
          >
            {showCustomPrompt
              ? t('adventureArt.hidePrompt')
              : t('adventureArt.writePrompt')}
          </button>
          {showCustomPrompt ? (
            <div className="space-y-2">
              <label className="sr-only" htmlFor={`parent-character-prompt-${item.childId}`}>
                {t('adventureArt.describeLook')}
              </label>
              <textarea
                id={`parent-character-prompt-${item.childId}`}
                value={parentPrompt}
                onChange={(e) => setParentPrompt(e.target.value)}
                rows={3}
                maxLength={600}
                placeholder={t('adventureArt.promptPlaceholder', { name: nickname })}
                className="w-full rounded-xl bg-cream-card ring-1 ring-black/10 px-3 py-2 text-sm text-cream-ink placeholder:text-cream-inkSoft/70 resize-y min-h-[4.5rem]"
              />
              <p className="text-xs text-cream-inkSoft leading-snug">
                {t('adventureArt.promptHint')}
              </p>
            </div>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="adventure-art-approve-btn"
            aria-label="Approve"
            onClick={onApprove}
            className="inline-flex items-center justify-center gap-1.5 py-3 rounded-2xl forge-btn-mint text-sm font-extrabold active:scale-[0.98] transition-transform"
          >
            <Check className="w-4 h-4" aria-hidden />
            {t('adventureArt.useThis')}
          </button>
          <button
            type="button"
            onClick={() =>
              onRegenerate(
                customReady ? { parentPrompt: parentPrompt.trim() } : undefined
              )
            }
            className="inline-flex items-center justify-center gap-1.5 py-3 rounded-2xl bg-cream-card ring-1 ring-black/5 text-cream-ink text-sm font-extrabold active:scale-[0.98] transition-transform"
          >
            <RefreshCw className="w-4 h-4" aria-hidden />
            {customReady ? t('adventureArt.createMine') : t('adventureArt.tryAnother')}
          </button>
        </div>
      </div>
    </div>
  );
}
