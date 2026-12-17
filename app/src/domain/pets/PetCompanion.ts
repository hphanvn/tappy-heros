/**
 * @file PetCompanion.ts
 * @description Domain model, catalog, progression rules, and voice command engine
 * for the Pet Companion & Voice Command gameplay.
 *
 * Gameplay Rules:
 * 1. Completing the 1st mission (quest #1) rewards the child with a cute random pet!
 * 2. Each pet has 3 Basic Skills (cost: 1 completed quest per basic skill) and
 *    1 Unique Special Skill (cost: 3 completed quests).
 * 3. Kids can command their pet via voice commands in the PWA (Web Speech API or
 *    tap-to-speak chips) to perform unlocked skills, or get playful encouragement
 *    when asking for a locked skill.
 * 4. Once a pet masters all basic skills + its special skill, the next quest adopts
 *    a new random pet into the child's collection while keeping mastered pets!
 */

export type {
  PetCategory,
  PetAnimationType,
  PetSoundCue,
  PetSkillDefinition,
  PetStageActionDefinition,
  PetSpeciesId,
  PetAccessoryId,
  PetSpeciesDefinition,
  PetCompanionState,
  PetProgressionEventType,
  PetProgressionEvent,
  VoiceCommandMatchResult,
} from './PetTypes.js';

export { PET_SPECIES_CATALOG } from './PetSpeciesCatalog.js';

import type {
  PetSpeciesId,
  PetSpeciesDefinition,
  PetCompanionState,
  PetProgressionEvent,
  PetStageActionDefinition,
  VoiceCommandMatchResult,
} from './PetTypes.js';
import { PET_SPECIES_CATALOG } from './PetSpeciesCatalog.js';

/**
 * Universal predefined 2.5D stage skills that every pet can perform on command
 * via the 2.5D Procedural Puppet & Keyframe Physics engine ($0 runtime AI cost).
 */
export const UNIVERSAL_STAGE_ACTIONS: readonly PetStageActionDefinition[] = [
  {
    id: 'stage_sing',
    label: 'Sing a Song',
    emoji: '🎤',
    voicePrompt: 'Sing a song!',
    voiceKeywords: ['sing a song', 'sing', 'song', 'melody', 'music', 'la la', 'serenade', 'tune'],
    animation: 'sing',
    soundCue: 'sing_melody',
    durationMs: 3200,
    stageBadge: '🎤 Concert Stage Mode',
    particles: ['🎵', '🎶', '🎤', '🎼', '✨'],
    buildReply: (petName, emoji) =>
      `🎵 *La-la-la, do-re-mi!* "${petName} sings a sparkling melody just for you! ${emoji}🎶"`,
  },
  {
    id: 'stage_flip',
    label: 'Acrobatic Flip',
    emoji: '🤸',
    voicePrompt: 'Do a flip!',
    voiceKeywords: ['do a flip', 'backflip', 'frontflip', 'flip', 'somersault', 'acrobat', 'tumble'],
    animation: 'flip',
    soundCue: 'backflip_whoosh',
    durationMs: 2800,
    stageBadge: '🤸 360° Air Somersault',
    particles: ['🤸', '💫', '⚡', '🌟', '✨'],
    buildReply: (petName, emoji) =>
      `🤸 *Crouch, launch, 360° mid-air somersault—STUCK THE LANDING!* "Ta-da! Did you see ${petName}'s big flip?! ${emoji}⚡"`,
  },
  {
    id: 'stage_clap',
    label: 'Rhythm Clap',
    emoji: '👏',
    voicePrompt: 'Clap your hands!',
    voiceKeywords: ['clap your hands', 'clap hands', 'clap', 'applaud', 'patty cake', 'bravo'],
    animation: 'clap',
    soundCue: 'clap_rhythm',
    durationMs: 2600,
    stageBadge: '👏 4-Beat Rhythm Clap',
    particles: ['👏', '✨', '🎉', '⭐', '👏'],
    buildReply: (petName, emoji) =>
      `👏 *Clap-clap, clap-clap-clap!* "${petName} claps right on the beat! Yay team! ${emoji}🎉"`,
  },
  {
    id: 'stage_dance',
    label: 'Disco Groove',
    emoji: '💃',
    voicePrompt: 'Dance party!',
    voiceKeywords: ['dance party', 'dance', 'boogie', 'groove', 'disco', 'move it'],
    animation: 'dance',
    soundCue: 'dance_tune',
    durationMs: 2800,
    stageBadge: '💃 Disco Spotlight Groove',
    particles: ['💃', '🕺', '🪩', '✨', '🎶'],
    buildReply: (petName, emoji) =>
      `💃 *Left sway, right bounce, disco groove!* "${petName} is lighting up the dance floor! ${emoji}🪩"`,
  },
  {
    id: 'stage_spin',
    label: 'Tornado Spin',
    emoji: '🌪️',
    voicePrompt: 'Spin around!',
    voiceKeywords: ['spin around', 'spin', 'twirl', 'pirouette', 'whirl', 'turn around'],
    animation: 'spin',
    soundCue: 'skill_basic',
    durationMs: 2500,
    stageBadge: '🌪️ 2.5D Pirouette Spin',
    particles: ['🌪️', '💫', '⭐', '✨', '🌟'],
    buildReply: (petName, emoji) =>
      `🌪️ *Whirlwind pirouette spin!* "Wheee! ${petName} spun all the way around! ${emoji}💫"`,
  },
  {
    id: 'stage_bow',
    label: 'Royal Bow',
    emoji: '🙇',
    voicePrompt: 'Take a bow!',
    voiceKeywords: ['take a bow', 'bow', 'curtsy', 'encore', 'ta-da', 'bravo bow'],
    animation: 'bow',
    soundCue: 'stage_applause',
    durationMs: 2600,
    stageBadge: '🙇 Grand Finale Bow',
    particles: ['🌹', '👏', '🌟', '👑', '✨'],
    buildReply: (petName, emoji) =>
      `🙇 *${petName} takes a grand theatrical stage bow!* "Thank you, thank you! You're the best audience ever! ${emoji}👑"`,
  },
] as const;

export function getPetSpecies(speciesId: PetSpeciesId): PetSpeciesDefinition {
  return (
    PET_SPECIES_CATALOG.find((s) => s.speciesId === speciesId) ??
    PET_SPECIES_CATALOG[0]
  );
}

/**
 * Canonical rigging & segmentation constraints appended to every 2.5D Pet AI prompt.
 * Engineered specifically so the generated image can be cleanly segmented and rigged
 * for 2.5D skeletal animation (head nod, lip-sync, arm clap/wave, dance, 360° flip):
 * - Full-body A-pose / open-limb silhouette with clear gap between left/right arms & torso
 * - Front-facing symmetrical alignment (head centered at top 35%, arms at left 22% / right 78%)
 * - Pure flat uniform studio backdrop (#FFFFFF) with zero floor props or cast shadows
 *   for 100% clean chroma/edge-flood alpha cutout
 * - Crisp joint boundaries at neck, shoulders, and hips for mesh deformation / SAM-2 slicing
 */
export const PET_25D_RIGGING_DIRECTIVES = [
  'rigging-ready 2.5D character sheet pose for skeletal animation:',
  'full-body standing front-facing symmetrical A-pose,',
  'both left and right arms/paws/wings held slightly outward away from the torso with visible background gap under the armpits (arms never crossed or touching the belly),',
  'head centered upright in the upper third with a clear neck seam and expressive mouth for lip-sync,',
  'both feet planted level with a 12% empty margin around all edges so ears, wings, and tail are never cropped,',
  'isolated on a completely flat uniform pure white (#FFFFFF) studio background with zero floor shadow, zero pedestal, zero floating props, and crisp outer silhouette edges,',
  'soft even omnidirectional studio lighting with volumetric smooth clay and vinyl toy textures, ultra-cute proportions, charming child-friendly game mascot aesthetic, vibrant rich colors, high detail, no text, no watermark, 8k render feel.',
] as const;

/**
 * Normalizes a species prompt brief so pose hints never conflict with rigging-ready
 * front-facing open-limb A-pose requirements.
 */
