/**
 * @file HouseholdQuestSync.ts
 * @description Pure builder for HOUSEHOLD_STATE_SYNC quest payloads.
 * Keeps App.tsx free of wire-shape math — see quest-system-architecture.md.
 */

import {
  isOneShotQuestSettledByParent,
  nextReminderUnixSeconds,
  repeatWeekdaysToMask,
  type TaskDefinition,
  type TaskExecution,
} from '../entities/ChoreTask.js';
import type { ChildProfile } from '../entities/ChildProfile.js';
import { collapseDuplicateChildNicknames } from '../entities/childNicknames.js';
import type { WeekendBoss } from '../entities/HeroProgression.js';
import { MilestoneReward } from '../entities/MilestoneReward.js';
import { getPhoneName } from '../entities/DeviceIdentity.js';
import { PointLedger } from '../entities/PointLedger.js';
import { evolutionSyncFragmentForChild } from '../evolution/syncWire.js';
import {
  deduplicatePetCollection,
  ensurePetId,
  getPetSpecies,
  isAiQuestPet,
  type PetCompanionState,
} from '../pets/PetCompanion.js';
import type { EvolutionSyncWire } from '../evolution/types.js';
import { MQTT_SOFT_BUDGET_BYTES, utf8ByteLength } from '../evolution/mqttBudget.js';

export interface HouseholdQuestSyncInput {
  children: ChildProfile[];
  tasks: TaskDefinition[];
  executions: TaskExecution[];
  /** Per-child point balance (closed economy ledger). */
  pointsForChild: (childId: string) => number;
  weekendBoss?: WeekendBoss | null;
  requestId?: string;
  /** Minutes east of UTC; defaults to device local offset. */
  tzOffsetMinutes?: number;
  /** Epoch ms for reminder/completion-day math (defaults to Date.now()). */
  nowMs?: number;
}

export type HouseholdStateSyncBody = {
  schema_version: 3;
  version: 3;
  request_id?: string;
  timestamp?: number;
  /** Minutes east of UTC — hub glass clock when kids have no quests yet. */
  tz_offset_minutes: number;
  /** Civil local unix-like epoch for glass HH:MM (display with tz=0). */
  phone_local_epoch: number;
  /** Friendly phone / companion device name shown on hub glass. */
  phone_name?: string;
  children: Array<Record<string, unknown>>;
  weekend_boss?: Record<string, unknown>;
};

function nextRewardTitle(childId: string, points: number): string {
  const defaults = MilestoneReward.getDefaultMilestonesForChild(childId);
  const next = defaults.find((m) => points < m.pointThreshold) ?? defaults[defaults.length - 1];
  return next?.physicalRewardTitle ?? 'Mystery Reward';
}

function cappedChildPoints(raw: number): number {
  const capped = Math.max(0, Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, Math.floor(raw)));
  return capped >= PointLedger.TOTAL_HOUSEHOLD_ECONOMY ? 0 : capped;
}

function completedToday(
  executions: TaskExecution[],
  childId: string,
  taskId: string,
  now: Date
): boolean {
  const today = now.toDateString();
  return executions.some(
    (e) =>
      e.childId === childId &&
      e.taskId === taskId &&
      e.status !== 'REVOKED' &&
      new Date(e.completedAt).toDateString() === today
  );
}

/**
 * Exact Pet Arena shelf for a child — AI quest pets only (real CDN L1).
 * Hub Collection MUST mirror this list 1:1. Never SVG/chibi fillers.
 */
export function getPetArenaPackForSync(child: ChildProfile): PetCompanionState[] {
  const raw = [...(child.petCollection ?? [])];
  if (child.petCompanion) {
    const active = ensurePetId(child.petCompanion);
    const activeKey = active.id || active.speciesId;
    if (activeKey && !raw.some((p) => (p.id || p.speciesId) === activeKey)) {
      raw.push(active);
    }
  }
  return deduplicatePetCollection(raw.map(ensurePetId)).filter(isAiQuestPet);
}

/** Hub `kMaxPetCollectionPerChild`: entries past this are dropped on the glass. */
export const HUB_PET_COLLECTION_CAP = 16;

/**
 * Pack entries the hub can store: the active pet always, then the newest others.
 * Order otherwise follows the Arena shelf.
 */
