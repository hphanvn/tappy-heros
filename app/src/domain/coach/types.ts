/**
 * AI Hero Coach — domain types (provider-agnostic).
 * @see docs/tech-design/ai-hero-coach-architecture.md
 */

import type { AgeBracket } from '../entities/ChildProfile.js';

/** Mirrors TaskCategory — kept local to avoid circular imports with ChoreTask. */
export type CoachTaskCategory =
  | 'HYGIENE'
  | 'NUTRITION'
  | 'RESPONSIBILITY'
  | 'ACADEMIC'
  | 'CUSTOM';

/** Mirrors WeekdayIndex (0=Mon … 6=Sun). */
export type CoachWeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type TraitId =
  | 'INITIATIVE'
  | 'CONSISTENCY'
  | 'FOCUS'
  | 'CARE'
  | 'RESPONSIBILITY'
  | 'COURAGE'
  | 'COOPERATION';

export const ALL_TRAITS: readonly TraitId[] = [
  'INITIATIVE',
  'CONSISTENCY',
  'FOCUS',
  'CARE',
  'RESPONSIBILITY',
  'COURAGE',
  'COOPERATION',
] as const;

/** Kid-safe labels for parent UI (never “weakness”). */
export const TRAIT_LABELS: Record<TraitId, string> = {
  INITIATIVE: 'Starting strong',
  CONSISTENCY: 'Showing up',
  FOCUS: 'Finishing what you start',
  CARE: 'Looking after things',
  RESPONSIBILITY: 'Owning the job',
  COURAGE: 'Trying hard things',
  COOPERATION: 'Working together',
};

const TRAIT_LABELS_VI: Record<TraitId, string> = {
  INITIATIVE: 'Chủ động bắt đầu',
  CONSISTENCY: 'Đều đặn mỗi ngày',
  FOCUS: 'Làm đến nơi đến chốn',
  CARE: 'Biết giữ gìn, chăm sóc',
  RESPONSIBILITY: 'Tự nhận trách nhiệm',
  COURAGE: 'Dám thử việc khó',
  COOPERATION: 'Biết hợp tác',
};

/** Locale-aware trait label for generated prose (UI uses the i18n catalog). */
export function traitLabel(id: TraitId, locale: 'en' | 'vi' = 'en'): string {
  return (locale === 'vi' ? TRAIT_LABELS_VI : TRAIT_LABELS)[id];
}

export type BatteryKind = 'MIRROR_WEEK_A' | 'MIRROR_WEEK_B' | 'LIFE';

export interface ProbeChecklistItem {
  id: string;
  label: string;
}

export interface PersonalityProbe {
  probeId: string;
  title: string;
  primaryTrait: TraitId;
  secondaryTrait?: TraitId;
  ageBrackets: AgeBracket[];
  category: CoachTaskCategory;
  estimateDurationMinutes: number;
  /** Flat modest points — avoid reward bias during assessment. */
  basePoints: number;
  reminderTime: string;
  checklist: ProbeChecklistItem[];
  battery: BatteryKind;
  isomorphicGroup?: string;
  iconSlug?: string;
}

export type EvidenceKind =
  | 'COMPLETION'
  | 'REVOKE'
  | 'TIMEOUT'
  | 'STREAK'
  | 'CATEGORY'
  | 'PARENT_NOTE'
  | 'BATTERY_PROBE';

export interface EvidenceItem {
  kind: EvidenceKind;
  summary: string;
  weight: number;
  refs: string[];
}

export interface TraitScore {
  traitId: TraitId;
  /** 0..1 capability estimate */
  score: number;
  /** 0..1 confidence */
  confidence: number;
  evidence: EvidenceItem[];
  trend: 'RISING' | 'STABLE' | 'FALLING';
  updatedAt: number;
}

export interface ChildCapabilityProfile {
  schemaVersion: 1;
  childId: string;
  householdId: string;
  ageBracket: AgeBracket;
  lookbackDays: number;
  traits: TraitScore[];
  strengths: TraitId[];
  growthAreas: TraitId[];
  parentPriors: string[];
  batteryComplete: boolean;
  modelMeta: {
    featureExtractorVersion: string;
    inferenceMode: 'RULES' | 'LLM_ASSISTED' | 'HYBRID';
    providerId?: string;
    promptPackId?: string;
  };
  updatedAt: number;
}

export interface ProbeOutcomeInput {
  probeId: string;
  taskId: string;
  executionId: string;
  /** Hub/PWA: completed and parent-approved */
  completed: boolean;
  timedOut: boolean;
  revoked: boolean;
  /** Seconds from quest start_time to NFC tap; null if unknown */
  startLatencySeconds: number | null;
  /** Checklist yes ratio 0..1 */
  checklistRatio: number;
  /** Window minutes from probe */
  windowMinutes: number;
  primaryTrait: TraitId;
  secondaryTrait?: TraitId;
  ageBracket: AgeBracket;
  /** When the outcome happened (Unix ms) — drives recency decay; absent = now. */
  observedAt?: number;
  /** Battery probe vs life (Coach) quest — absent = battery. */
  battery?: BatteryKind;
}

export interface QuestPackRequest {
  schemaVersion: 1;
  child: {
    childId: string;
    name: string;
    ageBracket: AgeBracket;
    heroSlug: string;
    heroStage: number;
  };
  profile: ChildCapabilityProfile;
  householdConstraints: {
    maxQuests: number;
    bannedCategories?: CoachTaskCategory[];
    existingTaskIds: string[];
    timezone: string;
    weekStartEpoch: number;
  };
  policy: {
    growthShare: number;
    strengthShare: number;
    tone: 'ENCOURAGING' | 'PLAYFUL' | 'CALM';
  };
  /**
   * Optional parent-chosen weekly focus (topic / value / life skill).
   * When set, the LLM should center quests around this without shaming.
   */
  parentFocusTopic?: string;
  /** App UI locale — LLM prose follows this language. */
  locale?: 'en' | 'vi';
}

export interface GeneratedQuestDraft {
  clientDraftId: string;
  title: string;
  category: CoachTaskCategory;
  basePoints: number;
  estimateDurationMinutes: number;
  reminderTime?: string;
  repeatWeekdays: CoachWeekdayIndex[];
  trainingGoal: {
    primaryTrait: TraitId;
    mode: 'GROWTH' | 'STRENGTH';
    scaffoldLevel: 1 | 2 | 3 | 4;
  };
  heroLine: string;
  parentRationale: string;
  voiceNoteScript?: string;
}

export interface ProviderCallMeta {
  providerId: string;
  modelId: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  requestId: string;
}

export interface QuestPackResult {
  schemaVersion: 1;
  requestId: string;
  drafts: GeneratedQuestDraft[];
  weeklyNarrativeForParent: string;
  providerMeta: ProviderCallMeta;
}

/** Optional metadata stored on TaskDefinition for battery quests (PWA-only). */
export interface TaskAssessmentMeta {
  probeId: string;
  primaryTrait: TraitId;
  secondaryTrait?: TraitId;
  battery: BatteryKind;
  checklist: ProbeChecklistItem[];
  isomorphicGroup?: string;
  /** AI Hero Coach draft goal this life quest trains (battery `LIFE`). */
  coachGoal?: {
    mode: 'GROWTH' | 'STRENGTH';
    scaffoldLevel: 1 | 2 | 3 | 4;
  };
}