export function sanitizeBriefForRigging(brief: string): string {
  return brief
    .replace(/\bcurious tilted head\b/gi, 'upright centered head with expressive eyes')
    .replace(/\bholding a [^,]+,/gi, 'with open expressive paws,')
    .replace(/\bjoyous hug-ready pose\b/gi, 'symmetrical open-armed rigging-ready stance')
    .replace(/\bplayful isometric stance\b/gi, 'front-facing symmetrical rigging-ready stance')
    .trim();
}

/**
 * Gender-tailored 2.5D styling & accessory themes so the pet portrait feels extra
 * exciting and personalized for the child who owns it.
 */
export type PetPromptGenderStyle = 'boy' | 'girl';

export interface BuildPet25dPromptOptions {
  /** Child's gender ('boy' | 'girl') to style colors, aura, and cute heroic accessories */
  gender?: PetPromptGenderStyle;
  /** Optional species ID for species-aware styling */
  speciesId?: PetSpeciesId;
}

export const PET_GENDER_STYLE_DIRECTIVES: Record<PetPromptGenderStyle, string> = {
  boy: 'styled for an adventurous young boy hero: wearing a cool miniature heroic star-crest collar or tiny cyber-adventure capelet, bold vibrant electric-cyan, cobalt-blue, and golden-amber color accents, dynamic heroic champion charm,',
  girl: 'styled for a magical young girl hero: wearing a charming miniature crystal-star tiara, pastel ribbon bow, or sparkling heart-gem collar, radiant rose-pink, lavender-violet, pearl-mint, and golden-starlight color accents, enchanting fairy-tale princess-hero charm,',
};

/**
 * Species affinity matcher for gender-curated pet selection when hatching a new pet.
 * Returns true if the species has strong thematic excitement for the given gender.
 */
export function isPetSpeciesPreferredForGender(
  species: PetSpeciesDefinition,
  gender: PetPromptGenderStyle
): boolean {
  const text = `${species.speciesId} ${species.title} ${species.ai25dPromptBrief}`.toLowerCase();
  if (gender === 'girl') {
    return /unicorn|kitty|bunny|fawn|butterfly|swan|peacock|canary|nightingale|axolotl|sprite|dolphin|pegasus|kitsune|ribbon|blossom|starlight|pastel|pearl|moon|crystal|cloud|velvet|prism/.test(
      text
    );
  }
  return /pup|dragon|bear|panda|phoenix|griffin|cheetah|lion|falcon|tiger|wolf|shiba|corgi|raccoon|otter|kangaroo|redpanda|tortoise|beaver|cyber|thunder|blaze|comet|kungfu|rocket|gear/.test(
    text
  );
}

/**
 * Builds an animation-ready isometric 2.5D character portrait prompt for AI generation.
 * Preserves the exact species brief while appending optional child-gender styling and
 * strict skeletal-rigging & cutout directives (symmetrical open-limb A-pose, separated
 * paws/wings, centered head, pure flat backdrop).
 */
export function buildPet25dPrompt(
  brief: string,
  options?: BuildPet25dPromptOptions
): string {
  const trimmed = brief.trim();
  const normalizedHints = sanitizeBriefForRigging(trimmed);
  const genderDirective = options?.gender
    ? PET_GENDER_STYLE_DIRECTIVES[options.gender]
    : '';
  return [
    '2.5D isometric volumetric 3D claymation and Pixar-style character portrait,',
    trimmed.endsWith(',') ? trimmed : `${trimmed},`,
    genderDirective,
    normalizedHints !== trimmed ? `rigging override (${normalizedHints}),` : '',
    ...PET_25D_RIGGING_DIRECTIVES,
  ]
    .filter(Boolean)
    .join(' ');
}

function svgToDataUrl(svg: string): string {
  const trimmed = svg.trim();
  if (typeof btoa === 'function') {
    try {
      return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(trimmed)))}`;
    } catch {
      // Fallback to utf-8 data url
    }
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`;
}

/**
 * Generates an instant, zero-latency 2.5D vector SVG portrait fallback for each pet species.
 */
