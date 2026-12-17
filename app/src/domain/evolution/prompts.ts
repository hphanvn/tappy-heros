/**
 * =============================================================================
 * Adventure Art — AI prompt source of truth (2.5D Cute Pet Companion Gameplay)
 * =============================================================================
 * Edit this file to change how pet assignment and 2.5D pet image generation work.
 * Adapters (Gemini / Muse) and ClassAssigner import from here — nowhere else
 * should hard-code these strings.
 *
 * Sections:
 *   1. Pack id
 *   2. Pet-assigner (LLM) system prompt
 *   3. Cute pet celebration image briefs (Rules fallback)
 *   4. Parent custom pet prompt
 *   5. Gemini 2.5D image wrappers
 *   6. Muse 2.5D image wrappers
 * =============================================================================
 */

import { clampClassLabel, clampCongratsLine } from './schemas.js';
import type { ClassAssignment, EvolutionClassId } from './types.js';

/** Bump when you intentionally change prompt semantics (telemetry / debug). */
export const ADVENTURE_ART_PROMPT_PACK_ID = 'evo_pet_25d_v1_cutout';

// -----------------------------------------------------------------------------
// 2. Pet-assigner (LLM) — picks a random cute 2.5D pet (normal or mythical)
// -----------------------------------------------------------------------------

/**
 * System message for the evo-class LLM call.
 * Keep class_id as WARRIOR|MAGE|ALCHEMIST (hub wire); labels are cute pets.
 */
const CLASS_ASSIGN_SYSTEM_PROMPT_BASE =
  'You pick a RANDOM CUTE 2.5D PET COMPANION from the 125 pet catalog (either a cute normal animal or a cute mythical/fantasy animal) that a child would love to collect. ' +
  'Return JSON only: class_id must be WARRIOR|MAGE|ALCHEMIST (hub wire), ' +
  'class_label <=16 chars = a fresh cute pet name kids adore (Bubble Otter, Starlight Owl, Mystic Kitsune, Pegasus Foal, Chef Panda, Sparkle Axolotl, Pocket Dragon, Fluffy Corgi, Pastel Unicorn, Astro Puppy, Phoenix Chick, Magic Bunny, Cyber Pup, Cloud Kitty, StarlightPegasus…). ' +
  'Randomly mix adorable normal animals and mythical fantasy creatures — do NOT reuse any label listed in avoid_class_labels unless all 125 pets have been collected (rollover). ' +
  'When rollover occurs or when avoid_class_labels is empty/exhausted, pick any pet type from the 125 catalog but design a DISTINCT DIFFERENT APPEARANCE (different costume, unique cape, festive outfit, explorer gear, champion crown, or cosmic aura) so it looks brand new. ' +
  'congrats_line <=36 chars, warm & joyful, ' +
  'image_brief_l1 and image_brief_geared = provider-neutral briefs describing an adorable 2.5D chibi cute pet companion character cutout (soft 2.5D comic/anime game illustration, big expressive sparkling eyes, cute outfit/accessory and basic skill aura, proud joyful pose, bright colors, kid-safe, no text, character only — no human child, no scenery or room). ' +
  'Match or playfully complement the quest theme when possible (brush teeth→Bubble Otter/Minty Seal, homework→Starlight Owl/Mystic Kitsune, tidy room→Tidy Raccoon/Breeze Griffin, cooking→Chef Panda/Mochi Hamster). ' +
  'image_brief_* stay in English (art models). class_label and congrats_line follow the LANGUAGE clause.';

/** @deprecated Prefer classAssignSystemPrompt(locale) — kept for tests expecting a string export. */
export const CLASS_ASSIGN_SYSTEM_PROMPT = CLASS_ASSIGN_SYSTEM_PROMPT_BASE;

export function classAssignSystemPrompt(languageClause: string): string {
  return `${CLASS_ASSIGN_SYSTEM_PROMPT_BASE} ${languageClause}`.trim();
}

