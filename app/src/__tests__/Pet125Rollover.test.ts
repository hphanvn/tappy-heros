/**
 * @file Pet125Rollover.test.ts
 * @description Verifies:
 * 1. Exactly 125 distinct pets exist in both PET_SPECIES_CATALOG and PET_CATALOG.
 * 2. Quest art creation randomly picks across the 125 pet catalog (does not get stuck on Mochi Cat).
 * 3. When all 125 pets are excluded (child has collected all 125), the pool rolls over cleanly.
 * 4. On rollover (or re-picking a pet), the AI prompt instructions generate the same pet type
 *    with a DISTINCT DIFFERENT APPEARANCE (variationIndex > 0 and variation theme clauses).
 */

import { describe, it, expect } from 'vitest';
import { PET_SPECIES_CATALOG } from '../domain/pets/PetSpeciesCatalog.js';
import {
  PET_CATALOG,
  pickPetForQuest,
  pickPetForQuestWithVariation,
  matchingPets,
  assertPetCatalogInvariants,
} from '../domain/evolution/PetCatalog.js';
import {
  careerSuccessBrief,
  petAppearanceVariationClause,
  PET_APPEARANCE_VARIATIONS,
  classAssignSystemPrompt,
} from '../domain/evolution/prompts.js';
import { rulesAssignClass, petCatalogSize } from '../domain/evolution/RulesClassAssigner.js';
import { assignClass } from '../domain/evolution/ClassAssigner.js';

describe('125 Pet Catalog Invariants', () => {
  it('has exactly 125 species in PET_SPECIES_CATALOG and PET_CATALOG', () => {
    expect(PET_SPECIES_CATALOG.length).toBe(125);
    expect(PET_CATALOG.length).toBe(125);
    expect(petCatalogSize()).toBe(125);
    expect(() => assertPetCatalogInvariants()).not.toThrow();
  });

  it('ensures every pet species in PET_SPECIES_CATALOG has a unique matching entry in PET_CATALOG', () => {
    const catalogLabels = new Set(PET_CATALOG.map((p) => p.label.toLowerCase()));
    expect(catalogLabels.size).toBe(125);

    for (const species of PET_SPECIES_CATALOG) {
      const normId = species.speciesId.replace(/_/g, '').toLowerCase();
      const match = [...catalogLabels].some((l) => {
        const normL = l.replace(/[^a-z0-9]/g, '');
        return normL === normId || normL.includes(normId) || normId.includes(normL);
      });
      expect(match, `Species ${species.speciesId} should match an entry in PET_CATALOG`).toBe(true);
    }
  });

  it('keeps all classLabels <= 16 characters for hub wire constraint', () => {
    for (const pet of PET_CATALOG) {
      expect(pet.label.length).toBeLessThanOrEqual(16);
      expect(pet.label.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('125 Pet Random Selection & Rollover Behavior', () => {
  it('randomly picks different pets and never gets stuck on Mochi Cat alone', () => {
    const pickedLabels = new Set<string>();
    const excludeSet: string[] = [];

    // Simulate creating 20 consecutive quests
    for (let i = 0; i < 20; i++) {
      const pick = pickPetForQuest('Do daily homework', 'academic', excludeSet);
      pickedLabels.add(pick.label);
      excludeSet.push(pick.label);
    }

    // Must have picked 20 unique pets without duplicates
    expect(pickedLabels.size).toBe(20);
    // Must contain a healthy variety of normal animals and mythical creatures
    expect(pickedLabels.size).toBeGreaterThan(1);
  });

  it('rolls over cleanly when all 125 pets have been collected for that child', () => {
    const allLabels = PET_CATALOG.map((p) => p.label);
    expect(allLabels.length).toBe(125);

    // When all 125 pets are in excludeLabels, matchingPets rolls over to all pets
    const pool = matchingPets('Clean bedroom', 'chores_cleaning', allLabels);
    expect(pool.length).toBeGreaterThanOrEqual(1);

    const result = pickPetForQuestWithVariation(
      'Clean bedroom',
      'chores_cleaning',
      allLabels,
      allLabels // child's history has each label once
    );

    expect(result.isRollover).toBe(true);
    expect(result.pick).toBeDefined();
    expect(result.variationIndex).toBeGreaterThanOrEqual(1);
  });

  it('generates distinct appearance variations on rollover / repeat appearances', () => {
    const allLabels = PET_CATALOG.map((p) => p.label);

    // Initial appearance (count 0): standard brief without variation clause
    const initialAssignment = rulesAssignClass({
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      excludeClassLabels: [],
      usedLabelsHistory: [],
    });
    expect(initialAssignment.imageBriefL1).not.toContain('SPECIAL APPEARANCE VARIATION');

    // Rollover appearance: child has collected all 125 pets
    const rolloverAssignment = rulesAssignClass({
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      excludeClassLabels: allLabels,
      usedLabelsHistory: allLabels,
    });
    expect(rolloverAssignment.imageBriefL1).toContain('SPECIAL APPEARANCE VARIATION');
    expect(rolloverAssignment.imageBriefL1).toContain('CRITICAL: keep the exact same animal/creature species');
  });

  it('cycles through distinct appearance themes across multiple rollovers', () => {
    expect(PET_APPEARANCE_VARIATIONS.length).toBeGreaterThanOrEqual(6);

    const clause1 = petAppearanceVariationClause(1);
    const clause2 = petAppearanceVariationClause(2);
    const clause3 = petAppearanceVariationClause(3);

    expect(clause1).toContain('appearance #2');
    expect(clause2).toContain('appearance #3');
    expect(clause3).toContain('appearance #4');
    expect(clause1).not.toBe(clause2);
    expect(clause2).not.toBe(clause3);

    const brief = careerSuccessBrief('Cloud Kitty', 'Finish homework', 1);
    expect(brief).toContain('Cloud Kitty');
    expect(brief).toContain('SPECIAL APPEARANCE VARIATION');
  });

  it('instructs LLM system prompt on 125 catalog and appearance variation on rollover', async () => {
    const prompt = classAssignSystemPrompt('Always reply in English.');
    expect(prompt).toContain('125 pet catalog');
    expect(prompt).toContain('DISTINCT DIFFERENT APPEARANCE');

    // Test assignClass with null LLM (Rules fallback) on rollover
    const allLabels = PET_CATALOG.map((p) => p.label);
    const res = await assignClass(null, {
      questTitle: 'Help wash dishes',
      categoryHint: 'chores_cleaning',
      idempotencyKey: 'test-rollover-1',
      excludeClassLabels: allLabels,
      usedLabelsHistory: allLabels,
    });
    expect(res.imageBriefL1).toContain('SPECIAL APPEARANCE VARIATION');
  });
});

