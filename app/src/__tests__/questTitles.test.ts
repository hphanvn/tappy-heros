import { describe, expect, it } from 'vitest';
import {
  coachDraftsAlreadyOnChild,
  isDuplicateQuestTitle,
  normalizeQuestTitle,
  uniqueQuestTitle,
} from '../domain/entities/questTitles.js';

describe('questTitles', () => {
  const existing = [
    { id: '1', title: 'Brush Teeth' },
    { id: '2', title: 'Make bed' },
  ];

  it('normalizes whitespace and case', () => {
    expect(normalizeQuestTitle('  Brush   Teeth ')).toBe('brush teeth');
  });

  it('detects duplicates ignoring case', () => {
    expect(isDuplicateQuestTitle(existing, 'brush teeth')).toBe(true);
    expect(isDuplicateQuestTitle(existing, 'brush teeth', '1')).toBe(false);
    expect(isDuplicateQuestTitle(existing, 'Pack lunch')).toBe(false);
  });

  it('allocates unique titles with (n) suffix', () => {
    expect(uniqueQuestTitle('Brush Teeth', existing)).toBe('Brush Teeth (2)');
    expect(uniqueQuestTitle('Pack lunch', existing)).toBe('Pack lunch');
    expect(
      uniqueQuestTitle('Brush Teeth', [
        ...existing,
        { id: '3', title: 'Brush Teeth (2)' },
      ])
    ).toBe('Brush Teeth (3)');
  });

  it('coachDraftsAlreadyOnChild blocks re-adding the same suggested title', () => {
    expect(
      coachDraftsAlreadyOnChild(existing, [{ title: 'Brush teeth' }])
    ).toBe(true);
    expect(
      coachDraftsAlreadyOnChild(existing, [{ title: 'Pack lunch' }])
    ).toBe(false);
    expect(coachDraftsAlreadyOnChild(existing, [])).toBe(false);
    expect(
      coachDraftsAlreadyOnChild(existing, [
        { title: 'Brush Teeth' },
        { title: 'New chore' },
      ])
    ).toBe(false);
  });
});
