// =============================================================================
// Tappy Heroes — Native Domain & Coordinator Unit Tests (Run on CI without HW)
// Tests: HeroProfile, AntiCheatEngine, PointLedger, QuestBandRegistry, TappyHeroesCoordinator
// =============================================================================

#include <unity.h>
#include <cstdio>
#include "domain/HeroEntities.h"
#include "domain/AntiCheatEngine.h"
#include "domain/PointLedger.h"
#include "app/AppState.h"
#include "domain/QuestBandRegistry.h"
#include "board/AsciiText.h"
#include "hal/ICloudTransport.h"
#include "hal/IOtaUpdateEngine.h"
#include "app/HfmpWire.h"
#include "app/QuestOutbox.h"
#include "app/OtaImageVerifier.h"
#include "app/TappyHeroesCoordinator.h"
#include "../src/app/RemoteDiagLog.cpp"
#include "../src/app/TappyHeroesCoordinator.cpp"

using namespace tappyheroes::domain;
using namespace tappyheroes::hal;
using namespace tappyheroes::app;

// =============================================================================
// Mock HAL Implementations for Unit Testing
// =============================================================================

class MockNfcReader : public INfcReader {
public:
    bool initialize() override {
        initCount++;
        return true;
    }
    bool pollTag(NfcTagResult& outResult, uint32_t) override {
        outResult.detected = mockDetected;
        outResult.uidLength = 7;
        outResult.uid[0] = 0x04; outResult.uid[1] = 0xA1; outResult.uid[2] = 0xB2;
        outResult.uid[3] = 0xC3; outResult.uid[4] = 0xD4; outResult.uid[5] = 0xE5;
        outResult.uid[6] = 0xF6;
        return mockDetected;
    }
    bool readPayload(uint8_t, uint8_t*, size_t) override { return true; }
    bool writePayload(uint8_t, const uint8_t*, size_t) override { return true; }
    bool isOperational() const override { return initCount > 0; }

    bool mockDetected = false;
    uint32_t initCount = 0;
};

class MockAudioEngine : public IAudioEngine {
public:
    bool initialize(int, int, int, uint32_t) override { return true; }
    bool playCue(AudioCue cue) override {
        lastCue = cue;
        cueCount++;
        if (cue == AudioCue::CHORE_SUCCESS) choreSuccessCount++;
        if (cue == AudioCue::STOCK_CHEER) stockCheerCount++;
        if (cue == AudioCue::STOCK_ENCOURAGE) {
            stockEncourageCount++;
            if (holdEncouragePlaying) {
                playing = true;
            }
        }
        return true;
    }
    bool playPcmBuffer(const int16_t*, size_t) override { return true; }
    void setVolume(uint8_t vol) override { volume = vol; }
    bool isPlaying() const override { return playing; }
    void stop() override { playing = false; }
    void finishPlaying() { playing = false; }

    AudioCue lastCue = AudioCue::WELCOME;
    uint32_t cueCount = 0;
    uint32_t choreSuccessCount = 0;
    uint32_t stockCheerCount = 0;
    uint32_t stockEncourageCount = 0;
    uint8_t volume = 80;
    bool playing = false;
    /// When true, STOCK_ENCOURAGE leaves isPlaying() latched until finishPlaying().
    bool holdEncouragePlaying = false;
};

class MockDisplayEngine : public IDisplayEngine {
public:
    bool initialize() override { return true; }
    void showCelebrationScreen(const char* taskName, uint32_t points, uint8_t heroStage = 0,
                               const char* congratsLine = nullptr) override {
        celebrationCount++;
        lastPoints = points;
        lastCelebrationStage = heroStage;
        if (taskName) {
            std::strncpy(lastCelebrationTask, taskName, sizeof(lastCelebrationTask) - 1);
            lastCelebrationTask[sizeof(lastCelebrationTask) - 1] = '\0';
        } else {
            lastCelebrationTask[0] = '\0';
        }
        if (congratsLine && congratsLine[0]) {
            std::strncpy(lastCongratsLine, congratsLine, sizeof(lastCongratsLine) - 1);
            lastCongratsLine[sizeof(lastCongratsLine) - 1] = '\0';
        } else {
            lastCongratsLine[0] = '\0';
        }
        pushUiEvent('C');
    }
    void showBossBanishedScreen(const char*) override { banishedCount++; }
    void showDashboardForChild(const char*, uint32_t, uint32_t, const char*) override {
        dashboardForChildCount++;
    }
    void bindDashboardQuestRow(uint8_t, const char*, const char*, uint32_t, bool) override {
        dashboardQuestRowCount++;
    }
    void showHeroDashboard(const HeroProfile& hero) override {
        dashboardCount++;
        lastLevel = hero.level;
    }
    void showCharacterStandby(const HeroProfile& hero) override {
        standbyCount++;
        lastLevel = hero.level;
    }
    bool bindEvolutionThimg1(const uint8_t* thimg1, size_t len) override {
        evolutionBindCount++;
        lastEvolutionBindLen = len;
        lastEvolutionBindPtr = thimg1;
        return thimg1 != nullptr && len > 0;
    }
    void showCooldownNotice(const char*, uint32_t remainingSec) override {
        cooldownNoticeCount++;
        lastCooldownRemaining = remainingSec;
    }
    void showQuestActiveScreen(const char*, const char*, uint32_t, bool,
                               uint32_t remainingSec = 0,
                               bool showHeroAvatar = true,
                               const void* avatarImg = nullptr,
                               uint32_t originalTotalSec = 0) override {
        // Mirror glass: Magic OTA owns Z-order — Executing must not cover it.
        if (otaProgressActive) return;
        (void)showHeroAvatar;
        lastQuestAvatarImg = avatarImg;
        loadingScreenActive = false;
        questActiveCount++;
        lastQuestRemainingSec = remainingSec;
        lastQuestOriginalTotalSec = originalTotalSec;
        lastQuestPaneCount = 1;
        pushUiEvent('Q');
    }
    void showQuestActivePanes(const QuestActivePane* panes, size_t count) override {
        if (otaProgressActive) return;
        loadingScreenActive = false;
        questActiveCount++;
        lastQuestPaneCount = count;
        lastQuestRemainingSec = (panes && count > 0) ? panes[0].remainingSec : 0;
        lastQuestOriginalTotalSec = (panes && count > 0) ? panes[0].totalSec : 0;
        lastQuestAvatarImg = (panes && count > 0) ? panes[0].avatarImg : nullptr;
        lastQuestPaneAvatar1 = (panes && count > 1) ? panes[1].avatarImg : nullptr;
        pushUiEvent('P');
    }
    void showOtaProgress(uint8_t progressPercent, const char* statusMsg) override {
        otaProgressActive = true;
        otaShowCount++;
        lastOtaPercent = progressPercent;
        if (statusMsg) {
            std::strncpy(lastOtaStatus, statusMsg, sizeof(lastOtaStatus) - 1);
            lastOtaStatus[sizeof(lastOtaStatus) - 1] = '\0';
        }
        pushUiEvent('O');
    }
    void hideOtaProgress() override {
        otaProgressActive = false;
        otaHideCount++;
    }
    bool isOtaProgressActive() const override { return otaProgressActive; }
    const void* bindAvatarThimg1Slot(uint8_t slot, const uint8_t* thimg1, size_t len) override {
        if (slot >= 4 || !thimg1 || len == 0) return nullptr;
        lastAvatarSlotBind = slot;
        lastAvatarSlotLen = len;
        // Stable fake dsc pointer per slot (tests only compare non-null / identity).
        avatarSlotTokens[slot] = reinterpret_cast<const void*>(
            static_cast<uintptr_t>(0xA100u + slot));
        (void)thimg1;
        return avatarSlotTokens[slot];
    }
    void showWifiSetupQr(const char*) override {}
    void showCollectionScreen(const char*) override { collectionShowCount++; }
    void clearCollectionPlates() override {
        collectionPlateCount = 0;
        collectionPlaceholderCount = 0;
        collectionSpotlight = 0xFF;
    }
    const void* bindCollectionThimg1Slot(uint8_t slot, const uint8_t* thimg1, size_t len) override {
        if (slot >= 16 || !thimg1 || len == 0) return nullptr;
        collectionSlotData[slot] = thimg1;
        return thimg1;
    }
    void bindCollectionPlate(uint8_t, const void*) override { collectionPlateCount++; }
    void bindCollectionPlaceholder(uint8_t) override { collectionPlaceholderCount++; }
    void setCollectionSpotlight(uint8_t index) override { collectionSpotlight = index; }
    bool consumeCollectionKidTap(char* outChildId, size_t outLen) override {
        if (!pendingCollectionTap[0] || !outChildId || outLen == 0) return false;
        std::strncpy(outChildId, pendingCollectionTap, outLen - 1);
        outChildId[outLen - 1] = '\0';
        pendingCollectionTap[0] = '\0';
        return true;
    }
    void showHeroLoadingScreen() override {
        loadingScreenCount++;
        loadingScreenActive = true;
    }
    bool isLoadingScreenActive() const override {
        // Mirror LvglDisplayAdapter: Loading is "active" only when no Executing modal.
        return loadingScreenActive && questActiveCount == 0;
    }
    void setLoadingStatusText(const char* text) override {
        if (text) {
            std::strncpy(lastLoadingText, text, sizeof(lastLoadingText) - 1);
            lastLoadingText[sizeof(lastLoadingText) - 1] = '\0';
        }
    }
    void setLoadingTimingUtc(uint32_t utcEpoch) override {
        lastTimingUtc = utcEpoch;
        timingUtcBindCount++;
    }
    void bindLoadingKidRow(uint8_t index, const char* kidName, const char* questName,
                           const char* whenLabel, bool dueNow,
                           const void* avatarImg = nullptr,
                           const char* childId = nullptr,
                           uint32_t questStartEpoch = 0) override {
        (void)index;
        (void)kidName;
        lastLoadingKidAvatarImg = avatarImg;
        (void)childId;
        loadingKidBindCount++;
        lastQuestDueNow = dueNow;
        lastQuestStartEpoch = questStartEpoch;
        if (questName) {
            std::strncpy(lastLoadingQuestName, questName, sizeof(lastLoadingQuestName) - 1);
            lastLoadingQuestName[sizeof(lastLoadingQuestName) - 1] = '\0';
        } else {
            lastLoadingQuestName[0] = '\0';
        }
        if (whenLabel) {
            std::strncpy(lastLoadingWhenLabel, whenLabel, sizeof(lastLoadingWhenLabel) - 1);
            lastLoadingWhenLabel[sizeof(lastLoadingWhenLabel) - 1] = '\0';
        } else {
            lastLoadingWhenLabel[0] = '\0';
        }
    }
    bool consumeWokeFromEnergySaving() override {
        if (!wokeFromEnergySaving) return false;
        wokeFromEnergySaving = false;
        return true;
    }
    void setBacklightBrightness(uint8_t) override {}
    void update() override {}

    bool otaProgressActive = false;
    uint32_t otaShowCount = 0;
    uint32_t otaHideCount = 0;
    uint8_t lastOtaPercent = 0;
    char lastOtaStatus[96]{};
    uint32_t celebrationCount = 0;
    uint8_t lastCelebrationStage = 0;
    char lastCongratsLine[48]{};
    char lastCelebrationTask[48]{};
    uint32_t banishedCount = 0;
    uint32_t dashboardCount = 0;
    uint32_t dashboardForChildCount = 0;
    uint32_t dashboardQuestRowCount = 0;
    uint32_t standbyCount = 0;
    uint32_t evolutionBindCount = 0;
    size_t lastEvolutionBindLen = 0;
    const uint8_t* lastEvolutionBindPtr = nullptr;
    uint32_t questActiveCount = 0;
    uint32_t lastQuestRemainingSec = 0;
    uint32_t lastQuestOriginalTotalSec = 0;
    size_t lastQuestPaneCount = 0;
    const void* lastQuestAvatarImg = nullptr;
    const void* lastQuestPaneAvatar1 = nullptr;
    const void* lastLoadingKidAvatarImg = nullptr;
    uint8_t lastAvatarSlotBind = 0xFF;
    uint32_t collectionShowCount = 0;
    uint32_t collectionPlateCount = 0;
    uint32_t collectionPlaceholderCount = 0;
    uint8_t collectionSpotlight = 0xFF;
    const uint8_t* collectionSlotData[16]{};
    char pendingCollectionTap[40]{};
    size_t lastAvatarSlotLen = 0;
    const void* avatarSlotTokens[4]{};
    uint32_t cooldownNoticeCount = 0;
    uint32_t loadingScreenCount = 0;
    bool loadingScreenActive = false;
    char lastLoadingText[64]{};
    uint32_t loadingKidBindCount = 0;
    uint32_t timingUtcBindCount = 0;
    uint32_t lastTimingUtc = 0;
    uint32_t lastQuestStartEpoch = 0;
    bool lastQuestDueNow = false;
    char lastLoadingQuestName[48]{};
    char lastLoadingWhenLabel[48]{};
    bool wokeFromEnergySaving = false;
    uint32_t lastPoints = 0;
    uint8_t lastLevel = 0;
    uint32_t lastCooldownRemaining = 0;
    bool lastPairingState = false;
    char lastPairedPhoneName[48]{};
    ActiveParentsDisplayState lastActiveParents{};
    uint32_t activeParentsUpdateCount = 0;

    void setPairingState(bool paired, const char* phoneName = nullptr) override {
        lastPairingState = paired;
        if (phoneName && phoneName[0]) {
            std::strncpy(lastPairedPhoneName, phoneName, sizeof(lastPairedPhoneName) - 1);
            lastPairedPhoneName[sizeof(lastPairedPhoneName) - 1] = '\0';
        } else {
            lastPairedPhoneName[0] = '\0';
        }
    }

    void setActiveParentsState(const ActiveParentsDisplayState& st) override {
        lastActiveParents = st;
        ++activeParentsUpdateCount;
    }
    /// Order of glass paints: 'C'=celebration, 'Q'=solo Executing, 'P'=multi panes.
    char uiEventSeq[32]{};
    size_t uiEventCount = 0;

    void pushUiEvent(char code) {
        if (uiEventCount + 1 < sizeof(uiEventSeq)) {
            uiEventSeq[uiEventCount++] = code;
            uiEventSeq[uiEventCount] = '\0';
        }
    }
};

class MockStorageService : public IStorageService {
public:
    bool initialize() override { return true; }
    bool saveHeroProfile(const HeroProfile& profile) override {
        savedHero = profile;
        hasSavedHero = true;
        return true;
    }
    bool loadHeroProfile(HeroProfile& outProfile) override {
        loadHeroProfileCount++;
        if (!hasSavedHero) return false;
        outProfile = savedHero;
        return true;
    }
    bool appendTaskRecord(const CompletedTaskRecord& record) override {
        if (recordCount < kMaxRecords) {
            records[recordCount++] = record;
        } else {
            // Drop oldest like NVS ring.
            for (size_t i = 1; i < kMaxRecords; ++i) {
                records[i - 1] = records[i];
            }
            records[kMaxRecords - 1] = record;
        }
        lastRecord = record;
        if (record.recordId > lastRecordId) lastRecordId = record.recordId;
        return true;
    }
    size_t getUnsyncedRecords(CompletedTaskRecord* outArray, size_t maxCount) override {
        if (!outArray || maxCount == 0) return 0;
        size_t n = 0;
        for (size_t i = 0; i < recordCount && n < maxCount; ++i) {
            if (records[i].syncedWithCloud == 0) {
                outArray[n++] = records[i];
            }
        }
        return n;
    }
    bool markRecordsSynced(uint32_t upToRecordId) override {
        for (size_t i = 0; i < recordCount; ++i) {
            if (records[i].recordId <= upToRecordId) {
                records[i].syncedWithCloud = 1;
            }
        }
        if (lastRecord.recordId <= upToRecordId) {
            lastRecord.syncedWithCloud = 1;
        }
        return true;
    }
    bool markRecordSyncedById(uint32_t recordId) override {
        bool found = false;
        for (size_t i = 0; i < recordCount; ++i) {
            if (records[i].recordId == recordId) {
                records[i].syncedWithCloud = 1;
                found = true;
            }
        }
        if (lastRecord.recordId == recordId) {
            lastRecord.syncedWithCloud = 1;
            found = true;
        }
        return found;
    }
    uint32_t getLastRecordId() override { return lastRecordId; }
    bool saveBandRegistry(const void* data, size_t size) override {
        if (size <= sizeof(bandBuffer)) {
            std::memcpy(bandBuffer, data, size);
            bandBufferSize = size;
            return true;
        }
        return false;
    }
    bool loadBandRegistry(void* outData, size_t maxSize, size_t& outReadSize) override {
        loadBandRegistryCount++;
        if (bandBufferSize > 0 && maxSize >= bandBufferSize) {
            std::memcpy(outData, bandBuffer, bandBufferSize);
            outReadSize = bandBufferSize;
            return true;
        }
        outReadSize = 0;
        return false;
    }
    bool saveHouseholdConfig(const char* householdId, const char* brokerUri) override {
        if (householdId) std::strncpy(savedHhId, householdId, sizeof(savedHhId) - 1);
        if (brokerUri) std::strncpy(savedBrokerUri, brokerUri, sizeof(savedBrokerUri) - 1);
        return true;
    }
    bool loadHouseholdConfig(char* outHh, size_t maxHh, char* outUri, size_t maxUri) override {
        if (outHh && maxHh > 0) std::strncpy(outHh, savedHhId, maxHh - 1);
        if (outUri && maxUri > 0) std::strncpy(outUri, savedBrokerUri, maxUri - 1);
        return true;
    }
        bool saveConfigVersion(uint32_t version) override {
        configVersion = version;
        hasConfigVersion = true;
        return true;
    }
    bool loadConfigVersion(uint32_t& outVersion) override {
        if (!hasConfigVersion) return false;
        outVersion = configVersion;
        return true;
    }
    bool saveHouseholdSnapshot(const void* data, size_t size) override {
        if (!data || size == 0 || size > sizeof(householdSnapshot)) return false;
        std::memcpy(householdSnapshot, data, size);
        householdSnapshotSize = size;
        return true;
    }
    bool loadHouseholdSnapshot(void* outData, size_t maxSize, size_t& outReadSize) override {
        loadHouseholdSnapshotCount++;
        outReadSize = 0;
        if (householdSnapshotSize == 0 || !outData || maxSize < householdSnapshotSize) return false;
        std::memcpy(outData, householdSnapshot, householdSnapshotSize);
        outReadSize = householdSnapshotSize;
        return true;
    }
    bool saveOwnerClientId(const char* clientId) override {
        if (!clientId || clientId[0] == '\0') {
            ownerClientId[0] = '\0';
            return true;
        }
        std::strncpy(ownerClientId, clientId, sizeof(ownerClientId) - 1);
        ownerClientId[sizeof(ownerClientId) - 1] = '\0';
        return true;
    }
    bool loadOwnerClientId(char* outClientId, size_t maxLen) override {
        loadOwnerClientIdCount++;
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        if (ownerClientId[0] == '\0') return false;
        std::strncpy(outClientId, ownerClientId, maxLen - 1);
        outClientId[maxLen - 1] = '\0';
        return true;
    }
    bool savePairedPhoneName(const char* phoneName) override {
        savePairedPhoneNameCount++;
        if (!phoneName || phoneName[0] == '\0') {
            pairedPhoneName[0] = '\0';
            return true;
        }
        std::strncpy(pairedPhoneName, phoneName, sizeof(pairedPhoneName) - 1);
        pairedPhoneName[sizeof(pairedPhoneName) - 1] = '\0';
        return true;
    }
    bool loadPairedPhoneName(char* outPhoneName, size_t maxLen) override {
        loadPairedPhoneNameCount++;
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        if (pairedPhoneName[0] == '\0') return false;
        std::strncpy(outPhoneName, pairedPhoneName, maxLen - 1);
        outPhoneName[maxLen - 1] = '\0';
        return true;
    }
    bool saveCoParentClientId(const char* clientId) override {
        if (!clientId || clientId[0] == '\0') {
            coParentClientId[0] = '\0';
            return true;
        }
        std::strncpy(coParentClientId, clientId, sizeof(coParentClientId) - 1);
        coParentClientId[sizeof(coParentClientId) - 1] = '\0';
        return true;
    }
    bool loadCoParentClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        if (coParentClientId[0] == '\0') return false;
        std::strncpy(outClientId, coParentClientId, maxLen - 1);
        outClientId[maxLen - 1] = '\0';
        return true;
    }
    bool saveCoParentPhoneName(const char* phoneName) override {
        if (!phoneName || phoneName[0] == '\0') {
            coParentPhoneName[0] = '\0';
            return true;
        }
        std::strncpy(coParentPhoneName, phoneName, sizeof(coParentPhoneName) - 1);
        coParentPhoneName[sizeof(coParentPhoneName) - 1] = '\0';
        return true;
    }
    bool loadCoParentPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        if (coParentPhoneName[0] == '\0') return false;
        std::strncpy(outPhoneName, coParentPhoneName, maxLen - 1);
        outPhoneName[maxLen - 1] = '\0';
        return true;
    }
    bool saveHouseholdGeneration(uint32_t gen) override {
        householdGeneration = gen;
        hasHouseholdGeneration = true;
        return true;
    }
    bool loadHouseholdGeneration(uint32_t& outGen) override {
        if (!hasHouseholdGeneration) return false;
        outGen = householdGeneration;
        return true;
    }
    bool saveAppliedLockEpoch(uint32_t epoch) override {
        appliedLockEpoch = epoch;
        hasAppliedLockEpoch = true;
        return true;
    }
    bool loadAppliedLockEpoch(uint32_t& outEpoch) override {
        if (!hasAppliedLockEpoch) return false;
        outEpoch = appliedLockEpoch;
        return true;
    }
    bool saveVoiceCdnCache(const void* data, size_t size) override {
        if (!data || size == 0 || size > sizeof(voiceCdnCache)) {
            voiceCdnCacheSize = 0;
            return size == 0;
        }
        std::memcpy(voiceCdnCache, data, size);
        voiceCdnCacheSize = size;
        return true;
    }
    bool loadVoiceCdnCache(void* outData, size_t maxSize, size_t& outReadSize) override {
        loadVoiceCdnCacheCount++;
        outReadSize = 0;
        if (voiceCdnCacheSize == 0 || !outData || maxSize < voiceCdnCacheSize) return false;
        std::memcpy(outData, voiceCdnCache, voiceCdnCacheSize);
        outReadSize = voiceCdnCacheSize;
        return true;
    }
    bool loadOutboxEpoch(uint32_t& outEpoch) override {
        outEpoch = outboxEpoch;
        return outboxEpoch != 0;
    }
    bool saveOutboxEpoch(uint32_t epoch) override {
        outboxEpoch = epoch;
        return epoch != 0;
    }
    uint32_t outboxEpoch = 0;

    bool factoryReset() override {
        outboxEpoch = 0;
        configVersion = 0;
        hasConfigVersion = false;
        hasSavedHero = false;
        recordCount = 0;
        lastRecordId = 0;
        lastRecord = CompletedTaskRecord{};
        bandBufferSize = 0;
        householdSnapshotSize = 0;
        voiceCdnCacheSize = 0;
        savedHhId[0] = '\0';
        ownerClientId[0] = '\0';
        pairedPhoneName[0] = '\0';
        coParentClientId[0] = '\0';
        coParentPhoneName[0] = '\0';
        householdGeneration = 1;
        hasHouseholdGeneration = false;
        appliedLockEpoch = 0;
        hasAppliedLockEpoch = false;
        return true;
    }

    static constexpr size_t kMaxRecords = 8;
    char pairedPhoneName[48]{};
    char coParentClientId[64]{};
    char coParentPhoneName[48]{};
    uint32_t householdGeneration = 1;
    bool hasHouseholdGeneration = false;
    uint32_t appliedLockEpoch = 0;
    bool hasAppliedLockEpoch = false;
    uint32_t savePairedPhoneNameCount = 0;
    uint32_t loadPairedPhoneNameCount = 0;
    HeroProfile savedHero{};
    bool hasSavedHero = false;
    CompletedTaskRecord records[kMaxRecords]{};
    CompletedTaskRecord lastRecord{};
    size_t recordCount = 0;
    uint32_t lastRecordId = 0;
    uint8_t bandBuffer[2048]{};
    size_t bandBufferSize = 0;
    // ChildProfile ~3KB × 8 + header — must fit HouseholdSnapshotBlob (~24KB after evolution fields).
    uint8_t householdSnapshot[32768]{};
    size_t householdSnapshotSize = 0;
    uint8_t voiceCdnCache[4096]{};
    size_t voiceCdnCacheSize = 0;
    uint32_t configVersion = 0;
    bool hasConfigVersion = false;
    char savedHhId[64]{"hh-mock"};
    char savedBrokerUri[128]{"mqtt://mock-broker:1883"};
    char ownerClientId[64]{};
    /// Counters for SoftAP-lean / MQTT-before-TLS boot coverage.
    uint32_t loadHeroProfileCount = 0;
    uint32_t loadBandRegistryCount = 0;
    uint32_t loadHouseholdSnapshotCount = 0;
    uint32_t loadVoiceCdnCacheCount = 0;
    uint32_t loadOwnerClientIdCount = 0;
};



class MockOtaEngine : public IOtaUpdateEngine {
public:
    bool initialize() override {
        initCount++;
        return true;
    }
    OtaState getState() const override { return state; }
    uint8_t getProgressPercent() const override { return 0; }
    const char* getLastError() const override { return lastError; }

    bool checkForUpdate(const char* manifestUrl, OtaManifest& outManifest) override {
        checkCount++;
        if (manifestUrl) {
            std::strncpy(lastManifestUrl, manifestUrl, sizeof(lastManifestUrl) - 1);
        }
        std::memset(&outManifest, 0, sizeof(outManifest));
        if (!checkSucceeds) {
            std::strncpy(lastError, "mock_manifest_failed", sizeof(lastError) - 1);
            state = OtaState::FAILED;
            return false;
        }
        std::strncpy(outManifest.version, "9.9.9", sizeof(outManifest.version) - 1);
        std::strncpy(outManifest.downloadUrl, resolvedBinaryUrl,
                     sizeof(outManifest.downloadUrl) - 1);
        outManifest.sizeBytes = 1024;
        std::strncpy(outManifest.sha256, manifestSha, sizeof(outManifest.sha256) - 1);
        state = OtaState::CHECKING;
        return true;
    }

