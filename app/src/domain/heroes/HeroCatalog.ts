/**
 * Stock hub Nest buddies — gender × look × age bracket.
 * Parents pick boy/girl + appearance look at Add Child; age maps the outfit.
 * AI Quest Evolution still owns per-quest adventure plates.
 *
 * Looks cover major global phenotypes so every family can pick a buddy
 * that resembles their child. UI shows faces (not race labels).
 */

import type { AgeBracket } from '../entities/ChildProfile.js';

export type ChildGender = 'boy' | 'girl';

/**
 * Inclusive appearance families for stock Nest buddies.
 * `fair` is the original light-skinned set (legacy slugs omit the look segment).
 */
export type BuddyLookId =
  | 'fair'
  | 'se_asian'
  | 'east_asian'
  | 'south_asian'
  | 'black'
  | 'latine'
  | 'mena';

export const BUDDY_LOOKS: readonly BuddyLookId[] = [
  'fair',
  'se_asian',
  'east_asian',
  'south_asian',
  'black',
  'latine',
  'mena',
] as const;

/** Default look for new Add Child rows (legacy fair art). */
export const DEFAULT_BUDDY_LOOK: BuddyLookId = 'fair';

export interface HeroOption {
  slug: string;
  /** Short label for stock buddy art. */
  label: string;
  /** Companion name for stock buddy art. */
  companionName: string;
  /** Tailwind tint classes for legacy chips / avatars. */
  tint: string;
  tintActive: string;
  /** Stage-1 art path under app/public. */
  artStage1: string;
  gender: ChildGender;
  ageBracket: AgeBracket;
  look: BuddyLookId;
}

/** Silent fallback when gender/age missing (legacy rows). */
export const DEFAULT_STOCK_HERO_SLUG = 'boy_primary';

const AGE_TO_SUFFIX: Record<AgeBracket, 'early' | 'primary' | 'preteen'> = {
  EARLY_3_5: 'early',
  PRIMARY_6_8: 'primary',
  PRETEEN_9_12: 'preteen',
};

const SUFFIX_TO_AGE: Record<string, AgeBracket> = {
  early: 'EARLY_3_5',
  primary: 'PRIMARY_6_8',
  preteen: 'PRETEEN_9_12',
};

const AGE_LABEL: Record<AgeBracket, string> = {
  EARLY_3_5: '3–5',
  PRIMARY_6_8: '6–8',
  PRETEEN_9_12: '9–12',
};

const LOOK_LABEL: Record<BuddyLookId, string> = {
  fair: 'Fair',
  se_asian: 'Southeast Asian',
  east_asian: 'East Asian',
  south_asian: 'South Asian',
  black: 'Black',
  latine: 'Latine',
  mena: 'Middle Eastern',
};

function tintFor(gender: ChildGender): { tint: string; tintActive: string } {
  return gender === 'boy'
    ? { tint: 'bg-sky-50 ring-sky-200/80', tintActive: 'bg-sky-100 ring-sky-400' }
    : { tint: 'bg-rose-50 ring-rose-200/80', tintActive: 'bg-rose-100 ring-rose-400' };
}

/** Canonical slug: fair keeps legacy `boy_primary`; others are `boy_black_primary`. */
export function stockBuddySlug(
  gender: ChildGender,
  ageBracket: AgeBracket,
  look: BuddyLookId = DEFAULT_BUDDY_LOOK
): string {
  const age = AGE_TO_SUFFIX[ageBracket];
  if (look === 'fair') return `${gender}_${age}`;
  return `${gender}_${look}_${age}`;
}

function buildCatalog(): HeroOption[] {
  const out: HeroOption[] = [];
  const genders: ChildGender[] = ['boy', 'girl'];
  const ages: AgeBracket[] = ['EARLY_3_5', 'PRIMARY_6_8', 'PRETEEN_9_12'];
  for (const gender of genders) {
    const tints = tintFor(gender);
    const genderLabel = gender === 'boy' ? 'Boy' : 'Girl';
    for (const look of BUDDY_LOOKS) {
      for (const ageBracket of ages) {
        const slug = stockBuddySlug(gender, ageBracket, look);
        out.push({
          slug,
          label:
            look === 'fair'
              ? `${genderLabel} · ${AGE_LABEL[ageBracket]}`
              : `${genderLabel} · ${LOOK_LABEL[look]} · ${AGE_LABEL[ageBracket]}`,
          companionName: 'Buddy',
          ...tints,
          artStage1: `/heroes/${slug}/stage1.png`,
          gender,
          ageBracket,
          look,
        });
      }
    }
  }
  return out;
}

export const HERO_CATALOG: readonly HeroOption[] = buildCatalog();

const bySlug = new Map(HERO_CATALOG.map((h) => [h.slug, h]));

/** Retired creature-picker / dragon slugs → boy_primary. */
const ALIASES: Record<string, string> = {
  dragon: 'boy_primary',
  phoenix: 'boy_primary',
  griffin: 'boy_primary',
  unicorn: 'boy_primary',
  kitsune: 'boy_primary',
};

export function isBuddyLookId(value: string | undefined | null): value is BuddyLookId {
  return !!value && (BUDDY_LOOKS as readonly string[]).includes(value);
}

/** Preview art path for a look at a given gender + age (for the Add Child picker). */
export function buddyLookPreviewUrl(
  look: BuddyLookId,
  gender: ChildGender,
  ageBracket: AgeBracket
): string {
  return heroStageArtUrl(stockBuddySlug(gender, ageBracket, look), 1);
}

export function normalizeHeroSlug(slug: string | undefined | null): string {
  const raw = (slug || DEFAULT_STOCK_HERO_SLUG).trim().toLowerCase();
  const mapped = ALIASES[raw] ?? raw;
  return bySlug.has(mapped) ? mapped : DEFAULT_STOCK_HERO_SLUG;
}

export function heroBySlug(slug: string | undefined | null): HeroOption {
  const key = normalizeHeroSlug(slug);
  return bySlug.get(key) ?? bySlug.get(DEFAULT_STOCK_HERO_SLUG)!;
}

/** Stock buddy has a single frame — stage arg kept for API compat. */
export function heroStageArtUrl(slug: string | undefined | null, stage: number): string {
  void stage;
  return heroBySlug(slug).artStage1;
}

export function heroLabel(slug: string | undefined | null): string {
  return heroBySlug(slug).label;
}

export function heroCompanionName(slug: string | undefined | null): string {
  return heroBySlug(slug).companionName;
}

export function genderFromHeroSlug(slug: string | undefined | null): ChildGender {
  return heroBySlug(slug).gender;
}

export function lookFromHeroSlug(slug: string | undefined | null): BuddyLookId {
  return heroBySlug(slug).look;
}

/** Parse a stock slug into parts; unknown → fair boy primary. */
export function parseStockBuddySlug(slug: string | undefined | null): {
  gender: ChildGender;
  look: BuddyLookId;
  ageBracket: AgeBracket;
} {
  const hero = heroBySlug(slug);
  return { gender: hero.gender, look: hero.look, ageBracket: hero.ageBracket };
}

/** Age suffix helper for tooling / hub generators. */
export function ageSuffix(ageBracket: AgeBracket): 'early' | 'primary' | 'preteen' {
  return AGE_TO_SUFFIX[ageBracket];
}

export function ageBracketFromSuffix(suffix: string): AgeBracket | undefined {
  return SUFFIX_TO_AGE[suffix];
}
