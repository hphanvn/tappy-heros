/**
 * LLM-assisted quest pack generation with JSON validation + rules repair path.
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { aiOutputLanguageClause, resolveAiLocale } from '../../i18n/aiLocale.js';
import { planQuestPackRules } from './RulesCurriculumPlanner.js';
import { TRAIT_LABELS, traitLabel, type GeneratedQuestDraft, type QuestPackRequest, type QuestPackResult, type TraitId } from './types.js';
import { describeParentPriors } from './parentPriors.js';

const DRAFT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['weeklyNarrativeForParent', 'drafts'],
  properties: {
    weeklyNarrativeForParent: { type: 'string' },
    drafts: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'title',
          'category',
          'basePoints',
          'estimateDurationMinutes',
          'reminderTime',
          'trainingMode',
          'primaryTrait',
          'scaffoldLevel',
          'heroLine',
          'parentRationale',
        ],
        properties: {
          title: { type: 'string' },
          category: {
            type: 'string',
            enum: ['HYGIENE', 'NUTRITION', 'RESPONSIBILITY', 'ACADEMIC', 'CUSTOM'],
          },
          basePoints: { type: 'integer', minimum: 1, maximum: 100000 },
          estimateDurationMinutes: { type: 'integer', minimum: 1, maximum: 240 },
          reminderTime: { type: 'string' },
          trainingMode: { type: 'string', enum: ['GROWTH', 'STRENGTH'] },
          primaryTrait: {
            type: 'string',
            enum: [
              'INITIATIVE',
              'CONSISTENCY',
              'FOCUS',
              'CARE',
              'RESPONSIBILITY',
              'COURAGE',
              'COOPERATION',
            ],
          },
          scaffoldLevel: { type: 'integer', enum: [1, 2, 3, 4] },
          heroLine: { type: 'string' },
          parentRationale: { type: 'string' },
        },
      },
    },
  },
} as const;

const DENY = /\b(lazy|stupid|dumb|bad kid|worthless|weakness|disorder|adhd|autism)\b/i;

function sanitizeLine(s: string, fallback: string): string {
  const t = (s || '').trim().slice(0, 160);
  if (!t || DENY.test(t)) return fallback;
  return t;
}

function isTrait(v: unknown): v is TraitId {
  return typeof v === 'string' && v in TRAIT_LABELS;
}

/** Once-per-day schedule (Mon–Sun) for single-topic Coach plans. */
const DAILY_WEEKDAYS: GeneratedQuestDraft['repeatWeekdays'] = [0, 1, 2, 3, 4, 5, 6];

export function parseLlmPackJson(
  json: unknown,
  request: QuestPackRequest,
  providerMeta: QuestPackResult['providerMeta']
): QuestPackResult | null {
  if (!json || typeof json !== 'object') return null;
  const obj = json as Record<string, unknown>;
  if (!Array.isArray(obj.drafts) || obj.drafts.length < 1) return null;

  const max = Math.max(1, Math.min(12, request.householdConstraints.maxQuests || 6));
  /** Single-quest topic plans run once per day — not a multi-quest week pack. */
  const dailyOnly = max === 1;

  const locale = resolveAiLocale(request.locale);
  const drafts: GeneratedQuestDraft[] = [];
  for (let i = 0; i < obj.drafts.length; i++) {
    const d = obj.drafts[i] as Record<string, unknown>;
    if (!isTrait(d.primaryTrait)) return null;
    const mode = d.trainingMode === 'STRENGTH' ? 'STRENGTH' : 'GROWTH';
    const trait = d.primaryTrait;
    const title = typeof d.title === 'string' ? d.title.trim() : '';
    if (!title) return null;
    const category = (
      ['HYGIENE', 'NUTRITION', 'RESPONSIBILITY', 'ACADEMIC', 'CUSTOM'] as const
    ).includes(d.category as never)
      ? (d.category as GeneratedQuestDraft['category'])
      : 'CUSTOM';
    const scaffoldLevel = ([1, 2, 3, 4] as const).includes(d.scaffoldLevel as never)
      ? (d.scaffoldLevel as 1 | 2 | 3 | 4)
      : 1;
    drafts.push({
      clientDraftId: `llm-${request.child.childId}-${i + 1}`,
      title: title.slice(0, 80),
      category,
      basePoints: Math.max(1, Math.min(100000, Number(d.basePoints) || 30)),
      estimateDurationMinutes: Math.max(
        1,
        Math.min(240, Number(d.estimateDurationMinutes) || 8)
      ),
      reminderTime:
        typeof d.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(d.reminderTime)
          ? d.reminderTime
          : mode === 'GROWTH'
            ? '08:00'
            : '16:30',
      repeatWeekdays: dailyOnly ? [...DAILY_WEEKDAYS] : [0, 1, 2, 3, 4],
      trainingGoal: { primaryTrait: trait, mode, scaffoldLevel },
      heroLine: sanitizeLine(
        String(d.heroLine ?? ''),
        locale === 'vi'
          ? `Hôm nay ${request.child.heroSlug} của con rèn luyện: ${traitLabel(trait, locale).toLowerCase()}.`
          : `Today your ${request.child.heroSlug} trains ${traitLabel(trait, locale).toLowerCase()}.`
      ),
      parentRationale: sanitizeLine(
        String(d.parentRationale ?? ''),
        mode === 'GROWTH'
          ? locale === 'vi'
            ? `Hỗ trợ điểm đang phát triển: ${traitLabel(trait, locale)}.`
            : `Scaffolds growth area: ${traitLabel(trait, locale)}.`
          : locale === 'vi'
            ? `Phát huy điểm mạnh: ${traitLabel(trait, locale)}.`
            : `Amplifies strength: ${traitLabel(trait, locale)}.`
      ),
    });
  }

  const trimmed = drafts.slice(0, max);
  const narrative = sanitizeLine(
    String(obj.weeklyNarrativeForParent ?? ''),
    dailyOnly
      ? 'One daily quest for this week’s focus topic.'
      : 'This week balances growth training with strength spotlight quests.'
  );

  return {
    schemaVersion: 1,
    requestId: `llm-${request.child.childId}-${Date.now()}`,
    drafts: trimmed,
    weeklyNarrativeForParent: narrative,
    providerMeta,
  };
}

