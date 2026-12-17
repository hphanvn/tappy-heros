/**
 * AI (or rules) suggestions for milestone real-world reward items.
 * Parent-facing — age-aware, budget-aware, never a live storefront.
 */

import type { AgeBracket } from '../entities/ChildProfile.js';
import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { aiOutputLanguageClause, resolveAiLocale } from '../../i18n/aiLocale.js';
import type { AppLocale } from '../../i18n/preference.js';
import { amazonProductUrl, amazonSearchUrl } from './RewardAffiliate.js';
import { TIER_GIFTS } from './RewardCatalog.js';

export interface RewardItemSuggestion {
  title: string;
  rationale: string;
  /** Soft budget hint in cents — planning context, not a hard price tag */
  budgetHintCents: number;
  category: 'experience' | 'creative' | 'stem' | 'outdoor' | 'family' | 'comfort';
  /** Optional Amazon ASIN for thumbnail + deep link */
  affiliateAsin?: string;
  /** Tagged affiliate URL (product or search) */
  affiliateUrl: string;
  source: 'rules' | 'llm';
}

const TIER_BUDGET: Record<number, number> = {
  1: 999,
  2: 1499,
  3: 2499,
  4: 2999,
  5: 4999,
  6: 5999,
  7: 4500,
  8: 7500,
  9: 8500,
  10: 15000,
};

type RuleRow = {
  title: string;
  category: RewardItemSuggestion['category'];
  tiers: number[];
  asin?: string;
};

const RULES_BY_AGE: Record<AgeBracket, RuleRow[]> = {
  EARLY_3_5: [
    { title: 'Hero sticker pack + certificate', category: 'creative', tiers: [1] },
    { title: 'Picture book adventure set', category: 'creative', tiers: [2, 3] },
    { title: 'National Geographic kids science kit', category: 'stem', tiers: [3, 4], asin: 'B08CJ6B7XX' },
    { title: 'Family picnic day', category: 'family', tiers: [4, 5, 8] },
    { title: 'Wooden building blocks set', category: 'creative', tiers: [5, 6], asin: 'B07D34F1VX' },
    { title: 'Outdoor scooter afternoon', category: 'outdoor', tiers: [6, 7] },
    { title: 'Cozy bedtime story night', category: 'comfort', tiers: [1, 2] },
    { title: 'Zoo or aquarium morning', category: 'experience', tiers: [8, 9, 10] },
  ],
  PRIMARY_6_8: [
    { title: 'Hero sticker + achievement certificate', category: 'creative', tiers: [1] },
    { title: 'Adventure comic or chapter book', category: 'creative', tiers: [2] },
    { title: 'Hands-on science experiment kit', category: 'stem', tiers: [3, 4], asin: 'B08CJ6B7XX' },
    { title: 'Family cooperative board game', category: 'family', tiers: [4, 5], asin: 'B00UHI8E04' },
    { title: 'LEGO Classic creative brick box', category: 'stem', tiers: [5, 6], asin: 'B00NHQF65S' },
    { title: 'STEM robotics starter', category: 'stem', tiers: [6, 7], asin: 'B07PP5W7HT' },
    { title: 'Rollerblades / outdoor sports gear', category: 'outdoor', tiers: [7] },
    { title: 'Theme-park or outing day', category: 'experience', tiers: [8, 9] },
    { title: 'Ukulele starter kit', category: 'creative', tiers: [9], asin: 'B07Q9MCLRZ' },
    { title: 'Bike upgrade day', category: 'outdoor', tiers: [10] },
  ],
  PRETEEN_9_12: [
    { title: 'Quest badge print + journal', category: 'creative', tiers: [1] },
    { title: 'Graphic novel trilogy pick', category: 'creative', tiers: [2, 3] },
    { title: 'Advanced science / chemistry kit', category: 'stem', tiers: [3, 4], asin: 'B08CJ6B7XX' },
    { title: 'Strategy board game night', category: 'family', tiers: [4, 5], asin: 'B00UHI8E04' },
    { title: 'LEGO engineering set', category: 'stem', tiers: [5, 6], asin: 'B00NHQF65S' },
    { title: 'Coding robot kit', category: 'stem', tiers: [6, 7], asin: 'B07PP5W7HT' },
    { title: 'Skate / outdoor sport gear', category: 'outdoor', tiers: [7] },
    { title: 'Concert or special outing', category: 'experience', tiers: [8] },
    { title: 'Ukulele starter kit', category: 'creative', tiers: [9], asin: 'B07Q9MCLRZ' },
    { title: 'Milestone tablet / bike day', category: 'experience', tiers: [10] },
  ],
};

function clampTier(tier: number): number {
  return Math.max(1, Math.min(10, Math.round(tier)));
}