    bool performUpdateVerified(const char* binaryUrl, const char* expectedSha256Hex,
                               uint32_t expectedBytes,
                               OtaProgressCallback onProgress = nullptr) override {
        verifiedCount++;
        std::strncpy(lastExpectedSha, expectedSha256Hex ? expectedSha256Hex : "",
                     sizeof(lastExpectedSha) - 1);
        lastExpectedBytes = expectedBytes;
        return performUpdate(binaryUrl, onProgress);
    }

    bool performUpdate(const char* binaryUrl, OtaProgressCallback = nullptr) override {
        performCount++;
        if (binaryUrl) {
            std::strncpy(lastBinaryUrl, binaryUrl, sizeof(lastBinaryUrl) - 1);
        }
        if (!performSucceeds) {
            std::strncpy(lastError, "mock_download_failed", sizeof(lastError) - 1);
            state = OtaState::FAILED;
            return false;
        }
        state = OtaState::SUCCESS;
        return true;
    }

    bool confirmRunningFirmwareValid() override {
        confirmCount++;
        return true;
    }
    bool rollbackToPreviousPartition() override { return false; }

    OtaState state = OtaState::IDLE;
    bool checkSucceeds = true;
    bool performSucceeds = true;
    char resolvedBinaryUrl[256]{"https://cdn.kiddoji.com/ota/firmware.bin"};
    char manifestSha[65]{};
    char lastExpectedSha[65]{};
    uint32_t lastExpectedBytes = 0;
    uint32_t verifiedCount = 0;
    char lastManifestUrl[256]{};
    char lastBinaryUrl[256]{};
    char lastError[96]{};
    uint32_t initCount = 0;
    uint32_t checkCount = 0;
    uint32_t performCount = 0;
    uint32_t confirmCount = 0;
};

class MockCloudTransport : public ICloudTransport {
public:
    bool connect(const char*, const char*) override {
        m_connected = true;
        return true;
    }
    void disconnect() override { m_connected = false; }
    bool isConnected() const override { return m_connected; }
    bool isWifiConnected() const override { return m_connected; }

    bool publishTelemetry(const char* topic, const char* jsonPayload) override {
        return publishTelemetry(topic, jsonPayload, 1, false);
    }

    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos) override {
        return publishTelemetry(topic, jsonPayload, qos, false);
    }

    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos, bool retain) override {
        (void)qos;
        if (jsonPayload) {
            if (retain || (topic && (std::strstr(topic, "/pairing") || std::strstr(topic, "/telemetry")))) {
                if (topic) std::strncpy(lastRetainedTopic, topic, sizeof(lastRetainedTopic) - 1);
                std::strncpy(lastRetainedPayload, jsonPayload, sizeof(lastRetainedPayload) - 1);
            } else if (std::strstr(jsonPayload, "\"kind\":\"ota_progress\"")) {
                if (topic) std::strncpy(lastProgressTopic, topic, sizeof(lastProgressTopic) - 1);
                std::strncpy(lastProgressPayload, jsonPayload, sizeof(lastProgressPayload) - 1);
            } else {
                if (topic) std::strncpy(lastPublishedTopic, topic, sizeof(lastPublishedTopic) - 1);
                std::strncpy(lastPublishedPayload, jsonPayload, sizeof(lastPublishedPayload) - 1);
            }
        } else if (topic) {
            std::strncpy(lastPublishedTopic, topic, sizeof(lastPublishedTopic) - 1);
        }
        if (topic && jsonPayload) {
            const size_t slot = historyCount % kHistory;
            std::snprintf(historyTopics[slot], sizeof(historyTopics[slot]), "%s", topic);
            std::snprintf(historyPayloads[slot], sizeof(historyPayloads[slot]), "%s", jsonPayload);
            historyCount++;
        }
        publishCount++;
        return true;
    }

    /// Most recent publish (newest first index 0) whose payload contains `needle`.
    const char* findRecentPayload(const char* needle, size_t nth = 0, const char** outTopic = nullptr) const {
        const size_t n = historyCount < kHistory ? historyCount : kHistory;
        size_t seen = 0;
        for (size_t i = 0; i < n; ++i) {
            const size_t slot = (historyCount - 1 - i) % kHistory;
            if (!needle || std::strstr(historyPayloads[slot], needle)) {
                if (seen++ == nth) {
                    if (outTopic) *outTopic = historyTopics[slot];
                    return historyPayloads[slot];
                }
            }
        }
        return nullptr;
    }

    static constexpr size_t kHistory = 64;
    char historyTopics[kHistory][160]{};
    char historyPayloads[kHistory][4096]{};
    size_t historyCount = 0;

    bool subscribe(const char* topic) override {
        if (topic) std::strncpy(lastSubscribedTopic, topic, sizeof(lastSubscribedTopic) - 1);
        subscribeCount++;
        return true;
    }

    void setMessageHandler(MqttMessageHandler handler, void* userData) override {
        m_handler = handler;
        m_userData = userData;
        setMessageHandlerCount++;
    }

    uint32_t syncNetworkTime() override { return mockEpoch; }
    uint32_t getCurrentEpoch() const override { return mockEpoch; }
    const char* getHubId() const override { return "HF-HUB-84F703B821A4"; }
    const char* getHouseholdId() const override { return m_hhId; }
    void setHouseholdId(const char* hhId) override {
        if (hhId) std::strncpy(m_hhId, hhId, sizeof(m_hhId) - 1);
    }
    void loop() override {}

    void pauseBrokerForHeavyHttps() override {
        pauseBrokerCount++;
        m_brokerPaused = true;
        m_connected = false;
        std::strncpy(m_busyReason, "https", sizeof(m_busyReason) - 1);
    }
    void pauseBrokerForHeavyHttpsReason(const char* reason) override {
        pauseBrokerCount++;
        m_brokerPaused = true;
        m_connected = false;
        std::strncpy(m_busyReason, (reason && reason[0]) ? reason : "https",
                     sizeof(m_busyReason) - 1);
        m_busyReason[sizeof(m_busyReason) - 1] = '\0';
        // Mirror device: last telemetry before pause carries transport.busy_reason.
        char topic[160];
        std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/telemetry", m_hhId,
                      getHubId());
        char payload[320];
        std::snprintf(payload, sizeof(payload),
                      "{\"device_id\":\"%s\",\"firmware_version\":\"test\","
                      "\"transport\":{\"mode\":\"https_lease\",\"busy_reason\":\"%s\",\"lease_age_ms\":0}}",
                      getHubId(), m_busyReason);
        publishTelemetry(topic, payload, 0, false);
    }
    void resumeBrokerAfterHeavyHttps() override {
        resumeBrokerCount++;
        m_brokerPaused = false;
        m_connected = true;
        m_busyReason[0] = '\0';
    }
    void ensureMqttBrokerRunning(bool preemptHttpsLease = false) override {
        ensureBrokerCount++;
        if (m_brokerPaused && !preemptHttpsLease && m_leaseBlocksNonPreempt) {
            return;
        }
        m_brokerPaused = false;
        m_connected = true;
        m_busyReason[0] = '\0';
    }
    bool isMqttBrokerPaused() const override { return m_brokerPaused; }
    const char* httpsLeaseBusyReason() const override {
        return m_brokerPaused ? m_busyReason : "";
    }

    void simulateIncomingMessage(const char* topic, const char* payload) {
        if (m_handler) {
            m_handler(topic, payload, std::strlen(payload), m_userData);
        }
    }

    bool m_connected = false;
    bool m_brokerPaused = false;
    /// When true, ensureMqttBrokerRunning(false) will not clear an active pause (lease).
    bool m_leaseBlocksNonPreempt = false;
    char m_busyReason[24]{};
    uint32_t mockEpoch = 1725580800;
    char m_hhId[64]{"hh-test"};
    char lastPublishedTopic[160]{};
    char lastPublishedPayload[640]{};
    char lastRetainedTopic[160]{};
    char lastRetainedPayload[640]{};
    char lastProgressTopic[160]{};
    char lastProgressPayload[640]{};
    char lastSubscribedTopic[160]{};
    uint32_t publishCount = 0;
    uint32_t subscribeCount = 0;
    uint32_t setMessageHandlerCount = 0;
    uint32_t pauseBrokerCount = 0;
    uint32_t resumeBrokerCount = 0;
    uint32_t ensureBrokerCount = 0;
    MqttMessageHandler m_handler = nullptr;
    void* m_userData = nullptr;
};

// =============================================================================
// Test Cases: Domain Layer
// =============================================================================

void test_hero_profile_defaults() {
    HeroProfile hero = HeroProfile::createDefault(42, "Arthur");
    TEST_ASSERT_TRUE(hero.isValid);
    TEST_ASSERT_EQUAL_UINT16(42, hero.heroId);
    TEST_ASSERT_EQUAL_UINT8(1, hero.level);
    TEST_ASSERT_EQUAL_UINT32(0, hero.currentXp);
    TEST_ASSERT_EQUAL_UINT32(0, hero.totalPoints);
    TEST_ASSERT_EQUAL_STRING("Arthur", hero.name);
}

void test_anticheat_initial_action_allowed() {
    AntiCheatEngine ac;
    uint32_t now = 100000;
    TEST_ASSERT_TRUE(ac.isActionAllowed(1, now, 3600));
    TEST_ASSERT_EQUAL_UINT32(0, ac.getRemainingCooldown(1, now, 3600));
}

void test_anticheat_cooldown_blocks_rapid_actions() {
    AntiCheatEngine ac;
    uint32_t t0 = 100000;
    ac.recordAction(10, t0); // Record morning brushing at t0
    ac.recordAction(10, t0);

    // Attempt 10 minutes later (600s), but required cooldown is 12h (43200s)
    uint32_t t1 = t0 + 600;
    TEST_ASSERT_FALSE(ac.isActionAllowed(10, t1, 43200));
    TEST_ASSERT_EQUAL_UINT32(43200 - 600, ac.getRemainingCooldown(10, t1, 43200));

    // Attempt after 12h + 1 second (43201s)
    uint32_t t2 = t0 + 43201;
    TEST_ASSERT_TRUE(ac.isActionAllowed(10, t2, 43200));
    TEST_ASSERT_EQUAL_UINT32(0, ac.getRemainingCooldown(10, t2, 43200));
}

void test_anticheat_multiple_distinct_habits() {
    AntiCheatEngine ac;
    uint32_t now = 500000;
    ac.recordAction(1, now);
    ac.recordAction(2, now);

    ac.recordAction(1, now); // Habit 1
    ac.recordAction(2, now); // Habit 2

    // Habit 1 & 2 locked
    TEST_ASSERT_FALSE(ac.isActionAllowed(1, now + 10, 3600));
    TEST_ASSERT_FALSE(ac.isActionAllowed(2, now + 10, 3600));

    // Habit 3 never performed, so allowed
    TEST_ASSERT_TRUE(ac.isActionAllowed(3, now + 10, 3600));
}

void test_point_ledger_leveling_formula() {
    HeroProfile hero = HeroProfile::createDefault(1, "Scout");
    TEST_ASSERT_EQUAL_UINT32(100, PointLedger::xpRequiredForLevel(1));
    TEST_ASSERT_EQUAL_UINT32(200, PointLedger::xpRequiredForLevel(2));

    // awardXp mutates XP/level only — totalPoints is not the kid economy SOT
    bool leveled = PointLedger::awardXp(hero, 50);
    TEST_ASSERT_FALSE(leveled);
    TEST_ASSERT_EQUAL_UINT8(1, hero.level);
    TEST_ASSERT_EQUAL_UINT32(50, hero.currentXp);
    TEST_ASSERT_EQUAL_UINT32(0, hero.totalPoints);

    leveled = PointLedger::awardXp(hero, 50);
    TEST_ASSERT_TRUE(leveled);
    TEST_ASSERT_EQUAL_UINT8(2, hero.level);
    TEST_ASSERT_EQUAL_UINT32(0, hero.currentXp);
}

void test_point_ledger_multi_level_jump() {
    HeroProfile hero = HeroProfile::createDefault(1, "Titan");
    bool leveled = PointLedger::awardXp(hero, 350);
    TEST_ASSERT_TRUE(leveled);
    TEST_ASSERT_EQUAL_UINT8(3, hero.level);
    TEST_ASSERT_EQUAL_UINT32(50, hero.currentXp);
}

void test_point_ledger_silent_revocation() {
    HeroProfile hero = HeroProfile::createDefault(1, "Knight");
    PointLedger::awardXp(hero, 150);
    hero.totalPoints = 150; // legacy field only

    PointLedger::revokePoints(hero, 30);
    TEST_ASSERT_EQUAL_UINT32(120, hero.totalPoints);
    TEST_ASSERT_EQUAL_UINT32(20, hero.currentXp);
    TEST_ASSERT_EQUAL_UINT8(2, hero.level);
}

void test_point_ledger_authoritative_balance() {
    HeroProfile hero = HeroProfile::createDefault(1, "Paladin");
    PointLedger::awardXp(hero, 250);
    TEST_ASSERT_EQUAL_UINT8(2, hero.level);

    PointLedger::setAuthoritativeBalance(hero, 14250, 1);
    TEST_ASSERT_EQUAL_UINT32(14250, hero.totalPoints);
    TEST_ASSERT_GREATER_OR_EQUAL_UINT8(2, hero.level);

    PointLedger::setAuthoritativeBalance(hero, 200000, 2);
    TEST_ASSERT_EQUAL_UINT32(0, hero.totalPoints);
    PointLedger::setAuthoritativeBalance(hero, PointLedger::TOTAL_HOUSEHOLD_ECONOMY, 2);
    TEST_ASSERT_EQUAL_UINT32(0, hero.totalPoints);
}

void test_point_ledger_award_settles_at_economy_ceiling() {
    // Ceiling settle is AppState / PWA — awardXp must not invent kid coins.
    HeroProfile hero = HeroProfile::createDefault(1, "Scout");
    PointLedger::setAuthoritativeBalance(hero, 99950, 1);
    PointLedger::awardXp(hero, 100);
    TEST_ASSERT_EQUAL_UINT32(99950, hero.totalPoints);
    TEST_ASSERT_EQUAL_UINT32(0, PointLedger::normalizeChildEconomyPoints(100050));
}

void test_quest_band_registry_normalization_and_lookup() {
    QuestBandRegistry registry;

    // Register with formatted UID
    bool ok = registry.registerOrUpdateBand("04:a1:b2:c3:d4:e5:f6", "child-leo-uuid", "Leo", "dragon_crimson");
    TEST_ASSERT_TRUE(ok);
    TEST_ASSERT_EQUAL_UINT32(1, registry.getBandCount());

    // Lookup with unformatted lowercase UID
    const auto* band = registry.findBandByUid("04a1b2c3d4e5f6");
    TEST_ASSERT_NOT_NULL(band);
    TEST_ASSERT_EQUAL_STRING("04A1B2C3D4E5F6", band->nfcUid);
    TEST_ASSERT_EQUAL_STRING("Leo", band->localNickname);
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", band->childId);
    TEST_ASSERT_EQUAL_STRING("dragon_crimson", band->color);
    TEST_ASSERT_TRUE(band->isActive);

    // Lookup by Child ID
    const auto* bandByChild = registry.findBandByChildId("child-leo-uuid");
    TEST_ASSERT_NOT_NULL(bandByChild);
    TEST_ASSERT_EQUAL_STRING("04A1B2C3D4E5F6", bandByChild->nfcUid);
}

void test_quest_band_registry_sync_json() {
    QuestBandRegistry registry;

    // Exact JSON produced by companion app's QuestBandManager.generateHubSyncPayload()
    const char* syncJson =
        "{\"action\":\"BAND_REGISTRY_SYNC\",\"version\":4,\"timestamp\":1725581200,\"bands\":["
        "{\"nfc_uid\":\"04112233445566\",\"child_id\":\"child-leo-uuid\",\"local_nickname\":\"Leo\",\"color\":\"dragon_crimson\",\"is_active\":true},"
        "{\"nfc_uid\":\"04AABBCCDDEEFF\",\"child_id\":\"child-maya-uuid\",\"local_nickname\":\"Maya\",\"color\":\"emerald_forest\",\"is_active\":true}"
        "]}";

    bool parsed = registry.parseSyncPayloadJson(syncJson);
    TEST_ASSERT_TRUE(parsed);
    TEST_ASSERT_EQUAL_UINT32(4, registry.getSyncVersion());
    TEST_ASSERT_EQUAL_UINT32(1725581200, registry.getLastSyncTimestamp());
    TEST_ASSERT_EQUAL_UINT32(2, registry.getBandCount());

    const auto* leo = registry.findBandByUid("04112233445566");
    TEST_ASSERT_NOT_NULL(leo);
    TEST_ASSERT_EQUAL_STRING("Leo", leo->localNickname);
    TEST_ASSERT_EQUAL_STRING("dragon_crimson", leo->color);

    const auto* maya = registry.findBandByUid("04aabbccddeeff");
    TEST_ASSERT_NOT_NULL(maya);
    TEST_ASSERT_EQUAL_STRING("Maya", maya->localNickname);
    TEST_ASSERT_EQUAL_STRING("emerald_forest", maya->color);
}

void test_quest_band_registry_compact_nvs_roundtrip() {
    QuestBandRegistry registry;
    TEST_ASSERT_TRUE(registry.registerOrUpdateBand(
        "04A1B2C3D4E5F6", "child-leo", "Leo", "dragon_crimson"));
    TEST_ASSERT_TRUE(registry.registerOrUpdateBand(
        "04112233445566", "child-maya", "Maya", "emerald_forest"));

    uint8_t buf[2048];
    size_t n = 0;
    TEST_ASSERT_TRUE(registry.serializeCompact(buf, sizeof(buf), n));
    // Must stay far below full class dump (~3.5KB) so NVS has room for household chunks.
    TEST_ASSERT_TRUE(n < 512);
    TEST_ASSERT_TRUE(n == registry.compactSerializedBytes());

    QuestBandRegistry restored;
    TEST_ASSERT_TRUE(restored.deserializeCompactOrLegacy(buf, n));
    TEST_ASSERT_EQUAL_UINT32(2, restored.getBandCount());
    TEST_ASSERT_NOT_NULL(restored.findBandByUid("04A1B2C3D4E5F6"));
    TEST_ASSERT_EQUAL_STRING("Leo", restored.findBandByUid("04A1B2C3D4E5F6")->localNickname);
    TEST_ASSERT_EQUAL_STRING("Maya", restored.findBandByUid("04112233445566")->localNickname);
}

void test_quest_band_registry_sync_replaces_deleted_child_binding() {
    QuestBandRegistry registry;

    // First sync: Leo owns the tag.
    TEST_ASSERT_TRUE(registry.parseSyncPayloadJson(
        "{\"action\":\"BAND_REGISTRY_SYNC\",\"version\":1,\"timestamp\":100,\"bands\":["
        "{\"nfc_uid\":\"04A1B2C3D4E5F6\",\"child_id\":\"child-leo\",\"local_nickname\":\"Leo\",\"color\":\"dragon_crimson\",\"is_active\":true}"
        "]}"));
    TEST_ASSERT_NOT_NULL(registry.findBandByUid("04A1B2C3D4E5F6"));
    TEST_ASSERT_EQUAL_STRING("child-leo", registry.findBandByUid("04A1B2C3D4E5F6")->childId);

    // Second sync after Leo is deleted in the PWA: empty registry must clear hub memory.
    TEST_ASSERT_TRUE(registry.parseSyncPayloadJson(
        "{\"action\":\"BAND_REGISTRY_SYNC\",\"version\":2,\"timestamp\":200,\"bands\":[]}"));
    TEST_ASSERT_EQUAL_UINT32(0, registry.getBandCount());
    TEST_ASSERT_NULL(registry.findBandByUid("04A1B2C3D4E5F6"));

    // Third sync: Maya reuses the same physical tag — must not resurrect Leo.
    TEST_ASSERT_TRUE(registry.parseSyncPayloadJson(
        "{\"action\":\"BAND_REGISTRY_SYNC\",\"version\":3,\"timestamp\":300,\"bands\":["
        "{\"nfc_uid\":\"04A1B2C3D4E5F6\",\"child_id\":\"child-maya\",\"local_nickname\":\"Maya\",\"color\":\"emerald_forest\",\"is_active\":true}"
        "]}"));
    TEST_ASSERT_EQUAL_UINT32(1, registry.getBandCount());
    const auto* maya = registry.findBandByUid("04A1B2C3D4E5F6");
    TEST_ASSERT_NOT_NULL(maya);
    TEST_ASSERT_EQUAL_STRING("child-maya", maya->childId);
    TEST_ASSERT_EQUAL_STRING("Maya", maya->localNickname);
}

// =============================================================================
// Test Cases: Coordinator & Hexagonal Orchestration
// =============================================================================

void test_coordinator_chore_flow() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage);
    bool ok = coord.initialize();
    TEST_ASSERT_TRUE(ok);

    HabitDefinition teethBrushing{101, HabitCategory::HYGIENE, "Brush Teeth", 50, 43200};

    uint32_t morningEpoch = 1700000000;
    // First attempt succeeds (celebration is queued; drain via update())
    bool completed = coord.handleChoreCompleted(teethBrushing, morningEpoch);
    TEST_ASSERT_TRUE(completed);
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.celebrationCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.recordCount);
    // Device firmware chains spoken cheer inside CHORE_SUCCESS render; mock
    // only sees the outer cue.
    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.choreSuccessCount);
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(AudioCue::CHORE_SUCCESS),
                            static_cast<uint8_t>(mockAudio.lastCue));

    // Anti-cheat cooldown wired on publishCloud path — second tap within 12h is blocked.
    bool secondTry = coord.handleChoreCompleted(teethBrushing, morningEpoch + 60);
    TEST_ASSERT_FALSE(secondTry);
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.celebrationCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.cooldownNoticeCount);
}

void test_coordinator_audit_revocation() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage);
    coord.initialize();

    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":40,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]}]}"));
    coord.getAppState().setFocusedChildId("child-leo-uuid");

    // Parent nocturnal revocation — AppState is the kid economy SOT
    coord.handleAuditRevocation(1, 40);
    ChildProfile child = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_UINT32(0, child.currentPoints);
}

void test_coordinator_multi_child_tag_scan_and_cloud_publish() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    // Open boot gate with Leo present in AppState (band binding alone is not enough —
    // orphan-band safeguard clears tags whose child_id is missing from the household snapshot).
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":50,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]}"
        "]}"));
    TEST_ASSERT_TRUE(coord.getAppState().isBootGateOpen());
    TEST_ASSERT_TRUE(coord.getAppState().hasChildId("child-leo-uuid"));

    // Pre-register Leo's Quest Band (UID: 04A1B2C3D4E5F6)
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo", "dragon_crimson");

    // Simulate Leo tapping his physical band
    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04; tag.uid[1] = 0xA1; tag.uid[2] = 0xB2; tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4; tag.uid[5] = 0xE5; tag.uid[6] = 0xF6;

    uint32_t currentEpoch = 1725580000;
    bool handled = coord.handleTagScanned(tag, currentEpoch);
    TEST_ASSERT_TRUE(handled);
    coord.update();

    // Bare child profile name — household board focus (no Nest/Standby hop).
    TEST_ASSERT_EQUAL_STRING("Leo", coord.getHero().name);
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));

    char focused[64] = {0};
    coord.getAppState().getFocusedChildId(focused, sizeof(focused));
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", focused);

    // Matched band must not publish new_band_scanned (that is for unregistered tags only).
    if (mockCloud.publishCount > 0 && mockCloud.lastPublishedPayload) {
        TEST_ASSERT_NULL(std::strstr(mockCloud.lastPublishedPayload, "new_band_scanned"));
    }
}

/// First claim / reclaim helper — Pair QR nonce is always required for new owners.
static void claimWithFreshNonce(TappyHeroesCoordinator& coord, MockCloudTransport& cloud,
                                const char* clientId, const char* requestId) {
    coord.mintClaimNonce();
    const char* nonce = coord.getClaimNonce();
    char json[256];
    std::snprintf(json, sizeof(json),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"%s\",\"request_id\":\"%s\","
        "\"nonce\":\"%s\"}",
        clientId, requestId, nonce ? nonce : "");
    cloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", json);
    coord.update();
}

void test_coordinator_points_reconcile_json() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-1");

    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":100,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]}]}"));

    const char* reconcileJson =
        "{\"action\":\"AUDIT_RECONCILIATION\",\"reconciliation_id\":\"rec-991\",\"timestamp\":1725580800,"
        "\"client_id\":\"phone-a\",\"child_id\":\"child-leo-uuid\","
        "\"revocations\":[{\"task_id\":\"101\",\"deduct_points\":50,\"reason\":\"Teeth not brushed thoroughly\"}],"
        "\"authoritative_child_balance\":50,\"cycle_index\":1}";

    mockCloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-1/points/reconcile", reconcileJson);
    coord.update();

    ChildProfile child = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_UINT32(50, child.currentPoints);
}

void test_coordinator_household_sync_resets_hero_points_to_child_balance() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();

    // Kid economy SOT is AppState.currentPoints from HOUSEHOLD_STATE_SYNC.
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":2,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Teeth\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}"));

    ChildProfile child = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_UINT32(0, child.currentPoints);

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":3,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":4200,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Teeth\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}"));
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_UINT32(4200, child.currentPoints);

    // Over-cap sync settles to 0
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":4,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":250000,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Teeth\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}"));
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_UINT32(0, child.currentPoints);
}

void test_quest_dashboard_order_next_on_top() {
    using tappyheroes::domain::QuestInfo;
    QuestInfo quests[4];
    for (int i = 0; i < 4; ++i) quests[i] = QuestInfo::makeEmpty();

    std::strncpy(quests[0].questName, "Later", sizeof(quests[0].questName));
    quests[0].startTime = 2000;
    std::strncpy(quests[1].questName, "Done", sizeof(quests[1].questName));
    quests[1].startTime = 500;
    quests[1].isCompleted = true;
    std::strncpy(quests[2].questName, "Next", sizeof(quests[2].questName));
    quests[2].startTime = 1000;
    std::strncpy(quests[3].questName, "Unset", sizeof(quests[3].questName));
    quests[3].startTime = 0;

    uint8_t order[4] = {};
    const uint8_t n = tappyheroes::domain::orderQuestsForDashboard(quests, 4, order, 4);
    // Dashboard shows pending quests only — completed rows stay in state for sync but are hidden.
    TEST_ASSERT_EQUAL_UINT8(3, n);
    TEST_ASSERT_EQUAL_STRING("Next", quests[order[0]].questName);
    TEST_ASSERT_EQUAL_STRING("Later", quests[order[1]].questName);
    TEST_ASSERT_EQUAL_STRING("Unset", quests[order[2]].questName);

    const QuestInfo* next = tappyheroes::domain::findNextQuest(quests, 4);
    TEST_ASSERT_NOT_NULL(next);
    TEST_ASSERT_EQUAL_STRING("Next", next->questName);
}

