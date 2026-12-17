/**
 * LLM-backed class assignment with Rules fallback (EV-U-04).
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import type { ClassAssignment, EvoLlmAlias } from './types.js';
import { parseClassAssignmentJson } from './schemas.js';
import { rulesAssignClass, petCatalogSize, type CategoryHint } from './RulesClassAssigner.js';
import {
  ADVENTURE_ART_PROMPT_PACK_ID,
  classAssignSystemPrompt,
  petAppearanceVariationClause,
} from './prompts.js';
import { aiOutputLanguageClause, resolveAiLocale } from '../../i18n/aiLocale.js';
import type { AppLocale } from '../../i18n/preference.js';

export interface ClassAssignInput {
  questTitle: string;
  categoryHint?: CategoryHint;
  childDisplayName?: string;
  heroType?: string;
  locale?: string | AppLocale;
  promptPackId?: string;
  modelAlias?: EvoLlmAlias;
  idempotencyKey: string;
  /** Careers already used for this kid — Rules path skips them; LLM is asked to avoid them. */
  excludeClassLabels?: string[];
  /** Historical list of all used pet labels for this child (used to track variationIndex on rollover). */
  usedLabelsHistory?: string[];
}

export async function assignClass(
  llm: ILlmProvider | null,
  input: ClassAssignInput
): Promise<ClassAssignment> {
  const promptPackId = input.promptPackId ?? ADVENTURE_ART_PROMPT_PACK_ID;
  const alias = input.modelAlias ?? 'evo-class-fast';
  const excludeClassLabels = input.excludeClassLabels ?? [];
  const usedLabelsHistory = input.usedLabelsHistory ?? [];
  const isRollover =
    excludeClassLabels.length >= 125 ||
    (excludeClassLabels.length > 0 &&
      excludeClassLabels.length >= petCatalogSize());

  const appLocale = resolveAiLocale(
    input.locale === 'vi' || input.locale === 'en' ? input.locale : undefined
  );

  if (!llm) {
    return rulesAssignClass({
      questTitle: input.questTitle,
      categoryHint: input.categoryHint,
      promptPackId,
      excludeClassLabels,
      usedLabelsHistory,
    });
  }

  const userPayload = {
    quest_title: input.questTitle,
    category_hint: input.categoryHint ?? 'custom',
    child_display_name: input.childDisplayName ?? 'Hero',
    hero_type: input.heroType ?? 'boy_primary',
    locale: appLocale === 'vi' ? 'vi-VN' : 'en-US',
    avoid_class_labels: isRollover ? [] : excludeClassLabels,
    is_rollover: isRollover,
  };

  try {
    const result = await llm.complete({
      modelAlias: alias,
      temperature: 0.2,
      idempotencyKey: `${input.idempotencyKey}:class`,
      messages: [
        {
          role: 'system',
          content: classAssignSystemPrompt(aiOutputLanguageClause(appLocale)),
        },
        { role: 'user', content: JSON.stringify(userPayload) },
      ],
      responseFormat: {
        type: 'json_schema',
        jsonSchema: {
          name: 'evo_class_assignment_v2_career',
          strict: true,
          schema: { type: 'object' },
        },
      },
    });

    const json = result.json ?? JSON.parse(result.text);
    const assignment = parseClassAssignmentJson(json, {
      promptPackId,
      assigner: 'LLM',
      llmMeta: {
        providerId: result.meta.providerId,
        modelId: result.meta.modelId,
        requestId: result.meta.requestId,
      },
    });
    // If the model reused an avoided label during non-rollover, fall back to Rules with excludes.
    const avoided = new Set(excludeClassLabels.map((l) => l.trim().toLowerCase()).filter(Boolean));
    if (!isRollover && avoided.has(assignment.classLabel.trim().toLowerCase())) {
      return rulesAssignClass({
        questTitle: input.questTitle,
        categoryHint: input.categoryHint,
        promptPackId,
        excludeClassLabels,
        usedLabelsHistory,
      });
    }

    // On rollover or if this pet type was already in usedLabelsHistory, ensure distinct appearance variation
    const historyCounts = new Map<string, number>();
    for (const l of usedLabelsHistory) {
      const k = l.trim().toLowerCase();
      if (k) historyCounts.set(k, (historyCounts.get(k) ?? 0) + 1);
    }
    const priorCount = historyCounts.get(assignment.classLabel.trim().toLowerCase()) ?? 0;
    const variationIndex = isRollover ? Math.max(1, priorCount) : priorCount;

    if (variationIndex > 0) {
      const variationClause = petAppearanceVariationClause(variationIndex);
      const enhancedL1 = `${assignment.imageBriefL1}. ${variationClause}`.slice(0, 600);
      const enhancedGeared = `${assignment.imageBriefGeared}. ${variationClause}`.slice(0, 600);
      return {
        ...assignment,
        imageBriefL1: enhancedL1,
        imageBriefGeared: enhancedGeared,
      };
    }
    return assignment;
  } catch {
    // one repair path: try again is skipped in Fake; go Rules
    return rulesAssignClass({
      questTitle: input.questTitle,
      categoryHint: input.categoryHint,
      promptPackId,
      excludeClassLabels,
      usedLabelsHistory,
    });
  }
}