export function capPetPackForHub(
  pack: PetCompanionState[],
  activePetId: string | undefined,
  cap: number = HUB_PET_COLLECTION_CAP
): PetCompanionState[] {
  if (pack.length <= cap) return pack;
  const active = activePetId ? pack.find((p) => p.id === activePetId) : undefined;
  const keep = new Set<PetCompanionState>(active ? [active] : []);
  const newestFirst = [...pack].sort((a, b) => (b.adoptedAt ?? 0) - (a.adoptedAt ?? 0));
  for (const p of newestFirst) {
    if (keep.size >= cap) break;
    keep.add(p);
  }
  return pack.filter((p) => keep.has(p));
}

function petWireFields(
  pet: PetCompanionState,
  opts?: { includeSkills?: boolean; packEntry?: boolean }
): Record<string, unknown> {
  const packEntry = opts?.packEntry === true;
  return {
    ...(pet.id ? { pet_id: pet.id } : {}),
    species_id: pet.speciesId,
    adopted_at: pet.adoptedAt,
    quests_completed: pet.questsCompletedWithPet ?? 0,
    special_unlocked: pet.specialSkillUnlocked,
    ...(pet.customNickname ? { nickname: pet.customNickname } : {}),
    ...(pet.sourceQuestId ? { source_quest_id: pet.sourceQuestId } : {}),
    ...(pet.l1Url ? { l1_url: pet.l1Url } : {}),
    ...(pet.l1Url && pet.l1Sha256 ? { l1_sha256: pet.l1Sha256 } : {}),
    ...(pet.l1Url && pet.l1Bytes ? { l1_bytes: pet.l1Bytes } : {}),
    // Collection draws L1 only; Geared stays on pet_companion to fit the sync budget.
    ...(!packEntry && pet.gearedUrl ? { geared_url: pet.gearedUrl } : {}),
    ...(opts?.includeSkills
      ? { unlocked_basic_skills: pet.unlockedBasicSkillIds ?? [] }
      : {}),
  };
}

/**
 * Force quest celebration art onto the child's active Pet Arena companion so
 * hub Executing / complete plates cannot stay on a stale career character.
 */
function alignEvolutionWireWithActivePet(
  evolution: EvolutionSyncWire | undefined,
  activePet: PetCompanionState | undefined,
  childId: string,
  questId: string
): EvolutionSyncWire | undefined {
  if (!evolution || !activePet) return evolution;
  // Never invent hub.local synth URLs — Arena / Collection only carry real CDN plates.
  void childId;
  void questId;
  const species = activePet.speciesId;
  const label = (
    activePet.customNickname?.trim() || getPetSpecies(species).name
  ).slice(0, 16);
  const congrats = `${label} is proud of you!`.slice(0, 36);
  const evoL1 = evolution.assets?.l1?.url;
  const evoGeared = evolution.assets?.geared?.url;
  const l1Url =
    (activePet.l1Url && isAiQuestPet(activePet) ? activePet.l1Url : undefined) ||
    (evoL1 && !evoL1.includes('hub.local') ? evoL1 : undefined);
  const gearedUrl =
    (activePet.gearedUrl && !activePet.gearedUrl.includes('hub.local')
      ? activePet.gearedUrl
      : undefined) ||
    (evoGeared && !evoGeared.includes('hub.local') ? evoGeared : undefined);
  if (!l1Url || !gearedUrl || !evolution.assets) {
    // Keep ready celebration wire without inventing synth URLs.
    return {
      ...evolution,
      class_label: label,
      congrats_line: congrats,
    };
  }

  return {
    ...evolution,
    class_label: label,
    congrats_line: congrats,
    assets: {
      l1: {
        ...evolution.assets.l1,
        url: l1Url,
      },
      geared: {
        ...evolution.assets.geared,
        url: gearedUrl,
      },
    },
  };
}

/**
 * Build the MQTT body for HOUSEHOLD_STATE_SYNC.
 * Unassigned quests (`assignedChildIds.length === 0`) are omitted per child.
 */
