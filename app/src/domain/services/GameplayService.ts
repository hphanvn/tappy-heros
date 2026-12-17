/**
 * Shared post-complete gameplay mutations (combo-quest boss).
 * Buddy hero-stage leveling is retired — Adventure Art (career look) is the
 * celebration reward. Nest Egg/Box capsules also retired.
 * Called from App.tsx after points are awarded.
 */

import { ChildProfile } from '../entities/ChildProfile.js';
import type { TaskDefinition, TaskExecution } from '../entities/ChoreTask.js';
import {
  applyComboQuestProgress,
  createMessyMonsterFromComboQuest,
  findComboQuest,
  isBossDefeated,
  isWeekendBossWindow,
  isoWeekId,
  livingAssigneesForQuest,
  type WeekendBoss,
} from '../entities/HeroProgression.js';
import {
  advancePetOnQuestComplete,
  isRealPetPlateUrl,
  resolveSpeciesIdForAiQuestPet,
  upsertAiQuestPet,
  type PetProgressionEvent,
  type PetSpeciesId,
} from '../pets/PetCompanion.js';
import { persistWeekendBoss } from '../../adapters/persistence/GameplayLocalStore.js';

/** Bounded history of completions already credited to a child's pets. */
export const MAX_APPLIED_PET_COMPLETION_KEYS = 64;

/**
 * Deterministic PRNG in [0, 1) seeded by an opaque string (xmur3 + mulberry32).
 * Guarantees identical pet IDs/selections when processing the same event on either parent.
 */