export function getPet25dDefaultArtwork(speciesId: PetSpeciesId): string {
  switch (speciesId) {
    case 'cyber_pup':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="pup-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#0284c7" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pup-base" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="60%" stop-color="#e0f2fe"/>
      <stop offset="100%" stop-color="#bae6fd"/>
    </linearGradient>
    <linearGradient id="pup-accent" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
    <radialGradient id="pup-eye" cx="35%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#67e8f9"/>
      <stop offset="70%" stop-color="#0284c7"/>
      <stop offset="100%" stop-color="#0369a1"/>
    </radialGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#pup-glow)"/>
  <ellipse cx="120" cy="205" rx="65" ry="16" fill="#0f172a" fill-opacity="0.22"/>
  <ellipse cx="120" cy="155" rx="52" ry="46" fill="url(#pup-base)"/>
  <ellipse cx="90" cy="188" rx="18" ry="14" fill="#f0f9ff"/>
  <ellipse cx="150" cy="188" rx="18" ry="14" fill="#f0f9ff"/>
  <circle cx="90" cy="186" r="5" fill="#38bdf8"/>
  <circle cx="150" cy="186" r="5" fill="#38bdf8"/>
  <path d="M 86 142 C 105 158 135 158 154 142" stroke="url(#pup-accent)" stroke-width="9" stroke-linecap="round" fill="none"/>
  <circle cx="120" cy="154" r="8" fill="#fbbf24" stroke="#d97706" stroke-width="2"/>
  <path d="M 64 85 C 45 60 50 35 74 48 C 84 54 85 75 75 90 Z" fill="url(#pup-accent)"/>
  <path d="M 176 85 C 195 60 190 35 166 48 C 156 54 155 75 165 90 Z" fill="url(#pup-accent)"/>
  <ellipse cx="120" cy="98" rx="55" ry="48" fill="url(#pup-base)"/>
  <rect x="76" y="80" width="88" height="32" rx="16" fill="#0c4a6e" stroke="#38bdf8" stroke-width="2.5"/>
  <ellipse cx="98" cy="96" rx="9" ry="11" fill="url(#pup-eye)"/>
  <circle cx="95" cy="92" r="3.5" fill="#ffffff"/>
  <ellipse cx="142" cy="96" rx="9" ry="11" fill="url(#pup-eye)"/>
  <circle cx="139" cy="92" r="3.5" fill="#ffffff"/>
  <ellipse cx="120" cy="120" rx="8" ry="5.5" fill="#0284c7"/>
  <path d="M 112 126 Q 120 134 128 126" stroke="#0369a1" stroke-width="3" stroke-linecap="round" fill="none"/>
  <circle cx="74" cy="116" r="4" fill="#38bdf8" fill-opacity="0.8"/>
  <circle cx="166" cy="116" r="4" fill="#38bdf8" fill-opacity="0.8"/>
</svg>`);

    case 'starlight_owl':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="owl-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#c084fc" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#581c87" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="owl-feather" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#e9d5ff"/>
      <stop offset="60%" stop-color="#c084fc"/>
      <stop offset="100%" stop-color="#7e22ce"/>
    </linearGradient>
    <radialGradient id="owl-eye" cx="35%" cy="35%" r="65%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="60%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#b45309"/>
    </radialGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#owl-glow)"/>
  <ellipse cx="120" cy="205" rx="60" ry="15" fill="#0f172a" fill-opacity="0.22"/>
  <path d="M 52 110 C 35 140 45 180 82 175 C 65 155 60 130 52 110 Z" fill="#9333ea"/>
  <path d="M 188 110 C 205 140 195 180 158 175 C 175 155 180 130 188 110 Z" fill="#7e22ce"/>
  <ellipse cx="120" cy="135" rx="54" ry="58" fill="url(#owl-feather)"/>
  <ellipse cx="120" cy="148" rx="34" ry="38" fill="#faf5ff"/>
  <path d="M 112 135 L 120 142 L 128 135 M 106 150 L 120 160 L 134 150" stroke="#c084fc" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <path d="M 78 72 C 60 40 85 45 92 68 Z" fill="#7e22ce"/>
  <path d="M 162 72 C 180 40 155 45 148 68 Z" fill="#6b21a8"/>
  <circle cx="92" cy="104" r="23" fill="#ffffff"/>
  <circle cx="92" cy="104" r="19" fill="url(#owl-eye)"/>
  <circle cx="92" cy="104" r="9" fill="#1e1b4b"/>
  <circle cx="88" cy="98" r="4.5" fill="#ffffff"/>
  <circle cx="97" cy="107" r="2" fill="#ffffff"/>
  <circle cx="148" cy="104" r="23" fill="#ffffff"/>
  <circle cx="148" cy="104" r="19" fill="url(#owl-eye)"/>
  <circle cx="148" cy="104" r="9" fill="#1e1b4b"/>
  <circle cx="144" cy="98" r="4.5" fill="#ffffff"/>
  <circle cx="153" cy="107" r="2" fill="#ffffff"/>
  <path d="M 113 114 L 127 114 L 120 128 Z" fill="#f59e0b"/>
  <path d="M 46 68 Q 50 68 50 64 Q 50 68 54 68 Q 50 68 50 72 Q 50 68 46 68 Z" fill="#fde047"/>
  <path d="M 186 64 Q 190 64 190 60 Q 190 64 194 64 Q 190 64 190 68 Q 190 64 186 64 Z" fill="#fde047"/>
</svg>`);

    case 'honey_bear':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="bear-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#92400e" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bear-fur" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fde68a"/>
      <stop offset="45%" stop-color="#d97706"/>
      <stop offset="100%" stop-color="#92400e"/>
    </linearGradient>
    <linearGradient id="bear-honey" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#bear-glow)"/>
  <ellipse cx="120" cy="205" rx="65" ry="16" fill="#0f172a" fill-opacity="0.22"/>
  <circle cx="70" cy="72" r="22" fill="#b45309"/>
  <circle cx="70" cy="72" r="13" fill="#fde68a"/>
  <circle cx="170" cy="72" r="22" fill="#92400e"/>
  <circle cx="170" cy="72" r="13" fill="#fde68a"/>
  <ellipse cx="120" cy="155" rx="58" ry="48" fill="url(#bear-fur)"/>
  <ellipse cx="120" cy="162" rx="36" ry="32" fill="#fef3c7"/>
  <ellipse cx="120" cy="105" rx="52" ry="46" fill="url(#bear-fur)"/>
  <ellipse cx="120" cy="116" rx="28" ry="22" fill="#fef3c7"/>
  <ellipse cx="120" cy="108" rx="9" ry="7" fill="#451a03"/>
  <circle cx="118" cy="106" r="2.5" fill="#ffffff"/>
  <path d="M 113 118 Q 120 126 127 118" stroke="#78350f" stroke-width="3" stroke-linecap="round" fill="none"/>
  <circle cx="94" cy="96" r="7" fill="#451a03"/>
  <circle cx="92" cy="94" r="2.5" fill="#ffffff"/>
  <circle cx="146" cy="96" r="7" fill="#451a03"/>
  <circle cx="144" cy="94" r="2.5" fill="#ffffff"/>
  <circle cx="156" cy="160" r="18" fill="url(#bear-honey)" stroke="#ffffff" stroke-width="2.5"/>
  <path d="M 156 150 C 150 156 148 162 156 168 C 164 162 162 156 156 150 Z" fill="#b45309"/>
</svg>`);

    case 'cloud_kitty':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="kit-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#f472b6" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#831843" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="kit-body" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="60%" stop-color="#fce7f3"/>
      <stop offset="100%" stop-color="#fbcfe8"/>
    </linearGradient>
    <linearGradient id="cloud-base" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#e0e7ff"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#kit-glow)"/>
  <ellipse cx="120" cy="205" rx="66" ry="16" fill="#0f172a" fill-opacity="0.2"/>
  <g fill="url(#cloud-base)">
    <circle cx="80" cy="180" r="24"/>
    <circle cx="120" cy="176" r="30"/>
    <circle cx="160" cy="180" r="24"/>
    <circle cx="100" cy="190" r="20"/>
    <circle cx="140" cy="190" r="20"/>
  </g>
  <path d="M 74 80 L 60 40 L 98 62 Z" fill="#ec4899"/>
  <path d="M 74 74 L 66 48 L 92 64 Z" fill="#fbcfe8"/>
  <path d="M 166 80 L 180 40 L 142 62 Z" fill="#db2777"/>
  <path d="M 166 74 L 174 48 L 148 64 Z" fill="#fbcfe8"/>
  <ellipse cx="120" cy="140" rx="46" ry="38" fill="url(#kit-body)"/>
  <ellipse cx="120" cy="96" rx="52" ry="42" fill="url(#kit-body)"/>
  <ellipse cx="94" cy="95" rx="11" ry="14" fill="#0284c7"/>
  <ellipse cx="94" cy="95" rx="8" ry="11" fill="#06b6d4"/>
  <circle cx="91" cy="90" r="4.5" fill="#ffffff"/>
  <circle cx="97" cy="99" r="2" fill="#ffffff"/>
  <ellipse cx="146" cy="95" rx="11" ry="14" fill="#0284c7"/>
  <ellipse cx="146" cy="95" rx="8" ry="11" fill="#06b6d4"/>
  <circle cx="143" cy="90" r="4.5" fill="#ffffff"/>
  <circle cx="149" cy="99" r="2" fill="#ffffff"/>
  <path d="M 116 106 L 124 106 L 120 112 Z" fill="#ec4899"/>
  <path d="M 114 114 Q 120 119 126 114" stroke="#db2777" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <line x1="62" y1="102" x2="80" y2="105" stroke="#f472b6" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="60" y1="112" x2="80" y2="111" stroke="#f472b6" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="178" y1="102" x2="160" y2="105" stroke="#f472b6" stroke-width="2.5" stroke-linecap="round"/>
  <line x1="180" y1="112" x2="160" y2="111" stroke="#f472b6" stroke-width="2.5" stroke-linecap="round"/>
  <ellipse cx="78" cy="108" rx="8" ry="5" fill="#f472b6" fill-opacity="0.5"/>
  <ellipse cx="162" cy="108" rx="8" ry="5" fill="#f472b6" fill-opacity="0.5"/>
</svg>`);

    case 'cotton_bunny':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="bun-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#6ee7b7" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#065f46" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bun-fur" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="60%" stop-color="#f0fdf4"/>
      <stop offset="100%" stop-color="#dcfce7"/>
    </linearGradient>
    <linearGradient id="bun-ear" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fbcfe8"/>
      <stop offset="100%" stop-color="#f472b6"/>
    </linearGradient>
    <linearGradient id="carrot" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fde047"/>
      <stop offset="40%" stop-color="#fb923c"/>
      <stop offset="100%" stop-color="#ea580c"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#bun-glow)"/>
  <ellipse cx="120" cy="205" rx="62" ry="15" fill="#0f172a" fill-opacity="0.2"/>
  <ellipse cx="78" cy="62" rx="15" ry="46" transform="rotate(-18 78 62)" fill="url(#bun-fur)"/>
  <ellipse cx="78" cy="62" rx="8" ry="36" transform="rotate(-18 78 62)" fill="url(#bun-ear)"/>
  <ellipse cx="162" cy="62" rx="15" ry="46" transform="rotate(18 162 62)" fill="url(#bun-fur)"/>
  <ellipse cx="162" cy="62" rx="8" ry="36" transform="rotate(18 162 62)" fill="url(#bun-ear)"/>
  <ellipse cx="120" cy="155" rx="54" ry="44" fill="url(#bun-fur)"/>
  <ellipse cx="120" cy="108" rx="52" ry="44" fill="url(#bun-fur)"/>
  <ellipse cx="94" cy="104" rx="9" ry="12" fill="#065f46"/>
  <circle cx="92" cy="100" r="4" fill="#ffffff"/>
  <ellipse cx="146" cy="104" rx="9" ry="12" fill="#065f46"/>
  <circle cx="144" cy="100" r="4" fill="#ffffff"/>
  <polygon points="120,118 114,113 126,113" fill="#f472b6"/>
  <path d="M 113 122 Q 120 128 127 122" stroke="#059669" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <ellipse cx="76" cy="116" rx="9" ry="6" fill="#f472b6" fill-opacity="0.4"/>
  <ellipse cx="164" cy="116" rx="9" ry="6" fill="#f472b6" fill-opacity="0.4"/>
  <path d="M 148 145 L 165 178 L 142 165 Z" fill="url(#carrot)"/>
  <path d="M 144 146 L 140 136 M 147 144 L 148 132 M 150 146 L 158 138" stroke="#10b981" stroke-width="3" stroke-linecap="round"/>
