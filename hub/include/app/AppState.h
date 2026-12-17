// =============================================================================
// Tappy Heroes — Application State (mutex-guarded household snapshot)
// Quest naming throughout (never "task") to avoid FreeRTOS task confusion.
// =============================================================================
#pragma once

#include "domain/ChildProfile.h"
#include "domain/QuestInfo.h"
#include "domain/HeroProgression.h"
#include "domain/PointLedger.h"

#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#if defined(ARDUINO) || defined(ESP_PLATFORM)
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#endif
#if defined(ARDUINO) || defined(TH_HUB_SIM)
#include <Arduino.h>
#endif

namespace tappyheroes::app {

enum class UiScreen : uint8_t {
    BootLoading = 0,
    Idle,
    Dashboard, // child quest detail reuses the Dashboard scene (no separate Heroes Detail screen)
    QuestActive,
    Collection, // archived adventure-art plates for one kid
    Other
};

struct ActiveQuestRef {
    bool active = false;
    char childId[domain::kMaxChildIdLen]{};  // anchor / last completer (focus hints)
    char questId[domain::kMaxQuestIdLen]{};
    uint32_t deadlineEpoch = 0;   // shared cohort deadline — never reset mid-window
    uint32_t activatedEpoch = 0;
    uint32_t cohortStartTime = 0; // reminder startTime locking the cohort
};

struct PendingQuestActivation {
    char childId[domain::kMaxChildIdLen]{};
    char questId[domain::kMaxQuestIdLen]{};
    uint32_t startTime = 0;
};

/// Timed-out occurrence suppress so PWA sync / auto-wake cannot revive the same
/// past start_time onto Executing (stuck Power Ring after miss overlay).
struct TimedOutOccurrence {
    char questId[domain::kMaxQuestIdLen]{};
    uint32_t startTime = 0;
    uint32_t timedOutAtEpoch = 0;
};

/// Stack-light quest snapshot for Core 0 / thin tasks (never copy full ChildProfile).
/// One Collection / active-pet plate source from pet_collection (Pet Arena pack entry).
struct PetPackEntry {
    char speciesId[domain::kMaxHeroTypeLen]{};
    char petKey[domain::kMaxPetKeyLen]{};
    char l1Url[domain::kMaxPetPlateUrlLen]{};
    /// Expected L1 sha256 (64 lowercase hex) or empty when the sync carried none.
    char l1Sha256[65]{};
    uint32_t l1Bytes = 0;
    bool active = false;
};

struct QuestView {
    char childName[domain::kMaxChildNameLen]{};
    char questName[domain::kMaxQuestNameLen]{};
    uint32_t points = 0;
    bool hasVoiceNote = false;
    bool isCompleted = false;
    char voiceNoteId[40]{};
    uint16_t estimateDurationMinutes = 15;
    uint32_t startTime = 0;
};

class AppState {
public:
    static constexpr size_t kMaxPendingActivations = 8;
    /// Unrelated dues may share the glass (split Power Rings). Cohorts still use one slot.
    static constexpr size_t kMaxActiveQuests = 4;
    static constexpr size_t kNoActiveSlot = static_cast<size_t>(-1);
    static constexpr size_t kMaxTimedOutSuppress = 8;
    /// Drop suppress entries older than a day (parent can reschedule same clock tomorrow).
    static constexpr uint32_t kTimedOutSuppressTtlSec = 24U * 3600U;

    AppState() {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        m_mutex = xSemaphoreCreateMutex();
#endif
        clearUnlocked();
    }

    ~AppState() {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (m_mutex) {
            vSemaphoreDelete(m_mutex);
            m_mutex = nullptr;
        }
#endif
    }

    AppState(const AppState&) = delete;
    AppState& operator=(const AppState&) = delete;

    void setWifiReady(bool v) { lock(); m_wifiReady = v; unlock(); }
    void setMqttReady(bool v) { lock(); m_mqttReady = v; unlock(); }
    void setNtpReady(bool v) { lock(); m_ntpReady = v; unlock(); }

    bool isWifiReady() const { lock(); const bool v = m_wifiReady; unlock(); return v; }
    bool isMqttReady() const { lock(); const bool v = m_mqttReady; unlock(); return v; }
    bool isNtpReady() const { lock(); const bool v = m_ntpReady; unlock(); return v; }

    bool isBootGateOpen() const {
        lock();
        const bool open = m_wifiReady && m_mqttReady && m_ntpReady && m_firstSyncReceived;
        unlock();
        return open;
    }

    bool hasFirstSync() const {
        lock();
        const bool v = m_firstSyncReceived;
        unlock();
        return v;
    }

    bool hasReceivedFirstSync() const { return hasFirstSync(); }

    uint32_t appliedConfigVersion() const {
        lock();
        const uint32_t v = m_appliedConfigVersion;
        unlock();
        return v;
    }

    void setAppliedConfigVersion(uint32_t version) {
        lock();
        m_appliedConfigVersion = version;
        unlock();
    }

    /// Day-1 / empty household: open boot gate without a MQTT snapshot so Loading
    /// can show "Add a child" instead of waiting forever on "Getting your quests...".
    void markFirstSyncReceived() {
        lock();
        m_firstSyncReceived = true;
        unlock();
    }

    /// Unpair / ownership wipe: drop roster + applied rev; keep boot readiness flags.
    void clearHouseholdRoster() {
        lock();
        m_firstSyncReceived = false;
        m_appliedConfigVersion = 0;
        m_focusedChildId[0] = '\0';
        for (size_t i = 0; i < kMaxActiveQuests; ++i) m_activeQuests[i] = ActiveQuestRef{};
        m_childCount = 0;
        m_pendingCount = 0;
        m_timedOutCount = 0;
        m_weekendBoss = domain::WeekendBossState::makeEmpty();
        m_hasHouseholdTz = false;
        m_householdTzOffsetMinutes = 0;
        m_hasPhoneLocalClock = false;
        m_phoneLocalEpochAtSync = 0;
        m_utcEpochAtPhoneSync = 0;
        m_phoneSyncMillis = 0;
        std::memset(m_children, 0, sizeof(m_children));
        std::memset(m_pending, 0, sizeof(m_pending));
        std::memset(m_timedOut, 0, sizeof(m_timedOut));
        unlock();
    }

    /// PWA local tz (minutes east of UTC) for Loading clock when no quest carries tz.
    void setHouseholdTzOffsetMinutes(int16_t minutesEastOfUtc) {
        lock();
        m_householdTzOffsetMinutes = minutesEastOfUtc;
        m_hasHouseholdTz = true;
        unlock();
    }

    bool hasHouseholdTzOffset() const {
        lock();
        const bool v = m_hasHouseholdTz;
        unlock();
        return v;
    }

    int16_t householdTzOffsetMinutes() const {
        lock();
        const int16_t v = m_householdTzOffsetMinutes;
        unlock();
        return v;
    }

    /// Civil-local epoch from phone (UTC + east tz) — Loading clock with tz=0.
    void setPhoneLocalClock(uint32_t localCivilEpoch, uint32_t utcEpochAtSync) {
        lock();
        m_phoneLocalEpochAtSync = localCivilEpoch;
        m_utcEpochAtPhoneSync = utcEpochAtSync;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
        m_phoneSyncMillis = static_cast<uint32_t>(millis());
        if (m_phoneSyncMillis == 0) m_phoneSyncMillis = 1;
#else
        m_phoneSyncMillis = 0;
#endif
        m_hasPhoneLocalClock = true;
        unlock();
    }

    bool hasPhoneLocalClock() const {
        lock();
        const bool v = m_hasPhoneLocalClock;
        unlock();
        return v;
    }

    /// Advance civil-local base by monotonic elapsed seconds (or UTC elapsed in native unit tests).
    uint32_t phoneLocalClockNow(uint32_t utcNow) const {
        lock();
        if (!m_hasPhoneLocalClock) {
            unlock();
            return 0;
        }
        uint32_t out = m_phoneLocalEpochAtSync;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
        if (m_phoneSyncMillis != 0) {
            const uint32_t nowMs = static_cast<uint32_t>(millis());
            out += (nowMs - m_phoneSyncMillis) / 1000U;
        } else if (utcNow >= m_utcEpochAtPhoneSync) {
            out += (utcNow - m_utcEpochAtPhoneSync);
        }
#else
        if (utcNow >= m_utcEpochAtPhoneSync) {
            out += (utcNow - m_utcEpochAtPhoneSync);
        }
#endif
        unlock();
        return out;
    }

    void getBootStatusLabel(char* out, size_t outLen) const {
        if (!out || outLen == 0) return;
        lock();
        if (!m_wifiReady) {
            std::snprintf(out, outLen, "Finding Wi-Fi...");
        } else if (!m_mqttReady) {
            std::snprintf(out, outLen, "Saying hi to Tappy Heroes...");
        } else if (!m_ntpReady) {
            std::snprintf(out, outLen, "Setting the clock...");
        } else if (!m_firstSyncReceived) {
            std::snprintf(out, outLen, "Getting your quests...");
        } else if (m_childCount == 0) {
            // Paired + synced but household empty — NFC cannot open Standby yet.
            std::snprintf(out, outLen, "Add a child in the app");
        } else {
            std::snprintf(out, outLen, "Tap Quest Band to finish!");
        }
        unlock();
    }

    void setUiScreen(UiScreen s) { lock(); m_uiScreen = s; unlock(); }
    UiScreen uiScreen() const {
        lock();
        const UiScreen s = m_uiScreen;
        unlock();
        return s;
    }

    void setPairedPhone(bool paired, const char* phoneName) {
        lock();
        m_isPaired = paired;
        if (paired && phoneName && phoneName[0]) {
            std::strncpy(m_pairedPhoneName, phoneName, sizeof(m_pairedPhoneName) - 1);
            m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
        } else if (!paired) {
            m_pairedPhoneName[0] = '\0';
        }
        unlock();
    }

    bool isHubPaired() const {
        lock();
        const bool v = m_isPaired;
        unlock();
        return v;
    }

    void getPairedPhoneName(char* outName, size_t maxLen) const {
        if (!outName || maxLen == 0) return;
        lock();
        std::strncpy(outName, m_pairedPhoneName, maxLen - 1);
        outName[maxLen - 1] = '\0';
        unlock();
    }

    void setFocusedChildId(const char* childId) {
        lock();
        copyStr(m_focusedChildId, sizeof(m_focusedChildId), childId);
        unlock();
    }

    void clearFocusedChildId() {
        lock();
        m_focusedChildId[0] = '\0';
        unlock();
    }

    void getFocusedChildId(char* out, size_t outLen) const {
        lock();
        copyStr(out, outLen, m_focusedChildId);
        unlock();
    }

    /// First active slot (compat). Prefer activeQuestAt / activeQuestCount for dual glass.
    ActiveQuestRef activeQuest() const {
        lock();
        ActiveQuestRef r{};
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (m_activeQuests[i].active) {
                r = m_activeQuests[i];
                break;
            }
        }
        unlock();
        return r;
    }

