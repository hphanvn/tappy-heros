/**
 * Quest-facing Evolution API: start jobs per child, Approve/Reject for hub sync.
 */

import type { TaskDefinition } from '../entities/ChoreTask.js';
import { normalizeTaskDefinition } from '../entities/ChoreTask.js';
import type { ILlmProvider } from '../ports/ILlmProvider.js';
import type { IImageGenProvider } from '../ports/IImageGenProvider.js';
import type { ITtsProvider } from '../ports/ITtsProvider.js';
import type { IAssetTranscoder } from '../ports/IAssetTranscoder.js';
import type { IModerationProvider } from '../ports/IModerationProvider.js';
import type { IEvolutionMetrics } from '../ports/IEvolutionMetrics.js';
import type { IObjectStore } from '../ports/IObjectStore.js';
import { categoryHintFromTaskCategory } from './categoryHint.js';
import { alreadyHasDailyOutfitForStart } from './dailyOutfitSchedule.js';
import { EvolutionOrchestrator } from './EvolutionOrchestrator.js';
import { MemoryEvolutionJobStore } from './MemoryEvolutionJobStore.js';
import { evoDebug } from './evoDebug.js';
import { base64ToBytes } from './previewDataUrl.js';
import { rulesAssignClass } from './RulesClassAssigner.js';
import type { EvoImageAlias, EvolutionClassId, TaskEvolutionState } from './types.js';
import type { PetSpeciesId } from '../pets/PetCompanion.js';

/** Quest looks that still "own" a pet slot for uniqueness checks. */
const ACTIVE_QUEST_PET_STATUSES = new Set([
  'generating',
  'awaiting_approval',
  'ready',
]);

function decodeSeedPlate(
  dataUrl: string | undefined
): { bytes: Uint8Array; mime: string } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const m = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!m) return null;
  try {
    const bytes = base64ToBytes(m[2]!);
    if (!bytes?.byteLength) return null;
    return { bytes, mime: m[1]!.trim() || 'image/png' };
  } catch {
    return null;
  }
}

/** Collect career labels already used for one kid across quests (no repeats). */
export function usedClassLabelsForChild(
  tasks: ReadonlyArray<{
    evolutionByChildId?: Record<string, { classLabel?: string } | undefined>;
  }>,
  childId: string
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of tasks) {
    const label = t.evolutionByChildId?.[childId]?.classLabel?.trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

export type ActiveQuestPetRef = {
  taskId: string;
  classLabel: string;
  status: string;
};

/** Active quest pets for one kid (generating reservations + awaiting/ready looks). */
export function activeQuestPetsForChild(
  tasks: ReadonlyArray<{
    id?: string;
    evolutionByChildId?: Record<
      string,
      { classLabel?: string; status?: string } | undefined
    >;
  }>,
  childId: string
): ActiveQuestPetRef[] {
  const out: ActiveQuestPetRef[] = [];
  for (const t of tasks) {
    const evo = t.evolutionByChildId?.[childId];
    const label = evo?.classLabel?.trim();
    const status = evo?.status;
    if (!label || !status || !ACTIVE_QUEST_PET_STATUSES.has(status)) continue;
    if (!t.id) continue;
    out.push({ taskId: t.id, classLabel: label, status });
  }
  return out;
}

/** Labels that appear on more than one active quest for this kid. */
export function duplicateActiveQuestPetLabels(
  tasks: ReadonlyArray<{
    id?: string;
    evolutionByChildId?: Record<
      string,
      { classLabel?: string; status?: string } | undefined
    >;
  }>,
  childId: string
): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const pet of activeQuestPetsForChild(tasks, childId)) {
    const key = pet.classLabel.toLowerCase();
    const prev = counts.get(key);
    if (prev) prev.n += 1;
    else counts.set(key, { label: pet.classLabel, n: 1 });
  }
  return [...counts.values()].filter((x) => x.n > 1).map((x) => x.label);
}