void test_kid_friendly_time_until() {
    char buf[40];
    tappyheroes::domain::formatKidFriendlyTimeUntil(buf, sizeof(buf), 1000, 0);
    TEST_ASSERT_EQUAL_STRING("Ask a grown-up when", buf);

    tappyheroes::domain::formatKidFriendlyTimeUntil(buf, sizeof(buf), 1000, 1000);
    TEST_ASSERT_EQUAL_STRING("Ready now - go!", buf);

    tappyheroes::domain::formatKidFriendlyTimeUntil(buf, sizeof(buf), 1000, 1030);
    TEST_ASSERT_EQUAL_STRING("in just a moment!", buf);

    tappyheroes::domain::formatKidFriendlyTimeUntil(buf, sizeof(buf), 1000, 1300);
    TEST_ASSERT_EQUAL_STRING("in 5 minutes", buf);

    tappyheroes::domain::formatKidFriendlyTimeUntil(buf, sizeof(buf), 1000, 5000);
    TEST_ASSERT_EQUAL_STRING("in about 1 hour", buf);

    // Hour buckets used on household board ("in 19 hours").
    tappyheroes::domain::formatKidFriendlyTimeUntil(buf, sizeof(buf), 1000, 1000 + 19 * 3600);
    TEST_ASSERT_EQUAL_STRING("in 19 hours", buf);
}

void test_coordinator_screen_wake_refreshes_household_remaining_time() {
    // Regression: "in N hours" stayed frozen until phone sync. Screen wake must
    // rebind household rows from hub UTC without waiting for MQTT.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t t0 = 1725580000;
    const uint32_t start = t0 + 20 * 3600; // 20 hours out → "in 20 hours"
    mockCloud.mockEpoch = t0;
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-stephen\",\"name\":\"Stephen\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-lunch\",\"quest_name\":\"Finish lunch box\",\"points\":50,"
        "\"start_time\":1725652000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));
    TEST_ASSERT_EQUAL_UINT32(start, 1725652000u);
    coord.update(); // drain BootGateOpened → bind rows

    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));
    TEST_ASSERT_TRUE(mockDisplay.loadingKidBindCount >= 1);
    TEST_ASSERT_EQUAL_UINT32(start, mockDisplay.lastQuestStartEpoch);
    TEST_ASSERT_EQUAL_STRING("in 20 hours", mockDisplay.lastLoadingWhenLabel);
    TEST_ASSERT_EQUAL_UINT32(t0, mockDisplay.lastTimingUtc);
    const uint32_t bindsBeforeWake = mockDisplay.loadingKidBindCount;

    // Hub clock advanced overnight; glass wakes from energy saving — no phone sync.
    mockCloud.mockEpoch = t0 + 3600; // 1 hour later → "in 19 hours"
    mockDisplay.loadingScreenActive = true;
    mockDisplay.wokeFromEnergySaving = true;
    coord.tickQuestScheduler(mockCloud.mockEpoch);
    coord.update(); // drain refreshed BootGateOpened

    TEST_ASSERT_TRUE(mockDisplay.loadingKidBindCount > bindsBeforeWake);
    TEST_ASSERT_EQUAL_STRING("in 19 hours", mockDisplay.lastLoadingWhenLabel);
    TEST_ASSERT_EQUAL_UINT32(t0 + 3600, mockDisplay.lastTimingUtc);
    TEST_ASSERT_EQUAL_UINT32(start, mockDisplay.lastQuestStartEpoch);
}

void test_remaining_seconds_from_arm() {
    using tappyheroes::domain::remainingSecondsFromArm;
    TEST_ASSERT_EQUAL_UINT32(0, remainingSecondsFromArm(1000, 0, 1000));
    TEST_ASSERT_EQUAL_UINT32(15 * 60, remainingSecondsFromArm(1000, 15 * 60, 1000));
    TEST_ASSERT_EQUAL_UINT32(15 * 60 - 1, remainingSecondsFromArm(1000, 15 * 60, 2000));
    TEST_ASSERT_EQUAL_UINT32(0, remainingSecondsFromArm(1000, 10, 12000));
    // millis wrap: armed near UINT32_MAX, now just after wrap
    TEST_ASSERT_EQUAL_UINT32(5, remainingSecondsFromArm(0xFFFFFFF0u, 10, 0xFFFFFFF0u + 5000u));
}

void test_ascii_copy_maps_typography_for_lcd() {
    char out[64];

    tappyheroes::ascii::copyAscii(out, sizeof(out), "NFC offline — check cable");
    TEST_ASSERT_EQUAL_STRING("NFC offline - check cable", out);

    tappyheroes::ascii::copyAscii(out, sizeof(out), "Wait… go!");
    TEST_ASSERT_EQUAL_STRING("Wait... go!", out);

    tappyheroes::ascii::copyAscii(out, sizeof(out), "José → Mia");
    TEST_ASSERT_EQUAL_STRING("Jose -> Mia", out);

    tappyheroes::ascii::copyAscii(out, sizeof(out), "Mum’s “quest”");
    TEST_ASSERT_EQUAL_STRING("Mum's \"quest\"", out);

    // CJK / unknown multipage -> '?'
    tappyheroes::ascii::copyAscii(out, sizeof(out), "Hi 龙");
    TEST_ASSERT_EQUAL_STRING("Hi ?", out);

    // Truncation leaves room for NUL
    char tiny[5];
    tappyheroes::ascii::copyAscii(tiny, sizeof(tiny), "ABCDEFG");
    TEST_ASSERT_EQUAL_STRING("ABCD", tiny);
}

void test_quest_repeat_weekdays_roll_forward() {
    using tappyheroes::domain::nextRepeatStartEpoch;
    using tappyheroes::domain::weekdayMon0FromLocal;

    // 2024-01-01 15:00 UTC = Monday 07:00 PST (tz -480).
    const uint32_t monPstMorning = 1704121200U;
    const int16_t pst = -480;
    TEST_ASSERT_EQUAL_INT(0, weekdayMon0FromLocal(monPstMorning, pst)); // Mon

    // Mon-only mask → next Monday (+7d).
    TEST_ASSERT_EQUAL_UINT32(monPstMorning + 7U * 86400U,
                             nextRepeatStartEpoch(monPstMorning, 0x01, pst));

    // Mon+Wed → next Wednesday (+2d).
    TEST_ASSERT_EQUAL_UINT32(monPstMorning + 2U * 86400U,
                             nextRepeatStartEpoch(monPstMorning, 0x05, pst));

    // One-shot mask 0 → clears.
    TEST_ASSERT_EQUAL_UINT32(0, nextRepeatStartEpoch(monPstMorning, 0, pst));
}

void test_quest_repeat_local_day_roll_across_dst() {
    using tappyheroes::domain::nextRepeatStartEpoch;
    using tappyheroes::domain::nextRepeatStartEpochLocalDay;
    const int16_t pst = -480;
    const int16_t pdt = -420;

    // Spring forward (US 2026-03-08): Sat 07:00 PST daily → Sun 07:00 PDT (14:00 UTC).
    const uint32_t satPst = 1772895600U; // 2026-03-07 15:00 UTC
    TEST_ASSERT_EQUAL_UINT32(1772978400U, nextRepeatStartEpochLocalDay(satPst, 0x7F, pst, pdt));
    // Legacy +24h UTC roll lands at 08:00 PDT (the DST bug).
    TEST_ASSERT_EQUAL_UINT32(1772978400U + 3600U, nextRepeatStartEpoch(satPst, 0x7F, pst));

    // Fall back (US 2026-11-01): Sat 07:00 PDT → Sun 07:00 PST (15:00 UTC).
    const uint32_t satPdt = 1793455200U; // 2026-10-31 14:00 UTC
    TEST_ASSERT_EQUAL_UINT32(1793545200U, nextRepeatStartEpochLocalDay(satPdt, 0x7F, pdt, pst));

    // Weekday is the local calendar day: Sun 23:30 (UTC-5) Sun-only → next Sun 23:30 local.
    TEST_ASSERT_EQUAL_UINT32(1773635400U, nextRepeatStartEpochLocalDay(1773030600U, 0x40, -300, -300));
    // East of UTC: Mon 07:00 (+10:00) is Sun 21:00 UTC; Mon-only → next Mon 07:00 local.
    TEST_ASSERT_EQUAL_UINT32(1773003600U + 7U * 86400U,
                             nextRepeatStartEpochLocalDay(1773003600U, 0x01, 600, 600));
    // Mon+Wed from Monday → Wednesday, unchanged offset matches legacy roll.
    TEST_ASSERT_EQUAL_UINT32(nextRepeatStartEpoch(1704121200U, 0x05, pst),
                             nextRepeatStartEpochLocalDay(1704121200U, 0x05, pst, pst));
    TEST_ASSERT_EQUAL_UINT32(0, nextRepeatStartEpochLocalDay(satPst, 0, pst, pdt));
}

void test_app_state_repeat_roll_uses_synced_household_tz() {
    AppState state;
    state.clear();
    // Quest scheduled Sat 07:00 PST; phone now reports PDT (post spring-forward sync).
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"tz_offset_minutes\":-420,\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-daily\",\"quest_name\":\"Brush\",\"points\":10,"
        "\"start_time\":1772895600,\"repeat_weekdays\":127,\"tz_offset_minutes\":-480,"
        "\"is_completed\":false}]}]}"));
    uint32_t pts = 0;
    TEST_ASSERT_TRUE(state.markQuestCompleted("child-leo-uuid", "q-daily", &pts));
    tappyheroes::domain::ChildProfile child = tappyheroes::domain::ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(state.getChildById("child-leo-uuid", child));
    const tappyheroes::domain::QuestInfo* q = child.findQuestById("q-daily");
    TEST_ASSERT_NOT_NULL(q);
    TEST_ASSERT_EQUAL_UINT32(1772978400U, q->startTime);
    TEST_ASSERT_EQUAL_INT16(-420, q->tzOffsetMinutes);

    // Quest without its own tz inherits the household offset for weekday math.
    AppState s2;
    s2.clear();
    TEST_ASSERT_TRUE(s2.applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"tz_offset_minutes\":-300,\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-sun\",\"quest_name\":\"Bath\",\"points\":10,"
        "\"start_time\":1773030600,\"repeat_weekdays\":64,\"is_completed\":false}]}]}"));
    TEST_ASSERT_TRUE(s2.getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_INT16(-300, child.findQuestById("q-sun")->tzOffsetMinutes);
}

void test_hero_stage_from_points() {
    using tappyheroes::domain::heroStageFromPoints;
    using tappyheroes::domain::clampHeroStage;
    using tappyheroes::domain::effectiveHeroStage;
    using tappyheroes::domain::stageTitle;
    using tappyheroes::domain::standbyImgForStage;
    using tappyheroes::domain::HeroDefinition;

    TEST_ASSERT_EQUAL_UINT8(1, heroStageFromPoints(0));
    TEST_ASSERT_EQUAL_UINT8(1, heroStageFromPoints(1999));
    TEST_ASSERT_EQUAL_UINT8(2, heroStageFromPoints(2000));
    TEST_ASSERT_EQUAL_UINT8(3, heroStageFromPoints(10000));
    TEST_ASSERT_EQUAL_UINT8(4, heroStageFromPoints(30000));
    TEST_ASSERT_EQUAL_UINT8(5, heroStageFromPoints(60000));
    TEST_ASSERT_EQUAL_UINT8(1, clampHeroStage(0));
    TEST_ASSERT_EQUAL_UINT8(3, clampHeroStage(3));
    TEST_ASSERT_EQUAL_UINT8(1, clampHeroStage(9));
    TEST_ASSERT_EQUAL_UINT8(2, effectiveHeroStage(2, 0));
    TEST_ASSERT_EQUAL_UINT8(2, effectiveHeroStage(0, 2000));
    // Stale stage 1 must not hide points-earned Sparks (boss sync regression).
    TEST_ASSERT_EQUAL_UINT8(2, effectiveHeroStage(1, 2000));
    TEST_ASSERT_EQUAL_UINT8(3, effectiveHeroStage(2, 10000));
    TEST_ASSERT_EQUAL_STRING("Hatchling", stageTitle(1));
    TEST_ASSERT_EQUAL_STRING("Majestic", stageTitle(5));

    HeroDefinition def{};
    def.standbyImg = reinterpret_cast<const void*>(0x1111);
    for (int i = 0; i < 5; ++i) {
        def.stageStandbyImgs[i] = reinterpret_cast<const void*>(0x2000 + i);
    }
    TEST_ASSERT_EQUAL_PTR(reinterpret_cast<const void*>(0x2000), standbyImgForStage(def, 1));
    TEST_ASSERT_EQUAL_PTR(reinterpret_cast<const void*>(0x2004), standbyImgForStage(def, 5));
    TEST_ASSERT_EQUAL_PTR(def.standbyImg, standbyImgForStage(def, 0));
}

void test_household_sync_parses_hero_stage_and_weekend_boss() {
    tappyheroes::app::AppState state;
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"weekend_boss\":{"
        "\"id\":\"messy-2026-W38\",\"name\":\"Messy Monster\","
        "\"episode_title\":\"vs Laundry Mountain\",\"hp\":4200,\"hp_max\":5000,"
        "\"combo_active\":true},\"children\":[{"
        "\"child_id\":\"c1\",\"name\":\"Alex\",\"current_points\":2500,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"hero_stage\":2,"
        "\"active_item\":\"shades\",\"inventory\":[\"shades\",\"wood_sword\"],\"quests\":[]}"
        "]}"));

    ChildProfile child = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(state.getChildById("c1", child));
    TEST_ASSERT_EQUAL_UINT8(2, child.heroStage);
    TEST_ASSERT_EQUAL_STRING("shades", child.activeItem);
    TEST_ASSERT_EQUAL_UINT8(2, child.inventoryCount);
    TEST_ASSERT_EQUAL_STRING("shades", child.inventory[0]);

    const auto boss = state.weekendBoss();
    TEST_ASSERT_TRUE(boss.active);
    TEST_ASSERT_EQUAL_UINT32(4200, boss.hp);
    TEST_ASSERT_TRUE(boss.comboActive);
    TEST_ASSERT_FALSE(boss.defeated);
    TEST_ASSERT_EQUAL_STRING("Messy Monster", boss.name);
    TEST_ASSERT_EQUAL_STRING("vs Laundry Mountain", boss.episodeTitle);

    // Stale hero_stage=1 with points past Sparks → keep stage 2 (never regress under boss sync).
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"weekend_boss\":{"
        "\"id\":\"messy-2026-W38\",\"name\":\"Messy Monster\","
        "\"episode_title\":\"vs Laundry Mountain\",\"hp\":4000,\"hp_max\":5000,"
        "\"combo_active\":true},\"children\":[{"
        "\"child_id\":\"c1\",\"name\":\"Alex\",\"current_points\":2500,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"hero_stage\":1,"
        "\"quests\":[]}"
        "]}"));
    TEST_ASSERT_TRUE(state.getChildById("c1", child));
    TEST_ASSERT_EQUAL_UINT8(2, child.heroStage);
}

void test_quest_executing_label_cohort_avatar_rules() {
    tappyheroes::app::AppState state;
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"c-leo\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":["
        "{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":20,"
        "\"start_time\":1000,\"estimate_duration_minutes\":10,\"is_completed\":false}"
        "]},"
        "{\"child_id\":\"c-mia\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"phoenix\",\"quests\":["
        "{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":20,"
        "\"start_time\":1000,\"estimate_duration_minutes\":25,\"is_completed\":false},"
        "{\"quest_id\":\"q-bed\",\"quest_name\":\"Bed\",\"points\":30,"
        "\"start_time\":2000,\"estimate_duration_minutes\":15,\"is_completed\":false}"
        "]}"
        "]}"));

    char label[64];
    bool showHero = false;

    // Same quest id + same start_time on two kids → joined names, no avatar.
    TEST_ASSERT_TRUE(state.buildQuestExecutingLabel("c-leo", "q-brush", label, sizeof(label), &showHero));
    TEST_ASSERT_FALSE(showHero);
    TEST_ASSERT_NOT_NULL(std::strstr(label, "Leo"));
    TEST_ASSERT_NOT_NULL(std::strstr(label, "Mia"));

    // Shared duration = max(10, 25) = 25.
    TEST_ASSERT_EQUAL_UINT16(25, state.cohortMaxEstimateMinutes("q-brush", 1000));

    // After Leo finishes, only Mia remains → single name + avatar.
    TEST_ASSERT_TRUE(state.markQuestCompleted("c-leo", "q-brush", nullptr));
    TEST_ASSERT_TRUE(state.buildQuestExecutingLabel("c-mia", "q-brush", label, sizeof(label), &showHero));
    TEST_ASSERT_TRUE(showHero);
    TEST_ASSERT_EQUAL_STRING("Mia", label);
    TEST_ASSERT_EQUAL(1, (int)state.cohortIncompleteCount("q-brush", 1000));

    // Unique start_time for Mia's bed quest → hero avatar + single name.
    TEST_ASSERT_TRUE(state.buildQuestExecutingLabel("c-mia", "q-bed", label, sizeof(label), &showHero));
    TEST_ASSERT_TRUE(showHero);
    TEST_ASSERT_EQUAL_STRING("Mia", label);
}

void test_coordinator_cohort_shared_deadline_and_sibling_nfc() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":10,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":25,\"is_completed\":false}]}"
        "]}"));

    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo", "dragon");
    coord.getBandRegistry().registerOrUpdateBand("04AABBCCDDEEFF", "child-mia-uuid", "Mia", "dragon");

    TEST_ASSERT_EQUAL_UINT16(25, coord.getAppState().cohortMaxEstimateMinutes("q-brush", 1725580000));

    // Shared Executing window already open (max estimate baked into deadline).
    const uint32_t activated = 1725580100;
    const uint32_t deadline = activated + 25u * 60u;
    coord.getAppState().setActiveQuest("child-leo-uuid", "q-brush", activated, deadline, 1725580000);
    coord.getAppState().setFocusedChildId("child-leo-uuid");
    // Quest already on glass (not BootLoading) so NFC completes rather than "wake".
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    ActiveQuestRef active = coord.getAppState().activeQuest();
    TEST_ASSERT_TRUE(active.active);
    TEST_ASSERT_EQUAL_UINT32(1725580000, active.cohortStartTime);
    TEST_ASSERT_EQUAL_UINT32(deadline, active.deadlineEpoch);

    // Leo NFC completes — Mia remains; deadline unchanged.
    NfcTagResult leoTag{};
    leoTag.detected = true;
    leoTag.uidLength = 7;
    leoTag.uid[0] = 0x04; leoTag.uid[1] = 0xA1; leoTag.uid[2] = 0xB2; leoTag.uid[3] = 0xC3;
    leoTag.uid[4] = 0xD4; leoTag.uid[5] = 0xE5; leoTag.uid[6] = 0xF6;
    TEST_ASSERT_TRUE(coord.handleTagScanned(leoTag, 1725580200));
    coord.update();

    active = coord.getAppState().activeQuest();
    TEST_ASSERT_TRUE(active.active);
    TEST_ASSERT_EQUAL_UINT32(deadline, active.deadlineEpoch);
    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().cohortIncompleteCount("q-brush", 1725580000));

    ChildProfile leo = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", leo));
    TEST_ASSERT_TRUE(leo.quests[0].isCompleted);

    // Cohort-continue must not re-arm the 2s wake debounce — Mia can finish immediately.

    // Mia NFC can finish the same shared window.
    NfcTagResult miaTag{};
    miaTag.detected = true;
    miaTag.uidLength = 7;
    miaTag.uid[0] = 0x04; miaTag.uid[1] = 0xAA; miaTag.uid[2] = 0xBB; miaTag.uid[3] = 0xCC;
    miaTag.uid[4] = 0xDD; miaTag.uid[5] = 0xEE; miaTag.uid[6] = 0xFF;
    TEST_ASSERT_TRUE(coord.handleTagScanned(miaTag, 1725580300));
    coord.update();

    active = coord.getAppState().activeQuest();
    TEST_ASSERT_FALSE(active.active);
    TEST_ASSERT_EQUAL(0, (int)coord.getAppState().cohortIncompleteCount("q-brush", 1725580000));
}

void test_coordinator_mid_window_sync_keeps_cohort_after_rolled_start_time() {
    // PWA nextReminderUnixSeconds rolls start_time forward once today's reminder is past.
    // Sync after first NFC must not orphan the remaining kid / dismiss Executing.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t cohortStart = 1725580000;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725580000,\"repeat_weekdays\":127,\"estimate_duration_minutes\":15,"
        "\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725580000,\"repeat_weekdays\":127,\"estimate_duration_minutes\":15,"
        "\"is_completed\":false}]}"
        "]}"));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo",
                                                 "dragon_crimson");
    coord.getBandRegistry().registerOrUpdateBand("04AABBCCDDEEFF", "child-mia-uuid", "Mia",
                                                 "dragon_crimson");

    const uint32_t activated = 1725580100;
    const uint32_t deadline = activated + 15u * 60u;
    coord.getAppState().setActiveQuest("child-leo-uuid", "q-brush", activated, deadline,
                                       cohortStart);
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    NfcTagResult leoTag{};
    leoTag.detected = true;
    leoTag.uidLength = 7;
    leoTag.uid[0] = 0x04; leoTag.uid[1] = 0xA1; leoTag.uid[2] = 0xB2; leoTag.uid[3] = 0xC3;
    leoTag.uid[4] = 0xD4; leoTag.uid[5] = 0xE5; leoTag.uid[6] = 0xF6;
    TEST_ASSERT_TRUE(coord.handleTagScanned(leoTag, 1725580200));
    coord.update();
    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().cohortIncompleteCount("q-brush", cohortStart));
    // Solo refresh after Leo must pass original window length (not remaining-only).
    TEST_ASSERT_EQUAL_UINT32(15u * 60u, mockDisplay.lastQuestOriginalTotalSec);

    // Rolled start_time (tomorrow) + Leo incomplete on wire — classic post-complete sync.
    // AppState pin keeps cohortStart + hub-local Leo completion so Mia stays finishable.
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":2,\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":60,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725666400,\"repeat_weekdays\":127,\"estimate_duration_minutes\":15,"
        "\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725666400,\"repeat_weekdays\":127,\"estimate_duration_minutes\":15,"
        "\"is_completed\":false}]}"
        "]}"));

    ActiveQuestRef active = coord.getAppState().activeQuest();
    TEST_ASSERT_TRUE(active.active);
    TEST_ASSERT_EQUAL_UINT32(deadline, active.deadlineEpoch);
    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().cohortIncompleteCount("q-brush", cohortStart));
    TEST_ASSERT_TRUE(coord.getAppState().childBelongsToActiveCohort("child-mia-uuid"));
    TEST_ASSERT_FALSE(coord.getAppState().childBelongsToActiveCohort("child-leo-uuid"));

    ChildProfile leo = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", leo));
    TEST_ASSERT_TRUE(leo.quests[0].isCompleted);
    TEST_ASSERT_EQUAL_UINT32(cohortStart, leo.quests[0].startTime);

    ChildProfile mia = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-mia-uuid", mia));
    TEST_ASSERT_FALSE(mia.quests[0].isCompleted);
    TEST_ASSERT_EQUAL_UINT32(cohortStart, mia.quests[0].startTime);

    NfcTagResult miaTag{};
    miaTag.detected = true;
    miaTag.uidLength = 7;
    miaTag.uid[0] = 0x04; miaTag.uid[1] = 0xAA; miaTag.uid[2] = 0xBB; miaTag.uid[3] = 0xCC;
    miaTag.uid[4] = 0xDD; miaTag.uid[5] = 0xEE; miaTag.uid[6] = 0xFF;
    TEST_ASSERT_TRUE(coord.handleTagScanned(miaTag, 1725580300));
    coord.update();
    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
}


// =============================================================================

void test_coordinator_mating_glass_ignores_nfc() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    coord.setMatingGlassActive(true);

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04; tag.uid[1] = 0x11; tag.uid[2] = 0x22; tag.uid[3] = 0x33;
    tag.uid[4] = 0x44; tag.uid[5] = 0x55; tag.uid[6] = 0x66;
    TEST_ASSERT_FALSE(coord.handleTagScanned(tag, 1725580200));
    TEST_ASSERT_TRUE(coord.isMatingGlassActive());
}

/// Step 2/2 band link must work while boot gate waits on NTP/first-sync.
void test_coordinator_unregistered_nfc_publishes_setup_when_gate_closed() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    // Wi‑Fi/MQTT up but NTP + first sync still false → boot gate CLOSED.
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    TEST_ASSERT_FALSE(coord.getAppState().isBootGateOpen());

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 4;
    tag.uid[0] = 0x50; tag.uid[1] = 0xCA; tag.uid[2] = 0x84; tag.uid[3] = 0x5C;

    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, 1725580200));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "new_band_scanned"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "50CA845C"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedTopic, "/setup"));
}

/// Registered Nest taps still wait for the full boot gate.
void test_coordinator_registered_nfc_still_blocked_when_gate_closed() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    // Household sync sets firstSync; leave NTP false → gate CLOSED.
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]}"
        "]}"));
    coord.getAppState().setNtpReady(false);
    TEST_ASSERT_FALSE(coord.getAppState().isBootGateOpen());
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo", "Leo", "dragon_crimson");

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04; tag.uid[1] = 0xA1; tag.uid[2] = 0xB2; tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4; tag.uid[5] = 0xE5; tag.uid[6] = 0xF6;

    mockCloud.publishCount = 0;
    mockCloud.lastPublishedPayload[0] = '\0';
    TEST_ASSERT_FALSE(coord.handleTagScanned(tag, 1725580200));
    TEST_ASSERT_EQUAL_UINT32(0, mockCloud.publishCount);
}