</svg>`);

    case 'bamboo_panda':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="pan-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#34d399" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#064e3b" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pan-white" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="70%" stop-color="#f8fafc"/>
      <stop offset="100%" stop-color="#e2e8f0"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#pan-glow)"/>
  <ellipse cx="120" cy="205" rx="64" ry="16" fill="#0f172a" fill-opacity="0.22"/>
  <circle cx="70" cy="68" r="22" fill="#0f172a"/>
  <circle cx="70" cy="68" r="12" fill="#334155"/>
  <circle cx="170" cy="68" r="22" fill="#0f172a"/>
  <circle cx="170" cy="68" r="12" fill="#334155"/>
  <ellipse cx="120" cy="155" rx="56" ry="46" fill="url(#pan-white)"/>
  <ellipse cx="120" cy="172" rx="44" ry="22" fill="#0f172a" fill-opacity="0.85"/>
  <ellipse cx="120" cy="102" rx="52" ry="44" fill="url(#pan-white)"/>
  <ellipse cx="92" cy="100" rx="14" ry="18" transform="rotate(-15 92 100)" fill="#0f172a"/>
  <circle cx="94" cy="98" r="7" fill="#64748b"/>
  <circle cx="92" cy="95" r="3" fill="#ffffff"/>
  <ellipse cx="148" cy="100" rx="14" ry="18" transform="rotate(15 148 100)" fill="#0f172a"/>
  <circle cx="146" cy="98" r="7" fill="#64748b"/>
  <circle cx="144" cy="95" r="3" fill="#ffffff"/>
  <ellipse cx="120" cy="116" rx="9" ry="6" fill="#0f172a"/>
  <path d="M 113 124 Q 120 131 127 124" stroke="#0f172a" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <ellipse cx="76" cy="118" rx="8" ry="5" fill="#f472b6" fill-opacity="0.5"/>
  <ellipse cx="164" cy="118" rx="8" ry="5" fill="#f472b6" fill-opacity="0.5"/>
  <path d="M 152 145 C 160 132 176 136 172 152 C 162 156 154 152 152 145 Z" fill="#10b981"/>
  <line x1="156" y1="148" x2="168" y2="138" stroke="#059669" stroke-width="2"/>
</svg>`);

    case 'moon_unicorn':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="uni-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#e879f9" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#701a75" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="uni-horn" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="50%" stop-color="#fbbf24"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
    <linearGradient id="uni-body" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="70%" stop-color="#fae8ff"/>
      <stop offset="100%" stop-color="#f5d0fe"/>
    </linearGradient>
    <linearGradient id="uni-mane" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#67e8f9"/>
      <stop offset="50%" stop-color="#c084fc"/>
      <stop offset="100%" stop-color="#f472b6"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#uni-glow)"/>
  <ellipse cx="120" cy="205" rx="60" ry="15" fill="#0f172a" fill-opacity="0.2"/>
  <polygon points="120,24 113,76 127,76" fill="url(#uni-horn)"/>
  <path d="M 116 38 L 124 43 M 115 52 L 125 57 M 114 66 L 126 71" stroke="#d97706" stroke-width="2"/>
  <path d="M 64 78 C 50 65 65 45 76 60 Z" fill="url(#uni-body)"/>
  <path d="M 176 78 C 190 65 175 45 164 60 Z" fill="url(#uni-body)"/>
  <ellipse cx="120" cy="155" rx="52" ry="44" fill="url(#uni-body)"/>
  <path d="M 88 78 C 76 100 82 145 78 175 C 92 145 98 115 96 82 Z" fill="url(#uni-mane)"/>
  <ellipse cx="120" cy="106" rx="48" ry="42" fill="url(#uni-body)"/>
  <ellipse cx="96" cy="104" rx="9" ry="12" fill="#701a75"/>
  <circle cx="94" cy="100" r="4" fill="#ffffff"/>
  <circle cx="98" cy="108" r="1.5" fill="#ffffff"/>
  <ellipse cx="144" cy="104" rx="9" ry="12" fill="#701a75"/>
  <circle cx="142" cy="100" r="4" fill="#ffffff"/>
  <circle cx="146" cy="108" r="1.5" fill="#ffffff"/>
  <ellipse cx="120" cy="124" rx="20" ry="13" fill="#fdf4ff"/>
  <circle cx="114" cy="123" r="2.5" fill="#c026d3"/>
  <circle cx="126" cy="123" r="2.5" fill="#c026d3"/>
  <path d="M 115 129 Q 120 134 125 129" stroke="#c026d3" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <ellipse cx="80" cy="122" rx="8" ry="5" fill="#f472b6" fill-opacity="0.5"/>
  <ellipse cx="160" cy="122" rx="8" ry="5" fill="#f472b6" fill-opacity="0.5"/>
</svg>`);

    case 'phoenix_chick':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="phx-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#fb923c" stop-opacity="0.4"/>
      <stop offset="100%" stop-color="#7c2d12" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="phx-body" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="50%" stop-color="#f97316"/>
      <stop offset="100%" stop-color="#dc2626"/>
    </linearGradient>
    <linearGradient id="phx-wing" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fde047"/>
      <stop offset="100%" stop-color="#ea580c"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#phx-glow)"/>
  <ellipse cx="120" cy="205" rx="58" ry="15" fill="#0f172a" fill-opacity="0.2"/>
  <path d="M 120 35 C 112 55 116 65 120 72 C 124 65 128 55 120 35 Z" fill="#ef4444"/>
  <path d="M 110 44 C 105 58 112 66 116 72 Z" fill="#f59e0b"/>
  <path d="M 130 44 C 135 58 128 66 124 72 Z" fill="#f59e0b"/>
  <path d="M 64 125 C 42 145 52 178 82 170 C 72 152 70 138 64 125 Z" fill="url(#phx-wing)"/>
  <path d="M 176 125 C 198 145 188 178 158 170 C 168 152 170 138 176 125 Z" fill="url(#phx-wing)"/>
  <ellipse cx="120" cy="150" rx="50" ry="45" fill="url(#phx-body)"/>
  <ellipse cx="120" cy="106" rx="46" ry="40" fill="url(#phx-body)"/>
  <ellipse cx="98" cy="102" rx="9" ry="12" fill="#78350f"/>
  <circle cx="96" cy="98" r="4" fill="#ffffff"/>
  <ellipse cx="142" cy="102" rx="9" ry="12" fill="#78350f"/>
  <circle cx="140" cy="98" r="4" fill="#ffffff"/>
  <polygon points="120,114 112,125 128,125" fill="#fef08a" stroke="#d97706" stroke-width="1.5"/>
  <circle cx="82" cy="116" r="6" fill="#fde047" fill-opacity="0.6"/>
  <circle cx="158" cy="116" r="6" fill="#fde047" fill-opacity="0.6"/>
  <circle cx="120" cy="192" r="3.5" fill="#f97316"/>
  <circle cx="106" cy="190" r="3" fill="#f97316"/>
  <circle cx="134" cy="190" r="3" fill="#f97316"/>
</svg>`);

    case 'mystic_fox':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="fox-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#c084fc" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#4c1d95" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="fox-fur" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="60%" stop-color="#f3e8ff"/>
      <stop offset="100%" stop-color="#d8b4fe"/>
    </linearGradient>
    <linearGradient id="fox-violet" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#a855f7"/>
      <stop offset="100%" stop-color="#6b21a8"/>
    </linearGradient>
    <radialGradient id="fox-wisp" cx="40%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#67e8f9"/>
      <stop offset="50%" stop-color="#a855f7"/>
      <stop offset="100%" stop-color="#4c1d95"/>
    </radialGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#fox-glow)"/>
  <ellipse cx="120" cy="205" rx="64" ry="16" fill="#0f172a" fill-opacity="0.22"/>
  <path d="M 68 135 C 38 100 48 180 88 175 C 68 155 64 140 68 135 Z" fill="url(#fox-violet)"/>
  <path d="M 120 145 C 112 110 128 110 120 180 Z" fill="url(#fox-violet)"/>
  <path d="M 172 135 C 202 100 192 180 152 175 C 172 155 176 140 172 135 Z" fill="url(#fox-violet)"/>
  <path d="M 74 85 L 56 42 L 96 66 Z" fill="url(#fox-violet)"/>
  <path d="M 74 80 L 64 52 L 90 68 Z" fill="#fbcfe8"/>
  <path d="M 166 85 L 184 42 L 144 66 Z" fill="url(#fox-violet)"/>
  <path d="M 166 80 L 176 52 L 150 68 Z" fill="#fbcfe8"/>
  <ellipse cx="120" cy="150" rx="52" ry="44" fill="url(#fox-fur)"/>
  <ellipse cx="120" cy="104" rx="50" ry="42" fill="url(#fox-fur)"/>
  <ellipse cx="96" cy="102" rx="9" ry="12" fill="#b45309"/>
  <circle cx="94" cy="98" r="4" fill="#ffffff"/>
  <ellipse cx="144" cy="102" rx="9" ry="12" fill="#b45309"/>
  <circle cx="142" cy="98" r="4" fill="#ffffff"/>
  <polygon points="120,116 114,110 126,110" fill="#4c1d95"/>
  <path d="M 114 118 Q 120 124 126 118" stroke="#6b21a8" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <ellipse cx="78" cy="116" rx="8" ry="5" fill="#f472b6" fill-opacity="0.45"/>
  <ellipse cx="162" cy="116" rx="8" ry="5" fill="#f472b6" fill-opacity="0.45"/>
  <circle cx="168" cy="74" r="12" fill="url(#fox-wisp)"/>
  <circle cx="166" cy="71" r="3.5" fill="#ffffff"/>