    size_t activeQuestCount() const {
        lock();
        size_t n = 0;
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (m_activeQuests[i].active) ++n;
        }
        unlock();
        return n;
    }

    bool activeQuestAt(size_t index, ActiveQuestRef& out) const {
        lock();
        size_t seen = 0;
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (!m_activeQuests[i].active) continue;
            if (seen == index) {
                out = m_activeQuests[i];
                unlock();
                return true;
            }
            ++seen;
        }
        unlock();
        return false;
    }

    /// Slot index that covers this child, or kNoActiveSlot.
    size_t findActiveSlotForChild(const char* childId) const {
        if (!childId || childId[0] == '\0') return kNoActiveSlot;
        lock();
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (!m_activeQuests[i].active) continue;
            if (slotCoversChildUnlocked(m_activeQuests[i], childId)) {
                unlock();
                return i;
            }
        }
        unlock();
        return kNoActiveSlot;
    }

    bool activeQuestBySlot(size_t slot, ActiveQuestRef& out) const {
        if (slot >= kMaxActiveQuests) return false;
        lock();
        out = m_activeQuests[slot];
        const bool ok = out.active;
        unlock();
        return ok;
    }

    void clearActiveQuest() {
        lock();
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (m_activeQuests[i].active) {
                rollRecurringAfterCohortClearedUnlocked(m_activeQuests[i]);
            }
            m_activeQuests[i] = ActiveQuestRef{};
        }
        unlock();
    }

    void clearActiveQuestAt(size_t slot) {
        if (slot >= kMaxActiveQuests) return;
        lock();
        if (m_activeQuests[slot].active) {
            rollRecurringAfterCohortClearedUnlocked(m_activeQuests[slot]);
        }
        m_activeQuests[slot] = ActiveQuestRef{};
        unlock();
    }

    /// Insert or update an Executing slot. Returns false when slots are busy with
    /// unrelated windows, or when this child already has a Doing pane (multi-pane
    /// is for different kids — never two identical name plates for one hero).
    bool setActiveQuest(const char* childId, const char* questId,
                        uint32_t activatedEpoch, uint32_t deadlineEpoch,
                        uint32_t cohortStartTime = 0) {
        if (!childId || !questId) return false;
        lock();
        // Update existing matching cohort / legacy single-kid slot.
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (!m_activeQuests[i].active) continue;
            const bool sameCohort =
                cohortStartTime != 0 &&
                m_activeQuests[i].cohortStartTime == cohortStartTime &&
                std::strcmp(m_activeQuests[i].questId, questId) == 0;
            const bool sameLegacy =
                cohortStartTime == 0 &&
                std::strcmp(m_activeQuests[i].childId, childId) == 0 &&
                std::strcmp(m_activeQuests[i].questId, questId) == 0;
            if (sameCohort || sameLegacy) {
                writeActiveSlotUnlocked(i, childId, questId, activatedEpoch,
                                        deadlineEpoch, cohortStartTime);
                unlock();
                return true;
            }
        }
        // One Doing pane per kid. Extra dues stay pending until this pane clears.
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (!m_activeQuests[i].active) continue;
            if (slotCoversChildUnlocked(m_activeQuests[i], childId)) {
                unlock();
                return false;
            }
        }
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (m_activeQuests[i].active) continue;
            writeActiveSlotUnlocked(i, childId, questId, activatedEpoch,
                                    deadlineEpoch, cohortStartTime);
            unlock();
            return true;
        }
        unlock();
        return false;
    }

    /// Max estimate_duration_minutes among incomplete cohort members (same questId + startTime).
    uint16_t cohortMaxEstimateMinutes(const char* questId, uint32_t startTime) const {
        if (!questId || startTime == 0) return 15;
        lock();
        uint16_t maxMin = 0;
        for (size_t i = 0; i < m_childCount; ++i) {
            const domain::QuestInfo* q = m_children[i].findQuestById(questId);
            if (!q || q->isCompleted || q->startTime != startTime) continue;
            uint16_t m = q->estimateDurationMinutes ? q->estimateDurationMinutes : 15;
            if (m > 240) m = 240;
            if (m > maxMin) maxMin = m;
        }
        unlock();
        return maxMin > 0 ? maxMin : 15;
    }

    /// Incomplete kids still on this shared Executing window.
    size_t cohortIncompleteCount(const char* questId, uint32_t startTime) const {
        if (!questId || startTime == 0) return 0;
        lock();
        size_t n = 0;
        for (size_t i = 0; i < m_childCount; ++i) {
            const domain::QuestInfo* q = m_children[i].findQuestById(questId);
            if (!q || q->isCompleted || q->startTime != startTime) continue;
            ++n;
        }
        unlock();
        return n;
    }

    /// True if any child still lists this quest (completed or not).
    /// False after PWA omits pending-art / settled one-shots from HOUSEHOLD_STATE_SYNC.
    bool anyChildHasQuest(const char* questId) const {
        if (!questId || questId[0] == '\0') return false;
        lock();
        for (size_t i = 0; i < m_childCount; ++i) {
            if (m_children[i].findQuestById(questId)) {
                unlock();
                return true;
            }
        }
        unlock();
        return false;
    }

    /// True when child has an incomplete quest matching any active Executing slot.
    bool childBelongsToActiveCohort(const char* childId) const {
        return findActiveSlotForChild(childId) != kNoActiveSlot;
    }

    /// Drop pending activations that belong to this cohort (shared window — no re-activate).
    void removePendingForCohort(const char* questId, uint32_t startTime) {
        if (!questId || startTime == 0) return;
        lock();
        size_t w = 0;
        for (size_t i = 0; i < m_pendingCount; ++i) {
            if (std::strcmp(m_pending[i].questId, questId) == 0 &&
                m_pending[i].startTime == startTime) {
                continue;
            }
            if (w != i) m_pending[w] = m_pending[i];
            ++w;
        }
        m_pendingCount = w;
        unlock();
    }

    /// True if (questId, startTime) matches any active shared Executing cohort.
    bool isActiveCohort(const char* questId, uint32_t startTime) const {
        if (!questId || startTime == 0) return false;
        lock();
        bool ok = false;
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            if (!m_activeQuests[i].active) continue;
            if (std::strcmp(m_activeQuests[i].questId, questId) == 0 &&
                m_activeQuests[i].cohortStartTime == startTime) {
                ok = true;
                break;
            }
        }
        unlock();
        return ok;
    }

    /// True if any active slot already covers this due candidate (cohort or legacy).
    bool isDueCoveredByActive(const char* childId, const char* questId,
                              uint32_t startTime) const {
        if (!questId) return false;
        lock();
        bool covered = false;
        for (size_t i = 0; i < kMaxActiveQuests; ++i) {
            const ActiveQuestRef& a = m_activeQuests[i];
            if (!a.active) continue;
            if (a.cohortStartTime != 0 && startTime == a.cohortStartTime &&
                std::strcmp(a.questId, questId) == 0) {
                covered = true;
                break;
            }
            if (childId && a.cohortStartTime == 0 &&
                std::strcmp(a.childId, childId) == 0 &&
                std::strcmp(a.questId, questId) == 0) {
                covered = true;
                break;
            }
        }
        unlock();
        return covered;
    }

    size_t childCount() const {
        lock();
        const size_t n = m_childCount;
        unlock();
        return n;
    }

    bool getChildById(const char* childId, domain::ChildProfile& out) const {
        lock();
        const domain::ChildProfile* found = findChildUnlocked(childId);
        if (!found) {
            unlock();
            return false;
        }
        out = *found;
        unlock();
        return true;
    }

    bool hasChildId(const char* childId) const {
        lock();
        const bool found = findChildUnlocked(childId) != nullptr;
        unlock();
        return found;
    }

    /// Name + hero_type + stage + active_item — avoids full ChildProfile copy on NFC hot path.
    bool copyChildStandbyFields(const char* childId,
                                char* nameOut, size_t nameLen,
                                char* heroTypeOut, size_t heroTypeLen,
                                uint8_t* heroStageOut = nullptr,
                                char* activeItemOut = nullptr,
                                size_t activeItemLen = 0) const {
        if (!childId || childId[0] == '\0') return false;
        lock();
        const domain::ChildProfile* found = findChildUnlocked(childId);
        if (!found) {
            unlock();
            return false;
        }
        if (nameOut && nameLen) copyStr(nameOut, nameLen, found->name);
        if (heroTypeOut && heroTypeLen) copyStr(heroTypeOut, heroTypeLen, found->heroType);
        if (heroStageOut) {
            *heroStageOut = domain::effectiveHeroStage(found->heroStage, found->currentPoints);
        }
        if (activeItemOut && activeItemLen) copyStr(activeItemOut, activeItemLen, found->activeItem);
        unlock();
        return true;
    }

    domain::WeekendBossState weekendBoss() const {
        lock();
        domain::WeekendBossState out = m_weekendBoss;
        unlock();
        return out;
    }

    /// Copies only the childId string (no ~1.6KB ChildProfile stack/heap copy).
    bool copyChildIdAt(size_t index, char* out, size_t outLen) const {
        if (!out || outLen == 0) return false;
        lock();
        if (index >= m_childCount) {
            unlock();
            out[0] = '\0';
            return false;
        }
        copyStr(out, outLen, m_children[index].childId);
        unlock();
        return true;
    }

    /// Log-friendly child summary without stacking a full ChildProfile (~1.6KB).
    bool copyChildSummaryAt(size_t index, char* idOut, size_t idLen,
                            char* nameOut, size_t nameLen,
                            uint8_t* questCountOut, uint32_t* pointsOut) const {
        lock();
        if (index >= m_childCount) {
            unlock();
            if (idOut && idLen) idOut[0] = '\0';
            if (nameOut && nameLen) nameOut[0] = '\0';
            return false;
        }
        if (idOut && idLen) copyStr(idOut, idLen, m_children[index].childId);
        if (nameOut && nameLen) copyStr(nameOut, nameLen, m_children[index].name);
        if (questCountOut) *questCountOut = m_children[index].questCount;
        if (pointsOut) *pointsOut = m_children[index].currentPoints;
        unlock();
        return true;
    }

    /// Resolve one quest into a small view (safe for t_quest_sched / NFC drain).
    bool copyQuestView(const char* childId, const char* questId, QuestView& out) const {
        out = QuestView{};
        if (!childId || !questId) return false;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return false;
        }
        const domain::QuestInfo* quest = child->findQuestById(questId);
        if (!quest) {
            unlock();
            return false;
        }
        copyStr(out.childName, sizeof(out.childName), child->name);
        copyStr(out.questName, sizeof(out.questName), quest->questName);
        out.points = quest->points;
        out.hasVoiceNote = quest->hasVoiceNote;
        out.isCompleted = quest->isCompleted;
        copyStr(out.voiceNoteId, sizeof(out.voiceNoteId), quest->voiceNoteId);
        out.estimateDurationMinutes = quest->estimateDurationMinutes
            ? quest->estimateDurationMinutes : 15;
        out.startTime = quest->startTime;
        unlock();
        return true;
    }

    /// Check if quest is rewarded (completed or marked inCollection), or no longer in active roster.
    bool isQuestCompletedOrInCollection(const char* childId, const char* questId) const {
        if (!childId || !questId) return true;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return true;
        }
        const domain::QuestInfo* q = child->findQuestById(questId);
        if (!q) {
            unlock();
            return true; // Settled / archived quest
        }
        const bool rewarded = q->isCompleted || q->evolution.inCollection;
        unlock();
        return rewarded;
    }

    /// Retrieve kid name and milestone trail progress without copying full profile to stack.
    bool getChildNameAndProgress(const char* childId, char* nameOut, size_t nameLen,
                                 uint8_t* treatPctOut) const {
        if (!childId || !childId[0]) return false;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return false;
        }
        if (nameOut && nameLen) copyStr(nameOut, nameLen, child->name);
        if (treatPctOut) {
            *treatPctOut = domain::milestoneWindowProgressPercent(child->currentPoints);
        }
        unlock();
        return true;
    }

    /// Read evolution class and congrats line without copying full profile to stack.
    bool copyQuestEvolutionLabels(const char* childId, const char* questId,
                                  char* classLabelOut, size_t classLabelLen,
                                  char* congratsLineOut, size_t congratsLineLen) const {
        if (!childId || !questId) return false;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return false;
        }
        const domain::QuestInfo* q = child->findQuestById(questId);
        if (!q) {
            unlock();
            return false;
        }
        if (classLabelOut && classLabelLen) copyStr(classLabelOut, classLabelLen, q->evolution.classLabel);
        if (congratsLineOut && congratsLineLen) copyStr(congratsLineOut, congratsLineLen, q->evolution.congratsLine);
        unlock();
        return true;
    }

    uint32_t getChildPoints(const char* childId) const {
        if (!childId || !childId[0]) return 0;
        lock();
        const domain::ChildProfile* c = findChildUnlocked(childId);
        const uint32_t pts = c ? c->currentPoints : 0;
        unlock();
        return pts;
    }

    /// Read active pet companion species id (e.g. "cyber_pup", "pocket_dragon").
    bool getChildPetSpecies(const char* childId, char* outSpecies, size_t maxLen) const {
        if (!childId || !childId[0] || !outSpecies || maxLen == 0) return false;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child || !child->petSpecies[0]) {
            unlock();
            return false;
        }
        copyStr(outSpecies, maxLen, child->petSpecies);
        unlock();
        return true;
    }

    /// Pet Arena pack species list from last HOUSEHOLD_STATE_SYNC `pet_collection`
    /// (exact shelf order). Optional parallel CDN L1 URLs when `outL1Urls` is set.
    size_t getChildPetCollection(const char* childId,
                                 char outSpecies[][domain::kMaxHeroTypeLen],
                                 size_t maxCount,
                                 char outL1Urls[][domain::kMaxPetPlateUrlLen] = nullptr) const {
        if (!childId || !childId[0] || !outSpecies || maxCount == 0) return 0;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return 0;
        }
        size_t count = 0;
        for (size_t i = 0; i < child->petCollectionCount && count < maxCount; ++i) {
            if (child->petCollection[i][0] != '\0') {
                // AI-only Collection: skip slots without a real CDN L1 URL.
                const char* url = child->petCollectionL1Url[i];
                if (!url[0] || std::strstr(url, "hub.local") != nullptr) {
                    continue;
                }
                if (!(std::strncmp(url, "https://", 8) == 0 || std::strncmp(url, "http://", 7) == 0)) {
                    continue;
                }
                copyStr(outSpecies[count], domain::kMaxHeroTypeLen, child->petCollection[i]);
                if (outL1Urls) {
                    copyStr(outL1Urls[count], domain::kMaxPetPlateUrlLen, url);
                }
                count++;
            }
        }
        unlock();
        return count;
    }

    /// Pet Arena pack plates for Collection: one entry per pet (never collapsed by species),
    /// active pet first, then shelf order. AI CDN plates only.
    size_t getChildPetPack(const char* childId, PetPackEntry* out, size_t maxCount) const {
        if (!childId || !childId[0] || !out || maxCount == 0) return 0;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return 0;
        }
        const int activeIdx = activePetIndexUnlocked(*child);
        size_t count = 0;
        if (activeIdx >= 0 && isRealPetPlateUrl(child->petCollectionL1Url[activeIdx])) {
            fillPetPackEntryUnlocked(*child, static_cast<size_t>(activeIdx), out[count]);
            out[count].active = true;
            ++count;
        }
        for (size_t i = 0; i < child->petCollectionCount && count < maxCount; ++i) {
            if (static_cast<int>(i) == activeIdx) continue;
            if (child->petCollection[i][0] == '\0') continue;
            if (!isRealPetPlateUrl(child->petCollectionL1Url[i])) continue;
            fillPetPackEntryUnlocked(*child, i, out[count]);
            ++count;
        }
        unlock();
        return count;
    }

    size_t copyChildIds(char out[][domain::kMaxChildIdLen], size_t maxCount) const {
        if (!out || maxCount == 0) return 0;
        lock();
        size_t n = 0;
        for (size_t i = 0; i < m_childCount && n < maxCount; ++i) {
            copyStr(out[n++], domain::kMaxChildIdLen, m_children[i].childId);
        }
        unlock();
        return n;
    }

    /// Active pet plate source for Home / Executing art.
    bool getChildActivePetEntry(const char* childId, PetPackEntry& out) const {
        if (!childId || !childId[0]) return false;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        const int idx = child ? activePetIndexUnlocked(*child) : -1;
        const bool ok = idx >= 0 && isRealPetPlateUrl(child->petCollectionL1Url[idx]);
        if (ok) {
            fillPetPackEntryUnlocked(*child, static_cast<size_t>(idx), out);
            out.active = true;
        }
        unlock();
        return ok;
    }

    /// List all completed or rewarded inCollection questIds for a child (archived collection pet companions).
    size_t getChildCompletedEvolutionQuestIds(const char* childId,
                                            char outQuestIds[][domain::kMaxQuestIdLen],
                                            size_t maxQuests) const {
        if (!childId || !childId[0] || !outQuestIds || maxQuests == 0) return 0;
        lock();
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) {
            unlock();
            return 0;
        }
        size_t count = 0;
        for (size_t i = 0; i < child->questCount && count < maxQuests; ++i) {
            const auto& q = child->quests[i];
            if ((q.isCompleted || q.evolution.inCollection) && q.questId[0]) {
                copyStr(outQuestIds[count], domain::kMaxQuestIdLen, q.questId);
                ++count;
            }
        }
        unlock();
        return count;
    }

    bool findNextIncompleteCohortChild(const char* questId, uint32_t cohortStartTime,
                                       char* outChildId, size_t outChildIdLen,
                                       char* outChildName, size_t outChildNameLen) const {
        if (!questId || !outChildId || outChildIdLen == 0) return false;
        outChildId[0] = '\0';
        if (outChildName && outChildNameLen > 0) outChildName[0] = '\0';
        lock();
        for (size_t i = 0; i < m_childCount; ++i) {
            const domain::ChildProfile& c = m_children[i];
            const domain::QuestInfo* q = c.findQuestById(questId);
            if (!q || q->isCompleted || q->startTime != cohortStartTime) continue;
            copyStr(outChildId, outChildIdLen, c.childId);
            if (outChildName && outChildNameLen > 0) {
                copyStr(outChildName, outChildNameLen, c.name);
            }
            unlock();
            return true;
        }
        unlock();
        return false;
    }

    /// Build Executing-screen child label + whether to show the per-kid hero avatar.
    /// Incomplete cohort members only — finished kids drop off the glass.
    /// Show avatar when ≤1 incomplete kid remains; joined names when ≥2.
    bool buildQuestExecutingLabel(const char* childId, const char* questId,
                                  char* labelOut, size_t labelLen,
                                  bool* showHeroAvatarOut) const {
        if (showHeroAvatarOut) *showHeroAvatarOut = true;
        if (!labelOut || labelLen == 0 || !childId || !questId) return false;
        lock();
        const domain::ChildProfile* activeChild = findChildUnlocked(childId);
        if (!activeChild) {
            unlock();
            return false;
        }
        const domain::QuestInfo* activeQuest = activeChild->findQuestById(questId);
        if (!activeQuest) {
            unlock();
            return false;
        }
        // Prefer the locked cohort start when this quest is an active shared window.
        uint32_t startTime = activeQuest->startTime;
        for (size_t si = 0; si < kMaxActiveQuests; ++si) {
            if (!m_activeQuests[si].active) continue;
            if (std::strcmp(m_activeQuests[si].questId, questId) == 0 &&
                m_activeQuests[si].cohortStartTime != 0) {
                startTime = m_activeQuests[si].cohortStartTime;
                break;
            }
        }

        const char* names[domain::kMaxChildren]{};
        size_t count = 0;
        for (size_t i = 0; i < m_childCount; ++i) {
            const domain::QuestInfo* q = m_children[i].findQuestById(questId);
            if (!q) continue;
            if (q->isCompleted) continue;
            if (q->startTime != startTime) continue;
            names[count++] = m_children[i].name;
        }

        if (count == 0) {
            // All done — fall back to tapper / anchor name.
            copyStr(labelOut, labelLen, activeChild->name);
            if (showHeroAvatarOut) *showHeroAvatarOut = true;
            unlock();
            return true;
        }

        if (count == 1) {
            copyStr(labelOut, labelLen, names[0] && names[0][0] ? names[0] : activeChild->name);
            if (showHeroAvatarOut) *showHeroAvatarOut = true;
            unlock();
            return true;
        }

        // Join: "A", "A & B", "A, B & C" (fit UiCommand textA = 64).
        labelOut[0] = '\0';
        for (size_t i = 0; i < count; ++i) {
            const char* n = (names[i] && names[i][0]) ? names[i] : "Hero";
            char piece[40];
            if (i == 0) {
                std::snprintf(piece, sizeof(piece), "%s", n);
            } else if (i + 1 == count) {
                std::snprintf(piece, sizeof(piece), " & %s", n);
            } else {
                std::snprintf(piece, sizeof(piece), ", %s", n);
            }
            const size_t used = std::strlen(labelOut);
            const size_t pieceLen = std::strlen(piece);
            if (used + pieceLen + 1 >= labelLen) break;
            std::memcpy(labelOut + used, piece, pieceLen + 1);
        }
        if (showHeroAvatarOut) *showHeroAvatarOut = false;
        unlock();
        return true;
    }

    bool getChildByIndex(size_t index, domain::ChildProfile& out) const {
        lock();
        if (index >= m_childCount) {
            unlock();
            return false;
        }
        out = m_children[index];
        unlock();
        return true;
    }

    bool markQuestCompleted(const char* childId, const char* questId, uint32_t* outPoints) {
        lock();
        domain::ChildProfile* child = findChildUnlockedMutable(childId);
        if (!child) {
            unlock();
            return false;
        }
        domain::QuestInfo* quest = child->findQuestByIdMutable(questId);
        if (!quest || quest->isCompleted) {
            unlock();
            return false;
        }
        if (quest->repeatWeekdays != 0 && quest->startTime != 0) {
            // Shared Executing cohort still open for this occurrence → sticky-complete
            // on the cohort start_time so sibling NFC + mid-window sync keep working.
            // Roll to the next weekday only after the window clears (see
            // rollRecurringAfterCohortClearedUnlocked).
            bool inActiveCohort = false;
            for (size_t i = 0; i < kMaxActiveQuests; ++i) {
                if (!m_activeQuests[i].active) continue;
                if (std::strcmp(m_activeQuests[i].questId, questId) == 0 &&
                    m_activeQuests[i].cohortStartTime == quest->startTime) {
                    inActiveCohort = true;
                    break;
                }
            }
            if (inActiveCohort) {
                quest->isCompleted = true;
            } else {
                quest->startTime = rollRepeatStartUnlocked(*quest, quest->startTime);
                quest->isCompleted = false;
            }
        } else {
            quest->isCompleted = true;
        }
        quest->evolution.inCollection = true;
        // Cap at closed-economy ceiling. Optimistic local settle when kid hits 100k
        // (PWA PointLedger remains authoritative on next HOUSEHOLD_STATE_SYNC).
        const uint32_t room =
            (child->currentPoints < domain::PointLedger::TOTAL_HOUSEHOLD_ECONOMY)
                ? (domain::PointLedger::TOTAL_HOUSEHOLD_ECONOMY - child->currentPoints)
                : 0u;
        const uint32_t awarded = quest->points <= room ? quest->points : room;
        child->currentPoints += awarded;
        if (child->currentPoints >= domain::PointLedger::TOTAL_HOUSEHOLD_ECONOMY) {
            child->currentPoints = 0;
            child->heroStage = 1;
        } else {
            child->heroStage = domain::heroStageFromPoints(child->currentPoints);
        }
        if (outPoints) *outPoints = awarded;
        unlock();
        return true;
    }

    /// Set one child's current_points (reconcile / authoritative PWA balance).
    bool setChildCurrentPoints(const char* childId, uint32_t points) {
        lock();
        domain::ChildProfile* child = findChildUnlockedMutable(childId);
        if (!child) {
            unlock();
            return false;
        }
        child->currentPoints = domain::PointLedger::normalizeChildEconomyPoints(points);
        child->heroStage = domain::heroStageFromPoints(child->currentPoints);
        unlock();
        return true;
    }

    /// Timeout / missed: leave incomplete; recurring quests roll to the next selected weekday.
    /// Remembers (questId, occurrenceStart) so sync/auto-wake cannot revive the same window.
    bool markQuestTimedOut(const char* childId, const char* questId, uint32_t nowEpoch = 0) {
        lock();
        domain::ChildProfile* child = findChildUnlockedMutable(childId);
        if (!child) {
            unlock();
            return false;
        }
        domain::QuestInfo* quest = child->findQuestByIdMutable(questId);
        if (!quest) {
            unlock();
            return false;
        }
        const uint32_t occurrenceStart = quest->startTime;
        if (occurrenceStart != 0) {
            rememberTimedOutUnlocked(questId, occurrenceStart, nowEpoch);
        }
        quest->isCompleted = false;
        if (quest->repeatWeekdays != 0 && occurrenceStart != 0) {
            uint32_t next = rollRepeatStartUnlocked(*quest, occurrenceStart);
            // Never leave a still-due start_time after timeout (clock skew / mask edge).
            if (nowEpoch != 0 && next <= nowEpoch) {
                next = nowEpoch + 1;
            }
            quest->startTime = next;
        } else {
            quest->startTime = 0;
        }
        unlock();
        return true;
    }

    /// True when this occurrence was recently timed out (suppress auto-wake / stale sync).
    bool isTimedOutOccurrenceSuppressed(const char* questId, uint32_t startTime,
                                        uint32_t nowEpoch = 0) const {
        if (!questId || startTime == 0) return false;
        lock();
        pruneTimedOutUnlocked(nowEpoch);
        bool found = false;
        for (size_t i = 0; i < m_timedOutCount; ++i) {
            if (std::strcmp(m_timedOut[i].questId, questId) == 0 &&
                m_timedOut[i].startTime == startTime) {
                found = true;
                break;
            }
        }
        unlock();
        return found;
    }

    /// Record a timed-out occurrence (idempotent). Used when cohortStart is known
    /// even if a child's startTime already drifted Mid-window.
    void rememberTimedOutOccurrence(const char* questId, uint32_t startTime,
                                    uint32_t nowEpoch = 0) {
        if (!questId || startTime == 0) return;
        lock();
        rememberTimedOutUnlocked(questId, startTime, nowEpoch);
        unlock();
    }

    void enqueuePendingActivation(const PendingQuestActivation& item) {
        lock();
        if (m_pendingCount >= kMaxPendingActivations) {
            unlock();
            return;
        }
        for (size_t i = 0; i < m_pendingCount; ++i) {
            if (std::strcmp(m_pending[i].childId, item.childId) == 0 &&
                std::strcmp(m_pending[i].questId, item.questId) == 0) {
                unlock();
                return;
            }
        }
        m_pending[m_pendingCount++] = item;
        unlock();
    }

    bool popNextPendingActivation(PendingQuestActivation& out) {
        lock();
        if (m_pendingCount == 0) {
            unlock();
            return false;
        }
        out = m_pending[0];
        for (size_t i = 1; i < m_pendingCount; ++i) {
            m_pending[i - 1] = m_pending[i];
        }
        --m_pendingCount;
        unlock();
        return true;
    }

    bool applyHouseholdStateSyncJson(const char* json) {
        if (!json) return false;
        lock();
        const bool ok = parseAndApplyUnlocked(json);
        if (ok) m_firstSyncReceived = true;
        unlock();
        return ok;
    }

    /**
     * Collect ready evolution asset URL entries from HOUSEHOLD_STATE_SYNC JSON.
     * Used by the coordinator side-cache (voice CDN pattern). Does not mutate AppState.
     */
    static size_t parseEvolutionAssetsFromSyncJson(const char* json,
                                                   domain::EvolutionAssetEntry* out,
                                                   size_t maxOut) {
        if (!json || !out || maxOut == 0) return 0;
        const char* childrenKey = std::strstr(json, "\"children\"");
        if (!childrenKey) return 0;
        const char* arr = std::strchr(childrenKey, '[');
        if (!arr) return 0;

        size_t written = 0;
        const char* p = arr;
        while ((p = std::strchr(p, '{')) != nullptr && written < maxOut) {
            int depth = 0;
            const char* end = p;
            for (; *end; ++end) {
                if (*end == '{') ++depth;
                else if (*end == '}') {
                    --depth;
                    if (depth == 0) break;
                }
            }
            if (!*end) break;

            char childId[40]{};
            extractStringField(p, end, "child_id", childId, sizeof(childId));
            if (childId[0] == '\0') {
                extractStringField(p, end, "id", childId, sizeof(childId));
            }

            const char* questsKey = findFieldInObject(p, end, "quests");
            if (questsKey && childId[0]) {
                const char* qArr = std::strchr(questsKey, '[');
                if (qArr && qArr < end) {
                    const char* qp = qArr;
                    while ((qp = std::strchr(qp, '{')) != nullptr && qp < end &&
                           written < maxOut) {
                        int qDepth = 0;
                        const char* qEnd = nullptr;
                        for (const char* scan = qp; scan < end && *scan; ++scan) {
                            if (*scan == '{') ++qDepth;
                            else if (*scan == '}') {
                                --qDepth;
                                if (qDepth == 0) {
                                    qEnd = scan;
                                    break;
                                }
                            }
                        }
                        if (!qEnd) break;

                        char questId[40]{};
                        extractStringField(qp, qEnd, "quest_id", questId, sizeof(questId));
                        const char* evoStart = nullptr;
                        const char* evoEnd = nullptr;
                        if (questId[0] &&
                            findNestedObjectBounds(qp, qEnd, "evolution", evoStart, evoEnd)) {
                            const uint32_t schema =
                                extractUintField(evoStart, evoEnd, "schema_version", 0);
                            char statusBuf[24]{};
                            extractStringField(evoStart, evoEnd, "status", statusBuf,
                                               sizeof(statusBuf));
                            const auto st = domain::evolutionStatusFromWire(statusBuf);
                            if (schema == 1 &&
                                (st == domain::EvolutionSyncStatus::Ready ||
                                 st == domain::EvolutionSyncStatus::PartialReady)) {
                                const char* assetsStart = nullptr;
                                const char* assetsEnd = nullptr;
                                if (findNestedObjectBounds(evoStart, evoEnd, "assets",
                                                           assetsStart, assetsEnd)) {
                                    domain::EvolutionAssetEntry entry =
                                        domain::EvolutionAssetEntry::makeEmpty();
                                    domain::evolutionCopyStr(entry.childId, sizeof(entry.childId),
                                                             childId);
                                    domain::evolutionCopyStr(entry.questId, sizeof(entry.questId),
                                                             questId);
                                    entry.manifestVersion = static_cast<uint16_t>(
                                        extractUintField(evoStart, evoEnd, "manifest_version", 0));

                                    const char* l1s = nullptr;
                                    const char* l1e = nullptr;
                                    if (findNestedObjectBounds(assetsStart, assetsEnd, "l1", l1s,
                                                               l1e)) {
                                        extractStringField(l1s, l1e, "url", entry.l1Url,
                                                           sizeof(entry.l1Url));
                                        extractStringField(l1s, l1e, "sha256", entry.l1Sha,
                                                           sizeof(entry.l1Sha));
                                        entry.l1Bytes =
                                            extractUintField(l1s, l1e, "bytes", 0);
                                    }
                                    const char* gs = nullptr;
                                    const char* ge = nullptr;
                                    if (findNestedObjectBounds(assetsStart, assetsEnd, "geared",
                                                               gs, ge)) {
                                        extractStringField(gs, ge, "url", entry.gearedUrl,
                                                           sizeof(entry.gearedUrl));
                                        extractStringField(gs, ge, "sha256", entry.gearedSha,
                                                           sizeof(entry.gearedSha));
                                        entry.gearedBytes =
                                            extractUintField(gs, ge, "bytes", 0);
                                    }
                                    const char* ws = nullptr;
                                    const char* we = nullptr;
                                    if (findNestedObjectBounds(assetsStart, assetsEnd,
                                                               "congrats_wav", ws, we)) {
                                        extractStringField(ws, we, "url", entry.congratsWavUrl,
                                                           sizeof(entry.congratsWavUrl));
                                    }
                                    if (entry.hasUrls()) {
                                        entry.localState =
                                            domain::EvolutionLocalState::MetaCached;
                                        out[written++] = entry;
                                    }
                                }
                            }
                        }
                        qp = qEnd + 1;
                    }
                }
            }
            p = end + 1;
        }
        return written;
    }

    /// Total quest rows across all children (assigned quests, completed or not).
    size_t totalAssignedQuestCount() const {
        lock();
        size_t n = 0;
        for (size_t i = 0; i < m_childCount; ++i) {
            n += m_children[i].questCount;
        }
        unlock();
        return n;
    }

    /// Copy children for NVS snapshot (caller provides buffer of size maxOut).
    bool copyChildrenSnapshot(domain::ChildProfile* out, size_t maxOut, size_t& outCount) const {
        outCount = 0;
        if (!out || maxOut == 0) return false;
        lock();
        const size_t n = (m_childCount < maxOut) ? m_childCount : maxOut;
        for (size_t i = 0; i < n; ++i) {
            out[i] = m_children[i];
        }
        outCount = n;
        unlock();
        return true;
    }

    /// Restore children from NVS cache. Marks first-sync when at least one child exists
    /// so NFC taps work after reboot even if today's quests have not been assigned yet.
    bool restoreChildrenSnapshot(const domain::ChildProfile* children, size_t count,
                                 uint32_t configVersion) {
        if (!children && count > 0) return false;
        if (count > domain::kMaxChildren) count = domain::kMaxChildren;
        lock();
        m_childCount = 0;
        std::memset(m_children, 0, sizeof(m_children));
        for (size_t i = 0; i < count; ++i) {
            m_children[i] = children[i];
            m_children[i].currentPoints =
                domain::PointLedger::normalizeChildEconomyPoints(m_children[i].currentPoints);
            if (m_children[i].questCount > domain::kMaxQuestsPerChild) {
                m_children[i].questCount = domain::kMaxQuestsPerChild;
            }
            ++m_childCount;
        }
        if (configVersion > 0) {
            m_appliedConfigVersion = configVersion;
        }
        // Household roster in NVS is enough to leave "Getting your quests..." — kids can
        // tap even when questCount is 0 (e.g. between daily rolls or before parent assigns).
        if (m_childCount > 0) {
            m_firstSyncReceived = true;
        }
        unlock();
        return true;
    }

    void clear() {
        lock();
        clearUnlocked();
        unlock();
    }

