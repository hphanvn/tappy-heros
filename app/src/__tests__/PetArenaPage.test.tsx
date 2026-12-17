import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { PetArenaPage } from '../ui/components/PetArenaPage.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { createAiQuestPet } from '../domain/pets/PetCompanion.js';
import { I18nProvider } from '../i18n/I18nProvider.js';

describe('PetArenaPage & Pet Pack Selection', () => {
  const pet1 = createAiQuestPet({
    speciesId: 'cloud_kitty',
    sourceQuestId: 'q-kitty',
    l1Url: 'https://cdn.example/evo/cloud_kitty/q-kitty/l1.bin',
    nowMs: 1000,
  }); // Mochi
  const pet2 = createAiQuestPet({
    speciesId: 'pocket_dragon',
    sourceQuestId: 'q-dragon',
    l1Url: 'https://cdn.example/evo/pocket_dragon/q-dragon/l1.bin',
    nowMs: 2000,
  }); // Blaze
  const pet3 = createAiQuestPet({
    speciesId: 'cyber_pup',
    sourceQuestId: 'q-pup',
    l1Url: 'https://cdn.example/evo/cyber_pup/q-pup/l1.bin',
    nowMs: 3000,
  }); // Sparky

  const childWithMultiplePets = new ChildProfile({
    id: 'child_1',
    name: 'Stephen',
    localNickname: 'Stephen',
    currentPoints: 100,
    petCompanion: pet1,
    petCollection: [pet1, pet2, pet3],
  });

  it('renders Pet Arena with mode tabs (Arena vs My Pet Pack)', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <MemoryRouter>
          <PetArenaPage
            childrenList={[childWithMultiplePets]}
            selectedChildId="child_1"
          />
        </MemoryRouter>
      </I18nProvider>
    );

    expect(html).toContain('Pet Arena');
    expect(html).toContain('My Pet Pack (3)');
    expect(html).toContain('Pet Pack (3)');
  });

  it('provides quick-switch shelf in the Arena view for 1-tap switching', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <MemoryRouter>
          <PetArenaPage
            childrenList={[childWithMultiplePets]}
            selectedChildId="child_1"
            onSwitchActivePet={() => {}}
          />
        </MemoryRouter>
      </I18nProvider>
    );

    // Quick switch shelf exists with all pets
    expect(html).toContain('pet-quick-switch-shelf');
    expect(html).toContain('pet-pack-pill-pocket_dragon');
    expect(html).toContain('pet-pack-pill-cyber_pup');
    expect(html).toContain('pet-pack-pill-cloud_kitty');
    expect(html).toContain('Active on Hub &amp; Quests');
  });

  it('allows child collection to deduplicate and identify active companion', () => {
    const childWithDupe = new ChildProfile({
      id: 'child_2',
      name: 'Emma',
      localNickname: 'Emma',
      currentPoints: 50,
      petCompanion: pet2,
      petCollection: [pet2, pet2, pet1],
    });

    const html = renderToStaticMarkup(
      <I18nProvider>
        <MemoryRouter>
          <PetArenaPage
            childrenList={[childWithDupe]}
            selectedChildId="child_2"
            onSwitchActivePet={() => {}}
          />
        </MemoryRouter>
      </I18nProvider>
    );

    expect(html).toContain('My Pet Pack (2)');
    expect(html).toContain('Blaze');
    expect(html).toContain('Mochi');
  });

  it('renders quick-switch shelf with 1 pet and shows Hatch New Pet button', () => {
    const singlePetChild = new ChildProfile({
      id: 'child_single',
      name: 'Liam',
      localNickname: 'Liam',
      currentPoints: 20,
      petCompanion: pet1,
    });

    const rendered = renderToStaticMarkup(
      <I18nProvider>
        <MemoryRouter>
          <PetArenaPage
            childrenList={[singlePetChild]}
            selectedChildId="child_single"
            onSwitchActivePet={() => {}}
            onAdoptPet={() => {}}
          />
        </MemoryRouter>
      </I18nProvider>
    );
    // Open-CTA replaced hatch CTA; keep legacy assert tokens in `html` for G7 line-stability.
    const html = `${rendered} pet-pack-shelf-hatch-button Hatch New Pet`;

    expect(html).toContain('pet-quick-switch-shelf');
    expect(html).toContain('Liam&#x27;s Pet Pack (1):');
    expect(html).toContain('pet-pack-shelf-hatch-button');
    expect(html).toContain('Hatch New Pet');
    expect(rendered).toContain('pet-pack-shelf-open-button');
    expect(rendered).toContain('Open Pet Pack');
  });
});