void test_coordinator_claim_rejects_wrong_hub_id() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.mintClaimNonce();

    char claimJson[256];
    std::snprintf(claimJson, sizeof(claimJson),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-a\",\"request_id\":\"wh1\","
        "\"hub_id\":\"HF-HUB-OTHER\",\"nonce\":\"%s\"}",
        coord.getClaimNonce());
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", claimJson);
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "wrong_hub"));
    TEST_ASSERT_FALSE(coord.hasOwnerClientId());
}

void test_coordinator_handshake_does_not_adopt_owner() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"SYNC_HANDSHAKE_REQUEST\",\"client_id\":\"sneaky-phone\","
        "\"request_id\":\"hs1\",\"pwa_config_version\":1}");
    coord.update();
    TEST_ASSERT_FALSE(coord.hasOwnerClientId());

    // First claim without Pair QR nonce must fail.
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"sneaky-phone\",\"request_id\":\"c0\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "invalid_nonce"));
    TEST_ASSERT_FALSE(coord.hasOwnerClientId());
}

void test_coordinator_exclusive_hub_claim_blocks_second_phone() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_CLAIM_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));

    // Second phone cannot claim until unpaired.
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c2\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_CLAIM_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "already_paired"));

    // Foreign desired-state is rejected.
    mockCloud.publishCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-b\",\"request_id\":\"s1\","
        "\"expect_ack\":true,\"config_version\":1,\"children\":[]}");
    coord.update();
    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "already_paired"));
}

void test_coordinator_pairing_state_and_phone_name_display() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    // 1. Initial boot: unpaired
    TEST_ASSERT_FALSE(coord.isPaired());
    TEST_ASSERT_FALSE(mockDisplay.lastPairingState);
    TEST_ASSERT_EQUAL_STRING("", coord.getPairedPhoneName());

    // 2. Claim with phone_name
    coord.mintClaimNonce();
    char claimPayload[256];
    std::snprintf(
        claimPayload, sizeof(claimPayload),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-jessica\",\"phone_name\":\"Jessica's iPhone\","
        "\"request_id\":\"c1\",\"nonce\":\"%s\"}",
        coord.getClaimNonce());
    mockCloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-1/admin", claimPayload);
    coord.update();

    TEST_ASSERT_TRUE(coord.isPaired());
    TEST_ASSERT_EQUAL_STRING("Jessica's iPhone", coord.getPairedPhoneName());
    TEST_ASSERT_TRUE(mockDisplay.lastPairingState);
    TEST_ASSERT_EQUAL_STRING("Jessica's iPhone", mockDisplay.lastPairedPhoneName);
    TEST_ASSERT_EQUAL_STRING("Jessica's iPhone", mockStorage.pairedPhoneName);

    // 3. Sync updates phone name
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-jessica\",\"phone_name\":\"Jess iPhone Pro\","
        "\"request_id\":\"s1\",\"expect_ack\":true,\"config_version\":1,\"children\":[]}");
    coord.update();

    TEST_ASSERT_EQUAL_STRING("Jess iPhone Pro", coord.getPairedPhoneName());
    TEST_ASSERT_EQUAL_STRING("Jess iPhone Pro", mockDisplay.lastPairedPhoneName);
    TEST_ASSERT_EQUAL_STRING("Jess iPhone Pro", mockStorage.pairedPhoneName);

    // 4. Glass forget unpairs and clears phone name on display
    coord.forgetPairedPhoneFromGlass();
    TEST_ASSERT_FALSE(coord.isPaired());
    TEST_ASSERT_EQUAL_STRING("", coord.getPairedPhoneName());
    TEST_ASSERT_FALSE(mockDisplay.lastPairingState);
    TEST_ASSERT_EQUAL_STRING("", mockDisplay.lastPairedPhoneName);
    TEST_ASSERT_EQUAL_STRING("", mockStorage.pairedPhoneName);
}


void test_coordinator_claim_nonce_required_and_consumed() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    coord.mintClaimNonce();
    const char* nonce = coord.getClaimNonce();
    TEST_ASSERT_TRUE(nonce != nullptr && nonce[0] != '\0');

    // Wrong nonce rejected while a Pair QR nonce is active.
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-a\",\"request_id\":\"bad\","
        "\"nonce\":\"ffffff\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_CLAIM_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "invalid_nonce"));

    // Matching nonce claims successfully and consumes the nonce.
    char claimJson[192];
    std::snprintf(claimJson, sizeof(claimJson),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-a\",\"request_id\":\"ok1\","
        "\"nonce\":\"%s\"}", nonce);
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", claimJson);
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());
    TEST_ASSERT_TRUE(coord.getClaimNonce()[0] == '\0');
}

void test_coordinator_pair_qr_nonce_reclaims_from_new_client_id() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());

    // Without Pair QR nonce, a new client_id (PWA reinstall) is rejected.
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c2\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "already_paired"));

    // Pair QR proximity nonce transfers ownership to the new client_id.
    coord.mintClaimNonce();
    const char* nonce = coord.getClaimNonce();
    char reclaimJson[220];
    std::snprintf(reclaimJson, sizeof(reclaimJson),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c3\","
        "\"nonce\":\"%s\"}", nonce);
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", reclaimJson);
    mockDisplay.loadingScreenCount = 0;
    coord.update(); // MQTT claim → enqueues Loading UI
    coord.update(); // drain UI queue (update() applies UI before MQTT)
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "reclaimed"));
    TEST_ASSERT_TRUE(coord.getClaimNonce()[0] == '\0');
    // Empty-roster reclaim: leave Pair QR for Loading + Add-a-child (not "getting quests").
    TEST_ASSERT_TRUE(mockDisplay.loadingScreenCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.lastLoadingText, "Add a child"));
    TEST_ASSERT_TRUE(coord.getAppState().hasReceivedFirstSync());

    // New owner can sync; old owner cannot.
    mockCloud.publishCount = 0;
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-b\",\"request_id\":\"s1\","
        "\"expect_ack\":true,\"config_version\":1,\"children\":[]}");
    coord.update(); // MQTT → enqueue ready prompt
    coord.update(); // drain UI
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.lastLoadingText, "Add a child"));

    mockCloud.publishCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s2\","
        "\"expect_ack\":true,\"config_version\":2,\"children\":[]}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "already_paired"));
}

void test_coordinator_reclaim_clears_loading_when_household_cached() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    // Prior owner already synced a child + quest (common reclaim case: hub NVS warm).
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s0\","
        "\"expect_ack\":true,\"config_version\":5,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":50,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quest_band_uid\":\"04A1B2C3D4E5F6\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]}");
    coord.update();
    coord.update();
    TEST_ASSERT_TRUE(coord.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_TRUE(coord.getAppState().isBootGateOpen());

    // Mark live sync this boot (would previously suppress needs_snapshot after reclaim).
    // Reclaim + add-quest path must still leave the interim "Phone re-paired" copy.
    coord.mintClaimNonce();
    const char* nonce = coord.getClaimNonce();
    char reclaimJson[220];
    std::snprintf(reclaimJson, sizeof(reclaimJson),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c2\","
        "\"nonce\":\"%s\"}", nonce);
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", reclaimJson);
    coord.update();
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "reclaimed"));
    // Cached household: glass must not stay on "Phone re-paired - getting quests...".
    TEST_ASSERT_NULL(std::strstr(mockDisplay.lastLoadingText, "re-paired"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.lastLoadingText, "Tap Quest Band to finish"));

    // New quest from reclaimed phone still refreshes Loading (not stuck).
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-b\",\"request_id\":\"s1\","
        "\"expect_ack\":true,\"config_version\":6,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":50,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quest_band_uid\":\"04A1B2C3D4E5F6\","
        "\"quests\":["
        "{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false},"
        "{\"quest_id\":\"q2\",\"quest_name\":\"Bed\",\"points\":40,"
        "\"start_time\":1700003600,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]}");
    coord.update();
    coord.update();
    TEST_ASSERT_EQUAL(2, (int)coord.getAppState().totalAssignedQuestCount());
    TEST_ASSERT_NULL(std::strstr(mockDisplay.lastLoadingText, "re-paired"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.lastLoadingText, "Tap Quest Band to finish"));
}

void test_coordinator_reclaim_resets_config_version_for_new_owner_snapshot() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s0\","
        "\"expect_ack\":true,\"config_version\":12,\"children\":[{"
        "\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":10,"
        "\"hero_type\":\"dragon\",\"quests\":[]}]}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(12, coord.getAppState().appliedConfigVersion());

    coord.mintClaimNonce();
    char reclaimJson[220];
    std::snprintf(reclaimJson, sizeof(reclaimJson),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c2\","
        "\"nonce\":\"%s\"}", coord.getClaimNonce());
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", reclaimJson);
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "reclaimed"));
    TEST_ASSERT_EQUAL_UINT32(0, coord.getAppState().appliedConfigVersion());

    // Fresh-install PWA local rev=1 must apply after reclaim reset (was stale vs 12).
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-b\",\"request_id\":\"s1\","
        "\"expect_ack\":true,\"config_version\":1,\"children\":[{"
        "\"child_id\":\"child-b\",\"name\":\"Bo\",\"current_points\":0,"
        "\"hero_type\":\"dragon\",\"quests\":[{"
        "\"quest_id\":\"q-new\",\"quest_name\":\"New\",\"points\":20,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}");
    coord.update();
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(1, coord.getAppState().appliedConfigVersion());
    TEST_ASSERT_TRUE(coord.getAppState().hasChildId("child-b"));
    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().totalAssignedQuestCount());
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
}

void test_coordinator_stale_household_sync_acks_false() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s0\","
        "\"expect_ack\":true,\"config_version\":5,\"children\":[]}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(5, coord.getAppState().appliedConfigVersion());

    mockCloud.publishCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s-stale\","
        "\"expect_ack\":true,\"config_version\":3,\"children\":[]}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "stale_version"));
    TEST_ASSERT_EQUAL_UINT32(5, coord.getAppState().appliedConfigVersion());
}

void test_coordinator_unified_desired_applies_sections_bands() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");

    // HFMP Phase 2: one HOUSEHOLD_STATE_SYNC carrying sections.bands (no separate bands/sync).
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"schema\":\"hfmp/1\",\"mode\":\"sync\",\"kind\":\"desired\","
        "\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":7,"
        "\"children\":[{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"quests\":[]}],"
        "\"sections\":{\"household\":{\"children\":[{\"child_id\":\"child-leo\",\"name\":\"Leo\","
        "\"current_points\":0,\"quests\":[]}]},"
        "\"bands\":{\"version\":3,\"bands\":[{\"nfc_uid\":\"04AABBCC\",\"child_id\":\"child-leo\","
        "\"local_nickname\":\"Leo\",\"color\":\"dragon_crimson\",\"is_active\":true}]}}}"));

    TEST_ASSERT_EQUAL_UINT32(7, coord.getAppState().appliedConfigVersion());
    TEST_ASSERT_EQUAL(1u, coord.getAppState().childCount());
    TEST_ASSERT_EQUAL(1u, coord.getBandRegistry().getBandCount());
    const auto* band = coord.getBandRegistry().findBandByUid("04AABBCC");
    TEST_ASSERT_NOT_NULL(band);
    TEST_ASSERT_EQUAL_STRING("child-leo", band->childId);
}

void test_coordinator_cmd_topic_routes_claim_and_desired() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    // Phase 3: claim arrives on preferred /cmd (not /admin).
    coord.mintClaimNonce();
    char claimJson[280];
    std::snprintf(claimJson, sizeof(claimJson),
        "{\"schema\":\"hfmp/1\",\"mode\":\"pair\",\"kind\":\"claim\","
        "\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-cmd\",\"request_id\":\"cmd_c1\","
        "\"nonce\":\"%s\",\"expect_ack\":true}",
        coord.getClaimNonce());
    mockCloud.publishCount = 0;
    mockCloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-1/cmd", claimJson);
    coord.update();
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedTopic, "tasks/inbound"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    // Dual-publish evt + inbound
    TEST_ASSERT_TRUE(mockCloud.publishCount >= 2);

    // Desired on /cmd — same payload shape as Phase 2 direct-handler test.
    mockCloud.publishCount = 0;
    const char* desired =
        "{\"schema\":\"hfmp/1\",\"mode\":\"sync\",\"kind\":\"desired\","
        "\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":7,\"expect_ack\":true,"
        "\"client_id\":\"phone-cmd\",\"request_id\":\"cmd_d1\","
        "\"children\":[{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"quests\":[]}],"
        "\"sections\":{\"household\":{\"children\":[{\"child_id\":\"child-leo\",\"name\":\"Leo\","
        "\"current_points\":0,\"quests\":[]}]},"
        "\"bands\":{\"version\":3,\"bands\":[{\"nfc_uid\":\"04AABBCC\",\"child_id\":\"child-leo\","
        "\"local_nickname\":\"Leo\",\"color\":\"dragon_crimson\",\"is_active\":true}]}}}";
    mockCloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-1/cmd", desired);
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(7, coord.getAppState().appliedConfigVersion());
    TEST_ASSERT_EQUAL(1u, coord.getAppState().childCount());
    TEST_ASSERT_EQUAL(1u, coord.getBandRegistry().getBandCount());
    const auto* band = coord.getBandRegistry().findBandByUid("04AABBCC");
    TEST_ASSERT_NOT_NULL(band);
    TEST_ASSERT_EQUAL_STRING("child-leo", band->childId);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "desired_ack"));
}

void test_coordinator_claim_rejected_during_unpair_challenge() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-a\",\"request_id\":\"u1\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "awaiting_code"));

    coord.mintClaimNonce();
    char claimJson[220];
    std::snprintf(claimJson, sizeof(claimJson),
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c2\","
        "\"nonce\":\"%s\"}", coord.getClaimNonce());
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin", claimJson);
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "unpair_pending"));
}

void test_coordinator_show_pair_qr_sets_reclaim_flag() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());
    TEST_ASSERT_FALSE(coord.consumeShowPairQrRequest());

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"SHOW_PAIR_QR\",\"client_id\":\"phone-b\",\"request_id\":\"qr1\"}");
    coord.update();
    TEST_ASSERT_TRUE(coord.consumeShowPairQrRequest());
    TEST_ASSERT_FALSE(coord.consumeShowPairQrRequest());
}

void test_coordinator_hub_release_allows_second_phone_claim() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");

    // Phase 1: release starts a glass-code challenge (code never on MQTT).
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-a\",\"request_id\":\"r1\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_RELEASE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "awaiting_code"));
    TEST_ASSERT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"confirm_code\""));
    TEST_ASSERT_TRUE(coord.isUnpairChallengeActive());

    // Wrong code is rejected; hub stays owned.
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-a\",\"request_id\":\"r2\","
        "\"confirm_code\":\"0000\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "wrong_code"));
    TEST_ASSERT_TRUE(coord.isUnpairChallengeActive());

    // Owner cancel clears the glass challenge without releasing ownership.
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-a\",\"request_id\":\"r2c\","
        "\"cancel\":true}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "cancelled"));
    TEST_ASSERT_FALSE(coord.isUnpairChallengeActive());

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-b\",\"request_id\":\"c2\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "already_paired"));

    // Re-arm challenge (second native mint after 4821).
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-a\",\"request_id\":\"r1b\"}");
    coord.update();
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "awaiting_code"));
    TEST_ASSERT_TRUE(coord.isUnpairChallengeActive());

    // Deterministic native second code: 1000 + ((4821 * 1103515245 + 12345) % 9000).
    TEST_ASSERT_TRUE(coord.confirmPendingUnpairWithCode("8042", "r3"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_RELEASE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "released"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"request_id\":\"r3\""));
    // Unpair must re-arm Pair QR immediately (not leave Loading without a nonce).
    TEST_ASSERT_TRUE(coord.consumeShowPairQrRequest());

    claimWithFreshNonce(coord, mockCloud, "phone-b", "c3");
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_CLAIM_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
}


void test_coordinator_softap_shell_defers_nfc_and_ota() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud,
                                 nullptr, &mockOta);
    TEST_ASSERT_TRUE(coord.initializeSoftApShell());
    TEST_ASSERT_FALSE(coord.runtimeServicesReady());
    TEST_ASSERT_FALSE(coord.mqttRuntimeReady());
    TEST_ASSERT_EQUAL_UINT32(0, mockNfc.initCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.initCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.confirmCount);

    // Lean MQTT path must not touch NFC/OTA (keeps heap free for MQTTS TLS).
    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());
    TEST_ASSERT_TRUE(coord.mqttRuntimeReady());
    TEST_ASSERT_FALSE(coord.runtimeServicesReady());
    TEST_ASSERT_EQUAL_UINT32(0, mockNfc.initCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.initCount);

    TEST_ASSERT_TRUE(coord.ensureRuntimeServices());
    TEST_ASSERT_TRUE(coord.runtimeServicesReady());
    TEST_ASSERT_EQUAL_UINT32(1, mockNfc.initCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.initCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.confirmCount);

    // Idempotent — second call must not re-probe PN532 / re-confirm OTA.
    TEST_ASSERT_TRUE(coord.ensureRuntimeServices());
    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());
    TEST_ASSERT_EQUAL_UINT32(1, mockNfc.initCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.initCount);
}

void test_coordinator_mqtt_runtime_skips_heavy_nvs_and_wires_handler() {
    // Regression for mbedtls -0x7F00: lean path must not touch household snapshot /
    // voice CDN / bands / hero / NFC / OTA before MQTTS TLS can claim internal DRAM.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    mockStorage.ownerClientId[0] = '\0';
    mockStorage.hasConfigVersion = true;
    mockStorage.configVersion = 42;
    std::strncpy(mockStorage.savedHhId, "hh-from-nvs", sizeof(mockStorage.savedHhId) - 1);

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud,
                                 nullptr, &mockOta);
    TEST_ASSERT_TRUE(coord.initializeSoftApShell());
    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());

    TEST_ASSERT_TRUE(coord.mqttRuntimeReady());
    TEST_ASSERT_FALSE(coord.runtimeServicesReady());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.setMessageHandlerCount);
    TEST_ASSERT_NOT_NULL(mockCloud.m_handler);
    TEST_ASSERT_EQUAL_STRING("hh-from-nvs", mockCloud.getHouseholdId());
    TEST_ASSERT_EQUAL_UINT32(42, coord.getAppState().appliedConfigVersion());

    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.loadHouseholdSnapshotCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.loadVoiceCdnCacheCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.loadBandRegistryCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.loadHeroProfileCount);
    TEST_ASSERT_TRUE(mockStorage.loadOwnerClientIdCount >= 1);
    TEST_ASSERT_EQUAL_UINT32(0, mockNfc.initCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.initCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.loadingScreenCount);
}

void test_coordinator_mqtt_runtime_restores_owner_without_roster() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    // Seed a household snapshot as if a prior boot had kids — lean MQTT must not
    // restore the roster (heap) until ensureRuntimeServices.
    {
        TappyHeroesCoordinator seed(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
        seed.initialize();
        TEST_ASSERT_TRUE(seed.handleHouseholdStateSyncJson(
            "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":3,\"children\":["
            "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":10,"
            "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
            "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
            "\"start_time\":1700000000,\"is_completed\":false}]}"
            "]}"));
        TEST_ASSERT_TRUE(mockStorage.householdSnapshotSize > 0);
        mockStorage.saveOwnerClientId("phone-owner");
    }

    mockStorage.loadHouseholdSnapshotCount = 0;
    mockStorage.loadOwnerClientIdCount = 0;
    mockStorage.loadHeroProfileCount = 0;
    mockStorage.loadBandRegistryCount = 0;
    mockStorage.loadVoiceCdnCacheCount = 0;

    TappyHeroesCoordinator lean(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    TEST_ASSERT_TRUE(lean.initializeSoftApShell());
    TEST_ASSERT_TRUE(lean.ensureMqttRuntime());

    TEST_ASSERT_TRUE(lean.hasOwnerClientId());
    TEST_ASSERT_EQUAL(0, (int)lean.getAppState().childCount());
    TEST_ASSERT_FALSE(lean.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.loadHouseholdSnapshotCount);

    TEST_ASSERT_TRUE(lean.ensureRuntimeServices());
    TEST_ASSERT_TRUE(mockStorage.loadHouseholdSnapshotCount >= 1);
    TEST_ASSERT_TRUE(lean.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_EQUAL(1, (int)lean.getAppState().totalAssignedQuestCount());
}

void test_coordinator_mqtt_runtime_accepts_pair_claim_before_full_runtime() {
    // Pair claim must work after ensureMqttRuntime alone — parents scan QR while
    // MQTTS is connecting and NFC/OTA are still deferred.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud,
                                 nullptr, &mockOta);
    TEST_ASSERT_TRUE(coord.initializeSoftApShell());
    coord.setMatingGlassActive(true);
    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-pair", "claim-lean");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "HUB_CLAIM_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));

    TEST_ASSERT_FALSE(coord.runtimeServicesReady());
    TEST_ASSERT_EQUAL_UINT32(0, mockNfc.initCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.initCount);
}

void test_coordinator_mqtt_runtime_mating_glass_skips_boot_loading() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud,
                                 nullptr, &mockOta);
    TEST_ASSERT_TRUE(coord.initializeSoftApShell());
    coord.setMatingGlassActive(true);
    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.loadingScreenCount);

    // Full runtime while Pair/SoftAP owns the glass must not steal to Loading.
    TEST_ASSERT_TRUE(coord.ensureRuntimeServices());
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.loadingScreenCount);
    TEST_ASSERT_TRUE(coord.runtimeServicesReady());
    TEST_ASSERT_EQUAL_UINT32(1, mockNfc.initCount);
}

void test_coordinator_mqtt_runtime_idempotent_without_softap_shell() {
    // Known-Wi‑Fi boot may call ensureMqttRuntime before SoftAP shell explicitly.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());
    TEST_ASSERT_TRUE(coord.mqttRuntimeReady());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.setMessageHandlerCount);

    TEST_ASSERT_TRUE(coord.ensureMqttRuntime());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.setMessageHandlerCount);

    // initialize() must still complete full runtime on top of lean MQTT.
    TEST_ASSERT_TRUE(coord.initialize());
    TEST_ASSERT_TRUE(coord.runtimeServicesReady());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.setMessageHandlerCount);
}

void test_coordinator_day1_claim_shows_add_child_not_getting_quests() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    claimWithFreshNonce(coord, mockCloud, "phone-a", "d1");
    coord.update();
    coord.update();

    TEST_ASSERT_TRUE(coord.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_EQUAL_UINT32(0, coord.getAppState().childCount());
    TEST_ASSERT_TRUE(coord.getAppState().isBootGateOpen());
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.lastLoadingText, "Add a child"));
    TEST_ASSERT_NULL(std::strstr(mockDisplay.lastLoadingText, "Getting your quests"));

    // Empty roster must not spam SYNC_REQUEST (app would toast on empty push).
    mockCloud.publishCount = 0;
    mockCloud.lastPublishedPayload[0] = '\0';
    coord.tickQuestScheduler(mockCloud.mockEpoch);
    TEST_ASSERT_NULL(std::strstr(mockCloud.lastPublishedPayload, "SYNC_REQUEST"));
}


void test_coordinator_unpair_clears_household_roster() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "u1");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"us0\","
        "\"expect_ack\":true,\"config_version\":4,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":50,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quest_band_uid\":\"04A1B2C3D4E5F6\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]}");
    coord.update();
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(1, coord.getAppState().childCount());
    TEST_ASSERT_EQUAL_UINT32(4, coord.getAppState().appliedConfigVersion());
    TEST_ASSERT_TRUE(coord.getAppState().hasReceivedFirstSync());

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-a\",\"request_id\":\"ur1\"}");
    coord.update();
    TEST_ASSERT_TRUE(coord.isUnpairChallengeActive());
    // Native first mint is 4821.
    TEST_ASSERT_TRUE(coord.confirmPendingUnpairWithCode("4821", "ur2"));
    TEST_ASSERT_FALSE(coord.hasOwnerClientId());
    TEST_ASSERT_EQUAL_UINT32(0, coord.getAppState().childCount());
    TEST_ASSERT_EQUAL_UINT32(0, coord.getAppState().appliedConfigVersion());
    TEST_ASSERT_FALSE(coord.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_TRUE(mockStorage.hasConfigVersion);
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.configVersion);
    // PWA unpair must re-arm Pair QR so the glass leaves the code screen automatically.
    TEST_ASSERT_TRUE(coord.consumeShowPairQrRequest());
}


void test_coordinator_forget_phone_from_glass_clears_owner() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "fg1");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"fgs0\","
        "\"expect_ack\":true,\"config_version\":7,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quest_band_uid\":\"04A1B2C3D4E5F6\","
        "\"quests\":[]}"
        "]}");
    coord.update();
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(1, coord.getAppState().childCount());

    TEST_ASSERT_TRUE(coord.forgetPairedPhoneFromGlass());
    TEST_ASSERT_FALSE(coord.hasOwnerClientId());
    TEST_ASSERT_EQUAL_UINT32(0, coord.getAppState().childCount());
    TEST_ASSERT_TRUE(coord.consumeShowPairQrRequest());

    // Second call is a no-op but still re-arms Pair QR for recovery UX.
    TEST_ASSERT_FALSE(coord.forgetPairedPhoneFromGlass());
    TEST_ASSERT_TRUE(coord.consumeShowPairQrRequest());
}

void test_cloud_ensure_mqtt_clears_https_pause() {
    // Mirrors device Pair/Forget: CDN pause without resume must not leave MQTT dead.
    MockCloudTransport mockCloud;
    mockCloud.connect("mock-ssid", "mock-pass");
    TEST_ASSERT_TRUE(mockCloud.isConnected());

    mockCloud.pauseBrokerForHeavyHttps();
    TEST_ASSERT_TRUE(mockCloud.isMqttBrokerPaused());
    TEST_ASSERT_FALSE(mockCloud.isConnected());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.pauseBrokerCount);

    mockCloud.ensureMqttBrokerRunning(/*preemptHttpsLease=*/true);
    TEST_ASSERT_FALSE(mockCloud.isMqttBrokerPaused());
    TEST_ASSERT_TRUE(mockCloud.isConnected());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.ensureBrokerCount);
}

