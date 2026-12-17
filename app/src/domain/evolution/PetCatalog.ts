/**
 * Cute 2.5D Pet Companion catalog for Adventure Art class assignment.
 * Wire `classId` stays WARRIOR|MAGE|ALCHEMIST (hub); labels are cute normal or mythical pets (≤16 chars).
 */

import type { EvolutionClassId } from './types.js';

export type PetTheme =
  | 'hygiene'
  | 'health'
  | 'cleaning'
  | 'home'
  | 'physical'
  | 'sports'
  | 'academic'
  | 'reading'
  | 'art'
  | 'music'
  | 'food'
  | 'animals'
  | 'nature'
  | 'tech'
  | 'space'
  | 'travel'
  | 'community'
  | 'building'
  | 'water'
  | 'general';

export type CareerTheme = PetTheme;

export type PetPick = {
  classId: EvolutionClassId;
  label: string;
  gearMotif: string;
  themes: PetTheme[];
};

export type CareerPick = PetPick;

/**
 * ≥100 adorable 2.5D pets (both cute normal animals and cute mythical/fantasy creatures) kids love.
 * Labels must stay ≤16 chars (MAX_CLASS_LABEL).
 */
export const PET_CATALOG: readonly PetPick[] = [
  // Hygiene / health (all ALCHEMIST for hub wire invariant)
  { classId: 'ALCHEMIST', label: 'Bubble Otter', gearMotif: 'sparkly bubble wand and minty aqua splash skill', themes: ['hygiene', 'health', 'water'] },
  { classId: 'ALCHEMIST', label: 'Minty Seal', gearMotif: 'shimmering pearl collar and frosty bubble shield', themes: ['hygiene', 'health', 'water'] },
  { classId: 'ALCHEMIST', label: 'Sparkle Axolotl', gearMotif: 'glowing crystal gills and healing water drop aura', themes: ['hygiene', 'health', 'water'] },
  { classId: 'ALCHEMIST', label: 'Dewdrop Sprite', gearMotif: 'leafy cape and purifying morning dew sparkle', themes: ['hygiene', 'health'] },
  { classId: 'ALCHEMIST', label: 'Pearl Dolphin', gearMotif: 'iridescent sea crown and splashy wave dash', themes: ['hygiene', 'health', 'water'] },
  { classId: 'ALCHEMIST', label: 'Cloud Duckling', gearMotif: 'fluffy soap-bubble wings and golden bath crown', themes: ['hygiene', 'health'] },
  { classId: 'ALCHEMIST', label: 'Crystal Penguin', gearMotif: 'icy bow tie and sparkling glacier slide skill', themes: ['hygiene', 'health', 'water'] },
  { classId: 'ALCHEMIST', label: 'Healing Unicorn', gearMotif: 'pastel rainbow horn and gentle starlight heal', themes: ['health', 'hygiene'] },
  { classId: 'ALCHEMIST', label: 'Honey Bear Cub', gearMotif: 'cozy herb satchel and warm golden vitality glow', themes: ['health', 'food'] },
  { classId: 'ALCHEMIST', label: 'Blossom Fawn', gearMotif: 'cherry blossom antlers and soothing nature breeze', themes: ['health', 'nature'] },

  // Cleaning / home
  { classId: 'WARRIOR', label: 'Tidy Raccoon', gearMotif: 'shiny hero bandana and whirlwind sweep tail skill', themes: ['cleaning', 'home'] },
  { classId: 'WARRIOR', label: 'Breeze Griffin', gearMotif: 'feathered wing cape and sparkling gust sweep', themes: ['cleaning', 'home', 'physical'] },
  { classId: 'WARRIOR', label: 'Fluffy Corgi', gearMotif: 'golden star collar and super speedy tidy dash', themes: ['cleaning', 'home', 'community'] },
  { classId: 'MAGE', label: 'Starlight Kitty', gearMotif: 'bell ribbon and floating telekinesis tidy sparkles', themes: ['cleaning', 'home', 'art'] },
  { classId: 'WARRIOR', label: 'Acorn Squirrel', gearMotif: 'explorer vest and rapid treasure-sorting skill', themes: ['cleaning', 'home', 'nature'] },
  { classId: 'WARRIOR', label: 'Puff Chinchilla', gearMotif: 'silky dust-cloud tail and silver shine badge', themes: ['cleaning', 'home'] },
  { classId: 'MAGE', label: 'Cozy Capybara', gearMotif: 'tangerine crown and peaceful home harmony aura', themes: ['home', 'cleaning', 'community'] },
  { classId: 'WARRIOR', label: 'Pocket Dragon', gearMotif: 'tiny emerald wings and warm hearth-glow breath', themes: ['home', 'cleaning'] },

  // Physical / sports
  { classId: 'WARRIOR', label: 'Thunder Cheetah', gearMotif: 'lightning scarf and supersonic sprint trail', themes: ['sports', 'physical'] },
  { classId: 'WARRIOR', label: 'Pegasus Foal', gearMotif: 'feathered sky wings and rainbow cloud leap', themes: ['sports', 'physical', 'travel'] },
  { classId: 'WARRIOR', label: 'Bounce Kangaroo', gearMotif: 'champion headband and sky-high spring jump', themes: ['sports', 'physical'] },
  { classId: 'WARRIOR', label: 'Wave Sea Dragon', gearMotif: 'tidal fins and whirlpool surf dash skill', themes: ['sports', 'physical', 'water'] },
  { classId: 'WARRIOR', label: 'Dash Jackalope', gearMotif: 'crystal antlers and turbo meadow bound', themes: ['sports', 'physical', 'nature'] },
  { classId: 'WARRIOR', label: 'Ribbon Swan', gearMotif: 'graceful crown and twirling starlight pirouette', themes: ['sports', 'art', 'physical'] },
  { classId: 'WARRIOR', label: 'Kungfu RedPanda', gearMotif: 'black belt sash and bamboo whirlwind spin', themes: ['sports', 'physical'] },
  { classId: 'WARRIOR', label: 'Glider SugarPet', gearMotif: 'aero goggles and breezy treetop swoop', themes: ['sports', 'physical', 'travel'] },
  { classId: 'WARRIOR', label: 'Blaze Lion Cub', gearMotif: 'golden mane crown and courageous roar boost', themes: ['sports', 'physical', 'community'] },
  { classId: 'WARRIOR', label: 'Summit Goat', gearMotif: 'mountain bell and unstoppable cliff-climb leap', themes: ['sports', 'physical', 'nature'] },
  { classId: 'WARRIOR', label: 'Coral Seahorse', gearMotif: 'shell armor and jet-stream water dash', themes: ['sports', 'water', 'physical'] },
  { classId: 'WARRIOR', label: 'Comet Falcon', gearMotif: 'starry tail feathers and skyward dive boost', themes: ['sports', 'physical', 'space'] },

  // Academic / reading / tech
  { classId: 'MAGE', label: 'Starlight Owl', gearMotif: 'wizard spectacles and floating constellation tome', themes: ['academic', 'reading', 'space'] },
  { classId: 'MAGE', label: 'Mystic Kitsune', gearMotif: 'nine fluffy tails and glowing wisdom lanterns', themes: ['academic', 'reading', 'general'] },
  { classId: 'MAGE', label: 'Bookworm Bunny', gearMotif: 'cozy scarf and enchanted storybook quill', themes: ['reading', 'academic', 'art'] },
  { classId: 'MAGE', label: 'Professor Panda', gearMotif: 'little bow tie and bamboo scroll of knowledge', themes: ['academic', 'reading', 'community'] },
  { classId: 'MAGE', label: 'Story Dragonet', gearMotif: 'tiny reading glasses and holographic tale sparks', themes: ['reading', 'academic'] },
  { classId: 'MAGE', label: 'Rune Tortoise', gearMotif: 'glowing geometric shell and ancient puzzle aura', themes: ['academic', 'nature'] },
  { classId: 'MAGE', label: 'Cyber Fox', gearMotif: 'neonvisor goggles and pixel-code tail trail', themes: ['tech', 'academic'] },
  { classId: 'MAGE', label: 'Gear Beaver', gearMotif: 'brass goggles and clockwork gadget tail', themes: ['tech', 'building', 'academic'] },
  { classId: 'MAGE', label: 'Spark PikachuPal', gearMotif: 'lightning cheeks and joyful volt-charge aura', themes: ['tech', 'building', 'physical'] },
  { classId: 'MAGE', label: 'Time Meerkat', gearMotif: 'golden pocket compass and chrono-sand sparkle', themes: ['academic', 'reading', 'travel'] },
  { classId: 'MAGE', label: 'Sleuth Shiba', gearMotif: 'detective cap and magnifying starlight lens', themes: ['academic', 'community'] },
  { classId: 'MAGE', label: 'Nebula Moth', gearMotif: 'galaxy-patterned wings and stardust shimmer', themes: ['space', 'academic'] },
  { classId: 'MAGE', label: 'Gem Pangolin', gearMotif: 'amethyst crystal scales and prism shield skill', themes: ['nature', 'academic'] },
  { classId: 'MAGE', label: 'Sprout Frog', gearMotif: 'lilypad hat and blooming botanical magic', themes: ['nature', 'academic', 'animals'] },
  { classId: 'MAGE', label: 'Quill Hedgehog', gearMotif: 'golden ink feather and glowing rune scrolls', themes: ['reading', 'academic'] },

  // Art / music
  { classId: 'MAGE', label: 'Rainbow Chameleo', gearMotif: 'beret hat and color-shifting prism tail', themes: ['art', 'nature'] },
  { classId: 'MAGE', label: 'Pastel Unicorn', gearMotif: 'starry mane and aurora ribbon brush skill', themes: ['art', 'reading', 'general'] },
  { classId: 'MAGE', label: 'Pixel PoryPup', gearMotif: 'glowing voxel collar and holographic art beam', themes: ['art', 'tech'] },
  { classId: 'MAGE', label: 'Velvet Peacock', gearMotif: 'jeweled crest and dazzling kaleidoscope fan', themes: ['art'] },
  { classId: 'MAGE', label: 'Melody Canary', gearMotif: 'golden music-note crown and chime harmony wave', themes: ['music', 'art'] },
  { classId: 'MAGE', label: 'Lyre Nightingale', gearMotif: 'crystal mic charm and enchanted lullaby notes', themes: ['music', 'art'] },
  { classId: 'MAGE', label: 'Tempo Cockatoo', gearMotif: 'funky crest feathers and rhythmic beat aura', themes: ['music', 'art'] },
  { classId: 'MAGE', label: 'Prism Butterfly', gearMotif: 'stained-glass wings and sunlit rainbow dust', themes: ['art', 'nature'] },
  { classId: 'MAGE', label: 'Clay Armadillo', gearMotif: 'patterned shell and terra-cotta sculpt spin', themes: ['art', 'building'] },
  { classId: 'MAGE', label: 'Silk Alpaca', gearMotif: 'fluffy pom-pom scarf and cloud-soft fleece glow', themes: ['art', 'home'] },
  { classId: 'MAGE', label: 'Magic Bunny', gearMotif: 'sparkly cape and star wand', themes: ['art', 'general'] },

  // Food
  { classId: 'ALCHEMIST', label: 'Chef Panda', gearMotif: 'tiny chef toque and golden bamboo whisk skill', themes: ['food'] },
  { classId: 'ALCHEMIST', label: 'Mochi Hamster', gearMotif: 'puffy cheeks and sweet strawberry pastry aura', themes: ['food'] },
  { classId: 'ALCHEMIST', label: 'Berry Bear', gearMotif: 'polka-dot apron and honey-swirl spoon wand', themes: ['food', 'nature'] },
  { classId: 'ALCHEMIST', label: 'Truffle Piglet', gearMotif: 'red bandana and gourmet aroma sparkle trail', themes: ['food'] },
  { classId: 'ALCHEMIST', label: 'Gelato Penguin', gearMotif: 'waffle-cone hat and frosty sweet swirl skill', themes: ['food', 'water'] },
  { classId: 'ALCHEMIST', label: 'Cocoa Chipmunk', gearMotif: 'marshmallow scarf and warm marshmallow toast', themes: ['food', 'community'] },
  { classId: 'ALCHEMIST', label: 'Harvest Bunny', gearMotif: 'woven basket and golden carrot sprout magic', themes: ['food', 'nature'] },
  { classId: 'ALCHEMIST', label: 'Sunburst Bee', gearMotif: 'fuzzy crown and golden nectar drop blessing', themes: ['nature', 'food', 'home'] },

  // Animals / nature
  { classId: 'ALCHEMIST', label: 'Gentle Koala', gearMotif: 'eucalyptus leaf badge and soothing hug aura', themes: ['animals', 'nature'] },
  { classId: 'ALCHEMIST', label: 'Forest Kirin', gearMotif: 'jade antlers and blooming wildflower steps', themes: ['animals', 'nature'] },
  { classId: 'ALCHEMIST', label: 'Happy Quokka', gearMotif: 'sunny bandana and infectious joy-sparkle skill', themes: ['animals', 'community'] },
  { classId: 'WARRIOR', label: 'Timber WolfPup', gearMotif: 'pinecone collar and loyal pack-guardian howl', themes: ['nature', 'community', 'animals'] },
  { classId: 'ALCHEMIST', label: 'Reef Octopup', gearMotif: 'shell hat and colorful coral bubble juggle', themes: ['animals', 'water', 'nature'] },
  { classId: 'WARRIOR', label: 'Leafy Dragonet', gearMotif: 'emerald vine wings and emerald forest breeze', themes: ['nature', 'cleaning', 'community'] },
  { classId: 'ALCHEMIST', label: 'Clover Lamb', gearMotif: 'four-leaf clover bell and fluffy meadow bounce', themes: ['nature', 'animals'] },

  // Space / travel / adventure
  { classId: 'WARRIOR', label: 'Astro Puppy', gearMotif: 'bubble space helmet and zero-gravity star hop', themes: ['space', 'travel', 'physical'] },
  { classId: 'WARRIOR', label: 'Sky Gryphon', gearMotif: 'aviator scarf and golden cloud-soar wings', themes: ['travel', 'community', 'space'] },
  { classId: 'WARRIOR', label: 'Sailor Puffin', gearMotif: 'captain cap and breezy ocean wave glide', themes: ['travel', 'water'] },
  { classId: 'MAGE', label: 'Compass Fennec', gearMotif: 'giant ears and glowing star-map tail', themes: ['travel', 'nature', 'general'] },
  { classId: 'WARRIOR', label: 'Snow LeopardCub', gearMotif: 'fluffy spotted tail and frosty peak pounce', themes: ['travel', 'physical', 'nature'] },
  { classId: 'MAGE', label: 'Relic Gecko', gearMotif: 'explorer hat and glowing amber tail lantern', themes: ['travel', 'academic'] },
  { classId: 'WARRIOR', label: 'Express Ferret', gearMotif: 'conductor cap and zippy tunnel-dash skill', themes: ['travel', 'community'] },

  // Community / helping
  { classId: 'WARRIOR', label: 'Rescue StBernard', gearMotif: 'hero collar badge and warm courage aura', themes: ['community', 'physical'] },
  { classId: 'WARRIOR', label: 'Sunny SeaOtter', gearMotif: 'shell whistle and friendly wave-rescue splash', themes: ['community', 'water', 'physical'] },
  { classId: 'WARRIOR', label: 'Phoenix Chick', gearMotif: 'warm golden feathers and uplifting spark aura', themes: ['community', 'physical', 'general'] },
  { classId: 'MAGE', label: 'Crown Pomeranian', gearMotif: 'velvet sash and cheerful friendship chime', themes: ['community'] },
  { classId: 'MAGE', label: 'Peace DovePal', gearMotif: 'olive-branch ribbon and shimmering sky halo', themes: ['community', 'travel'] },
  { classId: 'ALCHEMIST', label: 'Cuddle Sloth', gearMotif: 'cozy knit sweater and calm rainbow heart glow', themes: ['community', 'home'] },
  { classId: 'WARRIOR', label: 'Campfire Badger', gearMotif: 'scout bandana and lantern-light trail skill', themes: ['community', 'nature'] },

  // Building / making
  { classId: 'WARRIOR', label: 'Builder Beaver', gearMotif: 'yellow hard hat and master wood-stacking tail', themes: ['building', 'physical'] },
  { classId: 'WARRIOR', label: 'Crystal GolemPup', gearMotif: 'glowing quartz core and sturdy block-shield', themes: ['building', 'art', 'academic'] },
  { classId: 'WARRIOR', label: 'Woodpecker Pal', gearMotif: 'carpenter apron and rapid rhythm tap skill', themes: ['building'] },
  { classId: 'MAGE', label: 'Volt Squirrel', gearMotif: 'spark goggles and electric tail-charge beam', themes: ['building', 'tech'] },
  { classId: 'WARRIOR', label: 'Wrench Otter', gearMotif: 'tool belt and shiny gear-spin water trick', themes: ['building', 'tech'] },
  { classId: 'MAGE', label: 'Arcade Cat', gearMotif: 'pixel headset and 8-bit star projectile skill', themes: ['tech', 'art'] },

  // More adorable normal & mythical pets to exceed 100
  { classId: 'WARRIOR', label: 'Paladin Puppy', gearMotif: 'shiny mini shield and golden bark of courage', themes: ['general', 'community'] },
  { classId: 'MAGE', label: 'Astral Deer', gearMotif: 'constellation antlers and moonlight step aura', themes: ['general', 'space', 'academic'] },
  { classId: 'ALCHEMIST', label: 'Potion Cat', gearMotif: 'witchy bow and sparkling rainbow vial toss', themes: ['general', 'art'] },
  { classId: 'WARRIOR', label: 'Hero Shinx', gearMotif: 'star-tipped tail and heroic flash dash', themes: ['general', 'community', 'physical'] },
  { classId: 'MAGE', label: 'Fable Fox', gearMotif: 'storybook cape and swirling illusion leaves', themes: ['reading', 'art'] },
  { classId: 'WARRIOR', label: 'Turbo Hare', gearMotif: 'checkered scarf and wind-runner sonic hop', themes: ['sports', 'travel'] },
  { classId: 'ALCHEMIST', label: 'Cloud Sheep', gearMotif: 'fluffynimbus wool and gentle sunbeam shower', themes: ['nature', 'academic', 'home'] },
  { classId: 'MAGE', label: 'ChatterParrot', gearMotif: 'rainbow feathers and musical word-bubble aura', themes: ['academic', 'community', 'music'] },
  { classId: 'WARRIOR', label: 'Flipper Seal', gearMotif: 'acrobat ball and dazzling splash flip', themes: ['sports', 'physical', 'water'] },
  { classId: 'ALCHEMIST', label: 'Peach Monkey', gearMotif: 'fruit crown and nimble treetop tumble', themes: ['food', 'physical'] },
  { classId: 'MAGE', label: 'DJ BatPup', gearMotif: 'glowing headphones and sonic wave pulse', themes: ['community', 'music', 'art'] },
  { classId: 'WARRIOR', label: 'Pelican Courier', gearMotif: 'messenger satchel and coastal wind glide', themes: ['community', 'travel', 'water'] },
  { classId: 'MAGE', label: 'Curator Owl', gearMotif: 'golden monocle and ancient starlight lantern', themes: ['academic', 'art', 'community'] },
  { classId: 'ALCHEMIST', label: 'Lotus Koi', gearMotif: 'water-lily crown and serene rainbow ripple', themes: ['nature', 'art', 'water'] },
  { classId: 'WARRIOR', label: 'Frost Husky', gearMotif: 'snow goggles and aurora-borealis howl', themes: ['sports', 'physical', 'nature'] },
  { classId: 'MAGE', label: 'Plushie Bear', gearMotif: 'button-heart badge and magical toy-box sparkle', themes: ['tech', 'art', 'home'] },
  { classId: 'ALCHEMIST', label: 'Cotton Kitty', gearMotif: 'candy-cloud tail and sweet sugar-star aura', themes: ['food', 'art', 'general'] },
  { classId: 'WARRIOR', label: 'Firefly Salamand', gearMotif: 'warm lantern tail and cozy ember glow', themes: ['nature', 'community'] },
  { classId: 'MAGE', label: 'Starlight Whale', gearMotif: 'floating sky fins and cosmic song aura', themes: ['travel', 'space', 'water'] },
  { classId: 'ALCHEMIST', label: 'Sage Turtle', gearMotif: 'herbal tea shell and tranquil emerald shield', themes: ['nature', 'home'] },
  { classId: 'WARRIOR', label: 'Striker TigerCub', gearMotif: 'golden stripes and flaming soccer-kick pounce', themes: ['sports', 'physical'] },
  { classId: 'MAGE', label: 'Riddle SphinxCat', gearMotif: 'pharaoh collar and golden starlight puzzle beam', themes: ['academic', 'general'] },
  { classId: 'ALCHEMIST', label: 'Dreamy Dormouse', gearMotif: 'nightcap and sleepy crescent-moon dust', themes: ['home', 'general'] },
  { classId: 'WARRIOR', label: 'Swan PrincessPet', gearMotif: 'pearl tiara and feather-light ballet spin', themes: ['art', 'sports', 'physical'] },
  { classId: 'MAGE', label: 'Cube SlimePal', gearMotif: 'translucent jelly bounce and rainbow prism core', themes: ['academic', 'general'] },
  { classId: 'ALCHEMIST', label: 'Mango Toucan', gearMotif: 'tropical beak and sunny fruit-breeze flap', themes: ['food', 'nature'] },
  { classId: 'WARRIOR', label: 'Trail Wolfhound', gearMotif: 'adventure pack and wind-guided pathfinder nose', themes: ['nature', 'travel', 'physical'] },
  { classId: 'WARRIOR', label: 'Cyber Pup', gearMotif: 'cyber visor goggles and neon disco tail-wag skill', themes: ['tech', 'building', 'physical'] },
  { classId: 'ALCHEMIST', label: 'Cloud Kitty', gearMotif: 'fluffy marshmallow bell and sweet purr healing aura', themes: ['hygiene', 'home', 'general'] },
  { classId: 'ALCHEMIST', label: 'Cotton Bunny', gearMotif: 'clover ribbon bow and bouncy hopping bubble trail', themes: ['home', 'cleaning', 'nature'] },
  { classId: 'WARRIOR', label: 'Bamboo Panda', gearMotif: 'green bamboo sash and mega tumble roll skill', themes: ['sports', 'physical', 'food'] },
  { classId: 'MAGE', label: 'Moon Unicorn', gearMotif: 'crescent horn crown and shimmering starlight heal', themes: ['art', 'space', 'academic'] },
  { classId: 'MAGE', label: 'Mystic Fox', gearMotif: 'floating pearl lantern and enchanted illusion sparks', themes: ['reading', 'academic', 'general'] },
  { classId: 'WARRIOR', label: 'StarlightPegasus', gearMotif: 'golden starlight wings and cosmic sky-dash gallop', themes: ['sports', 'space', 'travel'] },
] as const;

