/**
 * AI Hero Coach draft → TaskDefinition that keeps the draft's training goal and hero
 * line, so approving the quest feeds CoachOutcomeService / PersonalityEngine as
 * life-quest evidence (battery `LIFE`, architecture §3.3).
 */

import {
  ALL_WEEKDAYS,
  normalizeTaskDefinition,
  type TaskDefinition,
} from '../entities/ChoreTask.js';
import type {
  GeneratedQuestDraft,
  ProbeChecklistItem,
  TaskAssessmentMeta,
  TraitId,
} from './types.js';

/** One trait-specific check plus a shared "finished" check — keeps Review under 8s. */
const COACH_TRAIT_CHECK: Record<TraitId, ProbeChecklistItem> = {
  INITIATIVE: { id: 'coach_self_start', label: 'Started on their own' },
  CONSISTENCY: { id: 'coach_on_time', label: 'Did it at the usual time' },
  FOCUS: { id: 'coach_stayed', label: 'Stayed with it to the end' },
  CARE: { id: 'coach_careful', label: 'Took care doing it' },
  RESPONSIBILITY: { id: 'coach_owned', label: 'Owned it without a rescue' },
  COURAGE: { id: 'coach_tried', label: 'Gave the hard part a real try' },
  COOPERATION: { id: 'coach_together', label: 'Worked well with others' },
};

const COACH_DONE_CHECK: ProbeChecklistItem = {
  id: 'coach_done',
  label: 'Finished the quest as described',
};

export function coachChecklistForTrait(trait: TraitId): ProbeChecklistItem[] {
  return [COACH_TRAIT_CHECK[trait], COACH_DONE_CHECK];
}

/** Stable probe id per trained trait — Coach life quests share a construct per trait. */
export function coachProbeId(trait: TraitId): string {
  return `COACH_${trait}`;
}

export function coachAssessmentFromDraft(draft: GeneratedQuestDraft): TaskAssessmentMeta {
  const trait = draft.trainingGoal.primaryTrait;
  return {
    probeId: coachProbeId(trait),
    primaryTrait: trait,
    battery: 'LIFE',
    checklist: coachChecklistForTrait(trait),
    coachGoal: {
      mode: draft.trainingGoal.mode,
      scaffoldLevel: draft.trainingGoal.scaffoldLevel,
    },
  };
}

export function coachDraftToTask(
  draft: GeneratedQuestDraft,
  input: { id: string; householdId: string; childId: string }
): TaskDefinition {
  return normalizeTaskDefinition({
    id: input.id,
    householdId: input.householdId,
    category: draft.category,
    title: draft.title,
    basePoints: draft.basePoints,
    cooldownSeconds: 0,
    estimateDurationMinutes: draft.estimateDurationMinutes,
    iconSlug: 'star',
    isActive: true,
    reminderTime: draft.reminderTime ?? '08:00',
    repeatWeekdays:
      draft.repeatWeekdays.length > 0 ? draft.repeatWeekdays : ALL_WEEKDAYS.slice(0, 5),
    assignedChildIds: [input.childId],
    hasVoiceNote: false,
    assessment: coachAssessmentFromDraft(draft),
    heroLine: draft.heroLine,
  });
}
