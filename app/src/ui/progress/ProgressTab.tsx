/**
 * Progress — lifetime kid scores, trait bars, weekly graph, AI character insight.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Loader2, Sparkles, Wand2 } from 'lucide-react';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../../domain/entities/ChoreTask.js';
import type { ChildCapabilityProfile } from '../../domain/coach/types.js';
import { rebuildProfileFromExecutions } from '../../domain/coach/CoachOutcomeService.js';
import {
  createCoachLlmProvider,
  isCoachLlmConfigured,
} from '../../domain/coach/createCoachPlanner.js';
import {
  buildChildProgressSnapshot,
  heroLabelForScore,
  type ChildProgressSnapshot,
} from '../../domain/coach/ProgressAnalytics.js';
import {
  analyzeChildCharacter,
  insightCacheKey,
  readCachedInsight,
  writeCachedInsight,
  type CharacterInsight,
} from '../../domain/coach/CharacterInsightService.js';
import type { ICoachStore } from '../../domain/ports/ICoachStore.js';
import { AiWorkingBanner } from '../components/ai/AiWorkingBanner.js';
import { ChildAvatarStack } from '../components/ChildAvatarStack.js';
import { useI18n } from '../../i18n/index.js';
import { TraitRadarChart } from './TraitRadarChart.js';

export interface ProgressTabProps {
  householdId: string;
  childrenList: ChildProfile[];
  tasks: TaskDefinition[];
  executions: TaskExecution[];
  coachStore: ICoachStore;
  pointsByChildId?: Record<string, number>;
}

function HeroScoreRing({ score }: { score: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const dash = c * pct;
  return (
    <div className="relative w-[7.5rem] h-[7.5rem] shrink-0">
      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden>
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="var(--cream-lavender)"
          strokeWidth="10"
        />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke="var(--vibrant-mint)"
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c - dash}`}
          className="transition-[stroke-dasharray] duration-700 ease-soft"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center rotate-0">
        <p className="text-3xl font-extrabold text-cream-ink tabular-nums tracking-tight leading-none">
          {score}
        </p>
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-cream-inkSoft mt-1">
          / 100
        </p>
      </div>
    </div>
  );
}

function WeeklyBars({ weeks }: { weeks: ChildProgressSnapshot['weeks'] }) {
  const { t, locale } = useI18n();
  const max = Math.max(1, ...weeks.map((w) => w.completed));
  return (
    <div
      className="flex items-end justify-between gap-1.5 h-36 px-1"
      role="img"
      aria-label={t('progress.weeklyAria')}
    >
      {weeks.map((w) => {
        const h = Math.round((w.completed / max) * 100);
        return (
          <div key={w.weekStartMs} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
            <span className="text-xs font-bold tabular-nums text-cream-inkSoft">
              {w.completed > 0 ? w.completed : ''}
            </span>
            <div className="w-full flex items-end justify-center h-24 rounded-xl bg-cream-lavender/50 overflow-hidden">
              <div
                className="w-[70%] max-w-[1.75rem] rounded-t-lg bg-vibrant-mint transition-all duration-500 ease-soft shadow-[0_0_12px_color-mix(in_srgb,var(--vibrant-mint)_40%,transparent)]"
                style={{ height: `${Math.max(w.completed > 0 ? 12 : 0, h)}%` }}
              />
            </div>
            <span className="text-xs font-semibold text-cream-inkSoft truncate w-full text-center">
              {new Date(w.weekStartMs).toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-US', {
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export const ProgressTab: React.FC<ProgressTabProps> = ({
  householdId,
  childrenList,
  tasks,
  executions,
  coachStore,
  pointsByChildId = {},
}) => {
  const navigate = useNavigate();
  const { t, locale } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedChildId = searchParams.get('child') ?? '';
  const initialChildId =
    (requestedChildId && childrenList.some((c) => c.id === requestedChildId)
      ? requestedChildId
      : null) ??
    childrenList[0]?.id ??
    '';
  const [childId, setChildId] = useState(initialChildId);
  const [profile, setProfile] = useState<ChildCapabilityProfile | null>(null);
  const [insight, setInsight] = useState<CharacterInsight | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const child = childrenList.find((c) => c.id === childId) ?? childrenList[0] ?? null;

  // Home (and deep links) can open Progress for a specific kid via ?child=
  useEffect(() => {
    if (!requestedChildId) return;
    if (childrenList.some((c) => c.id === requestedChildId) && requestedChildId !== childId) {
      setChildId(requestedChildId);
    }
  }, [requestedChildId, childrenList, childId]);

  useEffect(() => {
    if (!childrenList.some((c) => c.id === childId) && childrenList[0]) {
      setChildId(childrenList[0].id);
    }
  }, [childrenList, childId]);

  const selectChild = useCallback(
    (id: string) => {
      setChildId(id);
      const next = new URLSearchParams(searchParams);
      next.set('child', id);
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!child) {
        setProfile(null);
        return;
      }
      const stored = await coachStore.getProfile(child.id);
      const priors = stored?.parentPriors ?? [];
      const rebuilt = rebuildProfileFromExecutions({
        childId: child.id,
        householdId,
        ageBracket: child.ageBracket,
        executions,
        tasks,
        parentPriors: priors,
      });
      if (!cancelled) {
        setProfile(rebuilt);
        void coachStore.saveProfile(rebuilt);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [child, coachStore, executions, householdId, tasks]);

  const snapshot = useMemo(() => {
    if (!child) return null;
    return buildChildProgressSnapshot({
      childId: child.id,
      executions,
      tasks,
      profile,
      pointsBalance: pointsByChildId[child.id],
    });
  }, [child, executions, tasks, profile, pointsByChildId]);

  const runAnalysis = useCallback(
    async (force = false) => {
      if (!child || !snapshot) return;
      const key = `${insightCacheKey(snapshot)}:${locale}`;
      if (!force) {
        const cached = readCachedInsight(child.id, key);
        if (cached) {
          setInsight(cached);
          return;
        }
      }
      setAnalyzing(true);
      setError(null);
      try {
        const llm = isCoachLlmConfigured() ? createCoachLlmProvider() : null;
        const next = await analyzeChildCharacter({
          childName: child.localNickname,
          ageBracket: child.ageBracket,
          snapshot,
          llm,
          locale,
        });
        setInsight(next);
        writeCachedInsight(child.id, key, next);
      } catch (e) {
        setError(e instanceof Error ? e.message : t('progress.errAnalyze'));
      } finally {
        setAnalyzing(false);
      }
    },
    [child, snapshot, locale, t]
  );

  useEffect(() => {
    if (!snapshot || !child) {
      setInsight(null);
      return;
    }
    void runAnalysis(false);
  }, [child?.id, snapshot?.heroScore, snapshot?.totalCompleted, runAnalysis, child, snapshot]);

  if (childrenList.length === 0) {
    return (
      <div className="space-y-4 animate-forge-rise rounded-4xl forge-featured p-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-vibrant-mint">
          {t('progress.title')}
        </p>
        <h2 className="text-[2.05rem] font-extrabold tracking-[-0.045em] text-cream-ink leading-none">
          {t('progress.title')}
        </h2>
        <p className="text-sm text-cream-inkSoft pt-1">{t('progress.emptyBody')}</p>
        <button
          type="button"
          onClick={() => navigate('/children')}
          className="forge-press forge-btn-solid inline-flex items-center gap-2 px-5 py-3 text-sm font-extrabold"
        >
          {t('progress.addChild')}
        </button>
      </div>
    );
  }

  if (!child || !snapshot) return null;

  return (
    <div className="space-y-5 pb-8 forge-stagger">
      <header className="px-1 animate-forge-rise">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cream-inkSoft mb-1.5">
          {t('progress.eyebrow')}
        </p>
        <h2 className="text-[2.15rem] font-extrabold tracking-[-0.045em] text-cream-ink leading-none">
          {t('progress.title')}
        </h2>
        <p className="text-sm text-cream-inkSoft mt-2 leading-relaxed max-w-sm">
          {t('progress.subtitle')}
        </p>
      </header>

      {/* Hero score */}
      <section className="animate-forge-rise rounded-4xl forge-featured p-5 flex items-center gap-4">
        <div className="relative shrink-0">
          <HeroScoreRing score={snapshot.heroScore} />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <ChildAvatarStack
              childrenList={childrenList}
              selectedId={child.id}
              onSelect={selectChild}
            />
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-vibrant-mint truncate">
              {t('progress.heroScore', { name: child.localNickname })}
            </p>
          </div>
          <p className="text-sm font-semibold text-cream-ink leading-snug">{heroLabelForScore(snapshot.heroScore, snapshot.totalCompleted, locale)}</p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs font-bold text-cream-inkSoft tabular-nums">
            <span>{t('progress.done', { count: snapshot.totalCompleted })}</span>
            <span aria-hidden>·</span>
            <span>
              {t('progress.finishRate', {
                pct: Math.round(snapshot.completionRate * 100),
              })}
            </span>
            <span aria-hidden>·</span>
            <span>{t('progress.points', { count: snapshot.totalPoints.toLocaleString() })}</span>
          </div>
        </div>
      </section>

      {/* Glance stats */}
      <section className="animate-forge-rise rounded-4xl forge-surface p-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl bg-cream-lavender/70 px-2.5 py-2.5 text-center">
          <p className="text-lg font-extrabold text-cream-ink tabular-nums leading-none">
            {snapshot.daysActive}
          </p>
          <p className="text-xs font-semibold text-cream-inkSoft mt-1">{t('progress.daysActive')}</p>
        </div>
        <div className="rounded-2xl bg-cream-lavender/70 px-2.5 py-2.5 text-center">
          <p className="text-lg font-extrabold text-cream-ink tabular-nums leading-none">
            {snapshot.totalPending}
          </p>
          <p className="text-xs font-semibold text-cream-inkSoft mt-1">{t('progress.inReview')}</p>
        </div>
        <div className="rounded-2xl bg-cream-lavender/70 px-2.5 py-2.5 text-center">
          <p className="text-lg font-extrabold text-cream-ink tabular-nums leading-none">
            {snapshot.totalRevoked}
          </p>
          <p className="text-xs font-semibold text-cream-inkSoft mt-1">{t('progress.undone')}</p>
        </div>
      </section>

      {/* Traits — radar skill graph */}
      <section className="animate-forge-rise rounded-4xl forge-surface p-5 space-y-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
            {t('progress.characterTraits')}
          </p>
          <h3 className="text-lg font-extrabold text-cream-ink tracking-tight mt-0.5">
            {t('progress.kidScorecard')}
          </h3>
          <p className="text-xs text-cream-inkSoft mt-1 leading-relaxed">
            {t('progress.traitsHint')}
          </p>
        </div>
        <TraitRadarChart
          traits={snapshot.traitBars}
          strengths={snapshot.strengths}
          growthAreas={snapshot.growthAreas}
        />
        {(snapshot.strengths.length > 0 || snapshot.growthAreas.length > 0) && (
          <div className="flex flex-wrap gap-2 pt-0.5">
            {snapshot.strengths.map((id) => (
              <span
                key={`s-${id}`}
                className="rounded-xl bg-cream-mint text-vibrant-mint px-2.5 py-1.5 text-xs font-bold ring-1 ring-vibrant-mint/25"
              >
                {t('progress.strengthChip', { trait: t(`traits.${id}`) })}
              </span>
            ))}
            {snapshot.growthAreas.map((id) => (
              <span
                key={`g-${id}`}
                className="rounded-xl bg-cream-sky text-vibrant-sky px-2.5 py-1.5 text-xs font-bold ring-1 ring-vibrant-sky/25"
              >
                {t('progress.trainChip', { trait: t(`traits.${id}`) })}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Weekly graph */}
      <section className="animate-forge-rise rounded-4xl forge-surface p-5 space-y-3">
        <div className="flex items-end justify-between gap-2">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cream-inkSoft">
              {t('progress.weeklyActivity')}
            </p>
            <h3 className="text-lg font-extrabold text-cream-ink tracking-tight mt-0.5">
              {t('progress.questsFinished')}
            </h3>
          </div>
          <span className="text-xs font-bold text-cream-inkSoft">{t('progress.last8Weeks')}</span>
        </div>
        <WeeklyBars weeks={snapshot.weeks} />
      </section>

      {/* AI insight */}
      <section className="animate-forge-rise rounded-4xl forge-surface overflow-hidden">
        <div className="px-5 pt-5 pb-3 border-b border-cream-border/70 flex items-start justify-between gap-3 bg-gradient-to-br from-cream-mint/40 via-transparent to-cream-sky/30">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-vibrant-mint">
              {t('progress.aiCharacter')}
            </p>
            <h3 className="text-lg font-extrabold text-cream-ink tracking-tight mt-0.5">
              {t('progress.insightForCoach')}
            </h3>
          </div>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => void runAnalysis(true)}
            className="forge-press forge-btn-mint inline-flex items-center gap-1.5 px-3 py-2 text-xs font-extrabold disabled:opacity-50"
          >
            {analyzing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden />
            ) : (
              <Wand2 className="w-3.5 h-3.5" aria-hidden />
            )}
            {t('progress.refresh')}
          </button>
        </div>
        <div className="p-5 space-y-3">
          {analyzing && !insight ? (
            <AiWorkingBanner
              trackLive
              title={t('progress.readingCharacter', { name: child.localNickname })}
              steps={[
                t('progress.stepScoring'),
                t('progress.stepCalling'),
                t('progress.stepWriting'),
              ]}
            />
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-vibrant-coral bg-cream-peach ring-1 ring-vibrant-coral/30 rounded-2xl px-4 py-3">
              {error}
            </p>
          ) : null}
          {insight ? (
            <>
              <p className="text-sm text-cream-ink leading-relaxed font-semibold">
                {insight.characterSummary}
              </p>
              <div className="rounded-2xl bg-cream-lavender/50 px-4 py-3 space-y-2">
                <p className="text-xs font-bold text-vibrant-mint uppercase tracking-[0.12em]">
                  {t('progress.strengths')}
                </p>
                <p className="text-sm text-cream-inkSoft leading-relaxed">
                  {insight.strengthsNarrative}
                </p>
              </div>
              <div className="rounded-2xl bg-cream-sky/40 px-4 py-3 space-y-2">
                <p className="text-xs font-bold text-vibrant-sky uppercase tracking-[0.12em]">
                  {t('progress.growth')}
                </p>
                <p className="text-sm text-cream-inkSoft leading-relaxed">
                  {insight.growthNarrative}
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-xs font-bold text-cream-inkSoft uppercase tracking-[0.12em]">
                  {t('progress.coachPersonalization')}
                </p>
                <ul className="space-y-1.5">
                  {insight.coachHints.map((h) => (
                    <li
                      key={h}
                      className="flex items-start gap-2 text-sm text-cream-ink leading-snug"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-vibrant-mint shrink-0 mt-0.5" aria-hidden />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <p className="text-xs text-cream-inkSoft text-center">
                {t('progress.insightSource', {
                  source: insight.source === 'llm' ? t('progress.sourceLive') : t('progress.sourceRules'),
                })}
              </p>
            </>
          ) : null}
        </div>
      </section>

      <button
        type="button"
        onClick={() => navigate('/coach')}
        className="animate-forge-rise w-full rounded-4xl forge-surface forge-surface-interactive px-4 py-4 flex items-center gap-3 text-left"
      >
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint shadow-forge">
          <Sparkles className="w-5 h-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-extrabold text-cream-ink tracking-tight">
            {t('progress.openCoach')}
          </span>
          <span className="block text-xs text-cream-inkSoft mt-0.5">
            {t('progress.openCoachSub')}
          </span>
        </span>
        <ChevronRight className="w-5 h-5 text-cream-inkSoft shrink-0" aria-hidden />
      </button>
    </div>
  );
};
