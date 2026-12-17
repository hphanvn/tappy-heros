import { describe, expect, it } from 'vitest';
import {
  buildHouseholdStateSyncBody,
  countAssignableHubQuestSlots,
  countWiredHubQuests,
  getPetArenaPackForSync,
  QUICK_QUEST_TEMPLATES,
} from '../domain/services/HouseholdQuestSync.js';
import {
  ALL_WEEKDAYS,
  type TaskDefinition,
  type TaskExecution,
} from '../domain/entities/ChoreTask.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import type { EvolutionClassId, TaskEvolutionState } from '../domain/evolution/types.js';
import { createAiQuestPet, isAiQuestPet } from '../domain/pets/PetCompanion.js';

const AI_CDN_L1 = (species: string, questId: string) =>
  `https://cdn.example/evo/${species}/${questId}/l1.bin`;
const AI_CDN_GEARED = (species: string, questId: string) =>
  `https://cdn.example/evo/${species}/${questId}/geared.bin`;

function child(id: string, name: string, band?: string): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh-1',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 0,
    createdAt: Date.now(),
    ...(band ? { questBandUid: band } : {}),
  });
}

function readyEvo(
  classId: EvolutionClassId,
  classLabel: string
): TaskEvolutionState {
  return {
    status: 'ready',
    classId,
    classLabel,
    updatedAt: Date.now(),
    manifest: {
      schemaVersion: 1,
      status: 'ready',
      classId,
      classLabel,
      manifestVersion: 1,
      congratsLine: 'Nice!',
      plate: { w: 160, h: 240, cf: 'RGB565A8' },
      assets: {
        l1: { url: 'https://cdn.example/l1.bin', sha256: 'a'.repeat(64), bytes: 10 },
        geared: { url: 'https://cdn.example/g.bin', sha256: 'b'.repeat(64), bytes: 10 },
      },
    },
  };
}

function task(
  partial: Partial<TaskDefinition> & Pick<TaskDefinition, 'id' | 'assignedChildIds'>
): TaskDefinition {
  return {
    householdId: 'hh-1',
    category: 'CUSTOM',
    title: 'Brush teeth',
    basePoints: 50,
    cooldownSeconds: 0,
    estimateDurationMinutes: 15,
    iconSlug: 'star',
    isActive: true,
    reminderTime: '08:00',
    repeatWeekdays: [...ALL_WEEKDAYS],
    hasVoiceNote: false,
    ...partial,
  };
}

