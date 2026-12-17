import { describe, it, expect } from 'vitest';
import { buildMirrorWeekATasks, probeTaskId } from '../domain/coach/probeToTask.js';
import { getMirrorWeekAProbes } from '../domain/coach/batteries/mirrorWeekA.js';

describe('probeToTask', () => {
  it('builds one TaskDefinition per Mirror Week A probe for age bracket', () => {
    const probes = getMirrorWeekAProbes('EARLY_3_5');
    const tasks = buildMirrorWeekATasks({
      householdId: 'hh-1',
      childId: 'child-x',
      ageBracket: 'EARLY_3_5',
    });
    expect(tasks).toHaveLength(probes.length);
    expect(tasks.every((t) => t.assignedChildIds.includes('child-x'))).toBe(true);
    expect(tasks.every((t) => t.assessment?.battery === 'MIRROR_WEEK_A')).toBe(true);
    expect(tasks[0].id).toBe(probeTaskId('child-x', probes[0].probeId));
    expect(tasks[0].assessment?.checklist.length).toBeGreaterThan(0);
  });

  it('covers all three age brackets with 14 probes each', () => {
    for (const bracket of ['EARLY_3_5', 'PRIMARY_6_8', 'PRETEEN_9_12'] as const) {
      expect(getMirrorWeekAProbes(bracket).length).toBe(14);
    }
  });
});
