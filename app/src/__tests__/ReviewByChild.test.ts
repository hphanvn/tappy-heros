import { describe, expect, it } from 'vitest';
import { groupExecutionsByChild } from '../ui/components/AuditTab.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import type { TaskExecution } from '../domain/entities/ChoreTask.js';

function child(id: string, name: string): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh-1',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 0,
    createdAt: Date.now(),
  });
}

function ex(partial: Partial<TaskExecution> & Pick<TaskExecution, 'executionId' | 'childId'>): TaskExecution {
  return {
    taskId: 'q1',
    completedAt: Date.now(),
    pointsAwarded: 10,
    status: 'PENDING_APPROVAL',
    idempotencyKey: partial.executionId,
    ...partial,
  };
}

describe('groupExecutionsByChild', () => {
  it('groups pending taps under each kid in household order', () => {
    const leo = child('c-leo', 'Leo');
    const mia = child('c-mia', 'Mia');
    const groups = groupExecutionsByChild(
      [
        ex({ executionId: 'e-mia-1', childId: 'c-mia' }),
        ex({ executionId: 'e-leo-1', childId: 'c-leo' }),
        ex({ executionId: 'e-leo-2', childId: 'c-leo' }),
      ],
      [leo, mia]
    );
    expect(groups.map((g) => g.nickname)).toEqual(['Leo', 'Mia']);
    expect(groups[0]!.items.map((i) => i.executionId)).toEqual(['e-leo-1', 'e-leo-2']);
    expect(groups[1]!.items.map((i) => i.executionId)).toEqual(['e-mia-1']);
  });

  it('returns empty when nothing pending', () => {
    expect(groupExecutionsByChild([], [child('c1', 'A')])).toEqual([]);
  });
});
