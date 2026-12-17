/**
 * Rules-based personality scoring from battery probe outcomes (+ optional life data later).
 * @see docs/tech-design/ai-hero-coach-personality-quest-battery.md §5
 */

import type { AgeBracket } from '../entities/ChildProfile.js';
import {
  ALL_TRAITS,
  TRAIT_LABELS,
  type ChildCapabilityProfile,
  type EvidenceItem,
  type ProbeOutcomeInput,
  type TraitId,
  type TraitScore,
} from './types.js';

export const FEATURE_EXTRACTOR_VERSION = 'battery-v1';

/** Age-bracket start-latency p50 targets (seconds) for Initiative scoring. */
const LATENCY_P50_SECONDS: Record<AgeBracket, number> = {
  EARLY_3_5: 120,
  PRIMARY_6_8: 90,
  PRETEEN_9_12: 60,
};

const CONFIDENCE_N0 = 4;
const STRENGTH_MIN = 0.65;
const GROWTH_MAX = 0.45;
const MIN_N_TO_SHOW = 2;

export function startLatencyScore(
  latencySeconds: number | null,
  ageBracket: AgeBracket,
  windowMinutes: number
): number {
  if (latencySeconds == null || !Number.isFinite(latencySeconds) || latencySeconds < 0) {
    return 0.5; // unknown → neutral
  }
  const p50 = LATENCY_P50_SECONDS[ageBracket];
  const windowSec = Math.max(60, windowMinutes * 60);
  if (latencySeconds <= p50) return 1;
  if (latencySeconds >= windowSec) return 0;
  const t = (latencySeconds - p50) / (windowSec - p50);
  return Math.max(0, Math.min(1, 1 - t));
}

/**
 * Per-probe evidence e ∈ [0,1]
 * e = 0.40*hub + 0.25*latency + 0.35*checklist
 */
export function scoreProbeOutcome(input: ProbeOutcomeInput): number {
  if (input.revoked) {
    return 0;
  }
  const hub = input.completed ? 1 : input.timedOut ? 0.3 : 0;
  const latency = startLatencyScore(
    input.startLatencySeconds,
    input.ageBracket,
    input.windowMinutes
  );
  const checklist = Math.max(0, Math.min(1, input.checklistRatio));
  return 0.4 * hub + 0.25 * latency + 0.35 * checklist;
}

function confidenceFromN(n: number): number {
  return 1 - Math.exp(-n / CONFIDENCE_N0);
}

/** Default evidence lookback (architecture §3.3 feature window W). */
export const DEFAULT_LOOKBACK_DAYS = 21;
/** Evidence half-life — one bad Monday fades instead of rewriting identity. */
export const RECENCY_HALF_LIFE_DAYS = 7;
/** Architecture §3.3: trait ≈ 0.65·battery + 0.25·life + 0.10·priors. */
export const BATTERY_EVIDENCE_WEIGHT = 0.65;
export const LIFE_EVIDENCE_WEIGHT = 0.25;
export const PRIOR_WEIGHT_FLOOR = 0.1;
/** Pseudo-observations behind the prior: weight = k / (k + n_eff), floored at 0.10. */
const PRIOR_PSEUDO_COUNT = 2;
const SECONDARY_TRAIT_WEIGHT = 0.7;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Parent-declared prior tags → per-trait prior means (0.5 = age-bracket neutral). */
export const PARENT_PRIOR_TRAIT_BIAS: Record<string, Partial<Record<TraitId, number>>> = {
  MORNING_HARD: { INITIATIVE: 0.35, CONSISTENCY: 0.4 },
  LOVES_CARE: { CARE: 0.7 },
  SCREEN_PULL: { FOCUS: 0.38 },
  SHY_NEW: { COURAGE: 0.35 },
};

export function traitPriorMean(traitId: TraitId, parentPriors: string[] | undefined): number {
  const values: number[] = [];
  for (const code of parentPriors ?? []) {
    const v = PARENT_PRIOR_TRAIT_BIAS[code]?.[traitId];
    if (typeof v === 'number') values.push(v);
  }
  if (values.length === 0) return 0.5;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Exponential recency weight for an outcome age; 0 outside the lookback window. */
export function recencyWeight(
  observedAt: number | undefined,
  nowMs: number,
  lookbackDays: number = DEFAULT_LOOKBACK_DAYS
): number {
  if (typeof observedAt !== 'number' || !Number.isFinite(observedAt)) return 1;
  const ageDays = Math.max(0, (nowMs - observedAt) / DAY_MS);
  if (ageDays > lookbackDays) return 0;
  return Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS);
}

/** Weight the parent/age prior keeps given effective evidence count. */
export function priorBlendWeight(effectiveN: number): number {
  if (!(effectiveN > 0)) return 1;
  return Math.max(PRIOR_WEIGHT_FLOOR, PRIOR_PSEUDO_COUNT / (PRIOR_PSEUDO_COUNT + effectiveN));
}

export interface BuildProfileInput {
  childId: string;
  householdId: string;
  ageBracket: AgeBracket;
  parentPriors?: string[];
  outcomes: ProbeOutcomeInput[];
  nowMs?: number;
  lookbackDays?: number;
}

