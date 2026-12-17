// =============================================================================
// Tappy Heroes — Domain: QuestInfo (Pure C++17)
// Named "Quest" (not "Task") to avoid confusion with FreeRTOS tasks.
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>
#include <cstdio>

#include "EvolutionSync.h"

namespace tappyheroes::domain {

static constexpr size_t kMaxQuestIdLen = 40;
static constexpr size_t kMaxQuestNameLen = 32;
static constexpr uint32_t kMilestoneStepPoints = 10000;
static constexpr uint32_t kMilestoneMaxPoints = 100000;

struct QuestInfo {
    char questId[kMaxQuestIdLen];
    char questName[kMaxQuestNameLen];
    uint32_t points;
    uint32_t startTime; // Unix epoch seconds (UTC)
    bool hasVoiceNote;
    bool isCompleted;
    char voiceNoteId[40];
    uint16_t estimateDurationMinutes; // parent estimate; countdown window on hub
    uint8_t repeatWeekdays; // bit0=Mon … bit6=Sun; 0 = one-shot
    /// Minutes to add to UTC to get parent-local wall time (PWA: -getTimezoneOffset()).
    int16_t tzOffsetMinutes;
    /// AI Hero Evolution meta from HOUSEHOLD_STATE_SYNC (URLs live in EvolutionAssetCache).
    EvolutionQuestMeta evolution;