/** True when every active quest for this kid has a distinct pet label. */
export function activeQuestPetsAreUniqueForChild(
  tasks: ReadonlyArray<{
    id?: string;
    evolutionByChildId?: Record<
      string,
      { classLabel?: string; status?: string } | undefined
    >;
  }>,
  childId: string
): boolean {
  return duplicateActiveQuestPetLabels(tasks, childId).length === 0;
}

/** Collect full history of class labels used for one kid across quests (with duplicates for rollover counts). */
export function allClassLabelsHistoryForChild(
  tasks: ReadonlyArray<{
    evolutionByChildId?: Record<string, { classLabel?: string } | undefined>;
  }>,
  childId: string
): string[] {
  const out: string[] = [];
  for (const t of tasks) {
    const label = t.evolutionByChildId?.[childId]?.classLabel?.trim();
    if (label) out.push(label);
  }
  return out;
}

export interface EvolutionServiceDeps {
  llm: ILlmProvider | null;
  image: IImageGenProvider;
  tts: ITtsProvider;
  transcoder: IAssetTranscoder;
  moderation?: IModerationProvider | null;
  metrics?: IEvolutionMetrics | null;
  objectStore?: IObjectStore | null;
  cdnBaseUrl?: string;
  /**
   * Default image alias (arch §0.6 Muse-primary).
   * Pass `evo-kit-only` / kill-switch to disable Muse without firmware flash.
   */
  defaultImageAlias?: EvoImageAlias;
}

/** Merge evolution state for one child onto the latest task in React/IDB. */
export type EvolutionChildPatcher = (
  taskId: string,
  childId: string,
  state: TaskEvolutionState
) => void;

/** Kid face photo for Muse / Gemini identity-preserving role art (RAM only). */
export type EvolutionFaceRef = { bytes: Uint8Array; mime: string };
export type EvolutionFaceResolver = (childId: string) => EvolutionFaceRef | null | undefined;

export class EvolutionService {
  private readonly orchestrator: EvolutionOrchestrator;
  private readonly jobStore = new MemoryEvolutionJobStore();
  private readonly inFlight = new Set<string>();
  private readonly metrics: IEvolutionMetrics | null | undefined;
  private readonly defaultImageAlias: EvoImageAlias;
  private readonly imageProvider: IImageGenProvider;
  /**
   * Serial execution queue for heavy AI jobs (Gemini image generation + R2 uploads).
   * Processing children one by one prevents Gemini rate limit errors (HTTP 429)
   * and client-side connection/memory overload when multi-kid quests are created.
   */
  private jobQueue: Promise<void> = Promise.resolve();

  constructor(deps: EvolutionServiceDeps) {
    this.imageProvider = deps.image;
    this.metrics = deps.metrics;
    this.defaultImageAlias = deps.defaultImageAlias ?? 'evo-face-25d';
    this.orchestrator = new EvolutionOrchestrator({
      llm: deps.llm,
      image: deps.image,
      tts: deps.tts,
      transcoder: deps.transcoder,
      moderation: deps.moderation,
      metrics: deps.metrics,
      objectStore: deps.objectStore,
      jobStore: this.jobStore,
      cdnBaseUrl: deps.cdnBaseUrl,
    });
  }

  public get imageGenProvider(): IImageGenProvider {
    return this.imageProvider;
  }

