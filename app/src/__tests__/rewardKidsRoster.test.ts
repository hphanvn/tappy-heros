import { describe, it, expect } from 'vitest';
import { ChildProfile, MAX_HOUSEHOLD_CHILDREN } from '../domain/entities/ChildProfile.js';
import {
  resolveRewardChildId,
  rewardKidsRoster,
} from '../domain/coach/rewardKidsRoster.js';

function kid(id: string, name: string): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 1,
    createdAt: 1,
  });
}

describe('rewardKidsRoster', () => {
  it('returns empty for empty input', () => {
    expect(rewardKidsRoster([])).toEqual([]);
  });

  it('caps at MAX_HOUSEHOLD_CHILDREN (4)', () => {
    const five = [1, 2, 3, 4, 5].map((n) => kid(`c${n}`, `Kid${n}`));
    const roster = rewardKidsRoster(five);
    expect(roster).toHaveLength(MAX_HOUSEHOLD_CHILDREN);
    expect(roster.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4']);
  });

  it('keeps order for 1–4 kids', () => {
    const three = [kid('a', 'A'), kid('b', 'B'), kid('c', 'C')];
    expect(rewardKidsRoster(three).map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('resolveRewardChildId', () => {
  const kids = [kid('a', 'A'), kid('b', 'B'), kid('c', 'C')];

  it('prefers URL requested id when present', () => {
    expect(resolveRewardChildId(kids, 'b', 'a')).toBe('b');
  });

  it('falls back to preferred then first', () => {
    expect(resolveRewardChildId(kids, 'missing', 'c')).toBe('c');
    expect(resolveRewardChildId(kids, null, null)).toBe('a');
    expect(resolveRewardChildId(kids, '', 'b')).toBe('b');
  });

  it('ignores preferred when that kid is not on the (capped) roster', () => {
    const four = [kid('a', 'A'), kid('b', 'B'), kid('c', 'C'), kid('d', 'D')];
    // 5th kid id must not win even if preferred / requested
    expect(resolveRewardChildId(four, 'e', 'e')).toBe('a');
    expect(resolveRewardChildId(four, null, 'e')).toBe('a');
  });

  it('returns empty when roster empty', () => {
    expect(resolveRewardChildId([], 'a', 'a')).toBe('');
  });
});

describe('rewardKidsRoster + resolve together (Rewards page contract)', () => {
  it('never resolves a 5th kid when household overshoots the cap', () => {
    const five = [1, 2, 3, 4, 5].map((n) => kid(`c${n}`, `Kid${n}`));
    const roster = rewardKidsRoster(five);
    expect(roster).toHaveLength(4);
    expect(resolveRewardChildId(roster, 'c5', 'c5')).toBe('c1');
    expect(resolveRewardChildId(roster, 'c4', 'c1')).toBe('c4');
  });
});