interface TraitObservation {
  value: number;
  /** recency × role weight */
  weight: number;
  /** recency only — confidence counts observations, not role */
  recency: number;
  life: boolean;
}

function weightedMean(obs: TraitObservation[]): number | null {
  let wSum = 0;
  let vSum = 0;
  for (const o of obs) {
    wSum += o.weight;
    vSum += o.weight * o.value;
  }
  return wSum > 0 ? vSum / wSum : null;
}

export function buildCapabilityProfile(input: BuildProfileInput): ChildCapabilityProfile {
  const now = input.nowMs ?? Date.now();
  const lookbackDays = input.lookbackDays ?? DEFAULT_LOOKBACK_DAYS;
  const byTrait = new Map<TraitId, { obs: TraitObservation[]; evidence: EvidenceItem[] }>();

  for (const trait of ALL_TRAITS) {
    byTrait.set(trait, { obs: [], evidence: [] });
  }

  const inWindow = input.outcomes.filter(
    (o) => recencyWeight(o.observedAt, now, lookbackDays) > 0
  );

  for (const outcome of inWindow) {
    const recency = recencyWeight(outcome.observedAt, now, lookbackDays);
    const life = outcome.battery === 'LIFE';
    const e = scoreProbeOutcome(outcome);
    const traits: TraitId[] = [outcome.primaryTrait];
    if (outcome.secondaryTrait) traits.push(outcome.secondaryTrait);

    // Truth / responsibility revoke: damp initiative slightly
    if (outcome.revoked && outcome.primaryTrait === 'RESPONSIBILITY') {
      const init = byTrait.get('INITIATIVE');
      if (init) {
        init.obs.push({ value: 0.4, weight: recency, recency, life });
        init.evidence.push({
          kind: 'REVOKE',
          summary: 'Claim did not match spot-check — practice owning the job',
          weight: 0.1,
          refs: [outcome.executionId],
        });
      }
    }

    for (const traitId of traits) {
      const bucket = byTrait.get(traitId);
      if (!bucket) continue;
      const role = traitId === outcome.primaryTrait ? 1 : SECONDARY_TRAIT_WEIGHT;
      bucket.obs.push({ value: e, weight: recency * role, recency, life });
      bucket.evidence.push({
        kind: life ? 'COMPLETION' : 'BATTERY_PROBE',
        summary: `${TRAIT_LABELS[traitId]} ${life ? 'quest' : 'trial'}: ${Math.round(e * 100)}%`,
        weight: recency * role,
        refs: [outcome.probeId, outcome.executionId],
      });
    }
  }

  const traits: TraitScore[] = ALL_TRAITS.map((traitId) => {
    const bucket = byTrait.get(traitId)!;
    const battery = weightedMean(bucket.obs.filter((o) => !o.life));
    const lifeMean = weightedMean(bucket.obs.filter((o) => o.life));
    let evidenceScore: number | null;
    if (battery != null && lifeMean != null) {
      evidenceScore =
        (BATTERY_EVIDENCE_WEIGHT * battery + LIFE_EVIDENCE_WEIGHT * lifeMean) /
        (BATTERY_EVIDENCE_WEIGHT + LIFE_EVIDENCE_WEIGHT);
    } else {
      evidenceScore = battery ?? lifeMean;
    }
    const effectiveN = bucket.obs.reduce((a, o) => a + o.recency, 0);
    const prior = traitPriorMean(traitId, input.parentPriors);
    const wPrior = priorBlendWeight(effectiveN);
    const score =
      evidenceScore == null ? prior : wPrior * prior + (1 - wPrior) * evidenceScore;
    const confidence =
      bucket.obs.length < MIN_N_TO_SHOW
        ? Math.min(0.35, confidenceFromN(effectiveN))
        : confidenceFromN(effectiveN);
    return {
      traitId,
      score: Math.max(0, Math.min(1, score)),
      confidence,
      evidence: bucket.evidence.slice(-6),
      trend: 'STABLE',
      updatedAt: now,
    };
  });

  const visible = traits.filter((t) => t.evidence.length >= MIN_N_TO_SHOW || t.confidence >= 0.5);
  const strengths = visible
    .filter((t) => t.score >= STRENGTH_MIN && t.confidence >= 0.5)
    .sort((a, b) => b.score - a.score)
    .map((t) => t.traitId);
  const growthAreas = visible
    .filter((t) => t.score <= GROWTH_MAX && t.confidence >= 0.5)
    .sort((a, b) => a.score - b.score)
    .map((t) => t.traitId);

  const batteryProbeCount = new Set(
    input.outcomes.filter((o) => o.battery !== 'LIFE').map((o) => o.probeId)
  ).size;
  const batteryComplete = batteryProbeCount >= 10;

  return {
    schemaVersion: 1,
    childId: input.childId,
    householdId: input.householdId,
    ageBracket: input.ageBracket,
    lookbackDays,
    traits,
    strengths,
    growthAreas,
    parentPriors: input.parentPriors ?? [],
    batteryComplete,
    modelMeta: {
      featureExtractorVersion: FEATURE_EXTRACTOR_VERSION,
      inferenceMode: 'RULES',
    },
    updatedAt: now,
  };
}