  /**
   * Mark every living assignee generating and kick one async job per kid.
   * Each child gets their own face→role image (not a shared plate).
   * Pass `resolveFace` so Muse/Gemini can transform the kid’s photo into the role look.
   * Returns the task snapshot with generating flags (caller should persist).
   */
  beginForTask(
    task: TaskDefinition,
    patchChild: EvolutionChildPatcher,
    opts?: {
      resolveFace?: EvolutionFaceResolver;
      /** When set, only these living kids are considered (drops deleted orphans). */
      livingChildIds?: string[];
      resolveChildName?: (childId: string) => string | undefined;
      /**
       * Career labels already used for each kid (other quests / prior looks).
       * Prefer collecting via `usedClassLabelsForChild` across the household.
       */
      excludeClassLabelsByChild?: Record<string, string[]>;
      /** Complete history of career labels for each kid (for rollover variation counting). */
      usedLabelsHistoryByChild?: Record<string, string[]>;
      /** Pet Companion species for each kid from Pet Arena. */
      resolvePetSpecies?: (childId: string) => PetSpeciesId | undefined;
    }
  ): TaskDefinition {
    const living =
      opts?.livingChildIds && opts.livingChildIds.length > 0
        ? new Set(opts.livingChildIds.filter(Boolean))
        : null;
    const childIds = [
      ...new Set(
        task.assignedChildIds.filter(
          (id) => Boolean(id) && (!living || living.has(id))
        )
      ),
    ];
    if (childIds.length === 0) return task;

    const now = Date.now();
    const evo = { ...(task.evolutionByChildId ?? {}) };
    // Sync-reserve unique labels so concurrent quests never both claim the same pet
    // before async Muse/Rules finishes (usedClassLabelsForChild can see these).
    const sessionReservedByChild = new Map<string, string[]>();

    for (const childId of childIds) {
      const key = `${task.id}:${childId}`;
      const prev = evo[childId];
      if (
        prev &&
        (prev.status === 'generating' ||
          prev.status === 'awaiting_approval' ||
          prev.status === 'ready' ||
          prev.status === 'rejected')
      ) {
        // rejected stays rejected until an explicit retry path is added —
        // collapsing the quest must not auto-restart Muse jobs.
        // Kids already covered keep their look; newly assigned kids fall through.
        continue;
      }
      if (this.inFlight.has(key)) continue;

      const sessionReserved = sessionReservedByChild.get(childId) ?? [];
      const excludeClassLabels = [
        ...(opts?.excludeClassLabelsByChild?.[childId] ?? []),
        ...(prev?.classLabel ? [prev.classLabel] : []),
        ...sessionReserved,
      ];
      const usedLabelsHistory = [
        ...(opts?.usedLabelsHistoryByChild?.[childId] ?? []),
        ...(prev?.classLabel ? [prev.classLabel] : []),
      ];
      const reservedClassLabel = rulesAssignClass({
        questTitle: task.title,
        categoryHint: categoryHintFromTaskCategory(task.category),
        excludeClassLabels,
        usedLabelsHistory,
      }).classLabel;
      sessionReserved.push(reservedClassLabel);
      sessionReservedByChild.set(childId, sessionReserved);

      const jobId = `evo_${task.id.slice(0, 8)}_${childId.slice(0, 8)}_${now.toString(16)}`;
      const generating: TaskEvolutionState = {
        status: 'generating',
        jobId,
        classLabel: reservedClassLabel,
        updatedAt: now,
      };
      evo[childId] = generating;
      this.inFlight.add(key);
      const face = opts?.resolveFace?.(childId) ?? null;
      this.enqueueJob(() =>
        this.runChildJob(task, childId, jobId, patchChild, face, {
          childDisplayName: opts?.resolveChildName?.(childId),
          excludeClassLabels,
          usedLabelsHistory,
          petSpeciesId: opts?.resolvePetSpecies?.(childId),
          reservedClassLabel,
        })
      );
    }

    return normalizeTaskDefinition({
      ...task,
      evolutionByChildId: evo,
    });
  }

  approve(
    task: TaskDefinition,
    childId: string,
    patchChild: EvolutionChildPatcher
  ): TaskDefinition {
    const prev = task.evolutionByChildId?.[childId];
    if (!prev || prev.status !== 'awaiting_approval' || !prev.manifest) {
      return task;
    }
    // Freeze the first approved look as the immutable seed for daily outfit regen.
    const seedPreviewDataUrl =
      prev.seedPreviewDataUrl ??
      (prev.previewDataUrl?.startsWith('data:image/') ? prev.previewDataUrl : undefined);
    const nextState: TaskEvolutionState = {
      ...prev,
      status: 'ready',
      manifest: { ...prev.manifest, status: 'ready' },
      ...(seedPreviewDataUrl ? { seedPreviewDataUrl } : {}),
      updatedAt: Date.now(),
    };
    patchChild(task.id, childId, nextState);
    this.metrics?.record({
      name: 'evo.approve',
      jobId: prev.jobId,
      childId,
      questId: task.id,
    });
    return normalizeTaskDefinition({
      ...task,
      evolutionByChildId: {
        ...(task.evolutionByChildId ?? {}),
        [childId]: nextState,
      },
    });
  }

