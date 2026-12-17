import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  Check,
  X,
  Moon,
  Clock,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import {
  resolveQuestTitle,
  TaskDefinition,
  TaskExecution,
} from '../../domain/entities/ChoreTask.js';
import { PointLedger } from '../../domain/entities/PointLedger.js';
import { ChildProfile } from '../../domain/entities/ChildProfile.js';
import {
  buildAuditHints,
  type AuditHint,
} from '../../domain/coach/AuditCopilotService.js';
import {
  getMessageByPath,
  messagesByLocale,
  rich,
  useI18n,
  type TranslateFn,
} from '../../i18n/index.js';

/** Mirror Week ids whose label differs per probe — keyed by the English label instead. */
const CHECKLIST_LABEL_KEYS: Record<string, string> = {
  'Stayed at the table': 'stayed_table',
  'Stayed with the book': 'stayed_book',
  'Each did their 3 toys': 'fair_toys',
  'Fair split': 'fair_split',
};

/** Translate catalog probe checklist rows; AI-written rows (unknown ids) show as written. */
function checklistLabel(item: { id: string; label: string }, t: TranslateFn): string {
  const key = `probes.checklist.${CHECKLIST_LABEL_KEYS[item.label] ?? item.id}`;
  if (getMessageByPath(messagesByLocale.en, key) !== item.label) return item.label;
  return t(key);
}

const REVOKE_REASON_KEYS = [
  'audit.reasonTeeth',
  'audit.reasonBed',
  'audit.reasonMeal',
  'audit.reasonAccident',
] as const;

interface AuditTabProps {
  executions: TaskExecution[];
  tasks: TaskDefinition[];
  ledger: PointLedger;
  child: ChildProfile | null;
  /** Full household — used to label / group Review by kid. */
  childrenList?: ChildProfile[];
  /** When true (household /review), pending + recent are classified by kid. */
  groupByChild?: boolean;
  onApproveTask: (
    executionId: string,
    checklistAnswers?: Record<string, boolean>
  ) => void;
  onRevokeTask: (executionId: string, reason: string) => void;
  onAutoApproveAll: () => void;
  midnightAutoApprove?: boolean;
  onToggleMidnightAutoApprove?: (enabled: boolean) => void;
  onDispatchReconcileToHub: (revocations: Array<{ taskId: string; deductPoints: number; reason: string }>) => void;
  isDispatching?: boolean;
  /** AI Coach training checklist + audit hints require hub paired + online. */
  hubReadyForPremium?: boolean;
}

export type ReviewChildGroup = {
  childId: string;
  nickname: string;
  items: TaskExecution[];
};

/**
 * Trial checklist tap: set yes/no, or clear back to unanswered when the same
 * choice is tapped again. Unanswered items are omitted (neutral in scoring).
 */
export function checklistAnswersAfterTap(
  prev: Record<string, boolean>,
  itemId: string,
  value: boolean
): Record<string, boolean> {
  const next = { ...prev };
  if (next[itemId] === value) delete next[itemId];
  else next[itemId] = value;
  return next;
}

/** Stable kid sections: household order first, then any unknown child ids. */
export function groupExecutionsByChild(
  items: TaskExecution[],
  childrenList: ChildProfile[],
  unknownNickname = 'Kid'
): ReviewChildGroup[] {
  if (items.length === 0) return [];
  const byId = new Map<string, TaskExecution[]>();
  for (const ex of items) {
    const list = byId.get(ex.childId) ?? [];
    list.push(ex);
    byId.set(ex.childId, list);
  }
  const groups: ReviewChildGroup[] = [];
  for (const c of childrenList) {
    const bucket = byId.get(c.id);
    if (!bucket?.length) continue;
    groups.push({
      childId: c.id,
      nickname: c.localNickname,
      items: bucket,
    });
    byId.delete(c.id);
  }
  for (const [childId, bucket] of byId) {
    groups.push({
      childId,
      nickname: unknownNickname,
      items: bucket,
    });
  }
  return groups;
}

function formatCompletedAt(ms: number, locale: string): string {
  const tag = locale === 'vi' ? 'vi-VN' : 'en-US';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const time = d.toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  return `${d.toLocaleDateString(tag, { month: 'short', day: 'numeric' })} · ${time}`;
}

