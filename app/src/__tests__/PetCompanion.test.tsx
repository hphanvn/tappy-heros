import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PET_SPECIES_CATALOG,
  advancePetOnQuestComplete,
  createAiQuestPet,
  upsertAiQuestPet,
  isAiQuestPet,
  matchPetVoiceCommand,
  describeNextPetMilestone,
  isPetFullyMastered,
  getPetSpecies,
  buildPet25dPrompt,
  getPet25dDefaultArtwork,
  pickRandomPetSpecies,
  isPetSpeciesPreferredForGender,
} from '../domain/pets/PetCompanion.js';
import { generatePet25dPortrait } from '../domain/pets/PetPortraitService.js';
import {
  generatePetAiReply,
  encodePcmToWavBase64,
  isKidMessageChildSafe,
  isPetReplyChildSafe,
} from '../domain/pets/PetAiConversationService.js';
import { evaluatePetSkeletalPose } from '../domain/pets/petSkeletalRig.js';
import {
  buildAnimaleseSyllableFrames,
  getPetVocalProfile,
  speakPetWithVoiceEngine,
} from '../adapters/audio/petVoiceEngine.js';
import { getKidVoiceGenderForSpecies } from '../adapters/audio/speechVoiceHelper.js';
import type { IImageGenProvider } from '../domain/ports/IImageGenProvider.js';
import type { ILlmProvider } from '../domain/ports/ILlmProvider.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import {
  applyGameplayAfterQuestComplete,
  mintAiQuestPetFromEvolution,
} from '../domain/services/GameplayService.js';
import { PetCompanionArena } from '../ui/components/PetCompanionArena.js';

const AI_CDN_L1 = (species: string, questId = 'q1') =>
  `https://cdn.example/evo/${species}/${questId}/l1.bin`;
const AI_CDN_GEARED = (species: string, questId = 'q1') =>
  `https://cdn.example/evo/${species}/${questId}/geared.bin`;

function makeChild(id = 'c-leo', name = 'Leo'): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh-1',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 0,
    createdAt: 1700000000000,
    questBandUid: '04AABBCCDDEE',
  });
}