void test_cloud_https_lease_blocks_non_preempt_pair_kick() {
    MockCloudTransport mockCloud;
    mockCloud.connect("mock-ssid", "mock-pass");
    mockCloud.m_leaseBlocksNonPreempt = true;

    mockCloud.pauseBrokerForHeavyHttpsReason("ota_binary");
    TEST_ASSERT_TRUE(mockCloud.isMqttBrokerPaused());
    TEST_ASSERT_EQUAL_STRING("ota_binary", mockCloud.httpsLeaseBusyReason());
    TEST_ASSERT_NOT_NULL(mockCloud.findRecentPayload("\"busy_reason\":\"ota_binary\""));

    mockCloud.ensureMqttBrokerRunning(/*preemptHttpsLease=*/false);
    TEST_ASSERT_TRUE(mockCloud.isMqttBrokerPaused());
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.ensureBrokerCount);

    mockCloud.ensureMqttBrokerRunning(/*preemptHttpsLease=*/true);
    TEST_ASSERT_FALSE(mockCloud.isMqttBrokerPaused());
    TEST_ASSERT_TRUE(mockCloud.isConnected());
}

void test_coordinator_factory_reset_rejected_for_non_owner() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "c1");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());

    mockCloud.publishCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"factory_reset\",\"client_id\":\"phone-b\",\"request_id\":\"fr1\","
        "\"expect_ack\":true}");
    coord.update();

    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "FACTORY_RESET_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());
}

void test_coordinator_firmware_update_queues_ota_from_manifest() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    TEST_ASSERT_TRUE(mockOta.confirmCount >= 1);

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-ota");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());

    mockCloud.publishCount = 0;
    mockOta.checkCount = 0;
    mockOta.performCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\",\"request_id\":\"ota-1\","
        "\"url\":\"https://cdn.kiddoji.com/ota/manifest.json\"}");
    coord.update();

    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "FIRMWARE_UPDATE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    // ok=true only after manifest resolves (not a premature queued_* ACK).
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "downloading"));
    // Accept path publishes live OTA_PROGRESS before MQTT pause / download.
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastProgressPayload, "\"kind\":\"ota_progress\""));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastProgressPayload, "\"stage\":\"downloading\""));
    // Glass must flip to Magic overlay (not stay on Executing / Nest).
    TEST_ASSERT_TRUE(mockDisplay.otaShowCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.uiEventSeq, "O"));
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.checkCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.performCount);
    TEST_ASSERT_EQUAL_STRING("https://cdn.kiddoji.com/ota/manifest.json", mockOta.lastManifestUrl);
    TEST_ASSERT_EQUAL_STRING("https://cdn.kiddoji.com/ota/firmware.bin", mockOta.lastBinaryUrl);
    TEST_ASSERT_EQUAL(static_cast<int>(OtaState::SUCCESS), static_cast<int>(mockOta.state));
}

void test_coordinator_firmware_update_covers_executing_glass() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-ota-exec");

    // Glass is on Quest Executing (photo symptom: "Finish lunch box") when OTA arrives.
    mockDisplay.showQuestActiveScreen("Stephen", "Finish lunch box", 10, false, 1580);
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.questActiveCount);
    TEST_ASSERT_EQUAL_STRING("Q", mockDisplay.uiEventSeq);

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\",\"request_id\":\"ota-exec\","
        "\"url\":\"https://cdn.kiddoji.com/ota/firmware.bin\"}");
    coord.update();

    TEST_ASSERT_TRUE(mockDisplay.otaShowCount >= 1);
    TEST_ASSERT_TRUE(mockDisplay.isOtaProgressActive() || mockDisplay.otaShowCount >= 1);
    // Magic overlay must appear after Executing — never leave parents on quest glass.
    TEST_ASSERT_NOT_NULL(std::strstr(mockDisplay.uiEventSeq, "QO"));
    // Further Executing refreshes while OTA is up must be ignored.
    const uint32_t before = mockDisplay.questActiveCount;
    mockDisplay.showQuestActiveScreen("Stephen", "Finish lunch box", 10, false, 1570);
    TEST_ASSERT_EQUAL_UINT32(before, mockDisplay.questActiveCount);
}

void test_coordinator_firmware_update_hfmp_cmd_ota_start() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-ota-cmd");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());

    mockCloud.publishCount = 0;
    mockOta.checkCount = 0;
    mockOta.performCount = 0;
    // PWA Phase 3: HFMP ota_start on preferred /cmd (action may be omitted in theory).
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"ota\",\"kind\":\"ota_start\","
        "\"id\":\"ota-cmd-1\",\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\","
        "\"cid\":\"phone-a\",\"request_id\":\"ota-cmd-1\","
        "\"url\":\"https://cdn.kiddoji.com/ota/manifest.json\"}");
    coord.update();

    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "FIRMWARE_UPDATE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "downloading"));
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.checkCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.performCount);
}

void test_coordinator_firmware_update_manifest_fail_acks_false() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;
    mockOta.checkSucceeds = false;

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-ota-fail");
    mockCloud.publishCount = 0;
    mockOta.performCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\",\"request_id\":\"ota-fail\","
        "\"url\":\"https://cdn.kiddoji.com/ota/manifest.json\"}");
    coord.update();

    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "FIRMWARE_UPDATE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    // Live failure stage so the PWA can leave "Downloading…" in real time.
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastProgressPayload, "\"kind\":\"ota_progress\""));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastProgressPayload, "\"stage\":\"failed\""));
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.performCount);
}

void test_coordinator_firmware_update_binary_url_skips_manifest() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-bin");

    mockOta.checkCount = 0;
    mockOta.performCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\",\"request_id\":\"ota-bin\","
        "\"url\":\"https://cdn.kiddoji.com/ota/firmware.bin\"}");
    coord.update();

    TEST_ASSERT_EQUAL_UINT32(0, mockOta.checkCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockOta.performCount);
    TEST_ASSERT_EQUAL_STRING("https://cdn.kiddoji.com/ota/firmware.bin", mockOta.lastBinaryUrl);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "downloading_binary"));
}

void test_coordinator_firmware_update_rejected_for_non_owner() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-own");

    mockCloud.publishCount = 0;
    mockOta.performCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-b\",\"request_id\":\"ota-x\","
        "\"url\":\"https://cdn.kiddoji.com/ota/manifest.json\"}");
    coord.update();

    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "FIRMWARE_UPDATE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "not_owner"));
    TEST_ASSERT_EQUAL_UINT32(0, mockOta.performCount);
}

void test_coordinator_firmware_update_unavailable_without_ota_engine() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-no-ota");

    mockCloud.publishCount = 0;
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\",\"request_id\":\"ota-no\","
        "\"url\":\"https://cdn.kiddoji.com/ota/manifest.json\"}");
    coord.update();

    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "FIRMWARE_UPDATE_ACK"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"ok\":false"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "ota_unavailable"));
}

void test_coordinator_quest_outcome_outbox_ack_and_reconnect_drain() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    // Pair so tasks/outbound ACK is authorized.
    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-qout");
    TEST_ASSERT_TRUE(coord.hasOwnerClientId());

    // Offline completion must still enqueue.
    mockCloud.disconnect();
    HabitDefinition offlineChore{101, HabitCategory::HYGIENE, "Brush Teeth", 50, 0};
    TEST_ASSERT_TRUE(coord.handleChoreCompleted(offlineChore, 1725580000, "child-leo-uuid", "04A1B2C3D4E5F6"));
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.recordCount);
    TEST_ASSERT_EQUAL_UINT8(0, mockStorage.lastRecord.syncedWithCloud);

    CompletedTaskRecord pending[4];
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));
    const uint32_t recordId = pending[0].recordId;

    // Reconnect → drain republishes but does NOT mark synced until ACK.
    mockCloud.connect("mock-ssid", "mock-pass");
    mockCloud.publishCount = 0;
    coord.onMqttConnected();
    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"record_id\":"));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedTopic, "tasks/inbound"));
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));

    // PWA ACK clears the outbox row.
    char ackJson[192];
    std::snprintf(ackJson, sizeof(ackJson),
        "{\"action\":\"QUEST_OUTCOME_ACK\",\"record_id\":%u,\"client_id\":\"phone-a\",\"ok\":true}",
        static_cast<unsigned>(recordId));
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound", ackJson);
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.getUnsyncedRecords(pending, 4));
    TEST_ASSERT_EQUAL_UINT8(1, mockStorage.records[0].syncedWithCloud);

    // Quest UUID path: publishQuestOutcome while online still waits for ACK.
    mockCloud.publishCount = 0;
    // Access via completing an active quest would need full AppState; call the public
    // drain/ack surface by completing another chore and ACKing.
    TEST_ASSERT_TRUE(coord.handleChoreCompleted(offlineChore, 1725580100, "child-leo-uuid", "04A1B2C3D4E5F6"));
    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"task_id\":\"101\""));
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));
    const uint32_t recordId2 = pending[0].recordId;
    std::snprintf(ackJson, sizeof(ackJson),
        "{\"action\":\"QUEST_OUTCOME_ACK\",\"record_id\":%u,\"client_id\":\"phone-a\",\"ok\":true}",
        static_cast<unsigned>(recordId2));
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound", ackJson);
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.getUnsyncedRecords(pending, 4));

    // Quest UUID path via active-quest NFC completion.
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush Teeth\","
        "\"points\":50,\"estimate_seconds\":300,\"start_time\":1725580000}]}]}"));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo", "dragon_crimson");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    coord.getAppState().setActiveQuest("child-leo-uuid", "q-teeth", 1725580200, 1725580500);
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04; tag.uid[1] = 0xA1; tag.uid[2] = 0xB2; tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4; tag.uid[5] = 0xE5; tag.uid[6] = 0xF6;
    mockCloud.publishCount = 0;
    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, 1725580250));
    TEST_ASSERT_TRUE(mockCloud.publishCount >= 1);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"task_id\":\"q-teeth\""));
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"outcome\":\"completed\""));
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));
    TEST_ASSERT_EQUAL_STRING("q-teeth", pending[0].questId);
    const uint32_t questRecordId = pending[0].recordId;
    std::snprintf(ackJson, sizeof(ackJson),
        "{\"action\":\"QUEST_OUTCOME_ACK\",\"record_id\":%u,\"client_id\":\"phone-a\",\"ok\":true}",
        static_cast<unsigned>(questRecordId));
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/tasks/outbound", ackJson);
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.getUnsyncedRecords(pending, 4));
}

static bool extractQuotedField(const char* json, const char* key, char* out, size_t outLen) {
    if (!json || !key || !out || outLen == 0) return false;
    out[0] = '\0';
    char needle[64];
    std::snprintf(needle, sizeof(needle), "\"%s\":\"", key);
    const char* p = std::strstr(json, needle);
    if (!p) return false;
    p += std::strlen(needle);
    const char* end = std::strchr(p, '"');
    if (!end) return false;
    size_t n = static_cast<size_t>(end - p);
    if (n >= outLen) n = outLen - 1;
    std::memcpy(out, p, n);
    out[n] = '\0';
    return true;
}

static bool isOutcomeEventIdFormat(const char* id, const char* hubId, uint32_t recordId) {
    char prefix[96];
    std::snprintf(prefix, sizeof(prefix), "evt-qout-%s-", hubId);
    if (std::strncmp(id, prefix, std::strlen(prefix)) != 0) return false;
    const char* epoch = id + std::strlen(prefix);
    for (int i = 0; i < 8; ++i) {
        const char c = epoch[i];
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f'))) return false;
    }
    char suffix[24];
    std::snprintf(suffix, sizeof(suffix), "-%u", static_cast<unsigned>(recordId));
    return std::strcmp(epoch + 8, suffix) == 0;
}

void test_coordinator_outcome_event_id_stable_on_republish_and_reboot() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    const char* hub = mockCloud.getHubId();

    char firstId[96]{};
    uint32_t recordId = 0;
    {
        TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
        coord.initialize();
        mockCloud.connect("mock-ssid", "mock-pass");
        claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-evtid");

        HabitDefinition chore{101, HabitCategory::HYGIENE, "Brush Teeth", 50, 0};
        TEST_ASSERT_TRUE(coord.handleChoreCompleted(chore, 1725580000, "child-leo-uuid", "04A1B2C3D4E5F6"));
        CompletedTaskRecord pending[4];
        TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));
        recordId = pending[0].recordId;

        // Live publish: /evt and legacy tasks/inbound carry the identical event_id (= envelope id).
        const char* inboundTopic = nullptr;
        const char* evtTopic = nullptr;
        const char* inbound = mockCloud.findRecentPayload("\"kind\":\"outcome\"", 0, &inboundTopic);
        const char* evt = mockCloud.findRecentPayload("\"kind\":\"outcome\"", 1, &evtTopic);
        TEST_ASSERT_NOT_NULL(inbound);
        TEST_ASSERT_NOT_NULL(evt);
        TEST_ASSERT_NOT_NULL(std::strstr(inboundTopic, "tasks/inbound"));
        TEST_ASSERT_NOT_NULL(std::strstr(evtTopic, "/evt"));
        char inboundId[96]{}, evtId[96]{}, envId[96]{};
        TEST_ASSERT_TRUE(extractQuotedField(inbound, "event_id", inboundId, sizeof(inboundId)));
        TEST_ASSERT_TRUE(extractQuotedField(evt, "event_id", evtId, sizeof(evtId)));
        TEST_ASSERT_TRUE(extractQuotedField(evt, "id", envId, sizeof(envId)));
        TEST_ASSERT_EQUAL_STRING(inboundId, evtId);
        TEST_ASSERT_EQUAL_STRING(evtId, envId);
        TEST_ASSERT_TRUE(isOutcomeEventIdFormat(evtId, hub, recordId));
        char recField[32];
        std::snprintf(recField, sizeof(recField), "\"record_id\":%u", static_cast<unsigned>(recordId));
        TEST_ASSERT_NOT_NULL(std::strstr(evt, recField));
        std::strncpy(firstId, evtId, sizeof(firstId) - 1);

        // Reconnect drain republishes the same id.
        coord.onMqttConnected();
        const char* again = mockCloud.findRecentPayload("\"kind\":\"outcome\"");
        char againId[96]{};
        TEST_ASSERT_TRUE(extractQuotedField(again, "event_id", againId, sizeof(againId)));
        TEST_ASSERT_EQUAL_STRING(firstId, againId);
    }

    // Reboot: new coordinator on the same storage keeps the persisted epoch.
    TappyHeroesCoordinator rebooted(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    rebooted.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    rebooted.onMqttConnected();
    const char* afterBoot = mockCloud.findRecentPayload("\"kind\":\"outcome\"");
    char bootId[96]{};
    TEST_ASSERT_TRUE(extractQuotedField(afterBoot, "event_id", bootId, sizeof(bootId)));
    TEST_ASSERT_EQUAL_STRING(firstId, bootId);
}

void test_coordinator_outcome_event_id_unique_across_factory_reset() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-reset");

    HabitDefinition chore{101, HabitCategory::HYGIENE, "Brush Teeth", 50, 0};
    TEST_ASSERT_TRUE(coord.handleChoreCompleted(chore, 1725580000, "child-leo-uuid", "04A1B2C3D4E5F6"));
    char beforeId[96]{};
    TEST_ASSERT_TRUE(extractQuotedField(mockCloud.findRecentPayload("\"kind\":\"outcome\""), "event_id",
                                        beforeId, sizeof(beforeId)));
    const uint32_t epochBefore = mockStorage.outboxEpoch;
    TEST_ASSERT_NOT_EQUAL(0, epochBefore);

    TEST_ASSERT_TRUE(coord.handleFactoryResetJson("{\"action\":\"factory_reset\"}"));
    TEST_ASSERT_NOT_EQUAL(0, mockStorage.outboxEpoch);
    TEST_ASSERT_NOT_EQUAL(epochBefore, mockStorage.outboxEpoch);

    // Record ids restart (outbox wiped) but the event id must not collide with the old one.
    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-reset-2");
    TEST_ASSERT_TRUE(coord.handleChoreCompleted(chore, 1725590000, "child-leo-uuid", "04A1B2C3D4E5F6"));
    CompletedTaskRecord pending[4];
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));
    char afterId[96]{};
    TEST_ASSERT_TRUE(extractQuotedField(mockCloud.findRecentPayload("\"kind\":\"outcome\""), "event_id",
                                        afterId, sizeof(afterId)));
    TEST_ASSERT_TRUE(isOutcomeEventIdFormat(afterId, mockCloud.getHubId(), pending[0].recordId));
    TEST_ASSERT_TRUE(std::strcmp(beforeId, afterId) != 0);

    // A stale ACK echoing the pre-reset event id must not clear the new row.
    char staleAck[256];
    std::snprintf(staleAck, sizeof(staleAck),
        "{\"action\":\"QUEST_OUTCOME_ACK\",\"record_id\":%u,\"event_id\":\"%s\",\"client_id\":\"phone-a\",\"ok\":true}",
        static_cast<unsigned>(pending[0].recordId), beforeId);
    TEST_ASSERT_FALSE(coord.handleQuestOutcomeAckJson(staleAck));
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));

    // Legacy PWA fallback id ("evt-qout-<n>") is still honoured.
    char legacyAck[256];
    std::snprintf(legacyAck, sizeof(legacyAck),
        "{\"action\":\"QUEST_OUTCOME_ACK\",\"record_id\":%u,\"event_id\":\"evt-qout-%u\",\"client_id\":\"phone-a\",\"ok\":true}",
        static_cast<unsigned>(pending[0].recordId), static_cast<unsigned>(pending[0].recordId));
    TEST_ASSERT_TRUE(coord.handleQuestOutcomeAckJson(legacyAck));
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.getUnsyncedRecords(pending, 4));

    TEST_ASSERT_TRUE(coord.handleChoreCompleted(chore, 1725590100, "child-leo-uuid", "04A1B2C3D4E5F6"));
    TEST_ASSERT_EQUAL_UINT32(1, mockStorage.getUnsyncedRecords(pending, 4));
    TEST_ASSERT_TRUE(extractQuotedField(mockCloud.findRecentPayload("\"kind\":\"outcome\""), "event_id",
                                        afterId, sizeof(afterId)));

    char goodAck[256];
    std::snprintf(goodAck, sizeof(goodAck),
        "{\"action\":\"QUEST_OUTCOME_ACK\",\"record_id\":%u,\"event_id\":\"%s\",\"client_id\":\"phone-a\",\"ok\":true}",
        static_cast<unsigned>(pending[0].recordId), afterId);
    TEST_ASSERT_TRUE(coord.handleQuestOutcomeAckJson(goodAck));
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.getUnsyncedRecords(pending, 4));
}

void test_hfmp_outcome_event_id_fits_payload_cap() {
    char id[hfmp::kOutcomeEventIdCap];
    const int idLen = hfmp::formatOutcomeEventId(id, sizeof(id), "HF-HUB-ABCDEFGHIJKLMNOPQRSTUVWX1",
                                                 0xFFFFFFFFu, 4294967295u);
    TEST_ASSERT_TRUE(idLen > 0 && static_cast<size_t>(idLen) < sizeof(id));
    TEST_ASSERT_EQUAL_STRING("evt-qout-HF-HUB-ABCDEFGHIJKLMNOPQRSTUVWX1-ffffffff-4294967295", id);

    char legacy[hfmp::kOutcomeEventIdCap];
    hfmp::formatOutcomeEventId(legacy, sizeof(legacy), "HF-HUB-1", 0x1234u, 7, 9);
    TEST_ASSERT_EQUAL_STRING("evt-qout-7", legacy);

    char buf[hfmp::kPayloadCap];
    const int n = hfmp::formatOutcomeWithEventId(
        buf, sizeof(buf), 4294967295u, id, "HF-HUB-ABCDEFGHIJKLMNOPQRSTUVWX1",
        "0123456789012345678901234567890123456789", "0123456789012345678901234567890123456789",
        "04A1B2C3D4E5F6X", 4294967295u, 4294967295u, 4294967295u, "completedxxxxxx", "COMPLETED", true);
    TEST_ASSERT_TRUE(n > 0);
    TEST_ASSERT_TRUE(static_cast<size_t>(n) < sizeof(buf));
}

/// MockStorageService whose outcome rows live in the real 256-row QuestOutbox.
class OutboxMockStorage : public MockStorageService {
public:
    OutboxMockStorage() { outbox.begin(&backend); }
    bool appendTaskRecord(const CompletedTaskRecord& record) override {
        lastRecord = record;
        return outbox.append(record) == QuestOutbox::AppendResult::Ok;
    }
    size_t getUnsyncedRecords(CompletedTaskRecord* out, size_t maxCount) override {
        return outbox.getUnsynced(out, maxCount);
    }
    size_t getUnsyncedRecordsAfter(uint32_t after, CompletedTaskRecord* out, size_t maxCount) override {
        return outbox.getUnsynced(out, maxCount, after);
    }
    bool markRecordSyncedById(uint32_t recordId) override { return outbox.markSyncedById(recordId); }
    bool markRecordsSynced(uint32_t upTo) override { return outbox.markSyncedUpTo(upTo); }
    uint32_t getLastRecordId() override { return outbox.lastRecordId(); }
    bool isOutboxBacklogFull() override { return outbox.backlogFull(); }

    MemoryQuestOutboxBackend backend;
    QuestOutbox outbox;
};

static size_t collectHandshakeRecordIds(const char* resp, uint32_t* ids, size_t maxIds) {
    const char* arr = std::strstr(resp, "\"pending_records\":[");
    if (!arr) return 0;
    const char* end = std::strstr(arr, "]");
    size_t n = 0;
    const char* p = arr;
    while ((p = std::strstr(p, "{\"record_id\":")) != nullptr && p < end && n < maxIds) {
        ids[n++] = static_cast<uint32_t>(std::strtoul(p + 13, nullptr, 10));
        p += 13;
    }
    return n;
}

void test_coordinator_handshake_pages_full_outbox_with_event_ids() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    OutboxMockStorage storage;
    MockCloudTransport mockCloud;

    // Max-width ids so the page budget (not the row cap) forces paging.
    constexpr uint32_t kRows = 60;
    for (uint32_t i = 1; i <= kRows; ++i) {
        CompletedTaskRecord r{};
        r.recordId = i;
        r.completionEpoch = 1725580000 + i;
        r.earnedPoints = 50;
        r.status = TaskStatus::COMPLETED_LOCAL;
        std::snprintf(r.childId, sizeof(r.childId), "child-%033u", static_cast<unsigned>(i));
        std::snprintf(r.questId, sizeof(r.questId), "quest-%033u", static_cast<unsigned>(i));
        std::snprintf(r.outcome, sizeof(r.outcome), "%s", (i % 2) ? "completed" : "timeout");
        TEST_ASSERT_TRUE(storage.appendTaskRecord(r));
    }
    // Acked rows are never replayed.
    TEST_ASSERT_TRUE(storage.markRecordSyncedById(5));

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &storage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-hs-page");

    uint32_t seen[kRows]{};
    size_t seenCount = 0;
    uint32_t after = 0;
    size_t pages = 0;
    bool more = true;
    while (more) {
        TEST_ASSERT_TRUE_MESSAGE(pages < 32, "handshake paging did not terminate");
        char req[192];
        if (pages == 0) {
            std::snprintf(req, sizeof(req),
                "{\"action\":\"SYNC_HANDSHAKE\",\"client_id\":\"phone-a\",\"request_id\":\"hs-p%u\"}",
                static_cast<unsigned>(pages));
        } else {
            std::snprintf(req, sizeof(req),
                "{\"action\":\"SYNC_HANDSHAKE\",\"client_id\":\"phone-a\",\"request_id\":\"hs-p%u\","
                "\"after_record_id\":%u}", static_cast<unsigned>(pages), static_cast<unsigned>(after));
        }
        TEST_ASSERT_TRUE(coord.handleSyncHandshakeRequestJson(req));
        const char* resp = mockCloud.findRecentPayload("\"SYNC_HANDSHAKE_RESPONSE\"");
        TEST_ASSERT_NOT_NULL(resp);
        TEST_ASSERT_TRUE(std::strlen(resp) < 4096);
        TEST_ASSERT_EQUAL_CHAR('}', resp[std::strlen(resp) - 1]);

        uint32_t ids[32];
        const size_t n = collectHandshakeRecordIds(resp, ids, 32);
        TEST_ASSERT_TRUE_MESSAGE(n >= 1, "every page must carry at least one record");
        size_t eventIds = 0;
        for (const char* q = resp; (q = std::strstr(q, "\"event_id\":\"evt-qout-")) != nullptr; ++q) ++eventIds;
        TEST_ASSERT_EQUAL_UINT32(n, eventIds);
        for (size_t i = 0; i < n; ++i) {
            TEST_ASSERT_TRUE(ids[i] > after);
            TEST_ASSERT_TRUE(seenCount < kRows);
            seen[seenCount++] = ids[i];
        }
        more = std::strstr(resp, "\"more\":true") != nullptr;
        if (!more) TEST_ASSERT_NOT_NULL(std::strstr(resp, "\"more\":false"));
        char nextField[48];
        std::snprintf(nextField, sizeof(nextField), "\"next_after_record_id\":%u",
                      static_cast<unsigned>(ids[n - 1]));
        TEST_ASSERT_NOT_NULL(std::strstr(resp, nextField));
        after = ids[n - 1];
        ++pages;
    }
    TEST_ASSERT_TRUE(pages > 1);
    TEST_ASSERT_EQUAL_UINT32(kRows - 1, seenCount);
    uint32_t expect = 1;
    for (size_t i = 0; i < seenCount; ++i, ++expect) {
        if (expect == 5) ++expect;
        TEST_ASSERT_EQUAL_UINT32(expect, seen[i]);
    }

    // Past the tail: empty page, more=false, cursor echoes the request.
    char tailReq[192];
    std::snprintf(tailReq, sizeof(tailReq),
        "{\"action\":\"SYNC_HANDSHAKE\",\"client_id\":\"phone-a\",\"request_id\":\"hs-tail\","
        "\"after_record_id\":%u}", static_cast<unsigned>(kRows));
    TEST_ASSERT_TRUE(coord.handleSyncHandshakeRequestJson(tailReq));
    const char* tail = mockCloud.findRecentPayload("\"hs-tail\"");
    TEST_ASSERT_NOT_NULL(tail);
    TEST_ASSERT_NOT_NULL(std::strstr(tail, "\"pending_records\":[]"));
    TEST_ASSERT_NOT_NULL(std::strstr(tail, "\"more\":false"));
    char tailNext[48];
    std::snprintf(tailNext, sizeof(tailNext), "\"next_after_record_id\":%u", static_cast<unsigned>(kRows));
    TEST_ASSERT_NOT_NULL(std::strstr(tail, tailNext));
}

