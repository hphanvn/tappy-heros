// =============================================================================
// Tappy Heroes — Domain: Core Entities & Enums (Pure C++17, Zero Framework Deps)
// =============================================================================
#pragma once

#include <cstdint>
#include <cstddef>
#include <cstring>

namespace tappyheroes::domain {

enum class HabitCategory : uint8_t {
    HYGIENE = 0,        // Teeth brushing, hand washing, bathing
    NUTRITION = 1,      // Water intake, vegetable consumption
    RESPONSIBILITY = 2, // Bed making, toy cleanup, pet care
    ACADEMIC = 3,       // Reading, homework, instrument practice
    CUSTOM = 4
};

enum class TaskStatus : uint8_t {
    PENDING = 0,
    COMPLETED_LOCAL = 1,
    AUDIT_PENDING = 2,
    APPROVED_FINAL = 3,
    REVOKED = 4
};

struct HabitDefinition {
    uint16_t habitId;
    HabitCategory category;
    char name[32];
    uint32_t basePoints;
    uint32_t cooldownSeconds; // Anti-cheat lockout window (e.g. 43200s = 12h)
};

struct CompletedTaskRecord {
    uint32_t recordId;
    uint16_t habitId; // legacy numeric id; prefer questId when set
    uint32_t completionEpoch;
    uint32_t earnedPoints;
    TaskStatus status;
    uint8_t syncedWithCloud;
    char childId[40]; // UUID string (e.g. "4a7b3c21-0011-2233-4455-66778899aabb")
    char nfcUid[16];  // 14-char uppercase hex (e.g. "04A1B2C3D4E5F6")
    /// UUID quest id from HOUSEHOLD_STATE_SYNC (empty = legacy habitId-only record).
    char questId[40];
    /// "completed" | "timeout" | …
    char outcome[16];
};

struct HeroProfile {
    uint16_t heroId;
    char name[32];
    uint8_t level;
    uint32_t currentXp;
    /// @deprecated Kid economy coins live in AppState.currentPoints — do not display this.
    uint32_t totalPoints;
    uint16_t activeCostumeId;
    uint8_t unlockedBadgeCount;
    bool isValid;

    static HeroProfile createDefault(uint16_t id, const char* defaultName) {
        HeroProfile p{};
        p.heroId = id;
        p.level = 1;
        p.currentXp = 0;
        p.totalPoints = 0;
        p.activeCostumeId = 0;
        p.unlockedBadgeCount = 0;
        p.isValid = true;
        if (defaultName) {
            strncpy(p.name, defaultName, sizeof(p.name) - 1);
            p.name[sizeof(p.name) - 1] = '\0';
        }
        return p;
    }
};

} // namespace tappyheroes::domain

