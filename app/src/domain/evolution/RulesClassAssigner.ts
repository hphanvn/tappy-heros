/**
 * Class assignment when LLM is down or schema-invalid.
 * Picks a random on-theme dream career from CAREER_CATALOG (≥100),
 * skipping labels the child already used ("Try another" / other quests).
 */

import type { ClassAssignment } from './types.js';
import { clampClassLabel } from './schemas.js';
import {
  ADVENTURE_ART_PROMPT_PACK_ID,
  careerCongratsLine,
  careerSuccessBrief,
} from './prompts.js';
import {
  PET_CATALOG,
  pickPetForQuestWithVariation,
  type PetPick,
} from './PetCatalog.js';

export type CategoryHint =
  | 'chores_cleaning'
  | 'chores_physical'
  | 'reading'
  | 'academic'
  | 'care_health'
  | 'hygiene'
  | 'custom'
  | string;

export type RulesAssignOptions = {
  questTitle: string;
  categoryHint?: CategoryHint;
  promptPackId?: string;
  /** Career labels already used for this kid — will not be picked again when possible. */
  excludeClassLabels?: Iterable<string>;
  /** Historical list of all used pet labels for this child (used to track variationIndex on rollover). */
  usedLabelsHistory?: Iterable<string>;
  /** Injectable RNG for tests (returns [0, 1)). */
  random?: () => number;
};

function toAssignment(
  pick: PetPick,
  questTitle: string,
  promptPackId: string,
  variationIndex = 0
): ClassAssignment {
  const label = clampClassLabel(pick.label);
  const brief = careerSuccessBrief(label, questTitle, variationIndex);
  return {
    classId: pick.classId,
    classLabel: label,
    gearMotif: pick.gearMotif,
    environmentBefore: `everyday home before “${questTitle}”`.slice(0, 80),
    environmentAfter: `bright celebration after “${questTitle}”`.slice(0, 80),
    congratsLine: careerCongratsLine(label),
    imageBriefL1: brief,
    imageBriefGeared: brief,
    promptPackId,
    assigner: 'RULES',
  };
}

export function rulesAssignClass(input: RulesAssignOptions): ClassAssignment {
  const promptPackId = input.promptPackId ?? ADVENTURE_ART_PROMPT_PACK_ID;
  const result = pickPetForQuestWithVariation(
    input.questTitle,
    input.categoryHint,
    input.excludeClassLabels ?? [],
    input.usedLabelsHistory ?? [],
    input.random ?? Math.random
  );
  return toAssignment(result.pick, input.questTitle, promptPackId, result.variationIndex);
}

/** Helper for tests / UI — catalog size. */
export function petCatalogSize(): number {
  return PET_CATALOG.length;
}

export const careerCatalogSize = petCatalogSize;
