import { describe, it, expect } from 'vitest';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../domain/entities/ChoreTask.js';
import {
  advancePetOnQuestComplete,
  createAdoptedPet,
  createAiQuestPet,
  deduplicatePetCollection,
} from '../domain/pets/PetCompanion.js';
import {
  applyGameplayAfterQuestComplete,
  mintAiQuestPetFromEvolution,
} from '../domain/services/GameplayService.js';
import {
  buildHouseholdStateSyncBody,
  capPetPackForHub,
  HUB_PET_COLLECTION_CAP,
} from '../domain/services/HouseholdQuestSync.js';
import { MQTT_HARD_BUDGET_BYTES, utf8ByteLength } from '../domain/evolution/mqttBudget.js';

const L1 = (species: string, questId: string) =>
  `https://cdn.example/evo/${species}/${questId}/l1.bin`;
const SHA = 'ab'.repeat(32);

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
  });
}

function readyQuest(id: string, childId: string, species = 'cyber_pup'): TaskDefinition {
  return {
    id,
    householdId: 'hh-1',
    title: `Quest ${id}`,
    category: 'CUSTOM',
    iconSlug: 'star',
    cooldownSeconds: 0,
    estimateDurationMinutes: 10,
    basePoints: 50,
    reminderTime: '08:00',
    repeatWeekdays: [],
    isActive: true,
    assignedChildIds: [childId],
    evolutionByChildId: {
      [childId]: {
        status: 'ready',
        classId: 'WARRIOR',
        classLabel: species,
        updatedAt: 1700000000000,
        manifest: {
          schemaVersion: 1,
          status: 'ready',
          classId: 'WARRIOR',
          classLabel: species,
          manifestVersion: 1,
          congratsLine: 'Nice!',
          plate: { w: 160, h: 240, cf: 'RGB565A8' },
          assets: {
            l1: { url: L1(species, id), sha256: SHA, bytes: 1234 },
            geared: { url: L1(species, id).replace('l1', 'geared'), sha256: SHA, bytes: 1 },
          },
        },
      },
    },
  } as unknown as TaskDefinition;
}

function packFor(children: ChildProfile[], tasks: TaskDefinition[], executions: TaskExecution[]) {
  const body = buildHouseholdStateSyncBody({
    children,
    tasks,
    executions,
    pointsForChild: () => 0,
    nowMs: 1700000000000,
  });
  return (body.children[0] as Record<string, unknown>).pet_collection as
    | Array<Record<string, unknown>>
    | undefined;
}

describe('PET-01: a new pet every quest, in Hub Collection only after that quest is finished', () => {
  it('a quest with ready art adds nothing to the pack until it is completed', () => {
    const leo = makeChild();
    const quest = readyQuest('q-brush', leo.id);
    expect(packFor([leo], [quest], [])).toBeUndefined();

    const minted = mintAiQuestPetFromEvolution({
      children: [leo],
      childId: leo.id,
      questId: quest.id,
      l1Url: L1('cyber_pup', quest.id),
      l1Sha256: SHA,
      l1Bytes: 1234,
      classLabel: 'cyber_pup',
    });
    const pack = packFor(minted.children, [quest], []);
    expect(pack).toHaveLength(1);
    expect(pack![0].source_quest_id).toBe('q-brush');
  });

  it('each finished quest hatches its own pet, while the other unfinished quests stay off the shelf', () => {
    let kids = [makeChild()];
    const quests = ['q1', 'q2', 'q3'].map((id) => readyQuest(id, 'c-leo'));
    for (const q of quests.slice(0, 2)) {
      kids = mintAiQuestPetFromEvolution({
        children: kids,
        childId: 'c-leo',
        questId: q.id,
        l1Url: L1('cyber_pup', q.id),
      }).children;
    }
    const pack = packFor(kids, quests, []);
    expect(pack!.map((p) => p.source_quest_id).sort()).toEqual(['q1', 'q2']);
    expect(kids[0].activePetId).toBe(kids[0].petCollection.find((p) => p.sourceQuestId === 'q2')?.id);
  });

  it('repeating a quest keeps the same pet and does not announce a new pet', () => {
    const first = mintAiQuestPetFromEvolution({
      children: [makeChild()],
      childId: 'c-leo',
      questId: 'q-daily',
      l1Url: L1('cyber_pup', 'q-daily'),
    });
    expect(first.petEvent?.type).toBe('pet_adopted');
    const again = mintAiQuestPetFromEvolution({
      children: first.children,
      childId: 'c-leo',
      questId: 'q-daily',
      l1Url: L1('cyber_pup', 'q-daily'),
    });
    expect(again.petEvent).toBeUndefined();
    expect(again.children[0].petCollection).toHaveLength(1);
  });
});