  /**
   * Recurring quests: bake a fresh outfit/gear look from the first approved seed,
   * exactly for one upcoming start_time. Auto-promotes to `ready` so the hub can
   * prefetch before the quest is due (no parent modal every day).
   */
  beginDailyOutfitVariation(
    task: TaskDefinition,
    childId: string,
    patchChild: EvolutionChildPatcher,
    opts: { forStartAt: number }
  ): TaskDefinition {
    if (task.repeatWeekdays.length === 0) return task;
    if (!task.assignedChildIds.includes(childId)) return task;

    const prev = task.evolutionByChildId?.[childId];
    if (!prev || prev.status !== 'ready' || !prev.manifest) return task;
    if (!prev.seedPreviewDataUrl?.startsWith('data:image/')) return task;
    if (alreadyHasDailyOutfitForStart(prev, opts.forStartAt)) return task;

    const key = `${task.id}:${childId}`;
    if (this.inFlight.has(key)) return task;

    const seed = decodeSeedPlate(prev.seedPreviewDataUrl);
    if (!seed) return task;

    const classId = (prev.classId ?? prev.manifest.classId) as EvolutionClassId | undefined;
    const classLabel = prev.classLabel ?? prev.manifest.classLabel;
    if (!classId || !classLabel) return task;

    const now = Date.now();
    const jobId = `evo_daily_${task.id.slice(0, 8)}_${childId.slice(0, 8)}_${now.toString(16)}`;
    const nextVersion = Math.max(1, (prev.manifest.manifestVersion ?? 1) + 1);
    // Stay `ready` with the previous plate so hub sync / prefetch never drop mid-bake.
    const pending: TaskEvolutionState = {
      ...prev,
      status: 'ready',
      jobId,
      updatedAt: now,
      dailyOutfitPendingStartAt: opts.forStartAt,
    };
    patchChild(task.id, childId, pending);
    this.inFlight.add(key);

    this.enqueueJob(() =>
      this.runDailyOutfitJob(task, childId, jobId, patchChild, {
        seed,
        classId,
        classLabel,
        congratsLine: prev.congratsLine ?? prev.manifest?.congratsLine,
        forStartAt: opts.forStartAt,
        manifestVersion: nextVersion,
        prevReady: prev,
      })
    );

    this.metrics?.record({
      name: 'evo.daily_outfit',
      jobId,
      childId,
      questId: task.id,
    });

    return normalizeTaskDefinition({
      ...task,
      evolutionByChildId: {
        ...(task.evolutionByChildId ?? {}),
        [childId]: pending,
      },
    });
  }

