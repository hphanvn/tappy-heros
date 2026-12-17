import { describe, expect, it } from 'vitest';
import {
  collectEvolutionInbox,
  countAwaitingEvolutionApproval,
  countGeneratingEvolution,
} from '../domain/evolution/evolutionInbox.js';
import type { TaskDefinition } from '../domain/entities/ChoreTask.js';

function task(
  id: string,
  title: string,
  assignees: string[],
  evo: TaskDefinition['evolutionByChildId']
): TaskDefinition {
  return {
    id,
    householdId: 'hh-1',
    title,
    category: 'RESPONSIBILITY',
    basePoints: 10,
    cooldownSeconds: 0,
    estimateDurationMinutes: 15,
    iconSlug: 'star',
    isActive: true,
    reminderTime: '08:00',
    repeatWeekdays: [1, 2, 3, 4, 5],
    assignedChildIds: assignees,
    hasVoiceNote: false,
    evolutionByChildId: evo,
  };
}

describe('evolutionInbox', () => {
  it('collects awaiting_approval ahead of generating', () => {
    const tasks = [
      task('q1', 'Clean room', ['c1'], {
        c1: {
          status: 'generating',
          updatedAt: 10,
        },
      }),
      task('q2', 'Brush teeth', ['c1', 'c2'], {
        c1: {
          status: 'awaiting_approval',
          classLabel: 'MAGE',
          congratsLine: 'Sparkle!',
          updatedAt: 5,
        },
        c2: {
          status: 'ready',
          updatedAt: 6,
        },
      }),
    ];
    const items = collectEvolutionInbox(tasks, ['c1', 'c2']);
    expect(items.map((i) => `${i.taskId}:${i.childId}:${i.status}`)).toEqual([
      'q2:c1:awaiting_approval',
      'q1:c1:generating',
    ]);
    expect(countAwaitingEvolutionApproval(tasks, ['c1', 'c2'])).toBe(1);
    expect(countGeneratingEvolution(tasks, ['c1', 'c2'])).toBe(1);
  });
});