describe('buildHouseholdStateSyncBody', () => {
  it('fans quests only to assigned kids and omits unassigned', () => {
    const leo = child('c-leo', 'Leo', '04AABBCC');
    const mia = child('c-mia', 'Mia');
    const shared = task({
      id: 'q1',
      assignedChildIds: ['c-leo', 'c-mia'],
      title: 'Brush teeth',
      evolutionByChildId: {
        'c-leo': readyEvo('WARRIOR', 'Firefighter'),
        'c-mia': readyEvo('MAGE', 'Scientist'),
      },
    });
    const unassigned = task({ id: 'q2', assignedChildIds: [], title: 'Ghost' });
    const leoOnly = task({
      id: 'q3',
      assignedChildIds: ['c-leo'],
      title: 'Make bed',
      evolutionByChildId: {
        'c-leo': readyEvo('WARRIOR', 'Explorer'),
      },
    });

    const body = buildHouseholdStateSyncBody({
      children: [leo, mia],
      tasks: [shared, unassigned, leoOnly],
      executions: [],
      pointsForChild: () => 0,
      tzOffsetMinutes: -420,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });

    expect(body.schema_version).toBe(3);
    expect(body.timestamp).toBe(Math.floor(Date.parse('2026-10-13T12:00:00Z') / 1000));
    expect(body.tz_offset_minutes).toBe(-420);
    expect(body.phone_local_epoch).toBe(Math.floor(Date.parse('2026-10-13T12:00:00Z') / 1000) - 420 * 60);
    const leoQuests = (body.children[0].quests as Array<{ quest_id: string }>).map(
      (q) => q.quest_id
    );
    const miaQuests = (body.children[1].quests as Array<{ quest_id: string }>).map(
      (q) => q.quest_id
    );
    expect(leoQuests).toEqual(['q1', 'q3']);
    expect(miaQuests).toEqual(['q1']);
    expect(body.children[0].quest_band_uid).toBe('04AABBCC');
    expect(body.children[1].quest_band_uid).toBeUndefined();
  });

  it('omits quests until adventure art is ready; includes evolution when ready', () => {
    const leo = child('c-leo', 'Leo');
    const pending = task({
      id: 'q-pending',
      assignedChildIds: ['c-leo'],
      title: 'Clean room',
      evolutionByChildId: {
        'c-leo': {
          status: 'awaiting_approval',
          classId: 'WARRIOR',
          classLabel: 'Firefighter',
          updatedAt: Date.now(),
        },
      },
    });
    const noArt = task({
      id: 'q-no-art',
      assignedChildIds: ['c-leo'],
      title: 'No look yet',
    });
    const ready = task({
      id: 'q-ready',
      assignedChildIds: ['c-leo'],
      title: 'Homework',
      evolutionByChildId: {
        'c-leo': readyEvo('MAGE', 'Scientist'),
      },
    });

    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [pending, noArt, ready],
      executions: [],
      pointsForChild: () => 0,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });
    const quests = body.children[0].quests as Array<{
      quest_id: string;
      evolution?: { status: string };
    }>;
    expect(quests.map((q) => q.quest_id)).toEqual(['q-ready']);
    expect(quests[0]?.evolution?.status).toBe('ready');
    expect(
      countAssignableHubQuestSlots({
        children: [leo],
        tasks: [pending, noArt, ready],
        executions: [],
      })
    ).toBe(3);
    expect(countWiredHubQuests(body)).toBe(1);
  });

  it('detects false-success sync: assignable slots but zero wired quests', () => {
    const leo = child('c-leo', 'Leo');
    const pendingOnly = task({
      id: 'q-pending',
      assignedChildIds: ['c-leo'],
      title: 'Clean room',
    });
    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [pendingOnly],
      executions: [],
      pointsForChild: () => 0,
    });
    expect(countAssignableHubQuestSlots({ children: [leo], tasks: [pendingOnly], executions: [] })).toBe(
      1
    );
    expect(countWiredHubQuests(body)).toBe(0);
  });

  it('shared multi-kid quest: only kids with ready art appear on hub', () => {
    const leo = child('c-leo', 'Leo', '04AABBCC');
    const mia = child('c-mia', 'Mia', '04BBCCDD');
    const shared = task({
      id: 'q-shared',
      assignedChildIds: ['c-leo', 'c-mia'],
      title: 'Brush teeth',
      evolutionByChildId: {
        'c-leo': readyEvo('WARRIOR', 'Firefighter'),
        'c-mia': {
          status: 'awaiting_approval',
          classId: 'MAGE',
          classLabel: 'Scientist',
          updatedAt: Date.now(),
        },
      },
    });
    const soloPending = task({
      id: 'q-mia-only',
      assignedChildIds: ['c-mia'],
      title: 'Homework',
      evolutionByChildId: {
        'c-mia': {
          status: 'generating',
          classId: 'MAGE',
          classLabel: 'Scientist',
          updatedAt: Date.now(),
        },
      },
    });
    const soloReady = task({
      id: 'q-leo-solo',
      assignedChildIds: ['c-leo'],
      title: 'Make bed',
      evolutionByChildId: {
        'c-leo': readyEvo('MAGE', 'Scientist'),
      },
    });

    const body = buildHouseholdStateSyncBody({
      children: [leo, mia],
      tasks: [shared, soloPending, soloReady],
      executions: [],
      pointsForChild: () => 0,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });

    const leoQuests = body.children[0].quests as Array<{
      quest_id: string;
      evolution?: { status: string };
    }>;
    const miaQuests = body.children[1].quests as Array<{
      quest_id: string;
      evolution?: { status: string };
    }>;
    expect(leoQuests.map((q) => q.quest_id)).toEqual(['q-shared', 'q-leo-solo']);
    expect(miaQuests.map((q) => q.quest_id)).toEqual([]);
    expect(leoQuests.every((q) => q.evolution?.status === 'ready')).toBe(true);
    // Total wire rows must equal ready-art assignee slots (2), not task count (3).
    const totalWired = leoQuests.length + miaQuests.length;
    expect(totalWired).toBe(2);
  });

  it('keeps completed-today rows on the wire even without ready art', () => {
    const leo = child('c-leo', 'Leo');
    const noArt = task({
      id: 'q-done',
      assignedChildIds: ['c-leo'],
      title: 'Brush teeth',
      repeatWeekdays: [],
    });
    const todayMs = Date.parse('2026-10-13T15:00:00Z');
    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [noArt],
      executions: [
        {
          executionId: 'e1',
          childId: 'c-leo',
          taskId: 'q-done',
          completedAt: todayMs,
          pointsAwarded: 50,
          status: 'PENDING_APPROVAL',
          idempotencyKey: 'e1',
        },
      ],
      pointsForChild: () => 50,
      nowMs: todayMs,
      tzOffsetMinutes: 0,
    });
    const quests = body.children[0].quests as Array<{
      quest_id: string;
      is_completed: boolean;
      evolution?: unknown;
    }>;
    expect(quests).toHaveLength(1);
    expect(quests[0].quest_id).toBe('q-done');
    expect(quests[0].is_completed).toBe(true);
    expect(quests[0].evolution).toBeUndefined();
  });

  it('omits one-shot quests after parent approval (Review history only)', () => {
    const leo = child('c-leo', 'Leo');
    const oneShot = task({
      id: 'q-once',
      assignedChildIds: ['c-leo'],
      title: 'Park picnic',
      repeatWeekdays: [],
      evolutionByChildId: {
        'c-leo': readyEvo('WARRIOR', 'Firefighter'),
      },
    });
    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [oneShot],
      executions: [
        {
          executionId: 'e1',
          childId: 'c-leo',
          taskId: 'q-once',
          completedAt: Date.parse('2026-10-13T15:00:00Z'),
          pointsAwarded: 50,
          status: 'APPROVED',
          idempotencyKey: 'e1',
        },
      ],
      pointsForChild: () => 50,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T16:00:00Z'),
    });
    expect(body.children[0].quests).toEqual([]);
  });

  it('keeps recurring is_completed false so next occurrence can due', () => {
    const leo = child('c-leo', 'Leo');
    const t = task({
      id: 'q1',
      assignedChildIds: ['c-leo'],
      evolutionByChildId: { 'c-leo': readyEvo('WARRIOR', 'Firefighter') },
    }); // ALL_WEEKDAYS
    const todayMs = Date.parse('2026-10-13T15:00:00Z');
    const executions: TaskExecution[] = [
      {
        executionId: 'e1',
        childId: 'c-leo',
        taskId: 'q1',
        completedAt: todayMs,
        pointsAwarded: 50,
        status: 'APPROVED',
        idempotencyKey: 'e1',
      },
    ];

    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [t],
      executions,
      pointsForChild: () => 50,
      nowMs: todayMs,
      tzOffsetMinutes: 0,
    });

    const quests = body.children[0].quests as Array<{ is_completed: boolean }>;
    expect(quests[0].is_completed).toBe(false);
  });

  it('marks one-shot is_completed from today executions (still pending Review)', () => {
    const leo = child('c-leo', 'Leo');
    const t = task({
      id: 'q1',
      assignedChildIds: ['c-leo'],
      repeatWeekdays: [],
      evolutionByChildId: { 'c-leo': readyEvo('WARRIOR', 'Firefighter') },
    });
    const todayMs = Date.parse('2026-10-13T15:00:00Z');
    // PENDING_APPROVAL stays on Quests/hub; APPROVED one-shots are omitted (Review only).
    const executions: TaskExecution[] = [
      {
        executionId: 'e1',
        childId: 'c-leo',
        taskId: 'q1',
        completedAt: todayMs,
        pointsAwarded: 50,
        status: 'PENDING_APPROVAL',
        idempotencyKey: 'e1',
      },
    ];

    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [t],
      executions,
      pointsForChild: () => 50,
      nowMs: todayMs,
      tzOffsetMinutes: 0,
    });

    const quests = body.children[0].quests as Array<{ is_completed: boolean }>;
    expect(quests).toHaveLength(1);
    expect(quests[0].is_completed).toBe(true);
  });

  it('keeps quest evolution in_collection=false — hub Collection is pet_collection only', () => {
    const leo = child('c-leo', 'Leo');
    const t = task({
      id: 'q1',
      assignedChildIds: ['c-leo'],
      evolutionByChildId: { 'c-leo': readyEvo('WARRIOR', 'Firefighter') },
    });
    const nowMs = Date.parse('2026-10-13T12:00:00Z');

    const bodyBefore = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [t],
      executions: [],
      pointsForChild: () => 0,
      nowMs,
      tzOffsetMinutes: 0,
    });
    const questsBefore = bodyBefore.children[0].quests as Array<{
      quest_id: string;
      evolution?: { status: string; assets?: unknown; class_id?: string; in_collection?: boolean };
    }>;
    expect(questsBefore[0].evolution?.status).toBe('ready');
    expect(questsBefore[0].evolution?.class_id).toBe('WARRIOR');
    expect(questsBefore[0].evolution?.in_collection).toBe(false);
    expect(questsBefore[0].evolution?.assets).toBeDefined();

    // Completed today still prefetches assets for celebration — but does NOT mark the
    // quest plate as a Collection shelf entry (that shelf is the Pet Arena pack).
    const executions: TaskExecution[] = [
      {
        executionId: 'e1',
        childId: 'c-leo',
        taskId: 'q1',
        completedAt: nowMs,
        pointsAwarded: 50,
        status: 'PENDING_APPROVAL',
        idempotencyKey: 'e1',
      },
    ];
    const bodyAfter = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [t],
      executions,
      pointsForChild: () => 50,
      nowMs,
      tzOffsetMinutes: 0,
    });
    const questsAfter = bodyAfter.children[0].quests as Array<{
      quest_id: string;
      evolution?: { status: string; assets?: { l1: { url: string } }; in_collection?: boolean };
    }>;
    expect(questsAfter[0].evolution?.in_collection).toBe(false);
    expect(questsAfter[0].evolution?.assets).toBeDefined();
    expect(questsAfter[0].evolution?.assets?.l1?.url).toBe('https://cdn.example/l1.bin');
  });

  it('rewrites quest evolution URLs to the active Pet Arena species', () => {
    const leo = child('c-leo', 'Leo');
    leo.setPetCompanion(
      createAiQuestPet({
        speciesId: 'mystic_fox',
        sourceQuestId: 'q-brush',
        l1Url: AI_CDN_L1('mystic_fox', 'q-brush'),
        gearedUrl: AI_CDN_GEARED('mystic_fox', 'q-brush'),
        nowMs: 1700000000000,
        petId: 'pet_mystic_fox_ember',
      })
    );
    leo.petCompanion!.customNickname = 'Ember';
    leo.petCompanion!.questsCompletedWithPet = 2;
    leo.petCompanion!.unlockedBasicSkillIds = ['fox_spark'];
    const t = task({
      id: 'q-brush',
      assignedChildIds: ['c-leo'],
      evolutionByChildId: { 'c-leo': readyEvo('WARRIOR', 'Firefighter') },
    });
    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [t],
      executions: [],
      pointsForChild: () => 10,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
      tzOffsetMinutes: 0,
    });
    const quest = body.children[0].quests[0] as {
      evolution?: { class_label?: string; assets?: { l1: { url: string }; geared: { url: string } } };
    };
    expect(quest.evolution?.class_label).toBe('Ember');
    expect(quest.evolution?.assets?.l1.url).toContain('/mystic_fox/');
    expect(quest.evolution?.assets?.geared.url).toContain('/mystic_fox/');
  });

  it('serializes pet_companion and pet_collection on child and filters inactive quests', () => {
    const leo = child('c-leo', 'Leo');
    leo.setPetCompanion(
      createAiQuestPet({
        speciesId: 'cyber_pup',
        sourceQuestId: 'q-active',
        l1Url: AI_CDN_L1('cyber_pup', 'q-active'),
        gearedUrl: AI_CDN_GEARED('cyber_pup', 'q-active'),
        nowMs: 1700000000000,
        petId: 'pet_cyber_pup_sparky',
      })
    );
    leo.petCompanion!.customNickname = 'Sparky';
    leo.petCompanion!.questsCompletedWithPet = 4;
    leo.petCompanion!.unlockedBasicSkillIds = ['pup_dance', 'pup_highfive'];
    leo.petCompanion!.specialSkillQuestProgress = 2;

    const activeTask = task({
      id: 'q-active',
      assignedChildIds: ['c-leo'],
      title: 'Active quest',
      isActive: true,
      evolutionByChildId: {
        'c-leo': readyEvo('WARRIOR', 'Firefighter'),
      },
    });

    const pausedTask = task({
      id: 'q-paused',
      assignedChildIds: ['c-leo'],
      title: 'Paused quest',
      isActive: false,
      evolutionByChildId: {
        'c-leo': readyEvo('MAGE', 'Scientist'),
      },
    });

    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [activeTask, pausedTask],
      executions: [],
      pointsForChild: () => 100,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });

    const childWire = body.children[0] as {
      child_id: string;
      pet_companion?: { species_id: string; nickname?: string; quests_completed: number };
      pet_collection?: Array<{ species_id: string }>;
      quests: Array<{ quest_id: string }>;
    };

    expect(childWire.pet_companion).toBeDefined();
    expect(childWire.pet_companion?.species_id).toBe('cyber_pup');
    expect(childWire.pet_companion?.nickname).toBe('Sparky');
    expect(childWire.pet_companion?.quests_completed).toBe(4);
    expect(childWire.pet_collection).toHaveLength(1);
    expect(childWire.pet_collection?.[0].species_id).toBe('cyber_pup');

    // Paused task must NOT be included on the wire
    expect(childWire.quests.map((q) => q.quest_id)).toEqual(['q-active']);
  });

  it('serializes full multi-pet pet_collection shelf on child for hub collection sync', () => {
    const leo = child('c-leo', 'Leo');
    const pup = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-pup',
      l1Url: AI_CDN_L1('cyber_pup', 'q-pup'),
      gearedUrl: AI_CDN_GEARED('cyber_pup', 'q-pup'),
      nowMs: 1700000000000,
    });
    pup.customNickname = 'Sparky';
    pup.questsCompletedWithPet = 4;
    pup.unlockedBasicSkillIds = ['pup_dance'];
    pup.specialSkillQuestProgress = 1;
    leo.setPetCompanion(pup);

    const kitty = createAiQuestPet({
      speciesId: 'cloud_kitty',
      sourceQuestId: 'q-kitty',
      l1Url: AI_CDN_L1('cloud_kitty', 'q-kitty'),
      gearedUrl: AI_CDN_GEARED('cloud_kitty', 'q-kitty'),
      nowMs: 1700000100000,
    });
    kitty.customNickname = 'Mochi';
    kitty.questsCompletedWithPet = 2;
    kitty.unlockedBasicSkillIds = ['kit_purr'];
    leo.setPetCompanion(kitty);

    const dragon = createAiQuestPet({
      speciesId: 'pocket_dragon',
      sourceQuestId: 'q-dragon',
      l1Url: AI_CDN_L1('pocket_dragon', 'q-dragon'),
      gearedUrl: AI_CDN_GEARED('pocket_dragon', 'q-dragon'),
      nowMs: 1700000200000,
    });
    dragon.customNickname = 'Ignis';
    dragon.questsCompletedWithPet = 1;
    leo.setPetCompanion(dragon);

    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [],
      executions: [],
      pointsForChild: () => 50,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });

    const childWire = body.children[0] as {
      pet_companion?: { species_id: string };
      pet_collection?: Array<{ species_id: string }>;
    };
    expect(childWire.pet_companion?.species_id).toBe('pocket_dragon');
    expect(childWire.pet_collection).toHaveLength(3);
    expect(childWire.pet_collection?.map((p) => p.species_id)).toEqual([
      'cyber_pup',
      'cloud_kitty',
      'pocket_dragon',
    ]);
  });

  it('syncs arena pack pets even when quests_completed is still 0 (exact arena mirror)', () => {
    const maya = child('c-maya', 'Maya');
    const pup = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-maya-pup',
      l1Url: AI_CDN_L1('cyber_pup', 'q-maya-pup'),
      gearedUrl: AI_CDN_GEARED('cyber_pup', 'q-maya-pup'),
      nowMs: 1700000000000,
    });
    pup.customNickname = 'Sparky';
    pup.questsCompletedWithPet = 0;
    pup.unlockedBasicSkillIds = [];
    maya.setPetCompanion(pup);

    const body = buildHouseholdStateSyncBody({
      children: [maya],
      tasks: [],
      executions: [],
      pointsForChild: () => 0,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });

    const childWire = body.children[0] as {
      pet_companion?: { species_id: string; quests_completed: number; l1_url?: string };
      pet_collection?: Array<{ species_id: string; l1_url?: string }>;
    };
    expect(childWire.pet_companion?.species_id).toBe('cyber_pup');
    expect(childWire.pet_companion?.quests_completed).toBe(0);
    expect(childWire.pet_collection).toHaveLength(1);
    expect(childWire.pet_collection?.[0].species_id).toBe('cyber_pup');
  });

  it('getPetArenaPackForSync is AI-only and wires l1_url on HOUSEHOLD_STATE_SYNC', () => {
    const leo = child('c-leo', 'Leo');
    const ai = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-wire',
      l1Url: AI_CDN_L1('cyber_pup', 'q-wire'),
      gearedUrl: AI_CDN_GEARED('cyber_pup', 'q-wire'),
      nowMs: 1700000000000,
    });
    leo.setPetCompanion(ai);
    const pack = getPetArenaPackForSync(leo);
    expect(pack.every(isAiQuestPet)).toBe(true);
    expect(pack[0]?.l1Url).toBe(AI_CDN_L1('cyber_pup', 'q-wire'));

    const body = buildHouseholdStateSyncBody({
      children: [leo],
      tasks: [],
      executions: [],
      pointsForChild: () => 0,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-13T12:00:00Z'),
    });
    const childWire = body.children[0] as {
      pet_collection?: Array<{ l1_url?: string; source_quest_id?: string }>;
    };
    expect(childWire.pet_collection?.[0]?.l1_url).toBe(AI_CDN_L1('cyber_pup', 'q-wire'));
    expect(childWire.pet_collection?.[0]?.source_quest_id).toBe('q-wire');
  });
});

describe('QUICK_QUEST_TEMPLATES', () => {
  it('ships short kid-friendly starters', () => {
    expect(QUICK_QUEST_TEMPLATES.length).toBeGreaterThanOrEqual(3);
    expect(QUICK_QUEST_TEMPLATES.every((t) => t.title.length > 0 && t.reminderTime)).toBe(
      true
    );
  });
});