// -----------------------------------------------------------------------------
// 3. Rules fallback — cute 2.5D pet celebration briefs (no LLM)
// -----------------------------------------------------------------------------

/**
 * Distinct appearance themes when rolling over the 125 pet catalog.
 * When a pet type is picked again after all 125 have been picked, this ensures a fresh, collectible look!
 */
export const PET_APPEARANCE_VARIATIONS = [
  'wearing a golden star-embroidered superhero champion cape, shiny gold medal, celebration crown, and radiant victory sparkles',
  'in an intrepid explorer outfit with brass flight-goggles, adventurer satchel, compass badge, and wind-blown heroic pose',
  'in a cosmic astral look with glowing aurora-hued markings, floating mini stardust orbs, shimmering crystal accents, and galaxy aura',
  'in a playful royal gala festival outfit with velvet ribbon collar, jeweled tiara, confetti fireworks, and celebratory pose',
  'in an elemental mana guardian variant with glowing neon runes, power crystal gems, swirling energy trails, and dynamic heroic stance',
  'in a cozy winter festival celebration look with warm knitted pom-pom scarf, tiny golden bells, warm hearth glow, and sparkling snowflakes',
  'in a futuristic cyber hero outfit with neon holographic visor, light-up runner sneakers, glowing cyber badges, and digital energy trail',
  'in a tropical island adventurer look with colorful flower garland, woven sun visor, sea-glass charms, and splashy celebration pose',
] as const;

export function petAppearanceVariationClause(variationIndex: number): string {
  if (variationIndex <= 0) return '';
  const idx = (variationIndex - 1) % PET_APPEARANCE_VARIATIONS.length;
  const theme = PET_APPEARANCE_VARIATIONS[idx];
  return (
    `SPECIAL APPEARANCE VARIATION (appearance #${variationIndex + 1}): ${theme}. ` +
    `CRITICAL: keep the exact same animal/creature species, but render this distinct unique appearance and costume variation so it looks fresh and exciting compared to the original.`
  );
}

/**
 * Provider-neutral scene brief for the Rules path.
 * Gemini/Muse wrap this further with 2.5D style + magenta chromakey instructions.
 */
export function careerSuccessBrief(
  classLabel: string,
  questTitle: string,
  variationIndex = 0
): string {
  const variation = petAppearanceVariationClause(variationIndex);
  const variationClause = variation ? ` ${variation}` : '';
  return (
    `character-only cutout of an adorable 2.5D cute pet ${classLabel} companion, ` +
    `big expressive sparkling eyes, cute heroic costume accessory and basic skill aura, joyful proud pose, ` +
    `no scenery no room no floor, looking like a beloved 2.5D game pet kids love to collect, ` +
    `celebrating finishing “${questTitle}”.${variationClause}`
  ).slice(0, 600);
}

export function careerCongratsLine(classLabel: string): string {
  return clampCongratsLine(`You unlocked ${classLabel}!`);
}

// -----------------------------------------------------------------------------
// 4. Parent custom pet prompt
// -----------------------------------------------------------------------------

const MAX_PARENT_PROMPT = 600;

/** Soft framing so parent text lands as an adorable 2.5D cute pet celebration look. */
export function parentDirectedImageBrief(
  parentPrompt: string,
  questTitle: string
): string {
  const cleaned = parentPrompt.replace(/--(v|ar|stylize|iw|s)\b|::\d/gi, '').trim();
  const scene = cleaned.slice(0, MAX_PARENT_PROMPT) || 'an adorable 2.5D cute pet companion';
  return (
    `Adorable 2.5D cute pet companion: ${scene}. ` +
    `Joyful 2.5D comic/anime game celebration look, big expressive eyes, cute skill accessory and fun costume, ` +
    `character only (no scenery, no room), kid-safe, no text, celebrating “${questTitle}”`
  ).slice(0, 600);
}