private:
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    mutable SemaphoreHandle_t m_mutex = nullptr;
    void lock() const {
        if (m_mutex) xSemaphoreTake(m_mutex, portMAX_DELAY);
    }
    void unlock() const {
        if (m_mutex) xSemaphoreGive(m_mutex);
    }
#else
    void lock() const {}
    void unlock() const {}
#endif

    bool m_wifiReady = false;
    bool m_mqttReady = false;
    bool m_ntpReady = false;
    bool m_isPaired = false;
    char m_pairedPhoneName[48]{};
    bool m_firstSyncReceived = false;
    uint32_t m_appliedConfigVersion = 0;
    UiScreen m_uiScreen = UiScreen::BootLoading;
    char m_focusedChildId[domain::kMaxChildIdLen]{};
    ActiveQuestRef m_activeQuests[kMaxActiveQuests]{};
    domain::ChildProfile m_children[domain::kMaxChildren]{};
    size_t m_childCount = 0;
    domain::WeekendBossState m_weekendBoss = domain::WeekendBossState::makeEmpty();
    PendingQuestActivation m_pending[kMaxPendingActivations]{};
    size_t m_pendingCount = 0;
    mutable TimedOutOccurrence m_timedOut[kMaxTimedOutSuppress]{};
    mutable size_t m_timedOutCount = 0;
    bool m_hasHouseholdTz = false;
    int16_t m_householdTzOffsetMinutes = 0;
    /// Expected L1 hash/size per pet plate key (RAM only — not part of the NVS snapshot).
    struct PetPlateMeta {
        char petKey[domain::kMaxPetKeyLen];
        uint8_t sha[32];
        uint32_t bytes;
        bool hasSha;
    };
    static constexpr size_t kMaxPetPlateMeta =
        domain::kMaxChildren * domain::kMaxPetCollectionPerChild;
    PetPlateMeta m_petPlateMeta[kMaxPetPlateMeta]{};
    size_t m_petPlateMetaCount = 0;
    bool m_hasPhoneLocalClock = false;
    uint32_t m_phoneLocalEpochAtSync = 0;
    uint32_t m_utcEpochAtPhoneSync = 0;
    uint32_t m_phoneSyncMillis = 0;

    void clearUnlocked() {
        m_wifiReady = false;
        m_mqttReady = false;
        m_ntpReady = false;
        m_firstSyncReceived = false;
        m_appliedConfigVersion = 0;
        m_uiScreen = UiScreen::BootLoading;
        m_focusedChildId[0] = '\0';
        m_hasHouseholdTz = false;
        m_householdTzOffsetMinutes = 0;
        m_petPlateMetaCount = 0;
        m_hasPhoneLocalClock = false;
        m_phoneLocalEpochAtSync = 0;
        m_utcEpochAtPhoneSync = 0;
        m_phoneSyncMillis = 0;
        for (size_t i = 0; i < kMaxActiveQuests; ++i) m_activeQuests[i] = ActiveQuestRef{};
        m_childCount = 0;
        m_pendingCount = 0;
        m_timedOutCount = 0;
        m_weekendBoss = domain::WeekendBossState::makeEmpty();
        std::memset(m_children, 0, sizeof(m_children));
        std::memset(m_pending, 0, sizeof(m_pending));
        std::memset(m_timedOut, 0, sizeof(m_timedOut));
    }

    void pruneTimedOutUnlocked(uint32_t nowEpoch) const {
        if (nowEpoch == 0 || m_timedOutCount == 0) return;
        size_t w = 0;
        for (size_t i = 0; i < m_timedOutCount; ++i) {
            if (m_timedOut[i].timedOutAtEpoch != 0 &&
                nowEpoch > m_timedOut[i].timedOutAtEpoch &&
                (nowEpoch - m_timedOut[i].timedOutAtEpoch) > kTimedOutSuppressTtlSec) {
                continue;
            }
            if (w != i) m_timedOut[w] = m_timedOut[i];
            ++w;
        }
        m_timedOutCount = w;
    }

    void rememberTimedOutUnlocked(const char* questId, uint32_t startTime, uint32_t nowEpoch) {
        if (!questId || startTime == 0) return;
        pruneTimedOutUnlocked(nowEpoch);
        for (size_t i = 0; i < m_timedOutCount; ++i) {
            if (std::strcmp(m_timedOut[i].questId, questId) == 0 &&
                m_timedOut[i].startTime == startTime) {
                m_timedOut[i].timedOutAtEpoch = nowEpoch ? nowEpoch : m_timedOut[i].timedOutAtEpoch;
                return;
            }
        }
        if (m_timedOutCount >= kMaxTimedOutSuppress) {
            // Drop oldest.
            for (size_t i = 1; i < kMaxTimedOutSuppress; ++i) {
                m_timedOut[i - 1] = m_timedOut[i];
            }
            --m_timedOutCount;
        }
        TimedOutOccurrence& slot = m_timedOut[m_timedOutCount++];
        slot = TimedOutOccurrence{};
        copyStr(slot.questId, sizeof(slot.questId), questId);
        slot.startTime = startTime;
        slot.timedOutAtEpoch = nowEpoch;
    }

    /// Clear suppress for questId when PWA sends a *different* start_time (reschedule).
    void clearTimedOutSuppressIfRescheduledUnlocked(const char* questId, uint32_t newStartTime) {
        if (!questId || questId[0] == '\0') return;
        size_t w = 0;
        for (size_t i = 0; i < m_timedOutCount; ++i) {
            if (std::strcmp(m_timedOut[i].questId, questId) == 0 &&
                m_timedOut[i].startTime != newStartTime) {
                continue;
            }
            if (w != i) m_timedOut[w] = m_timedOut[i];
            ++w;
        }
        m_timedOutCount = w;
    }

    bool isTimedOutSuppressedUnlocked(const char* questId, uint32_t startTime) const {
        if (!questId || startTime == 0) return false;
        for (size_t i = 0; i < m_timedOutCount; ++i) {
            if (std::strcmp(m_timedOut[i].questId, questId) == 0 &&
                m_timedOut[i].startTime == startTime) {
                return true;
            }
        }
        return false;
    }

    void writeActiveSlotUnlocked(size_t slot, const char* childId, const char* questId,
                                 uint32_t activatedEpoch, uint32_t deadlineEpoch,
                                 uint32_t cohortStartTime) {
        ActiveQuestRef& a = m_activeQuests[slot];
        a.active = true;
        copyStr(a.childId, sizeof(a.childId), childId);
        copyStr(a.questId, sizeof(a.questId), questId);
        a.activatedEpoch = activatedEpoch;
        a.deadlineEpoch = deadlineEpoch;
        a.cohortStartTime = cohortStartTime;
    }

    /// After a shared Executing window ends, roll sticky-completed recurring quests
    /// for that occurrence to the next weekday (solo recurring still rolls in
    /// markQuestCompleted when no cohort slot is open).
    void rollRecurringAfterCohortClearedUnlocked(const ActiveQuestRef& slot) {
        if (slot.questId[0] == '\0' || slot.cohortStartTime == 0) return;
        for (size_t i = 0; i < m_childCount; ++i) {
            domain::QuestInfo* q = m_children[i].findQuestByIdMutable(slot.questId);
            if (!q || q->repeatWeekdays == 0) continue;
            if (q->startTime != slot.cohortStartTime) continue;
            if (!q->isCompleted) continue;
            q->evolution.inCollection = true;
            q->startTime = rollRepeatStartUnlocked(*q, q->startTime);
            q->isCompleted = false;
        }
    }

    static int hexNibble(char c) {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    }

    void rememberPetPlateMetaUnlocked(const char* petKey, const char* shaHex, uint32_t bytes) {
        if (!petKey || !petKey[0]) return;
        PetPlateMeta* slot = nullptr;
        for (size_t i = 0; i < m_petPlateMetaCount; ++i) {
            if (std::strcmp(m_petPlateMeta[i].petKey, petKey) == 0) {
                slot = &m_petPlateMeta[i];
                break;
            }
        }
        if (!slot) {
            if (m_petPlateMetaCount >= kMaxPetPlateMeta) return;
            slot = &m_petPlateMeta[m_petPlateMetaCount++];
            copyStr(slot->petKey, sizeof(slot->petKey), petKey);
        }
        slot->bytes = bytes;
        slot->hasSha = false;
        if (shaHex && std::strlen(shaHex) == 64) {
            bool ok = true;
            for (size_t i = 0; i < 32 && ok; ++i) {
                const int hi = hexNibble(shaHex[2 * i]);
                const int lo = hexNibble(shaHex[2 * i + 1]);
                if (hi < 0 || lo < 0) ok = false;
                else slot->sha[i] = static_cast<uint8_t>((hi << 4) | lo);
            }
            slot->hasSha = ok;
        }
    }

    void fillPetPackEntryUnlocked(const domain::ChildProfile& child, size_t idx,
                                  PetPackEntry& out) const {
        out = PetPackEntry{};
        copyStr(out.speciesId, sizeof(out.speciesId), child.petCollection[idx]);
        copyStr(out.petKey, sizeof(out.petKey), child.petCollectionPetKey[idx]);
        if (!out.petKey[0]) {
            // Pre-v2 snapshot rows: derive the fallback key until the next sync.
            domain::makePetPlateKey(out.petKey, sizeof(out.petKey), nullptr, child.childId,
                                    child.petCollection[idx], nullptr);
        }
        copyStr(out.l1Url, sizeof(out.l1Url), child.petCollectionL1Url[idx]);
        for (size_t i = 0; i < m_petPlateMetaCount; ++i) {
            const PetPlateMeta& m = m_petPlateMeta[i];
            if (std::strcmp(m.petKey, out.petKey) != 0) continue;
            out.l1Bytes = m.bytes;
            if (m.hasSha) {
                static const char* kHex = "0123456789abcdef";
                for (size_t b = 0; b < 32; ++b) {
                    out.l1Sha256[2 * b] = kHex[m.sha[b] >> 4];
                    out.l1Sha256[2 * b + 1] = kHex[m.sha[b] & 0x0F];
                }
                out.l1Sha256[64] = '\0';
            }
            break;
        }
    }

    /// Index of the child's active pet in petCollection: activePetKey, else petSpecies, else 0.
    static int activePetIndexUnlocked(const domain::ChildProfile& child) {
        if (child.petCollectionCount == 0) return -1;
        if (child.activePetKey[0]) {
            for (uint8_t i = 0; i < child.petCollectionCount; ++i) {
                if (std::strcmp(child.petCollectionPetKey[i], child.activePetKey) == 0) return i;
            }
        }
        if (child.petSpecies[0]) {
            for (uint8_t i = 0; i < child.petCollectionCount; ++i) {
                if (std::strcmp(child.petCollection[i], child.petSpecies) == 0) return i;
            }
        }
        return 0;
    }

    /// Next local-calendar-day occurrence; re-stamps the quest with the offset used.
    uint32_t rollRepeatStartUnlocked(domain::QuestInfo& q, uint32_t fromStart) {
        const int16_t toTz = m_hasHouseholdTz ? m_householdTzOffsetMinutes : q.tzOffsetMinutes;
        const uint32_t next =
            domain::nextRepeatStartEpochLocalDay(fromStart, q.repeatWeekdays, q.tzOffsetMinutes, toTz);
        q.tzOffsetMinutes = toTz;
        return next;
    }

    bool slotCoversChildUnlocked(const ActiveQuestRef& a, const char* childId) const {
        if (!a.active || a.questId[0] == '\0') return false;
        if (a.cohortStartTime == 0) {
            return std::strcmp(a.childId, childId) == 0;
        }
        const domain::ChildProfile* child = findChildUnlocked(childId);
        if (!child) return false;
        const domain::QuestInfo* q = child->findQuestById(a.questId);
        return q && !q->isCompleted && q->startTime == a.cohortStartTime;
    }

    static void copyStr(char* dst, size_t dstLen, const char* src) {
        if (!dst || dstLen == 0) return;
        if (!src) {
            dst[0] = '\0';
            return;
        }
        std::strncpy(dst, src, dstLen - 1);
        dst[dstLen - 1] = '\0';
    }

    /// Case-insensitive nickname equality with leading/trailing ASCII space trimmed.
    static bool childNamesEqualIgnoreCaseTrimmed(const char* a, const char* b) {
        if (!a || !b || a[0] == '\0' || b[0] == '\0') return false;
        while (*a == ' ' || *a == '\t') ++a;
        while (*b == ' ' || *b == '\t') ++b;
        const char* aEnd = a;
        while (*aEnd) ++aEnd;
        const char* bEnd = b;
        while (*bEnd) ++bEnd;
        while (aEnd > a && (aEnd[-1] == ' ' || aEnd[-1] == '\t')) --aEnd;
        while (bEnd > b && (bEnd[-1] == ' ' || bEnd[-1] == '\t')) --bEnd;
        while (a < aEnd && b < bEnd) {
            const char ca = (*a >= 'A' && *a <= 'Z') ? static_cast<char>(*a + 32) : *a;
            const char cb = (*b >= 'A' && *b <= 'Z') ? static_cast<char>(*b + 32) : *b;
            if (ca != cb) return false;
            ++a;
            ++b;
        }
        return a == aEnd && b == bEnd;
    }

    const domain::ChildProfile* findChildUnlocked(const char* childId) const {
        if (!childId) return nullptr;
        for (size_t i = 0; i < m_childCount; ++i) {
            if (std::strcmp(m_children[i].childId, childId) == 0) return &m_children[i];
        }
        return nullptr;
    }

    domain::ChildProfile* findChildUnlockedMutable(const char* childId) {
        return const_cast<domain::ChildProfile*>(findChildUnlocked(childId));
    }

    /// End of the JSON object/array opened at `open` ('{' or '['), string-aware.
    static const char* scanJsonContainerEnd(const char* open, const char* limit) {
        if (!open || !limit || open >= limit) return nullptr;
        int depth = 0;
        bool inStr = false;
        for (const char* p = open; p < limit && *p; ++p) {
            const char c = *p;
            if (inStr) {
                if (c == '\\' && p + 1 < limit) {
                    ++p;
                } else if (c == '"') {
                    inStr = false;
                }
                continue;
            }
            if (c == '"') {
                inStr = true;
            } else if (c == '{' || c == '[') {
                ++depth;
            } else if (c == '}' || c == ']') {
                if (--depth == 0) return p;
            }
        }
        return nullptr;
    }

    static bool isRealPetPlateUrl(const char* url) {
        return url && url[0] && std::strstr(url, "hub.local") == nullptr &&
               (std::strncmp(url, "https://", 8) == 0 || std::strncmp(url, "http://", 7) == 0);
    }

    static const char* findFieldInObject(const char* start, const char* end, const char* key) {
        if (!start || !end || !key) return nullptr;
        const size_t keyLen = std::strlen(key);
        for (const char* p = start; p + keyLen + 2 < end; ++p) {
            if (*p != '"') continue;
            if (std::strncmp(p + 1, key, keyLen) == 0 && p[1 + keyLen] == '"') return p;
        }
        return nullptr;
    }

    static void extractStringField(const char* start, const char* end, const char* key,
                                   char* out, size_t outLen) {
        if (!out || outLen == 0) return;
        out[0] = '\0';
        const char* field = findFieldInObject(start, end, key);
        if (!field) return;
        const char* colon = std::strchr(field, ':');
        if (!colon || colon >= end) return;
        const char* q1 = std::strchr(colon, '"');
        if (!q1 || q1 >= end) return;
        const char* q2 = std::strchr(q1 + 1, '"');
        if (!q2 || q2 > end) return;
        size_t len = static_cast<size_t>(q2 - (q1 + 1));
        if (len >= outLen) len = outLen - 1;
        std::memcpy(out, q1 + 1, len);
        out[len] = '\0';
    }

    static uint32_t extractUintField(const char* start, const char* end, const char* key,
                                     uint32_t fallback = 0) {
        const char* field = findFieldInObject(start, end, key);
        if (!field) return fallback;
        const char* colon = std::strchr(field, ':');
        if (!colon || colon >= end) return fallback;
        return static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
    }

    static int32_t extractIntField(const char* start, const char* end, const char* key,
                                   int32_t fallback = 0) {
        const char* field = findFieldInObject(start, end, key);
        if (!field) return fallback;
        const char* colon = std::strchr(field, ':');
        if (!colon || colon >= end) return fallback;
        return static_cast<int32_t>(std::strtol(colon + 1, nullptr, 10));
    }

    static bool extractBoolField(const char* start, const char* end, const char* key,
                                 bool fallback = false) {
        const char* field = findFieldInObject(start, end, key);
        if (!field) return fallback;
        const char* colon = std::strchr(field, ':');
        if (!colon || colon >= end) return fallback;
        while (*colon == ':' || *colon == ' ' || *colon == '\t') ++colon;
        if (std::strncmp(colon, "true", 4) == 0) return true;
        if (std::strncmp(colon, "false", 5) == 0) return false;
        return fallback;
    }

    static bool findNestedObjectBounds(const char* parentStart, const char* parentEnd,
                                       const char* key, const char*& objStart,
                                       const char*& objEnd) {
        objStart = nullptr;
        objEnd = nullptr;
        const char* field = findFieldInObject(parentStart, parentEnd, key);
        if (!field) return false;
        objStart = std::strchr(field, '{');
        if (!objStart || objStart >= parentEnd) return false;
        int depth = 0;
        for (const char* p = objStart; p < parentEnd && *p; ++p) {
            if (*p == '{') ++depth;
            else if (*p == '}') {
                --depth;
                if (depth == 0) {
                    objEnd = p;
                    return true;
                }
            }
        }
        return false;
    }

    static void parseQuestEvolutionMeta(const char* questStart, const char* questEnd,
                                        domain::EvolutionQuestMeta& out) {
        out = domain::EvolutionQuestMeta::makeEmpty();
        const char* evoStart = nullptr;
        const char* evoEnd = nullptr;
        if (!findNestedObjectBounds(questStart, questEnd, "evolution", evoStart, evoEnd)) {
            return;
        }
        const uint32_t schema = extractUintField(evoStart, evoEnd, "schema_version", 0);
        out.schemaVersion = static_cast<uint8_t>(schema > 255 ? 255 : schema);
        if (schema != 1) {
            // Forward-compat: keep quest; ignore evolution assets/copy.
            out.status = domain::EvolutionSyncStatus::UnsupportedSchema;
            return;
        }
        char statusBuf[24]{};
        extractStringField(evoStart, evoEnd, "status", statusBuf, sizeof(statusBuf));
        out.status = domain::evolutionStatusFromWire(statusBuf);
        out.manifestVersion = static_cast<uint16_t>(
            extractUintField(evoStart, evoEnd, "manifest_version", 0));
        out.inCollection = extractBoolField(evoStart, evoEnd, "in_collection", false);
        extractStringField(evoStart, evoEnd, "class_id", out.classId, sizeof(out.classId));
        extractStringField(evoStart, evoEnd, "class_label", out.classLabel, sizeof(out.classLabel));
        extractStringField(evoStart, evoEnd, "congrats_line", out.congratsLine,
                           sizeof(out.congratsLine));
        // Truncate defensively (wire may exceed hub caps).
        out.classLabel[sizeof(out.classLabel) - 1] = '\0';
        out.congratsLine[sizeof(out.congratsLine) - 1] = '\0';
    }

    bool parseAndApplyUnlocked(const char* json) {
        const char* childrenKey = std::strstr(json, "\"children\"");
        if (!childrenKey) return false;
        const char* arr = std::strchr(childrenKey, '[');
        if (!arr) return false;

        // Top-level tz_offset_minutes (before children[]) — glass clock for Free-time kids.
        if (findFieldInObject(json, childrenKey, "tz_offset_minutes")) {
            int32_t tz = extractIntField(json, childrenKey, "tz_offset_minutes", 0);
            if (tz < -14 * 60) tz = -14 * 60;
            if (tz > 14 * 60) tz = 14 * 60;
            m_householdTzOffsetMinutes = static_cast<int16_t>(tz);
            m_hasHouseholdTz = true;
        }

        // ChildProfile[8] is ~13KB — never allocate that on mqtt_task / loop stack.
        auto* nextChildren = static_cast<domain::ChildProfile*>(
            std::malloc(sizeof(domain::ChildProfile) * domain::kMaxChildren));
        if (!nextChildren) return false;
        std::memset(nextChildren, 0, sizeof(domain::ChildProfile) * domain::kMaxChildren);
        m_petPlateMetaCount = 0;
        size_t nextCount = 0;

        const char* p = arr;
        while ((p = std::strchr(p, '{')) != nullptr && nextCount < domain::kMaxChildren) {
            int depth = 0;
            const char* end = p;
            for (; *end; ++end) {
                if (*end == '{') ++depth;
                else if (*end == '}') {
                    --depth;
                    if (depth == 0) break;
                }
            }
            if (!*end) break;

            domain::ChildProfile& child = nextChildren[nextCount];
            // Slot already zeroed — avoid ChildProfile::makeEmpty() by-value temp (~3KB stack).
            child.heroStage = 1;
            extractStringField(p, end, "child_id", child.childId, sizeof(child.childId));
            if (child.childId[0] == '\0') {
                extractStringField(p, end, "id", child.childId, sizeof(child.childId));
            }
            extractStringField(p, end, "name", child.name, sizeof(child.name));
            if (child.name[0] == '\0') {
                extractStringField(p, end, "local_nickname", child.name, sizeof(child.name));
            }
            const uint32_t pointsRaw = extractUintField(p, end, "current_points", 0);
            child.currentPoints = domain::PointLedger::normalizeChildEconomyPoints(pointsRaw);
            extractStringField(p, end, "next_reward_name", child.nextRewardName,
                               sizeof(child.nextRewardName));
            if (child.nextRewardName[0] == '\0') {
                std::strncpy(child.nextRewardName, "Mystery Reward",
                             sizeof(child.nextRewardName) - 1);
            }
            // Hero companion slug from PWA (dragon today; unknown → Character pending on hub).
            extractStringField(p, end, "hero_type", child.heroType, sizeof(child.heroType));
            if (child.heroType[0] == '\0') {
                extractStringField(p, end, "active_hero_slug", child.heroType, sizeof(child.heroType));
            }
            if (child.heroType[0] == '\0') {
                extractStringField(p, end, "hero_slug", child.heroType, sizeof(child.heroType));
            }
            // Optional NFC band binding saved on the child JSON (Add Child flow).
            extractStringField(p, end, "quest_band_uid", child.questBandUid,
                               sizeof(child.questBandUid));
            if (child.questBandUid[0] == '\0') {
                extractStringField(p, end, "nfc_uid", child.questBandUid,
                                   sizeof(child.questBandUid));
            }

            {
                // Points are authoritative for stage floor — never accept a stale
                // hero_stage that would undo an on-device evolution (boss sync race).
                const uint32_t stageRaw = extractUintField(p, end, "hero_stage", 0);
                const uint8_t parsed =
                    (stageRaw >= 1 && stageRaw <= 5) ? static_cast<uint8_t>(stageRaw) : 0;
                child.heroStage = domain::effectiveHeroStage(parsed, child.currentPoints);
            }
            extractStringField(p, end, "active_item", child.activeItem, sizeof(child.activeItem));

            // Synced pet companion (species_id) from Pet Arena
            const char* petStart = nullptr;
            const char* petEnd = nullptr;
            if (findNestedObjectBounds(p, end, "pet_companion", petStart, petEnd)) {
                char petSp[domain::kMaxHeroTypeLen]{};
                extractStringField(petStart, petEnd, "species_id", petSp, sizeof(petSp));
                if (petSp[0] != '\0') {
                    copyStr(child.petSpecies, sizeof(child.petSpecies), petSp);
                }
            }

            // Synced Pet Pack / Collection from Companion PWA (AI CDN plates only).
            // Identity is per pet (pet_id, else species + source_quest_id) — two pets of
            // one species are two plates. Over cap: active_pet_id entry + first 15.
            child.petCollectionCount = 0;
            std::memset(child.petCollectionL1Url, 0, sizeof(child.petCollectionL1Url));
            std::memset(child.petCollectionPetKey, 0, sizeof(child.petCollectionPetKey));
            child.activePetKey[0] = '\0';
            char activePetId[48]{};
            extractStringField(p, end, "active_pet_id", activePetId, sizeof(activePetId));
            bool activeInPack = false;
            const char* petColKey = findFieldInObject(p, end, "pet_collection");
            if (petColKey) {
                const char* arr = std::strchr(petColKey, '[');
                const char* arrEnd = arr && arr < end ? scanJsonContainerEnd(arr, end) : nullptr;
                if (arr && arrEnd) {
                    const char* pp = arr + 1;
                    while (pp < arrEnd) {
                        while (pp < arrEnd && *pp != '{') ++pp;
                        if (pp >= arrEnd) break;
                        const char* objEnd = scanJsonContainerEnd(pp, arrEnd);
                        if (!objEnd) break;
                        char species[domain::kMaxHeroTypeLen] = {0};
                        char l1Url[domain::kMaxPetPlateUrlLen] = {0};
                        char petId[48] = {0};
                        char sourceQuest[domain::kMaxQuestIdLen] = {0};
                        char l1Sha[72] = {0};
                        extractStringField(pp, objEnd, "species_id", species, sizeof(species));
                        extractStringField(pp, objEnd, "l1_url", l1Url, sizeof(l1Url));
                        extractStringField(pp, objEnd, "pet_id", petId, sizeof(petId));
                        extractStringField(pp, objEnd, "source_quest_id", sourceQuest,
                                           sizeof(sourceQuest));
                        extractStringField(pp, objEnd, "l1_sha256", l1Sha, sizeof(l1Sha));
                        const uint32_t l1Bytes = extractUintField(pp, objEnd, "l1_bytes", 0);
                        pp = objEnd + 1;
                        if (species[0] == '\0' || !isRealPetPlateUrl(l1Url)) continue;
                        char key[domain::kMaxPetKeyLen]{};
                        domain::makePetPlateKey(key, sizeof(key), petId, child.childId, species,
                                                sourceQuest);
                        bool exists = false;
                        for (uint8_t pi = 0; pi < child.petCollectionCount; ++pi) {
                            if (std::strcmp(child.petCollectionPetKey[pi], key) == 0) {
                                exists = true;
                                break;
                            }
                        }
                        if (exists) continue;
                        const bool isActive =
                            activePetId[0] != '\0' && !activeInPack &&
                            (std::strcmp(petId, activePetId) == 0 ||
                             (petId[0] == '\0' && std::strcmp(species, activePetId) == 0));
                        uint8_t idx = child.petCollectionCount;
                        if (idx >= domain::kMaxPetCollectionPerChild) {
                            if (!isActive) continue;
                            // Active pet past the cap replaces the 16th shelf entry.
                            idx = static_cast<uint8_t>(domain::kMaxPetCollectionPerChild - 1);
                        } else {
                            child.petCollectionCount++;
                        }
                        copyStr(child.petCollection[idx], sizeof(child.petCollection[idx]), species);
                        copyStr(child.petCollectionL1Url[idx], sizeof(child.petCollectionL1Url[idx]),
                                l1Url);
                        copyStr(child.petCollectionPetKey[idx],
                                sizeof(child.petCollectionPetKey[idx]), key);
                        rememberPetPlateMetaUnlocked(key, l1Sha, l1Bytes);
                        if (isActive) {
                            activeInPack = true;
                            copyStr(child.activePetKey, sizeof(child.activePetKey), key);
                        }
                    }
                }
            }
            // active_pet_id naming a species (older PWA) when entries carry pet_ids.
            if (!activeInPack && activePetId[0] != '\0') {
                for (uint8_t pi = 0; pi < child.petCollectionCount; ++pi) {
                    if (std::strcmp(child.petCollection[pi], activePetId) == 0) {
                        copyStr(child.activePetKey, sizeof(child.activePetKey),
                                child.petCollectionPetKey[pi]);
                        activeInPack = true;
                        break;
                    }
                }
            }
            // Also accept pet_companion.l1_url as a single-pet pack entry.
            {
                const char* petStart = nullptr;
                const char* petEnd = nullptr;
                if (findNestedObjectBounds(p, end, "pet_companion", petStart, petEnd)) {
                    char companionL1[domain::kMaxPetPlateUrlLen]{};
                    char companionPetId[48]{};
                    char companionQuest[domain::kMaxQuestIdLen]{};
                    char companionSha[72]{};
                    extractStringField(petStart, petEnd, "l1_url", companionL1, sizeof(companionL1));
                    extractStringField(petStart, petEnd, "pet_id", companionPetId,
                                       sizeof(companionPetId));
                    extractStringField(petStart, petEnd, "source_quest_id", companionQuest,
                                       sizeof(companionQuest));
                    extractStringField(petStart, petEnd, "l1_sha256", companionSha,
                                       sizeof(companionSha));
                    const uint32_t companionBytes = extractUintField(petStart, petEnd, "l1_bytes", 0);
                    if (child.petSpecies[0] && isRealPetPlateUrl(companionL1)) {
                        char key[domain::kMaxPetKeyLen]{};
                        domain::makePetPlateKey(key, sizeof(key), companionPetId, child.childId,
                                                child.petSpecies, companionQuest);
                        int match = -1;
                        for (uint8_t pi = 0; pi < child.petCollectionCount; ++pi) {
                            const bool sameKey = std::strcmp(child.petCollectionPetKey[pi], key) == 0;
                            // No pet_id on the companion: legacy species match.
                            const bool sameSpecies = companionPetId[0] == '\0' &&
                                std::strcmp(child.petCollection[pi], child.petSpecies) == 0;
                            if (sameKey || sameSpecies) {
                                match = pi;
                                break;
                            }
                        }
                        if (match >= 0) {
                            if (child.petCollectionL1Url[match][0] == '\0') {
                                copyStr(child.petCollectionL1Url[match],
                                        sizeof(child.petCollectionL1Url[match]), companionL1);
                            }
                            if (!child.activePetKey[0]) {
                                copyStr(child.activePetKey, sizeof(child.activePetKey),
                                        child.petCollectionPetKey[match]);
                            }
                        } else {
                            uint8_t idx = child.petCollectionCount;
                            if (idx >= domain::kMaxPetCollectionPerChild) {
                                idx = static_cast<uint8_t>(domain::kMaxPetCollectionPerChild - 1);
                            } else {
                                child.petCollectionCount++;
                            }
                            copyStr(child.petCollection[idx], sizeof(child.petCollection[idx]),
                                    child.petSpecies);
                            copyStr(child.petCollectionL1Url[idx],
                                    sizeof(child.petCollectionL1Url[idx]), companionL1);
                            copyStr(child.petCollectionPetKey[idx],
                                    sizeof(child.petCollectionPetKey[idx]), key);
                            rememberPetPlateMetaUnlocked(key, companionSha, companionBytes);
                            if (!child.activePetKey[0]) {
                                copyStr(child.activePetKey, sizeof(child.activePetKey), key);
                            }
                        }
                    }
                }
            }
            if (child.petSpecies[0] == '\0' && child.petCollectionCount > 0) {
                copyStr(child.petSpecies, sizeof(child.petSpecies), child.petCollection[0]);
            }

            const domain::ChildProfile* existing = findChildUnlocked(child.childId);
            if (existing) {
                // High-water mark for points: do not regress if Hub completed quests locally.
                // Exception: PWA cycle settle (raw >= economy ceiling → normalized 0) must win.
                const bool cycleSettle =
                    pointsRaw >= domain::PointLedger::TOTAL_HOUSEHOLD_ECONOMY &&
                    child.currentPoints == 0;
                if (!cycleSettle && existing->currentPoints > child.currentPoints) {
                    child.currentPoints = existing->currentPoints;
                }
                child.heroStage = domain::effectiveHeroStage(child.heroStage, child.currentPoints);
            }
            {
                const char* invKey = findFieldInObject(p, end, "inventory");
                if (invKey) {
                    const char* arr = std::strchr(invKey, '[');
                    if (arr && arr < end) {
                        const char* ip = arr;
                        while (child.inventoryCount < domain::kMaxInventoryItems && ip && ip < end) {
                            const char* q1 = std::strchr(ip, '"');
                            if (!q1 || q1 >= end) break;
                            const char* q2 = std::strchr(q1 + 1, '"');
                            if (!q2 || q2 > end) break;
                            size_t len = static_cast<size_t>(q2 - (q1 + 1));
                            if (len >= domain::kMaxCosmeticIdLen) len = domain::kMaxCosmeticIdLen - 1;
                            if (len > 0) {
                                std::memcpy(child.inventory[child.inventoryCount], q1 + 1, len);
                                child.inventory[child.inventoryCount][len] = '\0';
                                child.inventoryCount++;
                            }
                            ip = q2 + 1;
                            // Stop at end of array
                            const char* close = std::strchr(q1, ']');
                            if (close && close < q2) break;
                            if (std::strchr(ip, ']') && (!std::strchr(ip, '"') || std::strchr(ip, ']') < std::strchr(ip, '"'))) {
                                break;
                            }
                        }
                    }
                }
            }

            const char* questsKey = findFieldInObject(p, end, "quests");
            if (questsKey) {
                const char* qArr = std::strchr(questsKey, '[');
                if (qArr && qArr < end) {
                    const char* qp = qArr;
                    while ((qp = std::strchr(qp, '{')) != nullptr && qp < end &&
                           child.questCount < domain::kMaxQuestsPerChild) {
                        // Balanced braces — evolution nests assets{} and must not truncate the quest.
                        int qDepth = 0;
                        const char* qEnd = nullptr;
                        for (const char* scan = qp; scan < end && *scan; ++scan) {
                            if (*scan == '{') ++qDepth;
                            else if (*scan == '}') {
                                --qDepth;
                                if (qDepth == 0) {
                                    qEnd = scan;
                                    break;
                                }
                            }
                        }
                        if (!qEnd) break;
                        domain::QuestInfo quest = domain::QuestInfo::makeEmpty();
                        extractStringField(qp, qEnd, "quest_id", quest.questId, sizeof(quest.questId));
                        if (quest.questId[0] == '\0') {
                            extractStringField(qp, qEnd, "task_id", quest.questId, sizeof(quest.questId));
                        }
                        extractStringField(qp, qEnd, "quest_name", quest.questName, sizeof(quest.questName));
                        if (quest.questName[0] == '\0') {
                            extractStringField(qp, qEnd, "name", quest.questName, sizeof(quest.questName));
                        }
                        quest.points =
                            extractUintField(qp, qEnd, "points",
                                             extractUintField(qp, qEnd, "base_points", 50));
                        if (quest.points == 0 || quest.points > domain::kMilestoneMaxPoints) {
                            quest.points = 50;
                        }
                        quest.startTime = extractUintField(qp, qEnd, "start_time", 0);
                        // Parent rescheduled (different start_time) → drop timeout suppress.
                        // Same timed-out occurrence revived by stale sync → keep hub rolled/zero.
                        if (quest.questId[0] != '\0' && quest.startTime != 0) {
                            if (isTimedOutSuppressedUnlocked(quest.questId, quest.startTime)) {
                                const domain::QuestInfo* exQ =
                                    existing ? existing->findQuestById(quest.questId) : nullptr;
                                quest.startTime = exQ ? exQ->startTime : 0;
                            } else {
                                clearTimedOutSuppressIfRescheduledUnlocked(quest.questId,
                                                                           quest.startTime);
                            }
                        }
                        quest.repeatWeekdays = static_cast<uint8_t>(
                            extractUintField(qp, qEnd, "repeat_weekdays", 0) & 0x7Fu);
                        if (!findFieldInObject(qp, qEnd, "tz_offset_minutes") && m_hasHouseholdTz) {
                            // Quest scheduled in household local time when it carries no own tz.
                            quest.tzOffsetMinutes = m_householdTzOffsetMinutes;
                        } else {
                            const int32_t tz = extractIntField(qp, qEnd, "tz_offset_minutes", 0);
                            if (tz < -14 * 60) {
                                quest.tzOffsetMinutes = static_cast<int16_t>(-14 * 60);
                            } else if (tz > 14 * 60) {
                                quest.tzOffsetMinutes = static_cast<int16_t>(14 * 60);
                            } else {
                                quest.tzOffsetMinutes = static_cast<int16_t>(tz);
                            }
                        }
                        quest.hasVoiceNote = extractBoolField(qp, qEnd, "has_voice_note", false);
                        quest.isCompleted = extractBoolField(qp, qEnd, "is_completed", false);
                        if (!quest.isCompleted && existing) {
                            const domain::QuestInfo* exQ = existing->findQuestById(quest.questId);
                            // Add-Wins CRDT for *one-shot* only (same start_time): do not
                            // regress hub NFC completion when PWA sends a stale false.
                            // Recurring must trust PWA — sticky true on a rolled occurrence
                            // permanently blocks tomorrow's due/auto-wake.
                            if (exQ && exQ->isCompleted && exQ->startTime == quest.startTime &&
                                quest.repeatWeekdays == 0) {
                                quest.isCompleted = true;
                            }
                        }
                        extractStringField(qp, qEnd, "voice_note_id", quest.voiceNoteId,
                                           sizeof(quest.voiceNoteId));
                        {
                            // Prefer minutes; accept legacy estimate_seconds (ceil → minutes).
                            uint32_t est = extractUintField(
                                qp, qEnd, "estimate_duration_minutes", 0);
                            if (est == 0) {
                                const uint32_t estSec =
                                    extractUintField(qp, qEnd, "estimate_seconds", 0);
                                if (estSec > 0) {
                                    est = (estSec + 59U) / 60U;
                                } else {
                                    est = 15;
                                }
                            }
                            quest.estimateDurationMinutes = static_cast<uint16_t>(
                                est == 0 ? 15 : (est > 240 ? 240 : est));
                        }
                        parseQuestEvolutionMeta(qp, qEnd, quest.evolution);
                        if (existing) {
                            const domain::QuestInfo* exQ = existing->findQuestById(quest.questId);
                            if (exQ && (exQ->evolution.inCollection || exQ->isCompleted)) {
                                if (quest.evolution.schemaVersion == 0 && exQ->evolution.schemaVersion != 0) {
                                    quest.evolution = exQ->evolution;
                                }
                                quest.evolution.inCollection = true;
                            }
                        }
                        if (quest.questId[0] != '\0' && quest.questName[0] != '\0') {
                            child.quests[child.questCount++] = quest;
                        }
                        qp = qEnd + 1;
                    }
                }
            }

            if (child.childId[0] != '\0') {
                // Defense in depth: PWA owns roster uniqueness, but a buggy/old client
                // can still ship two slots that look identical on the glass. Keep the
                // first child_id and the first case-insensitive name in this snapshot
                // (trim so "stephen" / "stephen " collapse).
                bool skip = false;
                for (size_t di = 0; di < nextCount; ++di) {
                    if (std::strcmp(nextChildren[di].childId, child.childId) == 0) {
                        skip = true;
                        break;
                    }
                    if (childNamesEqualIgnoreCaseTrimmed(nextChildren[di].name, child.name)) {
                        skip = true;
                        break;
                    }
                }
                if (!skip) {
                    ++nextCount;
                }
            }
            p = end + 1;
        }

        // Mid-Executing protect: PWA nextReminderUnixSeconds rolls start_time forward once
        // today's reminder is past. A sync after the first kid NFC-finishes would otherwise
        // orphan remaining cohort mates (start_time mismatch → Ignored band / dismiss).
        // Pin active cohort occurrence + keep hub-local completions for that window.
        for (size_t ai = 0; ai < kMaxActiveQuests; ++ai) {
            const ActiveQuestRef& slot = m_activeQuests[ai];
            if (!slot.active || slot.questId[0] == '\0' || slot.cohortStartTime == 0) {
                continue;
            }
            for (size_t ci = 0; ci < nextCount; ++ci) {
                domain::ChildProfile& child = nextChildren[ci];
                domain::QuestInfo* q = nullptr;
                for (uint8_t qi = 0; qi < child.questCount; ++qi) {
                    if (std::strcmp(child.quests[qi].questId, slot.questId) == 0) {
                        q = &child.quests[qi];
                        break;
                    }
                }
                if (!q) continue;
                if (q->startTime != slot.cohortStartTime) {
                    q->startTime = slot.cohortStartTime;
                }
                const domain::ChildProfile* existing = findChildUnlocked(child.childId);
                if (existing) {
                    const domain::QuestInfo* exQ = existing->findQuestById(slot.questId);
                    if (exQ && exQ->isCompleted && exQ->startTime == slot.cohortStartTime) {
                        q->isCompleted = true;
                    }
                }
            }
        }

        // Empty children[] is still a valid sync (opens boot gate; hub waits for kids).
        // Full replace: wipe slots beyond nextCount so deleted profiles cannot linger in RAM.
        m_childCount = nextCount;
        for (size_t i = 0; i < nextCount; ++i) {
            m_children[i] = nextChildren[i];
        }
        for (size_t i = nextCount; i < domain::kMaxChildren; ++i) {
            // In-place clear — no ~3KB makeEmpty() temporary on the caller stack.
            std::memset(&m_children[i], 0, sizeof(m_children[i]));
            m_children[i].heroStage = 1;
        }

        if (m_focusedChildId[0] != '\0') {
            bool focusStillPresent = false;
            for (size_t i = 0; i < nextCount; ++i) {
                if (std::strcmp(m_children[i].childId, m_focusedChildId) == 0) {
                    focusStillPresent = true;
                    break;
                }
            }
            if (!focusStillPresent) {
                m_focusedChildId[0] = '\0';
                for (size_t ai = 0; ai < kMaxActiveQuests; ++ai) {
                    m_activeQuests[ai] = ActiveQuestRef{};
                }
            }
        }

        // Optional top-level weekend_boss object.
        m_weekendBoss = domain::WeekendBossState::makeEmpty();
        const char* bossKey = std::strstr(json, "\"weekend_boss\"");
        if (bossKey) {
            const char* brace = std::strchr(bossKey, '{');
            if (brace) {
                const char* bEnd = std::strchr(brace, '}');
                if (bEnd) {
                    extractStringField(brace, bEnd, "id", m_weekendBoss.id, sizeof(m_weekendBoss.id));
                    extractStringField(brace, bEnd, "name", m_weekendBoss.name, sizeof(m_weekendBoss.name));
                    if (m_weekendBoss.name[0] == '\0') {
                        std::strncpy(m_weekendBoss.name, "Messy Monster", sizeof(m_weekendBoss.name) - 1);
                    }
                    extractStringField(brace, bEnd, "episode_title", m_weekendBoss.episodeTitle,
                                       sizeof(m_weekendBoss.episodeTitle));
                    m_weekendBoss.hpMax = extractUintField(brace, bEnd, "hp_max", 5000);
                    if (m_weekendBoss.hpMax == 0) m_weekendBoss.hpMax = 5000;
                    m_weekendBoss.hp = extractUintField(brace, bEnd, "hp", m_weekendBoss.hpMax);
                    if (m_weekendBoss.hp > m_weekendBoss.hpMax) m_weekendBoss.hp = m_weekendBoss.hpMax;
                    m_weekendBoss.comboActive = extractBoolField(brace, bEnd, "combo_active", false);
                    m_weekendBoss.defeated = m_weekendBoss.hp == 0 ||
                        extractBoolField(brace, bEnd, "defeated", false);
                    m_weekendBoss.active = m_weekendBoss.id[0] != '\0' && m_weekendBoss.hpMax > 0;
                }
            }
        }

        std::free(nextChildren);
        return true;
    }
};

} // namespace tappyheroes::app
