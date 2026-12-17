import { describe, expect, it } from 'vitest';
import { upsertTaskDefinition } from '../domain/evolution/upsertTaskDefinition.js';
import type { TaskDefinition } from '../domain/entities/ChoreTask.js';
import { normalizeTaskDefinition } from '../domain/entities/ChoreTask.js';
import type { TaskEvolutionState } from '../domain/evolution/types.js';

function task(
  id: string,
  evolutionByChildId?: Record<string, TaskEvolutionState>
): TaskDefinition {
  return normalizeTaskDefinition({
    id,
    householdId: 'hh',
    category: 'CUSTOM',
    title: `Quest ${id}`,
    basePoints: 50,
    cooldownSeconds: 0,
    estimateDurationMinutes: 15,
    iconSlug: 'star',
    isActive: true,
    reminderTime: '08:00',
    repeatWeekdays: [1, 2, 3, 4, 5],
    assignedChildIds: ['leo', 'mia'],
    hasVoiceNote: false,
    evolutionByChildId,
  });
}

describe('upsertTaskDefinition', () => {
  it('appends a new quest', () => {
    const incoming = task('new');
    const { tasks, saved } = upsertTaskDefinition([], incoming);
    expect(tasks).toHaveLength(1);
    expect(saved.id).toBe('new');
  });

  it('merges evolution so a newer sibling look is not clobbered', () => {
    const existing = task('q1', {
      leo: {
        status: 'awaiting_approval',
        updatedAt: 300,
        previewDataUrl: 'data:image/png;base64,leo',
      },
      mia: { status: 'generating', updatedAt: 100 },
    });
    const staleEdit = task('q1', {
      mia: { status: 'generating', updatedAt: 50 },
    });
    const { saved } = upsertTaskDefinition([existing], staleEdit);
    expect(saved.evolutionByChildId?.leo?.previewDataUrl).toBe(
      'data:image/png;base64,leo'
    );
    expect(saved.evolutionByChildId?.mia?.updatedAt).toBe(100);
  });
});