/**
 * Build a full ClassAssignment when the parent typed their own pet prompt.
 * Wire class_id stays hub-compatible; label is a short friendly tag.
 */
export function assignmentFromParentPrompt(input: {
  parentPrompt: string;
  questTitle: string;
  /** Optional short label (e.g. "Astro Puppy"); defaults to "Custom". */
  classLabel?: string;
  classId?: EvolutionClassId;
  promptPackId?: string;
}): ClassAssignment {
  const brief = parentDirectedImageBrief(input.parentPrompt, input.questTitle);
  const label = clampClassLabel(input.classLabel?.trim() || 'Custom');
  return {
    classId: input.classId ?? 'MAGE',
    classLabel: label,
    gearMotif: 'parent-directed pet companion',
    environmentBefore: `everyday home before “${input.questTitle}”`.slice(0, 80),
    environmentAfter: `bright celebration after “${input.questTitle}”`.slice(0, 80),
    congratsLine: clampCongratsLine(`Love this look!`),
    imageBriefL1: brief,
    imageBriefGeared: brief,
    promptPackId: input.promptPackId ?? ADVENTURE_ART_PROMPT_PACK_ID,
    assigner: 'RULES',
  };
}

/** True when the parent typed a usable custom prompt. */
export function hasParentCharacterPrompt(raw: string | null | undefined): boolean {
  return Boolean(raw && raw.trim().length >= 3);
}

// -----------------------------------------------------------------------------
// 4b. Pet skill & gear evolution (recurring quests, from first approved seed)
//     1 quest = Basic Skill unlocked; 3 quests = Special Unique Skill unlocked!
// -----------------------------------------------------------------------------

/**
 * Provider-neutral brief: keep the same cute pet from the attached seed plate,
 * evolve its skill aura, outfit, gear, badges, and decorations for a triumphant celebration look.
 */
export function dailyOutfitVariationBrief(
  classLabel: string,
  questTitle: string,
  completionCount?: number
): string {
  const petName = classLabel.trim() || 'pet hero';
  let levelText: string;
  if (completionCount && completionCount >= 3) {
    levelText =
      `Level ${completionCount} SPECIAL UNIQUE SKILL evolution upgrade! Unleash a dazzling signature magical skill aura, crown/wing/crest accessories, richer item decorations, heroic gear upgrades, and triumphant costume props for this ${petName}. `;
  } else if (completionCount && completionCount > 1) {
    levelText =
      `Level ${completionCount} evolution upgrade! Add richer item decorations, basic skill aura sparkles, heroic gear upgrades, shiny badges, and cute costume accessories. `;
  } else {
    levelText =
      `Evolved pet hero look with basic skill aura and more item decorations! Add upgraded costume accessories, heroic gear, badges, and celebratory items for this ${petName}. `;
  }
  return (
    `SAME character as the attached seed illustration — identical cute pet species, colors, face, and proportions. ` +
    `EVOLVE this pet hero: ${levelText}` +
    `More advanced, prestigious, and decorated outfit and skill aura than before. Do NOT invent a different pet or child. ` +
    `Character-only cutout, no scenery, kid-safe, no text, proud pose after completing “${questTitle}”`
  ).slice(0, 600);
}

/** Keep the approved pet label; only the image brief becomes an evolved skill/gear variation. */
export function assignmentFromSeedOutfitVariation(input: {
  classId: EvolutionClassId;
  classLabel: string;
  congratsLine?: string;
  questTitle: string;
  promptPackId?: string;
  completionCount?: number;
}): ClassAssignment {
  const label = clampClassLabel(input.classLabel.trim() || 'Pet Hero');
  const brief = dailyOutfitVariationBrief(label, input.questTitle, input.completionCount);
  return {
    classId: input.classId,
    classLabel: label,
    gearMotif: `evolved ${label} skill gear`,
    environmentBefore: `everyday home before “${input.questTitle}”`.slice(0, 80),
    environmentAfter: `bright celebration after “${input.questTitle}”`.slice(0, 80),
    congratsLine: clampCongratsLine(input.congratsLine?.trim() || `Super ${label} evolved!`),
    imageBriefL1: brief,
    imageBriefGeared: brief,
    promptPackId: input.promptPackId ?? ADVENTURE_ART_PROMPT_PACK_ID,
    assigner: 'RULES',
  };
}

