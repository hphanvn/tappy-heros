// =============================================================================
// Synthetic THIMG1 fetcher — hub sim / native tests (no CDN required).
// Produces 2.5D isometric volumetric companion pet portraits (146×220 RGB565A8)
// with 100% transparent backgrounds matching the stock career character size.
// Visual archetypes strictly match PWA PetCompanion.ts across all screens.
// =============================================================================
#pragma once

#include "domain/Thimg1.h"
#include "domain/EvolutionPrefetch.h"

#include <cstdint>
#include <cstring>
#include <cmath>
#include <algorithm>

namespace tappyheroes::adapters {

/// Same size as the stock career character (img_hero_boy_primary: 146×220).
static constexpr uint16_t kSynthEvoW = 146;
static constexpr uint16_t kSynthEvoH = 220;

inline bool urlLooksGeared(const char* url) {
    if (!url) return false;
    return std::strstr(url, "geared") != nullptr || std::strstr(url, "/g.bin") != nullptr;
}

enum class PetSpeciesType : uint8_t {
    CyberPup,
    PocketDragon,
    StarlightOwl,
    CloudKitty,
    HoneyBear,
    CottonBunny,
    BambooPanda,
    MoonUnicorn,
    PhoenixChick,
    MysticFox,
    Default
};

/// True when `url` contains species token as `/token/`, `active_pet_token`, or `_token_`.
inline bool urlHasSpeciesToken(const char* url, const char* speciesId) {
    if (!url || !speciesId || !speciesId[0]) return false;
    const char* hit = std::strstr(url, speciesId);
    while (hit) {
        const char before = hit == url ? '/' : *(hit - 1);
        const char after = hit[std::strlen(speciesId)];
        const bool boundaryBefore =
            before == '/' || before == '_' || before == '-' || before == '.';
        const bool boundaryAfter =
            after == '\0' || after == '/' || after == '_' || after == '-' || after == '.' ||
            after == '?' || after == '#';
        if (boundaryBefore && boundaryAfter) return true;
        hit = std::strstr(hit + 1, speciesId);
    }
    return false;
}

/**
 * Resolve pet archetype from evolution URL.
 * Prefer exact PWA `species_id` tokens (path `/cyber_pup/` or `active_pet_cyber_pup`)
 * before fuzzy aliases — loose "pup"/"cat" substrings previously mis-labeled
 * arena pets and made quest plates disagree with Pet Arena.
 */
inline PetSpeciesType detectPetSpeciesFromUrl(const char* url) {
    if (!url) return PetSpeciesType::Default;

    // Exact catalog ids first (longest / most specific before shared stems).
    if (urlHasSpeciesToken(url, "cyber_pup")) return PetSpeciesType::CyberPup;
    if (urlHasSpeciesToken(url, "pocket_dragon")) return PetSpeciesType::PocketDragon;
    if (urlHasSpeciesToken(url, "starlight_owl")) return PetSpeciesType::StarlightOwl;
    if (urlHasSpeciesToken(url, "cloud_kitty")) return PetSpeciesType::CloudKitty;
    if (urlHasSpeciesToken(url, "honey_bear")) return PetSpeciesType::HoneyBear;
    if (urlHasSpeciesToken(url, "cotton_bunny")) return PetSpeciesType::CottonBunny;
    if (urlHasSpeciesToken(url, "bamboo_panda")) return PetSpeciesType::BambooPanda;
    if (urlHasSpeciesToken(url, "moon_unicorn")) return PetSpeciesType::MoonUnicorn;
    if (urlHasSpeciesToken(url, "phoenix_chick")) return PetSpeciesType::PhoenixChick;
    if (urlHasSpeciesToken(url, "mystic_fox")) return PetSpeciesType::MysticFox;

    // Family aliases — still token-bounded, never bare "pup"/"cat" inside other words.
    if (urlHasSpeciesToken(url, "shiba") || urlHasSpeciesToken(url, "corgi") ||
        urlHasSpeciesToken(url, "husky") || urlHasSpeciesToken(url, "puppy") ||
        urlHasSpeciesToken(url, "wolfpup") || urlHasSpeciesToken(url, "wolfhound") ||
        urlHasSpeciesToken(url, "stbernard")) return PetSpeciesType::CyberPup;

    if (urlHasSpeciesToken(url, "dragonet") || urlHasSpeciesToken(url, "sea_dragon") ||
        urlHasSpeciesToken(url, "dragon")) return PetSpeciesType::PocketDragon;

    if (urlHasSpeciesToken(url, "owl") || urlHasSpeciesToken(url, "falcon") ||
        urlHasSpeciesToken(url, "canary") || urlHasSpeciesToken(url, "parrot") ||
        urlHasSpeciesToken(url, "puffin") || urlHasSpeciesToken(url, "toucan") ||
        urlHasSpeciesToken(url, "cockatoo") || urlHasSpeciesToken(url, "nightingale") ||
        urlHasSpeciesToken(url, "chatterparrot")) return PetSpeciesType::StarlightOwl;

    if (urlHasSpeciesToken(url, "kitty") || urlHasSpeciesToken(url, "cheetah") ||
        urlHasSpeciesToken(url, "leopard") || urlHasSpeciesToken(url, "tigercub") ||
        urlHasSpeciesToken(url, "sphinxcat") || urlHasSpeciesToken(url, "shinx") ||
        urlHasSpeciesToken(url, "arcade_cat") || urlHasSpeciesToken(url, "potion_cat")) {
        return PetSpeciesType::CloudKitty;
    }

    if (urlHasSpeciesToken(url, "bear") || urlHasSpeciesToken(url, "koala") ||
        urlHasSpeciesToken(url, "badger") || urlHasSpeciesToken(url, "sloth") ||
        urlHasSpeciesToken(url, "capybara") || urlHasSpeciesToken(url, "plushie_bear")) {
        return PetSpeciesType::HoneyBear;
    }

    if (urlHasSpeciesToken(url, "bunny") || urlHasSpeciesToken(url, "rabbit") ||
        urlHasSpeciesToken(url, "hare") || urlHasSpeciesToken(url, "hamster") ||
        urlHasSpeciesToken(url, "squirrel") || urlHasSpeciesToken(url, "chipmunk") ||
        urlHasSpeciesToken(url, "chinchilla") || urlHasSpeciesToken(url, "meerkat") ||
        urlHasSpeciesToken(url, "dormouse")) return PetSpeciesType::CottonBunny;

    if (urlHasSpeciesToken(url, "panda") || urlHasSpeciesToken(url, "raccoon") ||
        urlHasSpeciesToken(url, "redpanda") || urlHasSpeciesToken(url, "otter") ||
        urlHasSpeciesToken(url, "beaver") || urlHasSpeciesToken(url, "seal") ||
        urlHasSpeciesToken(url, "ferret")) return PetSpeciesType::BambooPanda;

    if (urlHasSpeciesToken(url, "unicorn") || urlHasSpeciesToken(url, "pegasus") ||
        urlHasSpeciesToken(url, "fawn") || urlHasSpeciesToken(url, "lamb") ||
        urlHasSpeciesToken(url, "sheep") || urlHasSpeciesToken(url, "alpaca") ||
        urlHasSpeciesToken(url, "goat") || urlHasSpeciesToken(url, "kangaroo") ||
        urlHasSpeciesToken(url, "kirin") || urlHasSpeciesToken(url, "jackalope") ||
        urlHasSpeciesToken(url, "deer")) return PetSpeciesType::MoonUnicorn;

    if (urlHasSpeciesToken(url, "phoenix") || urlHasSpeciesToken(url, "griffin") ||
        urlHasSpeciesToken(url, "gryphon") || urlHasSpeciesToken(url, "duckling") ||
        urlHasSpeciesToken(url, "swan") || urlHasSpeciesToken(url, "peacock") ||
        urlHasSpeciesToken(url, "penguin") || urlHasSpeciesToken(url, "pelican")) {
        return PetSpeciesType::PhoenixChick;
    }

    if (urlHasSpeciesToken(url, "fox") || urlHasSpeciesToken(url, "kitsune") ||
        urlHasSpeciesToken(url, "fennec")) return PetSpeciesType::MysticFox;

    return PetSpeciesType::Default;
}

inline uint16_t packRgb565(uint8_t r, uint8_t g, uint8_t b) {
    return static_cast<uint16_t>(((r & 0x1F) << 11) | ((g & 0x3F) << 5) | (b & 0x1F));
}

inline void unpackRgb565(uint16_t c, uint8_t& r, uint8_t& g, uint8_t& b) {
    r = static_cast<uint8_t>((c >> 11) & 0x1F);
    g = static_cast<uint8_t>((c >> 5) & 0x3F);
    b = static_cast<uint8_t>(c & 0x1F);
}

inline uint16_t lerpRgb565(uint16_t c1, uint16_t c2, float t) {
    if (t <= 0.0f) return c1;
    if (t >= 1.0f) return c2;
    uint8_t r1, g1, b1, r2, g2, b2;
    unpackRgb565(c1, r1, g1, b1);
    unpackRgb565(c2, r2, g2, b2);
    const uint8_t r = static_cast<uint8_t>(r1 + (r2 - r1) * t);
    const uint8_t g = static_cast<uint8_t>(g1 + (g2 - g1) * t);
    const uint8_t b = static_cast<uint8_t>(b1 + (b2 - b1) * t);
    return packRgb565(r, g, b);
}

inline uint16_t synthColorForUrl(const char* url) {
    if (urlLooksGeared(url)) return 0xFDC7; // Warm 2.5D gold companion
    const PetSpeciesType species = detectPetSpeciesFromUrl(url);
    switch (species) {
        case PetSpeciesType::CyberPup:     return 0x3DFE; // Neon cyan
        case PetSpeciesType::PocketDragon: return 0x258C; // Emerald green scales
        case PetSpeciesType::StarlightOwl: return 0x9B1B; // Celestial cosmic purple
        case PetSpeciesType::CloudKitty:   return 0xFFFF; // Fluffy cloud white
        case PetSpeciesType::HoneyBear:    return 0xDD64; // Warm honey amber
        case PetSpeciesType::CottonBunny:  return 0xFDEE; // Pastel silky pink
        case PetSpeciesType::BambooPanda:  return 0x18C3; // Emerald panda
        case PetSpeciesType::MoonUnicorn:  return 0xFFF9; // Pearlescent unicorn
        case PetSpeciesType::PhoenixChick: return 0xFD20; // Ember sun gold
        case PetSpeciesType::MysticFox:    return 0xDBBF; // Mystical lilac
        default: {
            if (!url) return 0x9E7F;
            uint32_t h = 2166136261u;
            for (const char* p = url; *p; ++p) {
                h = (h ^ static_cast<uint8_t>(*p)) * 16777619u;
            }
            uint8_t r = static_cast<uint8_t>((h & 0x1F) | 0x08);
            uint8_t g = static_cast<uint8_t>(((h >> 5) & 0x3F) | 0x10);
            uint8_t b = static_cast<uint8_t>(((h >> 11) & 0x1F) | 0x08);
            return static_cast<uint16_t>((r << 11) | (g << 5) | b);
        }
    }
}

/**
 * 2.5D Volumetric Character Synthesis with 100% transparent background.
 * Output format: RGB565A8 (3 bytes per pixel: Low byte, High byte, Alpha byte).
 * Alpha = 0 for empty space, 0..85 for soft contact shadow, 255 for opaque body,
 * with anti-aliased edge smoothing.
 */
inline void fillSynthRgb565A8(uint8_t* pixels, size_t byteCount, uint16_t baseColor, uint8_t seed,
                              const char* url = nullptr) {
    const bool isGeared = (baseColor == 0xFDC7) || urlLooksGeared(url);
    const PetSpeciesType species = detectPetSpeciesFromUrl(url);

    // Color Archetypes matching PWA PetCompanion.ts
    uint16_t bodyColor = 0xDEFB;
    uint16_t bellyColor = 0xFFFF;
    uint16_t highlightColor = 0xFFFF;
    uint16_t shadowColor = 0x8A51;
    uint16_t earColor = 0x3DFE;
    uint16_t innerEarColor = 0x0284;
    uint16_t eyeColor = 0x3DFE;
    uint16_t eyePupil = 0x0184;
    uint16_t blushColor = 0xFC73;
    uint16_t accentGold = 0xFFE0;

    switch (species) {
        case PetSpeciesType::CyberPup:
            bodyColor = isGeared ? 0xF7BE : 0xFFFF;      // Sleek white cyber enamel
            bellyColor = 0xDEF9;                         // Light cyber blue
            highlightColor = 0xFFFF;
            shadowColor = 0x94B2;                        // Metallic blue shadow
            earColor = 0x3DFE;                           // Neon cyan robotic ears
            innerEarColor = 0x0A4D;                      // Dark visor navy
            eyeColor = 0x3DFE;                           // Glowing cyan digital eyes
            eyePupil = 0x0184;
            blushColor = 0x3DFE;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::PocketDragon:
            bodyColor = isGeared ? 0xFD20 : 0x258C;      // Emerald green dragon scales (#10b981)
            bellyColor = 0xA7F4;                         // Mint scales (#d1fae5)
            highlightColor = 0x87F4;
            shadowColor = 0x0BE6;                        // Deep forest shadow (#047857)
            earColor = 0xFFE0;                           // Golden dragon horns
            innerEarColor = 0xD480;                      // Golden dragon wings
            eyeColor = 0xFCA0;                           // Warm amber eyes (#f59e0b)
            eyePupil = 0x6200;
            blushColor = 0xFA20;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::StarlightOwl:
            bodyColor = isGeared ? 0xB29F : 0x9299;      // Cosmic purple plumage (#9333ea)
            bellyColor = 0xFAF9;                         // Lavender cream feathers (#faf5ff)
            highlightColor = 0xDEFB;
            shadowColor = 0x510E;
            earColor = 0x7955;                           // Ear tufts
            innerEarColor = 0xFFE0;                      // Golden spectacle rings
            eyeColor = 0xFFE0;                           // Glowing golden owl eyes
            eyePupil = 0x18C3;
            blushColor = 0xC318;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::CloudKitty:
            bodyColor = 0xFFFF;                          // Fluffy cloud white
            bellyColor = 0xFEF8;                         // Pastel pink undertone
            highlightColor = 0xFFFF;
            shadowColor = 0xCE79;
            earColor = 0xFC78;                           // Pink cat ears (#ec4899)
            innerEarColor = 0xFDF7;                      // Soft pink inner (#fbcfe8)
            eyeColor = 0x047F;                           // Sky blue anime eyes (#0284c7)
            eyePupil = 0x0185;
            blushColor = 0xFC78;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::HoneyBear:
            bodyColor = isGeared ? 0xFE48 : 0xDD64;      // Warm honey amber (#d97706)
            bellyColor = 0xFF5C;                         // Cream honey muzzle (#fef3c7)
            highlightColor = 0xFFB2;
            shadowColor = 0x8A42;
            earColor = 0xBA42;
            innerEarColor = 0xFF5C;
            eyeColor = 0x28A1;                           // Sweet chocolate eyes
            eyePupil = 0x1080;
            blushColor = 0xFC73;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::CottonBunny:
            bodyColor = 0xFFFF;                          // Silky soft mint-cream & white
            bellyColor = 0xFDFA;
            highlightColor = 0xFFFF;
            shadowColor = 0xC638;
            earColor = 0xFFFF;                           // Tall bunny ears
            innerEarColor = 0xF9B4;                      // Rose pink inner (#f472b6)
            eyeColor = 0x1407;                           // Soft emerald eyes
            eyePupil = 0x0203;
            blushColor = 0xF9B4;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::BambooPanda:
            bodyColor = 0xFFFF;                          // Clean porcelain white face
            bellyColor = 0xF7BE;
            highlightColor = 0xFFFF;
            shadowColor = 0xBDD7;
            earColor = 0x18C3;                           // Charcoal panda ears
            innerEarColor = 0x2945;
            eyeColor = 0x18C3;                           // Charcoal eye patches with glints
            eyePupil = 0x0000;
            blushColor = 0x87F0;
            accentGold = 0x25A9;                         // Emerald bamboo stalk
            break;
        case PetSpeciesType::MoonUnicorn:
            bodyColor = 0xFFFF;                          // Pearlescent white/lilac
            bellyColor = 0xFAFE;                         // Soft lilac belly
            highlightColor = 0xFFFF;
            shadowColor = 0xCE7D;
            earColor = 0xFFE0;                           // Golden spiral unicorn horn
            innerEarColor = 0x3DFE;                      // Pastel rainbow mane
            eyeColor = 0x7892;                           // Cosmic violet eyes
            eyePupil = 0x2045;
            blushColor = 0xFC78;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::PhoenixChick:
            bodyColor = isGeared ? 0xFEE0 : 0xFD20;      // Fiery sunrise plumage (#f97316)
            bellyColor = 0xFFE0;                         // Bright sun belly (#fef08a)
            highlightColor = 0xFFF0;
            shadowColor = 0xBA00;
            earColor = 0xF800;                           // Crimson flame crest (#ef4444)
            innerEarColor = 0xFFE0;                      // Gold flame wing
            eyeColor = 0xFD20;                           // Amber flame eyes
            eyePupil = 0x4100;
            blushColor = 0xFBA0;
            accentGold = 0xFFE0;
            break;
        case PetSpeciesType::MysticFox:
            bodyColor = 0xDBBF;                          // Mystical lilac fur (#d8b4fe)
            bellyColor = 0xFFFF;                         // Soft white muzzle
            highlightColor = 0xFA5F;
            shadowColor = 0x69F3;
            earColor = 0x8A18;                           // Pointed violet fox ears
            innerEarColor = 0xFDF8;                      // Silky white inner
            eyeColor = 0x567E;                           // Spirit wisp eyes
            eyePupil = 0x2068;
            blushColor = 0xFC78;
            accentGold = 0x567E;                         // Floating spirit orb
            break;
        default:
            bodyColor = baseColor;
            bellyColor = 0xFFFF;
            highlightColor = isGeared ? 0xFFF2 : 0xFFFF;
            shadowColor = 0x62D0;
            earColor = baseColor;
            innerEarColor = 0xFDE4;
            eyeColor = 0x1084;
            eyePupil = 0x0821;
            blushColor = 0xFC73;
            accentGold = 0xFFE0;
            break;
    }

    if (isGeared) {
        highlightColor = 0xFFF2;
        accentGold = 0xFFE0;
    }

    size_t idx = 0;
    for (int y = 0; y < kSynthEvoH && idx + 2 < byteCount; ++y) {
        for (int x = 0; x < kSynthEvoW && idx + 2 < byteCount; ++x) {
            uint16_t c = 0x0000;
            uint8_t alpha = 0;

            // 1. Soft Ground Contact Shadow (Under pet paws at y=196)
            const int dxS = x - 73;
            const int dyS = y - 196;
            const int sDist = dxS * dxS * 100 + dyS * dyS * 1936;
            if (sDist <= 193600) {
                c = 0x0842; // Deep shadowy translucent slate
                alpha = static_cast<uint8_t>(80 * (193600 - sDist) / 193600);
            }

            // 2. Wings / Tail / Back Features
            if (species == PetSpeciesType::PocketDragon || species == PetSpeciesType::PhoenixChick) {
                // Left Wing around (30, 136)
                const int dxLW = x - 30;
                const int dyLW = y - 136;
                if (dxLW * dxLW + dyLW * dyLW <= 196) {
                    c = (species == PetSpeciesType::PocketDragon) ? accentGold : 0xFD20;
                    alpha = 255;
                }
                // Right Wing around (116, 136)
                const int dxRW = x - 116;
                const int dyRW = y - 136;
                if (dxRW * dxRW + dyRW * dyRW <= 196) {
                    c = (species == PetSpeciesType::PocketDragon) ? accentGold : 0xFD20;
                    alpha = 255;
                }
            } else if (species == PetSpeciesType::CloudKitty) {
                // Fluffy Cloud Puffs along base (44, 184), (73, 190), (102, 184)
                const int dxP1 = x - 44;
                const int dyP1 = y - 184;
                const int dxP2 = x - 73;
                const int dyP2 = y - 190;
                const int dxP3 = x - 102;
                const int dyP3 = y - 184;
                if (dxP1 * dxP1 + dyP1 * dyP1 <= 225 || dxP2 * dxP2 + dyP2 * dyP2 <= 256 || dxP3 * dxP3 + dyP3 * dyP3 <= 225) {
                    c = 0xDEF9; // Fluffy sky cloud
                    alpha = 255;
                }
            } else if (species == PetSpeciesType::MysticFox) {
                // Spirit Wisp Orb hovering beside shoulder at (118, 80)
                const int dxWisp = x - 118;
                const int dyWisp = y - 80;
                const int distWisp = dxWisp * dxWisp + dyWisp * dyWisp;
                if (distWisp <= 100) {
                    c = (distWisp <= 25) ? 0xFFFF : accentGold;
                    alpha = 255;
                }
            }

            // 3. Ears / Horns / Tufts
            const int dxLEar = x - 42;
            const int dyLEar = (species == PetSpeciesType::CottonBunny) ? (y - 50) : (y - 62);
            const int dxREar = x - 104;
            const int dyREar = (species == PetSpeciesType::CottonBunny) ? (y - 50) : (y - 62);

            const int earR2 = (species == PetSpeciesType::CottonBunny) ? 440 : 225;
            const int innerR2 = (species == PetSpeciesType::CottonBunny) ? 144 : 64;

            if (dxLEar * dxLEar + dyLEar * dyLEar <= earR2) {
                c = (dxLEar * dxLEar + dyLEar * dyLEar <= innerR2) ? innerEarColor : earColor;
                alpha = 255;
            }
            if (dxREar * dxREar + dyREar * dyREar <= earR2) {
                c = (dxREar * dxREar + dyREar * dyREar <= innerR2) ? innerEarColor : earColor;
                alpha = 255;
            }

            // Unicorn Spiral Horn / Phoenix Crest on Head (73, 46)
            if (species == PetSpeciesType::MoonUnicorn) {
                const int dxHorn = x - 73;
                const int dyHorn = y - 48;
                if (dyHorn >= -24 && dyHorn <= 10 && std::abs(dxHorn) <= (24 + dyHorn) / 4) {
                    c = accentGold;
                    alpha = 255;
                }
            } else if (species == PetSpeciesType::PhoenixChick) {
                const int dxCrest = x - 73;
                const int dyCrest = y - 50;
                if (dxCrest * dxCrest + dyCrest * dyCrest <= 81) {
                    c = earColor;
                    alpha = 255;
                }
            }

            // 4. Torso / Lower Body: 2.5D Volumetric Sphere at (73, 148), rx=48, ry=38
            const int dxB = x - 73;
            const int dyB = y - 148;
            const int distSqB = (dxB * dxB * 100) / 2304 + (dyB * dyB * 100) / 1444;
            if (distSqB <= 100) {
                // 2.5D Spherical normal & lighting from top-left (-18, -20)
                const int hxB = dxB + 16;
                const int hyB = dyB + 16;
                if (hxB * hxB + hyB * hyB <= 144) {
                    c = highlightColor;
                } else if (distSqB > 75 && (dxB > 0 || dyB > 0)) {
                    c = shadowColor;
                } else {
                    c = bodyColor;
                }
                alpha = 255;

                // Belly Patch at (73, 154), rx=28, ry=22
                const int dxBelly = x - 73;
                const int dyBelly = y - 154;
                if ((dxBelly * dxBelly * 100) / 784 + (dyBelly * dyBelly * 100) / 484 <= 100) {
                    c = bellyColor;
                }

                // Chest Medallion / Star / Badge
                if (isGeared || species == PetSpeciesType::CyberPup) {
                    const int dxStar = x - 73;
                    const int dyStar = y - 138;
                    if ((std::abs(dxStar) <= 6 && std::abs(dyStar) <= 6) ||
                        (dxStar * dxStar + dyStar * dyStar <= 25)) {
                        c = accentGold;
                    }
                }
            }

            // 5. Paws (Feet): Left paw (50, 186), Right paw (96, 186), radius 12
            const int dxLPaw = x - 50;
            const int dyLPaw = y - 186;
            const int dxRPaw = x - 96;
            const int dyRPaw = y - 186;
            if (dxLPaw * dxLPaw + dyLPaw * dyLPaw <= 144 || dxRPaw * dxRPaw + dyRPaw * dyRPaw <= 144) {
                c = (species == PetSpeciesType::CyberPup) ? earColor : bodyColor;
                alpha = 255;
            }

            // 6. Cute Head: 2.5D Volumetric Sphere at (73, 98), rx=46, ry=42
            const int dxH = x - 73;
            const int dyH = y - 98;
            const int distSqH = (dxH * dxH * 100) / 2116 + (dyH * dyH * 100) / 1764;
            if (distSqH <= 100) {
                // 2.5D Spherical key light highlight
                const int hxH = dxH + 16;
                const int hyH = dyH + 18;
                if (hxH * hxH + hyH * hyH <= 169) {
                    c = highlightColor;
                } else if (distSqH > 75 && (dxH > 0 || dyH > 0)) {
                    c = shadowColor;
                } else {
                    c = bodyColor;
                }
                alpha = 255;

                // Bamboo Panda Eye Patches
                if (species == PetSpeciesType::BambooPanda) {
                    const int dxLP = x - 55;
                    const int dyLP = y - 96;
                    const int dxRP = x - 91;
                    const int dyRP = y - 96;
                    if (dxLP * dxLP + dyLP * dyLP <= 144 || dxRP * dxRP + dyRP * dyRP <= 144) {
                        c = earColor;
                    }
                }

                // CyberPup Visor across face: x in 44..102, y in 88..106
                if (species == PetSpeciesType::CyberPup && x >= 46 && x <= 100 && y >= 88 && y <= 106) {
                    c = (x == 46 || x == 100 || y == 88 || y == 106) ? earColor : innerEarColor;
                }

                // Rosy Cheek Blush at (44, 108) and (102, 108), radius 7
                const int dxLB = x - 44;
                const int dyLB = y - 108;
                const int dxRB = x - 102;
                const int dyRB = y - 108;
                if (dxLB * dxLB + dyLB * dyLB <= 49 || dxRB * dxRB + dyRB * dyRB <= 49) {
                    c = blushColor;
                }

                // Big Sparkle Anime Eyes: Left (55, 96), Right (91, 96), radius rx=8, ry=11
                const int dxLEye = x - 55;
                const int dyLEye = y - 96;
                const int dxREye = x - 91;
                const int dyREye = y - 96;
                if ((dxLEye * dxLEye * 100) / 64 + (dyLEye * dyLEye * 100) / 121 <= 100) {
                    c = eyeColor;
                    // Pupil depth
                    if (dxLEye * dxLEye + dyLEye * dyLEye <= 16) c = eyePupil;
                    // Primary specular glint at (53, 93)
                    if ((x == 53 || x == 54) && (y == 93 || y == 94)) c = 0xFFFF;
                    // Micro sparkle dot at (57, 98)
                    if (x == 57 && y == 98) c = 0xFFFF;
                }
                if ((dxREye * dxREye * 100) / 64 + (dyREye * dyREye * 100) / 121 <= 100) {
                    c = eyeColor;
                    // Pupil depth
                    if (dxREye * dxREye + dyREye * dyREye <= 16) c = eyePupil;
                    // Primary specular glint at (89, 93)
                    if ((x == 89 || x == 90) && (y == 93 || y == 94)) c = 0xFFFF;
                    // Micro sparkle dot at (93, 98)
                    if (x == 93 && y == 98) c = 0xFFFF;
                }

                // Cute Snout / Nose / Beak at (73, 106)
                const int dxN = x - 73;
                const int dyN = y - 106;
                if (species == PetSpeciesType::PhoenixChick || species == PetSpeciesType::StarlightOwl) {
                    // Golden beak
                    if (std::abs(dxN) <= (dyN + 2) && dyN >= -2 && dyN <= 6) c = accentGold;
                } else {
                    if (dxN * dxN + dyN * dyN <= 6) {
                        c = (species == PetSpeciesType::CyberPup) ? eyeColor : 0x18C3;
                    }
                }
            }

            pixels[idx] = static_cast<uint8_t>(c & 0xFF);
            pixels[idx + 1] = static_cast<uint8_t>((c >> 8) & 0xFF);
            pixels[idx + 2] = alpha;
            idx += 3;
        }
    }
}

/**
 * Backward compatibility stub for RGB565 callers.
 */
inline void fillSynthRgb565(uint8_t* pixels, size_t byteCount, uint16_t baseColor, uint8_t seed,
                            const char* url = nullptr) {
    // If caller provided RGB565A8 buffer size, fill full 3bpp
    if (byteCount >= static_cast<size_t>(kSynthEvoW) * static_cast<size_t>(kSynthEvoH) * 3u) {
        fillSynthRgb565A8(pixels, byteCount, baseColor, seed, url);
        return;
    }
    // Otherwise fallback to 2bpp without crashing
    for (size_t i = 0; i + 1 < byteCount; i += 2) {
        pixels[i] = static_cast<uint8_t>(baseColor & 0xFF);
        pixels[i + 1] = static_cast<uint8_t>((baseColor >> 8) & 0xFF);
    }
}

/**
 * EvolutionFetchFn-compatible synthetic downloader.
 * Returns 146×220 RGB565A8 transparent 2.5D character plate.
 */
inline bool syntheticEvolutionFetch(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                                    void* /*ctx*/) {
    outLen = 0;
    if (!url || !out) return false;
    if (std::strncmp(url, "http://", 7) != 0 && std::strncmp(url, "https://", 8) != 0) {
        return false;
    }

    constexpr size_t payload =
        static_cast<size_t>(kSynthEvoW) * static_cast<size_t>(kSynthEvoH) * 3u;
    constexpr size_t total = tappyheroes::domain::kThimg1HeaderSize + payload;
    if (outCap < total) return false;

    // Render directly into caller buffer past 14-byte header (zero stack allocation).
    uint8_t* pixelBuf = out + tappyheroes::domain::kThimg1HeaderSize;
    const uint16_t color = synthColorForUrl(url);
    uint8_t seed = 0;
    for (const char* p = url; *p; ++p) seed = static_cast<uint8_t>(seed * 33 + *p);
    fillSynthRgb565A8(pixelBuf, payload, color, seed, url);

    // Encode THIMG1 header in place
    std::memcpy(out, tappyheroes::domain::kThimg1Magic, 4);
    out[4] = static_cast<uint8_t>(kSynthEvoW & 0xFF);
    out[5] = static_cast<uint8_t>((kSynthEvoW >> 8) & 0xFF);
    out[6] = static_cast<uint8_t>(kSynthEvoH & 0xFF);
    out[7] = static_cast<uint8_t>((kSynthEvoH >> 8) & 0xFF);
    out[8] = 1; // RGB565A8 (with 100% transparent background)
    out[9] = 0;
    const uint32_t crc = tappyheroes::domain::thimg1Crc32(pixelBuf, payload);
    out[10] = static_cast<uint8_t>(crc & 0xFF);
    out[11] = static_cast<uint8_t>((crc >> 8) & 0xFF);
    out[12] = static_cast<uint8_t>((crc >> 16) & 0xFF);
    out[13] = static_cast<uint8_t>((crc >> 24) & 0xFF);
    outLen = total;
    return true;
}

} // namespace tappyheroes::adapters
