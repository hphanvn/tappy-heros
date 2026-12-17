/**
 * AI Hero Coach — ask the gateway for a live plan; never show rules/mock drafts as AI.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  Loader2,
  Lock,
  RefreshCw,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../../domain/entities/ChoreTask.js';
import {
  type ChildCapabilityProfile,
  type GeneratedQuestDraft,
  type QuestPackResult,
} from '../../domain/coach/types.js';
import { rebuildProfileFromExecutions } from '../../domain/coach/CoachOutcomeService.js';
import {
  canStartMirrorWeek,
  mirrorWeekProgress,
  type MirrorProbeStatus,
  type MirrorWeekProgress,
} from '../../domain/coach/mirrorWeek.js';
import { localDayStartMs } from '../../domain/entities/ChoreTask.js';
import { CoachLlmError } from '../../domain/coach/CurriculumPlanner.js';
import {
  createCoachPlanner,
  isCoachLlmConfigured,
} from '../../domain/coach/createCoachPlanner.js';
import { readLatestCachedInsight } from '../../domain/coach/CharacterInsightService.js';
import { coachLlmNetworkErrorMessage } from '../../adapters/ai/OpenAiCompatibleAdapter.js';
import { COACH_SKU } from '../../domain/coach/entitlement.js';
import type { IBillingGate } from '../../domain/ports/IBillingGate.js';
import type { ICoachStore } from '../../domain/ports/ICoachStore.js';
import { coachDraftsAlreadyOnChild } from '../../domain/entities/questTitles.js';
import { tasksForChild } from '../../lib/taskProgress.js';
import { AiWorkingBanner } from '../components/ai/AiWorkingBanner.js';
import { ChildHeroAvatar } from '../components/ChildHeroAvatar.js';
import { ChildSelectChip } from '../components/ChildSelectChip.js';
import { useI18n, type TranslateFn } from '../../i18n/index.js';

type CoachBusyAction = 'generate-pack' | 'generate-all' | 'apply-pack' | 'start-mirror' | null;

const PRIOR_OPTIONS = ['MORNING_HARD', 'LOVES_CARE', 'SCREEN_PULL', 'SHY_NEW'] as const;

/** Optional parent topic chips — free text still wins when typed. */
const FOCUS_TOPIC_CHIPS = [
  'kindness',
  'outdoorPlay',
  'reading',
  'chores',
  'screenBalance',
  'confidence',
  'teamwork',
  'moneyBasics',
] as const;

const TEMPLATE_PACK_MESSAGE = 'TEMPLATE_PACK';

function coachErrorText(e: unknown, t: TranslateFn): string {
  if (e instanceof CoachLlmError) {
    if (e.code === 'NOT_CONFIGURED') return t('coach.errNotConfigured');
    if (e.code === 'UNAVAILABLE') return t('coach.errUnavailable');
    if (e.code === 'PARSE_FAILED') {
      return e.message === TEMPLATE_PACK_MESSAGE
        ? t('coach.errTemplatePack')
        : t('coach.errParseFailed');
    }
  }
  const friendly = coachLlmNetworkErrorMessage(e);
  if (friendly.startsWith('Can’t reach the AI gateway')) return t('coach.errGatewayUnreachable');
  if (!friendly || friendly === 'AI request failed') return t('coach.errRequestFailed');
  return t('coach.errRequestFailedDetail', { detail: friendly });
}

const FOCUS_CHIPS_VISIBLE = 4;

const FOCUS_STORAGE_PREFIX = 'tappyheroes.coachFocus.v1.';

function loadFocusTopic(childId: string): string {
  try {
    return localStorage.getItem(`${FOCUS_STORAGE_PREFIX}${childId}`) ?? '';
  } catch {
    return '';
  }
}

function saveFocusTopic(childId: string, topic: string): void {
  try {
    const key = `${FOCUS_STORAGE_PREFIX}${childId}`;
    const trimmed = topic.trim().slice(0, 120);
    if (trimmed) localStorage.setItem(key, trimmed);
    else localStorage.removeItem(key);
  } catch {
    /* ignore quota / private mode */
  }
}

/**
 * "Plan for all" uses the same rule as single-kid planning: a focus topic is required.
 * Kids without one are skipped and named back to the parent.
 */
export function partitionKidsByFocusTopic<T extends { id: string }>(
  kids: T[],
  topicFor: (childId: string) => string
): { ready: T[]; skipped: T[] } {
  const ready: T[] = [];
  const skipped: T[] = [];
  for (const kid of kids) {
    (topicFor(kid.id).trim() ? ready : skipped).push(kid);
  }
  return { ready, skipped };
}

/** Reject offline / template packs so the UI only shows live AI results. */
function isLiveAiPack(result: QuestPackResult): boolean {
  const id = result.providerMeta.providerId.toLowerCase();
  return (
    id !== 'rules' &&
    id !== 'mock' &&
    id !== 'rules-fallback' &&
    !id.includes('fake')
  );
}