</svg>`);

    case 'pocket_dragon':
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="drag-glow" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="#34d399" stop-opacity="0.35"/>
      <stop offset="100%" stop-color="#064e3b" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="drag-scale" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#a7f3d0"/>
      <stop offset="50%" stop-color="#10b981"/>
      <stop offset="100%" stop-color="#047857"/>
    </linearGradient>
    <linearGradient id="drag-gold" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#fde047"/>
      <stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#drag-glow)"/>
  <ellipse cx="120" cy="205" rx="64" ry="16" fill="#0f172a" fill-opacity="0.22"/>
  <path d="M 68 115 C 38 90 42 145 74 135 Z" fill="url(#drag-gold)"/>
  <path d="M 172 115 C 202 90 198 145 166 135 Z" fill="url(#drag-gold)"/>
  <ellipse cx="120" cy="150" rx="52" ry="46" fill="url(#drag-scale)"/>
  <ellipse cx="120" cy="158" rx="30" ry="32" fill="#d1fae5"/>
  <path d="M 88 64 C 76 40 92 40 96 60 Z" fill="url(#drag-gold)"/>
  <path d="M 152 64 C 164 40 148 40 144 60 Z" fill="url(#drag-gold)"/>
  <ellipse cx="120" cy="100" rx="50" ry="44" fill="url(#drag-scale)"/>
  <ellipse cx="96" cy="94" rx="10" ry="13" fill="#f59e0b"/>
  <circle cx="94" cy="90" r="4" fill="#ffffff"/>
  <ellipse cx="144" cy="94" rx="10" ry="13" fill="#f59e0b"/>
  <circle cx="142" cy="90" r="4" fill="#ffffff"/>
  <ellipse cx="120" cy="116" rx="24" ry="18" fill="#6ee7b7"/>
  <circle cx="113" cy="112" r="2.5" fill="#047857"/>
  <circle cx="127" cy="112" r="2.5" fill="#047857"/>
  <path d="M 114 122 Q 120 128 126 122" stroke="#047857" stroke-width="2.5" stroke-linecap="round" fill="none"/>
  <circle cx="120" cy="138" r="4" fill="#f43f5e"/>
  <circle cx="132" cy="142" r="3" fill="#38bdf8"/>
  <circle cx="108" cy="142" r="3" fill="#fbbf24"/>
</svg>`);

    default: {
      const species = getPetSpecies(speciesId);
      const safeColor = species.accentColor || '#38bdf8';
      const safeEmoji = species.emoji || '🐾';
      const safeTitle = species.title || 'Cute Pet';
      return svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="100%" height="100%">
  <defs>
    <radialGradient id="pet-glow-${speciesId}" cx="50%" cy="40%" r="60%">
      <stop offset="0%" stop-color="${safeColor}" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="pet-sphere-${speciesId}" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.85"/>
      <stop offset="25%" stop-color="${safeColor}" stop-opacity="0.5"/>
      <stop offset="70%" stop-color="${safeColor}" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#090d16" stop-opacity="0.9"/>
    </radialGradient>
  </defs>
  <circle cx="120" cy="120" r="105" fill="url(#pet-glow-${speciesId})"/>
  <ellipse cx="120" cy="205" rx="66" ry="16" fill="#0f172a" fill-opacity="0.25"/>
  <circle cx="120" cy="120" r="76" fill="url(#pet-sphere-${speciesId})" stroke="${safeColor}" stroke-width="3" stroke-opacity="0.6"/>
  <text x="120" y="126" font-size="74" text-anchor="middle" dominant-baseline="central">${safeEmoji}</text>
  <ellipse cx="92" cy="74" rx="14" ry="7" fill="#ffffff" fill-opacity="0.55" transform="rotate(-25 92 74)"/>
  <circle cx="152" cy="74" r="5" fill="#ffffff" fill-opacity="0.7"/>
  <circle cx="162" cy="84" r="2.5" fill="#ffffff" fill-opacity="0.6"/>
  <rect x="40" y="196" width="160" height="24" rx="12" fill="#0f172a" fill-opacity="0.85" stroke="${safeColor}" stroke-width="1.5"/>
  <text x="120" y="212" font-size="11" font-family="system-ui, -apple-system, sans-serif" font-weight="bold" fill="#ffffff" text-anchor="middle">${safeTitle.slice(0, 22)}</text>
</svg>`);
    }
  }
}

/**
 * Pick a random pet species not yet in `ownedSpeciesIds` (or any species if all owned).
 * When `preferredGender` is provided, prioritizes species whose fantasy vibe matches
 * the child's hero gender (`boy` vs `girl`) before falling back to all unowned species.
 */
export function pickRandomPetSpecies(
  ownedSpeciesIds: readonly PetSpeciesId[] = [],
  random: () => number = Math.random,
  preferredGender?: PetPromptGenderStyle
): PetSpeciesDefinition {
  const unowned = PET_SPECIES_CATALOG.filter(
    (s) => !ownedSpeciesIds.includes(s.speciesId)
  );
  const basePool = unowned.length > 0 ? unowned : PET_SPECIES_CATALOG;
  const genderMatched = preferredGender
    ? basePool.filter((s) => isPetSpeciesPreferredForGender(s, preferredGender))
    : [];
  const pool = genderMatched.length > 0 ? genderMatched : basePool;
  const r = Math.max(0, Math.min(0.999999, random()));
  const idx = Math.floor(r * pool.length);
  return pool[idx] ?? pool[0];
}

/**
 * Deterministically or randomly generates a globally unique Pet instance ID.
 */
export function generatePetId(
  speciesId: string,
  nowMs: number = Date.now(),
  random: () => number = Math.random
): string {
  const clean = (speciesId || 'cyber_pup').toLowerCase().replace(/[^a-z0-9_]/g, '');
  const rand = Math.floor(Math.max(0, Math.min(0.999999, random())) * 1e9)
    .toString(36)
    .padStart(6, '0')
    .slice(0, 6);
  return `pet_${clean}_${nowMs}_${rand}`;
}

/**
 * Ensures a pet companion state has a valid unique ID.
 */
export function ensurePetId(pet: PetCompanionState): PetCompanionState {
  if (pet.id && pet.id.trim()) return pet;
  const adoptedAt = pet.adoptedAt ?? (pet as unknown as { adoptedAtMs?: number }).adoptedAtMs ?? Date.now();
  return {
    ...pet,
    id: generatePetId(pet.speciesId, adoptedAt),
  };
}

/**
 * Create a newly adopted pet state right after the child's 1st completed quest.
 * Prefer {@link createAiQuestPet} for Arena / Hub Collection membership —
 * SVG-default pets must not sync to the glass.
 */
export function createAdoptedPet(
  speciesId: PetSpeciesId,
  nowMs: number = Date.now(),
  petId?: string,
  random?: () => number
): PetCompanionState {
  const species = getPetSpecies(speciesId);
  const firstSkill = species.basicSkills[0];
  return {
    id: petId || generatePetId(speciesId, nowMs, random),
    speciesId,
    adoptedAt: nowMs,
    questsCompletedWithPet: 1,
    unlockedBasicSkillIds: firstSkill ? [firstSkill.id] : [],
    specialSkillQuestProgress: 0,
    specialSkillUnlocked: false,
    portraitDataUrl: getPet25dDefaultArtwork(speciesId),
    portraitStatus: 'idle',
  };
}

/** True when the URL is a real remote plate (CDN), not hub.local synth. */
export function isRealPetPlateUrl(url: string | undefined | null): boolean {
  const u = (url || '').trim();
  if (!u) return false;
  if (u.includes('hub.local')) return false;
  return u.startsWith('https://') || u.startsWith('http://');
}

/**
 * Arena / Hub Collection membership gate: only AI quest pets with a real CDN L1.
 * SVG defaults and synthetic hub plates never qualify.
 */
export function isAiQuestPet(pet: PetCompanionState | undefined | null): boolean {
  if (!pet) return false;
  return isRealPetPlateUrl(pet.l1Url);
}

/**
 * Mint an Arena pet from a completed quest's ready AI evolution plate.
 */
export function createAiQuestPet(opts: {
  speciesId: PetSpeciesId;
  sourceQuestId: string;
  l1Url: string;
  l1Sha256?: string;
  l1Bytes?: number;
  gearedUrl?: string;
  previewDataUrl?: string;
  nowMs?: number;
  petId?: string;
  random?: () => number;
}): PetCompanionState {
  const base = createAdoptedPet(opts.speciesId, opts.nowMs, opts.petId, opts.random);
  const sha = opts.l1Sha256?.trim().toLowerCase();
  return {
    ...base,
    sourceQuestId: opts.sourceQuestId,
    l1Url: opts.l1Url.trim(),
    ...(sha && /^[0-9a-f]{64}$/.test(sha) ? { l1Sha256: sha } : {}),
    ...(typeof opts.l1Bytes === 'number' && opts.l1Bytes > 0 ? { l1Bytes: opts.l1Bytes } : {}),
    gearedUrl: opts.gearedUrl?.trim() || undefined,
    portraitDataUrl: opts.previewDataUrl || base.portraitDataUrl,
    portraitStatus: opts.previewDataUrl ? 'ready' : base.portraitStatus,
  };
}

/**
 * Map adventure-art class label / CDN URL onto a catalog PetSpeciesId.
 * Skills/voice still need a catalog species; the plate itself is the AI CDN art.
 */
export function resolveSpeciesIdForAiQuestPet(opts: {
  classLabel?: string;
  l1Url?: string;
  preferredSpeciesId?: PetSpeciesId;
  sourceQuestId?: string;
}): PetSpeciesId {
  // Prefer the quest's adventure-art label so every quest can mint a distinct pet.
  // Preferred/Arena species must NOT win first — that reused Sunny (or whichever
  // companion was active) for every quest mint.
  const label = (opts.classLabel || '').trim().toLowerCase();
  if (label) {
    const byName = PET_SPECIES_CATALOG.find(
      (s) =>
        s.name.toLowerCase() === label ||
        s.title.toLowerCase() === label ||
        s.speciesId.replace(/_/g, ' ') === label
    );
    if (byName) return byName.speciesId;
  }
  const url = (opts.l1Url || '').toLowerCase();
  for (const s of PET_SPECIES_CATALOG) {
    if (url.includes(`/${s.speciesId}/`) || url.includes(`_${s.speciesId}_`)) {
      return s.speciesId;
    }
  }
  // Stable per-quest fallback BEFORE Arena preferred — preferred reused one pet for all quests.
  const seed = opts.sourceQuestId || label || opts.l1Url || '';
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return PET_SPECIES_CATALOG[hash % PET_SPECIES_CATALOG.length]!.speciesId;
  }
  const preferred = opts.preferredSpeciesId;
  if (preferred && PET_SPECIES_CATALOG.some((s) => s.speciesId === preferred)) {
    return preferred;
  }
  return PET_SPECIES_CATALOG[0]!.speciesId;
}

/**
 * Upsert an AI quest pet into the child's pack (by sourceQuestId).
 * Replaces SVG-default / non-AI pets so Arena + Hub stay 100% AI plates.
 */
export function upsertAiQuestPet(opts: {
  petCollection?: PetCompanionState[];
  currentPet?: PetCompanionState;
  speciesId: PetSpeciesId;
  sourceQuestId: string;
  l1Url: string;
  l1Sha256?: string;
  l1Bytes?: number;
  gearedUrl?: string;
  previewDataUrl?: string;
  nowMs?: number;
  random?: () => number;
}): {
  activePet: PetCompanionState;
  petCollection: PetCompanionState[];
  /** False when this quest's pet already existed (repeat quest or Approve after mint). */
  isNew: boolean;
  event: PetProgressionEvent;
} {
  const nowMs = opts.nowMs ?? Date.now();
  const species = getPetSpecies(opts.speciesId);
  const existing = deduplicatePetCollection((opts.petCollection || []).map(ensurePetId));
  const prior = existing.find((p) => p.sourceQuestId === opts.sourceQuestId);
  const pet = createAiQuestPet({
    speciesId: opts.speciesId,
    sourceQuestId: opts.sourceQuestId,
    l1Url: opts.l1Url,
    l1Sha256: opts.l1Sha256,
    l1Bytes: opts.l1Bytes,
    gearedUrl: opts.gearedUrl,
    previewDataUrl: opts.previewDataUrl || prior?.portraitDataUrl,
    nowMs: prior?.adoptedAt ?? nowMs,
    petId: prior?.id,
    random: opts.random,
  });
  if (prior) {
    pet.questsCompletedWithPet = prior.questsCompletedWithPet;
    pet.unlockedBasicSkillIds = [...prior.unlockedBasicSkillIds];
    pet.specialSkillQuestProgress = prior.specialSkillQuestProgress;
    pet.specialSkillUnlocked = prior.specialSkillUnlocked;
    pet.customNickname = prior.customNickname;
  }
  const without = existing.filter(
    (p) => p.sourceQuestId !== opts.sourceQuestId && p.id !== pet.id
  );
  // Drop non-AI pets from the shelf — Arena must never show SVG chibi fillers.
  const cleaned = without.filter(isAiQuestPet);
  const petCollection = deduplicatePetCollection([...cleaned, pet]);
  const firstSkill = species.basicSkills[0];
  return {
    activePet: pet,
    petCollection,
    isNew: !prior,
    event: {
      type: 'pet_adopted',
      pet,
      species,
      unlockedSkill: firstSkill,
      headline: `New AI Pet: ${species.title}! ${species.emoji}`,
      subline: `Earned from a completed quest — same look on the Hub Collection.`,
    },
  };
}

export function isPetFullyMastered(pet: PetCompanionState): boolean {
  const species = getPetSpecies(pet.speciesId);
  const allBasicUnlocked = species.basicSkills.every((s) =>
    pet.unlockedBasicSkillIds.includes(s.id)
  );
  return allBasicUnlocked && pet.specialSkillUnlocked;
}

/**
 * Advance a child's Pet Companion state when a quest is completed.
 *
 * Progression schedule per pet:
 * - Quest #1 (no pet yet, or previous pet mastered): Adopt a random cute pet!
 * - Next 1 quest (per basic skill): Unlocks the next locked Basic Skill (1 quest each).
 * - Next 3 quests (for the unique special skill): Advances `specialSkillQuestProgress` (1/3 -> 2/3 -> 3/3)
 *   and unlocks the pet's Unique Special Skill on the 3rd quest!
 */
export function advancePetOnQuestComplete(opts: {
  currentPet?: PetCompanionState;
  petCollection?: PetCompanionState[];
  nowMs?: number;
  random?: () => number;
  preferredGender?: PetPromptGenderStyle;
}): {
  activePet?: PetCompanionState;
  petCollection: PetCompanionState[];
  event?: PetProgressionEvent;
} {
  const nowMs = opts.nowMs ?? Date.now();
  void opts.random;
  void opts.preferredGender;
  void nowMs;
  const existingCollection = opts.petCollection
    ? deduplicatePetCollection(opts.petCollection.map(ensurePetId))
    : [];
  const currentRaw = opts.currentPet ? ensurePetId(opts.currentPet) : undefined;

  // Arena membership is AI quest plates only (see upsertAiQuestPet).
  // Never invent SVG/catalog chibi pets on quest complete.
  const aiCollection = existingCollection.filter(isAiQuestPet);
  const aiCurrent =
    currentRaw && isAiQuestPet(currentRaw)
      ? currentRaw
      : // A legacy non-AI active pet must not leave Arena empty when AI pets exist.
        aiCollection.reduce<PetCompanionState | undefined>(
          (newest, p) => (!newest || (p.adoptedAt ?? 0) > (newest.adoptedAt ?? 0) ? p : newest),
          undefined
        );
  if (!aiCurrent) {
    return { petCollection: aiCollection };
  }
  if (isPetFullyMastered(aiCurrent)) {
    const petCollection = aiCollection.some((p) => p.id === aiCurrent.id)
      ? aiCollection
      : deduplicatePetCollection([...aiCollection, aiCurrent]);
    return {
      activePet: aiCurrent,
      petCollection,
      event: {
        type: 'special_skill_unlocked',
        pet: aiCurrent,
        species: getPetSpecies(aiCurrent.speciesId),
        headline: `${getPetSpecies(aiCurrent.speciesId).name} mastered every skill!`,
        subline: 'Finish another quest with AI art to hatch a new Arena pet.',
      },
    };
  }

  const pet: PetCompanionState = {
    ...aiCurrent,
    id: aiCurrent.id,
    unlockedBasicSkillIds: [...aiCurrent.unlockedBasicSkillIds],
    questsCompletedWithPet: aiCurrent.questsCompletedWithPet + 1,
  };
  const species = getPetSpecies(pet.speciesId);
  const existingCollectionForUpdate = aiCollection;

  // Case 2: Unlock the next Basic Skill (1 quest per basic skill)
  const nextLockedBasic = species.basicSkills.find(
    (s) => !pet.unlockedBasicSkillIds.includes(s.id)
  );
  if (nextLockedBasic) {
    pet.unlockedBasicSkillIds.push(nextLockedBasic.id);
    const updatedCollection = deduplicatePetCollection([
      ...existingCollectionForUpdate,
      pet,
    ]);
    return {
      activePet: pet,
      petCollection: updatedCollection,
      event: {
        type: 'basic_skill_unlocked',
        pet,
        species,
        unlockedSkill: nextLockedBasic,
        headline: `${species.name} learned ${nextLockedBasic.name}! ${nextLockedBasic.emoji}`,
        subline: `Use your voice and say "${nextLockedBasic.voicePrompt}" to see ${species.name} do it!`,
      },
    };
  }

  // Case 3: All basic skills unlocked -> progress toward the Unique Special Skill (costs 3 quests)
  const nextProgress = Math.min(
    species.specialSkill.questsRequired,
    pet.specialSkillQuestProgress + 1
  );
  pet.specialSkillQuestProgress = nextProgress;

  if (nextProgress >= species.specialSkill.questsRequired) {
    pet.specialSkillUnlocked = true;
    const updatedCollection = deduplicatePetCollection([
      ...existingCollectionForUpdate,
      pet,
    ]);
    return {
      activePet: pet,
      petCollection: updatedCollection,
      event: {
        type: 'special_skill_unlocked',
        pet,
        species,
        unlockedSkill: species.specialSkill,
        specialQuestsRemaining: 0,
        headline: `SPECIAL SKILL UNLOCKED: ${species.specialSkill.name}! ${species.specialSkill.emoji}`,
        subline: `${species.name} mastered their ultimate power! Say "${species.specialSkill.voicePrompt}" now!`,
      },
    };
  }

  const remaining = species.specialSkill.questsRequired - nextProgress;
  const updatedCollection = deduplicatePetCollection([
    ...existingCollectionForUpdate,
    pet,
  ]);
  return {
    activePet: pet,
    petCollection: updatedCollection,
    event: {
      type: 'special_skill_progress',
      pet,
      species,
      unlockedSkill: species.specialSkill,
      specialQuestsRemaining: remaining,
      headline: `${species.name}'s Special Skill charging! (${nextProgress}/3 quests) ⚡`,
      subline: `Finish ${remaining} more quest${remaining === 1 ? '' : 's'} to unlock ${species.specialSkill.name}!`,
    },
  };
}

