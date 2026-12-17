/**
 * AI Hero Evolution — provider-agnostic domain types (hub-safe contracts).
 */

export type EvolutionClassId = 'WARRIOR' | 'MAGE' | 'ALCHEMIST';
export type EvolutionStatus =
  | 'generating'
  | 'partial_ready'
  | 'ready'
  | 'failed'
  | 'rejected';

export type EvoLlmAlias = 'evo-class-fast' | 'evo-class-strong' | 'evo-class-local';
export type EvoImageAlias = 'evo-face-25d' | 'evo-face-fast' | 'evo-kit-only';
export type EvoTtsAlias = 'evo-congrats' | 'evo-silent';

export interface ClassAssignment {
  classId: EvolutionClassId;
  classLabel: string;
  gearMotif: string;
  environmentBefore: string;
  environmentAfter: string;
  congratsLine: string;
  imageBriefL1: string;
  imageBriefGeared: string;
  promptPackId: string;
  assigner: 'LLM' | 'RULES';
  llmMeta?: { providerId: string; modelId: string; requestId: string };
}

export interface EvolutionAssetRef {
  url: string;
  sha256: string;
  bytes: number;
}

export interface EvolutionManifest {
  schemaVersion: 1;
  status: EvolutionStatus;
  classId: EvolutionClassId;
  classLabel: string;
  manifestVersion: number;
  congratsLine: string;
  plate: { w: number; h: number; cf: 'RGB565' | 'RGB565A8' };
  assets: {
    l1: EvolutionAssetRef;
    geared: EvolutionAssetRef;
    congratsWav?: EvolutionAssetRef & { sample_rate?: number; channels?: number };
  };
  meta?: {
    assigner: 'LLM' | 'RULES';
    imageProviderId?: string;
    promptPackId?: string;
  };
}

/** Wire shape nested under HOUSEHOLD_STATE_SYNC quests[].evolution */
export interface EvolutionSyncWire {
  schema_version: number;
  status: EvolutionStatus;
  class_id?: EvolutionClassId;
  class_label?: string;
  manifest_version?: number;
  congrats_line?: string;
  plate?: { w: number; h: number; cf: string };
  in_collection?: boolean;
  /** Required when status=ready; omitted while generating so hub never prefetches. */
  assets?: {
    l1: { url: string; sha256: string; bytes: number };
    geared: { url: string; sha256: string; bytes: number };
    congrats_wav?: {
      url: string;
      sha256: string;
      bytes: number;
      sample_rate?: number;
      channels?: number;
    };
  };
}

export const CLASS_CATALOG: EvolutionClassId[] = ['WARRIOR', 'MAGE', 'ALCHEMIST'];
export const MAX_CONGRATS_LINE = 36;
export const MAX_CLASS_LABEL = 16;
export const MAX_THIMG1_BYTES = 300 * 1024;

/**
 * Per-child evolution state stored on TaskDefinition (PWA IDB).
 * Hub only receives the wire fragment when parent-approved `ready`.
 */
export type TaskEvolutionUiStatus =
  | 'idle'
  | 'generating'
  | 'awaiting_approval'
  | 'ready'
  | 'failed'
  | 'rejected';

export interface TaskEvolutionState {
  status: TaskEvolutionUiStatus;
  jobId?: string;
  classId?: EvolutionClassId;
  classLabel?: string;
  congratsLine?: string;
  /** Present once generation succeeds (Approve promotes to hub-ready). */
  manifest?: EvolutionManifest;
  /**
   * Browser-displayable look for the parent approval modal / Quests thumbs.
   * Prefer short CDN `https://cdn…/preview.jpg` (survives companion MQTT);
   * may also be a local `data:image/…` URL. Hub assets stay THIMG1 `.bin`
   * and are never used as `<img src>`. Not synced to the hub wire fragment.
   */
  previewDataUrl?: string;
  error?: string;
  /** ClassKit placeholder was shown instead of AI face→role art. */
  usedKitFallback?: boolean;
  /** Parent toast when AI image failed (quota, gateway, …). */
  imageWarning?: string;
  /**
   * TEMP EVO DEBUG — human-readable pipeline summary for the Adventure Art modal.
   * Safe to delete once image path is stable.
   */
  imageDebug?: string;
  facePurgedAt?: number;
  updatedAt: number;
  /**
   * First parent-approved look (PNG/JPEG data URL). Immutable seed for
   * daily outfit/gear variations on recurring quests. Not synced to hub.
   */
  seedPreviewDataUrl?: string;
  /**
   * Quest `start_time` (Unix seconds) this daily outfit was generated (or
   * attempted) for. Idempotency — skip re-gen when it already matches the
   * upcoming start, including after a failed bake so we do not retry-loop.
   */
  dailyOutfitForStartAt?: number;
  /** Wall-clock ms when the last daily outfit job finished (telemetry). */
  lastDailyOutfitGenAt?: number;
  /**
   * Set while a silent daily outfit job is in flight (status stays `ready`
   * so the hub keeps the previous plate). Cleared on success/failure.
   */
  dailyOutfitPendingStartAt?: number;
}