describe('PET-02: pet progress applies once per completion', () => {
  it('the same completion applied twice equals applying it once', () => {
    const minted = mintAiQuestPetFromEvolution({
      children: [makeChild()],
      childId: 'c-leo',
      questId: 'q1',
      l1Url: L1('cyber_pup', 'q1'),
    });
    const opts = {
      childId: 'c-leo',
      questId: 'q2',
      pointsAfterAward: 0,
      executions: [],
      weekendBoss: null,
      completionId: 'complete_c-leo_q2_2026-11-13',
    };
    const once = applyGameplayAfterQuestComplete({ ...opts, children: minted.children });
    expect(once.alreadyApplied).toBe(false);
    expect(once.petEvent?.type).toBe('basic_skill_unlocked');
    const twice = applyGameplayAfterQuestComplete({ ...opts, children: once.children });
    expect(twice.alreadyApplied).toBe(true);
    expect(twice.petEvent).toBeUndefined();
    expect(twice.children[0].petCompanion?.unlockedBasicSkillIds).toEqual(
      once.children[0].petCompanion?.unlockedBasicSkillIds
    );
  });

  it('keeps the applied-key history bounded', () => {
    let kids = mintAiQuestPetFromEvolution({
      children: [makeChild()],
      childId: 'c-leo',
      questId: 'q1',
      l1Url: L1('cyber_pup', 'q1'),
    }).children;
    for (let i = 0; i < 100; i++) {
      kids = applyGameplayAfterQuestComplete({
        children: kids,
        childId: 'c-leo',
        questId: `q${i}`,
        pointsAfterAward: 0,
        executions: [],
        weekendBoss: null,
        completionId: `k${i}`,
      }).children;
    }
    expect(kids[0].toJSON().appliedPetCompletionKeys).toHaveLength(64);
    expect(kids[0].toJSON().appliedPetCompletionKeys?.at(-1)).toBe('k99');
  });
});

describe('PET-03: a non-AI active pet never empties Arena', () => {
  it('promotes the newest AI pet and advances it', () => {
    const svg = createAdoptedPet('honey_bear', 1000);
    const older = createAiQuestPet({ speciesId: 'cyber_pup', sourceQuestId: 'a', l1Url: L1('cyber_pup', 'a'), nowMs: 2000 });
    const newer = createAiQuestPet({ speciesId: 'frost_fox', sourceQuestId: 'b', l1Url: L1('frost_fox', 'b'), nowMs: 3000 });
    const res = advancePetOnQuestComplete({ currentPet: svg, petCollection: [svg, older, newer] });
    expect(res.activePet?.id).toBe(newer.id);
    expect(res.activePet?.unlockedBasicSkillIds.length).toBe(2);
  });

  it('applyGameplayAfterQuestComplete keeps the active pet when nothing can advance', () => {
    const svg = createAdoptedPet('honey_bear', 1000);
    const kid = new ChildProfile({ ...makeChild().toJSON(), petCompanion: svg, activePetId: svg.id });
    const res = applyGameplayAfterQuestComplete({
      children: [kid],
      childId: kid.id,
      questId: 'q',
      pointsAfterAward: 0,
      executions: [],
      weekendBoss: null,
    });
    expect(res.children[0].activePetId).toBe(svg.id);
  });
});