/**
 * Collapse repeated copies of the same pet instance (same `id`, or the same
 * `sourceQuestId` minted twice). Pets of the same species are distinct pets and
 * never share progress.
 */
export function deduplicatePetCollection(
  list: PetCompanionState[]
): PetCompanionState[] {
  const byId = new Map<string, PetCompanionState>();
  const idByQuest = new Map<string, string>();
  for (const raw of list) {
    if (!raw) continue;
    const item = ensurePetId(raw);
    const id = item.id!;
    const questOwner = item.sourceQuestId ? idByQuest.get(item.sourceQuestId) : undefined;
    const existingKey = byId.has(id) ? id : questOwner;
    const existing = existingKey ? byId.get(existingKey) : undefined;
    if (!existing || !existingKey) {
      byId.set(id, item);
      if (item.sourceQuestId) idByQuest.set(item.sourceQuestId, id);
      continue;
    }
    const merged: PetCompanionState = {
      ...existing,
      ...item,
      id: existing.id,
      portraitDataUrl: item.portraitDataUrl || existing.portraitDataUrl,
      portraitStatus: item.portraitStatus === 'ready' ? 'ready' : (existing.portraitStatus || item.portraitStatus),
      model3dUrl: item.model3dUrl || existing.model3dUrl,
      model3dStatus:
        item.model3dStatus === 'ready' || existing.model3dStatus === 'ready'
          ? 'ready'
          : (item.model3dStatus || existing.model3dStatus),
      model3dProgress: item.model3dProgress ?? existing.model3dProgress,
      model3dTaskId: item.model3dTaskId || existing.model3dTaskId,
      equippedAccessoryId: item.equippedAccessoryId || existing.equippedAccessoryId,
      customNickname: item.customNickname || existing.customNickname,
      questsCompletedWithPet: Math.max(existing.questsCompletedWithPet ?? 1, item.questsCompletedWithPet ?? 1),
      unlockedBasicSkillIds: Array.from(new Set([...(existing.unlockedBasicSkillIds || []), ...(item.unlockedBasicSkillIds || [])])),
      specialSkillUnlocked: existing.specialSkillUnlocked || item.specialSkillUnlocked,
      specialSkillQuestProgress: Math.max(existing.specialSkillQuestProgress ?? 0, item.specialSkillQuestProgress ?? 0),
    };
    byId.set(existingKey, merged);
  }
  return Array.from(byId.values());
}

