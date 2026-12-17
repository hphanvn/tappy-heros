/**
 * Quest title → category / points / duration suggestions (rules + optional LLM).
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { aiOutputLanguageClause, resolveAiLocale } from '../../i18n/aiLocale.js';
import type { AppLocale } from '../../i18n/preference.js';
import type { CoachTaskCategory } from './types.js';

export interface QuestSuggestion {
  title: string;
  category: CoachTaskCategory;
  basePoints: number;
  estimateDurationMinutes: number;
  reminderTime: string;
  rationale: string;
  source: 'rules' | 'llm';
}

const KEYWORDS: Array<{
  re: RegExp;
  category: CoachTaskCategory;
  points: number;
  minutes: number;
  reminder: string;
}> = [
  { re: /teeth|brush|floss|mouth/i, category: 'HYGIENE', points: 40, minutes: 10, reminder: '07:30' },
  { re: /bath|shower|wash|soap|hand/i, category: 'HYGIENE', points: 45, minutes: 15, reminder: '19:00' },
  { re: /bed|make.?bed|pillow|blanket/i, category: 'RESPONSIBILITY', points: 35, minutes: 8, reminder: '07:45' },
  { re: /room|tidy|clean|toys|pickup|pick.?up/i, category: 'RESPONSIBILITY', points: 50, minutes: 15, reminder: '17:00' },
  { re: /dish|sink|table|kitchen/i, category: 'RESPONSIBILITY', points: 40, minutes: 10, reminder: '18:30' },
  { re: /homework|read|book|study|math|spell/i, category: 'ACADEMIC', points: 60, minutes: 20, reminder: '16:00' },
  { re: /lunch|fruit|veg|eat|meal|breakfast|dinner/i, category: 'NUTRITION', points: 35, minutes: 15, reminder: '12:00' },
  { re: /pet|plant|water|feed/i, category: 'RESPONSIBILITY', points: 40, minutes: 8, reminder: '17:30' },
  { re: /backpack|shoes|jacket|ready|school/i, category: 'RESPONSIBILITY', points: 35, minutes: 8, reminder: '08:00' },
];

function titleCase(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ');
  if (!t) return 'New quest';
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function suggestQuestFromTitleRules(
  rawTitle: string,
  maxPoints = 100000
): QuestSuggestion {
  const title = titleCase(rawTitle || 'New quest');
  for (const row of KEYWORDS) {
    if (row.re.test(title)) {
      return {
        title,
        category: row.category,
        basePoints: Math.max(1, Math.min(maxPoints, row.points)),
        estimateDurationMinutes: row.minutes,
        reminderTime: row.reminder,
        rationale: `Matched “${row.category.toLowerCase()}” habits — points and time set for a typical ${row.minutes}m window.`,
        source: 'rules',
      };
    }
  }
  return {
    title,
    category: 'CUSTOM',
    basePoints: Math.max(1, Math.min(maxPoints, 50)),
    estimateDurationMinutes: 15,
    reminderTime: '08:00',
    rationale: 'General quest defaults — tweak points if it should feel bigger or smaller.',
    source: 'rules',
  };
}

export async function suggestQuestFromTitle(
  rawTitle: string,
  opts?: { llm?: ILlmProvider | null; maxPoints?: number; locale?: AppLocale }
): Promise<QuestSuggestion> {
  const maxPoints = opts?.maxPoints ?? 100000;
  const locale = resolveAiLocale(opts?.locale);
  const rules = suggestQuestFromTitleRules(rawTitle, maxPoints);
  const llm = opts?.llm;
  if (!llm) return rules;
  try {
    const ping = await llm.ping();
    if (!ping.ok || ping.detail === 'FakeLlmAdapter') return rules;
    const completion = await llm.complete({
      modelAlias: 'coach-fast',
      idempotencyKey: `quest-suggest-${Date.now()}`,
      temperature: 0.3,
      maxOutputTokens: 300,
      messages: [
        {
          role: 'system',
          content: [
            'Suggest one kids chore quest as JSON: title, category (HYGIENE|NUTRITION|RESPONSIBILITY|ACADEMIC|CUSTOM), basePoints (25-80), estimateDurationMinutes (5-30), reminderTime (HH:mm), rationale (one short sentence). No shame language.',
            aiOutputLanguageClause(locale),
          ].join(' '),
        },
        { role: 'user', content: `Parent typed: "${rawTitle.trim()}"` },
      ],
    });
    let json: unknown = completion.json;
    if (!json) {
      try {
        json = JSON.parse(completion.text);
      } catch {
        return rules;
      }
    }
    const o = json as Record<string, unknown>;
    const cats = ['HYGIENE', 'NUTRITION', 'RESPONSIBILITY', 'ACADEMIC', 'CUSTOM'] as const;
    const category = cats.includes(o.category as (typeof cats)[number])
      ? (o.category as CoachTaskCategory)
      : rules.category;
    return {
      title: typeof o.title === 'string' && o.title.trim() ? titleCase(o.title) : rules.title,
      category,
      basePoints: Math.max(
        1,
        Math.min(maxPoints, Number(o.basePoints) || rules.basePoints)
      ),
      estimateDurationMinutes: Math.max(
        1,
        Math.min(240, Number(o.estimateDurationMinutes) || rules.estimateDurationMinutes)
      ),
      reminderTime:
        typeof o.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(o.reminderTime)
          ? o.reminderTime
          : rules.reminderTime,
      rationale:
        typeof o.rationale === 'string' && o.rationale.trim()
          ? o.rationale.trim().slice(0, 160)
          : rules.rationale,
      source: 'llm',
    };
  } catch {
    return rules;
  }
}