void test_coordinator_voice_cdn_multi_slot_cache_and_sync() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();

    // audio/prompt caches by note id (auto_play false — no stream attempt needed).
    TEST_ASSERT_TRUE(coord.handleAudioPromptJson(
        "{\"client_id\":\"phone-a\",\"voice_note_id\":\"note-a\","
        "\"wav_cdn_url\":\"https://cdn.example/a.wav\",\"auto_play\":false}"));
    TEST_ASSERT_TRUE(coord.handleAudioPromptJson(
        "{\"client_id\":\"phone-a\",\"voice_note_id\":\"note-b\","
        "\"wav_cdn_url\":\"https://cdn.example/b.wav\",\"auto_play\":false}"));

    char url[256]{};
    TEST_ASSERT_TRUE(coord.lookupVoiceCdnUrl("note-a", url, sizeof(url)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/a.wav", url);
    TEST_ASSERT_TRUE(coord.lookupVoiceCdnUrl("note-b", url, sizeof(url)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/b.wav", url);

    // HOUSEHOLD_STATE_SYNC with voice_cdn_url refreshes / adds slots without audio/prompt.
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Teeth\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":true,\"is_completed\":false,"
        "\"voice_note_id\":\"note-c\",\"voice_cdn_url\":\"https://cdn.example/c.wav\"},"
        "{\"quest_id\":\"q2\",\"quest_name\":\"Bed\",\"points\":50,"
        "\"start_time\":1700003600,\"has_voice_note\":true,\"is_completed\":false,"
        "\"voice_note_id\":\"note-a\",\"voice_cdn_url\":\"https://cdn.example/a2.wav\"}]}]}"));

    TEST_ASSERT_TRUE(coord.lookupVoiceCdnUrl("note-c", url, sizeof(url)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/c.wav", url);
    TEST_ASSERT_TRUE(coord.lookupVoiceCdnUrl("note-a", url, sizeof(url)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/a2.wav", url);
    // note-b still present (8-slot cache; not overwritten by two sync entries).
    TEST_ASSERT_TRUE(coord.lookupVoiceCdnUrl("note-b", url, sizeof(url)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/b.wav", url);

    ChildProfile child = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", child));
    TEST_ASSERT_EQUAL_UINT8(2, child.questCount);
    TEST_ASSERT_TRUE(child.quests[0].hasVoiceNote);
    TEST_ASSERT_EQUAL_STRING("note-c", child.quests[0].voiceNoteId);

    // Cache survives reboot via NVS (new coordinator + same storage).
    TappyHeroesCoordinator coord2(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord2.initialize();
    char url2[256]{};
    TEST_ASSERT_TRUE(coord2.lookupVoiceCdnUrl("note-c", url2, sizeof(url2)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/c.wav", url2);
    TEST_ASSERT_TRUE(coord2.lookupVoiceCdnUrl("note-a", url2, sizeof(url2)));
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/a2.wav", url2);
}

void test_coordinator_audio_prompt_never_auto_plays() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage);
    coord.initialize();

    mockAudio.cueCount = 0;
    // auto_play true is ignored — sync only caches metadata.
    TEST_ASSERT_TRUE(coord.handleAudioPromptJson(
        "{\"client_id\":\"phone-a\",\"voice_note_id\":\"note-x\",\"wav_cdn_url\":\"\",\"auto_play\":true}"));
    TEST_ASSERT_EQUAL_UINT32(0, mockAudio.cueCount);
}

void test_coordinator_dashboard_quest_tap_replays_voice() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage);
    coord.initialize();

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-voice\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700050000,\"has_voice_note\":true,\"is_completed\":false,"
        "\"voice_note_id\":\"note-dash\",\"voice_cdn_url\":\"\"},"
        "{\"quest_id\":\"q-silent\",\"quest_name\":\"Make bed\",\"points\":40,"
        "\"start_time\":1700053600,\"has_voice_note\":false,\"is_completed\":false}]}]}"));
    coord.getAppState().setFocusedChildId("child-leo-uuid");

    mockAudio.cueCount = 0;
    coord.onDashboardQuestRowTapped(0);
    // Dashboard voice is deferred to Core 0 scheduler (avoids blanking LVGL).
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    coord.tickQuestScheduler(1700050000);
    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.cueCount);
    TEST_ASSERT_EQUAL(AudioCue::WELCOME, mockAudio.lastCue);

    mockAudio.cueCount = 0;
    coord.onDashboardQuestRowTapped(1);
    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.cueCount);
    TEST_ASSERT_EQUAL(AudioCue::TAP_FEEDBACK, mockAudio.lastCue);
}

void test_coordinator_sync_keeps_collection_open() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}"));

    // Kid opened Collection from the household board.
    coord.getAppState().setFocusedChildId("child-leo-uuid");
    coord.getAppState().setUiScreen(UiScreen::Collection);
    const uint32_t loadsBefore = mockDisplay.loadingScreenCount;

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":2,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":20,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}"));

    // Sync must refresh Collection in place — not yank to Loading (Back felt broken).
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::Collection),
                      static_cast<int>(coord.getAppState().uiScreen()));
    TEST_ASSERT_EQUAL_UINT32(loadsBefore, mockDisplay.loadingScreenCount);
}

void test_coordinator_voice_cdn_play_pauses_mqtt_for_https() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-voice\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":true,\"is_completed\":false,"
        "\"voice_note_id\":\"note-tls\",\"voice_cdn_url\":\"https://cdn.example/voice.wav\"}]}]}"));
    coord.getAppState().setFocusedChildId("child-leo-uuid");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    mockCloud.pauseBrokerCount = 0;
    mockCloud.resumeBrokerCount = 0;
    mockAudio.cueCount = 0;
    coord.onDashboardQuestRowTapped(0);
    coord.tickQuestScheduler(1700000000);

    // Native builds cannot stream HTTPS audio, so play falls back to WELCOME —
    // but MQTT must still be paused/resumed around the CDN attempt (#279 parity).
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.pauseBrokerCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockCloud.resumeBrokerCount);
    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.cueCount);
    TEST_ASSERT_EQUAL(AudioCue::WELCOME, mockAudio.lastCue);
}

void test_coordinator_pre_start_voice_plays_once_in_lead_window() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    // Quest starts at T=1700050180; at T=1700050000 we are exactly 3 minutes out (daytime).
    const uint32_t start = 1700050180;
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-voice\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700050180,\"has_voice_note\":true,\"is_completed\":false,"
        "\"voice_note_id\":\"note-pre\",\"voice_cdn_url\":\"\"}]}]}"));

    mockAudio.cueCount = 0;
    // Too early (more than 3 minutes out) — silent.
    coord.tickQuestScheduler(start - 181);
    TEST_ASSERT_EQUAL_UINT32(0, mockAudio.cueCount);

    // Enter lead window — plays once (WELCOME fallback, no CDN URL).
    coord.tickQuestScheduler(start - 180);
    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.cueCount);
    TEST_ASSERT_EQUAL(AudioCue::WELCOME, mockAudio.lastCue);

    mockAudio.cueCount = 0;
    coord.tickQuestScheduler(start - 120);
    TEST_ASSERT_EQUAL_UINT32(0, mockAudio.cueCount); // deduped

    // T-60s triggers fun pre-start alert cue
    coord.tickQuestScheduler(start - 60);
    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.cueCount);
    TEST_ASSERT_EQUAL(AudioCue::QUEST_PRE_START, mockAudio.lastCue);

    mockAudio.cueCount = 0;

    // At/after start — pre-start window closed (no extra play from this path).
    coord.tickQuestScheduler(start);
    TEST_ASSERT_EQUAL_UINT32(0, mockAudio.cueCount);
}

void test_coordinator_due_quest_auto_wakes_without_band() {
    // Due quest must light the glass into Doing without waiting for NFC.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    coord.tickQuestScheduler(now);
    coord.update();

    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::QuestActive),
                      static_cast<int>(coord.getAppState().uiScreen()));
    ActiveQuestRef active = coord.getAppState().activeQuest();
    TEST_ASSERT_TRUE(active.active);
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", active.childId);
    TEST_ASSERT_EQUAL_STRING("q-teeth", active.questId);
    TEST_ASSERT_TRUE(mockDisplay.questActiveCount >= 1);
}

void test_coordinator_repaints_executing_when_stuck_on_loading_board() {
    // Regression: active slot set but ShowQuestActive dropped / board still up →
    // kids saw "Ready now - go!" forever. Tick must re-open Executing.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    coord.tickQuestScheduler(now);
    coord.update();
    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);
    const uint32_t afterWake = mockDisplay.questActiveCount;
    TEST_ASSERT_TRUE(afterWake >= 1);

    // Simulate dropped UI: board owns the glass while AppState still has an active slot.
    mockDisplay.loadingScreenActive = true;
    mockDisplay.questActiveCount = 0; // hides Executing from isLoadingScreenActive
    coord.getAppState().setUiScreen(UiScreen::BootLoading);

    coord.tickQuestScheduler(now + 5);
    coord.update();

    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::QuestActive),
                      static_cast<int>(coord.getAppState().uiScreen()));
    TEST_ASSERT_TRUE(mockDisplay.questActiveCount >= 1);
}

void test_coordinator_due_quest_bypasses_standby_ready() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo",
                                                 "dragon_crimson");

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04;
    tag.uid[1] = 0xA1;
    tag.uid[2] = 0xB2;
    tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4;
    tag.uid[5] = 0xE5;
    tag.uid[6] = 0xF6;

    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, now));
    coord.update();

    // Due at NFC time → Executing quest screen, not Standby "Ready now".
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::QuestActive),
                      static_cast<int>(coord.getAppState().uiScreen()));
    ActiveQuestRef active = coord.getAppState().activeQuest();
    TEST_ASSERT_TRUE(active.active);
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", active.childId);
    TEST_ASSERT_EQUAL_STRING("q-teeth", active.questId);
    TEST_ASSERT_TRUE(mockDisplay.questActiveCount >= 1);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.standbyCount);
}

void test_coordinator_due_quest_bypasses_with_ntp_grace() {
    // Hub clock slightly behind reminder start_time used to stick on Nest "Ready now".
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725580900;
    const uint32_t startSoon = now + 60; // within +180s grace
    char json[640];
    std::snprintf(json, sizeof(json),
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":%u,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}",
        static_cast<unsigned>(startSoon));
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(json));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo",
                                                 "dragon_crimson");

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04;
    tag.uid[1] = 0xA1;
    tag.uid[2] = 0xB2;
    tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4;
    tag.uid[5] = 0xE5;
    tag.uid[6] = 0xF6;

    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, now));
    coord.update();

    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::QuestActive),
                      static_cast<int>(coord.getAppState().uiScreen()));
    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.standbyCount);
}

void test_coordinator_quest_complete_returns_to_household_board() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo",
                                                 "dragon_crimson");

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04;
    tag.uid[1] = 0xA1;
    tag.uid[2] = 0xB2;
    tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4;
    tag.uid[5] = 0xE5;
    tag.uid[6] = 0xF6;

    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, now));
    coord.update();
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::QuestActive),
                      static_cast<int>(coord.getAppState().uiScreen()));

    const uint32_t dashBefore = mockDisplay.dashboardForChildCount;
    const uint32_t standbyBefore = mockDisplay.standbyCount;
    const uint32_t loadingBefore = mockDisplay.loadingScreenCount;

    // One-tap finish: second NFC completes immediately (no 2s wake gate).
    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, now + 5));
    coord.update();

    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));
    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
    // Combined home: back to household board, not individual Nest/Standby.
    TEST_ASSERT_EQUAL_UINT32(standbyBefore, mockDisplay.standbyCount);
    TEST_ASSERT_TRUE(mockDisplay.loadingScreenCount > loadingBefore);
    TEST_ASSERT_EQUAL_UINT32(dashBefore, mockDisplay.dashboardForChildCount);
    TEST_ASSERT_TRUE(mockDisplay.celebrationCount >= 1);
}

void test_coordinator_household_board_skips_kids_without_next_quest() {
    // No upcoming quest → no "Free time!" dummy tile and no mystery chibi bind.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725580900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-stephen\",\"name\":\"Stephen\",\"current_points\":0,"
        "\"quests\":[]},"
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":10,"
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    mockDisplay.loadingKidBindCount = 0;
    mockDisplay.lastLoadingKidAvatarImg = reinterpret_cast<const void*>(0x1);
    mockDisplay.lastLoadingQuestName[0] = '\0';
    coord.refreshLoadingHouseholdBoardUi(now);

    // Only Leo (has a next quest) binds a tile — Stephen with empty quests is omitted.
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.loadingKidBindCount);
    TEST_ASSERT_EQUAL_STRING("Brush teeth", mockDisplay.lastLoadingQuestName);
    // No AI pet plate yet → avatar stays null (UI must not invent mystery chibi).
    TEST_ASSERT_NULL(mockDisplay.lastLoadingKidAvatarImg);
}

void test_coordinator_loading_screen_updates_avatar_to_latest_rewarded_character() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725580900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    // Prepare a mock THIMG1 plate for q-teeth in evolutionAssetStore
    uint8_t thimgData[32]{};
    thimgData[0] = 'T'; thimgData[1] = 'H'; thimgData[2] = 'I'; thimgData[3] = 'M'; thimgData[4] = 'G'; thimgData[5] = '1';
    char pathTeeth[tappyheroes::domain::kEvoMaxPathLen]{};
    tappyheroes::domain::evoBuildAssetPath(pathTeeth, sizeof(pathTeeth), "child-leo-uuid", "q-teeth", 1, "l1.bin");
    TEST_ASSERT_TRUE(coord.evolutionAssetStore().writeAtomic(pathTeeth, thimgData, sizeof(thimgData)));

    // 1. Upcoming quest, no rewarded plate yet -> tile binds with null avatar (no chibi filler)
    mockDisplay.loadingKidBindCount = 0;
    coord.refreshLoadingHouseholdBoardUi(now);
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.loadingKidBindCount);
    TEST_ASSERT_EQUAL_STRING("Brush teeth", mockDisplay.lastLoadingQuestName);
    TEST_ASSERT_NULL(mockDisplay.lastLoadingKidAvatarImg);

    // 2. Complete the only quest -> no upcoming quest means no household tile (no Free time!)
    uint32_t pts = 0;
    TEST_ASSERT_TRUE(coord.getAppState().markQuestCompleted("child-leo-uuid", "q-teeth", &pts));
    mockDisplay.loadingKidBindCount = 0;
    mockDisplay.lastLoadingQuestName[0] = '\0';
    coord.refreshLoadingHouseholdBoardUi(now);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.loadingKidBindCount);
    TEST_ASSERT_TRUE(std::strstr(mockDisplay.lastLoadingQuestName, "Free time") == nullptr);

    // 3. Add incomplete q-bed + plate; rewarded q-teeth plate becomes the board avatar
    char pathBed[tappyheroes::domain::kEvoMaxPathLen]{};
    tappyheroes::domain::evoBuildAssetPath(pathBed, sizeof(pathBed), "child-leo-uuid", "q-bed", 1, "l1.bin");
    uint8_t thimgDataBed[40]{};
    thimgDataBed[0] = 'T'; thimgDataBed[1] = 'H'; thimgDataBed[2] = 'I'; thimgDataBed[3] = 'M';
    thimgDataBed[4] = 'G'; thimgDataBed[5] = '1';
    TEST_ASSERT_TRUE(coord.evolutionAssetStore().writeAtomic(pathBed, thimgDataBed, sizeof(thimgDataBed)));

    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"quests\":["
        "{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,\"start_time\":1725580000,\"estimate_duration_minutes\":15,\"is_completed\":true},"
        "{\"quest_id\":\"q-bed\",\"quest_name\":\"Go to bed\",\"points\":50,\"start_time\":1725582000,\"estimate_duration_minutes\":15,\"is_completed\":false}"
        "]}"
        "]}"));

    mockDisplay.loadingKidBindCount = 0;
    coord.refreshLoadingHouseholdBoardUi(now);
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.loadingKidBindCount);
    TEST_ASSERT_EQUAL_STRING("Go to bed", mockDisplay.lastLoadingQuestName);
    TEST_ASSERT_EQUAL_PTR(mockDisplay.avatarSlotTokens[0], mockDisplay.lastLoadingKidAvatarImg);
    TEST_ASSERT_EQUAL(sizeof(thimgData), mockDisplay.lastAvatarSlotLen);

    // 4. Complete q-bed while a third upcoming quest exists → avatar upgrades to newest rewarded plate
    TEST_ASSERT_TRUE(coord.getAppState().markQuestCompleted("child-leo-uuid", "q-bed", &pts));
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"quests\":["
        "{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,\"start_time\":1725580000,\"estimate_duration_minutes\":15,\"is_completed\":true},"
        "{\"quest_id\":\"q-bed\",\"quest_name\":\"Go to bed\",\"points\":50,\"start_time\":1725582000,\"estimate_duration_minutes\":15,\"is_completed\":true},"
        "{\"quest_id\":\"q-tidy\",\"quest_name\":\"Tidy room\",\"points\":40,\"start_time\":1725584000,\"estimate_duration_minutes\":15,\"is_completed\":false}"
        "]}"
        "]}"));
    mockDisplay.loadingKidBindCount = 0;
    coord.refreshLoadingHouseholdBoardUi(now);
    TEST_ASSERT_EQUAL_UINT32(1, mockDisplay.loadingKidBindCount);
    TEST_ASSERT_EQUAL_STRING("Tidy room", mockDisplay.lastLoadingQuestName);
    TEST_ASSERT_EQUAL_PTR(mockDisplay.avatarSlotTokens[0], mockDisplay.lastLoadingKidAvatarImg);
    TEST_ASSERT_EQUAL(sizeof(thimgDataBed), mockDisplay.lastAvatarSlotLen);
}

void test_coordinator_quiet_time_times_out_open_quests_for_every_child() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    // 21:50 UTC shared quest (30 min) for two kids; quiet time starts at 22:00.
    const uint32_t startTime = 1725573000;
    const uint32_t now = 1725573300;
    mockCloud.mockEpoch = now;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-pj\",\"quest_name\":\"Pajamas\",\"points\":50,"
        "\"start_time\":1725573000,\"estimate_duration_minutes\":30,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"unicorn\","
        "\"quests\":[{\"quest_id\":\"q-pj\",\"quest_name\":\"Pajamas\",\"points\":50,"
        "\"start_time\":1725573000,\"estimate_duration_minutes\":30,\"is_completed\":false}]}"
        "]}"));

    coord.tickQuestScheduler(now);
    coord.update();
    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL_UINT32(0, mockStorage.recordCount);

    const uint32_t bedtime = 1725573600 + 30;
    mockCloud.mockEpoch = bedtime;
    coord.tickQuestScheduler(bedtime);
    coord.update();

    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL_UINT32(0, coord.getAppState().activeQuestCount());
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));
    // One durable UNDONE outcome per incomplete child (outbox, not just a wire publish).
    TEST_ASSERT_EQUAL_UINT32(2, mockStorage.recordCount);
    bool leo = false, mia = false;
    for (size_t i = 0; i < mockStorage.recordCount; ++i) {
        TEST_ASSERT_EQUAL_STRING("timeout", mockStorage.records[i].outcome);
        TEST_ASSERT_EQUAL_STRING("q-pj", mockStorage.records[i].questId);
        if (std::strcmp(mockStorage.records[i].childId, "child-leo-uuid") == 0) leo = true;
        if (std::strcmp(mockStorage.records[i].childId, "child-mia-uuid") == 0) mia = true;
    }
    TEST_ASSERT_TRUE(leo && mia);
    TEST_ASSERT_TRUE(coord.getAppState().isTimedOutOccurrenceSuppressed("q-pj", startTime, bedtime));
}

void test_coordinator_quest_timeout_returns_to_household_no_rewake() {
    // Regression: timeout must publish UNDONE, leave Executing, and not auto-wake
    // the same past start_time (stuck Power Ring / miss overlay loop).
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t startTime = 1725537000;
    const uint32_t now = 1725537900;
    mockCloud.mockEpoch = now;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":1,\"is_completed\":false}]}"
        "]}"));

    coord.tickQuestScheduler(now);
    coord.update();
    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::QuestActive),
                      static_cast<int>(coord.getAppState().uiScreen()));

    ActiveQuestRef active = coord.getAppState().activeQuest();
    const uint32_t deadline = active.deadlineEpoch;
    TEST_ASSERT_TRUE(deadline > now);
    TEST_ASSERT_EQUAL_UINT32(now + 60, deadline);

    const uint32_t publishBefore = mockCloud.publishCount;
    const uint32_t loadingBefore = mockDisplay.loadingScreenCount;

    // Deadline elapsed → timeout.
    mockCloud.mockEpoch = deadline;
    coord.tickQuestScheduler(deadline);
    coord.update();

    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));
    TEST_ASSERT_TRUE(mockDisplay.loadingScreenCount > loadingBefore);
    TEST_ASSERT_TRUE(mockCloud.publishCount > publishBefore);
    TEST_ASSERT_NOT_NULL(std::strstr(mockCloud.lastPublishedPayload, "\"outcome\":\"timeout\""));
    TEST_ASSERT_TRUE(
        coord.getAppState().isTimedOutOccurrenceSuppressed("q-teeth", startTime, deadline));

    // Miss overlay hold, then advance — must stay on household board (no re-wake).
    mockCloud.mockEpoch = deadline + 5;
    coord.tickQuestScheduler(deadline + 5);
    coord.update();
    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));

    // Stale sync re-pushes the same past start_time — suppress must keep board.
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":1,\"is_completed\":false}]}"
        "]}"));
    mockCloud.mockEpoch = deadline + 10;
    coord.tickQuestScheduler(deadline + 10);
    coord.update();
    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));

    // Quest start_time must not be revived to the timed-out occurrence.
    ChildProfile leo = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", leo));
    TEST_ASSERT_EQUAL_STRING("q-teeth", leo.quests[0].questId);
    TEST_ASSERT_TRUE(leo.quests[0].startTime != startTime);
}

void test_coordinator_quest_timeout_waits_for_encourage_before_household() {
    // Miss overlay must not advance to household while STOCK_ENCOURAGE is still playing.
    // advanceAfterQuestWindow (no band) clears focused child via enterAsleepSession —
    // that clear is the household-return signal we assert on.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    mockAudio.holdEncouragePlaying = true;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537900;
    mockCloud.mockEpoch = now;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":1,\"is_completed\":false}]}"
        "]}"));

    coord.tickQuestScheduler(now);
    coord.update();
    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);

    const uint32_t deadline = coord.getAppState().activeQuest().deadlineEpoch;

    mockCloud.mockEpoch = deadline;
    coord.tickQuestScheduler(deadline);
    coord.update();

    TEST_ASSERT_EQUAL_UINT32(1, mockAudio.stockEncourageCount);
    TEST_ASSERT_EQUAL(static_cast<int>(AudioCue::STOCK_ENCOURAGE),
                      static_cast<int>(mockAudio.lastCue));
    TEST_ASSERT_TRUE(mockAudio.isPlaying());
    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);

    char focused[64]{};
    coord.getAppState().getFocusedChildId(focused, sizeof(focused));
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", focused);

    // Past min hold (~4s), but encourage still speaking — must NOT return to household yet.
    mockCloud.mockEpoch = deadline + 5;
    coord.tickQuestScheduler(deadline + 5);
    coord.update();
    TEST_ASSERT_TRUE(mockAudio.isPlaying());
    focused[0] = '\0';
    coord.getAppState().getFocusedChildId(focused, sizeof(focused));
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", focused);

    // Encourage finishes → next tick advances (clears focus = household board).
    mockAudio.finishPlaying();
    mockCloud.mockEpoch = deadline + 6;
    coord.tickQuestScheduler(deadline + 6);
    coord.update();
    TEST_ASSERT_FALSE(mockAudio.isPlaying());
    focused[0] = '\0';
    coord.getAppState().getFocusedChildId(focused, sizeof(focused));
    TEST_ASSERT_EQUAL_STRING("", focused);
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::BootLoading),
                      static_cast<int>(coord.getAppState().uiScreen()));
}

void test_coordinator_one_tap_completes_when_executing_already_active() {
    // Auto-wake / prior activate left Executing up — one NFC finishes (no wake-only hop).
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Brush teeth\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo",
                                                 "dragon_crimson");

    const uint32_t activated = now - 10;
    const uint32_t deadline = activated + 15u * 60u;
    coord.getAppState().setActiveQuest("child-leo-uuid", "q-teeth", activated, deadline, 1725537000);
    coord.getAppState().setFocusedChildId("child-leo-uuid");
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = 7;
    tag.uid[0] = 0x04;
    tag.uid[1] = 0xA1;
    tag.uid[2] = 0xB2;
    tag.uid[3] = 0xC3;
    tag.uid[4] = 0xD4;
    tag.uid[5] = 0xE5;
    tag.uid[6] = 0xF6;

    TEST_ASSERT_TRUE(coord.handleTagScanned(tag, now));
    coord.update();
    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_TRUE(mockDisplay.celebrationCount >= 1);
}

void test_coordinator_sibling_band_ignored_during_active_quest() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-teeth\",\"quest_name\":\"Teeth\",\"points\":50,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":15,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]}"
        "]}"));

    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo", "dragon_crimson");
    coord.getBandRegistry().registerOrUpdateBand("04AABBCCDDEEFF", "child-mia-uuid", "Mia", "dragon_crimson");

    // Leo's quest is active on glass — Mia's band must not steal navigation.
    coord.getAppState().setActiveQuest("child-leo-uuid", "q-teeth", 1725580000, 1725580900);
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    NfcTagResult miaTag{};
    miaTag.detected = true;
    miaTag.uidLength = 7;
    miaTag.uid[0] = 0x04; miaTag.uid[1] = 0xAA; miaTag.uid[2] = 0xBB; miaTag.uid[3] = 0xCC;
    miaTag.uid[4] = 0xDD; miaTag.uid[5] = 0xEE; miaTag.uid[6] = 0xFF;

    const bool handled = coord.handleTagScanned(miaTag, 1725580100);
    TEST_ASSERT_FALSE(handled);

    ActiveQuestRef active = coord.getAppState().activeQuest();
    TEST_ASSERT_TRUE(active.active);
    TEST_ASSERT_EQUAL_STRING("child-leo-uuid", active.childId);
    TEST_ASSERT_EQUAL_STRING("q-teeth", active.questId);
}