describe('PET-04: pets of the same species stay separate', () => {
  it('never merges progress across two pups', () => {
    const trained = createAiQuestPet({ speciesId: 'cyber_pup', sourceQuestId: 'a', l1Url: L1('cyber_pup', 'a'), nowMs: 1000 });
    trained.unlockedBasicSkillIds = ['pup_dance', 'pup_highfive', 'x'];
    trained.specialSkillUnlocked = true;
    const fresh = createAiQuestPet({ speciesId: 'cyber_pup', sourceQuestId: 'b', l1Url: L1('cyber_pup', 'b'), nowMs: 2000 });
    const out = deduplicatePetCollection([trained, fresh]);
    expect(out).toHaveLength(2);
    const freshOut = out.find((p) => p.id === fresh.id)!;
    expect(freshOut.unlockedBasicSkillIds).toEqual(['pup_dance']);
    expect(freshOut.specialSkillUnlocked).toBe(false);
  });

  it('collapses two copies of the same quest pet', () => {
    const a = createAiQuestPet({ speciesId: 'cyber_pup', sourceQuestId: 'q', l1Url: L1('cyber_pup', 'q'), nowMs: 1000 });
    const b = createAiQuestPet({ speciesId: 'cyber_pup', sourceQuestId: 'q', l1Url: L1('cyber_pup', 'q'), nowMs: 2000 });
    expect(deduplicatePetCollection([a, b])).toHaveLength(1);
  });
});

describe('PET-06, COL-05, COL-08: pack entries the hub can use', () => {
  function bigPack(n: number) {
    return Array.from({ length: n }, (_, i) =>
      createAiQuestPet({
        speciesId: 'cyber_pup',
        sourceQuestId: `quest-with-a-long-identifier-${i}`,
        l1Url: `https://cdn.tappyheroes.example/evolution/household-0001/child-0001/quest-${i}/l1.bin`,
        l1Sha256: SHA,
        l1Bytes: 115200,
        gearedUrl: `https://cdn.tappyheroes.example/evolution/household-0001/child-0001/quest-${i}/geared.bin`,
        nowMs: 1000 + i,
      })
    );
  }

  it('always keeps the active pet when the pack is larger than the hub cap', () => {
    const pack = bigPack(20);
    const capped = capPetPackForHub(pack, pack[0].id);
    expect(capped).toHaveLength(HUB_PET_COLLECTION_CAP);
    expect(capped.some((p) => p.id === pack[0].id)).toBe(true);
    expect(capped.some((p) => p.id === pack[19].id)).toBe(true);
  });

  it('pack entries carry pet_id and the L1 hash, not the Geared URL', () => {
    const pack = bigPack(2);
    const kid = new ChildProfile({ ...makeChild().toJSON(), petCompanion: pack[1], petCollection: pack, activePetId: pack[1].id });
    const body = buildHouseholdStateSyncBody({ children: [kid], tasks: [], executions: [], pointsForChild: () => 0 });
    const wire = body.children[0] as Record<string, any>;
    for (const e of wire.pet_collection) {
      expect(e.pet_id).toBeTruthy();
      expect(e.l1_sha256).toBe(SHA);
      expect(e.l1_bytes).toBe(115200);
      expect(e.geared_url).toBeUndefined();
    }
    expect(wire.pet_companion.geared_url).toContain('geared.bin');
  });

  function household(kidCount: number, petsPerKid: number) {
    return Array.from({ length: kidCount }, (_, k) => {
      const pack = bigPack(petsPerKid);
      return new ChildProfile({
        ...makeChild(`child-${k}`, `Kid ${k}`).toJSON(),
        petCompanion: pack[0],
        petCollection: pack,
        activePetId: pack[0].id,
      });
    });
  }

  it('four children with full packs fit the hard sync budget and keep every active pet', () => {
    const kids = household(4, HUB_PET_COLLECTION_CAP);
    const body = buildHouseholdStateSyncBody({ children: kids, tasks: [], executions: [], pointsForChild: () => 0 });
    expect(utf8ByteLength(JSON.stringify(body))).toBeLessThan(MQTT_HARD_BUDGET_BYTES);
    body.children.forEach((c, i) => {
      const pack = c.pet_collection as Array<Record<string, unknown>>;
      expect(pack.some((e) => e.pet_id === kids[i].activePetId)).toBe(true);
    });
  });

  it('small households keep full pack entries', () => {
    const body = buildHouseholdStateSyncBody({ children: household(2, 6), tasks: [], executions: [], pointsForChild: () => 0 });
    for (const c of body.children) {
      const pack = c.pet_collection as Array<Record<string, unknown>>;
      expect(pack).toHaveLength(6);
      expect(pack.every((e) => e.l1_sha256 === SHA)).toBe(true);
    }
  });
});
