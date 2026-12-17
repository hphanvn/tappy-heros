// =============================================================================
// Tappy Heroes — Domain: Point & Leveling Ledger
// RPG XP helpers for HeroProfile + shared kid-economy constants/normalize.
// Kid-facing balances live ONLY in AppState.currentPoints (hub) and PWA PointLedger.
// HeroProfile.totalPoints is deprecated for kid UI — do not display it as coins.
// =============================================================================
#pragma once

#include "HeroEntities.h"
#include <cstdint>
#include <algorithm>

namespace tappyheroes::domain {

class PointLedger {
public:
    static constexpr uint32_t XP_PER_LEVEL_BASE = 100;
    static constexpr uint32_t TOTAL_HOUSEHOLD_ECONOMY = 100000;

    /// Calculates required XP to advance from currentLevel to currentLevel + 1
    static uint32_t xpRequiredForLevel(uint8_t currentLevel) {
        if (currentLevel == 0) return XP_PER_LEVEL_BASE;
        return static_cast<uint32_t>(currentLevel) * XP_PER_LEVEL_BASE;
    }

    /// Kid-facing balance for sync/UI: clamp to [0, 100000); ceiling → 0 (cycle settle display).
    static uint32_t normalizeChildEconomyPoints(uint32_t points) {
        if (points >= TOTAL_HOUSEHOLD_ECONOMY) return 0;
        return points;
    }

    /// Awards RPG XP / level-ups only. Does NOT touch totalPoints (kid economy SOT is AppState).
    /// Returns true if a level-up occurred (celebration cue).
    static bool awardXp(HeroProfile& hero, uint32_t points) {
        if (!hero.isValid || points == 0) return false;

        hero.currentXp += points;

        bool leveledUp = false;
        while (true) {
            uint32_t needed = xpRequiredForLevel(hero.level);
            if (hero.currentXp >= needed) {
                hero.currentXp -= needed;
                hero.level++;
                leveledUp = true;
            } else {
                break;
            }
        }
        return leveledUp;
    }

    /// @deprecated Prefer awardXp — kept for native unit tests of the XP curve.
    /// Still does not mutate totalPoints (kid coins are AppState-only).
    static bool awardPoints(HeroProfile& hero, uint32_t points) {
        return awardXp(hero, points);
    }

    /// Trim RPG XP after an audit (does not touch AppState kid balances).
    static void revokeXp(HeroProfile& hero, uint32_t pointsToDeduct) {
        if (!hero.isValid) return;
        if (hero.currentXp >= pointsToDeduct) {
            hero.currentXp -= pointsToDeduct;
        } else {
            hero.currentXp = 0;
        }
    }

    /// @deprecated Prefer revokeXp / AppState.setChildCurrentPoints.
    static void revokePoints(HeroProfile& hero, uint32_t pointsToDeduct) {
        revokeXp(hero, pointsToDeduct);
        // Legacy: also trim deprecated totalPoints so old NVS values decay safely.
        if (hero.totalPoints >= pointsToDeduct) {
            hero.totalPoints -= pointsToDeduct;
        } else {
            hero.totalPoints = 0;
        }
        hero.totalPoints = normalizeChildEconomyPoints(hero.totalPoints);
    }

    /// @deprecated Kid economy uses AppState.setChildCurrentPoints. Trims deprecated totalPoints only.
    static void setAuthoritativeBalance(HeroProfile& hero, uint32_t childBalance, uint32_t cycleIndex = 1) {
        if (!hero.isValid) return;
        (void)cycleIndex;
        hero.totalPoints = normalizeChildEconomyPoints(childBalance);
        uint32_t needed = xpRequiredForLevel(hero.level);
        if (hero.currentXp >= needed) {
            hero.currentXp = needed - 1;
        }
    }
};

} // namespace tappyheroes::domain
