import { describe, it, expect } from 'vitest';
import {
  rulesAssignClass,
  petCatalogSize,
} from '../domain/evolution/RulesClassAssigner.js';
import {
  assertPetCatalogInvariants,
  matchingPets,
  pickPetForQuest,
  PET_CATALOG,
} from '../domain/evolution/PetCatalog.js';

describe('pet catalog', () => {
  it('has at least 100 unique short labels', () => {
    expect(petCatalogSize()).toBeGreaterThanOrEqual(100);
    expect(() => assertPetCatalogInvariants()).not.toThrow();
  });
});

describe('rulesAssignClass pet rewards', () => {
  it('picks an on-theme hygiene pet for brush teeth', () => {
    const pool = matchingPets('Brush teeth', 'hygiene');
    expect(pool.length).toBeGreaterThan(0);
    const a = rulesAssignClass({
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      random: () => 0,
    });
    expect(pool.map((c) => c.label)).toContain(a.classLabel);
    expect(a.imageBriefL1).toMatch(/cutout/i);
    expect(a.imageBriefL1).toMatch(new RegExp(a.classLabel, 'i'));
    expect(a.congratsLine).toMatch(new RegExp(a.classLabel, 'i'));
  });

  it('picks an on-theme cleaning pet for tidy room', () => {
    const pool = matchingPets('Clean the playroom', 'chores_cleaning');
    expect(pool.length).toBeGreaterThan(0);
    const a = rulesAssignClass({
      questTitle: 'Clean the playroom',
      categoryHint: 'chores_cleaning',
      random: () => 0,
    });
    expect(pool.map((c) => c.label)).toContain(a.classLabel);
  });

  it('picks an on-theme academic pet for homework', () => {
    const pool = matchingPets('Do math homework', 'academic');
    expect(pool.length).toBeGreaterThan(0);
    const a = rulesAssignClass({
      questTitle: 'Do math homework',
      categoryHint: 'academic',
      random: () => 0,
    });
    expect(pool.map((c) => c.label)).toContain(a.classLabel);
  });

  it('picks an on-theme reading pet', () => {
    const pool = matchingPets('Read a storybook', 'reading');
    expect(pool.length).toBeGreaterThan(0);
    const a = rulesAssignClass({
      questTitle: 'Read a storybook',
      categoryHint: 'reading',
      random: () => 0,
    });
    expect(pool.map((c) => c.label)).toContain(a.classLabel);
  });

  it('never uses grimy RPG titles as class_label', () => {
    for (const title of ['Clean room', 'Brush teeth', 'Make bed', 'Feed the dog']) {
      const a = rulesAssignClass({ questTitle: title, categoryHint: 'custom' });
      expect(a.classLabel).not.toMatch(/warrior|mage|alchemist|hatchling/i);
    }
  });

  it('randomly varies within the matching pool', () => {
    const labels = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const a = rulesAssignClass({
        questTitle: 'Brush teeth',
        categoryHint: 'hygiene',
        random: () => (i % 10) / 10,
      });
      labels.add(a.classLabel);
    }
    expect(labels.size).toBeGreaterThan(1);
  });

  it('does not repeat excluded class labels when alternatives exist', () => {
    const pool = matchingPets('Brush teeth', 'hygiene');
    expect(pool.length).toBeGreaterThan(1);
    const first = pool[0]!.label;
    const a = rulesAssignClass({
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      excludeClassLabels: [first],
      random: () => 0,
    });
    expect(a.classLabel.toLowerCase()).not.toBe(first.toLowerCase());
  });

  it('pickPetForQuest skips every previously used label', () => {
    const used: string[] = [];
    const seen = new Set<string>();
    // Exhaust on-theme pool then keep going into broader unused pets.
    for (let i = 0; i < 30; i++) {
      const pick = pickPetForQuest(
        'Brush teeth',
        'hygiene',
        used,
        () => 0
      );
      expect(seen.has(pick.label.toLowerCase())).toBe(false);
      seen.add(pick.label.toLowerCase());
      used.push(pick.label);
    }
    expect(used.length).toBe(30);
    expect(PET_CATALOG.length).toBeGreaterThanOrEqual(used.length);
  });
});
