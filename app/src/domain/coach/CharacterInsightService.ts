/**
 * AI (or rules) character insight for Progress → Coach personalization.
 * Parent-safe language — never “weakness”; use growth / train areas.
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { aiOutputLanguageClause, resolveAiLocale } from '../../i18n/aiLocale.js';
import type { AppLocale } from '../../i18n/preference.js';
import { traitLabel, type TraitId } from './types.js';
import type { ChildProgressSnapshot } from './ProgressAnalytics.js';

export interface CharacterInsight {
  characterSummary: string;
  strengthsNarrative: string;
  growthNarrative: string;
  /** Short bullets Coach can use when building the weekly pack */
  coachHints: string[];
  source: 'llm' | 'rules';
  generatedAt: number;
}

function rulesInsight(
  snap: ChildProgressSnapshot,
  childName: string,
  locale: AppLocale = 'en'
): CharacterInsight {
  const strengthLabels = snap.strengths.map((id) => traitLabel(id, locale));
  const growthLabels = snap.growthAreas.map((id) => traitLabel(id, locale));
  // Only treat traits with evidence as "early signals" — zero-confidence neutrals
  // used to invent mid scores and a fake lean for brand-new kids.
  const topTraits = [...snap.traitBars]
    .filter((t) => t.confidencePct > 0 && t.scorePct > 0)
    .sort((a, b) => b.scorePct - a.scorePct)
    .slice(0, 2)
    .map((t) => traitLabel(t.traitId, locale));
  const vi = locale === 'vi';

  const characterSummary =
    snap.totalCompleted === 0
      ? vi
        ? `${childName} sẵn sàng bắt đầu. Khi nhiệm vụ được duyệt, chúng tôi sẽ vẽ điểm mạnh và lĩnh vực cần rèn cho HLV.`
        : `${childName} is ready to begin. Once quests are approved, we’ll map character strengths and growth areas for Coach.`
      : vi
        ? `${childName} đã hoàn thành ${snap.totalCompleted} nhiệm vụ trong ${snap.daysActive} ngày hoạt động. Điểm Anh hùng ${snap.heroScore} — ${snap.heroLabel}`
        : `${childName} has completed ${snap.totalCompleted} quest${
            snap.totalCompleted === 1 ? '' : 's'
          } across ${snap.daysActive} active day${snap.daysActive === 1 ? '' : 's'}. Hero Score ${
            snap.heroScore
          } — ${snap.heroLabel}`;

  const strengthsNarrative =
    strengthLabels.length > 0
      ? vi
        ? `Điểm mạnh đang lộ rõ: ${strengthLabels.join(', ')}. Dựa vào đây cho nhiệm vụ tạo tự tin.`
        : `Strengths showing up: ${strengthLabels.join(', ')}. Lean on these for confidence quests.`
      : topTraits.length > 0
        ? vi
          ? `Tín hiệu sớm nghiêng về ${topTraits.join(' và ')}. Tiếp tục duyệt để xác nhận.`
          : `Early signals lean toward ${topTraits.join(' and ')}. Keep collecting approvals to confirm.`
        : vi
          ? 'Chạy thử Tuần Gương để điểm mạnh hiện rõ hơn.'
          : 'Run Mirror Week trials so strengths can surface with confidence.';

  const growthNarrative =
    growthLabels.length > 0
      ? vi
        ? `Trọng tâm rèn: ${growthLabels.join(', ')}. HLV nên dựng nhiệm vụ ngắn, rõ ràng hơn.`
        : `Growth focus: ${growthLabels.join(', ')}. Coach should scaffold these with shorter, clearer quests.`
      : vi
        ? 'Chưa đủ tín hiệu cho lĩnh vực rèn — một Tuần Gương ngắn sẽ mở khóa.'
        : 'Not enough signal yet for growth areas — a short Mirror Week will unlock them.';

  const coachHints: string[] = [];
  if (growthLabels[0]) {
    coachHints.push(
      vi
        ? `Ưu tiên một nhiệm vụ rèn về ${growthLabels[0]} tuần này.`
        : `Prioritize one growth quest on ${growthLabels[0]} this week.`
    );
  }
  if (strengthLabels[0]) {
    coachHints.push(
      vi
        ? `Thêm một nhiệm vụ điểm mạnh cho ${strengthLabels[0]} để giữ tinh thần.`
        : `Include one strength quest for ${strengthLabels[0]} to keep morale high.`
    );
  }
  if (snap.completionRate < 0.6 && snap.totalCompleted + snap.totalRevoked >= 3) {
    coachHints.push(
      vi
        ? 'Giữ cửa sổ nhiệm vụ ngắn và nhắc đều — tỉ lệ hoàn thành vẫn đang tăng.'
        : 'Keep quest windows short and reminders consistent — finish rate is still climbing.'
    );
  }
  if (coachHints.length === 0) {
    coachHints.push(
      vi
        ? 'Bắt đầu với 3–4 nhiệm vụ vừa phải mỗi ngày; xem lại Tiến bộ sau một tuần duyệt.'
        : 'Start with 3–4 modest daily quests; revisit Progress after a week of approvals.'
    );
  }

  return {
    characterSummary,
    strengthsNarrative,
    growthNarrative,
    coachHints,
    source: 'rules',
    generatedAt: Date.now(),
  };
}

