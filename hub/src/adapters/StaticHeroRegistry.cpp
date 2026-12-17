// =============================================================================
// Tappy Heroes — Adapter: StaticHeroRegistry Implementation
// Stock Nest buddies: gender × look × age. AI Evolution owns 2.5D pet plates.
// =============================================================================

#include "adapters/StaticHeroRegistry.h"
#include "assets/nest_buddy_assets.h"
#include <Arduino.h>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters {

namespace {

void fillSingleFrame(domain::HeroDefinition& def, const void* img) {
    def.standbyImg = img;
    for (uint8_t i = 0; i < 5; ++i) {
        def.stageStandbyImgs[i] = img;
    }
    def.avatarImg = nullptr;
}

domain::HeroDefinition makeBuddy(uint16_t id, const char* slug, const char* name,
                                 uint32_t theme, uint32_t glow, const void* img) {
    domain::HeroDefinition def{};
    def.id = id;
    def.slug = slug;
    def.name = name;
    def.defaultTitle = "LITTLE HERO";
    def.themeColorHex = theme;
    def.badgeGlowHex = glow;
    fillSingleFrame(def, img);
    return def;
}

bool endsWith(const char* s, const char* suffix) {
    const size_t n = std::strlen(s);
    const size_t m = std::strlen(suffix);
    return n >= m && std::strcmp(s + (n - m), suffix) == 0;
}

/**
 * Map a diverse-look early/preteen slug to the hub-embedded primary frame
 * (flash budget keeps non-fair looks at primary age only).
 * boy_black_early → boy_black_primary
 */
bool toPrimaryLookSlug(const char* slug, char* out, size_t outLen) {
    static const char* kLooks[] = {
        "se_asian", "east_asian", "south_asian", "black", "latine", "mena",
    };
    for (const char* look : kLooks) {
        char early[48];
        char preteen[48];
        char primary[48];
        std::snprintf(early, sizeof(early), "_%s_early", look);
        std::snprintf(preteen, sizeof(preteen), "_%s_preteen", look);
        std::snprintf(primary, sizeof(primary), "_%s_primary", look);
        if (endsWith(slug, early) || endsWith(slug, preteen)) {
            // Rebuild: gender + _look_primary
            const char* us = std::strchr(slug, '_');
            if (!us) return false;
            const size_t genderLen = static_cast<size_t>(us - slug);
            if (genderLen == 0 || genderLen + std::strlen(primary) + 1 > outLen) return false;
            std::memcpy(out, slug, genderLen);
            std::snprintf(out + genderLen, outLen - genderLen, "%s", primary);
            return true;
        }
    }
    return false;
}

/** Strip look segment: boy_black_primary → boy_primary (fair fallback). */
bool toFairSlug(const char* slug, char* out, size_t outLen) {
    static const char* kAges[] = {"early", "primary", "preteen"};
    for (const char* age : kAges) {
        char suffix[32];
        std::snprintf(suffix, sizeof(suffix), "_%s", age);
        if (!endsWith(slug, suffix)) continue;
        const char* us = std::strchr(slug, '_');
        if (!us) return false;
        const size_t genderLen = static_cast<size_t>(us - slug);
        if (genderLen == 0 || genderLen + std::strlen(suffix) + 1 > outLen) return false;
        // Only rewrite when there is a look segment (gender_look_age).
        const char* second = std::strchr(us + 1, '_');
        if (!second) return false;  // already fair: gender_age
        std::memcpy(out, slug, genderLen);
        std::snprintf(out + genderLen, outLen - genderLen, "%s", suffix);
        return true;
    }
    return false;
}

} // namespace

StaticHeroRegistry::StaticHeroRegistry()
    : m_activeHeroId(202)
{
}

StaticHeroRegistry& StaticHeroRegistry::instance() {
    static StaticHeroRegistry s_instance;
    return s_instance;
}