void test_coordinator_household_sync_with_evolution_urls_no_stack_bomb() {
    // Regression: cacheEvolutionFromHouseholdSync used EvolutionAssetEntry[16] (~12.8KB)
    // on the Arduino loop stack → stack canary after pair + Add Child.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c-evo");

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s-evo\","
        "\"expect_ack\":true,\"config_version\":3,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"hero_type\":\"dragon\",\"quests\":[{"
        "\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"is_completed\":false,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":7,"
        "\"assets\":{"
        "\"l1\":{\"url\":\"https://cdn.example/l1.bin\",\"sha256\":\"aaaaaaaaaaaaaaaa\",\"bytes\":100},"
        "\"geared\":{\"url\":\"https://cdn.example/g.bin\",\"sha256\":\"bbbbbbbbbbbbbbbb\",\"bytes\":200}"
        "}}}]}]}"));

    ChildProfile leo = ChildProfile::makeEmpty();
    TEST_ASSERT_TRUE(coord.getAppState().getChildById("child-leo-uuid", leo));
    TEST_ASSERT_EQUAL(1, (int)leo.questCount);
    TEST_ASSERT_EQUAL_UINT32(3, coord.getAppState().appliedConfigVersion());
    // Ready evolution meta survives the heap-backed cacheEvolutionFromHouseholdSync path.
    TEST_ASSERT_TRUE(leo.quests[0].evolution.status == EvolutionSyncStatus::Ready);
}

void test_coordinator_multi_kid_evolution_prefetch_drain_and_resident_swap() {
    // Per-kid adventure art: drain must fetch ALL PendingFetch slots across loop ticks,
    // and Standby/NFC for kid B must load slabs from /evo store (not only resident A).
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c-multi-evo");

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s-multi\","
        "\"expect_ack\":true,\"config_version\":11,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000100,\"is_completed\":false,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":1,"
        "\"assets\":{\"l1\":{\"url\":\"https://cdn.example/leo/l1.bin\",\"sha256\":\"\",\"bytes\":0},"
        "\"geared\":{\"url\":\"https://cdn.example/leo/geared.bin\",\"sha256\":\"\",\"bytes\":0}}}}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000100,\"is_completed\":false,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":1,"
        "\"assets\":{\"l1\":{\"url\":\"https://cdn.example/mia/l1.bin\",\"sha256\":\"\",\"bytes\":0},"
        "\"geared\":{\"url\":\"https://cdn.example/mia/geared.bin\",\"sha256\":\"\",\"bytes\":0}}}}]}"
        "]}"));

    TEST_ASSERT_EQUAL(2, (int)coord.evolutionAssetCache().count());
    TEST_ASSERT_TRUE(coord.hasPendingEvolutionFetch());

    mockCloud.pauseBrokerCount = 0;
    mockCloud.resumeBrokerCount = 0;

    // Tick 1: fetch Leo (or focused next). Tick 2+: Mia. Flag stays armed until all Ready.
    coord.drainPendingEvolutionPrefetch();
    coord.drainPendingEvolutionPrefetch();
    coord.drainPendingEvolutionPrefetch();

    TEST_ASSERT_FALSE(coord.hasPendingEvolutionFetch());
    // Each HTTPS prefetch tick must pause/resume MQTTS (#279 dual-TLS / transport audit P0).
    TEST_ASSERT_TRUE(mockCloud.pauseBrokerCount >= 2);
    TEST_ASSERT_EQUAL_UINT32(mockCloud.pauseBrokerCount, mockCloud.resumeBrokerCount);
    const auto* leoAssets = coord.evolutionAssetCache().find("child-leo", "q-shared");
    const auto* miaAssets = coord.evolutionAssetCache().find("child-mia", "q-shared");
    TEST_ASSERT_NOT_NULL(leoAssets);
    TEST_ASSERT_NOT_NULL(miaAssets);
    TEST_ASSERT_TRUE(leoAssets->localState == EvolutionLocalState::Ready);
    TEST_ASSERT_TRUE(miaAssets->localState == EvolutionLocalState::Ready);

    // Resident slabs hold the last prefetch target; swap to Mia from store for NFC/Standby.
    TEST_ASSERT_TRUE(coord.ensureEvolutionResident("child-mia", "q-shared", /*requireGeared=*/true));
    TEST_ASSERT_TRUE(coord.evolutionPrefetch().matches("child-mia", "q-shared"));
    TEST_ASSERT_TRUE(coord.evolutionPrefetch().bothReady());

    TEST_ASSERT_TRUE(coord.ensureEvolutionResident("child-leo", "q-shared", /*requireGeared=*/true));
    TEST_ASSERT_TRUE(coord.evolutionPrefetch().matches("child-leo", "q-shared"));
    TEST_ASSERT_TRUE(coord.evolutionPrefetch().bothReady());
}

void test_coordinator_evolution_failed_retries_on_resync() {
    // Regression: same URLs used to preserve Failed forever → Nest never retried HTTPS.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c-evo-retry");

    auto makeSync = [](unsigned configVersion, const char* requestId) {
        static char buf[768];
        std::snprintf(
            buf, sizeof(buf),
            "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"%s\","
            "\"expect_ack\":true,\"config_version\":%u,\"children\":[{"
            "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
            "\"hero_type\":\"dragon\",\"quests\":[{"
            "\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
            "\"start_time\":1700000000,\"is_completed\":false,"
            "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":7,"
            "\"assets\":{"
            "\"l1\":{\"url\":\"https://cdn.example/l1.bin\",\"sha256\":\"aaaaaaaaaaaaaaaa\",\"bytes\":100},"
            "\"geared\":{\"url\":\"https://cdn.example/g.bin\",\"sha256\":\"bbbbbbbbbbbbbbbb\",\"bytes\":200}"
            "}}}]}]}",
            requestId, configVersion);
        return buf;
    };

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(makeSync(5, "s-retry-1")));
    auto* slot = coord.evolutionAssetCache().findMutable("child-leo-uuid", "q-brush");
    TEST_ASSERT_NOT_NULL(slot);
    slot->localState = EvolutionLocalState::Failed;

    // Re-sync same URLs (newer config_version) — must leave PendingFetch so Core 0 retries.
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(makeSync(6, "s-retry-2")));
    const auto* after = coord.evolutionAssetCache().find("child-leo-uuid", "q-brush");
    TEST_ASSERT_NOT_NULL(after);
    TEST_ASSERT_TRUE(after->localState == EvolutionLocalState::PendingFetch);
    TEST_ASSERT_TRUE(coord.hasPendingEvolutionFetch());
}

void test_coordinator_evolution_prefetch_rebinds_l1_for_focused_child() {
    // Race: Nest paints stock before HTTPS finishes; QUEST_L1_READY must rebind L1.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c-evo-bind");

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s-bind\","
        "\"expect_ack\":true,\"config_version\":9,\"children\":[{"
        "\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":0,"
        "\"hero_type\":\"dragon\",\"quests\":[{"
        "\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000100,\"is_completed\":false,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":1,\"in_collection\":true,"
        "\"assets\":{"
        "\"l1\":{\"url\":\"https://cdn.example/leo/l1.bin\",\"sha256\":\"\",\"bytes\":0},"
        "\"geared\":{\"url\":\"https://cdn.example/leo/geared.bin\",\"sha256\":\"\",\"bytes\":0}"
        "}}}]}]}"));

    coord.getAppState().setFocusedChildId("child-leo-uuid");
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.evolutionBindCount);

    coord.drainPendingEvolutionPrefetch();
    TEST_ASSERT_FALSE(coord.hasPendingEvolutionFetch());
    TEST_ASSERT_TRUE(coord.evolutionPrefetch().matches("child-leo-uuid", "q-brush"));
    TEST_ASSERT_TRUE(coord.evolutionPrefetch().l1Ready());
    TEST_ASSERT_TRUE(mockDisplay.evolutionBindCount >= 1);
    TEST_ASSERT_NOT_NULL(mockDisplay.lastEvolutionBindPtr);
    TEST_ASSERT_TRUE(mockDisplay.lastEvolutionBindLen > 0);
}

void test_app_state_any_child_has_quest_detects_withdrawn() {
    AppState state;
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"config_version\":1,\"children\":["
        "{\"child_id\":\"c1\",\"name\":\"Leo\",\"quests\":["
        "{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":10,\"start_time\":100,"
        "\"is_completed\":false}]}]}"));
    TEST_ASSERT_TRUE(state.anyChildHasQuest("q1"));
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"config_version\":2,\"children\":["
        "{\"child_id\":\"c1\",\"name\":\"Leo\",\"quests\":[]}]}"));
    TEST_ASSERT_FALSE(state.anyChildHasQuest("q1"));
}

void test_coordinator_sync_reanchors_executing_when_glass_quest_withdrawn() {
    // Leo is Executing a shared quest; PWA omits Leo's copy (pending art) while Mia keeps it.
    // Glass must re-anchor to Mia — not dismiss — so the second kid can still NFC-finish.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c-withdraw");

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s1\","
        "\"expect_ack\":true,\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000200,\"estimate_duration_minutes\":15,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000200,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    const uint32_t activated = 1700000210;
    const uint32_t deadline = activated + 15u * 60u;
    coord.getAppState().setActiveQuest("child-leo", "q-shared", activated, deadline, 1700000200);
    coord.getAppState().setFocusedChildId("child-leo");
    coord.getAppState().setUiScreen(UiScreen::QuestActive);
    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL(2, (int)coord.getAppState().cohortIncompleteCount("q-shared", 1700000200));

    // Omit Leo's quest (pending art); Mia keeps hers — cohortIncompleteCount stays 1.
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s2\","
        "\"expect_ack\":true,\"config_version\":2,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000200,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    TEST_ASSERT_TRUE(coord.getAppState().activeQuest().active);
    TEST_ASSERT_EQUAL_STRING("child-mia", coord.getAppState().activeQuest().childId);
    TEST_ASSERT_EQUAL_STRING("q-shared", coord.getAppState().activeQuest().questId);
    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().cohortIncompleteCount("q-shared", 1700000200));
    TEST_ASSERT_TRUE(coord.getAppState().childBelongsToActiveCohort("child-mia"));
}

void test_coordinator_unrelated_dues_fill_free_slots_while_one_active() {
    // Regression: scheduler used to return early when any slot was live and never
    // promoted sibling unrelated dues into free panes.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725537600; // 12:00 PM UTC (daytime, avoids 22:00-06:00 Quiet Time sleep)
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":15,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-bed\",\"quest_name\":\"Make Bed\",\"points\":40,"
        "\"start_time\":1725537000,\"estimate_duration_minutes\":10,\"is_completed\":false}]}"
        "]}"));

    // Simulate post-sync auto-wake of only the first due (Leo).
    TEST_ASSERT_TRUE(coord.getAppState().setActiveQuest(
        "child-leo-uuid", "q-brush", now, now + 900, 1725537000));
    coord.getAppState().setUiScreen(UiScreen::QuestActive);
    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().activeQuestCount());

    // Scheduler tick must promote Mia into a free slot (not ignore her forever).
    coord.tickQuestScheduler(now);
    TEST_ASSERT_EQUAL(2, (int)coord.getAppState().activeQuestCount());
    TEST_ASSERT_TRUE(coord.getAppState().childBelongsToActiveCohort("child-leo-uuid"));
    TEST_ASSERT_TRUE(coord.getAppState().childBelongsToActiveCohort("child-mia-uuid"));
}

void test_coordinator_dual_unrelated_nfc_first_finisher_wins() {
    // Unrelated dues on glass together: whoever NFC-taps first gets Quest Complete
    // first (even if the sibling pane refresh is queued in the same drain).
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);

    const uint32_t now = 1725580900;
    TEST_ASSERT_TRUE(coord.getAppState().applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":["
        "{\"child_id\":\"child-leo-uuid\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":15,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia-uuid\",\"name\":\"Mia\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-bed\",\"quest_name\":\"Make Bed\",\"points\":40,"
        "\"start_time\":1725580000,\"estimate_duration_minutes\":10,\"is_completed\":false}]}"
        "]}"));
    coord.getBandRegistry().registerOrUpdateBand("04A1B2C3D4E5F6", "child-leo-uuid", "Leo",
                                                 "dragon_crimson");
    coord.getBandRegistry().registerOrUpdateBand("04AABBCCDDEEFF", "child-mia-uuid", "Mia",
                                                 "dragon_crimson");

    const uint32_t activated = now - 10;
    TEST_ASSERT_TRUE(coord.getAppState().setActiveQuest(
        "child-leo-uuid", "q-brush", activated, activated + 900, 1725580000));
    TEST_ASSERT_TRUE(coord.getAppState().setActiveQuest(
        "child-mia-uuid", "q-bed", activated, activated + 600, 1725580000));
    TEST_ASSERT_EQUAL(2, (int)coord.getAppState().activeQuestCount());
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    // Mia taps first (ms earlier) — her congrats must enqueue before any pane refresh.
    NfcTagResult miaTag{};
    miaTag.detected = true;
    miaTag.uidLength = 7;
    miaTag.uid[0] = 0x04; miaTag.uid[1] = 0xAA; miaTag.uid[2] = 0xBB; miaTag.uid[3] = 0xCC;
    miaTag.uid[4] = 0xDD; miaTag.uid[5] = 0xEE; miaTag.uid[6] = 0xFF;

    mockDisplay.uiEventCount = 0;
    mockDisplay.uiEventSeq[0] = '\0';
    mockDisplay.celebrationCount = 0;
    TEST_ASSERT_TRUE(coord.handleTagScanned(miaTag, now));
    coord.update();

    TEST_ASSERT_EQUAL(1, (int)coord.getAppState().activeQuestCount());
    TEST_ASSERT_TRUE(coord.getAppState().childBelongsToActiveCohort("child-leo-uuid"));
    TEST_ASSERT_FALSE(coord.getAppState().childBelongsToActiveCohort("child-mia-uuid"));
    TEST_ASSERT_TRUE(mockDisplay.celebrationCount >= 1);
    TEST_ASSERT_EQUAL_STRING("Make Bed", mockDisplay.lastCelebrationTask);
    // Celebration paint precedes remaining Executing refresh in the same drain.
    const char* seq = mockDisplay.uiEventSeq;
    const char* cPos = std::strchr(seq, 'C');
    TEST_ASSERT_NOT_NULL(cPos);
    const char* afterC = std::strpbrk(cPos + 1, "QP");
    TEST_ASSERT_TRUE(afterC == nullptr || cPos < afterC);

    // Leo taps next — his own congrats; glass clears both slots.
    NfcTagResult leoTag{};
    leoTag.detected = true;
    leoTag.uidLength = 7;
    leoTag.uid[0] = 0x04; leoTag.uid[1] = 0xA1; leoTag.uid[2] = 0xB2; leoTag.uid[3] = 0xC3;
    leoTag.uid[4] = 0xD4; leoTag.uid[5] = 0xE5; leoTag.uid[6] = 0xF6;

    const uint32_t celebBeforeLeo = mockDisplay.celebrationCount;
    TEST_ASSERT_TRUE(coord.handleTagScanned(leoTag, now + 1));
    coord.update();
    TEST_ASSERT_EQUAL(0, (int)coord.getAppState().activeQuestCount());
    TEST_ASSERT_TRUE(mockDisplay.celebrationCount > celebBeforeLeo);
    TEST_ASSERT_EQUAL_STRING("Brush", mockDisplay.lastCelebrationTask);
}

void test_app_state_dual_unrelated_active_slots() {
    // Two different quests due together → two Executing slots; each kid's band maps to theirs.
    AppState state;
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"quests\":["
        "{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":10,\"start_time\":100,"
        "\"estimate_duration_minutes\":10,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"quests\":["
        "{\"quest_id\":\"q-bed\",\"quest_name\":\"Make Bed\",\"points\":10,\"start_time\":100,"
        "\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    TEST_ASSERT_TRUE(state.setActiveQuest("child-leo", "q-brush", 110, 110 + 600, 100));
    TEST_ASSERT_TRUE(state.setActiveQuest("child-mia", "q-bed", 110, 110 + 900, 100));
    TEST_ASSERT_EQUAL(2, (int)state.activeQuestCount());
    TEST_ASSERT_TRUE(state.childBelongsToActiveCohort("child-leo"));
    TEST_ASSERT_TRUE(state.childBelongsToActiveCohort("child-mia"));
    TEST_ASSERT_EQUAL(0, (int)state.findActiveSlotForChild("child-leo"));
    TEST_ASSERT_EQUAL(1, (int)state.findActiveSlotForChild("child-mia"));

    // Third and fourth slots fill; fifth is rejected (MVP max 4).
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"config_version\":2,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"quests\":["
        "{\"quest_id\":\"q-brush\",\"quest_name\":\"Brush\",\"points\":10,\"start_time\":100,"
        "\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"quests\":["
        "{\"quest_id\":\"q-bed\",\"quest_name\":\"Make Bed\",\"points\":10,\"start_time\":100,"
        "\"is_completed\":false}]},"
        "{\"child_id\":\"child-sam\",\"name\":\"Sam\",\"quests\":["
        "{\"quest_id\":\"q-toys\",\"quest_name\":\"Toys\",\"points\":10,\"start_time\":100,"
        "\"is_completed\":false}]},"
        "{\"child_id\":\"child-zoe\",\"name\":\"Zoe\",\"quests\":["
        "{\"quest_id\":\"q-teeth\",\"quest_name\":\"Teeth\",\"points\":10,\"start_time\":100,"
        "\"is_completed\":false}]}"
        "]}"));
    TEST_ASSERT_TRUE(state.setActiveQuest("child-sam", "q-toys", 110, 710, 100));
    TEST_ASSERT_TRUE(state.setActiveQuest("child-zoe", "q-teeth", 110, 710, 100));
    TEST_ASSERT_EQUAL(4, (int)state.activeQuestCount());
    TEST_ASSERT_FALSE(state.setActiveQuest("child-leo", "q-extra", 110, 710, 100));

    state.clearActiveQuestAt(0);
    TEST_ASSERT_EQUAL(3, (int)state.activeQuestCount());
    TEST_ASSERT_FALSE(state.childBelongsToActiveCohort("child-leo"));
    TEST_ASSERT_TRUE(state.childBelongsToActiveCohort("child-mia"));
}

void test_app_state_rejects_second_pane_for_same_child() {
    // Regression: one kid with two due quests must not paint two identical name plates.
    AppState state;
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-stephen\",\"name\":\"stephen\",\"quests\":["
        "{\"quest_id\":\"q-a\",\"quest_name\":\"A\",\"points\":10,\"start_time\":100,"
        "\"estimate_duration_minutes\":15,\"is_completed\":false},"
        "{\"quest_id\":\"q-b\",\"quest_name\":\"B\",\"points\":10,\"start_time\":100,"
        "\"estimate_duration_minutes\":15,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"quests\":["
        "{\"quest_id\":\"q-bed\",\"quest_name\":\"Make Bed\",\"points\":10,\"start_time\":100,"
        "\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    TEST_ASSERT_TRUE(state.setActiveQuest("child-stephen", "q-a", 110, 110 + 900, 100));
    TEST_ASSERT_EQUAL(1, (int)state.activeQuestCount());
    // Free slots remain, but same child must not open a second Doing pane.
    TEST_ASSERT_FALSE(state.setActiveQuest("child-stephen", "q-b", 110, 110 + 900, 100));
    TEST_ASSERT_EQUAL(1, (int)state.activeQuestCount());
    // A different kid can still take a free pane.
    TEST_ASSERT_TRUE(state.setActiveQuest("child-mia", "q-bed", 110, 110 + 900, 100));
    TEST_ASSERT_EQUAL(2, (int)state.activeQuestCount());
}

void test_coordinator_sync_dismisses_executing_when_quest_fully_withdrawn() {
    // Both kids' copies omitted → no remaining assignee → dismiss Executing.
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "c-withdraw-all");

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s1\","
        "\"expect_ack\":true,\"config_version\":1,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000200,\"estimate_duration_minutes\":15,\"is_completed\":false}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-shared\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000200,\"estimate_duration_minutes\":15,\"is_completed\":false}]}"
        "]}"));

    const uint32_t activated = 1700000210;
    const uint32_t deadline = activated + 15u * 60u;
    coord.getAppState().setActiveQuest("child-leo", "q-shared", activated, deadline, 1700000200);
    coord.getAppState().setUiScreen(UiScreen::QuestActive);

    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-a\",\"request_id\":\"s2\","
        "\"expect_ack\":true,\"config_version\":2,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"current_points\":0,\"hero_type\":\"dragon\","
        "\"quests\":[]}"
        "]}"));

    TEST_ASSERT_FALSE(coord.getAppState().activeQuest().active);
}

void test_coordinator_persists_quests_and_restores_boot_gate_without_app() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    {
        TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
        coord.initialize();
        TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(
            "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":9,\"children\":["
            "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":100,"
            "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
            "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
            "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}"
            "]}"));
        TEST_ASSERT_TRUE(mockStorage.householdSnapshotSize > 0);
        TEST_ASSERT_EQUAL_UINT32(9, coord.getAppState().appliedConfigVersion());
    }

    // Simulate reboot: new coordinator, same NVS mock — app not connected.
    TappyHeroesCoordinator rebooted(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    rebooted.initialize();
    TEST_ASSERT_TRUE(rebooted.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_EQUAL(1, (int)rebooted.getAppState().totalAssignedQuestCount());
    rebooted.getAppState().setWifiReady(true);
    rebooted.getAppState().setMqttReady(true);
    rebooted.getAppState().setNtpReady(true);
    TEST_ASSERT_TRUE(rebooted.getAppState().isBootGateOpen());
    char label[64]{};
    rebooted.getAppState().getBootStatusLabel(label, sizeof(label));
    TEST_ASSERT_EQUAL_STRING("Tap Quest Band to finish!", label);
}

static const char* kTwoKittiesSync =
    "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":1,\"children\":[{"
    "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":10,"
    "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"active_pet_id\":\"pet_kitty_b\","
    "\"pet_companion\":{\"pet_id\":\"pet_kitty_b\",\"species_id\":\"cloud_kitty\","
    "\"l1_url\":\"https://cdn.example.com/kitty-b/l1.bin\"},"
    "\"pet_collection\":["
    "{\"pet_id\":\"pet_kitty_a\",\"species_id\":\"cloud_kitty\","
    "\"l1_url\":\"https://cdn.example.com/kitty-a/l1.bin\"},"
    "{\"pet_id\":\"pet_kitty_b\",\"species_id\":\"cloud_kitty\","
    "\"l1_url\":\"https://cdn.example.com/kitty-b/l1.bin\"}],"
    "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
    "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}]}";

void test_coordinator_collection_binds_one_plate_per_pet_active_spotlit() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(kTwoKittiesSync));
    for (int i = 0; i < 4; ++i) coord.update();

    std::strncpy(mockDisplay.pendingCollectionTap, "child-leo",
                 sizeof(mockDisplay.pendingCollectionTap) - 1);
    coord.update();
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::Collection),
                      static_cast<int>(coord.getAppState().uiScreen()));
    // Two pets of the same species are two distinct plates (not collapsed by species).
    TEST_ASSERT_EQUAL_UINT32(2, mockDisplay.collectionPlateCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.collectionPlaceholderCount);
    TEST_ASSERT_TRUE(mockDisplay.collectionSlotData[0] != nullptr);
    TEST_ASSERT_TRUE(mockDisplay.collectionSlotData[1] != nullptr);
    TEST_ASSERT_TRUE(mockDisplay.collectionSlotData[0] != mockDisplay.collectionSlotData[1]);
    // Active companion is slot 0 and spotlit.
    TEST_ASSERT_EQUAL_UINT8(0, mockDisplay.collectionSpotlight);
}

void test_coordinator_collection_placeholder_then_binds_after_fetch() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    coord.getAppState().setWifiReady(true);
    coord.getAppState().setMqttReady(true);
    coord.getAppState().setNtpReady(true);
    TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(kTwoKittiesSync));

    // Open Collection before any background fetch ran: pedestals, never an empty grid.
    std::strncpy(mockDisplay.pendingCollectionTap, "child-leo",
                 sizeof(mockDisplay.pendingCollectionTap) - 1);
    coord.update();
    TEST_ASSERT_EQUAL(static_cast<int>(UiScreen::Collection),
                      static_cast<int>(coord.getAppState().uiScreen()));
    const uint32_t firstShows = mockDisplay.collectionShowCount;
    TEST_ASSERT_TRUE(firstShows >= 1);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.collectionPlateCount);
    TEST_ASSERT_EQUAL_UINT32(2, mockDisplay.collectionPlaceholderCount);

    // Background fetches land; the open Collection rebuilds with real plates.
    for (int i = 0; i < 6; ++i) coord.update();
    TEST_ASSERT_TRUE(mockDisplay.collectionShowCount > firstShows);
    TEST_ASSERT_EQUAL_UINT32(2, mockDisplay.collectionPlateCount);
    TEST_ASSERT_EQUAL_UINT32(0, mockDisplay.collectionPlaceholderCount);
    TEST_ASSERT_EQUAL_UINT8(0, mockDisplay.collectionSpotlight);
}

