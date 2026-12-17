import { describe, it, expect } from 'vitest';
import { ageBracketLabel, formatBandUidShort } from '../lib/bandDisplay.js';

describe('bandDisplay helpers', () => {
  it('shortens long band UIDs for list chips', () => {
    expect(formatBandUidShort('04A1B2C3D4E5F6')).toBe('04A1…E5F6');
  });

  it('leaves short UIDs intact', () => {
    expect(formatBandUidShort('50CA845C')).toBe('50CA845C');
  });

  it('labels age brackets for the parent UI', () => {
    expect(ageBracketLabel('EARLY_3_5')).toBe('3–5');
    expect(ageBracketLabel('PRIMARY_6_8')).toBe('6–8');
    expect(ageBracketLabel('PRETEEN_9_12')).toBe('9–12');
  });
});
