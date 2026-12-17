/**
 * Lifetime progress metrics for the Progress page — graphs + Hero Score.
 */

import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import { readLocale, type AppLocale } from '../../i18n/preference.js';
import {
  ALL_TRAITS,
  TRAIT_LABELS,
  type ChildCapabilityProfile,
  type TraitId,
} from './types.js';

/** Parent-facing Hero Score caption — locale-aware. */
export function heroLabelForScore(
  heroScore: number,
  totalCompleted: number,
  locale: AppLocale = readLocale()
): string {
  const vi = locale === 'vi';
  if (heroScore >= 80) {
    return vi
      ? 'Thói quen vững và tính cách đang lớn — giữ chuỗi ngày.'
      : 'Strong habits and growing character — keep the streak.';
  }
  if (heroScore >= 60) {
    return vi
      ? 'Tiến bộ vững — việc xuất hiện đều đang thành thói quen.'
      : 'Solid progress — showing up is becoming a habit.';
  }
  if (heroScore >= 40) {
    return vi
      ? 'Đang lấy đà — thêm vài chiến thắng sẽ nâng điểm này.'
      : 'Building momentum — a few more wins will lift this score.';
  }
  if (totalCompleted > 0) {
    return vi
      ? 'Những ngày đầu — duyệt thử Tuần Gương để làm sắc điểm hơn.'
      : 'Early days — approve Mirror Week trials to sharpen the score.';
  }
  return vi
    ? 'Mới bắt đầu — mỗi nhiệm vụ góp phần xây câu chuyện.'
    : 'Just getting started — every quest builds the story.';
}

export interface WeekBucket {
  /** Monday 00:00 local of that week */
  weekStartMs: number;
  label: string;
  completed: number;
  revoked: number;
  points: number;
}

export interface CategoryStat {
  category: string;
  completed: number;
  points: number;
}

export interface ChildProgressSnapshot {
  childId: string;
  totalCompleted: number;
  totalRevoked: number;
  totalPending: number;
  totalPoints: number;
  completionRate: number;
  /** 0..100 composite Hero Score */
  heroScore: number;
  heroLabel: string;
  weeks: WeekBucket[];
  categories: CategoryStat[];
  traitBars: Array<{
    traitId: TraitId;
    label: string;
    scorePct: number;
    confidencePct: number;
    trend: 'RISING' | 'STABLE' | 'FALLING';
  }>;
  strengths: TraitId[];
  growthAreas: TraitId[];
  firstActivityAt: number | null;
  daysActive: number;
}

function startOfWeekMs(ms: number): number {
  const d = new Date(ms);
  const day = (d.getDay() + 6) % 7; // Mon=0
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - day);
  return d.getTime();
}