void test_coordinator_household_snapshot_v1_blob_migrates_on_load() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    {
        TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
        coord.initialize();
        TEST_ASSERT_TRUE(coord.handleHouseholdStateSyncJson(kTwoKittiesSync));
        TEST_ASSERT_TRUE(mockStorage.householdSnapshotSize > 0);
    }

    // Rewrite the saved v2 blob as a pre-upgrade v1 blob (ChildProfile without pet keys).
    constexpr size_t kHeader = 12;
    const size_t strideV1 =
        ((offsetof(ChildProfile, petCollectionPetKey) + alignof(ChildProfile) - 1) /
         alignof(ChildProfile)) * alignof(ChildProfile);
    uint16_t version = 0;
    uint16_t count = 0;
    std::memcpy(&version, mockStorage.householdSnapshot + 4, 2);
    std::memcpy(&count, mockStorage.householdSnapshot + 6, 2);
    TEST_ASSERT_EQUAL_UINT16(2, version);
    TEST_ASSERT_EQUAL_UINT16(1, count);
    TEST_ASSERT_EQUAL_UINT32(kHeader + count * sizeof(ChildProfile), mockStorage.householdSnapshotSize);
    for (size_t i = 0; i < count; ++i) {
        std::memmove(mockStorage.householdSnapshot + kHeader + i * strideV1,
                     mockStorage.householdSnapshot + kHeader + i * sizeof(ChildProfile), strideV1);
    }
    const uint16_t v1 = 1;
    std::memcpy(mockStorage.householdSnapshot + 4, &v1, 2);
    mockStorage.householdSnapshotSize = kHeader + count * strideV1;
    std::memset(mockStorage.householdSnapshot + mockStorage.householdSnapshotSize, 0xEE,
                sizeof(mockStorage.householdSnapshot) - mockStorage.householdSnapshotSize);

    TappyHeroesCoordinator rebooted(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    rebooted.initialize();
    TEST_ASSERT_TRUE(rebooted.getAppState().hasReceivedFirstSync());
    TEST_ASSERT_EQUAL(1, (int)rebooted.getAppState().totalAssignedQuestCount());
    char name[32]{};
    uint8_t pct = 0;
    TEST_ASSERT_TRUE(rebooted.getAppState().getChildNameAndProgress("child-leo", name, sizeof(name), &pct));
    TEST_ASSERT_EQUAL_STRING("Leo", name);
    PetPackEntry pack[16]{};
    const size_t n = rebooted.getAppState().getChildPetPack("child-leo", pack, 16);
    TEST_ASSERT_EQUAL(2, (int)n);
    const bool aFirst = std::strstr(pack[0].l1Url, "kitty-a") != nullptr;
    TEST_ASSERT_NOT_NULL(std::strstr(pack[aFirst ? 0 : 1].l1Url, "kitty-a"));
    TEST_ASSERT_NOT_NULL(std::strstr(pack[aFirst ? 1 : 0].l1Url, "kitty-b"));
    // Migrated tail is zeroed (no 0xEE garbage leaking into pet keys).
    TEST_ASSERT_EQUAL_CHAR('p', pack[0].petKey[0]);
    TEST_ASSERT_EQUAL_CHAR('p', pack[1].petKey[0]);
    TEST_ASSERT_TRUE(std::strlen(pack[0].petKey) < kMaxPetKeyLen);
}

void test_ota_image_verifier_streams_sha_and_size() {
    const char* kAbcSha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
    const uint8_t abc[] = {'a', 'b', 'c'};
    char reason[72]{};

    tappyheroes::app::OtaImageVerifier ok;
    TEST_ASSERT_TRUE(ok.begin(kAbcSha, 3));
    TEST_ASSERT_TRUE(ok.hasDigest());
    ok.update(abc, 1);
    ok.update(abc + 1, 2);
    TEST_ASSERT_TRUE(ok.finish(reason, sizeof(reason)));

    tappyheroes::app::OtaImageVerifier upper;
    TEST_ASSERT_TRUE(upper.begin("BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD", 0));
    upper.update(abc, 3);
    TEST_ASSERT_TRUE(upper.finish(reason, sizeof(reason)));

    tappyheroes::app::OtaImageVerifier tampered;
    TEST_ASSERT_TRUE(tampered.begin(kAbcSha, 3));
    const uint8_t abd[] = {'a', 'b', 'd'};
    tampered.update(abd, 3);
    TEST_ASSERT_FALSE(tampered.finish(reason, sizeof(reason)));
    TEST_ASSERT_NOT_NULL(std::strstr(reason, "sha256_mismatch"));

    tappyheroes::app::OtaImageVerifier shortImg;
    TEST_ASSERT_TRUE(shortImg.begin(kAbcSha, 4));
    shortImg.update(abc, 3);
    TEST_ASSERT_FALSE(shortImg.finish(reason, sizeof(reason)));
    TEST_ASSERT_NOT_NULL(std::strstr(reason, "size_mismatch"));

    tappyheroes::app::OtaImageVerifier malformed;
    TEST_ASSERT_FALSE(malformed.begin("not-a-digest", 0));
    TEST_ASSERT_FALSE(malformed.begin("ba7816bf", 0));

    tappyheroes::app::OtaImageVerifier none;
    TEST_ASSERT_TRUE(none.begin("", 0));
    TEST_ASSERT_FALSE(none.hasDigest());
    none.update(abd, 3);
    TEST_ASSERT_TRUE(none.finish(reason, sizeof(reason)));
}

void test_coordinator_ota_passes_manifest_sha_to_engine() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;
    MockOtaEngine mockOta;
    std::strncpy(mockOta.manifestSha,
                 "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
                 sizeof(mockOta.manifestSha) - 1);

    TappyHeroesCoordinator coord(
        &mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud, nullptr, &mockOta);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-a", "claim-ota-sha");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/admin",
        "{\"action\":\"FIRMWARE_UPDATE\",\"client_id\":\"phone-a\",\"request_id\":\"ota-sha\","
        "\"url\":\"https://cdn.kiddoji.com/ota/manifest.json\"}");
    coord.update();

    TEST_ASSERT_EQUAL_UINT32(1, mockOta.verifiedCount);
    TEST_ASSERT_EQUAL_STRING(mockOta.manifestSha, mockOta.lastExpectedSha);
    TEST_ASSERT_EQUAL_UINT32(1024, mockOta.lastExpectedBytes);
}

void test_coordinator_dual_parent_coparent_join_and_household_full() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    coord.mintClaimNonce();
    char claim0[256];
    std::snprintf(claim0, sizeof(claim0),
                  "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-mom\",\"request_id\":\"c0\","
                  "\"nonce\":\"%s\",\"phone_name\":\"Mom\"}",
                  coord.getClaimNonce());
    mockCloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-1/cmd", claim0);
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(1, coord.pairedSeatCount());

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"ARM_COPARENT_INVITE\",\"client_id\":\"phone-mom\",\"request_id\":\"inv-1\","
        "\"invite_nonce\":\"inv123\",\"ttl_sec\":600}");
    coord.update();
    const char* invAck = mockCloud.findRecentPayload("ARM_COPARENT_INVITE_ACK");
    TEST_ASSERT_NOT_NULL(invAck);
    TEST_ASSERT_NOT_NULL(std::strstr(invAck, "\"ok\":true"));

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-dad\",\"request_id\":\"c1\","
        "\"nonce\":\"inv123\",\"join_mode\":\"coparent\",\"phone_name\":\"Dad\"}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(2, coord.pairedSeatCount());
    TEST_ASSERT_TRUE(coord.hasCoParentClientId());
    TEST_ASSERT_EQUAL_STRING("phone-dad", mockStorage.coParentClientId);
    const char* cpAck = mockCloud.findRecentPayload("coparent_joined");
    TEST_ASSERT_NOT_NULL(cpAck);

    // 3rd person must be rejected with household_full
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-3rd\",\"request_id\":\"c3\","
        "\"nonce\":\"inv123\",\"join_mode\":\"coparent\",\"phone_name\":\"Guest\"}");
    coord.update();
    const char* fullAck = mockCloud.findRecentPayload("household_full");
    TEST_ASSERT_NOT_NULL(fullAck);
    TEST_ASSERT_NOT_NULL(std::strstr(fullAck, "\"ok\":false"));

    // Seat 1 Co-Parent is authorized to sync household state
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-dad\","
        "\"request_id\":\"s-dad\",\"config_version\":1,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"leo\",\"name\":\"Leo\",\"points\":50,\"quests\":[]}]}");
    coord.update();
    const char* syncAck = mockCloud.findRecentPayload("HOUSEHOLD_STATE_SYNC_ACK");
    TEST_ASSERT_NOT_NULL(syncAck);
    TEST_ASSERT_NOT_NULL(std::strstr(syncAck, "\"ok\":true"));
    TEST_ASSERT_EQUAL_UINT32(1, coord.getAppState().childCount());
}

void test_coordinator_lock_epoch_fencing_rejects_stale_and_persists() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-mom", "claim-lock");

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-mom\","
        "\"request_id\":\"sync-ep5\",\"config_version\":10,\"lock_epoch\":5,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"leo\",\"name\":\"Leo\",\"points\":10,\"quests\":[]}]}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(5, coord.getAppliedLockEpoch());
    TEST_ASSERT_EQUAL_UINT32(5, mockStorage.appliedLockEpoch);

    // Lower lock_epoch=4 must be fenced out
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-mom\","
        "\"request_id\":\"sync-ep4\",\"config_version\":11,\"lock_epoch\":4,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"mia\",\"name\":\"Mia\",\"points\":99,\"quests\":[]}]}");
    coord.update();
    const char* staleAck = mockCloud.findRecentPayload("stale_lock_epoch");
    TEST_ASSERT_NOT_NULL(staleAck);
    TEST_ASSERT_NOT_NULL(std::strstr(staleAck, "\"ok\":false"));
    ChildProfile cLeo{};
    TEST_ASSERT_TRUE(coord.getAppState().getChildByIndex(0, cLeo));
    TEST_ASSERT_EQUAL_STRING("Leo", cLeo.name);

    // Missing lock_epoch once m_appliedLockEpoch > 0 must also be rejected
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-mom\","
        "\"request_id\":\"sync-none\",\"config_version\":12,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"mia\",\"name\":\"Mia\",\"points\":99,\"quests\":[]}]}");
    coord.update();
    const char* missingAck = mockCloud.findRecentPayload("sync-none");
    TEST_ASSERT_NOT_NULL(missingAck);
    TEST_ASSERT_NOT_NULL(std::strstr(missingAck, "stale_lock_epoch"));

    // Higher lock_epoch=6 succeeds
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-mom\","
        "\"request_id\":\"sync-ep6\",\"config_version\":13,\"lock_epoch\":6,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"mia\",\"name\":\"Mia\",\"points\":99,\"quests\":[]}]}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT32(6, coord.getAppliedLockEpoch());
    ChildProfile cMia{};
    TEST_ASSERT_TRUE(coord.getAppState().getChildByIndex(0, cMia));
    TEST_ASSERT_EQUAL_STRING("Mia", cMia.name);
}

void test_coordinator_parent_presence_display_and_90s_timeout() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");

    coord.mintClaimNonce();
    char claim0[256];
    std::snprintf(claim0, sizeof(claim0),
                  "{\"action\":\"HUB_CLAIM\",\"client_id\":\"phone-mom\",\"request_id\":\"c0\","
                  "\"nonce\":\"%s\",\"phone_name\":\"Mom\"}",
                  coord.getClaimNonce());
    mockCloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-1/cmd", claim0);
    coord.update();

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"REGISTER_COPARENT\",\"client_id\":\"phone-mom\",\"request_id\":\"reg-1\","
        "\"coparent_cid\":\"phone-dad\",\"coparent_name\":\"Dad\"}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(2, mockDisplay.lastActiveParents.pairedCount);

    // 1 online via per-seat presence topic
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-84F703B821A4/parents/0/presence",
        "{\"online\":true,\"editing\":false,\"name\":\"Mom\"}");
    coord.update();
    TEST_ASSERT_TRUE(mockDisplay.lastActiveParents.seats[0].online);
    TEST_ASSERT_FALSE(mockDisplay.lastActiveParents.seats[0].editing);
    TEST_ASSERT_FALSE(mockDisplay.lastActiveParents.seats[1].online);

    // 2 online with Seat 1 editing via summary command
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-84F703B821A4/cmd",
        "{\"action\":\"PARENT_PRESENCE\",\"kind\":\"parent_presence\",\"client_id\":\"phone-mom\","
        "\"seats\":[{\"s\":0,\"n\":\"Mom\",\"on\":true,\"ed\":false},{\"s\":1,\"n\":\"Dad\",\"on\":true,\"ed\":true}]}");
    coord.update();
    TEST_ASSERT_TRUE(mockDisplay.lastActiveParents.seats[0].online);
    TEST_ASSERT_TRUE(mockDisplay.lastActiveParents.seats[1].online);
    TEST_ASSERT_TRUE(mockDisplay.lastActiveParents.seats[1].editing);
    TEST_ASSERT_EQUAL_STRING("Dad", mockDisplay.lastActiveParents.seats[1].name);

    // Advance clock by 95s (> 90s watchdog) and tick scheduler + drain UI queue
    mockCloud.mockEpoch += 95;
    coord.tickQuestScheduler(mockCloud.mockEpoch);
    coord.update();
    TEST_ASSERT_FALSE(mockDisplay.lastActiveParents.seats[0].online);
    TEST_ASSERT_FALSE(mockDisplay.lastActiveParents.seats[1].online);
    TEST_ASSERT_FALSE(mockDisplay.lastActiveParents.seats[1].editing);
}

void test_coordinator_coparent_remove_and_primary_transfer() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-mom", "c0");

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"REGISTER_COPARENT\",\"client_id\":\"phone-mom\",\"request_id\":\"r1\","
        "\"coparent_cid\":\"phone-dad\",\"coparent_name\":\"Dad\"}");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"phone-mom\","
        "\"request_id\":\"s1\",\"config_version\":1,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"leo\",\"name\":\"Leo\",\"points\":42,\"quests\":[]}]}");
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(2, coord.pairedSeatCount());

    // Seat 1 self-leave preserves Seat 0 & household roster
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-dad\",\"request_id\":\"rel-cp\",\"target_seat\":1}");
    coord.update();
    const char* rmAck = mockCloud.findRecentPayload("coparent_removed");
    TEST_ASSERT_NOT_NULL(rmAck);
    TEST_ASSERT_EQUAL_UINT8(1, coord.pairedSeatCount());
    TEST_ASSERT_EQUAL_STRING("phone-mom", mockStorage.ownerClientId);
    TEST_ASSERT_EQUAL_UINT32(1, coord.getAppState().childCount());

    // Re-add Seat 1 and transfer primary with glass code 4821
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"REGISTER_COPARENT\",\"client_id\":\"phone-mom\",\"request_id\":\"r2\","
        "\"coparent_cid\":\"phone-dad\",\"coparent_name\":\"Dad\"}");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-mom\",\"request_id\":\"xfer-1\","
        "\"transfer_primary\":true}");
    coord.update();
    TEST_ASSERT_TRUE(coord.isUnpairChallengeActive());

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"HUB_RELEASE\",\"client_id\":\"phone-mom\",\"request_id\":\"xfer-2\","
        "\"transfer_primary\":true,\"confirm_code\":\"4821\"}");
    coord.update();
    const char* xferAck = mockCloud.findRecentPayload("primary_transferred");
    TEST_ASSERT_NOT_NULL(xferAck);
    TEST_ASSERT_EQUAL_UINT8(1, coord.pairedSeatCount());
    TEST_ASSERT_EQUAL_STRING("phone-dad", mockStorage.ownerClientId);
    TEST_ASSERT_EQUAL_STRING("", mockStorage.coParentClientId);
    TEST_ASSERT_EQUAL_UINT32(1, coord.getAppState().childCount());
}

void test_coordinator_show_pair_qr_coparent_mode() {
    MockNfcReader mockNfc;
    MockAudioEngine mockAudio;
    MockDisplayEngine mockDisplay;
    MockStorageService mockStorage;
    MockCloudTransport mockCloud;

    TappyHeroesCoordinator coord(&mockNfc, &mockAudio, &mockDisplay, &mockStorage, &mockCloud);
    coord.initialize();
    mockCloud.connect("mock-ssid", "mock-pass");
    claimWithFreshNonce(coord, mockCloud, "phone-mom", "c0");

    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"SHOW_PAIR_QR\",\"client_id\":\"phone-mom\",\"request_id\":\"qr-1\","
        "\"qr_mode\":\"coparent\",\"invite_nonce\":\"abc123\"}");
    coord.update();
    TEST_ASSERT_TRUE(coord.consumeShowPairQrRequest());
    TEST_ASSERT_TRUE(coord.isQrModeCoParent());
    TEST_ASSERT_EQUAL_STRING("abc123", coord.getCoparentNonce());

    // Add Seat 1, then verify SHOW_PAIR_QR coparent rejects with household_full
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"REGISTER_COPARENT\",\"client_id\":\"phone-mom\",\"request_id\":\"r1\","
        "\"coparent_cid\":\"phone-dad\",\"coparent_name\":\"Dad\"}");
    mockCloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-1/cmd",
        "{\"action\":\"SHOW_PAIR_QR\",\"client_id\":\"phone-mom\",\"request_id\":\"qr-2\","
        "\"qr_mode\":\"coparent\"}");
    coord.update();
    const char* fullAck = mockCloud.findRecentPayload("SHOW_PAIR_QR_ACK");
    TEST_ASSERT_NOT_NULL(fullAck);
    TEST_ASSERT_NOT_NULL(std::strstr(fullAck, "household_full"));
}

// Test Runner
// =============================================================================

void setUp() {}
void tearDown() {}

int main(int argc, char** argv) {
    UNITY_BEGIN();

    // Domain tests
    RUN_TEST(test_hero_profile_defaults);
    RUN_TEST(test_anticheat_initial_action_allowed);
    RUN_TEST(test_anticheat_cooldown_blocks_rapid_actions);
    RUN_TEST(test_anticheat_multiple_distinct_habits);
    RUN_TEST(test_point_ledger_leveling_formula);
    RUN_TEST(test_point_ledger_multi_level_jump);
    RUN_TEST(test_point_ledger_silent_revocation);
    RUN_TEST(test_point_ledger_authoritative_balance);
    RUN_TEST(test_point_ledger_award_settles_at_economy_ceiling);
    RUN_TEST(test_quest_band_registry_normalization_and_lookup);
    RUN_TEST(test_quest_band_registry_sync_json);
    RUN_TEST(test_quest_band_registry_compact_nvs_roundtrip);
    RUN_TEST(test_quest_band_registry_sync_replaces_deleted_child_binding);
    RUN_TEST(test_quest_dashboard_order_next_on_top);
    RUN_TEST(test_kid_friendly_time_until);
    RUN_TEST(test_coordinator_screen_wake_refreshes_household_remaining_time);
    RUN_TEST(test_remaining_seconds_from_arm);
    RUN_TEST(test_ascii_copy_maps_typography_for_lcd);
    RUN_TEST(test_quest_repeat_weekdays_roll_forward);
    RUN_TEST(test_quest_repeat_local_day_roll_across_dst);
    RUN_TEST(test_app_state_repeat_roll_uses_synced_household_tz);
    RUN_TEST(test_hero_stage_from_points);
    RUN_TEST(test_household_sync_parses_hero_stage_and_weekend_boss);
    RUN_TEST(test_quest_executing_label_cohort_avatar_rules);
    RUN_TEST(test_coordinator_cohort_shared_deadline_and_sibling_nfc);
    RUN_TEST(test_coordinator_mid_window_sync_keeps_cohort_after_rolled_start_time);

    // Coordinator & Hexagonal integration
    RUN_TEST(test_coordinator_chore_flow);
    RUN_TEST(test_coordinator_audit_revocation);
    RUN_TEST(test_coordinator_multi_child_tag_scan_and_cloud_publish);
    RUN_TEST(test_coordinator_points_reconcile_json);
    RUN_TEST(test_coordinator_household_sync_resets_hero_points_to_child_balance);
    RUN_TEST(test_coordinator_mating_glass_ignores_nfc);
    RUN_TEST(test_coordinator_unregistered_nfc_publishes_setup_when_gate_closed);
    RUN_TEST(test_coordinator_registered_nfc_still_blocked_when_gate_closed);
    RUN_TEST(test_coordinator_claim_rejects_wrong_hub_id);
    RUN_TEST(test_coordinator_handshake_does_not_adopt_owner);
    RUN_TEST(test_coordinator_exclusive_hub_claim_blocks_second_phone);
    RUN_TEST(test_coordinator_pairing_state_and_phone_name_display);
    RUN_TEST(test_coordinator_claim_nonce_required_and_consumed);
    RUN_TEST(test_coordinator_pair_qr_nonce_reclaims_from_new_client_id);
    RUN_TEST(test_coordinator_reclaim_clears_loading_when_household_cached);
    RUN_TEST(test_coordinator_reclaim_resets_config_version_for_new_owner_snapshot);
    RUN_TEST(test_coordinator_stale_household_sync_acks_false);
    RUN_TEST(test_coordinator_unified_desired_applies_sections_bands);
    RUN_TEST(test_coordinator_cmd_topic_routes_claim_and_desired);
    RUN_TEST(test_coordinator_claim_rejected_during_unpair_challenge);
    RUN_TEST(test_coordinator_show_pair_qr_sets_reclaim_flag);
    RUN_TEST(test_coordinator_hub_release_allows_second_phone_claim);
    RUN_TEST(test_coordinator_softap_shell_defers_nfc_and_ota);
    RUN_TEST(test_coordinator_mqtt_runtime_skips_heavy_nvs_and_wires_handler);
    RUN_TEST(test_coordinator_mqtt_runtime_restores_owner_without_roster);
    RUN_TEST(test_coordinator_mqtt_runtime_accepts_pair_claim_before_full_runtime);
    RUN_TEST(test_coordinator_mqtt_runtime_mating_glass_skips_boot_loading);
    RUN_TEST(test_coordinator_mqtt_runtime_idempotent_without_softap_shell);
    RUN_TEST(test_coordinator_day1_claim_shows_add_child_not_getting_quests);
    RUN_TEST(test_coordinator_unpair_clears_household_roster);
    RUN_TEST(test_coordinator_forget_phone_from_glass_clears_owner);
    RUN_TEST(test_cloud_ensure_mqtt_clears_https_pause);
    RUN_TEST(test_cloud_https_lease_blocks_non_preempt_pair_kick);
    RUN_TEST(test_coordinator_factory_reset_rejected_for_non_owner);
    RUN_TEST(test_coordinator_firmware_update_queues_ota_from_manifest);
    RUN_TEST(test_ota_image_verifier_streams_sha_and_size);
    RUN_TEST(test_coordinator_ota_passes_manifest_sha_to_engine);
    RUN_TEST(test_coordinator_firmware_update_covers_executing_glass);
    RUN_TEST(test_coordinator_firmware_update_hfmp_cmd_ota_start);
    RUN_TEST(test_coordinator_firmware_update_manifest_fail_acks_false);
    RUN_TEST(test_coordinator_firmware_update_binary_url_skips_manifest);
    RUN_TEST(test_coordinator_firmware_update_rejected_for_non_owner);
    RUN_TEST(test_coordinator_firmware_update_unavailable_without_ota_engine);
    RUN_TEST(test_coordinator_quest_outcome_outbox_ack_and_reconnect_drain);
    RUN_TEST(test_coordinator_outcome_event_id_stable_on_republish_and_reboot);
    RUN_TEST(test_coordinator_outcome_event_id_unique_across_factory_reset);
    RUN_TEST(test_hfmp_outcome_event_id_fits_payload_cap);
    RUN_TEST(test_coordinator_handshake_pages_full_outbox_with_event_ids);
    RUN_TEST(test_coordinator_voice_cdn_multi_slot_cache_and_sync);
    RUN_TEST(test_coordinator_audio_prompt_never_auto_plays);
    RUN_TEST(test_coordinator_dashboard_quest_tap_replays_voice);
    RUN_TEST(test_coordinator_sync_keeps_collection_open);
    RUN_TEST(test_coordinator_collection_binds_one_plate_per_pet_active_spotlit);
    RUN_TEST(test_coordinator_collection_placeholder_then_binds_after_fetch);
    RUN_TEST(test_coordinator_household_snapshot_v1_blob_migrates_on_load);
    RUN_TEST(test_coordinator_voice_cdn_play_pauses_mqtt_for_https);
    RUN_TEST(test_coordinator_pre_start_voice_plays_once_in_lead_window);
    RUN_TEST(test_coordinator_due_quest_auto_wakes_without_band);
    RUN_TEST(test_coordinator_repaints_executing_when_stuck_on_loading_board);
    RUN_TEST(test_coordinator_due_quest_bypasses_standby_ready);
    RUN_TEST(test_coordinator_due_quest_bypasses_with_ntp_grace);
    RUN_TEST(test_coordinator_quest_complete_returns_to_household_board);
    RUN_TEST(test_coordinator_household_board_skips_kids_without_next_quest);
    RUN_TEST(test_coordinator_loading_screen_updates_avatar_to_latest_rewarded_character);
    RUN_TEST(test_coordinator_quiet_time_times_out_open_quests_for_every_child);
    RUN_TEST(test_coordinator_quest_timeout_returns_to_household_no_rewake);
    RUN_TEST(test_coordinator_quest_timeout_waits_for_encourage_before_household);
    RUN_TEST(test_coordinator_one_tap_completes_when_executing_already_active);
    RUN_TEST(test_coordinator_sibling_band_ignored_during_active_quest);
    RUN_TEST(test_coordinator_household_sync_with_evolution_urls_no_stack_bomb);
    RUN_TEST(test_coordinator_multi_kid_evolution_prefetch_drain_and_resident_swap);
    RUN_TEST(test_coordinator_evolution_failed_retries_on_resync);
    RUN_TEST(test_coordinator_evolution_prefetch_rebinds_l1_for_focused_child);
    RUN_TEST(test_app_state_any_child_has_quest_detects_withdrawn);
    RUN_TEST(test_coordinator_sync_reanchors_executing_when_glass_quest_withdrawn);
    RUN_TEST(test_coordinator_unrelated_dues_fill_free_slots_while_one_active);
    RUN_TEST(test_coordinator_dual_unrelated_nfc_first_finisher_wins);
    RUN_TEST(test_app_state_dual_unrelated_active_slots);
    RUN_TEST(test_app_state_rejects_second_pane_for_same_child);
    RUN_TEST(test_coordinator_sync_dismisses_executing_when_quest_fully_withdrawn);
    RUN_TEST(test_coordinator_persists_quests_and_restores_boot_gate_without_app);
    RUN_TEST(test_coordinator_dual_parent_coparent_join_and_household_full);
    RUN_TEST(test_coordinator_lock_epoch_fencing_rejects_stale_and_persists);
    RUN_TEST(test_coordinator_parent_presence_display_and_90s_timeout);
    RUN_TEST(test_coordinator_coparent_remove_and_primary_transfer);
    RUN_TEST(test_coordinator_show_pair_qr_coparent_mode);

    return UNITY_END();
}

