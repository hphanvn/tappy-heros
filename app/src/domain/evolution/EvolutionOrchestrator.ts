/**
 * Composable Evolution pipeline — Fake-friendly, no vendor imports.
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import type { IImageGenProvider } from '../ports/IImageGenProvider.js';
import type { ITtsProvider } from '../ports/ITtsProvider.js';
import type { IAssetTranscoder } from '../ports/IAssetTranscoder.js';
import type { IModerationProvider } from '../ports/IModerationProvider.js';
import type { IEvolutionMetrics } from '../ports/IEvolutionMetrics.js';
import type { IObjectStore } from '../ports/IObjectStore.js';
import { assignClass } from './ClassAssigner.js';
import { buildEvolutionManifest } from './ManifestBuilder.js';
import { runSafetyGate } from './SafetyGate.js';
import type { EvolutionManifest, EvoImageAlias } from './types.js';
import { rulesAssignClass, type CategoryHint } from './RulesClassAssigner.js';
import {
  assignmentFromParentPrompt,
  assignmentFromSeedOutfitVariation,
  hasParentCharacterPrompt,
  ADVENTURE_ART_PROMPT_PACK_ID,
  careerCongratsLine,
  careerSuccessBrief,
} from './prompts.js';
import { getPetSpecies, getPet25dDefaultArtwork, type PetSpeciesId } from '../pets/PetCompanion.js';
import type { EvolutionClassId, ClassAssignment } from './types.js';
import { findPetByLabel } from './PetCatalog.js';
import { clampClassLabel } from './schemas.js';
import { validateThimg1 } from './Thimg1.js';
import { buildEvolutionPreviewDataUrl } from './previewDataUrl.js';
import { previewDataUrlToUploadBytes } from './rehydratePreview.js';
import type { MemoryEvolutionJobStore } from './MemoryEvolutionJobStore.js';
import { humanizeImageGenFailure } from './imageGenErrors.js';
import { evoDebug, summarizeDataUrl } from './evoDebug.js';

export interface EvolutionJobResult {
  manifest: EvolutionManifest;
  /**
   * Parent modal preview — prefer short CDN https://…/preview.jpg when uploaded
   * (survives companion MQTT); otherwise a local data:image URL.
   */
  previewDataUrl: string;
  /** True when ClassKit placeholder was used instead of AI face→role art. */
  usedKitFallback?: boolean;
  /** Parent-facing reason when usedKitFallback (e.g. Gemini image quota). */
  imageWarning?: string;
  /** TEMP EVO DEBUG summary for the modal. */
  imageDebug?: string;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Node/test fallback — not cryptographically strong; fine for Fake CDN keys
  let h = 0;
  for (let i = 0; i < bytes.length; i++) h = (h * 33 + bytes[i]!) >>> 0;
  return h.toString(16).padStart(16, '0') + 'f'.repeat(48);
}

export interface EvolutionOrchestratorDeps {
  llm: ILlmProvider | null;
  image: IImageGenProvider;
  tts: ITtsProvider;
  transcoder: IAssetTranscoder;
  moderation?: IModerationProvider | null;
  metrics?: IEvolutionMetrics | null;
  objectStore?: IObjectStore | null;
  jobStore?: MemoryEvolutionJobStore;
  cdnBaseUrl?: string;
}

export interface RunEvolutionJobInput {
  jobId: string;
  householdId: string;
  childId: string;
  questId: string;
  questTitle: string;
  categoryHint?: CategoryHint;
  faceBytes?: Uint8Array;
  /** MIME for faceBytes — usually image/jpeg from avatar capture. */
  faceMime?: string;
  /** Kid nickname for class-assign personalization (per-child jobs). */
  childDisplayName?: string;
  /**
   * Optional parent-written character prompt. When set, skips auto career
   * briefs and uses their description (still wrapped with comic/anime + face ID).
   */
  parentPrompt?: string;
  imageAlias?: EvoImageAlias;
  plate?: { w: number; h: number };
  idempotencyKey: string;
  /** Career labels already used for this kid — skip on auto-assign. */
  excludeClassLabels?: string[];
  /** Historical list of all used pet labels for this child (used to track variationIndex on rollover). */
  usedLabelsHistory?: string[];
  /**
   * Daily outfit/gear variation from the first approved seed plate.
   * Skips career re-assign; bumps CDN manifest version / path.
   */
  mode?: 'initial' | 'daily_outfit';
  /** Seed plate bytes (decoded from seedPreviewDataUrl). */
  seedPlateBytes?: Uint8Array;
  seedPlateMime?: string;
  /** Preserve career from the seed look. */
  seedClassId?: EvolutionClassId;
  seedClassLabel?: string;
  seedCongratsLine?: string;
  /** CDN/manifest version — daily jobs pass prior+1 so hub prefetch sees a new URL. */
  manifestVersion?: number;
  /** Number of times this quest has been completed (for progressive evolution). */
  completionCount?: number;
  /**
   * Kit-fallback plate only (SVG) when Muse fails — must NOT drive class assignment,
   * or every quest reuses the Arena active pet (e.g. Sunny).
   */
  petSpeciesId?: PetSpeciesId;
  /**
   * Label reserved synchronously at beginForTask so concurrent quests cannot both
   * claim the same pet before async Muse/Rules finishes.
   */
  reservedClassLabel?: string;
}