/**
 * Describe the next pet milestone for display on the Hub / PWA cards.
 */
export function describeNextPetMilestone(pet?: PetCompanionState): string {
  if (!pet) {
    return 'Finish 1st Quest: Mystery Pet!';
  }
  const species = getPetSpecies(pet.speciesId);
  const nextBasic = species.basicSkills.find(
    (s) => !pet.unlockedBasicSkillIds.includes(s.id)
  );
  if (nextBasic) {
    return `${species.emoji} ${nextBasic.name} (1 quest)`;
  }
  if (!pet.specialSkillUnlocked) {
    return `${species.specialSkill.emoji} ${species.specialSkill.name} (${pet.specialSkillQuestProgress}/3)`;
  }
  return 'Mystery New Pet (1 quest)';
}



const VOICE_STOPWORDS = new Set([
  'a', 'an', 'and', 'the', 'to', 'of', 'in', 'on', 'at', 'my', 'me', 'you', 'your', 'i',
  'it', 'is', 'do', 'please', 'skill', 'trick', 'move', 'now', 'go', 'with', 'for', 'up',
  'some', 'can', 'let', 'lets', 'show', 'pet', 'so', 'or', 'but',
]);

/** Lowercase words separated by single spaces, padded so phrases match on word boundaries. */
function normalizeUtterance(text: string): string {
  const words = text.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return ` ${words} `;
}

/** Whole-word phrase match (simple plural allowed). Stopword-only phrases never match. */
function phraseHit(normalizedUtterance: string, phrase: string): boolean {
  const p = normalizeUtterance(phrase).trim();
  if (!p) return false;
  if (p.split(' ').every((w) => VOICE_STOPWORDS.has(w))) return false;
  return (
    normalizedUtterance.includes(` ${p} `) ||
    normalizedUtterance.includes(` ${p}s `) ||
    normalizedUtterance.includes(` ${p}es `)
  );
}

