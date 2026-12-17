import { describe, it, expect } from 'vitest';
import {
  buildCapabilityProfile,
  scoreProbeOutcome,
  startLatencyScore,
} from '../domain/coach/PersonalityEngine.js';
import type { ProbeOutcomeInput } from '../domain/coach/types.js';
import { getMirrorWeekAProbes } from '../domain/coach/batteries/mirrorWeekA.js';

function baseOutcome(over: Partial<ProbeOutcomeInput> = {}): ProbeOutcomeInput {
  return {
    probeId: 'PROBE_INIT_P1',
    taskId: 't1',
    executionId: 'e1',
    completed: true,
    timedOut: false,
    revoked: false,
    startLatencySeconds: 30,
    checklistRatio: 1,
    windowMinutes: 8,
    primaryTrait: 'INITIATIVE',
    ageBracket: 'PRIMARY_6_8',
    ...over,
  };
}

describe('PersonalityEngine', () => {
  it('scores high when complete, fast start, full checklist', () => {
    const e = scoreProbeOutcome(baseOutcome());
    expect(e).toBeGreaterThan(0.9);
  });

  it('forces zero evidence on revoke', () => {
    expect(scoreProbeOutcome(baseOutcome({ revoked: true, completed: true }))).toBe(0);
  });

  it('maps start latency with age p50', () => {
    expect(startLatencyScore(30, 'PRIMARY_6_8', 8)).toBe(1);
    expect(startLatencyScore(8 * 60, 'PRIMARY_6_8', 8)).toBe(0);
  });

  it('builds profile with strengths and growth from Mirror Week probes', () => {
    const probes = getMirrorWeekAProbes('PRIMARY_6_8');
    const outcomes: ProbeOutcomeInput[] = probes.map((p, i) =>
      baseOutcome({
        probeId: p.probeId,
        executionId: `e-${i}`,
        primaryTrait: p.primaryTrait,
        secondaryTrait: p.secondaryTrait,
        windowMinutes: p.estimateDurationMinutes,
        startLatencySeconds: p.primaryTrait === 'INITIATIVE' ? 200 : 40,
        checklistRatio: p.primaryTrait === 'CARE' ? 1 : 0.4,
        completed: true,
        revoked: false,
      })
    );

    const profile = buildCapabilityProfile({
      childId: 'child-a',
      householdId: 'hh-1',
      ageBracket: 'PRIMARY_6_8',
      outcomes,
    });

    expect(profile.schemaVersion).toBe(1);
    expect(profile.traits).toHaveLength(7);
    expect(profile.batteryComplete).toBe(true);
    expect(profile.strengths.length + profile.growthAreas.length).toBeGreaterThan(0);
    const care = profile.traits.find((t) => t.traitId === 'CARE');
    const initiative = profile.traits.find((t) => t.traitId === 'INITIATIVE');
    expect(care!.score).toBeGreaterThan(initiative!.score);
  });
});
