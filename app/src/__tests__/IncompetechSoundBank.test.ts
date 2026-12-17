import { describe, expect, it } from 'vitest';
import { incompetechAttributionLine } from '../adapters/audio/incompetechSoundBank.js';
import manifest from '../../public/sounds/incompetech/manifest.json';

describe('Incompetech sound bank', () => {
  it('credits Kevin MacLeod / incompetech CC BY 4.0', () => {
    const line = incompetechAttributionLine();
    expect(line).toContain('Kevin MacLeod');
    expect(line).toContain('incompetech.com');
    expect(line).toContain('CC BY 4.0');
  });

  it('ships a cue manifest with CC BY source titles', () => {
    expect(Array.isArray(manifest)).toBe(true);
    expect(manifest.length).toBeGreaterThanOrEqual(17);
    for (const row of manifest) {
      expect(row.composer).toBe('Kevin MacLeod');
      expect(row.license).toBe('CC BY 4.0');
      expect(row.file).toMatch(/\.ogg$/);
      expect(row.sourceTitle.length).toBeGreaterThan(0);
    }
    const cues = new Set(manifest.map((r) => r.cue));
    expect(cues.has('skill_special')).toBe(true);
    expect(cues.has('dance_tune')).toBe(true);
    expect(cues.has('quest_success')).toBe(true);
  });
});