/** Keep for tests / kit fallback callers that still map species → plate brief. */
export function assignmentFromPetSpecies(
  speciesId: PetSpeciesId,
  questTitle: string
): ClassAssignment {
  const species = getPetSpecies(speciesId);
  const classId: EvolutionClassId =
    speciesId === 'cyber_pup' || speciesId === 'bamboo_panda' || speciesId === 'honey_bear'
      ? 'WARRIOR'
      : speciesId === 'starlight_owl' || speciesId === 'pocket_dragon' || speciesId === 'phoenix_chick' || speciesId === 'mystic_fox'
        ? 'MAGE'
        : 'ALCHEMIST';

  const label = species.name.slice(0, 16);
  const brief = `character-only cutout of an adorable 2.5D cute pet companion: ${species.ai25dPromptBrief}, joyful proud pose celebrating finishing “${questTitle}”, big expressive sparkling eyes, cute skill accessory and magical aura, no human, no scenery, solid #FF00FF magenta background`;

  return {
    classId,
    classLabel: label,
    gearMotif: species.specialSkill?.name || 'Magical Skill',
    environmentBefore: `everyday home before “${questTitle}”`.slice(0, 80),
    environmentAfter: `bright celebration after “${questTitle}”`.slice(0, 80),
    congratsLine: `${species.name} is proud of you!`.slice(0, 36),
    imageBriefL1: brief,
    imageBriefGeared: brief,
    promptPackId: ADVENTURE_ART_PROMPT_PACK_ID,
    assigner: 'RULES',
  };
}

/** Honor a synchronously reserved unique quest-pet label. */
export function assignmentFromReservedClassLabel(
  reservedLabel: string,
  questTitle: string,
  categoryHint?: CategoryHint,
  excludeClassLabels?: string[],
  usedLabelsHistory?: string[]
): ClassAssignment {
  const pick = findPetByLabel(reservedLabel);
  if (pick) {
    const label = clampClassLabel(pick.label);
    const brief = careerSuccessBrief(label, questTitle, 0);
    return {
      classId: pick.classId,
      classLabel: label,
      gearMotif: pick.gearMotif,
      environmentBefore: `everyday home before “${questTitle}”`.slice(0, 80),
      environmentAfter: `bright celebration after “${questTitle}”`.slice(0, 80),
      congratsLine: careerCongratsLine(label),
      imageBriefL1: brief,
      imageBriefGeared: brief,
      promptPackId: ADVENTURE_ART_PROMPT_PACK_ID,
      assigner: 'RULES',
    };
  }
  // Reserved label missing from catalog — pick another unique pet.
  return rulesAssignClass({
    questTitle,
    categoryHint,
    excludeClassLabels,
    usedLabelsHistory,
  });
}

export class EvolutionOrchestrator {
  constructor(private readonly deps: EvolutionOrchestratorDeps) {}