// -----------------------------------------------------------------------------
// 5. Gemini image — 2.5D cute pet style wrappers
// -----------------------------------------------------------------------------

/**
 * Shared style suffix for every Gemini adventure-art pet image.
 * Flat magenta (#FF00FF) backdrop is chromakeyed to alpha in CanvasThimg1Transcoder —
 * Gemini cannot emit a real transparent channel.
 */
export const GEMINI_IMAGE_STYLE =
  `CRITICAL FIRST: solid flat pure magenta #FF00FF fills every pixel behind the character — ` +
  `no white, no sky, no gradients, no checkerboard, no scenery, no floor, no shadows on the backdrop. ` +
  `Output is a character cutout on that magenta key only. ` +
  `Vibrant 2.5D comic / anime game illustration (not photorealistic), soft volumetric cel shading, big expressive sparkling eyes, ` +
  `chibi cute pet proportions, bright cheerful colors, fun and rewarding for kids to collect, kid-safe, no text, no logos, no scary imagery. ` +
  `Tight 2:3 portrait for a small hub celebration plate. ` +
  `Pet character and costume accessories must NOT use magenta or hot pink; keep them clear of the #FF00FF key color.`;

/**
 * Final prompt string sent to the Gemini image gateway.
 * `brief` is the provider-neutral scene (cute pet or parent-directed).
 */
export function buildGeminiImagePrompt(
  brief: string,
  stylePresetId: string,
  opts?: { hasFace?: boolean; hasReferencePlate?: boolean }
): string {
  const cleaned = brief.replace(/--(v|ar|stylize|iw|s)\b|::\d/gi, '').trim();
  const style = `${GEMINI_IMAGE_STYLE} Style hint: ${stylePresetId}.`;
  const cutoutLead =
    `Solid #FF00FF magenta background only. Character cutout, no scenery. `;
  if (opts?.hasReferencePlate) {
    return (
      `${cutoutLead}` +
      `Using the attached character illustration as THIS SAME PET HERO, keep identical species, face, ` +
      `colors, and proportions — evolve and upgrade their outfit, skill aura, item decorations, heroic accessories, and upgraded gear. ` +
      `Do not invent a different character. ` +
      `Character: ${cleaned}. ${style}`
    );
  }
  if (opts?.hasFace) {
    return (
      `${cutoutLead}` +
      `Create a joyful 2.5D comic/anime portrait for THIS SAME CHILD ` +
      `featuring their adorable dream-career pet companion: ${cleaned}. ` +
      `Cute 2.5D chibi game art, proud and celebrated energy. ${style}`
    );
  }
  return (
    `${cutoutLead}` +
    `Adorable 2.5D comic/anime game portrait of a cute pet companion (normal animal or mythical fantasy creature): ${cleaned}. ` +
    `Full-body chibi pet cutout, big expressive sparkling eyes, cute skill aura and fun accessory, bright celebration energy, no human child. ${style}`
  );
}

// -----------------------------------------------------------------------------
// 6. Muse image — light style wrapper
// -----------------------------------------------------------------------------

export function buildMuseImagePrompt(brief: string, stylePresetId: string): string {
  const cleaned = brief.replace(/--(v|ar|stylize|iw|s)\b|::\d/gi, '').trim();
  return (
    `Solid #FF00FF magenta background only — cute 2.5D pet character cutout, no scenery. ` +
    `${cleaned}. Style preset: ${stylePresetId}. Soft 2.5D game plate, kid-safe, no text. ` +
    `Do not use magenta in the character or costume.`
  );
}