  /**
   * Evolve a child's quest look after task completion (adding more item decorations / gear upgrades).
   * Bumps manifestVersion so the next completion syncs the upgraded plate to replace the old one.
   */
  evolveQuestLook(
    task: TaskDefinition,
    childId: string,
    patchChild: EvolutionChildPatcher,
    opts: { completionCount?: number } = {}
  ): TaskDefinition {
    if (!task.assignedChildIds.includes(childId)) return task;

    const prev = task.evolutionByChildId?.[childId];
    if (!prev || prev.status !== 'ready' || !prev.manifest) return task;

    const seedDataUrl =
      prev.seedPreviewDataUrl ??
      (prev.previewDataUrl?.startsWith('data:image/') ? prev.previewDataUrl : undefined);
    if (!seedDataUrl?.startsWith('data:image/')) return task;

    const key = `${task.id}:${childId}`;
    if (this.inFlight.has(key)) return task;

    const seed = decodeSeedPlate(seedDataUrl);
    if (!seed) return task;

    const classId = (prev.classId ?? prev.manifest.classId) as EvolutionClassId | undefined;
    const classLabel = prev.classLabel ?? prev.manifest.classLabel;
    if (!classId || !classLabel) return task;

    const now = Date.now();
    const jobId = `evo_evolve_${task.id.slice(0, 8)}_${childId.slice(0, 8)}_${now.toString(16)}`;
    const nextVersion = Math.max(1, (prev.manifest.manifestVersion ?? 1) + 1);

    const pending: TaskEvolutionState = {
      ...prev,
      status: 'ready',
      jobId,
      updatedAt: now,
      seedPreviewDataUrl: seedDataUrl,
    };
    patchChild(task.id, childId, pending);
    this.inFlight.add(key);

    this.enqueueJob(() =>
      this.runDailyOutfitJob(task, childId, jobId, patchChild, {
        seed,
        classId,
        classLabel,
        congratsLine: prev.congratsLine ?? prev.manifest?.congratsLine,
        forStartAt: now,
        manifestVersion: nextVersion,
        completionCount: opts.completionCount,
        prevReady: { ...prev, seedPreviewDataUrl: seedDataUrl },
      })
    );

    this.metrics?.record({
      name: 'evo.daily_outfit',
      jobId,
      childId,
      questId: task.id,
    });

    return normalizeTaskDefinition({
      ...task,
      evolutionByChildId: {
        ...(task.evolutionByChildId ?? {}),
        [childId]: pending,
      },
    });
  }

  reject(
    task: TaskDefinition,
    childId: string,
    patchChild: EvolutionChildPatcher
  ): TaskDefinition {
    const prev = task.evolutionByChildId?.[childId];
    if (!prev) return task;
    const nextState: TaskEvolutionState = {
      status: 'rejected',
      jobId: prev.jobId,
      classId: prev.classId,
      classLabel: prev.classLabel,
      updatedAt: Date.now(),
      facePurgedAt: prev.facePurgedAt ?? Date.now(),
    };
    patchChild(task.id, childId, nextState);
    this.metrics?.record({
      name: 'evo.reject',
      jobId: prev.jobId,
      childId,
      questId: task.id,
    });
    return normalizeTaskDefinition({
      ...task,
      evolutionByChildId: {
        ...(task.evolutionByChildId ?? {}),
        [childId]: nextState,
      },
    });
  }

  /**
   * Parent said “no” to the look → clear it and kick a fresh Muse/Rules job.
   * Unlike reject(), this is not terminal — collapse will not auto-restart rejected.
   */
  regenerate(
    task: TaskDefinition,
    childId: string,
    patchChild: EvolutionChildPatcher,
    opts?: {
      face?: EvolutionFaceRef | null;
      parentPrompt?: string;
      /** Prior career labels for this kid — current look is always excluded. */
      excludeClassLabels?: string[];
      usedLabelsHistory?: string[];
      petSpeciesId?: PetSpeciesId;
    }
  ): TaskDefinition {
    if (!task.assignedChildIds.includes(childId)) return task;

    const key = `${task.id}:${childId}`;
    if (this.inFlight.has(key)) return task;

    const prev = task.evolutionByChildId?.[childId];
    const excludeClassLabels = [
      ...(opts?.excludeClassLabels ?? []),
      ...(prev?.classLabel ? [prev.classLabel] : []),
    ];
    const usedLabelsHistory = [
      ...(opts?.usedLabelsHistory ?? []),
      ...(prev?.classLabel ? [prev.classLabel] : []),
    ];
    const reservedClassLabel = rulesAssignClass({
      questTitle: task.title,
      categoryHint: categoryHintFromTaskCategory(task.category),
      excludeClassLabels,
      usedLabelsHistory,
    }).classLabel;

    const now = Date.now();
    const jobId = `evo_${task.id.slice(0, 8)}_${childId.slice(0, 8)}_${now.toString(16)}`;
    const generating: TaskEvolutionState = {
      status: 'generating',
      jobId,
      classLabel: reservedClassLabel,
      updatedAt: now,
    };
    patchChild(task.id, childId, generating);
    this.inFlight.add(key);
    this.enqueueJob(() =>
      this.runChildJob(task, childId, jobId, patchChild, opts?.face ?? null, {
        parentPrompt: opts?.parentPrompt,
        excludeClassLabels,
        usedLabelsHistory,
        petSpeciesId: opts?.petSpeciesId,
        reservedClassLabel,
      })
    );
    this.metrics?.record({
      name: 'evo.regenerate',
      jobId,
      childId,
      questId: task.id,
    });

    return normalizeTaskDefinition({
      ...task,
      evolutionByChildId: {
        ...(task.evolutionByChildId ?? {}),
        [childId]: generating,
      },
    });
  }