export const CAREER_CATALOG = PET_CATALOG;

/** Category hint → primary themes for matching. */
export const HINT_THEMES: Record<string, PetTheme[]> = {
  hygiene: ['hygiene', 'health'],
  care_health: ['health', 'hygiene'],
  nutrition: ['food', 'health'],
  chores_cleaning: ['cleaning', 'home'],
  chores_physical: ['physical', 'sports', 'home'],
  reading: ['reading', 'academic'],
  academic: ['academic', 'tech', 'reading'],
  responsibility: ['community', 'home', 'travel'],
  custom: ['general'],
};

/** Quest-title keywords → themes (more specific than category alone). */
const TITLE_THEME_RULES: Array<{ re: RegExp; themes: PetTheme[] }> = [
  { re: /tooth|teeth|brush|dentist|floss/, themes: ['hygiene', 'health'] },
  { re: /bath|shower|wash hair|soap|hygiene/, themes: ['hygiene'] },
  { re: /bed|sleep|blanket|pajamas|rest/, themes: ['home', 'health'] },
  { re: /toy|tidy|clean|mess|room|vacuum|sweep|laundry|dishes/, themes: ['cleaning', 'home'] },
  { re: /homework|math|study|school|quiz|science/, themes: ['academic'] },
  { re: /read|book|story|library/, themes: ['reading', 'academic'] },
  { re: /draw|art|paint|craft|creat|color/, themes: ['art'] },
  { re: /music|sing|piano|guitar|drum/, themes: ['music', 'art'] },
  { re: /pet|dog|cat|animal|hamster/, themes: ['animals'] },
  { re: /cook|kitchen|food|dish|eat|meal|snack/, themes: ['food'] },
  { re: /sport|run|bike|ball|jump|exercise|soccer|swim/, themes: ['sports', 'physical'] },
  { re: /garden|plant|outside|park|nature/, themes: ['nature'] },
  { re: /code|robot|computer|build|lego/, themes: ['tech', 'building'] },
  { re: /space|star|moon|rocket/, themes: ['space'] },
];

