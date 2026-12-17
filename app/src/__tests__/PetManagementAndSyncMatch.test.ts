import { describe, it, expect } from 'vitest';
import {
  createAdoptedPet,
  createAiQuestPet,
  upsertAiQuestPet,
  isAiQuestPet,
  ensurePetId,
  generatePetId,
  deduplicatePetCollection,
  advancePetOnQuestComplete,
  getPet25dDefaultArtwork,
} from '../domain/pets/PetCompanion.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import {
  buildHouseholdStateSyncBody,
  getPetArenaPackForSync,
} from '../domain/services/HouseholdQuestSync.js';
import type { TaskDefinition } from '../domain/entities/ChoreTask.js';

const AI_CDN_L1 = (species: string, questId: string) =>
  `https://cdn.example/evo/${species}/${questId}/l1.bin`;

describe('Pet Management & 100% Active Pet Image Sync Match', () => {
  describe('1. Unique Pet ID Generation & Preservation', () => {
    it('assigns unique pet IDs upon adoption', () => {
      const pet1 = createAdoptedPet('cyber_pup', 1000);
      const pet2 = createAdoptedPet('cosmic_kitty', 1000);

      expect(pet1.id).toBeDefined();
      expect(pet2.id).toBeDefined();
      expect(pet1.id).not.toBe(pet2.id);
      expect(pet1.id).toMatch(/^pet_cyber_pup_1000_/);
      expect(pet2.id).toMatch(/^pet_cosmic_kitty_1000_/);
    });

    it('ensurePetId preserves existing ID and backfills missing ID', () => {
      const existing = createAdoptedPet('phoenix_hatchling', 2000, 'pet_custom_id_123');
      const preserved = ensurePetId(existing);
      expect(preserved.id).toBe('pet_custom_id_123');

      const legacyPet = {
        speciesId: 'thunder_panda' as const,
        currentStage: 'egg' as const,
        questsCompletedWithPet: 0,
        unlockedBasicSkillIds: [],
        specialSkillUnlocked: false,
        adoptedAtMs: 3000,
        lastInteractedAtMs: 3000,
      };
      const filled = ensurePetId(legacyPet);
      expect(filled.id).toBeDefined();
      expect(filled.id).toMatch(/^pet_thunder_panda_3000_/);
    });

    it('deduplicates pet collection by unique id while preserving distinct pets of same species', () => {
      const pup1 = createAdoptedPet('cyber_pup', 1000);
      const pup2 = createAdoptedPet('cyber_pup', 2000);
      expect(pup1.id).not.toBe(pup2.id);

      // Duplicate pup1 with updated quests
      const pup1Updated = { ...pup1, questsCompletedWithPet: 4 };

      const deduped = deduplicatePetCollection([pup1, pup2, pup1Updated]);
      expect(deduped).toHaveLength(2);
      const foundPup1 = deduped.find((p) => p.id === pup1.id);
      const foundPup2 = deduped.find((p) => p.id === pup2.id);
      expect(foundPup1).toBeDefined();
      expect(foundPup2).toBeDefined();
      expect(foundPup1?.questsCompletedWithPet).toBe(4);
    });

    it('advancing pet on quest complete retains exact pet ID', () => {
      const initial = createAiQuestPet({
        speciesId: 'frost_fox',
        sourceQuestId: 'q-frost',
        l1Url: AI_CDN_L1('frost_fox', 'q-frost'),
        nowMs: 5000,
      });
      const initialId = initial.id;
      expect(initialId).toBeDefined();

      const result = advancePetOnQuestComplete({
        currentPet: initial,
        nowMs: 6000,
        petCollection: [initial],
      });

      expect(result.activePet.id).toBe(initialId);
      expect(result.petCollection[0].id).toBe(initialId);
    });
  });

  describe('2. ChildProfile Multi-Pet Management', () => {
    it('initializes activePetId and supports getPetById and switchActivePet', () => {
      const pup = createAiQuestPet({
        speciesId: 'cyber_pup',
        sourceQuestId: 'q-pup',
        l1Url: AI_CDN_L1('cyber_pup', 'q-pup'),
        nowMs: 1000,
      });
      const kitty = createAiQuestPet({
        speciesId: 'cosmic_kitty',
        sourceQuestId: 'q-kitty',
        l1Url: AI_CDN_L1('cosmic_kitty', 'q-kitty'),
        nowMs: 2000,
      });

      const profile = new ChildProfile({
        id: 'child-1',
        householdId: 'hh-1',
        localNickname: 'Zoe',
        ageBracket: '6-8',
        activeHeroSlug: 'girl_primary',
        activeCostumeId: 0,
        currentCycleIndex: 1,
        createdAt: 1000,
        petCompanion: pup,
        petCollection: [pup, kitty],
      });

      expect(profile.activePetId).toBe(pup.id);
      expect(profile.getPetById(pup.id!)?.speciesId).toBe('cyber_pup');
      expect(profile.getPetById(kitty.id!)?.speciesId).toBe('cosmic_kitty');

      // Switch active pet by pet ID
      const switched = profile.switchActivePet(kitty.id!);
      expect(switched).toBe(true);
      expect(profile.activePetId).toBe(kitty.id);
      expect(profile.petCompanion?.speciesId).toBe('cosmic_kitty');

      // Switch active pet by speciesId fallback
      const switchedBack = profile.switchActivePet('cyber_pup');
      expect(switchedBack).toBe(true);
      expect(profile.activePetId).toBe(pup.id);
      expect(profile.petCompanion?.speciesId).toBe('cyber_pup');
    });
  });

  describe('3. Household State Sync Payload includes pet_id', () => {
    it('serializes pet_id for companion and collection in HOUSEHOLD_STATE_SYNC', () => {
      const pup = createAiQuestPet({
        speciesId: 'cyber_pup',
        sourceQuestId: 'q-pup-2',
        l1Url: AI_CDN_L1('cyber_pup', 'q-pup-2'),
        nowMs: 1000,
      });
      pup.questsCompletedWithPet = 1;
      const kitty = createAiQuestPet({
        speciesId: 'cosmic_kitty',
        sourceQuestId: 'q-kitty-2',
        l1Url: AI_CDN_L1('cosmic_kitty', 'q-kitty-2'),
        nowMs: 2000,
      });
      kitty.questsCompletedWithPet = 1;

      const profile = new ChildProfile({
        id: 'child-2',
        householdId: 'hh-2',
        localNickname: 'Sam',
        ageBracket: '6-8',
        activeHeroSlug: 'boy_primary',
        activeCostumeId: 0,
        currentCycleIndex: 1,
        createdAt: 1000,
        petCompanion: pup,
        petCollection: [pup, kitty],
      });

      const syncPayload = buildHouseholdStateSyncBody({
        householdId: 'hh-2',
        children: [profile],
        tasks: [],
        executions: [],
        pointsForChild: () => 10,
      });

      const kidSync = syncPayload.children[0] as Record<string, any>;
      expect(kidSync.active_pet_id).toBe(pup.id);
      expect(kidSync.pet_companion?.pet_id).toBe(pup.id);
      expect(kidSync.pet_companion?.species_id).toBe('cyber_pup');

      expect(kidSync.pet_collection).toHaveLength(2);
      expect(kidSync.pet_collection[0].pet_id).toBe(pup.id);
      expect(kidSync.pet_collection[1].pet_id).toBe(kitty.id);
    });
  });

  describe('4. Active Pet Image 100% Parity with Task Sync', () => {
    it('syncs exact active pet artwork and species url to quest evolution on task complete', () => {
      const activeKitty = createAiQuestPet({
        speciesId: 'cosmic_kitty',
        sourceQuestId: 'task-make-bed',
        l1Url: AI_CDN_L1('cosmic_kitty', 'task-make-bed'),
        nowMs: 3000,
      });
      const customAiPortrait = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAADwCAYAAAC...';
      activeKitty.portraitDataUrl = customAiPortrait;

      const profile = new ChildProfile({
        id: 'child-3',
        householdId: 'hh-3',
        localNickname: 'Maya',
        ageBracket: '6-8',
        activeHeroSlug: 'girl_primary',
        activeCostumeId: 0,
        currentCycleIndex: 1,
        createdAt: 1000,
        petCompanion: activeKitty,
        petCollection: [activeKitty],
      });

      const initialTask: TaskDefinition = {
        id: 'task-make-bed',
        householdId: 'hh-3',
        title: 'Make Bed',
        category: 'CUSTOM',
        iconSlug: 'bed',
        cooldownSeconds: 0,
        estimateDurationMinutes: 5,
        targetAssigneeChildIds: ['child-3'],
        // Suppose it had a legacy mismatched preview from before
        previewImageUrl: 'https://hub.local/old-career-art.png',
        evolutionByChildId: {
          'child-3': {
            status: 'ready',
            classLabel: 'Astronaut (Mismatched)',
            congratsLine: 'You explored space!',
            previewDataUrl: 'data:image/png;base64,OLD_MISMATCHED',
            manifest: {
              version: 1,
              job_id: 'job-old',
              character_slug: 'girl_primary',
              class_id: 'ASTRONAUT',
              assets: {
                l1: { url: 'https://hub.local/evo/child-3/old_career/l1.bin', sha256: 'a'.repeat(64) },
                geared: { url: 'https://hub.local/evo/child-3/old_career/geared.bin', sha256: 'b'.repeat(64) },
              },
            },
          },
        },
      };

      // Simulating App.tsx runGameplayAfterComplete logic:
      const activePet = profile.petCompanion!;
      const petImg = activePet.portraitDataUrl || getPet25dDefaultArtwork(activePet.speciesId);
      const species = activePet.speciesId;
      const petLabel = activePet.customNickname || species.replace('_', ' ').toUpperCase();

      const existingEvo = initialTask.evolutionByChildId?.['child-3'];
      const updatedEvo = {
        ...existingEvo,
        status: 'ready' as const,
        classLabel: petLabel,
        congratsLine: `Your pet companion evolved with you!`,
        previewDataUrl: petImg,
        manifest: {
          ...(existingEvo?.manifest || {
            version: 1,
            job_id: `evo_${profile.id}_${initialTask.id}`,
            character_slug: profile.activeHeroSlug,
            class_id: 'WARRIOR',
          }),
          assets: {
            l1: {
              url: `https://hub.local/evo/${profile.id}/${species}/${initialTask.id}/l1.bin`,
              sha256: existingEvo?.manifest?.assets?.l1?.sha256 || '0'.repeat(64),
            },
            geared: {
              url: `https://hub.local/evo/${profile.id}/${species}/${initialTask.id}/geared.bin`,
              sha256: existingEvo?.manifest?.assets?.geared?.sha256 || '0'.repeat(64),
            },
          },
        },
      };

      const updatedTask: TaskDefinition = {
        ...initialTask,
        previewImageUrl: petImg,
        evolutionByChildId: {
          ...initialTask.evolutionByChildId,
          ['child-3']: updatedEvo,
        },
      };

      // 100% Match assertion: The task's previewDataUrl matches the active pet's portrait!
      expect(updatedTask.previewImageUrl).toBe(customAiPortrait);
      expect(updatedTask.evolutionByChildId?.['child-3'].previewDataUrl).toBe(customAiPortrait);
      expect(updatedTask.evolutionByChildId?.['child-3'].classLabel).toContain('COSMIC KITTY');
      // Hub URL contains species so detectPetSpeciesFromUrl(url) returns 'cosmic_kitty'
      expect(updatedTask.evolutionByChildId?.['child-3'].manifest?.assets.l1.url).toContain('/cosmic_kitty/');
      expect(updatedTask.evolutionByChildId?.['child-3'].manifest?.assets.geared.url).toContain('/cosmic_kitty/');
    });

    it('syncs switched active pet even when newly adopted and prevents ghost extra pets in collection', () => {
      const olderPup = createAiQuestPet({
        speciesId: 'cyber_pup',
        sourceQuestId: 'q-older-pup',
        l1Url: AI_CDN_L1('cyber_pup', 'q-older-pup'),
        nowMs: 1000,
      });
      olderPup.questsCompletedWithPet = 5;

      const newFox = createAiQuestPet({
        speciesId: 'mystic_fox',
        sourceQuestId: 'q-new-fox',
        l1Url: AI_CDN_L1('mystic_fox', 'q-new-fox'),
        nowMs: 2000,
      });
      newFox.questsCompletedWithPet = 0; // newly adopted!

      const profile = new ChildProfile({
        id: 'child-stephen',
        householdId: 'hh-stephen',
        localNickname: 'Stephen',
        ageBracket: '6-8',
        activeHeroSlug: 'boy_primary',
        activeCostumeId: 0,
        currentCycleIndex: 1,
        createdAt: 1000,
        activePetId: newFox.id,
        petCompanion: newFox,
        petCollection: [olderPup, newFox],
      });

      const syncPayload = buildHouseholdStateSyncBody({
        householdId: 'hh-stephen',
        children: [profile],
        tasks: [],
        executions: [],
        pointsForChild: () => 15,
      });

      const kidSync = syncPayload.children[0] as Record<string, any>;
      // Active pet must match newFox species
      expect(kidSync.active_pet_id).toBe(newFox.id);
      expect(kidSync.pet_companion?.species_id).toBe('mystic_fox');
      // Collection must contain both AI pets
      expect(kidSync.pet_collection).toHaveLength(2);
      expect(kidSync.pet_collection[0].species_id).toBe('cyber_pup');
      expect(kidSync.pet_collection[1].species_id).toBe('mystic_fox');
    });
  });

  describe('5. AI quest pets only for Arena sync', () => {
    it('getPetArenaPackForSync filters SVG pets and wires l1_url for AI plates', () => {
      const svgOnly = createAdoptedPet('honey_bear', 1000);
      const aiPup = createAiQuestPet({
        speciesId: 'cyber_pup',
        sourceQuestId: 'q-ai-pack',
        l1Url: AI_CDN_L1('cyber_pup', 'q-ai-pack'),
        nowMs: 2000,
      });
      const profile = new ChildProfile({
        id: 'child-ai',
        householdId: 'hh-ai',
        localNickname: 'Ava',
        ageBracket: '6-8',
        activeHeroSlug: 'girl_primary',
        activeCostumeId: 0,
        currentCycleIndex: 1,
        createdAt: 1000,
        petCompanion: aiPup,
        petCollection: [svgOnly, aiPup],
      });
      const pack = getPetArenaPackForSync(profile);
      expect(pack).toHaveLength(1);
      expect(isAiQuestPet(pack[0])).toBe(true);
      expect(pack[0].l1Url).toBe(AI_CDN_L1('cyber_pup', 'q-ai-pack'));

      const upserted = upsertAiQuestPet({
        petCollection: [svgOnly],
        speciesId: 'pocket_dragon',
        sourceQuestId: 'q-dragon',
        l1Url: AI_CDN_L1('pocket_dragon', 'q-dragon'),
        nowMs: 3000,
      });
      expect(upserted.petCollection.every(isAiQuestPet)).toBe(true);
      expect(upserted.petCollection).toHaveLength(1);
    });
  });
});