  /**
   * EV-U-09: enqueue path must return quickly — callers should not await run().
   * This method is the async worker body.
   */
  async run(input: RunEvolutionJobInput): Promise<EvolutionJobResult> {
    const store = this.deps.jobStore;
    const metrics = this.deps.metrics;
    const startedAt = Date.now();
    let imageAlias: EvoImageAlias = input.imageAlias ?? 'evo-face-25d';
    let usedKitFallback = false;
    let imageFailReason: string | undefined;

    const mode = input.mode ?? 'initial';
    evoDebug('job.start', {
      jobId: input.jobId,
      childId: input.childId,
      quest: input.questTitle,
      imageAlias,
      mode,
      faceBytes: input.faceBytes?.byteLength ?? 0,
      faceMime: input.faceMime ?? null,
      seedPlateBytes: input.seedPlateBytes?.byteLength ?? 0,
    });

    metrics?.record({
      name: 'evo.job.started',
      jobId: input.jobId,
      householdId: input.householdId,
      childId: input.childId,
      questId: input.questId,
      imageAlias,
    });

    if (store) {
      store.create({
        jobId: input.jobId,
        status: 'running',
        householdId: input.householdId,
        childId: input.childId,
        questId: input.questId,
        faceBytes: input.faceBytes,
        createdAt: startedAt,
        updatedAt: startedAt,
      });
    }

    try {
      const gate = await runSafetyGate({
        moderation: this.deps.moderation,
        faceBytes: input.faceBytes,
        questTitle: input.questTitle,
      });
      if (!gate.ok) {
        metrics?.record({
          name: 'evo.moderation.blocked',
          jobId: input.jobId,
          stage: gate.stage,
          reason: gate.reason,
        });
        // Face/text block → Class Kit (no face) rather than hard-fail the quest art path.
        imageAlias = 'evo-kit-only';
        usedKitFallback = true;
        imageFailReason = gate.reason ?? 'moderation_blocked';
        input = { ...input, faceBytes: undefined };
      }

      // Never force assignmentFromPetSpecies for new quest looks — that reused the
      // Arena active companion (e.g. Sunny) for every quest. petSpeciesId stays kit fallback only.
      const assignment =
        mode === 'daily_outfit' && input.seedClassId && input.seedClassLabel
          ? assignmentFromSeedOutfitVariation({
              classId: input.seedClassId,
              classLabel: input.seedClassLabel,
              congratsLine: input.seedCongratsLine,
              questTitle: input.questTitle,
              completionCount: input.completionCount,
            })
          : hasParentCharacterPrompt(input.parentPrompt)
            ? assignmentFromParentPrompt({
                parentPrompt: input.parentPrompt!.trim(),
                questTitle: input.questTitle,
              })
            : input.reservedClassLabel
              ? assignmentFromReservedClassLabel(
                  input.reservedClassLabel,
                  input.questTitle,
                  input.categoryHint,
                  input.excludeClassLabels,
                  input.usedLabelsHistory
                )
              : await assignClass(this.deps.llm, {
                  questTitle: input.questTitle,
                  categoryHint: input.categoryHint,
                  childDisplayName: input.childDisplayName,
                  idempotencyKey: input.idempotencyKey,
                  excludeClassLabels: input.excludeClassLabels,
                  usedLabelsHistory: input.usedLabelsHistory,
                });
      evoDebug('class.assigned', {
        assigner: assignment.assigner,
        classLabel: assignment.classLabel,
        mode,
        parentDirected: hasParentCharacterPrompt(input.parentPrompt),
      });

      const w = input.plate?.w ?? 160;
      const h = input.plate?.h ?? 240;

      const plateRef =
        mode === 'daily_outfit' &&
        imageAlias !== 'evo-kit-only' &&
        input.seedPlateBytes?.byteLength
          ? {
              bytes: input.seedPlateBytes,
              mime: input.seedPlateMime || 'image/png',
            }
          : undefined;

      const faceRef =
        !plateRef &&
        imageAlias !== 'evo-kit-only' &&
        input.faceBytes?.byteLength
          ? {
              bytes: input.faceBytes,
              mime: input.faceMime || 'image/jpeg',
            }
          : undefined;

      // One AI image per look (reuse for L1 + geared hub bins). Parallel dual
      // generates were burning Gemini free-tier image quota 2–4× per Try another.
      let plateGen;
      try {
        evoDebug('image.generate.request', {
          alias: imageAlias,
          plate: `${w}x${h}`,
          hasFace: Boolean(faceRef?.bytes?.byteLength),
          hasSeedPlate: Boolean(plateRef?.bytes?.byteLength),
          faceBytes: faceRef?.bytes?.byteLength ?? 0,
          seedPlateBytes: plateRef?.bytes?.byteLength ?? 0,
        });
        plateGen = await this.deps.image.generate({
          modelAlias: imageAlias,
          brief: assignment.imageBriefGeared,
          stylePresetId: 'tappy_25d_v1',
          referenceFace: faceRef,
          referencePlate: plateRef,
          size: { w, h },
          idempotencyKey: `${input.idempotencyKey}:plate`,
        });
        evoDebug('image.generate.ok', {
          provider: plateGen.meta.providerId,
          model: plateGen.meta.modelId,
          mime: plateGen.mime,
          bytes: plateGen.pngOrWebp.byteLength,
          latencyMs: plateGen.meta.latencyMs,
        });
      } catch (e) {
        // Provider failure / moderation inside adapter → Class Kit once.
        if (imageAlias !== 'evo-kit-only') {
          imageFailReason = e instanceof Error ? e.message : 'image_failed';
          evoDebug('image.generate.fail→kit', { reason: imageFailReason });
          metrics?.record({
            name: 'evo.moderation.blocked',
            jobId: input.jobId,
            stage: 'image',
            reason: imageFailReason,
          });
          imageAlias = 'evo-kit-only';
          usedKitFallback = true;
          plateGen = await this.deps.image.generate({
            modelAlias: 'evo-kit-only',
            brief: assignment.imageBriefGeared,
            stylePresetId: 'tappy_25d_v1',
            size: { w, h },
            idempotencyKey: `${input.idempotencyKey}:plate:kit`,
          });
          evoDebug('image.kit.ok', {
            provider: plateGen.meta.providerId,
            bytes: plateGen.pngOrWebp.byteLength,
          });
        } else {
          throw e;
        }
      }

      // Adapter-reported moderation flags → treat as kit fallback if not already.
      if (
        !usedKitFallback &&
        plateGen.moderation?.flagged &&
        imageAlias !== 'evo-kit-only'
      ) {
        imageFailReason = 'provider_flagged';
        metrics?.record({
          name: 'evo.moderation.blocked',
          jobId: input.jobId,
          stage: 'image',
          reason: 'provider_flagged',
        });
        imageAlias = 'evo-kit-only';
        usedKitFallback = true;
        plateGen = await this.deps.image.generate({
          modelAlias: 'evo-kit-only',
          brief: assignment.imageBriefGeared,
          stylePresetId: 'tappy_25d_v1',
          size: { w, h },
          idempotencyKey: `${input.idempotencyKey}:plate:kitflag`,
        });
      }

      // Router may return ClassKit without throwing (alias fallback).
      if (plateGen.meta.providerId === 'classkit') {
        usedKitFallback = true;
        imageFailReason = imageFailReason ?? 'ai_image_unavailable';
        evoDebug('image.provider.classkit', { reason: imageFailReason });
      }

      const l1Gen = plateGen;
      const gearedGen = plateGen;

      // RGB565A8: chromakey magenta → alpha so adventure art blends on the hub Standby scene.
      const [l1Bin, gearedBin] = await Promise.all([
        this.deps.transcoder.toThimg1(l1Gen.pngOrWebp, { w, h, cf: 'RGB565A8' }),
        this.deps.transcoder.toThimg1(gearedGen.pngOrWebp, { w, h, cf: 'RGB565A8' }),
      ]);
      validateThimg1(l1Bin);
      validateThimg1(gearedBin);

      const tts = await this.deps.tts.synthesize({
        modelAlias: 'evo-congrats',
        text: assignment.congratsLine,
        locale: 'en-US',
        idempotencyKey: `${input.idempotencyKey}:tts`,
      });

      const manifestVersion = Math.max(1, Math.floor(input.manifestVersion ?? 1));
      const keyBase = `evo/${input.householdId}/${input.childId}/${input.questId}/v${manifestVersion}`;
      const fallbackBase =
        this.deps.cdnBaseUrl ?? `https://cdn.kiddoji.com/${keyBase}`;

      const [l1Sha, gearedSha, wavSha] = await Promise.all([
        sha256Hex(l1Bin),
        sha256Hex(gearedBin),
        sha256Hex(tts.wav16kMono),
      ]);

      // Publish via object store when wired (MemoryObjectStore in tests / local runtime).
      let l1Url = `${fallbackBase}/l1.bin`;
      let gearedUrl = `${fallbackBase}/geared.bin`;
      let wavUrl = `${fallbackBase}/congrats.wav`;
      const storeObj = this.deps.objectStore;
      if (storeObj) {
        const [l1Put, gPut, wPut] = await Promise.all([
          storeObj.putPublicAsset(`${keyBase}/l1.bin`, l1Bin, 'application/octet-stream'),
          storeObj.putPublicAsset(`${keyBase}/geared.bin`, gearedBin, 'application/octet-stream'),
          storeObj.putPublicAsset(`${keyBase}/congrats.wav`, tts.wav16kMono, 'audio/wav'),
        ]);
        l1Url = l1Put.url;
        gearedUrl = gPut.url;
        wavUrl = wPut.url;
      }

      const manifest = buildEvolutionManifest({
        assignment,
        manifestVersion,
        l1: { url: l1Url, sha256: l1Sha, bytes: l1Bin.byteLength },
        geared: {
          url: gearedUrl,
          sha256: gearedSha,
          bytes: gearedBin.byteLength,
        },
        congratsWav: {
          url: wavUrl,
          sha256: wavSha,
          bytes: tts.wav16kMono.byteLength,
        },
        plate: { w, h, cf: 'RGB565A8' },
        imageProviderId: l1Gen.meta.providerId,
      });

      if (store) {
        store.update(input.jobId, {
          status: 'ready',
          manifestJson: JSON.stringify(manifest),
        });
      }
      metrics?.record({
        name: 'evo.job.ready',
        jobId: input.jobId,
        latencyMs: Date.now() - startedAt,
        assigner: assignment.assigner,
        imageProviderId: l1Gen.meta.providerId,
        usedKitFallback,
      });
      let previewDataUrl = await buildEvolutionPreviewDataUrl({
        gearedPngOrWebp: gearedGen.pngOrWebp,
        gearedThimg1: gearedBin,
        classId: assignment.classId,
      });
      if (usedKitFallback && input.petSpeciesId) {
        previewDataUrl = getPet25dDefaultArtwork(input.petSpeciesId);
      }
      // Publish a compact parent raster next to hub .bin plates so other PWA
      // surfaces (homescreen shortcut) can <img src> the Cloudflare URL after
      // companion MQTT strips oversized data: URLs.
      if (storeObj) {
        const upload = previewDataUrlToUploadBytes(previewDataUrl);
        if (upload) {
          try {
            const put = await storeObj.putPublicAsset(
              `${keyBase}/${upload.file}`,
              upload.bytes,
              upload.contentType
            );
            if (put.url.startsWith('https://') || put.url.startsWith('http://')) {
              previewDataUrl = put.url;
              evoDebug('preview.cdn.uploaded', {
                url: put.url,
                bytes: upload.bytes.byteLength,
                file: upload.file,
              });
            }
          } catch (e) {
            evoDebug('preview.cdn.fail', {
              error: e instanceof Error ? e.message : 'preview_upload_failed',
            });
          }
        }
      }
      const previewSummary = summarizeDataUrl(previewDataUrl);
      evoDebug('preview.ready', {
        ...previewSummary,
        provider: plateGen.meta.providerId,
        usedKitFallback,
      });
      const imageDebug = [
        `provider=${plateGen.meta.providerId}`,
        `model=${plateGen.meta.modelId}`,
        `mime=${plateGen.mime}`,
        `rasterBytes=${plateGen.pngOrWebp.byteLength}`,
        `preview=${previewSummary.kind}/${previewSummary.mime ?? '?'} ${previewSummary.chars}ch`,
        `faceBytes=${input.faceBytes?.byteLength ?? 0}`,
        `kit=${usedKitFallback ? 'yes' : 'no'}`,
        imageFailReason ? `failReason=${imageFailReason}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      return {
        manifest,
        previewDataUrl,
        usedKitFallback,
        imageWarning: usedKitFallback
          ? humanizeImageGenFailure(imageFailReason)
          : undefined,
        imageDebug,
      };
    } catch (e) {
      evoDebug('job.failed', {
        error: e instanceof Error ? e.message : 'unknown',
      });
      if (store) {
        store.update(input.jobId, {
          status: 'failed',
          error: e instanceof Error ? e.message : 'unknown',
        });
      }
      metrics?.record({
        name: 'evo.job.failed',
        jobId: input.jobId,
        latencyMs: Date.now() - startedAt,
        errorCode: e instanceof Error ? e.message.slice(0, 64) : 'unknown',
      });
      throw e;
    } finally {
      store?.purgeFace(input.jobId);
    }
  }

  /** Non-blocking enqueue helper for EV-U-09. */
  enqueue(
    input: RunEvolutionJobInput
  ): { jobId: string; acceptedAt: number; run: Promise<EvolutionJobResult> } {
    const acceptedAt = Date.now();
    return {
      jobId: input.jobId,
      acceptedAt,
      run: this.run(input),
    };
  }
}
