// =============================================================================
// Tappy Heroes — Domain: Hero Definition & Animation Descriptors
// =============================================================================
#pragma once

#include <cstdint>
#include <cstddef>

namespace tappyheroes::domain {

struct HeroDefinition {
    uint16_t id;                       // Unique Hero ID (e.g. 101)
    const char* slug;                 // URL/filesystem-safe identifier ("dragon")
    const char* name;                 // Display name ("Ignis the Baby Dragon")
    const char* defaultTitle;         // RPG Class / Role ("DRAGON PALADIN")
    uint32_t themeColorHex;           // Primary character color (e.g. 0xF59E0B)
    uint32_t badgeGlowHex;            // Secondary accent / glow color (e.g. 0x10B981)

    // Visual Asset Descriptors (LVGL lv_img_dsc_t pointers, stored as const void*)
    const void* standbyImg;           // Pointer to standby lv_img_dsc_t (stage 1 / default)
    /// Stage 1..5 standby art. PLACEHOLDER: all may equal standbyImg until real PNGs import.
    /// Convention: media/characters/<slug>/hero-<slug>-stage{N}.png → import_hero.py
    const void* stageStandbyImgs[5];
    const void* avatarImg;            // Optional dashboard avatar icon
    // Legacy fire celebrationFrames / animConfig removed — Evolution Geared + WAV owns celebration.
};

inline const void* standbyImgForStage(const HeroDefinition& def, uint8_t stage) {
    if (stage >= 1 && stage <= 5 && def.stageStandbyImgs[stage - 1]) {
        return def.stageStandbyImgs[stage - 1];
    }
    return def.standbyImg;
}

} // namespace tappyheroes::domain