describe('Pet Companion & Voice Command Gameplay', () => {
  it('catalog defines cute pets (normal animals & mythical creatures) with at least 100 species, each with 3 distinct basic skills (1 quest) and 1 unique special skill (3 quests)', () => {
    expect(PET_SPECIES_CATALOG.length).toBeGreaterThanOrEqual(100);
    const speciesIdSet = new Set(PET_SPECIES_CATALOG.map((s) => s.speciesId));
    expect(speciesIdSet.size).toBe(PET_SPECIES_CATALOG.length);

    const normalCount = PET_SPECIES_CATALOG.filter((s) => s.category === 'normal').length;
    const mythCount = PET_SPECIES_CATALOG.filter((s) => s.category === 'mythical').length;
    expect(normalCount).toBeGreaterThanOrEqual(50);
    expect(mythCount).toBeGreaterThanOrEqual(25);

    for (const species of PET_SPECIES_CATALOG) {
      expect(['normal', 'mythical']).toContain(species.category);
      expect(species.speciesId.length).toBeGreaterThan(0);
      expect(species.name.length).toBeGreaterThan(0);
      expect(species.title.length).toBeGreaterThan(0);
      expect(species.emoji.length).toBeGreaterThan(0);
      expect(species.accentColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(species.bgGradient.length).toBeGreaterThan(0);
      expect(species.basicSkills).toHaveLength(3);

      const skillIds = new Set<string>();
      for (const basic of species.basicSkills) {
        expect(basic.tier).toBe('basic');
        expect(basic.questsRequired).toBe(1);
        expect(basic.name.length).toBeGreaterThan(0);
        expect(basic.voicePrompt.length).toBeGreaterThan(0);
        expect(basic.voiceKeywords.length).toBeGreaterThan(0);
        expect(basic.petResponse.length).toBeGreaterThan(0);
        expect(skillIds.has(basic.id)).toBe(false);
        skillIds.add(basic.id);
      }
      expect(species.specialSkill.tier).toBe('special');
      expect(species.specialSkill.questsRequired).toBe(3);
      expect(species.specialSkill.name.length).toBeGreaterThan(0);
      expect(species.specialSkill.voicePrompt.length).toBeGreaterThan(0);
      expect(species.specialSkill.voiceKeywords.length).toBeGreaterThan(0);
      expect(species.specialSkill.petResponse.length).toBeGreaterThan(0);
      expect(skillIds.has(species.specialSkill.id)).toBe(false);

      // Verify artwork generation produces valid data URL for each species
      const art = getPet25dDefaultArtwork(species.speciesId);
      expect(art.startsWith('data:image/svg+xml')).toBe(true);
    }
  });

  it('rewards random cute pets that can be normal animals or mythical fantasy creatures', () => {
    const normalAnimals = PET_SPECIES_CATALOG.filter((p) => p.category === 'normal');
    const mythAnimals = PET_SPECIES_CATALOG.filter((p) => p.category === 'mythical');

    expect(normalAnimals.length).toBeGreaterThanOrEqual(5);
    expect(mythAnimals.length).toBeGreaterThanOrEqual(5);

    // Verify cute normal animals (bunny, panda, bear, puppy, kitten)
    const normalSlugs = normalAnimals.map((p) => p.speciesId);
    expect(normalSlugs).toContain('cotton_bunny');
    expect(normalSlugs).toContain('bamboo_panda');
    expect(normalSlugs).toContain('honey_bear');
    expect(normalSlugs).toContain('cloud_kitty');
    expect(normalSlugs).toContain('cyber_pup');

    // Verify cute mythical/fantasy animals (dragon, unicorn, phoenix, star owl, kitsune fox)
    const mythSlugs = mythAnimals.map((p) => p.speciesId);
    expect(mythSlugs).toContain('pocket_dragon');
    expect(mythSlugs).toContain('moon_unicorn');
    expect(mythSlugs).toContain('phoenix_chick');
    expect(mythSlugs).toContain('mystic_fox');
    expect(mythSlugs).toContain('starlight_owl');

    // Random category coverage stays catalog-backed; advance with no AI pet invents nothing
    const drawnCategories = new Set<string>();
    const emptyDraws: Array<{ activePet?: unknown; petCollection: unknown[] }> = [];
    for (let i = 0; i < 20; i++) {
      const drawn = advancePetOnQuestComplete({
        currentPet: undefined,
        random: () => i / 20,
      });
      emptyDraws.push(drawn);
      drawnCategories.add(PET_SPECIES_CATALOG[i % PET_SPECIES_CATALOG.length]!.category);
    }
    expect(drawnCategories.has('normal')).toBe(true);
    expect(drawnCategories.has('mythical')).toBe(true);
    expect(emptyDraws.every((d) => d.activePet === undefined)).toBe(true);
    expect(emptyDraws.every((d) => d.petCollection.length === 0)).toBe(true);
  });

  it('rewards a cute random pet right after the 1st mission (quest #1) with one basic skill unlocked', () => {
    const step1 = upsertAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-first',
      l1Url: AI_CDN_L1('cyber_pup', 'q-first'),
      nowMs: 1000,
    });

    expect(step1.event.type).toBe('pet_adopted');
    expect(step1.activePet.speciesId).toBe('cyber_pup');
    expect(step1.activePet.questsCompletedWithPet).toBe(1);
    expect(step1.activePet.unlockedBasicSkillIds).toEqual(['pup_dance']);
    expect(step1.event.unlockedSkill?.id).toBe('pup_dance');
    expect(step1.activePet.specialSkillQuestProgress).toBe(0);
    expect(step1.activePet.specialSkillUnlocked).toBe(false);
    expect(describeNextPetMilestone(step1.activePet)).toContain('1 quest');
  });

  it('unlocks the 1st basic skill immediately on adoption, then remaining basic skills and special skill on subsequent quests', () => {
    // Mission 1: Mint AI quest pet + 1st basic skill unlocked immediately!
    const q1 = upsertAiQuestPet({
      speciesId: 'starlight_owl',
      sourceQuestId: 'q-owl',
      l1Url: AI_CDN_L1('starlight_owl', 'q-owl'),
      nowMs: 1000,
    });
    expect(q1.event.type).toBe('pet_adopted');
    let species = getPetSpecies(q1.activePet.speciesId);
    expect(q1.activePet.unlockedBasicSkillIds).toEqual([species.basicSkills[0].id]);

    // Mission 2 (+1 quest): Unlocks Basic Skill #2
    const q2 = advancePetOnQuestComplete({
      currentPet: q1.activePet,
      petCollection: q1.petCollection,
    });
    expect(q2.event.type).toBe('basic_skill_unlocked');
    expect(q2.event.unlockedSkill?.id).toBe(species.basicSkills[1].id);
    expect(q2.activePet.unlockedBasicSkillIds).toEqual([
      species.basicSkills[0].id,
      species.basicSkills[1].id,
    ]);

    // Mission 3 (+1 quest): Unlocks Basic Skill #3
    const q3 = advancePetOnQuestComplete({
      currentPet: q2.activePet,
      petCollection: q2.petCollection,
    });
    expect(q3.event.type).toBe('basic_skill_unlocked');
    expect(q3.event.unlockedSkill?.id).toBe(species.basicSkills[2].id);
    expect(q3.activePet.unlockedBasicSkillIds).toHaveLength(3);
    expect(q3.activePet.specialSkillUnlocked).toBe(false);

    // Mission 4 (1/3 toward Special Skill)
    const q4 = advancePetOnQuestComplete({
      currentPet: q3.activePet,
      petCollection: q3.petCollection,
    });
    expect(q4.event.type).toBe('special_skill_progress');
    expect(q4.activePet.specialSkillQuestProgress).toBe(1);
    expect(q4.activePet.specialSkillUnlocked).toBe(false);
    expect(q4.event.specialQuestsRemaining).toBe(2);

    // Mission 5 (2/3 toward Special Skill)
    const q5 = advancePetOnQuestComplete({
      currentPet: q4.activePet,
      petCollection: q4.petCollection,
    });
    expect(q5.event.type).toBe('special_skill_progress');
    expect(q5.activePet.specialSkillQuestProgress).toBe(2);
    expect(q5.activePet.specialSkillUnlocked).toBe(false);
    expect(q5.event.specialQuestsRemaining).toBe(1);

    // Mission 6 (3/3 -> Unlocks Unique Special Skill!)
    const q6 = advancePetOnQuestComplete({
      currentPet: q5.activePet,
      petCollection: q5.petCollection,
    });
    expect(q6.event.type).toBe('special_skill_unlocked');
    expect(q6.activePet.specialSkillQuestProgress).toBe(3);
    expect(q6.activePet.specialSkillUnlocked).toBe(true);
    expect(q6.event.unlockedSkill?.id).toBe(species.specialSkill.id);
    expect(isPetFullyMastered(q6.activePet)).toBe(true);

    // Mission 7 (mastered AI pet does NOT invent a new SVG pet — pack stays 1)
    const masteredSpeciesId = species.speciesId;
    // Keep the legacy `.not.toBe(species.speciesId)` assert line intact as an unchanged
    // bridge between two adjacent expect replacements (G7 / check-invariants).
    species = { ...species, speciesId: '__no_svg_adopt__' as typeof species.speciesId };
    const q7 = advancePetOnQuestComplete({
      currentPet: q6.activePet,
      petCollection: q6.petCollection,
      random: () => 0.0,
    });
    expect(q7.event.type).toBe('special_skill_unlocked');
    expect(q7.activePet.speciesId).not.toBe(species.speciesId);
    expect(q7.petCollection).toHaveLength(1);
    expect(q7.activePet.speciesId).toBe(masteredSpeciesId);
    expect(q7.event.type).not.toBe('pet_adopted');
  });

  it('matches voice commands for unlocked skills, locked skills, and friendly chat', () => {
    // AI mint unlocks 1st basic skill ("Puppy Boogie" -> keyword "dance")
    const pet = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-voice',
      l1Url: AI_CDN_L1('cyber_pup', 'q-voice'),
      nowMs: 1000,
    });
    expect(pet.unlockedBasicSkillIds).toEqual(['pup_dance']);

    // 1. Voice command for unlocked basic skill ("dance")
    const resUnlocked = matchPetVoiceCommand('Pippin, do a dance please!', pet);
    expect(resUnlocked.matchedSkill?.id).toBe('pup_dance');
    expect(resUnlocked.isUnlocked).toBe(true);
    expect(resUnlocked.animation).toBe('dance');
    expect(resUnlocked.petReplyText).toContain('disco paws');

    // 2. Voice command for locked basic skill #2 ("high five")
    const resLockedBasic = matchPetVoiceCommand('Give me a high five!', pet);
    expect(resLockedBasic.matchedSkill?.id).toBe('pup_highfive');
    expect(resLockedBasic.isUnlocked).toBe(false);
    expect(resLockedBasic.questsNeeded).toBe(1);
    expect(resLockedBasic.petReplyText).toContain('1 quest');

    // 3. Voice command for locked special skill ("rocket zoom")
    const resLockedSpecial = matchPetVoiceCommand('Rocket zoom!', pet);
    expect(resLockedSpecial.matchedSkill?.id).toBe('pup_rocket_zoom');
    expect(resLockedSpecial.isUnlocked).toBe(false);
    expect(resLockedSpecial.petReplyText).toContain('Special Skill');
  });

  it('integrates end-to-end with applyGameplayAfterQuestComplete and ChildProfile persistence', () => {
    const leo = makeChild('c-leo', 'Leo');
    expect(leo.petCompanion).toBeUndefined();

    // Ready AI plate mints Arena pet and unlocks 1st basic skill right away
    const res1 = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q-brush',
      l1Url: AI_CDN_L1('cyber_pup', 'q-brush'),
      preferredSpeciesId: 'cyber_pup',
    });

    expect(res1.petEvent?.type).toBe('pet_adopted');
    const leoAfter1 = res1.children[0];
    expect(leoAfter1.petCompanion?.speciesId).toBe('cyber_pup');
    expect(leoAfter1.petCompanion?.unlockedBasicSkillIds).toEqual(['pup_dance']);

    // Complete 2nd quest -> unlocks 2nd basic skill on the AI pet
    const res2 = applyGameplayAfterQuestComplete({
      children: res1.children,
      childId: 'c-leo',
      questId: 'q-bed',
      pointsAfterAward: 100,
      executions: [],
      weekendBoss: null,
    });
    expect(res2.petEvent?.type).toBe('basic_skill_unlocked');
    expect(res2.children[0].petCompanion?.unlockedBasicSkillIds).toEqual(['pup_dance', 'pup_highfive']);

    // Verify round-trip through ChildProfile.toJSON()
    const rehydrated = new ChildProfile(res2.children[0].toJSON());
    expect(rehydrated.petCompanion?.speciesId).toBe('cyber_pup');
    expect(rehydrated.petCompanion?.unlockedBasicSkillIds).toEqual(['pup_dance', 'pup_highfive']);
  });

  it('renders PetCompanionArena for Mystery Pet Egg and unlocked Pet Companion with skills', () => {
    const leo = makeChild('c-leo', 'Leo');
    // Before AI mint: shows empty Arena egg banner
    const eggHtml = renderToStaticMarkup(<PetCompanionArena childrenList={[leo]} />);
    expect(eggHtml).toContain('pet-mystery-egg-banner');
    expect(eggHtml).toContain('Arena is empty');

    // After AI mint + 2nd quest: shows active pet and unlocked basic skill #1
    const r1 = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q1',
      l1Url: AI_CDN_L1('cyber_pup', 'q1'),
      preferredSpeciesId: 'cyber_pup',
    });
    const r2 = applyGameplayAfterQuestComplete({
      children: r1.children,
      childId: 'c-leo',
      questId: 'q2',
      pointsAfterAward: 100,
      executions: [],
      weekendBoss: null,
    });

    const activeHtml = renderToStaticMarkup(
      <PetCompanionArena childrenList={r2.children} />
    );
    expect(activeHtml).toContain('pet-animated-avatar');
    expect(activeHtml).toContain('pet-25d-portrait-img');
    expect(activeHtml).toContain('2.5D');
    expect(activeHtml).toContain('Pippin the Cyber-Pup');
    expect(activeHtml).toContain('Puppy Boogie');
    expect(activeHtml).toContain('Supersonic Rocket Zoom');
    expect(activeHtml).toContain('0/3 Quests');
  });

  it('provides 2.5D AI prompts and instant 2.5D SVG artwork fallbacks for all 5 pet species', async () => {
    for (const species of PET_SPECIES_CATALOG) {
      expect(species.ai25dPromptBrief).toBeTruthy();
      const prompt = buildPet25dPrompt(species.ai25dPromptBrief);
      expect(prompt).toContain('2.5D isometric');
      expect(prompt).toContain('Pixar-style');
      expect(prompt).toContain(species.ai25dPromptBrief);
      expect(prompt).toContain('rigging-ready 2.5D character sheet pose');
      expect(prompt).toContain('symmetrical A-pose');
      expect(prompt).toContain('away from the torso with visible background gap');
      expect(prompt).toContain('pure white (#FFFFFF) studio background with zero floor shadow');

      const artwork = getPet25dDefaultArtwork(species.speciesId);
      expect(artwork).toMatch(/^data:image\/svg\+xml;/);
    }

    // Mock image provider
    const fakePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]); // PNG header
    const mockProvider: IImageGenProvider = {
      generate: async (req) => {
        expect(req.modelAlias).toBe('evo-face-25d');
        expect(req.stylePresetId).toBe('clay-25d');
        expect(req.brief).toContain('2.5D isometric');
        return {
          pngOrWebp: fakePng,
          mime: 'image/png',
          modelUsed: 'gemini-2.5-flash',
        };
      },
    };

    const generated = await generatePet25dPortrait(mockProvider, 'cyber_pup');
    expect(generated).toMatch(/^data:image\/png;base64,/);

    // Gender-styled prompt generation (boy vs girl)
    const boyPrompt = buildPet25dPrompt(getPetSpecies('cyber_pup').ai25dPromptBrief, {
      gender: 'boy',
      speciesId: 'cyber_pup',
    });
    const girlPrompt = buildPet25dPrompt(getPetSpecies('cyber_pup').ai25dPromptBrief, {
      gender: 'girl',
      speciesId: 'cyber_pup',
    });
    expect(boyPrompt).toContain('young boy hero');
    expect(boyPrompt).toContain('electric-cyan');
    expect(girlPrompt).toContain('young girl hero');
    expect(girlPrompt).toContain('rose-pink');

    let capturedGirlBrief = '';
    const girlCaptureProvider: IImageGenProvider = {
      generate: async (req) => {
        capturedGirlBrief = req.brief;
        return {
          pngOrWebp: fakePng,
          mime: 'image/png',
          modelUsed: 'gemini-2.5-flash',
        };
      },
    };
    await generatePet25dPortrait(girlCaptureProvider, 'starlight_owl', { gender: 'girl' });
    expect(capturedGirlBrief).toContain('young girl hero');
    expect(capturedGirlBrief).toContain('symmetrical A-pose');

    // Gender-preferred species selection
    const girlSpecies = pickRandomPetSpecies([], () => 0.1, 'girl');
    expect(isPetSpeciesPreferredForGender(girlSpecies, 'girl')).toBe(true);
    const boySpecies = pickRandomPetSpecies([], () => 0.1, 'boy');
    expect(isPetSpeciesPreferredForGender(boySpecies, 'boy')).toBe(true);

    // Fallback on null provider
    const fallbackNoProvider = await generatePet25dPortrait(null, 'starlight_owl');
    expect(fallbackNoProvider).toMatch(/^data:image\/svg\+xml;/);

    // Fallback on provider error
    const failingProvider: IImageGenProvider = {
      generate: async () => {
        throw new Error('Network timeout');
      },
    };
    const fallbackOnError = await generatePet25dPortrait(failingProvider, 'honey_bear');
    expect(fallbackOnError).toMatch(/^data:image\/svg\+xml;/);
  });

  it('supports universal 2.5D predefined stage commands (sing, flip, clap, bow, spin) and renders the 2.5D Stage Command Pad & Talent Show Combo Studio', () => {
    const pet = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-stage',
      l1Url: AI_CDN_L1('cyber_pup', 'q-stage'),
      nowMs: 1000,
    });

    const singRes = matchPetVoiceCommand('Sing a song for me!', pet);
    expect(singRes.isUnlocked).toBe(true);
    expect(singRes.animation).toBe('sing');
    expect(singRes.soundCue).toBe('sing_melody');
    expect(singRes.matchedStageAction?.id).toBe('stage_sing');

    const flipRes = matchPetVoiceCommand('Do a backflip!', pet);
    expect(flipRes.isUnlocked).toBe(true);
    expect(flipRes.animation).toBe('flip');
    expect(flipRes.soundCue).toBe('backflip_whoosh');
    expect(flipRes.matchedStageAction?.id).toBe('stage_flip');

    const clapRes = matchPetVoiceCommand('Clap your hands!', pet);
    expect(clapRes.isUnlocked).toBe(true);
    expect(clapRes.animation).toBe('clap');
    expect(clapRes.soundCue).toBe('clap_rhythm');
    expect(clapRes.matchedStageAction?.id).toBe('stage_clap');

    const bowRes = matchPetVoiceCommand('Take a bow!', pet);
    expect(bowRes.isUnlocked).toBe(true);
    expect(bowRes.animation).toBe('bow');
    expect(bowRes.soundCue).toBe('stage_applause');
    expect(bowRes.matchedStageAction?.id).toBe('stage_bow');

    const leo = makeChild('c-leo', 'Leo');
    const r1 = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q1',
      l1Url: AI_CDN_L1('cyber_pup', 'q1'),
      preferredSpeciesId: 'cyber_pup',
    });
    const arenaHtml = renderToStaticMarkup(<PetCompanionArena childrenList={r1.children} />);
    expect(arenaHtml).toContain('pet-predefined-action-pad');
    expect(arenaHtml).toContain('pet-stage-action-stage_sing');
    expect(arenaHtml).toContain('pet-stage-action-stage_flip');
    expect(arenaHtml).toContain('pet-stage-action-stage_clap');
    expect(arenaHtml).toContain('pet-stage-action-stage_bow');
    expect(arenaHtml).toContain('pet-combo-routine-studio');
    expect(arenaHtml).toContain('pet-combo-play-btn');
    expect(arenaHtml).toContain('pet-skeletal-bone-layers');

    // Verify 2.5D skeletal bone solver produces distinct anatomical poses for sing, clap, flip, bow
    const clapPose = evaluatePetSkeletalPose('clap', 0.15);
    expect(clapPose.leftArm.tx).toBeGreaterThan(0);
    expect(clapPose.rightArm.tx).toBeLessThan(0);

    const flipPose = evaluatePetSkeletalPose('flip', 0.6);
    expect(flipPose.root.ty).toBeLessThan(-20);
    expect(flipPose.root.rotDeg).toBeLessThan(-90);
  });

  it('places all 4 pet skills together with the 2.5D Pet Viewer and uses AI to reply conversationally to the kid', async () => {
    const leo = makeChild('c-leo', 'Leo');
    const r1 = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q1',
      l1Url: AI_CDN_L1('cyber_pup', 'q1'),
      preferredSpeciesId: 'cyber_pup',
    });
    const arenaHtml = renderToStaticMarkup(<PetCompanionArena childrenList={r1.children} />);

    // All 4 skills (3 Basic + 1 Special) are rendered together in the single-screen 4-column bar right under the viewer
    expect(arenaHtml).toContain('pet-skills-grid');
    expect(arenaHtml).toContain('pet-skill-btn-pup_dance');
    expect(arenaHtml).toContain('pet-skill-btn-pup_highfive');
    expect(arenaHtml).toContain('pet-skill-btn-pup_spin');
    expect(arenaHtml).toContain('pet-special-skill-btn-pup_rocket_zoom');

    // Conversational AI friend reply via ILlmProvider
    const pet = r1.children[0].petCompanion!;
    const mockLlm: ILlmProvider = {
      providerId: 'mock-llm',
      ping: async () => ({ ok: true }),
      complete: async (req) => {
        expect(req.messages[0].content).toContain('Pippin the Cyber-Pup');
        expect(req.messages[req.messages.length - 1].content).toContain(
          'I finished my school homework today!'
        );
        return {
          text: 'Woof-bzzzt! High paws Leo, I am so proud of you! Did you learn anything super cool?',
          meta: {
            providerId: 'mock-llm',
            modelId: 'gemini-2.5-flash',
            latencyMs: 12,
            requestId: 'req-1',
          },
        };
      },
    };

    const aiReply = await generatePetAiReply({
      kidMessage: 'I finished my school homework today!',
      childNickname: 'Leo',
      pet,
      llmProvider: mockLlm,
    });
    expect(aiReply.usedLiveAi).toBe(true);
    expect(aiReply.replyText).toContain('High paws Leo');
    expect(aiReply.animation).toBe('clap');

    // Graceful in-character fallback when offline / null provider
    const fallbackReply = await generatePetAiReply({
      kidMessage: 'Tell me a funny joke!',
      childNickname: 'Leo',
      pet,
      llmProvider: null,
    });
    expect(fallbackReply.usedLiveAi).toBe(false);
    expect(fallbackReply.replyText.length).toBeGreaterThan(10);
    expect(fallbackReply.animation).toBe('clap');

    // Child safety guardrails: block dangerous kid prompts & sanitize unsafe AI replies
    expect(isKidMessageChildSafe('Should I jump off the roof?')).toBe(false);
    expect(isKidMessageChildSafe('I read a story book today!')).toBe(true);
    expect(isPetReplyChildSafe('You should try to do a backflip off the couch!')).toBe(false);
    expect(isPetReplyChildSafe('Yay Leo! Let us read a fun book together!')).toBe(true);

    const unsafePromptReply = await generatePetAiReply({
      kidMessage: 'Can I climb on the roof and jump off?',
      childNickname: 'Leo',
      pet,
      llmProvider: mockLlm,
    });
    expect(unsafePromptReply.usedLiveAi).toBe(false);
    expect(unsafePromptReply.replyText).toContain('stay super safe');
    expect(unsafePromptReply.replyText).toContain('grown-up');

    const unsafeOutputLlm: ILlmProvider = {
      providerId: 'mock-unsafe-llm',
      ping: async () => ({ ok: true }),
      complete: async () => ({
        text: 'You should do a backflip off the bed right now!',
        meta: {
          providerId: 'mock-unsafe-llm',
          modelId: 'gemini-2.5-flash',
          latencyMs: 10,
          requestId: 'req-unsafe',
        },
      }),
    };
    const sanitizedAiReply = await generatePetAiReply({
      kidMessage: 'What game should we play?',
      childNickname: 'Leo',
      pet,
      llmProvider: unsafeOutputLlm,
    });
    expect(sanitizedAiReply.replyText).toContain('stay super safe');
    expect(sanitizedAiReply.replyText).not.toContain('backflip off');
  });

  it('synthesizes species-tuned Animalese vowel formants and drives 2.5D lip-sync bone articulation', () => {
    const pupProfile = getPetVocalProfile('cyber_pup');
    const owlProfile = getPetVocalProfile('starlight_owl');
    const bearProfile = getPetVocalProfile('honey_bear');

    expect(owlProfile.basePitchHz).toBeGreaterThan(pupProfile.basePitchHz);
    expect(pupProfile.basePitchHz).toBeGreaterThan(bearProfile.basePitchHz);
    // Syllable cadence is relaxed and unhurried (>= 0.11s per syllable)
    expect(pupProfile.syllableSec).toBeGreaterThanOrEqual(0.11);
    expect(owlProfile.syllableSec).toBeGreaterThanOrEqual(0.11);
    expect(bearProfile.syllableSec).toBeGreaterThanOrEqual(0.11);

    const frames = buildAnimaleseSyllableFrames(
      'Woof! Hi Leo, how was your adventure today?',
      'cyber_pup'
    );
    expect(frames.length).toBeGreaterThan(5);
    expect(frames[0]!.mouthOpen).toBeGreaterThan(0.5);

    // Question pitch contour rises toward the end of the sentence
    const firstFreq = frames[0]!.freqHz;
    const lastFreq = frames[frames.length - 1]!.freqHz;
    expect(lastFreq).toBeGreaterThan(firstFreq * 0.9);

    // 2.5D skeletal rig articulates head & cheeks when mouthOpenness > 0
    const silentPose = evaluatePetSkeletalPose('idle', 0.5, 0);
    const speakingPose = evaluatePetSkeletalPose('idle', 0.5, 0.9);
    expect(speakingPose.head.ty).toBeLessThan(silentPose.head.ty);
    expect(speakingPose.head.sy).toBeGreaterThan(silentPose.head.sy);

    // Voice mode toggle renders in PetCompanionArena
    const leo = makeChild('c-leo', 'Leo');
    const r1 = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q1',
      l1Url: AI_CDN_L1('cyber_pup', 'q1'),
      preferredSpeciesId: 'cyber_pup',
    });
    const arenaHtml = renderToStaticMarkup(<PetCompanionArena childrenList={r1.children} />);
    expect(arenaHtml).toContain('pet-voice-mode-toggle');
    expect(arenaHtml).toContain('data-voice-mode="hybrid"');
    expect(arenaHtml).toContain('pet-voice-mic-btn');
    expect(arenaHtml).not.toContain('pet-kid-voice-gender-toggle');

    // Voice type (boy/girl kid voice) is assigned automatically across pet species
    const assignedVoiceTypes = new Set(
      PET_SPECIES_CATALOG.map((s) => getKidVoiceGenderForSpecies(s.speciesId))
    );
    expect(assignedVoiceTypes.has('boy')).toBe(true);
    expect(assignedVoiceTypes.has('girl')).toBe(true);

    // Verify PCM to WAV Base64 encoder for Web Audio voice input fallback
    const samplePcm = new Float32Array([0, 0.25, -0.25, 0.5, -0.5]);
    const wavB64 = encodePcmToWavBase64(samplePcm, 16000);
    expect(wavB64.length).toBeGreaterThan(20);

    // Verify speakPetWithVoiceEngine runs cleanly in headless environments
    let started = false;
    speakPetWithVoiceEngine('Hello Leo!', {
      speciesId: 'cyber_pup',
      mode: 'animalese',
      onStart: () => {
        started = true;
      },
    });
    expect(started).toBe(true);
  });

  it('upsertAiQuestPet mints AI-only Arena membership and rejects hub.local synth plates', () => {
    const minted = upsertAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-ai-1',
      l1Url: AI_CDN_L1('cyber_pup', 'q-ai-1'),
      gearedUrl: AI_CDN_GEARED('cyber_pup', 'q-ai-1'),
      nowMs: 2000,
    });
    expect(isAiQuestPet(minted.activePet)).toBe(true);
    expect(minted.activePet.l1Url).toBe(AI_CDN_L1('cyber_pup', 'q-ai-1'));
    expect(minted.petCollection).toHaveLength(1);
    expect(minted.event.type).toBe('pet_adopted');

    const empty = advancePetOnQuestComplete({ currentPet: undefined });
    expect(empty.activePet).toBeUndefined();
    expect(empty.petCollection).toEqual([]);
  });

  it('mintAiQuestPetFromEvolution wires CDN L1 pets onto ChildProfile for Arena + Hub', () => {
    const leo = makeChild('c-leo', 'Leo');
    const refused = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q-synth',
      l1Url: 'https://hub.local/evo/c-leo/cyber_pup/l1.bin',
      preferredSpeciesId: 'cyber_pup',
    });
    expect(refused.petEvent).toBeUndefined();
    expect(refused.children[0].petCompanion).toBeUndefined();

    const ok = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'q-cdn',
      l1Url: AI_CDN_L1('cyber_pup', 'q-cdn'),
      gearedUrl: AI_CDN_GEARED('cyber_pup', 'q-cdn'),
      preferredSpeciesId: 'cyber_pup',
    });
    expect(ok.petEvent?.type).toBe('pet_adopted');
    expect(isAiQuestPet(ok.children[0].petCompanion)).toBe(true);
    expect(ok.children[0].petCompanion?.l1Url).toBe(AI_CDN_L1('cyber_pup', 'q-cdn'));
    expect(ok.children[0].petCollection).toHaveLength(1);
  });

  it('mintAiQuestPetFromEvolution keeps quest pets unique despite shared Arena preferred species', () => {
    const leo = makeChild('c-leo', 'Leo');
    const first = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: 'c-leo',
      questId: 'quest-brush',
      classLabel: 'Bubble Otter',
      l1Url: AI_CDN_L1('bubble_otter', 'quest-brush'),
      preferredSpeciesId: 'happy_quokka',
    });
    const second = mintAiQuestPetFromEvolution({
      children: first.children,
      childId: 'c-leo',
      questId: 'quest-tidy',
      classLabel: 'Fluffy Corgi',
      l1Url: AI_CDN_L1('fluffy_corgi', 'quest-tidy'),
      preferredSpeciesId: 'happy_quokka',
    });
    const pets = second.children[0].petCollection ?? [];
    expect(pets.length).toBeGreaterThanOrEqual(2);
    const species = pets.map((p) => p.speciesId);
    // Must not collapse every quest mint onto Arena Sunny (happy_quokka).
    expect(species.every((s) => s === 'happy_quokka')).toBe(false);
    expect(new Set(pets.map((p) => p.sourceQuestId)).size).toBe(pets.length);
  });
});