export function createDeterministicRng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  let a = (h ^ (h >>> 16)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GameplayCompleteResult {
  children: ChildProfile[];
  weekendBoss: WeekendBoss | null;
  bossJustDefeated: boolean;
  /** True when `completionId` was already credited, so nothing changed. */
  alreadyApplied?: boolean;
  petEvent?: PetProgressionEvent;
}

/** Mint / refresh an Arena AI pet from a ready CDN evolution plate. */
export function mintAiQuestPetFromEvolution(opts: {
  children: ChildProfile[];
  childId: string;
  questId: string;
  l1Url?: string;
  l1Sha256?: string;
  l1Bytes?: number;
  gearedUrl?: string;
  previewDataUrl?: string;
  classLabel?: string;
  preferredSpeciesId?: PetSpeciesId;
  nowMs?: number;
}): { children: ChildProfile[]; petEvent?: PetProgressionEvent } {
  if (!isRealPetPlateUrl(opts.l1Url)) {
    return { children: opts.children };
  }
  const nowMs = opts.nowMs ?? Date.now();
  let petEvent: PetProgressionEvent | undefined;
  const children = opts.children.map((c) => {
    if (c.id !== opts.childId) return c;
    const raw = c.toJSON();
    const speciesId = resolveSpeciesIdForAiQuestPet({
      classLabel: opts.classLabel,
      l1Url: opts.l1Url,
      preferredSpeciesId: opts.preferredSpeciesId || raw.petCompanion?.speciesId,
      sourceQuestId: opts.questId,
    });
    const minted = upsertAiQuestPet({
      petCollection: raw.petCollection,
      currentPet: raw.petCompanion,
      speciesId,
      sourceQuestId: opts.questId,
      l1Url: opts.l1Url!,
      l1Sha256: opts.l1Sha256,
      l1Bytes: opts.l1Bytes,
      gearedUrl: opts.gearedUrl,
      previewDataUrl: opts.previewDataUrl,
      nowMs,
    });
    if (minted.isNew) petEvent = minted.event;
    return new ChildProfile({
      ...raw,
      petCompanion: minted.activePet,
      petCollection: minted.petCollection,
      activePetId: minted.activePet.id,
    });
  });
  return { children, ...(petEvent ? { petEvent } : {}) };
}

export function applyGameplayAfterQuestComplete(opts: {
  children: ChildProfile[];
  childId: string;
  questId: string;
  pointsAfterAward: number;
  executions: TaskExecution[];
  weekendBoss: WeekendBoss | null;
  completedAtMs?: number;
  completionId?: string;
  random?: () => number;
}): GameplayCompleteResult {
  const completedAt = opts.completedAtMs ?? Date.now();
  void opts.pointsAfterAward; // points still awarded by ledger; stage no longer levels
  const completionKey = opts.completionId?.trim();

  let petEvent: PetProgressionEvent | undefined;
  let alreadyApplied = false;

  // Advance Pet Companion gameplay for existing AI quest pets only.
  // New Arena pets are minted via upsertAiQuestPet when CDN L1 is ready
  // (NFC complete or Approve) — never invent SVG/chibi fillers here.
  let children = opts.children.map((c) => {
    if (c.id !== opts.childId) return c;
    const raw = c.toJSON();
    const appliedKeys = raw.appliedPetCompletionKeys ?? [];
    if (completionKey && appliedKeys.includes(completionKey)) {
      alreadyApplied = true;
      return c;
    }
    const progressedPet = advancePetOnQuestComplete({
      currentPet: raw.petCompanion,
      petCollection: raw.petCollection,
      nowMs: completedAt,
      random: opts.random,
    });
    petEvent = progressedPet.event;
    return new ChildProfile({
      ...raw,
      ...(progressedPet.activePet
        ? {
            petCompanion: progressedPet.activePet,
            petCollection: progressedPet.petCollection,
            activePetId: progressedPet.activePet.id,
          }
        : {}),
      ...(completionKey
        ? {
            appliedPetCompletionKeys: [...appliedKeys, completionKey].slice(
              -MAX_APPLIED_PET_COMPLETION_KEYS
            ),
          }
        : {}),
    });
  });

  let weekendBoss = opts.weekendBoss;
  let bossJustDefeated = false;

  // Combo-quest model: only the combo quest advances / defeats the boss.
  if (
    !alreadyApplied &&
    weekendBoss &&
    !isBossDefeated(weekendBoss) &&
    weekendBoss.comboQuestId &&
    weekendBoss.comboQuestId === opts.questId
  ) {
    const assignees =
      weekendBoss.assigneeIds && weekendBoss.assigneeIds.length > 0
        ? weekendBoss.assigneeIds
        : children.map((c) => c.id);
    const completedAssigneeIds = [
      ...new Set(
        opts.executions
          .filter(
            (e) =>
              e.status !== 'REVOKED' &&
              e.taskId === opts.questId &&
              assignees.includes(e.childId)
          )
          .map((e) => e.childId)
      ),
      opts.childId,
    ];
    const progressed = applyComboQuestProgress({
      boss: weekendBoss,
      completedChildId: opts.childId,
      completedAssigneeIds,
      nowMs: completedAt,
    });
    weekendBoss = progressed.boss;
    bossJustDefeated = progressed.justDefeated;
    persistWeekendBoss(weekendBoss);
  }

  return {
    children,
    weekendBoss,
    bossJustDefeated,
    alreadyApplied,
    ...(petEvent ? { petEvent } : {}),
  };
}

/**
 * Spawn Messy Monster only when a weekend combo quest exists (≥5000 pts, 2+ kids).
 * No combo quest → no monster (clears stale auto-spawned bosses).
 */
export function ensureWeekendBoss(
  current: WeekendBoss | null,
  opts?: {
    tasks?: TaskDefinition[];
    livingChildIds?: string[];
    nowMs?: number;
  }
): WeekendBoss | null {
  const nowMs = opts?.nowMs ?? Date.now();
  const tasks = opts?.tasks ?? [];
  const livingChildIds = opts?.livingChildIds ?? [];

  if (!isWeekendBossWindow(nowMs)) {
    if (current && isBossDefeated(current)) return current;
    return current && current.comboQuestId ? current : null;
  }

  const weekId = isoWeekId(nowMs);
  const expectedId = `messy-${weekId}`;
  const combo = findComboQuest(tasks, livingChildIds);

  if (!combo) {
    if (current && current.id === expectedId && isBossDefeated(current)) return current;
    persistWeekendBoss(null);
    return null;
  }

  const assignees = livingAssigneesForQuest(combo, livingChildIds);
  if (
    current &&
    current.id === expectedId &&
    current.comboQuestId === combo.id &&
    current.hpMax > 0
  ) {
    const merged: WeekendBoss = {
      ...current,
      assigneeIds: current.assigneeIds?.length ? current.assigneeIds : assignees,
      episodeTitle: current.episodeTitle,
      episodeTagline: current.episodeTagline,
    };
    persistWeekendBoss(merged);
    return merged;
  }

  const boss = createMessyMonsterFromComboQuest({
    weekId,
    questId: combo.id,
    questPoints: combo.basePoints,
    assigneeIds: assignees,
    nowMs,
  });
  persistWeekendBoss(boss);
  return boss;
}
