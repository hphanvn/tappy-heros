// =============================================================================
// Tappy Heroes — Application: QuestScheduler
// Compares RTC/NTP epoch against quest startTime. Same-second conflicts resolve
// by lexicographically smaller childId first; others queue behind.
//
// Stack discipline: runs on FreeRTOS t_quest_sched (~12KB). Never allocate
// ChildProfile[N] or due[kMaxChildren * kMaxQuestsPerChild] on the stack —
// that overflows the canary (see mqtt-defer era crash follow-up).
// =============================================================================
#pragma once

#include "AppState.h"
#include "domain/ChildProfile.h"
#include "domain/QuestInfo.h"
#include <cstdlib>
#include <cstring>

namespace tappyheroes::app {

struct DueQuestCandidate {
    char childId[domain::kMaxChildIdLen]{};
    char questId[domain::kMaxQuestIdLen]{};
    uint32_t startTime = 0;
    bool hasVoiceNote = false;
};

class QuestScheduler {
public:
    /// Enqueues due quests and optionally returns the first activation to fire.
    static bool collectDueQuests(AppState& state, uint32_t nowEpoch,
                                 DueQuestCandidate* outFirst, bool* outHasFirst) {
        if (outHasFirst) *outHasFirst = false;
        if (!state.isBootGateOpen() || nowEpoch == 0) return false;

        // Only keep what we can activate + enqueue (pending queue depth + 1).
        constexpr size_t kCap = AppState::kMaxPendingActivations + 1;
        DueQuestCandidate due[kCap]{};
        size_t dueCount = 0;

        // ChildProfile is ~1.6KB — heap scratch, never stack, for Core 0 sched task.
        auto* child = static_cast<domain::ChildProfile*>(
            std::malloc(sizeof(domain::ChildProfile)));
        if (!child) return false;

        const size_t childCount = state.childCount();
        for (size_t ci = 0; ci < childCount; ++ci) {
            if (!state.getChildByIndex(ci, *child)) continue;
            for (uint8_t qi = 0; qi < child->questCount; ++qi) {
                const domain::QuestInfo& q = child->quests[qi];
                if (q.isCompleted || q.startTime == 0 || q.startTime > nowEpoch) continue;

                // Skip recently timed-out occurrences (miss overlay / stale sync revive).
                if (state.isTimedOutOccurrenceSuppressed(q.questId, q.startTime, nowEpoch)) {
                    continue;
                }

                // Skip anyone already covered by an active Executing slot (cohort or legacy).
                if (state.isDueCoveredByActive(child->childId, q.questId, q.startTime)) {
                    continue;
                }

                DueQuestCandidate c{};
                std::strncpy(c.childId, child->childId, sizeof(c.childId) - 1);
                c.childId[sizeof(c.childId) - 1] = '\0';
                std::strncpy(c.questId, q.questId, sizeof(c.questId) - 1);
                c.questId[sizeof(c.questId) - 1] = '\0';
                c.startTime = q.startTime;
                c.hasVoiceNote = q.hasVoiceNote;
                insertSortedCapped(due, dueCount, kCap, c);
            }
        }
        std::free(child);

        if (dueCount == 0) return false;

        // Glass already has at least one Executing window — queue the rest as pending
        // (coordinator may promote into free slots up to kMaxActiveQuests).
        if (state.activeQuestCount() > 0) {
            for (size_t i = 0; i < dueCount; ++i) {
                enqueuePending(state, due[i]);
            }
            return false;
        }

        if (outFirst && outHasFirst) {
            *outFirst = due[0];
            *outHasFirst = true;
        }
        for (size_t i = 1; i < dueCount; ++i) {
            // Same quest id + start time as the first = shared Executing cohort — no pending hop.
            if (std::strcmp(due[i].questId, due[0].questId) == 0 &&
                due[i].startTime == due[0].startTime) {
                continue;
            }
            enqueuePending(state, due[i]);
        }
        return true;
    }

private:
    static bool betterThan(const DueQuestCandidate& a, const DueQuestCandidate& b) {
        if (a.startTime != b.startTime) return a.startTime < b.startTime;
        return std::strcmp(a.childId, b.childId) < 0;
    }

    /// Keep due[] sorted ascending by (startTime, childId); drop worst when full.
    static void insertSortedCapped(DueQuestCandidate* due, size_t& dueCount,
                                   size_t cap, const DueQuestCandidate& c) {
        if (dueCount < cap) {
            size_t i = dueCount++;
            while (i > 0 && betterThan(c, due[i - 1])) {
                due[i] = due[i - 1];
                --i;
            }
            due[i] = c;
            return;
        }
        // Full: ignore if worse/equal than current worst.
        if (!betterThan(c, due[cap - 1])) return;
        size_t i = cap - 1;
        while (i > 0 && betterThan(c, due[i - 1])) {
            due[i] = due[i - 1];
            --i;
        }
        due[i] = c;
    }

    static void enqueuePending(AppState& state, const DueQuestCandidate& c) {
        PendingQuestActivation pend{};
        std::strncpy(pend.childId, c.childId, sizeof(pend.childId) - 1);
        std::strncpy(pend.questId, c.questId, sizeof(pend.questId) - 1);
        pend.startTime = c.startTime;
        state.enqueuePendingActivation(pend);
    }
};

} // namespace tappyheroes::app
