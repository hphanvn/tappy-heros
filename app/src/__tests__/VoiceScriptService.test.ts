import { describe, it, expect } from 'vitest';
import {
  polishHeroScript,
  polishHeroScriptRules,
} from '../domain/coach/VoiceScriptService.js';

describe('VoiceScriptService', () => {
  it('wraps rough text into encouragement', () => {
    const r = polishHeroScriptRules({
      roughText: 'Remember to floss too',
      questTitle: 'Brush teeth',
      childName: 'Sam',
      heroSlug: 'fire_dragon',
    });
    expect(r.source).toBe('rules');
    expect(r.script).toContain('Sam');
    expect(r.script).toContain('floss');
    expect(r.hubLine.length).toBeLessThanOrEqual(120);
  });

  it('builds default script without rough text', () => {
    const r = polishHeroScriptRules({
      questTitle: 'Tidy room',
      childName: 'Ava',
    });
    expect(r.script).toMatch(/Ava/);
    expect(r.script).toMatch(/Tidy room/i);
  });

  it('strips shame language to safe fallback', () => {
    const r = polishHeroScriptRules({
      roughText: 'Stop being lazy and stupid',
      questTitle: 'Homework',
      childName: 'Leo',
    });
    expect(r.script).not.toMatch(/lazy|stupid/i);
    expect(r.script).toContain('Leo');
  });

  it('async path returns rules without llm', async () => {
    const r = await polishHeroScript({
      questTitle: 'Feed pet',
      childName: 'Mia',
    });
    expect(r.source).toBe('rules');
    expect(r.script.length).toBeGreaterThan(10);
  });
});
