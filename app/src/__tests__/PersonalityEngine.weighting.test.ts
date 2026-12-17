import { describe, expect, it } from 'vitest';
import {
  buildCapabilityProfile,
  DEFAULT_LOOKBACK_DAYS,
  priorBlendWeight,
  PRIOR_WEIGHT_FLOOR,
  recencyWeight,
  traitPriorMean,
} from '../domain/coach/PersonalityEngine.js';
import type { ProbeOutcomeInput, TraitId } from '../domain/coach/types.js';

const NOW = Date.parse('2026-10-20T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function outcome(over: Partial<ProbeOutcomeInput> = {}): ProbeOutcomeInput {
  return {
    probeId: 'PROBE_FOCUS_P1',
    taskId: 't1',
    executionId: `e-${Math.random()}`,
    completed: true,
    timedOut: false,
    revoked: false,
    startLatencySeconds: 30,
    checklistRatio: 1,
    windowMinutes: 10,
    primaryTrait: 'FOCUS',
    ageBracket: 'PRIMARY_6_8',
    observedAt: NOW,
    ...over,
  };
}

function scoreOf(outcomes: ProbeOutcomeInput[], trait: TraitId, parentPriors?: string[]) {
  const p = buildCapabilityProfile({
    childId: 'c1',
    householdId: 'hh',
    ageBracket: 'PRIMARY_6_8',
    outcomes,
    parentPriors,
    nowMs: NOW,
  });
  return p.traits.find((t) => t.traitId === trait)!;
}

const strong = (daysAgo: number) =>
  outcome({ observedAt: NOW - daysAgo * DAY, checklistRatio: 1, completed: true });
const weak = (daysAgo: number) =>
  outcome({
    observedAt: NOW - daysAgo * DAY,
    checklistRatio: 0,
    completed: false,
    startLatencySeconds: 9999,
  });

describe('PersonalityEngine weighting (COACH-06)', () => {
  it('recency weight halves every 7 days and drops outside the lookback window', () => {
    expect(recencyWeight(NOW, NOW)).toBe(1);
    expect(recencyWeight(NOW - 7 * DAY, NOW)).toBeCloseTo(0.5);
    expect(recencyWeight(NOW - 14 * DAY, NOW)).toBeCloseTo(0.25);
    expect(recencyWeight(NOW - (DEFAULT_LOOKBACK_DAYS + 1) * DAY, NOW)).toBe(0);
    expect(recencyWeight(undefined, NOW)).toBe(1);
  });

  it('recent outcomes outweigh older ones (not an equal average)', () => {
    const recentStrong = scoreOf([strong(0), weak(12)], 'FOCUS').score;
    const recentWeak = scoreOf([weak(0), strong(12)], 'FOCUS').score;
    expect(recentStrong).toBeGreaterThan(recentWeak);
    expect(recentStrong).toBeGreaterThan(0.5);
    expect(recentWeak).toBeLessThan(0.5);
  });

  it('ignores outcomes older than the lookback window', () => {
    const t = scoreOf([weak(DEFAULT_LOOKBACK_DAYS + 3)], 'FOCUS');
    expect(t.score).toBe(0.5);
    expect(t.evidence).toHaveLength(0);
  });

  it('parent priors set the starting point and fade as evidence grows', () => {
    expect(traitPriorMean('COURAGE', ['SHY_NEW'])).toBeLessThan(0.5);
    expect(traitPriorMean('CARE', ['LOVES_CARE'])).toBeGreaterThan(0.5);
    expect(traitPriorMean('FOCUS', [])).toBe(0.5);

    const courage = (n: number) =>
      scoreOf(
        Array.from({ length: n }, () =>
          outcome({ primaryTrait: 'COURAGE', probeId: 'PROBE_COUR_P1' })
        ),
        'COURAGE',
        ['SHY_NEW']
      ).score;
    const noEvidence = courage(0);
    expect(noEvidence).toBeCloseTo(traitPriorMean('COURAGE', ['SHY_NEW']));
    const few = courage(2);
    const many = courage(20);
    expect(few).toBeGreaterThan(noEvidence);
    expect(many).toBeGreaterThan(few);

    expect(priorBlendWeight(0)).toBe(1);
    expect(priorBlendWeight(2)).toBeGreaterThan(priorBlendWeight(10));
    expect(priorBlendWeight(1000)).toBe(PRIOR_WEIGHT_FLOOR);
  });

  it('priors change scores, not just echo back on the profile', () => {
    const withPrior = scoreOf([strong(0)], 'FOCUS', ['SCREEN_PULL']).score;
    const without = scoreOf([strong(0)], 'FOCUS').score;
    expect(withPrior).toBeLessThan(without);
  });

  it('battery evidence dominates life-quest evidence (0.65 vs 0.25)', () => {
    const batteryStrong = [
      outcome({ battery: 'MIRROR_WEEK_A', checklistRatio: 1 }),
      outcome({ battery: 'LIFE', checklistRatio: 0, completed: false, startLatencySeconds: 9999 }),
    ];
    const lifeStrong = [
      outcome({ battery: 'MIRROR_WEEK_A', checklistRatio: 0, completed: false, startLatencySeconds: 9999 }),
      outcome({ battery: 'LIFE', checklistRatio: 1 }),
    ];
    expect(scoreOf(batteryStrong, 'FOCUS').score).toBeGreaterThan(
      scoreOf(lifeStrong, 'FOCUS').score
    );
  });

  it('life quests do not count toward battery completion', () => {
    const p = buildCapabilityProfile({
      childId: 'c1',
      householdId: 'hh',
      ageBracket: 'PRIMARY_6_8',
      nowMs: NOW,
      outcomes: Array.from({ length: 12 }, (_, i) =>
        outcome({ battery: 'LIFE', probeId: `COACH_${i}` })
      ),
    });
    expect(p.batteryComplete).toBe(false);
    expect(p.lookbackDays).toBe(DEFAULT_LOOKBACK_DAYS);
  });
});