function weekLabel(weekStartMs: number): string {
  const d = new Date(weekStartMs);
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function isDone(status: TaskExecution['status']): boolean {
  return status === 'APPROVED' || status === 'AUTO_APPROVED';
}

export function buildChildProgressSnapshot(input: {
  childId: string;
  executions: TaskExecution[];
  tasks: TaskDefinition[];
  profile: ChildCapabilityProfile | null;
  pointsBalance?: number;
  weekCount?: number;
  nowMs?: number;
}): ChildProgressSnapshot {
  const now = input.nowMs ?? Date.now();
  const weekCount = input.weekCount ?? 8;
  const mine = input.executions.filter((e) => e.childId === input.childId);
  const taskById = new Map(input.tasks.map((t) => [t.id, t]));

  let totalCompleted = 0;
  let totalRevoked = 0;
  let totalPending = 0;
  let totalPoints = 0;
  let firstActivityAt: number | null = null;
  const activeDays = new Set<string>();

  const thisWeekStart = startOfWeekMs(now);
  const weeks: WeekBucket[] = [];
  for (let i = weekCount - 1; i >= 0; i--) {
    const d = new Date(thisWeekStart);
    d.setDate(d.getDate() - i * 7);
    const weekStartMs = d.getTime();
    weeks.push({
      weekStartMs,
      label: weekLabel(weekStartMs),
      completed: 0,
      revoked: 0,
      points: 0,
    });
  }

  const categoryMap = new Map<string, CategoryStat>();

  for (const ex of mine) {
    if (
      ex.status !== 'APPROVED' &&
      ex.status !== 'AUTO_APPROVED' &&
      ex.status !== 'REVOKED' &&
      ex.status !== 'PENDING_APPROVAL'
    ) {
      continue;
    }
    if (!firstActivityAt || ex.completedAt < firstActivityAt) {
      firstActivityAt = ex.completedAt;
    }
    const dayKey = new Date(ex.completedAt).toDateString();
    activeDays.add(dayKey);

    if (isDone(ex.status)) {
      totalCompleted += 1;
      totalPoints += ex.pointsAwarded;
      const task = taskById.get(ex.taskId);
      const cat = task?.category ?? 'CUSTOM';
      const row = categoryMap.get(cat) ?? { category: cat, completed: 0, points: 0 };
      row.completed += 1;
      row.points += ex.pointsAwarded;
      categoryMap.set(cat, row);
    } else if (ex.status === 'REVOKED') {
      totalRevoked += 1;
    } else if (ex.status === 'PENDING_APPROVAL') {
      totalPending += 1;
    }

    const ws = startOfWeekMs(ex.completedAt);
    const bucket = weeks.find((w) => w.weekStartMs === ws);
    if (bucket) {
      if (isDone(ex.status)) {
        bucket.completed += 1;
        bucket.points += ex.pointsAwarded;
      } else if (ex.status === 'REVOKED') {
        bucket.revoked += 1;
      }
    }
  }

  const decided = totalCompleted + totalRevoked;
  const completionRate = decided > 0 ? totalCompleted / decided : 0;

  // PersonalityEngine keeps unknown traits at 0.5 (neutral for coaching). Progress UI
  // must not present that as a mid score / Hero Score before any quest evidence exists.
  const traitBars =
    input.profile?.traits.map((t) => {
      const confidencePct = Math.round(t.confidence * 100);
      const scorePct =
        confidencePct <= 0 ? 0 : Math.round(t.score * 100);
      return {
        traitId: t.traitId,
        label: TRAIT_LABELS[t.traitId],
        scorePct,
        confidencePct,
        trend: t.trend,
      };
    }) ??
    ALL_TRAITS.map((traitId) => ({
      traitId,
      label: TRAIT_LABELS[traitId],
      scorePct: 0,
      confidencePct: 0,
      trend: 'STABLE' as const,
    }));

  const hasTraitEvidence = traitBars.some((t) => t.confidencePct > 0);
  const meanTrait =
    traitBars.reduce((s, t) => s + t.scorePct, 0) / Math.max(1, traitBars.length) / 100;
  const confMean =
    traitBars.reduce((s, t) => s + t.confidencePct, 0) / Math.max(1, traitBars.length) / 100;
  const recentWeeks = weeks.slice(-4);
  const recentDone = recentWeeks.reduce((s, w) => s + w.completed, 0);
  const consistency =
    recentWeeks.length === 0
      ? 0
      : Math.min(1, recentDone / Math.max(4, recentWeeks.length * 2));

  // No completed quests and no trait evidence → Hero Score stays at 0 ("just getting started").
  const heroScore =
    totalCompleted === 0 && !hasTraitEvidence
      ? 0
      : Math.round(
          Math.max(
            0,
            Math.min(
              100,
              (0.5 * meanTrait +
                0.25 * completionRate +
                0.15 * consistency +
                0.1 * Math.min(1, confMean)) *
                100
            )
          )
        );

  const heroLabel = heroLabelForScore(heroScore, totalCompleted);

  // Lifetime pts on Progress track approved quest earnings. Prefer ledger only when it
  // can explain a higher balance after real completions (revokes / cycle / spend lag).
  // Never surface a stale ledger balance when nothing has been completed yet.
  const balance = input.pointsBalance;
  if (
    totalCompleted > 0 &&
    typeof balance === 'number' &&
    Number.isFinite(balance) &&
    balance > totalPoints
  ) {
    totalPoints = balance;
  }

  return {
    childId: input.childId,
    totalCompleted,
    totalRevoked,
    totalPending,
    totalPoints,
    completionRate,
    heroScore,
    heroLabel,
    weeks,
    categories: [...categoryMap.values()].sort((a, b) => b.completed - a.completed),
    traitBars,
    strengths: input.profile?.strengths ?? [],
    growthAreas: input.profile?.growthAreas ?? [],
    firstActivityAt,
    daysActive: activeDays.size,
  };
}
