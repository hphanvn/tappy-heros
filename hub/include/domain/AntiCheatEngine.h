// =============================================================================
// Tappy Heroes — Domain: Anti-Cheat Cooldown Engine
// Enforces local hardware-level action locks (e.g. 12h tooth brushing cooldown)
// =============================================================================
#pragma once

#include "HeroEntities.h"
#include <cstdint>
#include <cstddef>

namespace tappyheroes::domain {

class AntiCheatEngine {
public:
    static constexpr size_t MAX_TRACKED_HABITS = 32;

    struct CooldownEntry {
        uint16_t habitId;
        uint32_t lastCompletionEpoch;
    };

    AntiCheatEngine() : m_count(0) {
        for (size_t i = 0; i < MAX_TRACKED_HABITS; ++i) {
            m_entries[i] = {0, 0};
        }
    }

    /// Checks whether performing this habit is permitted given current epoch time
    bool isActionAllowed(uint16_t habitId, uint32_t currentEpoch, uint32_t requiredCooldownSec) const {
        for (size_t i = 0; i < m_count; ++i) {
            if (m_entries[i].habitId == habitId) {
                // Check if cooldown period has elapsed
                if (currentEpoch >= m_entries[i].lastCompletionEpoch) {
                    uint32_t elapsed = currentEpoch - m_entries[i].lastCompletionEpoch;
                    return elapsed >= requiredCooldownSec;
                }
                // Clock skew protection: if currentEpoch is somehow older, allow or block? Block to be safe.
                return false;
            }
        }
        return true; // No prior completion on record
    }

    /// Calculates remaining cooldown seconds (returns 0 if allowed)
    uint32_t getRemainingCooldown(uint16_t habitId, uint32_t currentEpoch, uint32_t requiredCooldownSec) const {
        for (size_t i = 0; i < m_count; ++i) {
            if (m_entries[i].habitId == habitId) {
                if (currentEpoch >= m_entries[i].lastCompletionEpoch) {
                    uint32_t elapsed = currentEpoch - m_entries[i].lastCompletionEpoch;
                    if (elapsed < requiredCooldownSec) {
                        return requiredCooldownSec - elapsed;
                    }
                } else {
                    return requiredCooldownSec;
                }
                return 0;
            }
        }
        return 0;
    }

    /// Records that the habit was performed at the specified epoch
    void recordAction(uint16_t habitId, uint32_t currentEpoch) {
        for (size_t i = 0; i < m_count; ++i) {
            if (m_entries[i].habitId == habitId) {
                m_entries[i].lastCompletionEpoch = currentEpoch;
                return;
            }
        }
        if (m_count < MAX_TRACKED_HABITS) {
            m_entries[m_count++] = {habitId, currentEpoch};
        }
    }

    /// Clears all stored cooldowns (for test resets or new day initialization)
    void reset() {
        m_count = 0;
    }

    size_t getTrackedCount() const {
        return m_count;
    }

private:
    CooldownEntry m_entries[MAX_TRACKED_HABITS];
    size_t m_count;
};

} // namespace tappyheroes::domain