bool StaticHeroRegistry::initialize() {
    m_heroes.clear();

    // Fair (legacy slugs) — all ages.
    m_heroes.push_back(makeBuddy(201, "boy_early", "Nest Buddy Boy", 0x38BDF8, 0x34D399,
                                 &img_hero_boy_early));
    m_heroes.push_back(makeBuddy(202, "boy_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_primary));
    m_heroes.push_back(makeBuddy(203, "boy_preteen", "Nest Buddy Boy", 0x0284C7, 0x34D399,
                                 &img_hero_boy_preteen));
    m_heroes.push_back(makeBuddy(211, "girl_early", "Nest Buddy Girl", 0xFB7185, 0xFBBF24,
                                 &img_hero_girl_early));
    m_heroes.push_back(makeBuddy(212, "girl_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_primary));
    m_heroes.push_back(makeBuddy(213, "girl_preteen", "Nest Buddy Girl", 0xE11D48, 0xFBBF24,
                                 &img_hero_girl_preteen));

    // Inclusive looks — primary age frames (early/preteen resolve via fallback).
    // IDs match scripts/generate_nest_buddy_assets.py (_buddy_id).
    m_heroes.push_back(makeBuddy(231, "boy_se_asian_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_se_asian_primary));
    m_heroes.push_back(makeBuddy(234, "girl_se_asian_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_se_asian_primary));
    m_heroes.push_back(makeBuddy(241, "boy_east_asian_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_east_asian_primary));
    m_heroes.push_back(makeBuddy(244, "girl_east_asian_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_east_asian_primary));
    m_heroes.push_back(makeBuddy(251, "boy_south_asian_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_south_asian_primary));
    m_heroes.push_back(makeBuddy(254, "girl_south_asian_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_south_asian_primary));
    m_heroes.push_back(makeBuddy(261, "boy_black_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_black_primary));
    m_heroes.push_back(makeBuddy(264, "girl_black_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_black_primary));
    m_heroes.push_back(makeBuddy(271, "boy_latine_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_latine_primary));
    m_heroes.push_back(makeBuddy(274, "girl_latine_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_latine_primary));
    m_heroes.push_back(makeBuddy(281, "boy_mena_primary", "Nest Buddy Boy", 0x0EA5E9, 0x34D399,
                                 &img_hero_boy_mena_primary));
    m_heroes.push_back(makeBuddy(284, "girl_mena_primary", "Nest Buddy Girl", 0xF43F5E, 0xFBBF24,
                                 &img_hero_girl_mena_primary));

    m_activeHeroId = 202;

    TH_LOGF("[HeroCatalog] Initialized %u nest buddies (default boy_primary)\n",
            static_cast<unsigned>(m_heroes.size()));
    return true;
}

const domain::HeroDefinition* StaticHeroRegistry::getHeroById(uint16_t id) const {
    for (const auto& hero : m_heroes) {
        if (hero.id == id) {
            return &hero;
        }
    }
    return nullptr;
}

const domain::HeroDefinition* StaticHeroRegistry::getHeroBySlug(const char* slug) const {
    if (!slug) return nullptr;
    // Legacy creature / dragon → boy_primary.
    if (std::strcmp(slug, "unicorn") == 0 || std::strcmp(slug, "kitsune") == 0 ||
        std::strcmp(slug, "phoenix") == 0 || std::strcmp(slug, "griffin") == 0 ||
        std::strcmp(slug, "dragon") == 0) {
        slug = "boy_primary";
    }

    auto findExact = [this](const char* key) -> const domain::HeroDefinition* {
        for (const auto& hero : m_heroes) {
            if (std::strcmp(hero.slug, key) == 0) {
                return &hero;
            }
        }
        return nullptr;
    };

    if (const auto* hit = findExact(slug)) {
        return hit;
    }

    char buf[64];
    if (toPrimaryLookSlug(slug, buf, sizeof(buf))) {
        if (const auto* hit = findExact(buf)) {
            return hit;
        }
        slug = buf;
    }
    if (toFairSlug(slug, buf, sizeof(buf))) {
        if (const auto* hit = findExact(buf)) {
            return hit;
        }
    }
    return nullptr;
}

const domain::HeroDefinition* StaticHeroRegistry::getHeroByIndex(size_t index) const {
    if (index < m_heroes.size()) {
        return &m_heroes[index];
    }
    return nullptr;
}

size_t StaticHeroRegistry::getHeroCount() const {
    return m_heroes.size();
}

const domain::HeroDefinition* StaticHeroRegistry::getActiveHero() const {
    const auto* hero = getHeroById(m_activeHeroId);
    if (!hero && !m_heroes.empty()) {
        return &m_heroes[0];
    }
    return hero;
}

bool StaticHeroRegistry::setActiveHero(uint16_t id) {
    if (getHeroById(id) != nullptr) {
        m_activeHeroId = id;
        TH_LOGF("[HeroCatalog] Active hero switched to ID: %u\n", id);
        return true;
    }
    TH_LOGF("[HeroCatalog] ERROR: Cannot switch to unknown hero ID: %u\n", id);
    return false;
}

bool StaticHeroRegistry::registerHero(const domain::HeroDefinition& hero) {
    for (auto& existing : m_heroes) {
        if (existing.id == hero.id) {
            existing = hero;
            TH_LOGF("[HeroCatalog] Updated hero ID %u: %s\n", hero.id, hero.name);
            return true;
        }
    }
    m_heroes.push_back(hero);
    TH_LOGF("[HeroCatalog] Registered new hero ID %u: %s\n", hero.id, hero.name);
    return true;
}

} // namespace tappyheroes::adapters