export function buildHouseholdStateSyncBody(
  input: HouseholdQuestSyncInput
): HouseholdStateSyncBody {
  const nowMs = input.nowMs ?? Date.now();
  const now = new Date(nowMs);
  const tz = input.tzOffsetMinutes ?? -now.getTimezoneOffset();

  // Never wire two identical nicknames — leftover twins still look like one kid twice on glass.
  const uniqueChildren = collapseDuplicateChildNicknames(input.children);

  const children = uniqueChildren.map((c) => {
    const currentPoints = cappedChildPoints(input.pointsForChild(c.id));
    const livingIds = uniqueChildren.map((child) => child.id);
    const arenaPack = getPetArenaPackForSync(c);
    const activePet =
      (c.activePetId
        ? arenaPack.find((p) => p.id === c.activePetId || p.speciesId === c.activePetId)
        : undefined) ||
      c.petCompanion ||
      arenaPack[0];

    const childQuests = input.tasks
      .filter((t) => t.isActive !== false)
      .filter((t) => t.assignedChildIds.includes(c.id))
      // One-shot + parent-approved completion → Review history only (off hub).
      .filter((t) => !isOneShotQuestSettledByParent(t, input.executions, livingIds))
      .flatMap((t) => {
        // I2: ready art normally required — but never drop a kid’s row while today’s
        // completion is open. Post-NFC silent sync must still carry is_completed;
        // omitting the row (#208) let hub/PWA completion state diverge.
        const doneToday = completedToday(input.executions, c.id, t.id, now);
        const completions = input.executions.filter(
          (e) => e.taskId === t.id && e.childId === c.id && e.status !== 'REVOKED'
        );
        const hasCompleted = completions.length > 0;
        const rawEvolution = evolutionSyncFragmentForChild(t.evolutionByChildId?.[c.id], {
          includeAssets: true,
          // Quest plates are celebration art, not Collection shelf entries.
          // Collection is pet_collection-only (see pet-companion-gameplay.md).
          inCollection: false,
        });
        const evolution = alignEvolutionWireWithActivePet(
          rawEvolution,
          activePet,
          c.id,
          t.id
        );
        if (!evolution && !doneToday && !hasCompleted) return [];
        return [
          {
            quest_id: t.id,
            quest_name: t.title,
            points: t.basePoints,
            start_time: nextReminderUnixSeconds(t.reminderTime, t.repeatWeekdays, nowMs),
            repeat_weekdays: repeatWeekdaysToMask(t.repeatWeekdays),
            tz_offset_minutes: tz,
            estimate_duration_minutes: t.estimateDurationMinutes ?? 15,
            has_voice_note: t.hasVoiceNote && Boolean(t.voiceNoteId),
            // Recurring: wire `is_completed` must stay false for the *next* occurrence
            // (`start_time` is already rolled forward). Sticky true + hub Add-Wins
            // permanently blocks tomorrow's due/auto-wake for that quest_id.
            is_completed: t.repeatWeekdays.length === 0 ? doneToday : false,
            voice_note_id: t.voiceNoteId,
            ...(t.voiceCdnUrl && t.voiceCdnUrl.startsWith('http')
              ? { voice_cdn_url: t.voiceCdnUrl }
              : {}),
            ...(evolution ? { evolution } : {}),
          },
        ];
      });

    return {
      child_id: c.id,
      name: c.localNickname,
      current_points: currentPoints,
      next_reward_name: nextRewardTitle(c.id, currentPoints),
      hero_type: c.activeHeroSlug || 'boy_primary',
      active_hero_slug: c.activeHeroSlug || 'boy_primary',
      // Buddy stage leveling retired — always stage 1 for hub standby art compat.
      hero_stage: 1,
      ...(activePet?.id || c.activePetId
        ? { active_pet_id: activePet?.id || c.activePetId }
        : {}),
      ...(c.questBandUid ? { quest_band_uid: c.questBandUid } : {}),
      // Exact Pet Arena mirror — sync whenever the arena shelf is non-empty.
      ...(activePet
        ? {
            pet_companion: petWireFields(activePet, { includeSkills: true }),
          }
        : {}),
      ...(arenaPack.length > 0
        ? {
            pet_collection: capPetPackForHub(arenaPack, activePet?.id || c.activePetId).map(
              (p) => petWireFields(p, { packEntry: true })
            ),
          }
        : {}),
      quests: childQuests,
    };
  });

  const utcSec = Math.floor(nowMs / 1000);
  const body: HouseholdStateSyncBody = {
    schema_version: 3,
    version: 3,
    timestamp: utcSec,
    tz_offset_minutes: tz,
    phone_local_epoch: utcSec + tz * 60,
    phone_name: getPhoneName(),
    ...(input.requestId ? { request_id: input.requestId } : {}),
    children,
  };

  fitPetPacksToBudget(body);

  const boss = input.weekendBoss;
  if (boss) {
    body.weekend_boss = {
      id: boss.id,
      name: boss.name,
      episode_title: boss.episodeTitle,
      episode_tagline: boss.episodeTagline,
      hp: boss.hp,
      hp_max: boss.hpMax,
      combo_active: boss.comboActive,
      active_until: boss.activeUntil,
      ...(boss.comboQuestId ? { combo_quest_id: boss.comboQuestId } : {}),
      ...(boss.assigneeIds && boss.assigneeIds.length
        ? { assignee_ids: boss.assigneeIds }
        : {}),
      ...(boss.defeatedAt ? { defeated_at: boss.defeatedAt } : {}),
    };
  }

  return body;
}

