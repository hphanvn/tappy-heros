import React, { useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  Pause,
  Play,
  Save,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  livingAssignedChildIds,
  type TaskDefinition,
  type WeekdayIndex,
} from '../../../domain/entities/ChoreTask.js';
import type { ChildProfile } from '../../../domain/entities/ChildProfile.js';
import { PointLedger } from '../../../domain/entities/PointLedger.js';
import { classPlateDataUrl } from '../../../domain/evolution/previewDataUrl.js';
import { useI18n, useT } from '../../../i18n/index.js';
import { ChildHeroAvatar } from '../ChildHeroAvatar.js';
import { AiWorkingBanner } from '../ai/AiWorkingBanner.js';
import { resolveQuestLookThumbSrc } from '../questLookThumb.js';
import {
  DURATION_PRESETS,
  POINTS_PRESETS,
  REPEAT_PRESETS,
  TIME_PRESETS,
  WEEKDAY_KEYS,
  sameWeekdaySet,
} from './questHelpers.js';

function QuestLookThumb({
  src,
  fallbackSrc,
  showSpinner,
  pending,
  label,
  classLabel,
  generating,
}: {
  src?: string;
  fallbackSrc?: string;
  showSpinner: boolean;
  pending: boolean;
  label: string;
  classLabel?: string;
  generating: boolean;
}) {
  const t = useT();
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const displaySrc = imgFailed ? fallbackSrc : src;
  const showImg = Boolean(displaySrc) && !showSpinner;

  return (
    <div className="flex items-end gap-2 shrink-0">
      <div
        className={`w-9 h-[3.25rem] rounded-lg overflow-hidden ring-1 ring-black/10 bg-cream-lavender/40 shrink-0 flex items-center justify-center ${
          pending ? 'opacity-90' : ''
        }`}
      >
        {showImg ? (
          <img
            src={displaySrc}
            alt=""
            className="w-full h-full object-cover object-top"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : showSpinner ? (
          <Loader2 className="w-4 h-4 text-vibrant-mint animate-spin" aria-hidden />
        ) : null}
      </div>
      <div className="min-w-0 pb-0.5">
        <p className="text-xs font-extrabold text-cream-ink truncate max-w-[6.5rem]">
          {label}
        </p>
        <p className="text-xs font-bold text-vibrant-mint truncate max-w-[6.5rem]">
          {classLabel ??
            (generating
              ? t('quests.lookCreating')
              : pending
                ? t('quests.lookPending')
                : t('quests.look'))}
        </p>
      </div>
    </div>
  );
}

function QuestLookThumbStrip({
  task,
  livingChildIds,
  childrenList,
}: {
  task: TaskDefinition;
  livingChildIds: Set<string>;
  childrenList: ChildProfile[];
}) {
  const t = useT();
  const looks = livingAssignedChildIds(task, livingChildIds)
    .map((childId) => {
      const evo = task.evolutionByChildId?.[childId];
      if (
        !evo ||
        (evo.status !== 'awaiting_approval' &&
          evo.status !== 'ready' &&
          evo.status !== 'generating')
      ) {
        return null;
      }
      const classId = evo.classId ?? evo.manifest?.classId;
      const resolved = resolveQuestLookThumbSrc({
        status: evo.status,
        previewDataUrl: evo.previewDataUrl,
        seedPreviewDataUrl: evo.seedPreviewDataUrl,
        gearedUrl: evo.manifest?.assets?.geared?.url,
        classId,
      });
      return {
        childId,
        ...resolved,
        fallbackSrc: classPlateDataUrl(classId),
        label:
          childrenList.find((c) => c.id === childId)?.localNickname ?? t('quests.kid'),
        classLabel: evo.classLabel,
        pending: evo.status !== 'ready',
        generating: evo.status === 'generating',
      };
    })
    .filter(Boolean) as Array<{
    childId: string;
    src?: string;
    fallbackSrc?: string;
    showSpinner: boolean;
    label: string;
    classLabel?: string;
    pending: boolean;
    generating: boolean;
  }>;

  if (looks.length === 0) return null;

  return (
    <div className="flex items-end gap-3 overflow-x-auto pb-0.5">
      {looks.map((look) => (
        <QuestLookThumb
          key={look.childId}
          src={look.src}
          fallbackSrc={look.fallbackSrc}
          showSpinner={look.showSpinner}
          pending={look.pending}
          label={look.label}
          classLabel={look.classLabel}
          generating={look.generating}
        />
      ))}
    </div>
  );
}

interface QuestEditorPanelProps {
  task: TaskDefinition;
  childrenList: ChildProfile[];
  livingChildIds: Set<string>;
  titleInputRef: (node: HTMLInputElement | null) => void;
  titleDraft: string | undefined;
  titleError: string | undefined;
  timeDraft: string | undefined;
  pointsDraft: string | undefined;
  estimateDraft: string | undefined;
  suggestBusy: boolean;
  hubReadyForPremium: boolean;
  parentPointsRemaining: number;
  generatingKids: string[];
  awaitingKids: string[];
  onTitleChange: (nextTitle: string) => void;
  onTimeDraftChange: (nextTime: string) => void;
  onTimeCommit: (nextTime: string) => void;
  onPointsDraftChange: (nextPoints: string) => void;
  onPointsCommit: (raw: string, remaining: number) => void;
  onEstimateDraftChange: (nextEstimate: string) => void;
  onEstimateCommit: (raw: string) => void;
  onPatchTask: (patch: Partial<TaskDefinition>) => void;
  onPatchAssignees: (nextIds: string[]) => void;
  onSuggest: () => void;
  onOpenAdventureArt?: () => void;
  onOpenVoiceNote: () => void;
  onRemoveVoiceNote: () => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
}

export const QuestEditorPanel: React.FC<QuestEditorPanelProps> = ({
  task,
  childrenList,
  livingChildIds,
  titleInputRef,
  titleDraft,
  titleError,
  timeDraft,
  pointsDraft,
  estimateDraft,
  suggestBusy,
  hubReadyForPremium,
  parentPointsRemaining,
  generatingKids,
  awaitingKids,
  onTitleChange,
  onTimeDraftChange,
  onTimeCommit,
  onPointsDraftChange,
  onPointsCommit,
  onEstimateDraftChange,
  onEstimateCommit,
  onPatchTask,
  onPatchAssignees,
  onSuggest,
  onOpenAdventureArt,
  onOpenVoiceNote,
  onRemoveVoiceNote,
  onSave,
  onCancel,
  onDelete,
}) => {
  const { t } = useI18n();
  const activeTitle = titleDraft !== undefined ? titleDraft : task.title;
  const activeTime = timeDraft !== undefined ? timeDraft : task.reminderTime;
  const remaining = Math.max(
    0,
    Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, Math.floor(parentPointsRemaining))
  );
  const inputMax = Math.max(1, remaining);
  const displayPoints = pointsDraft !== undefined ? pointsDraft : String(task.basePoints);
  const displayEstimate =
    estimateDraft !== undefined
      ? estimateDraft
      : String(task.estimateDurationMinutes ?? 15);
  const livingAssignees = livingAssignedChildIds(task, livingChildIds);
  const isPaused = task.isActive === false;

  return (
    <div
      className="px-4 pb-4 space-y-4 border-t border-cream-border pt-3.5"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Title + optional AI Suggest */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <input
            ref={titleInputRef}
            value={activeTitle}
            placeholder={t('quests.questName')}
            aria-label={t('quests.questName')}
            onChange={(e) => onTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
                onSave();
              }
            }}
            className={`min-w-0 flex-1 rounded-xl bg-cream px-3 py-3 min-h-[44px] text-base font-extrabold tracking-tight text-cream-ink ring-1 focus:outline-none ${
              titleError
                ? 'ring-vibrant-coral focus:ring-vibrant-coral/50'
                : 'ring-black/5 focus:ring-vibrant-mint/40'
            }`}
          />
          {hubReadyForPremium ? (
            <button
              type="button"
              disabled={suggestBusy || !activeTitle.trim()}
              aria-busy={suggestBusy}
              onClick={onSuggest}
              title={t('quests.suggest')}
              aria-label={suggestBusy ? t('quests.suggesting') : t('quests.suggest')}
              className="forge-press shrink-0 inline-flex items-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-xl bg-cream-butter text-vibrant-sun text-xs font-extrabold ring-1 ring-black/5 disabled:opacity-40"
            >
              {suggestBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden />
              )}
              <span className="hidden sm:inline">
                {suggestBusy ? t('quests.suggesting') : t('quests.suggest')}
              </span>
            </button>
          ) : null}
        </div>
        {titleError ? (
          <p className="text-xs font-bold text-vibrant-coral">{titleError}</p>
        ) : null}
      </div>

      {/* Who does this? */}
      {childrenList.length > 0 ? (
        <fieldset className="space-y-2">
          <legend className="text-xs font-bold text-cream-inkSoft">
            {t('quests.whoDoesThis')}
          </legend>
          <div className="flex flex-wrap gap-2">
            {childrenList.map((child) => {
              const checked = livingAssignees.includes(child.id);
              const isLastAssignee = checked && livingAssignees.length <= 1;
              const missingBand = !child.questBandUid;
              const disabled = isLastAssignee || (missingBand && !checked);
              return (
                <button
                  key={child.id}
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  disabled={disabled}
                  onClick={() => {
                    if (disabled) return;
                    const next = checked
                      ? livingAssignees.filter((id) => id !== child.id)
                      : [...livingAssignees, child.id];
                    onPatchAssignees(next);
                  }}
                  className={`forge-press inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 min-h-[44px] rounded-full text-xs font-extrabold ring-1 transition-colors disabled:opacity-55 ${
                    checked
                      ? 'bg-cream-card text-vibrant-mint ring-vibrant-mint shadow-sm'
                      : 'bg-cream text-cream-inkSoft ring-black/10'
                  }`}
                >
                  <ChildHeroAvatar
                    heroSlug={child.activeHeroSlug}
                    avatarDataUrl={child.avatarDataUrl}
                    stage={1}
                    fallbackLetter={child.localNickname.charAt(0)}
                    className="w-7 h-7 rounded-full"
                    imgClassName="w-full h-full object-contain p-0.5"
                  />
                  <span>{child.localNickname}</span>
                  {missingBand ? (
                    <span className="text-[11px] font-semibold text-vibrant-coral">
                      {t('quests.linkBandFirst')}
                    </span>
                  ) : checked ? (
                    <Check className="w-3.5 h-3.5 shrink-0" aria-hidden />
                  ) : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <p className="text-xs text-cream-inkSoft">{t('quests.addChildFirst')}</p>
      )}

      {/* Time presets + custom picker */}
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-cream-inkSoft">{t('quests.time')}</legend>
        <div className="flex flex-wrap gap-1.5">
          {TIME_PRESETS.map((preset) => {
            const active = activeTime === preset.time;
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => onTimeDraftChange(preset.time)}
                className={`forge-press px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold ring-1 transition-colors ${
                  active
                    ? 'bg-vibrant-mint/15 text-cream-ink ring-vibrant-mint/50'
                    : 'bg-cream text-cream-inkSoft ring-black/5'
                }`}
              >
                {t(preset.labelKey)}
              </button>
            );
          })}
        </div>
        <label className="flex items-center justify-between gap-3 rounded-xl bg-cream px-3 py-2 min-h-[44px] ring-1 ring-black/5">
          <span className="text-xs font-bold text-cream-inkSoft">{t('quests.customTime')}</span>
          <input
            type="time"
            value={activeTime}
            onChange={(e) => onTimeDraftChange(e.target.value || '08:00')}
            onBlur={(e) => onTimeCommit(e.target.value || '08:00')}
            className="rounded-lg bg-transparent px-1 py-1 text-sm font-semibold text-cream-ink focus:outline-none"
          />
        </label>
      </fieldset>

      {/* Repeat presets + day pills */}
      <fieldset className="space-y-2">
        <legend className="text-xs font-bold text-cream-inkSoft">{t('quests.repeatOn')}</legend>
        <div className="flex flex-wrap gap-1.5">
          {REPEAT_PRESETS.map((preset) => {
            const active = sameWeekdaySet(task.repeatWeekdays, preset.days);
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => onPatchTask({ repeatWeekdays: [...preset.days] })}
                className={`forge-press px-3 py-2 min-h-[40px] rounded-xl text-xs font-bold ring-1 transition-colors ${
                  active
                    ? 'bg-vibrant-mint/15 text-cream-ink ring-vibrant-mint/50'
                    : 'bg-cream text-cream-inkSoft ring-black/5'
                }`}
              >
                {t(preset.labelKey)}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAY_KEYS.map((dayKey, index) => {
            const label = t(`weekdays.${dayKey}`);
            const day = index as WeekdayIndex;
            const checked = task.repeatWeekdays.includes(day);
            return (
              <button
                key={dayKey}
                type="button"
                aria-pressed={checked}
                onClick={() => {
                  const next = checked
                    ? task.repeatWeekdays.filter((d) => d !== day)
                    : [...task.repeatWeekdays, day].sort((a, b) => a - b);
                  onPatchTask({ repeatWeekdays: next as WeekdayIndex[] });
                }}
                className={`forge-press inline-flex items-center justify-center min-w-[2.65rem] min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-bold ring-1 transition-colors ${
                  checked
                    ? 'bg-vibrant-mint/15 text-cream-ink ring-vibrant-mint/40'
                    : 'bg-cream text-cream-inkSoft ring-black/5'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {/* Points + Minutes quick pills with custom fallback */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <span className="block text-xs font-bold text-cream-inkSoft">{t('quests.points')}</span>
          <div className="flex flex-wrap gap-1.5">
            {POINTS_PRESETS.map((pts) => {
              const active = Number(displayPoints) === pts;
              const disabled = remaining < pts;
              return (
                <button
                  key={pts}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => {
                    onPointsDraftChange(String(pts));
                    onPointsCommit(String(pts), remaining);
                  }}
                  className={`forge-press px-2.5 py-1.5 min-h-[38px] rounded-xl text-xs font-bold ring-1 disabled:opacity-40 ${
                    active
                      ? 'bg-vibrant-mint/15 text-cream-ink ring-vibrant-mint/50'
                      : 'bg-cream text-cream-inkSoft ring-black/5'
                  }`}
                >
                  {pts}
                </button>
              );
            })}
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              min={1}
              max={inputMax}
              disabled={remaining <= 0}
              value={displayPoints}
              aria-label={t('quests.points')}
              onChange={(e) => onPointsDraftChange(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => onPointsCommit(displayPoints, remaining)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-16 rounded-xl bg-cream px-2.5 py-1.5 min-h-[38px] text-xs font-bold text-cream-ink ring-1 ring-black/5 focus:outline-none focus:ring-vibrant-mint/40 disabled:opacity-50"
            />
          </div>
          {remaining <= 0 ? (
            <span className="block text-xs font-medium text-cream-inkSoft">
              {t('quests.noPointsLeft')}
            </span>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-bold text-cream-inkSoft">
            {t('quests.minutes')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {DURATION_PRESETS.map((mins) => {
              const active = Number(displayEstimate) === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onEstimateDraftChange(String(mins));
                    onEstimateCommit(String(mins));
                  }}
                  className={`forge-press px-2.5 py-1.5 min-h-[38px] rounded-xl text-xs font-bold ring-1 ${
                    active
                      ? 'bg-vibrant-mint/15 text-cream-ink ring-vibrant-mint/50'
                      : 'bg-cream text-cream-inkSoft ring-black/5'
                  }`}
                >
                  {t('quests.metaMinutes', { minutes: mins })}
                </button>
              );
            })}
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              min={1}
              max={240}
              value={displayEstimate}
              aria-label={t('quests.minutes')}
              onChange={(e) => onEstimateDraftChange(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={() => onEstimateCommit(displayEstimate)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-14 rounded-xl bg-cream px-2.5 py-1.5 min-h-[38px] text-xs font-bold text-cream-ink ring-1 ring-black/5 focus:outline-none focus:ring-vibrant-mint/40"
            />
          </div>
        </div>
      </div>

      {/* Adventure art */}
      <QuestLookThumbStrip
        task={task}
        livingChildIds={livingChildIds}
        childrenList={childrenList}
      />

      {generatingKids.length > 0 ? (
        <AiWorkingBanner
          trackLive
          variant="compact"
          title={
            generatingKids.length === 1
              ? t('quests.creatingLookFor', {
                  name:
                    childrenList.find((c) => c.id === generatingKids[0])?.localNickname ??
                    t('coach.kid'),
                })
              : t('quests.creatingLooks', { count: generatingKids.length })
          }
          steps={[t('coach.stepPreparing'), t('coach.stepCalling'), t('coach.stepWaiting')]}
        />
      ) : null}

      {awaitingKids.length > 0 && onOpenAdventureArt ? (
        <button
          type="button"
          data-testid="review-look-btn"
          onClick={() => onOpenAdventureArt()}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-vibrant-mint text-white text-xs font-extrabold"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden />
          {t('quests.reviewLook')}
          {awaitingKids.length > 1 ? ` (${awaitingKids.length})` : ''}
        </button>
      ) : null}

      {/* Pause/Resume + Hub voice reminder */}
      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-cream-border/60">
        <button
          type="button"
          aria-pressed={isPaused}
          onClick={() => onPatchTask({ isActive: isPaused })}
          className={`forge-press inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl text-xs font-bold ring-1 ${
            isPaused
              ? 'bg-cream-butter text-vibrant-sun ring-vibrant-sun/30'
              : 'bg-cream text-cream-inkSoft ring-black/5'
          }`}
        >
          {isPaused ? (
            <Play className="w-3.5 h-3.5" aria-hidden />
          ) : (
            <Pause className="w-3.5 h-3.5" aria-hidden />
          )}
          {isPaused ? t('quests.resumeQuest') : t('quests.pauseQuest')}
        </button>

        <button
          type="button"
          onClick={onOpenVoiceNote}
          className="forge-press inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-cream ring-1 ring-black/5 text-xs font-bold text-cream-ink"
        >
          <Volume2 className="w-4 h-4 text-vibrant-mint shrink-0" aria-hidden />
          {task.hasVoiceNote && task.voiceNoteId
            ? t('quests.editHubVoiceReminder')
            : t('quests.hubVoiceReminder')}
        </button>

        {task.hasVoiceNote && task.voiceNoteId ? (
          <button
            type="button"
            onClick={onRemoveVoiceNote}
            className="px-2.5 py-2 min-h-[44px] text-xs font-bold text-cream-inkSoft"
          >
            {t('quests.remove')}
          </button>
        ) : null}
      </div>

      {/* Footer actions: Save + Cancel + explicit Delete */}
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          disabled={!activeTitle.trim() || Boolean(titleError)}
          onClick={onSave}
          className="forge-press forge-btn-mint flex-1 min-h-[44px] rounded-2xl py-3 text-sm font-extrabold flex items-center justify-center gap-2 shadow-forge text-white disabled:opacity-40"
        >
          <Save className="w-4 h-4" aria-hidden />
          {t('common.save')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="forge-press min-h-[44px] rounded-2xl py-3 px-4 text-sm font-bold text-cream-inkSoft bg-cream ring-1 ring-black/5 active:bg-cream/80"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={onDelete}
          aria-label={t('common.delete')}
          title={t('common.delete')}
          className="forge-press min-w-[44px] min-h-[44px] rounded-2xl px-3.5 py-3 bg-cream-peach/80 text-vibrant-coral ring-1 ring-vibrant-coral/25 flex items-center justify-center gap-1.5 text-sm font-bold"
        >
          <Trash2 className="w-4 h-4" aria-hidden />
          <span className="hidden sm:inline">{t('common.delete')}</span>
        </button>
      </div>
    </div>
  );
};

