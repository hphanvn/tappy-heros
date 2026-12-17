// =============================================================================
// Tappy Heroes — Domain: Hero progression (buddy art stages + weekend boss helpers)
// Keep thresholds in sync with app/src/domain/entities/HeroProgression.ts
// =============================================================================
#pragma once

#include <cstdint>

namespace tappyheroes::domain {

static constexpr uint8_t kHeroStageCount = 5;
static constexpr uint32_t kHeroStageThresholds[kHeroStageCount] = {
    0u, 2000u, 10000u, 30000u, 60000u
};

static constexpr uint8_t kMaxInventoryItems = 8;
static constexpr uint8_t kMaxCosmeticIdLen = 24;
static constexpr uint8_t kMaxBossIdLen = 40;
static constexpr uint8_t kMaxBossNameLen = 32;
static constexpr uint8_t kMaxBossEpisodeLen = 48;

inline uint8_t heroStageFromPoints(uint32_t points) {
    uint8_t stage = 1;
    for (int i = static_cast<int>(kHeroStageCount) - 1; i >= 0; --i) {
        if (points >= kHeroStageThresholds[i]) {
            stage = static_cast<uint8_t>(i + 1);
            break;
        }
    }
    return stage;
}

/** Clamp raw stage to 1..5 (invalid / 0 → 1). */
inline uint8_t clampHeroStage(uint8_t stage) {
    return (stage >= 1 && stage <= kHeroStageCount) ? stage : 1;
}

/**
 * Points are the stage floor. A stale synced hero_stage must never hide an
 * evolution the kid already earned (common race while weekend_boss syncs).
 */
inline uint8_t effectiveHeroStage(uint8_t heroStage, uint32_t currentPoints) {
    const uint8_t derived = heroStageFromPoints(currentPoints);
    if (heroStage >= 1 && heroStage <= kHeroStageCount && heroStage > derived) {
        return heroStage;
    }
    return derived;
}

inline const char* stageTitle(uint8_t stage) {
    switch (stage) {
        case 1: return "Hatchling";
        case 2: return "Sparks";
        case 3: return "Ember";
        case 4: return "Flame";
        case 5: return "Majestic";
        default: return "Hatchling";
    }
}

struct WeekendBossState {
    char id[kMaxBossIdLen];
    char name[kMaxBossNameLen];
    char episodeTitle[kMaxBossEpisodeLen];
    uint32_t hp;
    uint32_t hpMax;
    bool comboActive;
    bool active;
    bool defeated;

    static WeekendBossState makeEmpty() {
        WeekendBossState b{};
        b.hp = 0;
        b.hpMax = 5000;
        b.comboActive = false;
        b.active = false;
        b.defeated = false;
        return b;
    }
};

} // namespace tappyheroes::domain
