import { describe, it, expect } from 'vitest';
import {
  collapseDuplicateChildNicknames,
  isDuplicateChildNickname,
  normalizeChildNickname,
  preferChildForDuplicateNickname,
} from '../domain/entities/childNicknames.js';

describe('childNicknames', () => {
  it('normalizes trim, case, and interior whitespace', () => {
    expect(normalizeChildNickname('  Leo   Ming ')).toBe('leo ming');
  });

  it('detects case-insensitive duplicate nicknames', () => {
    const existing = [
      { id: '1', localNickname: 'Leo' },
      { id: '2', localNickname: 'Mia' },
    ];
    expect(isDuplicateChildNickname(existing, 'leo')).toBe(true);
    expect(isDuplicateChildNickname(existing, '  LEO  ')).toBe(true);
    expect(isDuplicateChildNickname(existing, 'Sam')).toBe(false);
  });

  it('allows keeping the same nickname when editing that child', () => {
    const existing = [{ id: '1', localNickname: 'Leo' }];
    expect(isDuplicateChildNickname(existing, 'Leo', '1')).toBe(false);
    expect(isDuplicateChildNickname(existing, 'Leo', 'other')).toBe(true);
  });

  it('prefers the banded profile when collapsing twins', () => {
    const bare = { id: 'a', localNickname: 'stephen' };
    const banded = { id: 'b', localNickname: 'Stephen', questBandUid: 'UID1' };
    expect(preferChildForDuplicateNickname(bare, banded).id).toBe('b');
    expect(preferChildForDuplicateNickname(banded, bare).id).toBe('b');
  });

  it('collapses duplicate nicknames to one child for hub sync', () => {
    const kids = [
      { id: 'a', localNickname: 'stephen' },
      { id: 'b', localNickname: 'Stephen ', questBandUid: 'UID1' },
      { id: 'c', localNickname: 'Mia' },
    ];
    const collapsed = collapseDuplicateChildNicknames(kids);
    expect(collapsed).toHaveLength(2);
    expect(collapsed.map((k) => k.id).sort()).toEqual(['b', 'c']);
  });
});
