/**
 * Parent-declared prior tags (Coach "About {name}") as readable sentences for AI
 * prompts, in the household locale. Unknown entries (free text) pass through.
 */

export type PriorLocale = 'en' | 'vi';

const PRIOR_SENTENCES: Record<string, Record<PriorLocale, string>> = {
  MORNING_HARD: {
    en: 'Mornings are hard for this child — getting started early needs extra support.',
    vi: 'Buổi sáng là lúc khó với bé — bắt đầu ngày mới cần thêm hỗ trợ.',
  },
  LOVES_CARE: {
    en: 'This child loves helping and looking after people, pets and things.',
    vi: 'Bé rất thích giúp đỡ và chăm sóc người, thú cưng và đồ vật.',
  },
  SCREEN_PULL: {
    en: 'Screens pull this child away from finishing what they start.',
    vi: 'Màn hình dễ kéo bé khỏi việc làm đến nơi đến chốn.',
  },
  SHY_NEW: {
    en: 'This child is shy with new people and new situations.',
    vi: 'Bé hay ngại với người lạ và tình huống mới.',
  },
};

export function describeParentPrior(code: string, locale: PriorLocale = 'en'): string {
  return PRIOR_SENTENCES[code]?.[locale] ?? code;
}

export function describeParentPriors(codes: string[], locale: PriorLocale = 'en'): string[] {
  return codes.map((c) => describeParentPrior(c, locale));
}