  /**
   * If active quests for a kid share the same pet label, keep the first and
   * AI-regenerate the rest so each active quest has a unique pet.
   */
  ensureUniqueActiveQuestPets(
    tasks: TaskDefinition[],
    childId: string,
    patchChild: EvolutionChildPatcher,
    opts?: {
      face?: EvolutionFaceRef | null;
      petSpeciesId?: PetSpeciesId;
    }
  ): TaskDefinition[] {
    const dupes = new Set(
      duplicateActiveQuestPetLabels(tasks, childId).map((l) => l.toLowerCase())
    );
    if (dupes.size === 0) return tasks;

    const seenLabel = new Set<string>();
    let working = tasks.map((t) => normalizeTaskDefinition(t));
    for (let i = 0; i < working.length; i++) {
      const task = working[i]!;
      const evo = task.evolutionByChildId?.[childId];
      const label = evo?.classLabel?.trim();
      if (!label || !evo?.status || !ACTIVE_QUEST_PET_STATUSES.has(evo.status)) {
        continue;
      }
      const key = label.toLowerCase();
      if (!dupes.has(key)) continue;
      if (!seenLabel.has(key)) {
        seenLabel.add(key);
        continue; // keep first occurrence
      }
      const excludeClassLabels = usedClassLabelsForChild(working, childId);
      const usedLabelsHistory = allClassLabelsHistoryForChild(working, childId);
      const next = this.regenerate(task, childId, patchChild, {
        face: opts?.face,
        excludeClassLabels,
        usedLabelsHistory,
        petSpeciesId: opts?.petSpeciesId,
      });
      working = working.map((t) => (t.id === next.id ? next : t));
    }
    return working;
  }