/**
 * Decide where a child's words go in Arena: a named skill or stage move is
 * performed (or explained if locked); everything else is conversation.
 */
export function routeKidUtterance(
  text: string,
  pet: PetCompanionState | undefined | null
): 'command' | 'chat' {
  if (!pet || !text.trim()) return 'chat';
  return matchPetVoiceCommand(text, pet).explicitCommand ? 'command' : 'chat';
}

/**
 * Match a child's spoken voice command (or quick chip text) against their pet's skills.
 */
export function matchPetVoiceCommand(
  rawTranscript: string,
  pet: PetCompanionState
): VoiceCommandMatchResult {
  const cleaned = rawTranscript.trim().toLowerCase();
  const norm = normalizeUtterance(rawTranscript);
  const species = getPetSpecies(pet.speciesId);
  const displayName = pet.customNickname?.trim() || species.name;

  if (!cleaned) {
    return {
      transcript: rawTranscript,
      matchedSkill: null,
      isUnlocked: true,
      questsNeeded: 0,
      petReplyText: `${species.greetingLine}`,
      animation: 'bounce',
      soundCue: 'skill_basic',
    };
  }

  // 0.5. Check explicit universal stage choreography commands (sing, flip, clap, bow)
  // before generic single-word basic keywords like "hand" in "Clap your hands!"
  const primaryStageIds = new Set(['stage_sing', 'stage_flip', 'stage_clap', 'stage_bow']);
  for (const stageAction of UNIVERSAL_STAGE_ACTIONS) {
    if (!primaryStageIds.has(stageAction.id)) continue;
    const matchesPrimaryStage =
      phraseHit(norm, stageAction.label) ||
      phraseHit(norm, stageAction.voicePrompt) ||
      stageAction.voiceKeywords.some((kw) => phraseHit(norm, kw));
    if (matchesPrimaryStage) {
      return {
        transcript: rawTranscript,
        explicitCommand: true,
        matchedSkill: null,
        matchedStageAction: stageAction,
        isUnlocked: true,
        questsNeeded: 0,
        petReplyText: stageAction.buildReply(displayName, species.emoji),
        animation: stageAction.animation,
        soundCue: stageAction.soundCue,
      };
    }
  }

  // 1. Check Special Skill first if keywords match
  const special = species.specialSkill;
  const matchesSpecial =
    phraseHit(norm, special.name) ||
    phraseHit(norm, special.voicePrompt) ||
    special.voiceKeywords.some((kw) => phraseHit(norm, kw));

  if (matchesSpecial) {
    if (pet.specialSkillUnlocked) {
      return {
        transcript: rawTranscript,
        explicitCommand: true,
        matchedSkill: special,
        isUnlocked: true,
        questsNeeded: 0,
        petReplyText: special.petResponse,
        animation: special.animation,
        soundCue: special.soundCue,
      };
    }
    const basicRemaining = species.basicSkills.filter(
      (s) => !pet.unlockedBasicSkillIds.includes(s.id)
    ).length;
    const specialRemaining = Math.max(
      1,
      special.questsRequired - pet.specialSkillQuestProgress
    );
    const totalNeeded = basicRemaining + specialRemaining;
    return {
      transcript: rawTranscript,
      explicitCommand: true,
      matchedSkill: special,
      isUnlocked: false,
      questsNeeded: specialRemaining,
      petReplyText:
        basicRemaining > 0
          ? `Ooh! ${special.name} is my ultimate Special Skill! First unlock my basic skills, then finish 3 quests (${totalNeeded} total left) and I'll show you!`
          : `Ooh! I'm still charging ${special.name} (${pet.specialSkillQuestProgress}/3 quests)! Finish ${specialRemaining} more quest${specialRemaining === 1 ? '' : 's'} so I can do it!`,
      animation: 'bounce',
      soundCue: 'locked_hint',
    };
  }

  // 2. Check Basic Skills
  for (const basic of species.basicSkills) {
    const isMatch =
      phraseHit(norm, basic.name) ||
      phraseHit(norm, basic.voicePrompt) ||
      basic.voiceKeywords.some((kw) => phraseHit(norm, kw));
    if (isMatch) {
      const unlocked = pet.unlockedBasicSkillIds.includes(basic.id);
      if (unlocked) {
        return {
          transcript: rawTranscript,
          explicitCommand: true,
          matchedSkill: basic,
          isUnlocked: true,
          questsNeeded: 0,
          petReplyText: basic.petResponse,
          animation: basic.animation,
          soundCue: basic.soundCue,
        };
      }
      return {
        transcript: rawTranscript,
        explicitCommand: true,
        matchedSkill: basic,
        isUnlocked: false,
        questsNeeded: 1,
        petReplyText: `I really want to learn ${basic.name}! Finish 1 quest to teach me this trick!`,
        animation: 'bounce',
        soundCue: 'locked_hint',
      };
    }
  }

  // 2.5. Check Universal Predefined 2.5D Stage Actions (sing a song, flip, clap, spin, bow, dance)
  for (const stageAction of UNIVERSAL_STAGE_ACTIONS) {
    const matchesAction =
      phraseHit(norm, stageAction.label) ||
      phraseHit(norm, stageAction.voicePrompt) ||
      stageAction.voiceKeywords.some((kw) => phraseHit(norm, kw));
    if (matchesAction) {
      return {
        transcript: rawTranscript,
        explicitCommand: true,
        matchedSkill: null,
        matchedStageAction: stageAction,
        isUnlocked: true,
        questsNeeded: 0,
        petReplyText: stageAction.buildReply(displayName, species.emoji),
        animation: stageAction.animation,
        soundCue: stageAction.soundCue,
      };
    }
  }

  // 3. Check if child asked for "any trick" or "do a trick"
  if (cleaned.includes('trick') || cleaned.includes('something') || cleaned.includes('play')) {
    const firstUnlockedBasic = species.basicSkills.find((s) =>
      pet.unlockedBasicSkillIds.includes(s.id)
    );
    if (pet.specialSkillUnlocked) {
      return {
        transcript: rawTranscript,
        matchedSkill: special,
        isUnlocked: true,
        questsNeeded: 0,
        petReplyText: special.petResponse,
        animation: special.animation,
        soundCue: special.soundCue,
      };
    }
    if (firstUnlockedBasic) {
      return {
        transcript: rawTranscript,
        matchedSkill: firstUnlockedBasic,
        isUnlocked: true,
        questsNeeded: 0,
        petReplyText: firstUnlockedBasic.petResponse,
        animation: firstUnlockedBasic.animation,
        soundCue: firstUnlockedBasic.soundCue,
      };
    }
    const firstBasic = species.basicSkills[0];
    return {
      transcript: rawTranscript,
      matchedSkill: firstBasic,
      isUnlocked: false,
      questsNeeded: 1,
      petReplyText: `Hi! I'm ${displayName}! Complete 1 quest to unlock my first skill: ${firstBasic.name}!`,
      animation: 'bounce',
      soundCue: 'locked_hint',
    };
  }

  // 4. Friendly conversational fallback (hello, good boy/girl, i love you, etc.)
  if (
    cleaned.includes('love') ||
    cleaned.includes('good') ||
    cleaned.includes('cute') ||
    cleaned.includes('best')
  ) {
    return {
      transcript: rawTranscript,
      matchedSkill: null,
      isUnlocked: true,
      questsNeeded: 0,
      petReplyText: `Aww, thank you! You are the best hero ever! ${species.emoji}💖`,
      animation: 'hug',
      soundCue: 'skill_basic',
    };
  }

  const unlockedSkillHints = [
    ...species.basicSkills
      .filter((s) => pet.unlockedBasicSkillIds.includes(s.id))
      .map((s) => `"${s.voicePrompt}"`),
    ...(pet.specialSkillUnlocked ? [`"${special.voicePrompt}"`] : []),
  ];
  const hintStr =
    unlockedSkillHints.length > 0
      ? `Try saying ${unlockedSkillHints.join(' or ')}!`
      : `Finish a quest to unlock my first trick, "${species.basicSkills[0].voicePrompt}"!`;

  return {
    transcript: rawTranscript,
    matchedSkill: null,
    isUnlocked: true,
    questsNeeded: 0,
    petReplyText: `${displayName} wiggles happily! You said "${rawTranscript}". ${hintStr}`,
    animation: 'bounce',
    soundCue: 'skill_basic',
  };
}