export const AuditTab: React.FC<AuditTabProps> = ({
  executions,
  tasks,
  ledger: _ledger,
  child,
  childrenList = [],
  groupByChild = false,
  onApproveTask,
  onRevokeTask,
  onAutoApproveAll,
  midnightAutoApprove = true,
  onToggleMidnightAutoApprove,
  onDispatchReconcileToHub,
  isDispatching = false,
  hubReadyForPremium = false,
}) => {
  const { t, locale } = useI18n();
  const defaultRevokeReason = t('audit.reasonTeeth');
  const [revokeModalExec, setRevokeModalExec] = useState<TaskExecution | null>(null);
  const [revokeReason, setRevokeReason] = useState(defaultRevokeReason);
  const [approveModalExec, setApproveModalExec] = useState<TaskExecution | null>(null);
  const [checklistAnswers, setChecklistAnswers] = useState<Record<string, boolean>>({});
  const [stagedRevocations, setStagedRevocations] = useState<
    Array<{ taskId: string; deductPoints: number; reason: string }>
  >([]);

  const taskById = useMemo(() => {
    const map = new Map<string, TaskDefinition>();
    for (const task of tasks) map.set(task.id, task);
    return map;
  }, [tasks]);

  const nicknameByChildId = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of childrenList) map.set(c.id, c.localNickname);
    return map;
  }, [childrenList]);

  const questTitle = (ex: TaskExecution) => resolveQuestTitle(ex, tasks);

  const childNameFor = (ex: TaskExecution) =>
    nicknameByChildId.get(ex.childId) ??
    (child?.id === ex.childId ? child.localNickname : null) ??
    t('audit.kid');

  const assessmentFor = (taskId: string) => taskById.get(taskId)?.assessment;

  const requestApprove = (ex: TaskExecution) => {
    const assessment = assessmentFor(ex.taskId);
    // Coach training checklists stay hidden until the hub is linked and online.
    if (hubReadyForPremium && assessment?.checklist?.length) {
      setChecklistAnswers({});
      setApproveModalExec(ex);
      return;
    }
    onApproveTask(ex.executionId);
  };

  const confirmApproveWithChecklist = () => {
    if (!approveModalExec) return;
    onApproveTask(approveModalExec.executionId, { ...checklistAnswers });
    setApproveModalExec(null);
    setChecklistAnswers({});
  };

  const pendingExecutions = executions.filter((e) => e.status === 'PENDING_APPROVAL');
  const resolvedExecutions = executions
    .filter((e) => e.status !== 'PENDING_APPROVAL')
    .slice(0, 20);

  const pendingGroups = useMemo(
    () =>
      groupByChild
        ? groupExecutionsByChild(pendingExecutions, childrenList, t('audit.kid'))
        : null,
    [groupByChild, pendingExecutions, childrenList, t]
  );

  const resolvedGroups = useMemo(
    () =>
      groupByChild
        ? groupExecutionsByChild(resolvedExecutions, childrenList, t('audit.kid'))
        : null,
    [groupByChild, resolvedExecutions, childrenList, t]
  );

  const auditHints = useMemo((): Map<string, AuditHint> => {
    if (!hubReadyForPremium) return new Map();
    return buildAuditHints(pendingExecutions, tasks, executions);
  }, [hubReadyForPremium, pendingExecutions, tasks, executions]);

  const handleConfirmRevoke = () => {
    if (!revokeModalExec || !revokeReason.trim()) return;
    onRevokeTask(revokeModalExec.executionId, revokeReason.trim());
    setStagedRevocations((prev) => [
      ...prev,
      {
        taskId: revokeModalExec.taskId,
        deductPoints: revokeModalExec.pointsAwarded,
        reason: revokeReason.trim(),
      },
    ]);
    setRevokeModalExec(null);
    setRevokeReason(defaultRevokeReason);
  };

  const handleSendSilentReconcile = () => {
    onDispatchReconcileToHub(stagedRevocations);
    setStagedRevocations([]);
  };

  const statusLabel = (status: TaskExecution['status']) => {
    if (status === 'APPROVED' || status === 'AUTO_APPROVED') return t('audit.statusApproved');
    if (status === 'REVOKED') return t('audit.statusUndone');
    return status;
  };

  const emptyLabel = groupByChild
    ? t('audit.yourKids')
    : (child?.localNickname ?? t('audit.yourKids'));

  const renderPendingCard = (ex: TaskExecution) => {
    const hint = auditHints.get(ex.executionId);
    const hintClass =
      hint?.tone === 'solid'
        ? 'bg-cream-mint text-vibrant-mint'
        : hint?.tone === 'caution'
          ? 'bg-cream-peach text-vibrant-coral'
          : 'bg-cream-butter text-vibrant-sun';
    return (
      <div
        key={ex.executionId}
        className="rounded-2xl bg-cream-card ring-1 ring-black/5 p-4 flex items-center justify-between gap-3"
        data-testid="review-pending-card"
        data-child-id={ex.childId}
      >
        <div className="min-w-0">
          <span className="text-sm font-bold text-cream-ink block truncate">
            {questTitle(ex)}
          </span>
          <div className="flex items-center gap-2 text-xs text-cream-inkSoft mt-1 flex-wrap">
            {!groupByChild && childrenList.length > 1 && (
              <>
                <span className="font-semibold text-cream-ink">{childNameFor(ex)}</span>
                <span>·</span>
              </>
            )}
            <span className="text-vibrant-mint font-semibold">
              {t('audit.plusPoints', { points: ex.pointsAwarded })}
            </span>
            <span>·</span>
            <span className="flex items-center gap-1">
              <Clock className="w-3 h-3" />
              {formatCompletedAt(ex.completedAt, locale)}
            </span>
          </div>
          {hint && (
            <div className="mt-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-bold ${hintClass}`}
                title={t(`audit.hints.${hint.code}.detail`, hint.vars)}
              >
                {hint.tone === 'solid' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <AlertTriangle className="w-3 h-3" />
                )}
                {t(`audit.hints.${hint.code}.label`)}
              </span>
              <p className="text-xs text-cream-inkSoft mt-0.5">
                {t(`audit.hints.${hint.code}.detail`, hint.vars)}
              </p>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => requestApprove(ex)}
            className="px-3 py-2 rounded-xl bg-vibrant-mint text-white font-bold text-xs flex items-center gap-1 active:scale-[0.98] transition-transform"
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              {hubReadyForPremium && assessmentFor(ex.taskId)?.checklist?.length
                ? t('audit.checkApprove')
                : t('audit.approve')}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setRevokeModalExec(ex)}
            className="px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-vibrant-coral font-bold text-xs flex items-center gap-1 active:scale-[0.98] transition-transform"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t('audit.undo')}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderResolvedCard = (ex: TaskExecution) => (
    <div
      key={ex.executionId}
      className="rounded-xl bg-cream-card ring-1 ring-black/5 p-3 flex items-center justify-between gap-3 text-xs"
      data-testid="review-resolved-card"
      data-child-id={ex.childId}
    >
      <div className="min-w-0">
        <span className="text-cream-ink font-medium block truncate">{questTitle(ex)}</span>
        <span className="text-cream-inkSoft flex items-center gap-1 mt-0.5 flex-wrap">
          {!groupByChild && childrenList.length > 1 && (
            <>
              <span className="font-semibold text-cream-ink">{childNameFor(ex)}</span>
              <span>·</span>
            </>
          )}
          <Clock className="w-3 h-3" />
          {formatCompletedAt(ex.completedAt, locale)}
        </span>
        {ex.revokedReason && (
          <p className="text-xs text-vibrant-coral mt-0.5">“{ex.revokedReason}”</p>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="font-mono text-cream-inkSoft">
          {ex.status === 'REVOKED'
            ? t('audit.minusPoints', { points: ex.pointsAwarded })
            : t('audit.plusPoints', { points: ex.pointsAwarded })}
        </span>
        <span
          className={`px-2 py-0.5 rounded-lg text-xs font-bold ${
            ex.status === 'APPROVED' || ex.status === 'AUTO_APPROVED'
              ? 'bg-cream-mint text-vibrant-mint'
              : 'bg-cream-peach text-vibrant-coral'
          }`}
        >
          {statusLabel(ex.status)}
        </span>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3 px-1">
        <div>
          <h2 className="text-2xl font-extrabold tracking-tight text-cream-ink">{t('review.title')}</h2>
          <p className="text-sm text-cream-inkSoft mt-0.5">
            {midnightAutoApprove
              ? t('audit.subtitleAuto')
              : t('audit.subtitleManual')}
          </p>
        </div>
        {pendingExecutions.length > 0 && (
          <button
            type="button"
            onClick={onAutoApproveAll}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cream-mint text-vibrant-mint text-xs font-bold active:scale-[0.98] transition-transform duration-200 ease-soft"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{t('audit.approveAll')}</span>
          </button>
        )}
      </div>

      {onToggleMidnightAutoApprove && (
        <label className="flex items-center justify-between gap-3 rounded-2xl bg-cream-lavender/80 ring-1 ring-black/5 px-4 py-3 cursor-pointer">
          <span className="flex items-center gap-2 text-sm font-semibold text-cream-ink">
            <Moon className="w-4 h-4 text-cream-inkSoft" />
            {t('audit.autoMidnight')}
          </span>
          <input
            type="checkbox"
            className="h-4 w-4 accent-vibrant-mint"
            checked={midnightAutoApprove}
            onChange={(e) => onToggleMidnightAutoApprove(e.target.checked)}
          />
        </label>
      )}

      {stagedRevocations.length > 0 && (
        <div className="rounded-2xl bg-cream-peach ring-1 ring-black/5 p-4 space-y-3">
          <div className="flex items-center gap-2 text-vibrant-coral text-xs font-bold">
            <AlertTriangle className="w-4 h-4" />
            <span>
              {t(stagedRevocations.length === 1 ? 'audit.undosReadyOne' : 'audit.undosReadyOther', {
                count: stagedRevocations.length,
              })}
            </span>
          </div>
          <p className="text-xs text-cream-inkSoft">
            {t('audit.silentBody')}
          </p>
          <button
            type="button"
            onClick={handleSendSilentReconcile}
            disabled={isDispatching}
            className="w-full py-2.5 rounded-xl bg-vibrant-coral disabled:opacity-50 text-white font-bold text-xs flex items-center justify-center gap-2 active:scale-[0.98] transition-transform duration-200 ease-soft"
          >
            <Moon className="w-4 h-4" />
            <span>{isDispatching ? t('bands.sending') : t('audit.sendUndos')}</span>
          </button>
        </div>
      )}

      <div className="space-y-3">
        <h3 className="text-xs font-bold text-cream-inkSoft uppercase tracking-wider px-1">
          {t('audit.waiting', { count: pendingExecutions.length })}
        </h3>

        {pendingExecutions.length === 0 ? (
          <div className="text-center py-8 rounded-2xl bg-cream-card ring-1 ring-black/5 p-6">
            <CheckCircle2 className="w-8 h-8 text-vibrant-mint mx-auto mb-2" />
            <p className="text-sm font-semibold text-cream-ink">{t('audit.allCaughtUp')}</p>
            <p className="text-xs text-cream-inkSoft mt-1">
              {t('audit.nothingPending', { name: emptyLabel })}
            </p>
          </div>
        ) : pendingGroups ? (
          pendingGroups.map((g) => (
            <section
              key={g.childId}
              className="space-y-2"
              data-testid="review-kid-group"
              data-child-id={g.childId}
            >
              <h4 className="text-sm font-extrabold text-cream-ink px-1 flex items-center gap-2">
                <span>{g.nickname}</span>
                <span className="text-xs font-bold text-cream-inkSoft uppercase tracking-wide">
                  {g.items.length}
                </span>
              </h4>
              <div className="space-y-2">{g.items.map(renderPendingCard)}</div>
            </section>
          ))
        ) : (
          pendingExecutions.map(renderPendingCard)
        )}
      </div>

      {resolvedExecutions.length > 0 && (
        <div className="space-y-3 pt-2">
          <h3 className="text-xs font-bold text-cream-inkSoft uppercase tracking-wider px-1">{t('audit.recent')}</h3>
          {resolvedGroups ? (
            resolvedGroups.map((g) => (
              <section
                key={`recent-${g.childId}`}
                className="space-y-2"
                data-testid="review-recent-kid-group"
                data-child-id={g.childId}
              >
                <h4 className="text-sm font-extrabold text-cream-ink px-1">{g.nickname}</h4>
                <div className="space-y-2">{g.items.map(renderResolvedCard)}</div>
              </section>
            ))
          ) : (
            <div className="space-y-2">{resolvedExecutions.map(renderResolvedCard)}</div>
          )}
        </div>
      )}

      {approveModalExec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-cream-card ring-1 ring-black/5 p-6 shadow-xl">
            <div className="flex items-center gap-2 text-vibrant-mint font-bold text-base mb-2">
              <CheckCircle2 className="w-5 h-5" />
              <span>{t('audit.trialCheck')}</span>
            </div>
            <p className="text-xs text-cream-ink font-semibold mb-1">
              {questTitle(approveModalExec)}
              <span className="text-cream-inkSoft font-normal"> · {childNameFor(approveModalExec)}</span>
            </p>
            <p className="text-xs text-cream-inkSoft mb-4">
              {t('audit.trialBody')}
            </p>
            <div className="space-y-2 mb-5">
              {(assessmentFor(approveModalExec.taskId)?.checklist ?? []).map((item) => {
                const answer = checklistAnswers[item.id];
                const choiceClass = (selected: boolean, tone: 'yes' | 'no') =>
                  `px-3 py-1.5 rounded-lg text-[11px] font-bold ring-1 transition-colors ${
                    selected
                      ? tone === 'yes'
                        ? 'bg-vibrant-mint text-white ring-vibrant-mint'
                        : 'bg-vibrant-coral text-white ring-vibrant-coral'
                      : 'bg-cream ring-black/5 text-cream-inkSoft'
                  }`;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl ring-1 ${
                      answer === undefined
                        ? 'bg-cream ring-black/5'
                        : 'bg-cream-mint/60 ring-vibrant-mint/30'
                    }`}
                  >
                    <span className="flex-1 text-xs font-semibold text-cream-ink">
                      {checklistLabel(item, t)}
                    </span>
                    <button
                      type="button"
                      aria-pressed={answer === true}
                      onClick={() =>
                        setChecklistAnswers((prev) => checklistAnswersAfterTap(prev, item.id, true))
                      }
                      className={choiceClass(answer === true, 'yes')}
                    >
                      {t('audit.checklistYes')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={answer === false}
                      onClick={() =>
                        setChecklistAnswers((prev) => checklistAnswersAfterTap(prev, item.id, false))
                      }
                      className={choiceClass(answer === false, 'no')}
                    >
                      {t('audit.checklistNo')}
                    </button>
                  </div>
                );
              })}
              <p className="text-[11px] text-cream-inkSoft">{t('audit.checklistSkipHint')}</p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setApproveModalExec(null);
                  setChecklistAnswers({});
                }}
                className="flex-1 py-2.5 rounded-xl ring-1 ring-black/5 text-cream-inkSoft hover:text-cream-ink text-xs font-bold"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={confirmApproveWithChecklist}
                className="flex-1 py-2.5 rounded-xl bg-vibrant-mint text-white font-bold text-xs"
              >
                {t('audit.approve')}
              </button>
            </div>
          </div>
        </div>
      )}

      {revokeModalExec && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="w-full max-w-sm rounded-2xl bg-cream-card ring-1 ring-black/5 p-6 shadow-xl">
            <div className="flex items-center gap-2 text-vibrant-coral font-bold text-base mb-2">
              <ShieldAlert className="w-5 h-5" />
              <span>{t('audit.undoTitle')}</span>
            </div>
            <p className="text-xs text-cream-inkSoft mb-1 font-semibold text-cream-ink">
              {questTitle(revokeModalExec)}
            </p>
            <p className="text-xs text-cream-inkSoft mb-4">
              {rich(t('audit.undoBody'), {
                points: (
                  <strong>
                    {t('rewards.pointsValue', { points: revokeModalExec.pointsAwarded })}
                  </strong>
                ),
                name: childNameFor(revokeModalExec),
              })}
            </p>

            <div className="space-y-3 mb-5">
              <label className="text-xs text-cream-inkSoft font-medium block">{t('audit.why')}</label>
              {[...REVOKE_REASON_KEYS.map((k) => t(k)), t('audit.reasonCustom')].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRevokeReason(r === t('audit.reasonCustom') ? '' : r)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs transition-colors ring-1 ${
                    revokeReason === r
                      ? 'bg-cream-peach ring-vibrant-coral/40 text-cream-ink font-medium'
                      : 'bg-cream ring-black/5 text-cream-inkSoft hover:text-cream-ink'
                  }`}
                >
                  {r}
                </button>
              ))}

              <input
                type="text"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder={t('audit.notePlaceholder')}
                className="w-full px-3 py-2 rounded-xl bg-cream ring-1 ring-black/5 text-cream-ink text-xs focus:ring-vibrant-coral outline-none"
              />
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setRevokeModalExec(null)}
                className="flex-1 py-2.5 rounded-xl ring-1 ring-black/5 text-cream-inkSoft hover:text-cream-ink text-xs font-bold"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmRevoke}
                disabled={!revokeReason.trim()}
                className="flex-1 py-2.5 rounded-xl bg-vibrant-coral disabled:opacity-50 text-white font-bold text-xs"
              >
                {t('audit.confirmUndo')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