  private async runChildJob(
    taskSnapshot: TaskDefinition,
    childId: string,
    jobId: string,
    patchChild: EvolutionChildPatcher,
    face?: EvolutionFaceRef | null,
    opts?: {
      parentPrompt?: string;
      childDisplayName?: string;
      excludeClassLabels?: string[];
      usedLabelsHistory?: string[];
      petSpeciesId?: PetSpeciesId;
      reservedClassLabel?: string;
    }
  ): Promise<void> {
    const key = `${taskSnapshot.id}:${childId}`;
    try {
      evoDebug('service.runChildJob', {
        taskId: taskSnapshot.id,
        childId,
        jobId,
        faceBytes: face?.bytes?.byteLength ?? 0,
        faceMime: face?.mime ?? null,
        imageAlias: this.defaultImageAlias,
        parentPromptChars: opts?.parentPrompt?.trim().length ?? 0,
        excludeClassLabels: opts?.excludeClassLabels?.length ?? 0,
        reservedClassLabel: opts?.reservedClassLabel ?? null,
      });

      let excludeClassLabels = [...(opts?.excludeClassLabels ?? [])];
      let reservedClassLabel = opts?.reservedClassLabel;
      let activeJobId = jobId;
      let manifest;
      let previewDataUrl;
      let usedKitFallback;
      let imageWarning;
      let imageDebug;

      for (let attempt = 0; attempt < 3; attempt++) {
        const result = await this.orchestrator.run({
          jobId: activeJobId,
          householdId: taskSnapshot.householdId,
          childId,
          questId: taskSnapshot.id,
          questTitle: taskSnapshot.title,
          categoryHint: categoryHintFromTaskCategory(taskSnapshot.category),
          faceBytes: face?.bytes,
          faceMime: face?.mime,
          parentPrompt: opts?.parentPrompt,
          childDisplayName: opts?.childDisplayName,
          excludeClassLabels,
          usedLabelsHistory: opts?.usedLabelsHistory,
          petSpeciesId: opts?.petSpeciesId,
          reservedClassLabel,
          // Muse-primary (§0.6); kill-switch / resolveDefaultImageAlias may force kit-only.
          imageAlias: this.defaultImageAlias,
          // Unique per child so multi-kid quests never share one cached look.
          idempotencyKey: `${taskSnapshot.householdId}:${childId}:${taskSnapshot.id}:${activeJobId}`,
        });
        manifest = result.manifest;
        previewDataUrl = result.previewDataUrl;
        usedKitFallback = result.usedKitFallback;
        imageWarning = result.imageWarning;
        imageDebug = result.imageDebug;

        const avoided = new Set(
          excludeClassLabels.map((l) => l.trim().toLowerCase()).filter(Boolean)
        );
        const gotLabel = manifest.classLabel.trim().toLowerCase();
        const reservedKey = reservedClassLabel?.trim().toLowerCase();
        const collided =
          Boolean(gotLabel) &&
          avoided.has(gotLabel) &&
          (!reservedKey || gotLabel !== reservedKey);
        if (!collided || opts?.parentPrompt?.trim() || attempt >= 2) {
          break;
        }
        evoDebug('service.runChildJob.duplicatePet', {
          classLabel: manifest.classLabel,
          attempt,
        });
        excludeClassLabels = [...excludeClassLabels, manifest.classLabel];
        reservedClassLabel = rulesAssignClass({
          questTitle: taskSnapshot.title,
          categoryHint: categoryHintFromTaskCategory(taskSnapshot.category),
          excludeClassLabels,
          usedLabelsHistory: opts?.usedLabelsHistory,
        }).classLabel;
        const now = Date.now();
        activeJobId = `evo_${taskSnapshot.id.slice(0, 8)}_${childId.slice(0, 8)}_${now.toString(16)}`;
        patchChild(taskSnapshot.id, childId, {
          status: 'generating',
          jobId: activeJobId,
          classLabel: reservedClassLabel,
          updatedAt: now,
        });
      }

      const prevSeed = taskSnapshot.evolutionByChildId?.[childId]?.seedPreviewDataUrl;
      patchChild(taskSnapshot.id, childId, {
        status: 'awaiting_approval',
        jobId: activeJobId,
        classId: manifest!.classId,
        classLabel: manifest!.classLabel,
        congratsLine: manifest!.congratsLine,
        manifest: { ...manifest!, status: 'ready' },
        previewDataUrl,
        usedKitFallback,
        imageWarning,
        imageDebug,
        facePurgedAt: Date.now(),
        updatedAt: Date.now(),
        ...(prevSeed?.startsWith('data:image/') ? { seedPreviewDataUrl: prevSeed } : {}),
      });
    } catch (e) {
      const err = e instanceof Error ? e.message : 'evolution_failed';
      evoDebug('service.runChildJob.error', { err });
      patchChild(taskSnapshot.id, childId, {
        status: 'failed',
        jobId,
        error: err,
        imageDebug: `FAILED\n${err}`,
        facePurgedAt: Date.now(),
        updatedAt: Date.now(),
      });
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async runDailyOutfitJob(
    taskSnapshot: TaskDefinition,
    childId: string,
    jobId: string,
    patchChild: EvolutionChildPatcher,
    opts: {
      seed: { bytes: Uint8Array; mime: string };
      classId: EvolutionClassId;
      classLabel: string;
      congratsLine?: string;
      forStartAt: number;
      manifestVersion: number;
      completionCount?: number;
      prevReady: TaskEvolutionState;
    }
  ): Promise<void> {
    const key = `${taskSnapshot.id}:${childId}`;
    try {
      evoDebug('service.runDailyOutfitJob', {
        taskId: taskSnapshot.id,
        childId,
        jobId,
        forStartAt: opts.forStartAt,
        manifestVersion: opts.manifestVersion,
        completionCount: opts.completionCount,
        seedBytes: opts.seed.bytes.byteLength,
      });
      const { manifest, previewDataUrl, usedKitFallback, imageWarning, imageDebug } =
        await this.orchestrator.run({
          jobId,
          householdId: taskSnapshot.householdId,
          childId,
          questId: taskSnapshot.id,
          questTitle: taskSnapshot.title,
          categoryHint: categoryHintFromTaskCategory(taskSnapshot.category),
          mode: 'daily_outfit',
          seedPlateBytes: opts.seed.bytes,
          seedPlateMime: opts.seed.mime,
          seedClassId: opts.classId,
          seedClassLabel: opts.classLabel,
          seedCongratsLine: opts.congratsLine,
          manifestVersion: opts.manifestVersion,
          completionCount: opts.completionCount,
          imageAlias: this.defaultImageAlias,
          idempotencyKey: `${taskSnapshot.householdId}:${childId}:${taskSnapshot.id}:daily:${opts.forStartAt}`,
        });

      const now = Date.now();
      const {
        dailyOutfitPendingStartAt: _pending,
        error: _err,
        ...seedKeep
      } = opts.prevReady;
      patchChild(taskSnapshot.id, childId, {
        ...seedKeep,
        status: 'ready',
        jobId,
        classId: manifest.classId,
        classLabel: manifest.classLabel,
        congratsLine: manifest.congratsLine,
        manifest: { ...manifest, status: 'ready' },
        previewDataUrl,
        usedKitFallback,
        imageWarning,
        imageDebug,
        facePurgedAt: now,
        updatedAt: now,
        // Seed stays the FIRST approved look forever.
        seedPreviewDataUrl: opts.prevReady.seedPreviewDataUrl,
        dailyOutfitForStartAt: opts.forStartAt,
        lastDailyOutfitGenAt: now,
      });
    } catch (e) {
      const err = e instanceof Error ? e.message : 'daily_outfit_failed';
      evoDebug('service.runDailyOutfitJob.error', { err });
      // Restore prior ready look so the hub keeps yesterday's art.
      // Mark this start as attempted so the T−1h scheduler does not re-queue
      // on every tasks update (toast spam / infinite retry loop).
      const { dailyOutfitPendingStartAt: _pending, ...rest } = opts.prevReady;
      patchChild(taskSnapshot.id, childId, {
        ...rest,
        status: 'ready',
        error: err,
        imageDebug: `DAILY_OUTFIT_FAILED\n${err}`,
        updatedAt: Date.now(),
        dailyOutfitForStartAt: opts.forStartAt,
        lastDailyOutfitGenAt: Date.now(),
      });
    } finally {
      this.inFlight.delete(key);
    }
  }

  /**
   * Chains heavy AI jobs serially to avoid concurrent rate-limiting or payload overload.
   * Catches errors so a failure on one job does not prevent subsequent queued jobs from running.
   */
  private enqueueJob(job: () => Promise<void>): Promise<void> {
    const next = this.jobQueue
      .catch(() => {
        /* recover from any prior failure in chain */
      })
      .then(async () => {
        try {
          await job();
        } catch (err) {
          evoDebug('service.enqueueJob.unhandled', {
            err: err instanceof Error ? err.message : String(err),
          });
        }
      });
    this.jobQueue = next;
    return next;
  }
}