export interface CoachTabProps {
  householdId: string;
  childrenList: ChildProfile[];
  tasks: TaskDefinition[];
  executions: TaskExecution[];
  billingGate: IBillingGate;
  coachStore: ICoachStore;
  onApplyPackDrafts?: (childId: string, drafts: GeneratedQuestDraft[]) => Promise<void> | void;
  /** Create this child's Hero Mirror Week probe quests through the normal quest path. */
  onStartMirrorWeek?: (childId: string) => Promise<void> | void;
  /** Hub linked + online — only needed to send quests, not to plan. */
  hubReady?: boolean;
}

export const CoachTab: React.FC<CoachTabProps> = ({
  householdId,
  childrenList,
  tasks,
  executions,
  billingGate,
  coachStore,
  onApplyPackDrafts,
  onStartMirrorWeek,
  hubReady = true,
}) => {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const [entitled, setEntitled] = useState(false);
  const [childId, setChildId] = useState(childrenList[0]?.id ?? '');
  const [profile, setProfile] = useState<ChildCapabilityProfile | null>(null);
  const [pack, setPack] = useState<QuestPackResult | null>(null);
  const [priors, setPriors] = useState<string[]>([]);
  const [focusTopic, setFocusTopic] = useState('');
  const [showAbout, setShowAbout] = useState(false);
  const [showMoreTopics, setShowMoreTopics] = useState(false);
  const [busyAction, setBusyAction] = useState<CoachBusyAction>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showViewQuests, setShowViewQuests] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allKidsProgress, setAllKidsProgress] = useState<string | null>(null);
  /** Show generated quest details immediately without requiring an extra tap. */
  const [planDetailsOpen, setPlanDetailsOpen] = useState(true);
  /** Skip one pack-clear when generatePacksForAll switches to the last successful kid. */
  const skipPackClearRef = useRef(false);
  const planSectionRef = useRef<HTMLElement | null>(null);
  const llmReady = isCoachLlmConfigured();
  const busy = busyAction !== null;
  /** Children whose Mirror Week start is in flight — blocks a double start. */
  const mirrorStartingRef = useRef<Set<string>>(new Set());

  const scrollToGeneratedPlan = useCallback(() => {
    queueMicrotask(() => {
      planSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const child = useMemo(
    () => childrenList.find((c) => c.id === childId) ?? childrenList[0] ?? null,
    [childrenList, childId]
  );

  /** Suggested pack titles already active for this kid — block re-add to Quests/hub. */
  const alreadyInQuests = useMemo(() => {
    if (!child || !pack?.drafts?.length) return false;
    return coachDraftsAlreadyOnChild(tasksForChild(tasks, child.id), pack.drafts);
  }, [child, pack, tasks]);

  const mirrorProgress = useMemo(
    () => (child ? mirrorWeekProgress(child.id, tasks, executions) : null),
    [child, tasks, executions]
  );

  const refreshEntitlement = useCallback(async () => {
    const ok = await billingGate.hasEntitlement(householdId, COACH_SKU);
    setEntitled(ok);
  }, [billingGate, householdId]);

  const refreshProfile = useCallback(async () => {
    if (!child) {
      setProfile(null);
      setPriors([]);
      setFocusTopic('');
      return;
    }
    const saved = await coachStore.getProfile(child.id);
    setProfile(saved);
    setPriors(saved?.parentPriors ?? []);
    setFocusTopic(loadFocusTopic(child.id));
  }, [child, coachStore]);

  useEffect(() => {
    void refreshEntitlement();
  }, [refreshEntitlement]);

  useEffect(() => {
    if (child && childId !== child.id) setChildId(child.id);
  }, [child, childId]);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  const updateFocusTopic = (next: string) => {
    setFocusTopic(next);
    if (child) saveFocusTopic(child.id, next);
  };

  // Load this kid’s latest saved plan (never show another child’s draft).
  useEffect(() => {
    let cancelled = false;
    setMessage(null);
    setShowViewQuests(false);
    setError(null);
    setPlanDetailsOpen(true);
    // generatePacksForAll already set the pack for the kid it switches to — don't flash empty.
    if (skipPackClearRef.current) {
      skipPackClearRef.current = false;
    } else {
      setPack(null);
    }
    if (!childId) return;
    void (async () => {
      const packs = await coachStore.listPacks(childId);
      if (cancelled) return;
      const latest = [...packs].sort((a, b) => b.createdAt - a.createdAt)[0];
      if (latest && isLiveAiPack(latest.result)) {
        setPack(latest.result);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [childId, coachStore]);

  const enableCoach = async () => {
    await billingGate.setDevEntitlement?.(householdId, COACH_SKU, true);
    await coachStore.saveEntitlement({
      householdId,
      sku: 'AI_HERO_COACH',
      active: true,
      source: 'DEV',
      renewsAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
      updatedAt: Date.now(),
    });
    setMessage(t('coach.unlocked'));
    setError(null);
    await refreshEntitlement();
  };

  const savePriors = async (next: string[]) => {
    setPriors(next);
    if (!child) return;
    const base =
      profile ??
      rebuildProfileFromExecutions({
        childId: child.id,
        householdId,
        ageBracket: child.ageBracket,
        executions,
        tasks,
        parentPriors: next,
      });
    const updated = { ...base, parentPriors: next, updatedAt: Date.now() };
    setProfile(updated);
    await coachStore.saveProfile(updated);
  };

  const planForChild = async (
    target: ChildProfile,
    opts?: {
      parentPriors?: string[];
      parentFocusTopic?: string;
      profileOverride?: ChildCapabilityProfile | null;
    }
  ): Promise<QuestPackResult> => {
    const childPriors = opts?.parentPriors ?? priors;
    const topic =
      (opts?.parentFocusTopic ?? (target.id === child?.id ? focusTopic : loadFocusTopic(target.id)))
        .trim()
        .slice(0, 120);
    const progressInsight = readLatestCachedInsight(target.id);
    const insightHints = progressInsight?.coachHints?.filter(Boolean) ?? [];
    const mergedPriors = [...childPriors, ...insightHints.map((h) => `Progress insight: ${h}`)];
    const saved = await coachStore.getProfile(target.id);
    const activeProfile =
      opts?.profileOverride ??
      saved ??
      rebuildProfileFromExecutions({
        childId: target.id,
        householdId,
        ageBracket: target.ageBracket,
        executions,
        tasks,
        parentPriors: mergedPriors,
      });
    const profileForPlan =
      insightHints.length > 0
        ? { ...activeProfile, parentPriors: mergedPriors }
        : activeProfile;
    const planner = createCoachPlanner();
    const kidTaskIds = tasksForChild(tasks, target.id).map((task) => task.id);
    const result = await planner.plan({
      schemaVersion: 1,
      child: {
        childId: target.id,
        name: target.localNickname,
        ageBracket: target.ageBracket,
        heroSlug: target.activeHeroSlug,
        heroStage: target.heroStage ?? 1,
      },
      profile: profileForPlan,
      householdConstraints: {
        // One daily quest for the chosen topic — not a multi-quest week pack.
        maxQuests: 1,
        existingTaskIds: kidTaskIds,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        weekStartEpoch: Math.floor(Date.now() / 1000),
      },
      policy: {
        growthShare: 0.6,
        strengthShare: 0.4,
        tone: 'ENCOURAGING',
      },
      parentFocusTopic: topic || undefined,
      locale,
    });
    if (!isLiveAiPack(result)) {
      throw new CoachLlmError(TEMPLATE_PACK_MESSAGE, 'PARSE_FAILED');
    }
    await coachStore.savePack({
      id: result.requestId,
      householdId,
      childId: target.id,
      createdAt: Date.now(),
      result,
    });
    return result;
  };

  const generatePack = async () => {
    if (!child || !entitled) return;
    if (!child.questBandUid) {
      setError(t('coach.linkBandFirst', { name: child.localNickname }));
      navigate(`/children?focus=${encodeURIComponent(child.id)}`);
      return;
    }
    if (!llmReady) {
      setPack(null);
      setError(t('coach.errGatewayNotConfigured'));
      setMessage(null);
      return;
    }
    if (!focusTopic.trim()) {
      setError(t('coach.pickTopicFirst'));
      setMessage(null);
      return;
    }
    setBusyAction('generate-pack');
    setMessage(null);
    setShowViewQuests(false);
    setError(null);
    setAllKidsProgress(null);
    setPack(null);
    setPlanDetailsOpen(false);
    try {
      const result = await planForChild(child, {
        parentPriors: priors,
        parentFocusTopic: focusTopic,
        profileOverride: profile,
      });
      setPack(result);
      setPlanDetailsOpen(true);
      setMessage(
        focusTopic.trim()
          ? t('coach.planReadyFocused', {
              name: child.localNickname,
              topic: focusTopic.trim().slice(0, 40),
            })
          : t('coach.planReady', { name: child.localNickname })
      );
      scrollToGeneratedPlan();
    } catch (e) {
      setPack(null);
      setError(coachErrorText(e, t));
    } finally {
      setBusyAction(null);
    }
  };

  /** Build a live AI plan for every kid in the household (sequential). */
  const generatePacksForAll = async () => {
    const bandKids = childrenList.filter((c) => Boolean(c.questBandUid));
    if (!entitled || bandKids.length === 0) return;
    if (!llmReady) {
      setError(t('coach.errGatewayNotConfigured'));
      setMessage(null);
      return;
    }
    const topicFor = (id: string) => (id === child?.id ? focusTopic : loadFocusTopic(id));
    const { ready: linkedKids, skipped } = partitionKidsByFocusTopic(bandKids, topicFor);
    const skippedNote =
      skipped.length > 0
        ? t('coach.skippedNoTopic', {
            names: skipped.map((c) => c.localNickname).join(', '),
          })
        : '';
    if (linkedKids.length === 0) {
      setError(skippedNote || t('coach.pickTopicFirst'));
      setMessage(null);
      return;
    }
    setBusyAction('generate-all');
    setMessage(null);
    setShowViewQuests(false);
    setError(null);
    setPack(null);
    setPlanDetailsOpen(false);
    let ok = 0;
    const failures: string[] = [];
    let lastOk: { child: ChildProfile; result: QuestPackResult; priors: string[] } | null =
      null;
    try {
      for (let i = 0; i < linkedKids.length; i++) {
        const target = linkedKids[i]!;
        setAllKidsProgress(
          t('coach.planningFor', {
            name: target.localNickname,
            index: i + 1,
            total: linkedKids.length,
          })
        );
        try {
          const saved = await coachStore.getProfile(target.id);
          const result = await planForChild(target, {
            parentPriors: saved?.parentPriors ?? [],
            parentFocusTopic: topicFor(target.id),
            profileOverride: saved,
          });
          ok += 1;
          lastOk = {
            child: target,
            result,
            priors: saved?.parentPriors ?? [],
          };
        } catch (e) {
          failures.push(`${target.localNickname}: ${coachErrorText(e, t)}`);
        }
      }
      setAllKidsProgress(null);
      if (lastOk) {
        // Show the last successful plan. Only skip pack-clear when childId actually changes;
        // same-kid success must not leave skipPackClearRef stuck for the next switch.
        setPack(lastOk.result);
        setPlanDetailsOpen(true);
        setPriors(lastOk.priors);
        setProfile(await coachStore.getProfile(lastOk.child.id));
        if (childId !== lastOk.child.id) {
          skipPackClearRef.current = true;
          setChildId(lastOk.child.id);
        }
        scrollToGeneratedPlan();
      }
      if (ok > 0) {
        const built = t(ok === 1 ? 'coach.builtPlansOne' : 'coach.builtPlansOther', { count: ok });
        setMessage(skippedNote ? `${built} ${skippedNote}` : built);
      }
      if (failures.length > 0) {
        setError([...failures, ...(skippedNote ? [skippedNote] : [])].join(' · '));
      } else if (ok === 0 && skippedNote) {
        setError(skippedNote);
      }
    } finally {
      setBusyAction(null);
      setAllKidsProgress(null);
    }
  };

  const applyPack = async () => {
    if (!child || !pack || !onApplyPackDrafts) return;
    if (!child.questBandUid) {
      setError(t('coach.linkBandFirst', { name: child.localNickname }));
      navigate(`/children?focus=${encodeURIComponent(child.id)}`);
      return;
    }
    if (!isLiveAiPack(pack)) {
      setError(t('coach.onlyLivePlans'));
      setPack(null);
      return;
    }
    if (coachDraftsAlreadyOnChild(tasksForChild(tasks, child.id), pack.drafts)) {
      setError(
        t('coach.alreadyInQuestsBody', { name: child.localNickname })
      );
      setMessage(null);
      setShowViewQuests(true);
      return;
    }
    if (!hubReady) {
      setError(t('coach.hubOfflineSend', { name: child.localNickname }));
      setMessage(null);
      return;
    }
    setBusyAction('apply-pack');
    setError(null);
    try {
      await onApplyPackDrafts(child.id, pack.drafts);
      setMessage(t('coach.addedToQuests'));
      setShowViewQuests(true);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('coach.couldNotApply'));
    } finally {
      setBusyAction(null);
    }
  };

  const startMirrorWeek = async () => {
    if (!child || !entitled || !onStartMirrorWeek) return;
    if (!child.questBandUid) {
      setError(t('coach.linkBandFirst', { name: child.localNickname }));
      navigate(`/children?focus=${encodeURIComponent(child.id)}`);
      return;
    }
    if (!hubReady) {
      setError(t('coach.hubOfflineSend', { name: child.localNickname }));
      setMessage(null);
      return;
    }
    if (
      mirrorStartingRef.current.has(child.id) ||
      !canStartMirrorWeek(child.id, tasks, executions)
    ) {
      setError(t('coach.mirror.alreadyRunning', { name: child.localNickname }));
      setMessage(null);
      return;
    }
    mirrorStartingRef.current.add(child.id);
    setBusyAction('start-mirror');
    setError(null);
    setMessage(null);
    try {
      await onStartMirrorWeek(child.id);
      setMessage(t('coach.mirror.started', { name: child.localNickname }));
      setShowViewQuests(true);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('coach.mirror.couldNotStart'));
    } finally {
      mirrorStartingRef.current.delete(child.id);
      setBusyAction(null);
    }
  };

  if (childrenList.length === 0) {
    return (
      <div className="space-y-4 pb-8 animate-forge-rise rounded-4xl forge-featured p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-vibrant-mint">
          {t('coach.eyebrow')}
        </p>
        <h2 className="text-[2.05rem] font-extrabold tracking-[-0.045em] text-cream-ink leading-none">
          {t('coach.title')}
        </h2>
        <p className="text-sm text-cream-inkSoft pt-1">
          {t('coach.noKidsBody')}
        </p>
        <button
          type="button"
          onClick={() => navigate('/children')}
          className="forge-press forge-btn-mint inline-flex items-center gap-2 px-5 py-3 rounded-2xl text-sm font-extrabold"
        >
          {t('coach.addChildCta')}
        </button>
      </div>
    );
  }

  const canAskAi =
    entitled &&
    !busy &&
    Boolean(child?.questBandUid) &&
    llmReady &&
    Boolean(focusTopic.trim());
  const showingPlan =
    Boolean(pack) && busyAction !== 'generate-pack' && busyAction !== 'generate-all';
  const planTopic =
    focusTopic.trim() ||
    pack?.drafts[0]?.title?.trim() ||
    t('coach.weekFocus');
  const visibleFocusChips = showMoreTopics
    ? FOCUS_TOPIC_CHIPS
    : FOCUS_TOPIC_CHIPS.slice(0, FOCUS_CHIPS_VISIBLE);
  const priorCount = priors.length;

  return (
    <div className="space-y-4 pb-8 forge-stagger">
      <header className="animate-forge-rise px-1 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[1.85rem] font-extrabold tracking-[-0.045em] text-cream-ink leading-none">
            {t('coach.title')}
          </h2>
          <p className="text-sm text-cream-inkSoft mt-1.5 truncate">
            {child
              ? t('coach.subtitleFor', { name: child.localNickname })
              : t('coach.subtitle')}
          </p>
        </div>
        {child ? (
          <ChildHeroAvatar
            heroSlug={child.activeHeroSlug}
            avatarDataUrl={child.avatarDataUrl}
            stage={1}
            fallbackLetter={child.localNickname.charAt(0)}
            className="w-12 h-12 rounded-2xl shrink-0 shadow-forge"
          />
        ) : (
          <span className="shrink-0 flex h-11 w-11 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint">
            <Sparkles className="w-5 h-5" aria-hidden />
          </span>
        )}
      </header>

      {!entitled && (
        <section className="animate-forge-rise rounded-4xl forge-surface p-4 flex items-center gap-3">
          <Lock className="w-5 h-5 text-cream-inkSoft shrink-0" aria-hidden />
          <button
            type="button"
            onClick={() => void enableCoach()}
            className="forge-press forge-btn-mint flex-1 font-bold py-3 text-sm"
          >
            {t('coach.unlock')}
          </button>
        </section>
      )}

      <section className="animate-forge-rise rounded-4xl forge-surface p-4 space-y-4">
        {childrenList.length > 1 ? (
          <div
            className="flex gap-2 overflow-x-auto pb-0.5 -mx-0.5 px-0.5"
            role="tablist"
            aria-label={t('common.chooseChild')}
          >
            {childrenList.map((c) => (
              <ChildSelectChip
                key={c.id}
                child={c}
                selected={child?.id === c.id}
                disabled={busy}
                onClick={() => {
                  setChildId(c.id);
                  setShowAbout(false);
                }}
              />
            ))}
          </div>
        ) : null}

        {/* Focus first — the one decision parents make */}
        <div className="space-y-2.5">
          <label htmlFor="coach-focus" className="block text-sm font-extrabold text-cream-ink tracking-tight">
            {t('coach.weekFocus')}
          </label>
          <input
            id="coach-focus"
            value={focusTopic}
            onChange={(e) => updateFocusTopic(e.target.value)}
            disabled={!entitled || busy || !child}
            maxLength={120}
            placeholder={t('coach.focusPlaceholder')}
            className="w-full rounded-2xl bg-cream-card px-3.5 py-3 text-sm font-semibold text-cream-ink ring-1 ring-cream-border outline-none focus:ring-2 focus:ring-vibrant-mint/40 disabled:opacity-40"
          />
          <div className="flex flex-wrap gap-1.5">
            {visibleFocusChips.map((chipId) => {
              const chip = t(`coach.topics.${chipId}`);
              const on = focusTopic.trim().toLowerCase() === chip.toLowerCase();
              return (
                <button
                  key={chipId}
                  type="button"
                  disabled={!entitled || busy || !child}
                  onClick={() => updateFocusTopic(on ? '' : chip)}
                  className={`forge-press rounded-full px-3 py-1.5 text-xs font-bold transition disabled:opacity-40 ${
                    on
                      ? 'bg-cream-sky text-vibrant-sky ring-1 ring-vibrant-sky/35'
                      : 'bg-cream-lavender/80 text-cream-inkSoft'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
            {FOCUS_TOPIC_CHIPS.length > FOCUS_CHIPS_VISIBLE ? (
              <button
                type="button"
                disabled={!entitled || busy || !child}
                onClick={() => setShowMoreTopics((v) => !v)}
                className="forge-press rounded-full px-3 py-1.5 text-xs font-bold text-cream-inkSoft"
              >
                {showMoreTopics ? t('coach.less') : t('coach.more')}
              </button>
            ) : null}
          </div>
        </div>

        {/* Priors tucked away — optional context, not a wall of chips */}
        <div className="rounded-2xl bg-cream-lavender/40 overflow-hidden">
          <button
            type="button"
            onClick={() => setShowAbout((v) => !v)}
            className="forge-press w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left"
            aria-expanded={showAbout}
          >
            <span className="text-xs font-bold text-cream-inkSoft">
              {t('coach.about', { name: child?.localNickname ?? t('coach.kid') })}
              {priorCount > 0 ? (
                <span className="ml-1.5 tabular-nums text-vibrant-mint">{priorCount}</span>
              ) : null}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-cream-inkSoft transition-transform ${showAbout ? 'rotate-180' : ''}`}
              aria-hidden
            />
          </button>
          {showAbout ? (
            <div className="px-3.5 pb-3 flex flex-wrap gap-1.5">
              {PRIOR_OPTIONS.map((optId) => {
                const on = priors.includes(optId);
                return (
                  <button
                    key={optId}
                    type="button"
                    disabled={!entitled || busy}
                    onClick={() => {
                      const next = on
                        ? priors.filter((p) => p !== optId)
                        : [...priors, optId];
                      void savePriors(next);
                    }}
                    className={`forge-press rounded-full px-3 py-1.5 text-xs font-bold transition disabled:opacity-40 ${
                      on
                        ? 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/35'
                        : 'bg-cream-card text-cream-inkSoft ring-1 ring-cream-border'
                    }`}
                  >
                    {t(`coach.priors.${optId}`)}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={!canAskAi}
            onClick={() => void generatePack()}
            aria-busy={busyAction === 'generate-pack'}
            className="forge-press forge-btn-solid w-full flex items-center justify-center gap-2 font-extrabold py-3.5 text-sm disabled:opacity-40"
          >
            {busyAction === 'generate-pack' ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
            ) : (
              <Wand2 className="w-4 h-4" aria-hidden />
            )}
            {busyAction === 'generate-pack'
              ? t('coach.writingPlan')
              : pack
                ? t('coach.askAgain')
                : t('coach.askAi')}
          </button>

          {childrenList.length > 1 ? (
            <button
              type="button"
              disabled={!entitled || busy || !llmReady}
              onClick={() => void generatePacksForAll()}
              aria-busy={busyAction === 'generate-all'}
              className="forge-press w-full flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-cream-inkSoft disabled:opacity-40"
            >
              {busyAction === 'generate-all' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" aria-hidden />
              )}
              {busyAction === 'generate-all'
                ? allKidsProgress ?? t('coach.building')
                : t('coach.planForAll', { count: childrenList.length })}
            </button>
          ) : null}
        </div>

        {!llmReady && entitled && import.meta.env.DEV ? (
          <p className="text-xs text-cream-inkSoft leading-relaxed px-1">
            {t('coach.gatewayNotConfiguredYet')}
          </p>
        ) : null}
      </section>

      {busyAction === 'generate-pack' || busyAction === 'generate-all' ? (
        <div className="animate-forge-rise">
          <AiWorkingBanner
            trackLive
            title={
              busyAction === 'generate-all'
                ? allKidsProgress ?? t('coach.buildingEach')
                : child
                  ? t('coach.buildingPlanFor', { name: child.localNickname })
                  : t('coach.buildingPlan')
            }
            detail={
              busyAction === 'generate-all'
                ? childrenList.map((c) => c.localNickname).join(' · ')
                : undefined
            }
            steps={[t('coach.stepPreparing'), t('coach.stepCalling'), t('coach.stepWaiting')]}
          />
        </div>
      ) : null}

      {busy && busyAction !== 'generate-pack' && busyAction !== 'generate-all' ? (
        <div
          role="status"
          aria-live="polite"
          className="animate-forge-rise flex items-center gap-2.5 rounded-2xl forge-surface px-4 py-3.5"
        >
          <Loader2 className="w-4 h-4 animate-spin text-vibrant-mint shrink-0" aria-hidden />
          <p className="text-sm font-bold text-cream-ink">
            {busyAction === 'apply-pack'
              ? t('coach.addingQuests')
              : busyAction === 'start-mirror'
                ? t('coach.mirror.starting')
                : t('coach.working')}
          </p>
        </div>
      ) : null}

      {error ? (
        <p
          role="alert"
          className="animate-forge-rise text-sm text-vibrant-coral bg-cream-peach ring-1 ring-vibrant-coral/30 rounded-2xl px-4 py-3"
        >
          {error}
        </p>
      ) : null}

      {message && !error ? (
        <div
          role="status"
          className="animate-forge-rise flex items-center justify-between gap-3 text-sm text-cream-ink bg-cream-butter ring-1 ring-black/5 rounded-2xl px-4 py-3"
        >
          <span className="font-semibold">{message}</span>
          {showViewQuests ? (
            <button
              type="button"
              onClick={() => navigate('/quests')}
              className="forge-press shrink-0 px-3 py-1.5 rounded-xl bg-cream-card text-xs font-extrabold text-vibrant-mint ring-1 ring-black/10"
            >
              {t('coach.viewQuests')}
            </button>
          ) : null}
        </div>
      ) : null}

      {child && onStartMirrorWeek ? (
        <MirrorWeekCard
          childName={child.localNickname}
          progress={mirrorProgress}
          entitled={entitled}
          hubReady={hubReady}
          busy={busy}
          starting={busyAction === 'start-mirror'}
          onStart={() => void startMirrorWeek()}
        />
      ) : null}

      {/* Plan result — topic first; details on demand */}
      <section
        ref={planSectionRef}
        aria-labelledby="coach-ai-plan-heading"
        className="animate-forge-rise rounded-4xl forge-surface overflow-hidden scroll-mt-20"
      >
        <div className="px-4 pt-4 pb-3 border-b border-cream-border/70 flex items-center justify-between gap-3">
          <h3
            id="coach-ai-plan-heading"
            className="text-base font-extrabold tracking-tight text-cream-ink"
          >
            {t('coach.generatedPlan')}
          </h3>
          {showingPlan ? (
            <span className="shrink-0 text-xs font-extrabold text-vibrant-mint bg-cream-mint px-2.5 py-1 rounded-full">
              {t('coach.daily')}
            </span>
          ) : null}
        </div>

        <div className="p-5 space-y-4">
          {!showingPlan && busyAction !== 'generate-pack' ? (
            <div className="py-8 px-2 text-center space-y-2">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint">
                <Sparkles className="w-5 h-5" aria-hidden />
              </span>
              <p className="text-sm font-bold text-cream-inkSoft">
                {t('coach.emptyPlan')}
              </p>
            </div>
          ) : null}

          {showingPlan && pack ? (
            <>
              <div className="rounded-2xl bg-cream-lavender/50 ring-1 ring-cream-border/60 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setPlanDetailsOpen((v) => !v)}
                  aria-expanded={planDetailsOpen}
                  className="forge-press w-full flex items-center gap-3 px-4 py-4 text-left"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint shadow-forge">
                    <Sparkles className="w-4 h-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
                      {t('coach.topic')}
                    </span>
                    <span className="block text-base font-extrabold tracking-tight text-cream-ink truncate">
                      {planTopic}
                    </span>
                    <span className="block text-xs text-cream-inkSoft mt-0.5">
                      {planDetailsOpen ? t('coach.oneDailyQuest') : t('coach.oneDailyQuestTap')}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-5 h-5 shrink-0 text-cream-inkSoft transition-transform ${
                      planDetailsOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden
                  />
                </button>

                {planDetailsOpen ? (
                  <div className="px-4 pb-4 space-y-3 border-t border-cream-border/60 pt-3">
                    {pack.weeklyNarrativeForParent ? (
                      <blockquote className="rounded-2xl bg-cream-sky/55 px-4 py-3.5 text-sm leading-relaxed text-cream-ink border-l-[3px] border-vibrant-sky shadow-forge">
                        {pack.weeklyNarrativeForParent}
                      </blockquote>
                    ) : null}

                    <ol className="forge-divide list-none rounded-2xl bg-cream-card overflow-hidden ring-1 ring-cream-border/60">
                      {pack.drafts.map((d) => (
                        <li key={d.clientDraftId} className="px-4 py-3.5">
                          <div className="font-extrabold text-cream-ink text-sm tracking-tight">
                            {d.title}
                          </div>
                          {d.heroLine ? (
                            <p className="text-xs text-cream-inkSoft mt-0.5 leading-snug">
                              {d.heroLine}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-2 text-xs font-semibold text-cream-inkSoft">
                            <span className="text-vibrant-mint">
                              {t(`traits.${d.trainingGoal.primaryTrait}`)}
                            </span>
                            <span aria-hidden>·</span>
                            <span>
                              {t(`coach.mode.${d.trainingGoal.mode}`)}
                            </span>
                            <span aria-hidden>·</span>
                            <span className="tabular-nums">
                              {t('coach.draftMeta', {
                                points: d.basePoints,
                                minutes: d.estimateDurationMinutes,
                              })}
                            </span>
                          </div>
                          {d.parentRationale ? (
                            <p className="text-xs text-cream-inkSoft mt-1.5 leading-snug">
                              {d.parentRationale}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </div>

              {onApplyPackDrafts ? (
                alreadyInQuests ? (
                  <div className="space-y-2">
                    <p
                      role="status"
                      className="text-xs font-semibold text-cream-inkSoft text-center leading-snug px-1"
                    >
                      {t('coach.alreadyInQuestsBody', {
                        name: child?.localNickname ?? '',
                      })}
                    </p>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="w-full inline-flex items-center justify-center gap-2 rounded-2xl font-extrabold py-3.5 text-sm bg-cream ring-1 ring-black/5 text-cream-inkSoft opacity-70 cursor-not-allowed"
                    >
                      {t('coach.alreadyInQuests')}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/quests')}
                      className="forge-press w-full inline-flex items-center justify-center gap-2 rounded-2xl font-extrabold py-3 text-sm text-vibrant-mint bg-cream-card ring-1 ring-black/10"
                    >
                      {t('coach.viewQuests')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                  {!hubReady ? (
                    <p
                      role="status"
                      className="text-xs font-semibold text-cream-inkSoft text-center leading-snug px-1"
                    >
                      {t('coach.hubOfflineSend', { name: child?.localNickname ?? '' })}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy || !hubReady}
                    onClick={() => void applyPack()}
                    className="forge-press forge-btn-solid w-full inline-flex items-center justify-center gap-2 rounded-2xl font-extrabold py-3.5 text-sm disabled:opacity-40 shadow-forge"
                  >
                    {busyAction === 'apply-pack' ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
                    ) : null}
                    {t('coach.addToQuests')}
                  </button>
                  </div>
                )
              ) : null}
            </>
          ) : null}
        </div>
      </section>

    </div>
  );
};

const MIRROR_STATUS_STYLE: Record<MirrorProbeStatus, string> = {
  done: 'bg-cream-mint text-vibrant-mint ring-vibrant-mint/30',
  review: 'bg-cream-butter text-cream-ink ring-black/10',
  today: 'bg-cream-sky text-vibrant-sky ring-vibrant-sky/35',
  upcoming: 'bg-cream-card text-cream-inkSoft ring-cream-border',
  missed: 'bg-cream text-cream-inkSoft/70 ring-black/5 line-through',
};

const MIRROR_STATUS_KEY: Record<MirrorProbeStatus, string> = {
  done: 'coach.mirror.statusDone',
  review: 'coach.mirror.statusReview',
  today: 'coach.mirror.statusToday',
  upcoming: 'coach.mirror.statusUpcoming',
  missed: 'coach.mirror.statusMissed',
};

export const MirrorWeekCard: React.FC<{
  childName: string;
  progress: MirrorWeekProgress | null;
  entitled: boolean;
  hubReady: boolean;
  busy: boolean;
  starting: boolean;
  onStart: () => void;
}> = ({ childName, progress, entitled, hubReady, busy, starting, onStart }) => {
  const { t, locale } = useI18n();
  const dateLocale = locale === 'vi' ? 'vi-VN' : 'en-US';
  const formatDay = (iso: string) =>
    new Date(localDayStartMs(iso)).toLocaleDateString(dateLocale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    });
  const active = Boolean(progress?.active);
  const days = useMemo(() => {
    const map = new Map<string, MirrorWeekProgress['probes']>();
    for (const p of progress?.probes ?? []) {
      const list = map.get(p.scheduledDate) ?? [];
      list.push(p);
      map.set(p.scheduledDate, list);
    }
    return [...map.entries()];
  }, [progress]);

  return (
    <section
      aria-labelledby="coach-mirror-heading"
      className="animate-forge-rise rounded-4xl forge-surface p-4 space-y-3"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cream-sky text-vibrant-sky">
          <Sparkles className="w-4 h-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h3
            id="coach-mirror-heading"
            className="text-base font-extrabold tracking-tight text-cream-ink"
          >
            {t('coach.mirror.title')}
          </h3>
          <p className="text-xs text-cream-inkSoft mt-0.5 leading-snug">
            {t('coach.mirror.body', { name: childName })}
          </p>
        </div>
      </div>

      {progress ? (
        <div className="space-y-2" data-mirror-week={active ? 'active' : 'finished'}>
          <p className="text-sm font-extrabold text-cream-ink tabular-nums">
            {active
              ? t('coach.mirror.progress', { done: progress.doneCount, total: progress.total })
              : t('coach.mirror.finished', { done: progress.doneCount, total: progress.total })}
          </p>
          <p className="text-xs font-semibold text-cream-inkSoft">
            {t('coach.mirror.dates', {
              start: formatDay(progress.startDate),
              end: formatDay(progress.endDate),
            })}
            {progress.reviewCount > 0
              ? ` · ${t('coach.mirror.waitingReview', { count: progress.reviewCount })}`
              : ''}
            {progress.missedCount > 0
              ? ` · ${t('coach.mirror.missed', { count: progress.missedCount })}`
              : ''}
          </p>
          {active ? (
            <ol className="space-y-1.5 list-none">
              {days.map(([date, probes]) => (
                <li key={date} className="flex items-start gap-2">
                  <span className="w-20 shrink-0 pt-1 text-[11px] font-bold text-cream-inkSoft">
                    {formatDay(date)}
                  </span>
                  <span className="flex flex-wrap gap-1.5 min-w-0">
                    {probes.map((p) => (
                      <span
                        key={p.taskId}
                        data-probe-status={p.status}
                        title={t(MIRROR_STATUS_KEY[p.status])}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${MIRROR_STATUS_STYLE[p.status]}`}
                      >
                        {p.reminderTime} · {p.title}
                        <span className="sr-only"> ({t(MIRROR_STATUS_KEY[p.status])})</span>
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </div>
      ) : null}

      {!active ? (
        <>
          {!entitled ? (
            <p className="text-xs text-cream-inkSoft">{t('coach.mirror.unlockFirst')}</p>
          ) : null}
          {!hubReady ? (
            <p role="status" className="text-xs font-semibold text-cream-inkSoft leading-snug">
              {t('coach.hubOfflineSend', { name: childName })}
            </p>
          ) : null}
          <button
            type="button"
            disabled={!entitled || !hubReady || busy}
            onClick={onStart}
            aria-busy={starting}
            className="forge-press forge-btn-mint w-full flex items-center justify-center gap-2 font-extrabold py-3 text-sm disabled:opacity-40"
          >
            {starting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null}
            {starting
              ? t('coach.mirror.starting')
              : progress
                ? t('coach.mirror.startAgain')
                : t('coach.mirror.start')}
          </button>
        </>
      ) : null}
    </section>
  );
};
