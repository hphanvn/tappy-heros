import { describe, expect, it } from 'vitest';
import { mergeEvolutionByChildId } from '../domain/evolution/mergeEvolution.js';
import type { TaskEvolutionState } from '../domain/evolution/types.js';

function evo(
  partial: Partial<TaskEvolutionState> & Pick<TaskEvolutionState, 'status' | 'updatedAt'>
): TaskEvolutionState {
  return {
    classId: 'WARRIOR',
    ...partial,
  };
}

describe('mergeEvolutionByChildId', () => {
  it('returns undefined when both maps are empty', () => {
    expect(mergeEvolutionByChildId(undefined, undefined)).toBeUndefined();
  });

  it('keeps the newer updatedAt when the same child appears in both maps', () => {
    const base = {
      leo: evo({ status: 'generating', updatedAt: 100 }),
    };
    const incoming = {
      leo: evo({ status: 'awaiting_approval', updatedAt: 200, previewDataUrl: 'data:x' }),
    };
    const merged = mergeEvolutionByChildId(base, incoming);
    expect(merged?.leo?.status).toBe('awaiting_approval');
    expect(merged?.leo?.previewDataUrl).toBe('data:x');
  });

  it('does not clobber a sibling look that only exists on the live map', () => {
    const base = {
      leo: evo({ status: 'awaiting_approval', updatedAt: 300 }),
      mia: evo({ status: 'generating', updatedAt: 100 }),
    };
    const incoming = {
      mia: evo({ status: 'generating', updatedAt: 50 }),
    };
    const merged = mergeEvolutionByChildId(base, incoming)!;
    expect(merged.leo?.status).toBe('awaiting_approval');
    expect(merged.mia?.updatedAt).toBe(100);
  });

  it('keeps local preview when newer companion snapshot stripped it', () => {
    const base = {
      leo: evo({
        status: 'awaiting_approval',
        updatedAt: 100,
        previewDataUrl: 'data:image/png;base64,local',
      }),
    };
    const incoming = {
      leo: evo({
        status: 'awaiting_approval',
        updatedAt: 200,
        classLabel: 'Wizard',
      }),
    };
    const merged = mergeEvolutionByChildId(base, incoming)!;
    expect(merged.leo?.updatedAt).toBe(200);
    expect(merged.leo?.classLabel).toBe('Wizard');
    expect(merged.leo?.previewDataUrl).toBe('data:image/png;base64,local');
  });
});