    static QuestInfo makeEmpty() {
        QuestInfo q{};
        q.points = 0;
        q.startTime = 0;
        q.hasVoiceNote = false;
        q.isCompleted = false;
        q.estimateDurationMinutes = 15;
        q.repeatWeekdays = 0;
        q.tzOffsetMinutes = 0;
        q.evolution = EvolutionQuestMeta::makeEmpty();
        return q;
    }
};

inline uint32_t nextMilestoneThreshold(uint32_t currentPoints) {
    if (currentPoints >= kMilestoneMaxPoints) {
        return kMilestoneMaxPoints;
    }
    return ((currentPoints / kMilestoneStepPoints) + 1U) * kMilestoneStepPoints;
}

inline uint32_t pointsToNextMilestone(uint32_t currentPoints) {
    const uint32_t next = nextMilestoneThreshold(currentPoints);
    return (next > currentPoints) ? (next - currentPoints) : 0;
}

/// Fill amount inside the current 10k milestone window, 0..100.
/// For kid glass trails only — never render this integer on screen.
inline uint8_t milestoneWindowProgressPercent(uint32_t currentPoints) {
    if (currentPoints >= kMilestoneMaxPoints) {
        return 100;
    }
    const uint32_t within = currentPoints % kMilestoneStepPoints;
    return static_cast<uint8_t>((within * 100U) / kMilestoneStepPoints);
}

inline void formatQuestTimingLabel(char* out, size_t outLen, uint32_t nowEpoch, uint32_t startTime) {
    if (!out || outLen == 0) return;
    if (startTime == 0) {
        std::snprintf(out, outLen, "Whenever you're ready");
        return;
    }
    if (nowEpoch < startTime) {
        const uint32_t delta = startTime - nowEpoch;
        if (delta < 60) {
            std::snprintf(out, outLen, "Starts in %u sec", static_cast<unsigned>(delta));
        } else if (delta < 3600) {
            std::snprintf(out, outLen, "Starts in %u min", static_cast<unsigned>((delta + 59) / 60));
        } else {
            std::snprintf(out, outLen, "Starts in %u hr", static_cast<unsigned>((delta + 3599) / 3600));
        }
    } else {
        const uint32_t delta = nowEpoch - startTime;
        if (delta < 60) {
            std::snprintf(out, outLen, "Started %u sec ago", static_cast<unsigned>(delta));
        } else if (delta < 3600) {
            std::snprintf(out, outLen, "Started %u min ago", static_cast<unsigned>(delta / 60));
        } else {
            std::snprintf(out, outLen, "Started %u hr ago", static_cast<unsigned>(delta / 3600));
        }
    }
}

/// Local Power Ring remaining seconds from an arm timestamp (millis wrap-safe).
/// Used by Executing UI so the ring ticks without depending on Core 0→UI queue frames.
inline uint32_t remainingSecondsFromArm(uint32_t armedAtMs, uint32_t durationSec, uint32_t nowMs) {
    if (durationSec == 0) return 0;
    const uint32_t elapsedSec = (nowMs - armedAtMs) / 1000U;
    if (elapsedSec >= durationSec) return 0;
    return durationSec - elapsedSec;
}

/// Kid-friendly countdown for Hero Character / Standby ("Your next quest").
inline void formatKidFriendlyTimeUntil(char* out, size_t outLen, uint32_t nowEpoch, uint32_t startTime) {
    if (!out || outLen == 0) return;
    if (startTime == 0) {
        std::snprintf(out, outLen, "Ask a grown-up when");
        return;
    }
    if (nowEpoch >= startTime) {
        std::snprintf(out, outLen, "Ready now - go!");
        return;
    }
    const uint32_t delta = startTime - nowEpoch;
    if (delta < 60) {
        std::snprintf(out, outLen, "in just a moment!");
    } else if (delta < 120) {
        std::snprintf(out, outLen, "in 1 minute");
    } else if (delta < 3600) {
        std::snprintf(out, outLen, "in %u minutes", static_cast<unsigned>((delta + 59) / 60));
    } else if (delta < 7200) {
        std::snprintf(out, outLen, "in about 1 hour");
    } else {
        std::snprintf(out, outLen, "in %u hours", static_cast<unsigned>((delta + 3599) / 3600));
    }
}

/// Display buckets: scheduled incomplete → unscheduled incomplete → completed.
inline int questDashboardRank(const QuestInfo& q) {
    if (q.isCompleted) return 2;
    if (q.startTime == 0) return 1;
    return 0;
}

/// True if `a` should appear above `b` on the Dashboard (next quest first).
inline bool questSoonerForDashboard(const QuestInfo& a, const QuestInfo& b) {
    const int ra = questDashboardRank(a);
    const int rb = questDashboardRank(b);
    if (ra != rb) return ra < rb;
    if (ra == 0 && a.startTime != b.startTime) return a.startTime < b.startTime;
    return false;
}

/// Stable sort of quest indices for Dashboard rows (soonest incomplete on top).
/// Writes up to `outCap` indices into `outIndices`. Returns count written.
inline uint8_t orderQuestsForDashboard(const QuestInfo* quests, uint8_t count,
                                       uint8_t* outIndices, uint8_t outCap) {
    if (!quests || !outIndices || outCap == 0 || count == 0) return 0;
    // Pending-only dashboard: completed quests stay in state (sync can still update them)
    // but are not shown on the hub UI.
    uint8_t pending[32];
    uint8_t pendingCount = 0;
    const uint8_t total = (count < 32) ? count : 32;
    for (uint8_t i = 0; i < total; ++i) {
        if (quests[i].isCompleted) continue;
        if (quests[i].questName[0] == '\0') continue;
        pending[pendingCount++] = i;
    }
    for (uint8_t i = 1; i < pendingCount; ++i) {
        const uint8_t key = pending[i];
        int j = static_cast<int>(i) - 1;
        while (j >= 0 && questSoonerForDashboard(quests[key], quests[pending[j]])) {
            pending[j + 1] = pending[j];
            --j;
        }
        pending[j + 1] = key;
    }
    const uint8_t n = (pendingCount < outCap) ? pendingCount : outCap;
    for (uint8_t i = 0; i < n; ++i) outIndices[i] = pending[i];
    return n;
}

/// First incomplete quest in dashboard order (the "next" quest), or nullptr.
inline const QuestInfo* findNextQuest(const QuestInfo* quests, uint8_t count) {
    if (!quests || count == 0) return nullptr;
    uint8_t order[32];
    const uint8_t n = orderQuestsForDashboard(quests, count, order, 32);
    for (uint8_t i = 0; i < n; ++i) {
        const QuestInfo& q = quests[order[i]];
        if (!q.isCompleted && q.questName[0] != '\0') return &q;
    }
    return nullptr;
}


/// 0=Mon … 6=Sun from a civil day count (Unix-day style). Matches PWA repeat_weekdays bits.
inline int weekdayMon0FromEpoch(uint32_t epochSec) {
    const uint32_t days = epochSec / 86400U;
    const int jsDay = static_cast<int>((days + 4U) % 7U); // 1970-01-01 Thursday; Sun=0
    return (jsDay + 6) % 7;
}

/// Local weekday for an instant given PWA tz_offset_minutes (east of UTC).
inline int weekdayMon0FromLocal(uint32_t utcEpochSec, int16_t tzOffsetMinutes) {
    const int64_t local = static_cast<int64_t>(utcEpochSec) +
                          static_cast<int64_t>(tzOffsetMinutes) * 60;
    // Floor-divide toward -inf so pre-epoch offsets still map correctly.
    int64_t day = local / 86400;
    if (local < 0 && (local % 86400) != 0) --day;
    // 1970-01-01 Thursday = JS day 4.
    const int js = static_cast<int>(((day + 4) % 7 + 7) % 7);
    return (js + 6) % 7;
}

/// Advance startTime to the next matching local weekday (same UTC clock), ≥1 day ahead.
inline uint32_t nextRepeatStartEpoch(uint32_t fromStartEpoch, uint8_t mask,
                                     int16_t tzOffsetMinutes = 0) {
    if (mask == 0) return 0;
    uint32_t t = fromStartEpoch + 86400U;
    for (int i = 0; i < 8; ++i) {
        const int day = weekdayMon0FromLocal(t, tzOffsetMinutes);
        if (mask & (1u << day)) return t;
        t += 86400U;
    }
    return fromStartEpoch + 7U * 86400U;
}

/// DST-safe repeat roll: keep the local wall-clock time of day and advance by local
/// calendar days to the next matching weekday. `fromTzOffsetMinutes` is the offset the
/// current start was scheduled under; `toTzOffsetMinutes` the offset to schedule the next
/// occurrence under (latest synced household offset). The app's own next start_time on
/// sync stays authoritative over this local estimate.
inline uint32_t nextRepeatStartEpochLocalDay(uint32_t fromStartEpoch, uint8_t mask,
                                             int16_t fromTzOffsetMinutes,
                                             int16_t toTzOffsetMinutes) {
    if (mask == 0) return 0;
    const int64_t local = static_cast<int64_t>(fromStartEpoch) +
                          static_cast<int64_t>(fromTzOffsetMinutes) * 60;
    int64_t day = local / 86400;
    if (local < 0 && (local % 86400) != 0) --day;
    const int64_t timeOfDay = local - day * 86400;
    for (int k = 1; k <= 7; ++k) {
        const int64_t d = day + k;
        const int js = static_cast<int>(((d + 4) % 7 + 7) % 7);
        const int mon0 = (js + 6) % 7;
        if (!(mask & (1u << mon0))) continue;
        const int64_t utc = d * 86400 + timeOfDay - static_cast<int64_t>(toTzOffsetMinutes) * 60;
        if (utc <= static_cast<int64_t>(fromStartEpoch) || utc > 0xFFFFFFFFll) break;
        return static_cast<uint32_t>(utc);
    }
    return nextRepeatStartEpoch(fromStartEpoch, mask, fromTzOffsetMinutes);
}

} // namespace tappyheroes::domain
