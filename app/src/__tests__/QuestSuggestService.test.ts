import { describe, it, expect } from 'vitest';
import {
  suggestQuestFromTitle,
  suggestQuestFromTitleRules,
} from '../domain/coach/QuestSuggestService.js';

describe('QuestSuggestService', () => {
  it('maps brush teeth to hygiene defaults', () => {
    const s = suggestQuestFromTitleRules('brush teeth');
    expect(s.category).toBe('HYGIENE');
    expect(s.basePoints).toBe(40);
    expect(s.estimateDurationMinutes).toBe(10);
    expect(s.reminderTime).toBe('07:30');
    expect(s.source).toBe('rules');
    expect(s.title).toBe('Brush teeth');
  });

  it('maps homework to academic', () => {
    const s = suggestQuestFromTitleRules('do homework');
    expect(s.category).toBe('ACADEMIC');
    expect(s.basePoints).toBe(60);
  });

  it('falls back to custom defaults', () => {
    const s = suggestQuestFromTitleRules('mystery chore xyz');
    expect(s.category).toBe('CUSTOM');
    expect(s.basePoints).toBe(50);
    expect(s.estimateDurationMinutes).toBe(15);
  });

  it('clamps points to maxPoints', () => {
    const s = suggestQuestFromTitleRules('brush teeth', 10);
    expect(s.basePoints).toBe(10);
  });

  it('async path returns rules without llm', async () => {
    const s = await suggestQuestFromTitle('make bed');
    expect(s.category).toBe('RESPONSIBILITY');
    expect(s.source).toBe('rules');
  });
});