function normalizeTitle(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function titlesLooselyMatch(a: string, b: string): boolean {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;
  const wa = new Set(na.split(' ').filter((w) => w.length > 2));
  const wb = nb.split(' ').filter((w) => w.length > 2);
  if (wb.length === 0) return false;
  const hit = wb.filter((w) => wa.has(w)).length;
  return hit >= Math.min(2, wb.length) && hit / wb.length >= 0.6;
}

export type RefreshRewardAffiliateResult = {
  affiliateAsin?: string;
  affiliateUrl: string;
  budgetHintCents?: number;
  source: 'catalog' | 'rules' | 'llm' | 'search';
};

/**
 * Resolve a fresh affiliate link for a parent-edited gift title.
 * Catalog/rules match first (real /dp/ ASINs), then optional LLM search query, else Amazon search.
 */
export async function refreshRewardAffiliate(input: {
  title: string;
  tier: number;
  ageBracket: AgeBracket;
  childName: string;
  pointThreshold: number;
  llm?: ILlmProvider | null;
}): Promise<RefreshRewardAffiliateResult> {
  const title = input.title.trim().slice(0, 80);
  const tier = clampTier(input.tier);
  const budget = TIER_BUDGET[tier] ?? 2999;
  if (!title) {
    return { affiliateUrl: amazonSearchUrl('kids gift'), budgetHintCents: budget, source: 'search' };
  }

  for (const gift of TIER_GIFTS) {
    if (!titlesLooselyMatch(title, gift.title)) continue;
    return {
      affiliateAsin: gift.asin,
      affiliateUrl: amazonProductUrl(gift.asin),
      budgetHintCents: gift.priceCents || budget,
      source: 'catalog',
    };
  }

  const pool = RULES_BY_AGE[input.ageBracket] ?? RULES_BY_AGE.PRIMARY_6_8;
  for (const row of pool) {
    if (!titlesLooselyMatch(title, row.title)) continue;
    return {
      affiliateAsin: row.asin,
      affiliateUrl: row.asin ? amazonProductUrl(row.asin) : amazonSearchUrl(row.title),
      budgetHintCents: budget,
      source: 'rules',
    };
  }

  const llm = input.llm;
  if (llm) {
    try {
      const ping = await llm.ping();
      if (ping.ok && ping.detail !== 'FakeLlmAdapter') {
        const completion = await llm.complete({
          modelAlias: 'coach-fast',
          idempotencyKey: `reward-link-${tier}-${normalizeTitle(title).slice(0, 40)}-${Date.now()}`,
          temperature: 0.3,
          maxOutputTokens: 220,
          messages: [
            {
              role: 'system',
              content: [
                'You refresh an Amazon browse link for a parent-edited kids gift title.',
                'Return JSON only: { "searchQuery": string, "budgetHintCents"?: number }',
                'searchQuery: short Amazon-friendly product search for this exact gift idea.',
                'Age-appropriate. No hard-sell. No URLs.',
              ].join(' '),
            },
            {
              role: 'user',
              content: [
                `Child: ${input.childName} (${input.ageBracket.replace(/_/g, ' ')})`,
                `Tier: ${tier} / ${input.pointThreshold.toLocaleString()} pts`,
                `Gift title: ${title}`,
                'Produce the best Amazon search query for this gift.',
              ].join('\n'),
            },
          ],
        });

        let json: unknown = completion.json;
        if (!json) {
          try {
            json = JSON.parse(completion.text);
          } catch {
            json = null;
          }
        }
        if (json && typeof json === 'object') {
          const o = json as Record<string, unknown>;
          const searchQuery =
            typeof o.searchQuery === 'string' && o.searchQuery.trim()
              ? o.searchQuery.trim().slice(0, 80)
              : title;
          const budgetHintCents = Number(o.budgetHintCents);
          return {
            affiliateUrl: amazonSearchUrl(searchQuery),
            budgetHintCents: Number.isFinite(budgetHintCents)
              ? Math.max(500, Math.min(50000, budgetHintCents))
              : budget,
            source: 'llm',
          };
        }
      }
    } catch {
      // fall through to search
    }
  }

  return {
    affiliateUrl: amazonSearchUrl(title),
    budgetHintCents: budget,
    source: 'search',
  };
}

export function suggestRewardItemsRules(input: {
  tier: number;
  ageBracket: AgeBracket;
  childName: string;
  currentTitle?: string;
  count?: number;
}): RewardItemSuggestion[] {
  const tier = clampTier(input.tier);
  const budget = TIER_BUDGET[tier] ?? 2999;
  const count = input.count ?? 4;
  const out: RewardItemSuggestion[] = [];

  // Lead with real catalog products (earnable affiliate dp links).
  const catalogOrder = [
    TIER_GIFTS[tier - 1],
    ...TIER_GIFTS.filter((_, i) => i !== tier - 1),
  ].filter(Boolean);
  for (const gift of catalogOrder) {
    if (out.length >= count) break;
    if (
      input.currentTitle &&
      gift.title.toLowerCase() === input.currentTitle.trim().toLowerCase()
    ) {
      continue;
    }
    out.push({
      title: gift.title,
      category: 'stem',
      budgetHintCents: gift.priceCents || budget,
      rationale: `Real Amazon product pick for ${input.childName} — open the link when you’re ready.`,
      affiliateAsin: gift.asin,
      affiliateUrl: amazonProductUrl(gift.asin),
      source: 'rules',
    });
  }

  const pool = RULES_BY_AGE[input.ageBracket] ?? RULES_BY_AGE.PRIMARY_6_8;
  for (const row of pool) {
    if (out.length >= count) break;
    if (
      input.currentTitle &&
      row.title.toLowerCase() === input.currentTitle.trim().toLowerCase()
    ) {
      continue;
    }
    if (out.some((s) => s.title === row.title)) continue;
    out.push({
      title: row.title,
      category: row.category,
      budgetHintCents: budget,
      rationale: `Age-fit idea for ${input.childName}.`,
      affiliateAsin: row.asin,
      affiliateUrl: row.asin ? amazonProductUrl(row.asin) : amazonSearchUrl(row.title),
      source: 'rules',
    });
  }
  return out.slice(0, count);
}

export async function suggestRewardItems(input: {
  tier: number;
  ageBracket: AgeBracket;
  childName: string;
  pointThreshold: number;
  currentTitle?: string;
  llm?: ILlmProvider | null;
  count?: number;
  locale?: AppLocale;
}): Promise<RewardItemSuggestion[]> {
  const locale = resolveAiLocale(input.locale);
  const rules = suggestRewardItemsRules(input);
  const llm = input.llm;
  if (!llm) return rules;

  try {
    const ping = await llm.ping();
    if (!ping.ok || ping.detail === 'FakeLlmAdapter') return rules;

    const completion = await llm.complete({
      modelAlias: 'coach-fast',
      idempotencyKey: `reward-suggest-${input.tier}-${input.ageBracket}-${Date.now()}`,
      temperature: 0.55,
      maxOutputTokens: 600,
      messages: [
        {
          role: 'system',
          content: [
            'You help parents pick kid milestone gift ideas for a habit app.',
            'Return JSON only: { "suggestions": [ { "title", "rationale", "budgetHintCents", "category", "searchQuery" } ] }',
            'category must be one of: experience, creative, stem, outdoor, family, comfort.',
            'Suggest 4 searchable gift ideas (physical products parents might browse).',
            'searchQuery: short Amazon-friendly search string (English search terms OK for Amazon).',
            'Age-appropriate, parent-affordable for the tier budget.',
            'Titles under 60 chars. Rationale under 1 sentence.',
            aiOutputLanguageClause(locale),
          ].join(' '),
        },
        {
          role: 'user',
          content: [
            `Child: ${input.childName} (${input.ageBracket.replace(/_/g, ' ')})`,
            `Tier: ${input.tier} / threshold ${input.pointThreshold.toLocaleString()} pts`,
            `Soft budget hint: ~$${((TIER_BUDGET[clampTier(input.tier)] ?? 2999) / 100).toFixed(0)}`,
            `Current item: ${input.currentTitle || 'none'}`,
            'Suggest gift ideas worth browsing for this milestone.',
          ].join('\n'),
        },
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
    const root = json as Record<string, unknown>;
    const arr = Array.isArray(root.suggestions) ? root.suggestions : Array.isArray(json) ? json : null;
    if (!arr) return rules;

    const cats = ['experience', 'creative', 'stem', 'outdoor', 'family', 'comfort'] as const;
    const parsed: RewardItemSuggestion[] = [];
    for (const row of arr) {
      if (!row || typeof row !== 'object') continue;
      const o = row as Record<string, unknown>;
      const title = typeof o.title === 'string' ? o.title.trim().slice(0, 80) : '';
      if (!title) continue;
      const category = cats.includes(o.category as (typeof cats)[number])
        ? (o.category as RewardItemSuggestion['category'])
        : 'family';
      const searchQuery =
        typeof o.searchQuery === 'string' && o.searchQuery.trim()
          ? o.searchQuery.trim().slice(0, 80)
          : title;
      parsed.push({
        title,
        rationale:
          typeof o.rationale === 'string' && o.rationale.trim()
            ? o.rationale.trim().slice(0, 160)
            : rules[0]?.rationale ?? 'AI pick for this milestone.',
        budgetHintCents: Math.max(
          500,
          Math.min(50000, Number(o.budgetHintCents) || TIER_BUDGET[clampTier(input.tier)] || 2999)
        ),
        category,
        affiliateUrl: amazonSearchUrl(searchQuery),
        source: 'llm',
      });
      if (parsed.length >= (input.count ?? 4)) break;
    }
    return parsed.length > 0 ? parsed : rules;
  } catch {
    return rules;
  }
}