const PACK_OPTIONAL_FIELDS = [
  'l1_sha256',
  'l1_bytes',
  'adopted_at',
  'quests_completed',
  'special_unlocked',
] as const;
const PACK_FALLBACK_CAPS = [12, 8, 4, 1];

/**
 * Large households can exceed the hub RX budget on pet packs alone. Quests win:
 * first drop optional pack fields, then shrink each pack (active pet always kept).
 */
function fitPetPacksToBudget(body: HouseholdStateSyncBody): void {
  const fits = () => utf8ByteLength(JSON.stringify(body)) <= MQTT_SOFT_BUDGET_BYTES;
  if (fits()) return;
  for (const child of body.children) {
    const pack = child.pet_collection as Array<Record<string, unknown>> | undefined;
    if (!pack) continue;
    for (const entry of pack) {
      for (const f of PACK_OPTIONAL_FIELDS) delete entry[f];
    }
  }
  for (const cap of PACK_FALLBACK_CAPS) {
    if (fits()) return;
    for (const child of body.children) {
      const pack = child.pet_collection as Array<Record<string, unknown>> | undefined;
      if (!pack || pack.length <= cap) continue;
      const activeId = child.active_pet_id;
      const active = pack.find((e) => e.pet_id === activeId);
      const rest = pack.filter((e) => e !== active);
      const othersKept = cap > 1 ? rest.slice(-(cap - 1)) : [];
      const kept = active ? [active, ...othersKept] : rest.slice(-cap);
      child.pet_collection = pack.filter((e) => kept.includes(e));
    }
  }
}

/** Quest rows actually present on the HOUSEHOLD_STATE_SYNC wire. */
export function countWiredHubQuests(body: HouseholdStateSyncBody): number {
  return body.children.reduce((n, child) => {
    const quests = child.quests;
    return n + (Array.isArray(quests) ? quests.length : 0);
  }, 0);
}

/**
 * Living assignee slots that would sync if adventure art were ready (I2).
 * Used to detect false-success sync: ACK ok but hub still has no quests.
 */
export function countAssignableHubQuestSlots(input: {
  children: ChildProfile[];
  tasks: TaskDefinition[];
  executions: TaskExecution[];
}): number {
  const livingIds = input.children.map((c) => c.id);
  let slots = 0;
  for (const task of input.tasks) {
    if (!task.isActive) continue;
    if (isOneShotQuestSettledByParent(task, input.executions, livingIds)) continue;
    for (const childId of task.assignedChildIds) {
      if (livingIds.includes(childId)) slots += 1;
    }
  }
  return slots;
}

/** Parent-facing quick-start templates — fun, short titles kids recognize. */
export const QUICK_QUEST_TEMPLATES: ReadonlyArray<{
  title: string;
  reminderTime: string;
  estimateDurationMinutes: number;
  basePoints: number;
  iconSlug: string;
}> = [
  {
    title: 'Brush teeth',
    reminderTime: '07:30',
    estimateDurationMinutes: 5,
    basePoints: 50,
    iconSlug: 'star',
  },
  {
    title: 'Make your bed',
    reminderTime: '08:00',
    estimateDurationMinutes: 10,
    basePoints: 50,
    iconSlug: 'star',
  },
  {
    title: 'Put toys away',
    reminderTime: '17:00',
    estimateDurationMinutes: 15,
    basePoints: 75,
    iconSlug: 'star',
  },
  {
    title: 'Homework time',
    reminderTime: '16:00',
    estimateDurationMinutes: 30,
    basePoints: 100,
    iconSlug: 'star',
  },
  {
    title: 'Read a book',
    reminderTime: '19:00',
    estimateDurationMinutes: 20,
    basePoints: 60,
    iconSlug: 'book',
  },
  {
    title: 'Help set table',
    reminderTime: '18:00',
    estimateDurationMinutes: 10,
    basePoints: 40,
    iconSlug: 'utensils',
  },
  {
    title: 'Practice instrument',
    reminderTime: '16:30',
    estimateDurationMinutes: 20,
    basePoints: 75,
    iconSlug: 'music',
  },
  {
    title: 'Pack school bag',
    reminderTime: '20:00',
    estimateDurationMinutes: 10,
    basePoints: 40,
    iconSlug: 'backpack',
  },
];
