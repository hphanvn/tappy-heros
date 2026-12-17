import { describe, expect, it } from 'vitest';
import {
  petSkillIntro,
  findPetByLabel,
} from '../domain/evolution/PetCatalog.js';

describe('pet catalog skill intro', () => {
  it('resolves Magic Bunny with a short pet skill motif', () => {
    expect(findPetByLabel('Magic Bunny')?.label).toBe('Magic Bunny');
    expect(petSkillIntro('Magic Bunny')).toMatch(/wand|cape|star/i);
  });

  it('is case-insensitive and ignores unknown labels', () => {
    expect(petSkillIntro('magic bunny')).toBeTruthy();
    expect(petSkillIntro('Custom')).toBeUndefined();
    expect(petSkillIntro(undefined)).toBeUndefined();
  });
});

