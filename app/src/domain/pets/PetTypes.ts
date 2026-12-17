/**
 * @file PetTypes.ts
 * @description Type definitions for the Pet Companion, Voice Commands, and Catalog.
 */

export type PetCategory = 'normal' | 'mythical';

export type PetAnimationType =
  | 'idle'
  | 'bounce'
  | 'dance'
  | 'spin'
  | 'zoom'
  | 'sparkle'
  | 'hug'
  | 'sing'
  | 'flip'
  | 'clap'
  | 'bow';

export type PetSoundCue =
  | 'bark_happy'
  | 'hoot_star'
  | 'bear_drum'
  | 'kitty_purr'
  | 'dragon_spark'
  | 'skill_basic'
  | 'skill_special'
  | 'locked_hint'
  | 'snack_chomp'
  | 'pet_purr'
  | 'high_five'
  | 'dance_tune'
  | 'egg_knock'
  | 'sing_melody'
  | 'backflip_whoosh'
  | 'clap_rhythm'
  | 'stage_applause';

export type PetSpeciesId =
  | 'cyber_pup'
  | 'starlight_owl'
  | 'honey_bear'
  | 'cloud_kitty'
  | 'pocket_dragon'
  | 'cotton_bunny'
  | 'bamboo_panda'
  | 'moon_unicorn'
  | 'phoenix_chick'
  | 'mystic_fox'
  | 'bubble_otter'
  | 'minty_seal'
  | 'sparkle_axolotl'
  | 'dewdrop_sprite'
  | 'pearl_dolphin'
  | 'cloud_duckling'
  | 'crystal_penguin'
  | 'healing_unicorn'
  | 'blossom_fawn'
  | 'tidy_raccoon'
  | 'breeze_griffin'
  | 'fluffy_corgi'
  | 'starlight_kitty'
  | 'acorn_squirrel'
  | 'puff_chinchilla'
  | 'cozy_capybara'
  | 'thunder_cheetah'
  | 'pegasus_foal'
  | 'bounce_kangaroo'
  | 'wave_sea_dragon'
  | 'dash_jackalope'
  | 'ribbon_swan'
  | 'kungfu_redpanda'
  | 'glider_sugarpet'
  | 'blaze_lion_cub'
  | 'summit_goat'
  | 'coral_seahorse'
  | 'comet_falcon'
  | 'mystic_kitsune'
  | 'bookworm_bunny'
  | 'professor_panda'
  | 'story_dragonet'
  | 'rune_tortoise'
  | 'cyber_fox'
  | 'gear_beaver'
  | 'spark_pikachupal'
  | 'time_meerkat'
  | 'sleuth_shiba'
  | 'nebula_moth'
  | 'gem_pangolin'
  | 'sprout_frog'
  | 'quill_hedgehog'
  | 'rainbow_chameleo'
  | 'pastel_unicorn'
  | 'pixel_porypup'
  | 'velvet_peacock'
  | 'melody_canary'
  | 'lyre_nightingale'
  | 'tempo_cockatoo'
  | 'prism_butterfly'
  | 'clay_armadillo'
  | 'silk_alpaca'
  | 'magic_bunny'
  | 'chef_panda'
  | 'mochi_hamster'
  | 'berry_bear'
  | 'truffle_piglet'
  | 'gelato_penguin'
  | 'cocoa_chipmunk'
  | 'harvest_bunny'
  | 'sunburst_bee'
  | 'gentle_koala'
  | 'forest_kirin'
  | 'happy_quokka'
  | 'timber_wolfpup'
  | 'reef_octopup'
  | 'leafy_dragonet'
  | 'clover_lamb'
  | 'astro_puppy'
  | 'sky_gryphon'
  | 'sailor_puffin'
  | 'compass_fennec'
  | 'snow_leopardcub'
  | 'relic_gecko'
  | 'express_ferret'
  | 'rescue_stbernard'
  | 'sunny_seaotter'
  | 'crown_pomeranian'
  | 'peace_dovepal'
  | 'cuddle_sloth'
  | 'campfire_badger'
  | 'builder_beaver'
  | 'crystal_golempup'
  | 'woodpecker_pal'
  | 'volt_squirrel'
  | 'wrench_otter'
  | 'arcade_cat'
  | 'paladin_puppy'
  | 'astral_deer'
  | 'potion_cat'
  | 'hero_shinx'
  | 'fable_fox'
  | 'turbo_hare'
  | 'cloud_sheep'
  | 'chatterparrot'
  | 'flipper_seal'
  | 'peach_monkey'
  | 'dj_batpup'
  | 'pelican_courier'
  | 'curator_owl'
  | 'lotus_koi'
  | 'frost_husky'
  | 'plushie_bear'
  | 'cotton_kitty'
  | 'firefly_salamand'
  | 'starlight_whale'
  | 'sage_turtle'
  | 'striker_tigercub'
  | 'riddle_sphinxcat'
  | 'dreamy_dormouse'
  | 'swan_princesspet'
  | 'cube_slimepal'
  | 'mango_toucan'
  | 'trail_wolfhound'
  | 'starlight_pegasus';