export async function analyzeChildCharacter(input: {
  childName: string;
  ageBracket: string;
  snapshot: ChildProgressSnapshot;
  llm?: ILlmProvider | null;
  locale?: AppLocale;
}): Promise<CharacterInsight> {
  const locale = resolveAiLocale(input.locale);
  const fallback = rulesInsight(input.snapshot, input.childName, locale);
  const llm = input.llm;
  if (!llm) return fallback;

  try {
    const ping = await llm.ping();
    if (!ping.ok || ping.detail === 'FakeLlmAdapter') return fallback;

    const traitLine = input.snapshot.traitBars
      .map((t) => `${traitLabel(t.traitId, locale)}: ${t.scorePct}% (conf ${t.confidencePct}%)`)
      .join('; ');
    const strengthIds = input.snapshot.strengths as TraitId[];
    const growthIds = input.snapshot.growthAreas as TraitId[];

    const completion = await llm.complete({
      modelAlias: 'coach-fast',
      idempotencyKey: `progress-insight-${input.snapshot.childId}-${input.snapshot.heroScore}-${Date.now()}`,
      temperature: 0.45,
      maxOutputTokens: 500,
      messages: [
        {
          role: 'system',
          content: [
            'You are a warm parent coach for a kids habit app.',
            'Return JSON only: characterSummary, strengthsNarrative, growthNarrative, coachHints (array of 2-4 short strings).',
            'Never use words like weak, failure, lazy, bad. Prefer strength / growth / train.',
            'Keep each narrative under 2 sentences. Kid-safe, parent-facing.',
            aiOutputLanguageClause(locale),
          ].join(' '),
        },
        {
          role: 'user',
          content: [
            `Child: ${input.childName} (${input.ageBracket.replace(/_/g, ' ')})`,
            `HeroScore: ${input.snapshot.heroScore}`,
            `Completed: ${input.snapshot.totalCompleted}, revoked: ${input.snapshot.totalRevoked}, completionRate: ${Math.round(
              input.snapshot.completionRate * 100
            )}%`,
            `Traits: ${traitLine}`,
            `Known strengths: ${strengthIds.map((id) => traitLabel(id, locale)).join(', ') || 'none yet'}`,
            `Growth areas: ${growthIds.map((id) => traitLabel(id, locale)).join(', ') || 'none yet'}`,
            'Write a character insight that helps personalize next week’s quest pack.',
          ].join('\n'),
        },
      ],
    });

    let json: unknown = completion.json;
    if (!json) {
      try {
        json = JSON.parse(completion.text);
      } catch {
        return fallback;
      }
    }
    const o = json as Record<string, unknown>;
    const hints = Array.isArray(o.coachHints)
      ? o.coachHints
          .filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
          .map((h) => h.trim().slice(0, 140))
          .slice(0, 4)
      : fallback.coachHints;

    return {
      characterSummary:
        typeof o.characterSummary === 'string' && o.characterSummary.trim()
          ? o.characterSummary.trim().slice(0, 320)
          : fallback.characterSummary,
      strengthsNarrative:
        typeof o.strengthsNarrative === 'string' && o.strengthsNarrative.trim()
          ? o.strengthsNarrative.trim().slice(0, 280)
          : fallback.strengthsNarrative,
      growthNarrative:
        typeof o.growthNarrative === 'string' && o.growthNarrative.trim()
          ? o.growthNarrative.trim().slice(0, 280)
          : fallback.growthNarrative,
      coachHints: hints.length > 0 ? hints : fallback.coachHints,
      source: 'llm',
      generatedAt: Date.now(),
    };
  } catch {
    return fallback;
  }
}

const INSIGHT_CACHE_PREFIX = 'tappyheroes.progressInsight.';

export function readCachedInsight(childId: string, cacheKey: string): CharacterInsight | null {
  try {
    const raw = localStorage.getItem(INSIGHT_CACHE_PREFIX + childId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key: string; insight: CharacterInsight };
    if (parsed.key !== cacheKey || !parsed.insight?.characterSummary) return null;
    return parsed.insight;
  } catch {
    return null;
  }
}

/** Latest Progress insight for Coach weekly personalization (any cache key). */
export function readLatestCachedInsight(childId: string): CharacterInsight | null {
  try {
    const raw = localStorage.getItem(INSIGHT_CACHE_PREFIX + childId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { insight: CharacterInsight };
    if (!parsed.insight?.characterSummary) return null;
    return parsed.insight;
  } catch {
    return null;
  }
}

export function writeCachedInsight(
  childId: string,
  cacheKey: string,
  insight: CharacterInsight
): void {
  try {
    localStorage.setItem(
      INSIGHT_CACHE_PREFIX + childId,
      JSON.stringify({ key: cacheKey, insight })
    );
  } catch {
    /* ignore quota */
  }
}

export function insightCacheKey(snap: ChildProgressSnapshot): string {
  return [
    snap.heroScore,
    snap.totalCompleted,
    snap.totalRevoked,
    snap.strengths.join(','),
    snap.growthAreas.join(','),
    snap.traitBars.map((t) => `${t.traitId}:${t.scorePct}`).join('|'),
  ].join('::');
}
