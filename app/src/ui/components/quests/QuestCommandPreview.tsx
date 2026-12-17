import React from 'react';
import { Check, Mic, Pause, Play, Sparkles, Trash2, X } from 'lucide-react';
import type { ChildProfile } from '../../../domain/entities/ChildProfile.js';
import type { TaskDefinition } from '../../../domain/entities/ChoreTask.js';
import type {
  ParsedQuestAction,
  QuestCommandParseResult,
} from '../../../domain/coach/QuestCommandService.js';
import { useI18n } from '../../../i18n/index.js';
import { ChildHeroAvatar } from '../ChildHeroAvatar.js';
import { formatQuestTime, repeatSummary } from './questHelpers.js';

interface QuestCommandPreviewProps {
  result: QuestCommandParseResult;
  childrenList: ChildProfile[];
  existingQuests: TaskDefinition[];
  voiceSupported: boolean;
  onUpdateAction: (actionId: string, patch: Partial<ParsedQuestAction>) => void;
  onRemoveAction: (actionId: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
  onTryExample: (example: string) => void;
  onRetryMic: () => void;
}

export const QuestCommandPreview: React.FC<QuestCommandPreviewProps> = ({
  result,
  childrenList,
  existingQuests,
  voiceSupported,
  onUpdateAction,
  onRemoveAction,
  onConfirm,
  onCancel,
  onTryExample,
  onRetryMic,
}) => {
  const { t, locale } = useI18n();
  const questMap = new Map(existingQuests.map((q) => [q.id, q]));
  const linkedKids = childrenList.filter((c) => Boolean(c.questBandUid));
  const selectableKids = linkedKids.length > 0 ? linkedKids : childrenList;

  const actions = result.actions;
  const allDeletes = actions.length > 0 && actions.every((a) => a.kind === 'delete');
  const singleCreate = actions.length === 1 && actions[0]?.kind === 'create';
  const hasInvalidCreate = actions.some(
    (a) =>
      a.kind === 'create' &&
      (!a.title?.trim() || !a.assignedChildIds || a.assignedChildIds.length === 0)
  );

  const confirmLabel = allDeletes
    ? t('quests.commandConfirmDelete')
    : singleCreate
      ? t('quests.commandConfirmCreate')
      : t('quests.commandConfirmApply', { count: actions.length });

  return (
    <section
      className="animate-forge-rise rounded-4xl forge-surface p-4 space-y-3.5 ring-2 ring-vibrant-mint/35"
      aria-label={t('quests.commandHeard')}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-vibrant-mint">
            <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden />
            <span>{t('quests.commandHeard')}</span>
          </div>
          {result.transcript ? (
            <p className="text-sm font-bold text-cream-ink mt-0.5 break-words">
              “{result.transcript}”
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={t('common.close')}
          className="p-2 min-w-[40px] min-h-[40px] rounded-xl text-cream-inkSoft hover:bg-cream flex items-center justify-center"
        >
          <X className="w-4 h-4" aria-hidden />
        </button>
      </div>

      {actions.length === 0 ? (
        <div className="space-y-3">
          {result.clarification ? (
            <p className="text-sm font-semibold text-cream-inkSoft">{result.clarification}</p>
          ) : null}
          <div className="space-y-1.5">
            <p className="text-xs font-bold text-cream-inkSoft">{t('quests.commandUnclear')}</p>
            <div className="flex flex-wrap gap-2">
              {[
                t('quests.commandExample1'),
                t('quests.commandExample2'),
                t('quests.commandExample3'),
              ].map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => onTryExample(ex)}
                  className="forge-press px-3 py-1.5 rounded-full bg-cream-lavender/80 text-xs font-bold text-cream-ink ring-1 ring-black/5 text-left"
                >
                  “{ex}”
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            {voiceSupported ? (
              <button
                type="button"
                onClick={onRetryMic}
                className="forge-press forge-btn-mint px-4 py-2.5 min-h-[44px] rounded-2xl text-xs font-extrabold text-white inline-flex items-center gap-1.5"
              >
                <Mic className="w-4 h-4" aria-hidden />
                {t('quests.voiceTryAgain')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onCancel}
              className="forge-press px-4 py-2.5 min-h-[44px] rounded-2xl bg-cream text-xs font-bold text-cream-inkSoft ring-1 ring-black/5"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="space-y-2.5">
            {actions.map((action) => {
              const target = action.targetQuestId ? questMap.get(action.targetQuestId) : undefined;
              const isDelete = action.kind === 'delete';
              const isToggle = action.kind === 'toggle_active';
              const isEdit = action.kind === 'edit';

              const badgeText = isDelete
                ? t('quests.commandDeleteBadge')
                : isToggle
                  ? action.isActive
                    ? t('quests.commandResumeBadge')
                    : t('quests.commandPauseBadge')
                  : isEdit
                    ? t('quests.commandEditBadge')
                    : t('quests.commandCreateBadge');

              return (
                <div
                  key={action.id}
                  className={`rounded-2xl p-3 space-y-2.5 ring-1 ${
                    isDelete
                      ? 'bg-cream-peach/55 ring-vibrant-coral/35'
                      : isEdit || isToggle
                        ? 'bg-cream-sky/45 ring-vibrant-sky/30'
                        : 'bg-cream-mint/45 ring-vibrant-mint/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                        isDelete
                          ? 'bg-vibrant-coral text-white'
                          : isEdit || isToggle
                            ? 'bg-vibrant-sky text-white'
                            : 'bg-vibrant-mint text-white'
                      }`}
                    >
                      {isDelete ? (
                        <Trash2 className="w-3 h-3" aria-hidden />
                      ) : isToggle ? (
                        action.isActive ? (
                          <Play className="w-3 h-3" aria-hidden />
                        ) : (
                          <Pause className="w-3 h-3" aria-hidden />
                        )
                      ) : null}
                      {badgeText}
                    </span>

                    {actions.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => onRemoveAction(action.id)}
                        aria-label={t('quests.remove')}
                        className="p-1.5 rounded-lg text-cream-inkSoft hover:text-cream-ink"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden />
                      </button>
                    ) : null}
                  </div>

                  {action.kind === 'create' ? (
                    <>
                      <input
                        type="text"
                        value={action.title ?? ''}
                        onChange={(e) =>
                          onUpdateAction(action.id, { title: e.target.value })
                        }
                        placeholder={t('quests.questName')}
                        aria-label={t('quests.questName')}
                        className="w-full rounded-xl bg-cream-card px-3 py-2 text-sm font-extrabold text-cream-ink ring-1 ring-black/10 focus:outline-none focus:ring-vibrant-mint/50"
                      />

                      <div className="flex flex-wrap gap-1.5 text-xs font-bold text-cream-inkSoft">
                        {action.reminderTime ? (
                          <span className="px-2.5 py-1 rounded-lg bg-cream-card ring-1 ring-black/5 text-cream-ink">
                            {formatQuestTime(action.reminderTime, locale)}
                          </span>
                        ) : null}
                        {action.repeatWeekdays ? (
                          <span className="px-2.5 py-1 rounded-lg bg-cream-card ring-1 ring-black/5">
                            {repeatSummary(action.repeatWeekdays, t)}
                          </span>
                        ) : null}
                        {action.basePoints ? (
                          <span className="px-2.5 py-1 rounded-lg bg-cream-card ring-1 ring-black/5">
                            {t('quests.metaPoints', { points: action.basePoints })}
                          </span>
                        ) : null}
                        {action.estimateDurationMinutes ? (
                          <span className="px-2.5 py-1 rounded-lg bg-cream-card ring-1 ring-black/5">
                            {t('quests.metaMinutes', {
                              minutes: action.estimateDurationMinutes,
                            })}
                          </span>
                        ) : null}
                      </div>

                      {selectableKids.length > 0 ? (
                        <div className="space-y-1.5">
                          {(!action.assignedChildIds ||
                            action.assignedChildIds.length === 0) && (
                            <p className="text-xs font-extrabold text-vibrant-coral">
                              {t('quests.commandPickKids')}
                            </p>
                          )}
                          <div className="flex flex-wrap gap-2">
                            {selectableKids.map((child) => {
                              const picked = action.assignedChildIds?.includes(child.id) ?? false;
                              return (
                                <button
                                  key={child.id}
                                  type="button"
                                  aria-pressed={picked}
                                  onClick={() => {
                                    const cur = action.assignedChildIds ?? [];
                                    const next = picked
                                      ? cur.filter((id) => id !== child.id)
                                      : [...cur, child.id];
                                    onUpdateAction(action.id, {
                                      assignedChildIds: next,
                                      ambiguousChildren: next.length === 0,
                                    });
                                  }}
                                  className={`forge-press inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 min-h-[38px] rounded-full text-xs font-extrabold ring-1 transition-colors ${
                                    picked
                                      ? 'bg-cream-card text-vibrant-mint ring-vibrant-mint'
                                      : 'bg-cream-card/70 text-cream-inkSoft ring-black/10'
                                  }`}
                                >
                                  <ChildHeroAvatar
                                    heroSlug={child.activeHeroSlug}
                                    avatarDataUrl={child.avatarDataUrl}
                                    stage={1}
                                    fallbackLetter={child.localNickname.charAt(0)}
                                    className="w-6 h-6 rounded-full"
                                    imgClassName="w-full h-full object-contain p-0.5"
                                  />
                                  <span>{child.localNickname}</span>
                                  {picked ? <Check className="w-3 h-3" aria-hidden /> : null}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-sm font-extrabold text-cream-ink">
                        {target?.title ?? action.title ?? action.summary}
                      </p>
                      <div className="flex flex-wrap gap-1.5 text-xs font-bold text-cream-inkSoft">
                        {isDelete && target ? (
                          <>
                            <span className="px-2 py-0.5 rounded-lg bg-cream-card/80">
                              {formatQuestTime(target.reminderTime, locale)}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-cream-card/80">
                              {repeatSummary(target.repeatWeekdays, t)}
                            </span>
                          </>
                        ) : null}
                        {action.kind === 'edit' ? (
                          <>
                            {action.title ? (
                              <span className="px-2 py-0.5 rounded-lg bg-cream-card">
                                → {action.title}
                              </span>
                            ) : null}
                            {action.reminderTime ? (
                              <span className="px-2 py-0.5 rounded-lg bg-cream-card">
                                → {formatQuestTime(action.reminderTime, locale)}
                              </span>
                            ) : null}
                            {action.repeatWeekdays ? (
                              <span className="px-2 py-0.5 rounded-lg bg-cream-card">
                                → {repeatSummary(action.repeatWeekdays, t)}
                              </span>
                            ) : null}
                            {action.basePoints !== undefined ? (
                              <span className="px-2 py-0.5 rounded-lg bg-cream-card">
                                → {t('quests.metaPoints', { points: action.basePoints })}
                              </span>
                            ) : null}
                            {action.estimateDurationMinutes !== undefined ? (
                              <span className="px-2 py-0.5 rounded-lg bg-cream-card">
                                → {t('quests.metaMinutes', { minutes: action.estimateDurationMinutes })}
                              </span>
                            ) : null}
                          </>
                        ) : null}
                        {isToggle ? (
                          <span className="px-2 py-0.5 rounded-lg bg-cream-card">
                            {action.summary}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={hasInvalidCreate}
              onClick={onConfirm}
              className={`forge-press flex-1 min-h-[44px] py-2.5 px-4 rounded-2xl text-sm font-extrabold text-white shadow-forge disabled:opacity-40 inline-flex items-center justify-center gap-1.5 ${
                allDeletes ? 'bg-vibrant-coral' : 'forge-btn-mint'
              }`}
            >
              {allDeletes ? (
                <Trash2 className="w-4 h-4" aria-hidden />
              ) : (
                <Check className="w-4 h-4" aria-hidden />
              )}
              {confirmLabel}
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="forge-press min-h-[44px] py-2.5 px-4 rounded-2xl bg-cream text-sm font-bold text-cream-inkSoft ring-1 ring-black/5"
            >
              {t('common.cancel')}
            </button>
          </div>
        </>
      )}
    </section>
  );
};