export interface PetSkillDefinition {
  id: string;
  name: string;
  tier: 'basic' | 'special';
  /** 1 quest for basic skill, 3 quests for special skill. */
  questsRequired: number;
  emoji: string;
  description: string;
  /** Example phrase shown to the kid, e.g. "Dance party!" */
  voicePrompt: string;
  /** Keywords/phrases that match this skill in kid speech. */
  voiceKeywords: readonly string[];
  /** What the pet says back when performing the skill! */
  petResponse: string;
  animation: PetAnimationType;
  soundCue: PetSoundCue;
}

export interface PetSpeciesDefinition {
  speciesId: PetSpeciesId;
  name: string;
  title: string;
  category: PetCategory;
  emoji: string;
  accentColor: string;
  bgGradient: string;
  personalityTagline: string;
  greetingLine: string;
  ai25dPromptBrief: string;
  basicSkills: readonly [PetSkillDefinition, PetSkillDefinition, PetSkillDefinition];
  specialSkill: PetSkillDefinition;
}

export type PetAccessoryId =
  | 'none'
  | 'royal_crown'
  | 'wizard_hat'
  | 'star_shades'
  | 'hero_cape'
  | 'party_hat'
  | 'bow_tie';

export interface PetCompanionState {
  /** Globally unique pet instance ID (e.g. `pet_cyber_pup_1731000000_a1b2c`). */
  id?: string;
  speciesId: PetSpeciesId;
  customNickname?: string;
  adoptedAt: number;
  /** Total quests completed with this pet (1 = just adopted). */
  questsCompletedWithPet: number;
  /** IDs of unlocked basic skills (each costs 1 quest). */
  unlockedBasicSkillIds: string[];
  /** Progress (0..3) toward the unique special skill (costs 3 quests). */
  specialSkillQuestProgress: number;
  /** True once the 3-quest special skill is unlocked. */
  specialSkillUnlocked: boolean;
  /** Timestamp of last voice interaction. */
  lastCommandAt?: number;
  /** 2.5D AI portrait or 2.5D vector fallback data URL */
  portraitDataUrl?: string;
  /** Status of AI portrait generation */
  portraitStatus?: 'idle' | 'generating' | 'ready' | 'error';
  /**
   * Quest that minted this Arena pet (NFC-completed + AI plate ready).
   * Arena / Hub Collection only show pets with a real CDN L1 URL.
   */
  sourceQuestId?: string;
  /** HTTPS CDN THIMG1 L1 plate for hub Collection (never hub.local). */
  l1Url?: string;
  /** Hex SHA-256 of the L1 plate, so the hub can verify and refresh its Collection cache. */
  l1Sha256?: string;
  l1Bytes?: number;
  /** HTTPS CDN THIMG1 Geared plate (optional). */
  gearedUrl?: string;
  /** Optional HTTPS CDN URL (or local blob URL) to full 3D GLB model for Phone Pet Arena. */
  model3dUrl?: string;
  /** Status of Image-to-3D GLB generation. */
  model3dStatus?: 'idle' | 'generating' | 'ready' | 'error';
  /** Progress percentage (0..100) while generating 3D GLB. */
  model3dProgress?: number;
  /** Remote 3D generation task ID for polling/recovery. */
  model3dTaskId?: string;
  /** Modular 3D Dress-Up accessory attached in Phone Pet Arena (PWA-only until Snap 2.5D). */
  equippedAccessoryId?: PetAccessoryId;
}

export type PetProgressionEventType =
  | 'pet_adopted'
  | 'basic_skill_unlocked'
  | 'special_skill_progress'
  | 'special_skill_unlocked';

export interface PetProgressionEvent {
  type: PetProgressionEventType;
  pet: PetCompanionState;
  species: PetSpeciesDefinition;
  unlockedSkill?: PetSkillDefinition;
  specialQuestsRemaining?: number;
  headline: string;
  subline: string;
}

export interface PetStageActionDefinition {
  id: string;
  label: string;
  emoji: string;
  voicePrompt: string;
  voiceKeywords: readonly string[];
  animation: PetAnimationType;
  soundCue: PetSoundCue;
  durationMs: number;
  stageBadge: string;
  particles: readonly string[];
  buildReply: (petName: string, speciesEmoji: string) => string;
}

export interface VoiceCommandMatchResult {
  transcript: string;
  matchedSkill: PetSkillDefinition | null;
  matchedStageAction?: PetStageActionDefinition | null;
  isUnlocked: boolean;
  /** How many more quests are needed if the skill is still locked. */
  questsNeeded: number;
  petReplyText: string;
  animation: PetAnimationType;
  soundCue: PetSoundCue;
  /** True when the child named a specific skill or stage move (not chat or a generic "do a trick"). */
  explicitCommand?: boolean;
}