export function themesForQuest(questTitle: string, categoryHint?: string): PetTheme[] {
  const themes = new Set<PetTheme>();
  const hint = (categoryHint || 'custom').toLowerCase();
  for (const t of HINT_THEMES[hint] ?? HINT_THEMES.custom!) themes.add(t);
  const title = questTitle.toLowerCase();
  for (const rule of TITLE_THEME_RULES) {
    if (rule.re.test(title)) for (const t of rule.themes) themes.add(t);
  }
  if (themes.size === 0) themes.add('general');
  return [...themes];
}

function scorePet(pet: PetPick, themes: PetTheme[]): number {
  let score = 0;
  for (const t of pet.themes) {
    if (themes.includes(t)) score += t === 'general' ? 1 : 3;
  }
  return score;
}

export interface PetPickResult {
  pick: PetPick;
  isRollover: boolean;
  variationIndex: number;
}

export function matchingPets(
  questTitle: string,
  categoryHint?: string,
  excludeLabels: Iterable<string> = []
): PetPick[] {
  const excluded = new Set(
    [...excludeLabels].map((l) => l.trim().toLowerCase()).filter(Boolean)
  );
  const themes = themesForQuest(questTitle, categoryHint);
  let pool = PET_CATALOG.filter((c) => !excluded.has(c.label.toLowerCase()));
  if (pool.length === 0) {
    // All 125 pets excluded -> rollover! Reset pool so all pets can be picked again.
    pool = [...PET_CATALOG];
  }
  const scored = pool
    .map((c) => ({ c, score: scorePet(c, themes) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return pool;
  }

  const top = scored[0]!.score;
  // Keep on-theme pets with room to randomize (not only the single top score).
  const MIN_POOL = 6;
  let strong = scored
    .filter((x) => x.score >= Math.max(1, top - 3))
    .map((x) => x.c);
  if (strong.length < MIN_POOL && scored.length > strong.length) {
    strong = scored.slice(0, Math.min(MIN_POOL, scored.length)).map((x) => x.c);
  }
  return strong.length > 0 ? strong : scored.map((x) => x.c);
}

export const matchingCareers = matchingPets;

/** Pick one matching pet companion at random; never repeats excluded labels when possible. */
export function pickPetForQuest(
  questTitle: string,
  categoryHint?: string,
  excludeLabels: Iterable<string> = [],
  random: () => number = Math.random
): PetPick {
  const pool = matchingPets(questTitle, categoryHint, excludeLabels);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  return pool[idx] ?? PET_CATALOG[0]!;
}

export const pickCareerForQuest = pickPetForQuest;

/**
 * Pick matching pet with rollover detection and appearance variation index.
 * If all 125 pets have been collected, rolls over and assigns a different appearance variation.
 */
export function pickPetForQuestWithVariation(
  questTitle: string,
  categoryHint?: string,
  excludeLabels: Iterable<string> = [],
  usedLabelsHistory: Iterable<string> = [],
  random: () => number = Math.random
): PetPickResult {
  const excluded = new Set(
    [...excludeLabels].map((l) => l.trim().toLowerCase()).filter(Boolean)
  );
  const historyList = [...usedLabelsHistory].map((l) => l.trim().toLowerCase()).filter(Boolean);
  const historyCounts = new Map<string, number>();
  for (const l of historyList) {
    historyCounts.set(l, (historyCounts.get(l) ?? 0) + 1);
  }

  const isRollover =
    PET_CATALOG.length > 0 &&
    (excluded.size >= PET_CATALOG.length ||
      PET_CATALOG.every((c) => excluded.has(c.label.toLowerCase())));

  const pick = pickPetForQuest(questTitle, categoryHint, isRollover ? [] : excludeLabels, random);
  const priorCount = historyCounts.get(pick.label.toLowerCase()) ?? 0;
  const variationIndex = isRollover ? Math.max(1, priorCount) : priorCount;

  return {
    pick,
    isRollover,
    variationIndex,
  };
}

export function findPetByLabel(label: string | undefined): PetPick | undefined {
  if (!label?.trim()) return undefined;
  const key = label.trim().toLowerCase();
  return PET_CATALOG.find((c) => c.label.toLowerCase() === key);
}

export const findCareerByLabel = findPetByLabel;

export function findPetSpeciesIdByLabel(label: string | undefined): string | undefined {
  if (!label?.trim()) return undefined;
  const norm = label.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (norm === 'cyberpup') return 'cyber_pup';
  if (norm === 'cloudkitty') return 'cloud_kitty';
  if (norm === 'cottonbunny') return 'cotton_bunny';
  if (norm === 'bamboopanda') return 'bamboo_panda';
  if (norm === 'moonunicorn') return 'moon_unicorn';
  if (norm === 'mysticfox') return 'mystic_fox';
  if (norm === 'starlightpegasus') return 'starlight_pegasus';
  return label.trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * Short pet skill/accessory intro for Adventure Art UI (e.g. "sparkly cape and star wand").
 * Falls back to undefined for custom / unknown labels.
 */
export function petSkillIntro(label: string | undefined): string | undefined {
  const pick = findPetByLabel(label);
  const motif = pick?.gearMotif?.trim();
  return motif || undefined;
}

export const careerJobIntro = petSkillIntro;

export function assertPetCatalogInvariants(): void {
  if (PET_CATALOG.length < 125) {
    throw new Error(`PET_CATALOG needs ≥125 entries, got ${PET_CATALOG.length}`);
  }
  const seen = new Set<string>();
  for (const c of PET_CATALOG) {
    if (c.label.length > 16) throw new Error(`label too long: ${c.label}`);
    const key = c.label.toLowerCase();
    if (seen.has(key)) throw new Error(`duplicate pet label: ${c.label}`);
    seen.add(key);
  }
}

export const assertCareerCatalogInvariants = assertPetCatalogInvariants;

