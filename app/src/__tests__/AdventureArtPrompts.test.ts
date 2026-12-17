import { describe, it, expect } from 'vitest';
import {
  ADVENTURE_ART_PROMPT_PACK_ID,
  CLASS_ASSIGN_SYSTEM_PROMPT,
  assignmentFromParentPrompt,
  assignmentFromSeedOutfitVariation,
  buildGeminiImagePrompt,
  buildMuseImagePrompt,
  careerSuccessBrief,
  dailyOutfitVariationBrief,
  hasParentCharacterPrompt,
  parentDirectedImageBrief,
} from '../domain/evolution/prompts.js';

describe('Adventure Art prompts source file', () => {
  it('exports an editable class-assign system prompt', () => {
    expect(CLASS_ASSIGN_SYSTEM_PROMPT).toMatch(/RANDOM CUTE 2\.5D PET COMPANION/i);
    expect(CLASS_ASSIGN_SYSTEM_PROMPT).toMatch(/WARRIOR\|MAGE\|ALCHEMIST/);
    expect(ADVENTURE_ART_PROMPT_PACK_ID).toBeTruthy();
  });

  it('builds pet celebration briefs', () => {
    const brief = careerSuccessBrief('Starlight Owl', 'Do homework');
    expect(brief).toMatch(/Starlight Owl/);
    expect(brief).toMatch(/2\.5D cute pet/i);
    expect(brief).toMatch(/character-only|cutout/i);
    expect(brief).toMatch(/no scenery/i);
    expect(brief.length).toBeLessThanOrEqual(600);
  });

  it('builds parent-directed assignment from freeform prompt', () => {
    expect(hasParentCharacterPrompt('ab')).toBe(false);
    expect(hasParentCharacterPrompt('baby dragon')).toBe(true);
    const a = assignmentFromParentPrompt({
      parentPrompt: 'a cute baby dragon with sparkly wings',
      questTitle: 'Make bed',
    });
    expect(a.classLabel).toBe('Custom');
    expect(a.imageBriefGeared).toMatch(/baby dragon/i);
    expect(a.imageBriefGeared).toMatch(/2\.5D cute pet/i);
    expect(a.promptPackId).toBe(ADVENTURE_ART_PROMPT_PACK_ID);
  });

  it('strips vendor weight syntax from parent briefs', () => {
    const brief = parentDirectedImageBrief('hero --v 6 ::2 chef panda', 'Cook');
    expect(brief).not.toMatch(/--v/);
    expect(brief).toMatch(/chef panda/i);
  });

  it('wraps Gemini prompts with 2.5D comic/anime style + magenta key', () => {
    const pet = buildGeminiImagePrompt('Starlight Owl', 'tappy_25d_v1');
    expect(pet).toMatch(/2\.5D/i);
    expect(pet).toMatch(/cute pet companion/i);
    expect(pet).toMatch(/not photorealistic/i);
    expect(pet).toMatch(/#FF00FF/);
    expect(pet).toMatch(/magenta/i);
    expect(pet).toMatch(/cutout/i);
    expect(pet).toMatch(/^Solid #FF00FF/);
    const face = buildGeminiImagePrompt('young scientist', 'tappy_25d_v1', {
      hasFace: true,
    });
    expect(face).toMatch(/SAME CHILD/i);
    expect(face).toMatch(/comic\/anime/i);
    expect(face).toMatch(/not photorealistic/i);
    expect(face).toMatch(/#FF00FF/);
    const muse = buildMuseImagePrompt('cute otter --ar 1:1', 'tappy_25d_v1');
    expect(muse).not.toMatch(/--ar/);
    expect(muse).toContain('tappy_25d_v1');
    expect(muse).toMatch(/#FF00FF/);
    expect(muse).toMatch(/cutout/i);
  });

  it('builds daily outfit / skill variation from the seed plate (same pet)', () => {
    const brief = dailyOutfitVariationBrief('Bubble Otter', 'Brush teeth');
    expect(brief).toMatch(/SAME character/i);
    expect(brief).toMatch(/outfit|gear|costume/i);
    expect(brief).toMatch(/do NOT invent a different/i);
    const briefSpecial = dailyOutfitVariationBrief('Bubble Otter', 'Brush teeth', 3);
    expect(briefSpecial).toMatch(/SPECIAL UNIQUE SKILL/i);
    const a = assignmentFromSeedOutfitVariation({
      classId: 'ALCHEMIST',
      classLabel: 'Bubble Otter',
      questTitle: 'Brush teeth',
    });
    expect(a.classLabel).toBe('Bubble Otter');
    expect(a.classId).toBe('ALCHEMIST');
    expect(a.assigner).toBe('RULES');
    const gem = buildGeminiImagePrompt(a.imageBriefGeared, 'tappy_25d_v1', {
      hasReferencePlate: true,
    });
    expect(gem).toMatch(/attached character illustration/i);
    expect(gem).toMatch(/outfit|gear|costume/i);
  });
});