export async function planQuestPackWithLlm(
  llm: ILlmProvider,
  request: QuestPackRequest,
  opts?: { allowRulesFallback?: boolean }
): Promise<QuestPackResult> {
  const allowRulesFallback = opts?.allowRulesFallback !== false;
  const locale = resolveAiLocale(request.locale);
  const growth =
    request.profile.growthAreas.map((t) => traitLabel(t, locale)).join(', ') ||
    traitLabel('INITIATIVE', locale);
  const strength =
    request.profile.strengths.map((t) => traitLabel(t, locale)).join(', ') ||
    traitLabel('CARE', locale);
  const traitSummary = request.profile.traits
    .map(
      (t) =>
        `${t.traitId} (${traitLabel(t.traitId, locale)}):${Math.round(t.score * 100)}%(c${Math.round(t.confidence * 100)})`
    )
    .join(' ');

  const focusTopic = request.parentFocusTopic?.trim().slice(0, 120) || '';

  const maxQuests = Math.max(1, Math.min(12, request.householdConstraints.maxQuests || 6));
  const singleDaily = maxQuests === 1;

  const system = [
    'You are AI Hero Coach for Tappy Heroes — a parent-approved kids habit product.',
    singleDaily
      ? 'Generate exactly ONE quest for the parent focus topic. It runs once per day (daily habit). Never shame the child. Never diagnose.'
      : 'Generate a weekly quest pack. Never shame the child. Never diagnose.',
    'Kid-facing heroLine must be encouraging training language.',
    singleDaily
      ? 'Pick the single best daily quest: prefer GROWTH on a weak trait unless the topic clearly celebrates a strength.'
      : 'About 60% GROWTH quests on weak traits, 40% STRENGTH on strong traits.',
    focusTopic
      ? singleDaily
        ? 'Center the one quest and the weekly narrative on the Parent focus topic.'
        : 'When a Parent focus topic is provided, center most quests and the weekly narrative on that topic while still balancing growth/strength traits.'
      : '',
    singleDaily
      ? 'Return JSON only: weeklyNarrativeForParent plus drafts with exactly 1 item.'
      : 'Return JSON only matching the schema.',
    aiOutputLanguageClause(locale),
  ]
    .filter(Boolean)
    .join(' ');

  const priors = request.profile.parentPriors || [];
  const progressHints = priors.filter((p) => p.startsWith('Progress insight:'));
  const parentOnly = priors.filter((p) => !p.startsWith('Progress insight:'));

  const user = [
    `Child: ${request.child.name} age=${request.child.ageBracket} hero=${request.child.heroSlug} stage=${request.child.heroStage}`,
    `Growth focus: ${growth}`,
    `Strength focus: ${strength}`,
    `Trait scores: ${traitSummary}`,
    singleDaily
      ? 'Max quests: 1 (exactly one daily quest for the topic — not a multi-quest week pack)'
      : `Max quests: ${maxQuests}`,
    `Tone: ${request.policy.tone}`,
    `Parent priors: ${describeParentPriors(parentOnly, locale).join(' ') || 'none'}`,
    focusTopic
      ? singleDaily
        ? `Parent focus topic (one daily quest only): ${focusTopic}`
        : `Parent focus topic (design the week around this): ${focusTopic}`
      : '',
    progressHints.length > 0
      ? `Progress page AI hints (personalize the week): ${progressHints.map((h) => h.replace(/^Progress insight:\s*/, '')).join(' | ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const completion = await llm.complete({
    modelAlias: 'coach-fast',
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: 0.4,
    maxOutputTokens: 1400,
    idempotencyKey: `pack-${request.child.childId}-${request.householdConstraints.weekStartEpoch}`,
    responseFormat: {
      type: 'json_schema',
      jsonSchema: {
        name: 'quest_pack_v1',
        schema: DRAFT_SCHEMA as unknown as Record<string, unknown>,
        strict: false,
      },
    },
  });

  const parsed = parseLlmPackJson(completion.json, request, completion.meta);
  if (parsed) return parsed;

  // One repair attempt with validator hint
  const repair = await llm.complete({
    modelAlias: 'coach-fast',
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
      { role: 'assistant', content: completion.text.slice(0, 2000) },
      {
        role: 'user',
        content:
          'Your JSON failed validation. Reply with corrected JSON only: weeklyNarrativeForParent + drafts array with required fields.',
      },
    ],
    temperature: 0.2,
    idempotencyKey: `pack-repair-${request.child.childId}-${Date.now()}`,
  });

  let repairJson: unknown = repair.json;
  if (!repairJson) {
    try {
      repairJson = JSON.parse(repair.text);
    } catch {
      repairJson = null;
    }
  }
  const repaired = parseLlmPackJson(repairJson, request, repair.meta);
  if (repaired) return repaired;

  if (!allowRulesFallback) {
    throw new Error('AI returned a pack we could not read. Try again.');
  }

  // Deterministic fallback (tests / legacy dogfood only — not parent Coach UI)
  const rules = planQuestPackRules(request);
  return {
    ...rules,
    weeklyNarrativeForParent: `${rules.weeklyNarrativeForParent} (Rules fallback after LLM parse failure.)`,
    providerMeta: {
      ...rules.providerMeta,
      providerId: 'rules-fallback',
    },
  };
}
