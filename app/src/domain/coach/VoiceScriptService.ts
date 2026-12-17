/**
 * Polish rough parent words (or quest title) into a short kid-safe hero voice script.
 */

import type { ILlmProvider } from '../ports/ILlmProvider.js';
import { aiOutputLanguageClause, resolveAiLocale } from '../../i18n/aiLocale.js';
import type { AppLocale } from '../../i18n/preference.js';

export interface HeroVoiceScript {
  script: string;
  /** Optional shorter hub-safe line (≤120 chars) */
  hubLine: string;
  source: 'rules' | 'llm';
}

const DENY = /\b(lazy|stupid|dumb|bad kid|worthless|shut up|hate)\b/i;

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

export function polishHeroScriptRules(input: {
  roughText?: string;
  questTitle: string;
  childName?: string;
  heroSlug?: string;
  locale?: AppLocale;
}): HeroVoiceScript {
  const locale = resolveAiLocale(input.locale);
  const hero = (input.heroSlug || 'hero').replace(/_/g, ' ');
  const name = input.childName?.trim() || (locale === 'vi' ? 'bạn nhỏ' : 'hero');
  const rough = clean(input.roughText || '');
  const quest =
    clean(input.questTitle) || (locale === 'vi' ? 'nhiệm vụ của bạn' : 'your quest');

  let body: string;
  if (rough && !DENY.test(rough)) {
    const snippet = rough.length > 100 ? `${rough.slice(0, 97)}…` : rough;
    body =
      locale === 'vi'
        ? `${name}, ${hero} của bạn tự hào về bạn. ${snippet} Cố lên — hoàn thành ${quest} nhé!`
        : `${name}, your ${hero} is proud of you. ${snippet} You've got this — finish ${quest}!`;
  } else {
    body =
      locale === 'vi'
        ? `${name}, ${hero} của bạn tin ở bạn. Đến lúc ${quest}. Bắt đầu mạnh, kết thúc tự hào!`
        : `${name}, your ${hero} believes in you. Time for ${quest}. Start strong, finish proud!`;
  }
  if (DENY.test(body)) {
    body =
      locale === 'vi'
        ? `${name}, ${hero} của bạn đang cổ vũ. Cùng làm ${quest} — bạn làm được!`
        : `${name}, your ${hero} is cheering. Let's do ${quest} together — you can do it!`;
  }
  const script = body.slice(0, 280);
  const hubLine = script.length <= 120 ? script : `${script.slice(0, 117)}…`;
  return { script, hubLine, source: 'rules' };
}

export async function polishHeroScript(
  input: {
    roughText?: string;
    questTitle: string;
    childName?: string;
    heroSlug?: string;
    locale?: AppLocale;
  },
  llm?: ILlmProvider | null
): Promise<HeroVoiceScript> {
  const locale = resolveAiLocale(input.locale);
  const rules = polishHeroScriptRules({ ...input, locale });
  if (!llm) return rules;
  try {
    const ping = await llm.ping();
    if (!ping.ok || ping.detail === 'FakeLlmAdapter') return rules;
    const completion = await llm.complete({
      modelAlias: 'coach-fast',
      idempotencyKey: `voice-script-${Date.now()}`,
      temperature: 0.5,
      maxOutputTokens: 220,
      messages: [
        {
          role: 'system',
          content: [
            'Rewrite parent voice notes into a warm kid-safe hero pep talk (2-3 short sentences). JSON: { "script": string, "hubLine": string <=120 chars }. No shame, no diagnosis, no adult jargon.',
            aiOutputLanguageClause(locale),
          ].join(' '),
        },
        {
          role: 'user',
          content: [
            `Child: ${input.childName || 'kid'}`,
            `Hero: ${input.heroSlug || 'hero'}`,
            `Quest: ${input.questTitle}`,
            `Rough words: ${input.roughText?.trim() || '(none — invent from quest)'}`,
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
    const o = json as Record<string, unknown>;
    const script = typeof o.script === 'string' ? clean(o.script).slice(0, 280) : '';
    const hubLineRaw =
      typeof o.hubLine === 'string' ? clean(o.hubLine).slice(0, 120) : script.slice(0, 120);
    if (!script || DENY.test(script) || DENY.test(hubLineRaw)) return rules;
    return { script, hubLine: hubLineRaw || script.slice(0, 120), source: 'llm' };
  } catch {
    return rules;
  }
}
