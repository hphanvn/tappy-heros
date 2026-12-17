// =============================================================================
// Tappy Heroes — Application: TappyHeroesCoordinator
// Orchestrates Domain logic, Anti-Cheat, and HAL ports via Dependency Injection
// Orchestrates Domain logic, Anti-Cheat, Quest Band Registry, and HAL ports
// =============================================================================
#pragma once

#include <atomic>
#include <cstdint>

#include "domain/HeroEntities.h"
#include "domain/AntiCheatEngine.h"
#include "domain/PointLedger.h"
#include "domain/QuestBandRegistry.h"
#include "hal/INfcReader.h"
#include "hal/IAudioEngine.h"
#include "hal/IDisplayEngine.h"
#include "hal/IStorageService.h"
#include "hal/ICloudTransport.h"
#include "domain/IHeroRegistry.h"
#include "hal/IOtaUpdateEngine.h"
#include "app/AppEvent.h"
#include "app/AppState.h"
#include "app/PairingCrypto.h"
#include "app/QuestScheduler.h"
#include "app/UiCommandQueue.h"
#include "app/MqttInboundQueue.h"
#include "app/NfcInboundQueue.h"
#include "domain/ChildProfile.h"
#include "domain/QuestInfo.h"
#include "domain/EvolutionSync.h"
#include "domain/EvolutionPrefetch.h"
#include "domain/EvolutionAssetStore.h"
#include "adapters/SdEvolutionMirror.h"

namespace tappyheroes::app {

class TappyHeroesCoordinator {
public:
    TappyHeroesCoordinator(
        hal::INfcReader* nfc,
        hal::IAudioEngine* audio,
        hal::IDisplayEngine* display,
        hal::IStorageService* storage,
        hal::ICloudTransport* cloud = nullptr,
        domain::IHeroRegistry* heroRegistry = nullptr,
        hal::IOtaUpdateEngine* ota = nullptr
    );

    /// Full boot: core + runtime services + Loading screen (known-Wi‑Fi / tests).
    bool initialize();

    /// SoftAP-only shell: queues + NVS + display. Skips NFC/OTA/SD/household/MQTT wiring.
    bool initializeSoftApShell();

    /// Lean MQTT path: inbound queue + cloud handler + owner/household NVS.
    /// Call before STA+MQTTS so TLS can claim internal DRAM (NFC/audio/OTA stay deferred).
    bool ensureMqttRuntime();

    /// Idempotent: NFC, OTA, evolution SD, hero/household/band/voice restore, MQTT handler.
    /// Call once SoftAP ends (or immediately on known-Wi‑Fi boot via initialize()).
    /// Includes ensureMqttRuntime() — safe after MQTT is up or still connecting.
    bool ensureRuntimeServices();

    bool mqttRuntimeReady() const { return m_mqttRuntimeReady; }
    bool runtimeServicesReady() const { return m_runtimeServicesReady; }

    /// Processes an NFC tag scan event (Core 1 / loop stack only — never from t_nfc_scan).
    /// Processes an NFC tag scan event (with multi-child Quest Band resolution)
    bool handleTagScanned(const hal::NfcTagResult& tagResult, uint32_t currentEpoch);

    /// t_nfc_scan: copy UID only; heavy work runs in update()/drainNfcQueue on Core 1.
    bool enqueueTagScan(const hal::NfcTagResult& tagResult, uint32_t currentEpoch);

    /// True when Core 0 has queued a tap that Core 1 has not drained yet.
    bool hasPendingNfcScan() const { return m_nfcQueue.hasPending(); }

    /// Executes a chore completion flow with anti-cheat verification
    bool handleChoreCompleted(const domain::HabitDefinition& habit, uint32_t currentEpoch);
    /// Executes a chore completion flow with anti-cheat verification and cloud publish
    bool handleChoreCompleted(const domain::HabitDefinition& habit, uint32_t currentEpoch,
                              const char* childId, const char* nfcUid,
                              bool publishCloud = true);
    /// Same as above; when showCelebration is false, caller owns the kid-facing overlay.
    /// heroStageForCelebration 1..5 selects Quest Complete art (0 = last applied stage).
    /// congratsLine — Muse Evolution subtitle when a Geared plate is playing.
    bool handleChoreCompleted(const domain::HabitDefinition& habit, uint32_t currentEpoch,
                              const char* childId, const char* nfcUid,
                              bool publishCloud, bool showCelebration,
                              uint8_t heroStageForCelebration = 0,
                              const char* congratsLine = nullptr);

    /// Processes a nocturnal audit revocation
    void handleAuditRevocation(uint32_t recordId, uint32_t pointsToDeduct);

    /// Processes incoming MQTT BAND_REGISTRY_SYNC JSON payload
    bool handleBandRegistrySyncJson(const char* json);

    /// Processes incoming MQTT band_assigned JSON payload from PWA tap-to-assign flow
    bool handleBandAssignedJson(const char* json);

    /// Processes incoming MQTT AUDIT_RECONCILIATION JSON payload
    bool handlePointsReconcileJson(const char* json);

    /// Processes incoming MQTT audio prompt dispatch JSON payload
    bool handleAudioPromptJson(const char* json);

    /// Look up a cached voice CDN URL by note id (tests / diagnostics).
    bool lookupVoiceCdnUrl(const char* voiceNoteId, char* outUrl, size_t outLen) const;

    /// Processes incoming MQTT factory_reset admin command — wipes Wi-Fi/user data and restarts
    bool handleFactoryResetJson(const char* json);

    /// Queue OTA from admin FIRMWARE_UPDATE (owner-gated). URL may be manifest or binary.
    bool handleFirmwareUpdateJson(const char* json);

    /// Processes HOUSEHOLD_STATE_SYNC into AppState (quest model)
    bool handleHouseholdStateSyncJson(const char* json);

    /// Periodic quest due-time scheduler tick (call ~1Hz from main or FreeRTOS task)
    void tickQuestScheduler(uint32_t currentEpoch);

    /// Dashboard quest row tap — replay parent voice note (does not complete the quest).
    void onDashboardQuestRowTapped(uint8_t questIndex);

    /// Access mutex-guarded household app state
    AppState& getAppState() { return m_appState; }
    const AppState& getAppState() const { return m_appState; }

    /// Evolution asset cache / resident slabs (Standby L1 + NFC Geared). Public for native tests.
    const domain::EvolutionAssetCache& evolutionAssetCache() const { return m_evolutionAssets; }
    domain::EvolutionAssetCache& evolutionAssetCache() { return m_evolutionAssets; }
    const domain::EvolutionPrefetchEngine& evolutionPrefetch() const { return m_evolutionPrefetch; }
    domain::EvolutionPrefetchEngine& evolutionPrefetch() { return m_evolutionPrefetch; }
    bool hasPendingEvolutionFetch() const;
    void drainPendingEvolutionPrefetch();
    bool ensureEvolutionResident(const char* childId, const char* questId, bool requireGeared);

    /// Processes QUEST_OUTCOME_ACK from the PWA (marks durable outbox row synced).
    bool handleQuestOutcomeAckJson(const char* json);

    /// Processes SYNC_HANDSHAKE_REQUEST from the PWA (anti-entropy exchange upon app open/reconnect).
    bool handleSyncHandshakeRequestJson(const char* json);

    /// Drains un-synced offline task records to the cloud broker
    void drainOfflineSyncQueue();

    /// Call when MQTT transitions to connected — flushes quest-outcome outbox immediately.
    void onMqttConnected();

    /// Periodic worker update (called from main loop)
    void update();

    /// Accessors
    const domain::HeroProfile& getHero() const { return m_hero; }
    domain::HeroProfile& getHero() { return m_hero; }
    const domain::AntiCheatEngine& getAntiCheat() const { return m_antiCheat; }
    domain::QuestBandRegistry& getBandRegistry() { return m_bandRegistry; }
    const domain::QuestBandRegistry& getBandRegistry() const { return m_bandRegistry; }
    domain::IHeroRegistry* getHeroRegistry() const { return m_heroRegistry; }
    hal::IOtaUpdateEngine* getOtaEngine() const { return m_ota; }
    hal::ICloudTransport* getCloudTransport() const { return m_cloud; }

    /// Automatic sleep mode / quiet time (10:00 PM to 6:00 AM everyday).
    bool isQuietTime(uint32_t currentEpoch) const;
    bool isQuietTimeActive() const { return m_quietTimeActive; }
    void updateQuietTime(uint32_t currentEpoch);

    /// Mint a new claim nonce for the Pair QR (call when showing pairable UI).
    void mintClaimNonce();
    void ensurePairEpochAndSecrets();
    const char* getClaimNonce() const { return m_claimNonce; }
    const char* getPairEpoch() const { return m_pairEpoch; }
    const char* getActiveQrPairEpoch() const {
        return m_pendingPairEpoch[0] ? m_pendingPairEpoch : m_pairEpoch;
    }
    const char* getPairSecret() const { return m_pairSecret; }
    const char* getHubCmdKey() const { return m_hubCmdKey; }
    uint32_t getSeatRev() const { return m_seatRev; }
    bool wipeHouseholdState(bool keepWifi = true, bool publishUnpaired = true);
    void clearClaimNonce() {
        m_claimNonce[0] = '\0';
        m_pairSecret[0] = '\0';
        m_pendingPairEpoch[0] = '\0';
    }
    bool hasOwnerClientId() const { return m_ownerClientId[0] != '\0'; }
    bool hasCoParentClientId() const { return m_coParentClientId[0] != '\0'; }
    bool isPaired() const { return m_ownerClientId[0] != '\0'; }
    uint8_t pairedSeatCount() const {
        uint8_t n = 0;
        if (m_ownerClientId[0] != '\0') ++n;
        if (m_coParentClientId[0] != '\0') ++n;
        return n;
    }
    const char* getPairedPhoneName() const { return m_pairedPhoneName; }
    const char* getCoParentPhoneName() const { return m_coParentPhoneName; }
    uint32_t getHouseholdGen() const { return m_householdGen; }
    uint32_t getAppliedLockEpoch() const { return m_appliedLockEpoch; }
    bool isQrModeCoParent() const { return m_qrModeCoParent; }
    const char* getCoparentNonce() const { return m_coparentNonce; }
    hal::ActiveParentsDisplayState buildActiveParentsDisplayState() const;
    /// Publishes retained pairing status to households/{hh}/hubs/{hub}/pairing
    void publishRetainedPairingState();

    /// Publishes retained telemetry state with live firmware version to households/{hh}/hubs/{hub}/telemetry
    void publishTelemetryState();

    /// SoftAP / Pair QR owns the glass — NFC must not steal UI or remint nonce.
    void setMatingGlassActive(bool active) { m_matingGlassActive = active; }
    bool isMatingGlassActive() const { return m_matingGlassActive; }

    /// App/admin asked the glass to show Pair QR (reclaim after PWA reinstall).
    void requestShowPairQr();
    /// Main loop: true once per request — mint nonce + show Pair QR even if owned.
    bool consumeShowPairQrRequest();

    /// Complete a pending unpair after the owner enters the on-glass code (tests / UI).
    /// `ackRequestId` is the phase-2 MQTT request_id (defaults to the stored phase-1 id).
    bool confirmPendingUnpairWithCode(const char* code, const char* ackRequestId = nullptr);
    /// Drop a pending unpair challenge (timeout / cancel).
    void cancelPendingUnpair(const char* reason = nullptr);
    /// True while an owner unpair glass-code challenge is armed.
    bool isUnpairChallengeActive() const { return m_unpairPending; }

    /// Hub-local recovery when the paired PWA was deleted: clear owner_cid + roster,
    /// then show Pair QR. No MQTT required (proximity = glass long-press confirm).
    bool forgetPairedPhoneFromGlass();

    const domain::EvolutionAssetStore& evolutionAssetStore() const { return m_evolutionStore; }
    domain::EvolutionAssetStore& evolutionAssetStore() { return m_evolutionStore; }
    void refreshLoadingHouseholdBoardUi(uint32_t currentEpoch);

    /// Static callback bridge for MQTT message arrival
    static void onMqttMessageReceived(const char* topic, const char* payload, size_t length, void* userData);

private:
    hal::INfcReader* m_nfc;
    hal::IAudioEngine* m_audio;
    hal::IDisplayEngine* m_display;
    hal::IStorageService* m_storage;
    hal::ICloudTransport* m_cloud;
    domain::IHeroRegistry* m_heroRegistry;
    hal::IOtaUpdateEngine* m_ota;

    domain::HeroProfile m_hero;
    domain::AntiCheatEngine m_antiCheat;
    domain::QuestBandRegistry m_bandRegistry;
    AppState m_appState;
    UiCommandQueue m_uiQueue;
    MqttInboundQueue m_mqttQueue;
    /// mqtt_task increments on enqueue fail; loop logs+clears (never Serial on mqtt_task).
    volatile uint32_t m_mqttInboundDropCount = 0;
    NfcInboundQueue m_nfcQueue;
    uint32_t m_nextRecordId;
    uint32_t m_lastSyncDrainMs;
    uint32_t m_lastSyncRequestMs;
    /// Edge-detect MQTT connect so SYNC_REQUEST fires immediately on reconnect.
    bool m_wasMqttConnected = false;
    uint32_t m_lastBootStatusPostMs;
    char m_lastPostedBootStatus[64];
    uint32_t m_pendingDashboardEpoch;
    /// Last known remaining seconds (diagnostics / cohort force-refresh sentinel).
    /// Power Ring visuals tick on Core 1; this is not the UI clock source.
    uint32_t m_lastCountdownSec = UINT32_MAX;
    /// Hold next quest / Loading / Dashboard until the "Time's up" overlay can be read
    /// and the timeout encourage cue has finished (or hard max epoch).
    bool m_missOverlayPending = false;
    uint32_t m_missOverlayUntilEpoch = 0;
    /// Absolute latest epoch to advance even if audio isPlaying() stays stuck.
    uint32_t m_missOverlayMaxEpoch = 0;
    char m_missAdvanceChildId[domain::kMaxChildIdLen]{};
    /// Edge-detect Banished celebration so we only fire once per defeat.
    bool m_lastBossDefeatedShown = false;
    /// Pending remote OTA (set by FIRMWARE_UPDATE; applied on update() so MQTT can ACK first).
    char m_pendingOtaUrl[256]{};
    bool m_pendingOtaIsManifest = false;
    char m_pendingOtaRequestId[48]{};
    void drainPendingOtaUpdate();
    void publishFirmwareUpdateAck(const char* requestId, bool ok, const char* reason);
    void publishOtaProgress(const char* requestId, uint8_t percent, const char* status, const char* stage = "downloading");
    /// Voice CDN URL cache (multi-quest). Index 0 = most recent.
    static constexpr size_t kVoiceCdnCacheSlots = 8;
    struct VoiceCdnEntry {
        char noteId[40]{};
        char url[256]{};
    };
    VoiceCdnEntry m_voiceCdnCache[kVoiceCdnCacheSlots]{};
    /// Last audio/prompt note id (compat / logs).
    char m_lastVoiceNoteId[40]{};
    char m_lastVoiceCdnUrl[256]{}; // mirrors newest cache slot for logs
    /// Dashboard tap requests CDN play on Core 0 (never stream on LVGL Core 1).
    bool m_pendingVoicePlay = false;
    bool m_pendingVoiceHasNote = false;
    char m_pendingVoiceNoteId[40]{};
    /// Evolution prefetch / congrats WAV drained on Core 0 loop (EV-H-13).
    bool m_pendingEvolutionPrefetch = false;
    /// Source signature (url + sha) each stored pet plate was fetched from (COL-02).
    struct PetPlateSig {
        char petKey[domain::kMaxPetKeyLen];
        uint32_t sig;
    };
    static constexpr size_t kPetPlateSigSlots =
        domain::kMaxChildren * domain::kMaxPetCollectionPerChild;
    PetPlateSig m_petPlateSig[kPetPlateSigSlots]{};
    struct PetPlateJob {
        char childId[domain::kMaxChildIdLen];
        char petKey[domain::kMaxPetKeyLen];
        uint8_t attempts;
        uint32_t notBeforeMs;
        bool used;
    };
    static constexpr size_t kPetPlateJobSlots = 24;
    static constexpr uint8_t kPetPlateMaxAttempts = 6;
    PetPlateJob m_petPlateJobs[kPetPlateJobSlots]{};
    /// Child whose Collection is on glass (rebind after a plate lands or is invalidated).
    char m_collectionChildId[domain::kMaxChildIdLen]{};
    bool m_pendingEvolutionCongrats = false;
    char m_pendingEvolutionCongratsUrl[domain::kMaxEvolutionUrlLen]{};
    /// Congrats WAV URL for the resident prefetch target (play latch uses this).
    char m_residentCongratsWavUrl[domain::kMaxEvolutionUrlLen]{};
    /// Exclusive paired PWA device id (empty = unpaired / claimable). Seat 0 primary.
    char m_ownerClientId[64]{};
    /// Friendly paired phone name shown on glass. Seat 0.
    char m_pairedPhoneName[48]{};
    /// Seat 1 Co-Parent PWA device id (empty = vacant).
    char m_coParentClientId[64]{};
    /// Seat 1 Co-Parent friendly phone/parent name.
    char m_coParentPhoneName[48]{};
    /// Single-use co-parent invite nonce (empty = no pending co-parent join).
    char m_coparentNonce[16]{};
    uint32_t m_coparentNonceIssuedMs = 0;
    uint32_t m_coparentNonceTtlMs = 0;
    bool m_qrModeCoParent = false;
    uint32_t m_householdGen = 1;
    uint32_t m_appliedLockEpoch = 0;
    uint32_t m_seatRev = 0;
    /// Cryptographic v2 pairing lifetime & keys.
    char m_pairEpoch[48]{};
    char m_pendingPairEpoch[48]{};
    char m_pairSecret[65]{};
    uint32_t m_pairSecretIssuedMs = 0;
    char m_hubCmdKey[65]{};
    static constexpr uint32_t kPairSecretTtlMs = 600000u;
    static constexpr uint32_t kUnpairChallengeTtlMs = 120000u;
    struct ParentPresenceSlot {
        char name[48]{};
        bool online = false;
        bool editing = false;
        uint32_t lastSeenSec = 0;
        uint32_t lastSeenMs = 0;
    };
    ParentPresenceSlot m_parentPresence[2]{};
    static constexpr uint32_t kParentPresenceTimeoutSec = 90u;
    static constexpr uint32_t kParentPresenceTimeoutMs = 90000u;
    /// Claim nonce shown in Pair QR (empty = not claimable yet; single-use, consumed on claim).
    char m_claimNonce[16]{};
    /// SoftAP or Pair QR is on glass (suppress NFC UI / remint storms).
    bool m_matingGlassActive = false;
    /// False until ensureMqttRuntime() — SoftAP boot leaves MQTT wiring deferred.
    bool m_mqttRuntimeReady = false;
    /// False until ensureRuntimeServices() — SoftAP boot leaves this deferred.
    bool m_runtimeServicesReady = false;
    bool m_coreInitialized = false;
    /// Set by MQTT SHOW_PAIR_QR — main loop shows Pair QR (works while owned).
    bool m_showPairQrRequested = false;

    /// Owner unpair: code shown only on glass; app must echo it (never published on MQTT).
    bool m_unpairPending = false;
    bool m_unpairTransferPrimary = false;
    char m_unpairCode[8]{};
    char m_unpairRequestId[48]{};
    uint32_t m_unpairStartedMs = 0;
    uint8_t m_unpairWrongAttempts = 0;
    std::atomic<bool> m_pendingGlassUnpairRequested{false};
    std::atomic<bool> m_pendingGlassFactoryResetRequested{false};
    /// Native-test deterministic sequence for mintUnpairCode (per coordinator instance).
    uint32_t m_unpairCodeSeq = 4821u;
    uint32_t m_lastRejectAckMs = 0;

    static uint32_t monotonicMs();
    bool isPairSecretExpired() const;
    bool isCoparentNonceExpired() const;
    void armCoparentNonce(const char* nonce, uint32_t ttlSec);
    bool verifyV2CommandAuth(const char* json, const char* actionName) const;
    bool handleSyncSeatsJson(const char* json);
    bool handleRevocationTopicJson(const char* json);
    void clearRetainedRevocationTopic();
    void publishV2ClaimAck(const char* requestId, const char* reason, const char* attestation);
    uint32_t currentTimeSec() const;
    int seatIndexForClientId(const char* clientId) const;
    bool acceptIncomingLockEpoch(const char* json, uint32_t& outEpoch);
    void refreshActiveParentsDisplay();
    void checkParentPresenceTimeout(uint32_t currentEpoch);
    void updateSeatDisplayNameFromJson(const char* json);
    bool handleArmCoparentInviteJson(const char* json);
    bool handleRegisterCoparentJson(const char* json);
    bool handleParentPresenceSummaryJson(const char* json);
    void handleParentPresenceTopicJson(int seat, const char* json);
    void clearAllParentSeatsAndLock(bool bumpGeneration);
    void mintCoparentNonce(uint32_t ttlSec = 600u);

    void tickPendingUnpair();
    uint32_t mintUnpairCode();
    void showUnpairCodeOnGlass(uint32_t code);
    /// Re-paint unpair glass + keep backlight awake (call while challenge is active).
    void holdUnpairChallengeUi();
    /// True if JSON has a cancel/abort flag for an armed unpair challenge.
    static bool extractJsonCancelFlag(const char* json);

    void saveBandRegistryToStorage();
    void loadBandRegistryFromStorage();
    void saveConfigVersionToStorage();
    void loadConfigVersionFromStorage();
    static bool extractConfigVersion(const char* json, uint32_t& outVersion);
    bool acceptIncomingConfigVersion(const char* json, bool& outApplied, uint32_t& outVersion);
    void maybePublishBandRegistrySyncAck(const char* json);
    /// Publish HOUSEHOLD/BAND sync ACK. ok=false + reason for stale/rejected applies.
    void publishDesiredStateSyncAck(const char* json, const char* action, bool ok,
                                    const char* reason = nullptr);
    void saveHouseholdSnapshotToStorage();
    void loadHouseholdSnapshotFromStorage();
    /// When expect_ack/request_id present, publish HOUSEHOLD_STATE_SYNC_ACK on tasks/inbound.
    void maybePublishHouseholdStateSyncAck(const char* json);
    void loadOwnerClientIdFromStorage();
    void persistOwnerClientId();
    static bool extractJsonStringField(const char* json, const char* key, char* out, size_t outLen);
    /// Apply phone `timestamp` + `tz_offset_minutes` (HUB_CLAIM / HOUSEHOLD_STATE_SYNC).
    bool applyPhoneWallClockFromJson(const char* json);
    /// Called when network time (SNTP / cloud) is acquired or corrected.
    void onTimeSynced(uint32_t currentEpoch);
    bool handleHubClaimJson(const char* json);
    bool handleHubReleaseJson(const char* json);
    void publishHubPairingAck(const char* action, const char* requestId, bool ok, const char* reason);
    /// Phase 3: dual-publish to preferred `/evt` + legacy `tasks/inbound`.
    bool publishHfmpEvt(const char* payload, int qos = 1);
    /// Route HFMP `/cmd` by kind (pair/sync/ota/normal) — alias for legacy topic fans.
    void dispatchHfmpCmd(const char* payload);
    /// Owner cmd: enable/disable remote TH_LOG tee to PWA Log (`diag_subscribe`).
    bool handleDiagSubscribeJson(const char* json);
    /// Drain RemoteDiagLog ring → `diag_log` evt batches (QoS 0).
    void drainRemoteDiagLog();
    /// True if payload client_id matches owner (or hub unpaired and allowUnclaimed).
    bool authorizePairedClient(const char* json, bool allowUnclaimed = false);
    void publishOwnershipRejectedAck(const char* json, const char* syncAckAction);
    void enqueueUi(const UiCommand& cmd);
    void drainUiQueue();
    void applyUiCommand(const UiCommand& cmd);
    void postBootStatusUi(bool force = false);
    void requestHouseholdSyncFromApp();
    void drainMqttQueue();
    void drainNfcQueue();
    void dispatchMqttMessage(const char* topic, const char* payload);
    void showDashboardForChild(const domain::ChildProfile& child, uint32_t currentEpoch);
    void activateQuest(const char* childId, const char* questId, uint32_t currentEpoch);
    /// If `childId` has an incomplete quest with startTime <= now, open Executing (band session).
    /// Used to bypass Standby "Ready now" and go straight to the quest screen.
    bool tryActivateDueQuestForChild(const char* childId, uint32_t currentEpoch);
    /// Same as above with +180s NTP lag grace (Ready tap / NFC due-bypass).
    bool tryActivateDueQuestForChildWithGrace(const char* childId, uint32_t currentEpoch);
    /// Re-paint Executing label/countdown without changing the shared deadline.
    void refreshActiveQuestExecutingUi(uint32_t currentEpoch);
    /// Promote pending unrelated dues into free Executing slots (up to kMaxActiveQuests).
    void fillFreeActiveSlotsFromPending(uint32_t currentEpoch);
    /// After sync clears/dismisses Executing: collect due quests and open up to 4 panes.
    /// Returns true when at least one Executing slot was armed.
    bool tryActivateDueQuestsAfterSync(uint32_t epoch);
    bool completeActiveQuestViaNfc(const char* childId, const char* nfcUid, uint32_t currentEpoch);
    void timeoutActiveQuest(uint32_t currentEpoch);
    /// Timeout one Executing slot (unrelated multi-glass or single cohort).
    void timeoutActiveQuestAt(size_t slot, uint32_t currentEpoch);
    /// Outcome half of a timeout (outbox + AppState + snapshot), no glass/audio. False if slot idle.
    bool recordActiveQuestTimeoutAt(size_t slot, uint32_t currentEpoch, QuestView& view,
                                    char* lastChildId, size_t lastChildIdLen);
    /// Quiet-time entry: time out every open Executing slot before the glass sleeps.
    size_t timeoutAllActiveQuestsForSleep(uint32_t currentEpoch);
    void publishQuestOutcome(const char* childId, const char* questId, const char* nfcUid,
                             uint32_t currentEpoch, uint32_t points, const char* outcome);
    /// Publish one outbox row to tasks/inbound (does not mark synced — wait for ACK).
    bool tryPublishOutcomeRecord(const domain::CompletedTaskRecord& record);
    /// Loads the persisted event-id epoch, minting + saving a random one when absent.
    void ensureOutboxEventEpoch();
    /// `evt-qout-<hub>-<epoch>-<record>` — identical on live publish, legacy topic and handshake.
    void formatOutcomeEventId(uint32_t recordId, char* out, size_t outLen);
    uint32_t m_outboxEventEpoch = 0;
    void enqueueQuestCountdownUi(const char* childName, const char* questName,
                                 uint32_t points, bool hasVoice, uint32_t remainingSec,
                                 bool showHeroAvatar = true);
    /// NFC opened Character Standby — only then may sync refresh Standby/Dashboard.
    bool m_bandSessionActive = false;
    /// Due-quest auto-wake: glass opens Doing without band; NFC still completes.
    bool m_alarmWakeActive = false;
    /// Legacy wake stamp (kept for Nest look path); complete no longer waits on this.
    uint32_t m_lastSessionWakeMs = 0;
    /// True after a live MQTT HOUSEHOLD_STATE_SYNC this boot (vs NVS cache restore).
    bool m_liveHouseholdSyncThisBoot = false;
    /// Once per boot: push Ready/setup Loading copy when gate was already open at first tick.
    bool m_bootReadyPromptSent = false;
    /// Drop band session + focus and show Loading (hibernate-friendly).
    /// When `clearAlarmWake` is false, preserve due-quest auto-wake arming across sync.
    void enterAsleepSession(bool clearAlarmWake = true);
    /// Loading prompt: setup hint when household/bands empty, else tap-band.
    void fillLoadingReadyPrompt(char* out, size_t outLen) const;
    void enqueueLoadingReadyPrompt();
    /// After quest complete/timeout: next pending sequentially, else Nest Home (band) or Loading (alarm).
    void advanceAfterQuestWindow(const char* lastChildId, uint32_t currentEpoch);
    /// Legacy name: Nest Home v2 redirects to Nest (Standby), not Dashboard.
    bool enqueueDashboardForChildId(const char* childId, uint32_t currentEpoch);
    /// After NFC: Nest Home for child hero_type, with quest chrome pre-bound.
    bool enqueueStandbyForChildId(const char* childId, uint32_t currentEpoch);
    void applyHeroTypeForChild(const domain::ChildProfile& child);
    void prepareDashboardForChild(const domain::ChildProfile& child, uint32_t currentEpoch);
    /// Sort quests (next on top), bind Dashboard rows + Standby "Your next quest".
    void bindChildQuestUi(const domain::ChildProfile& child, uint32_t currentEpoch);
    /// After sync / band assign: bind Dashboard when a registered band matches AppState.
    bool enqueueDashboardForRegisteredBand(uint32_t currentEpoch);
    /// Play CDN voice if URL known; otherwise WELCOME cue. Core 1 only.
    void playVoicePromptOrCue(bool hasVoiceNote, const char* voiceNoteId);
    void rememberVoiceCdnUrl(const char* voiceNoteId, const char* cdnUrl);
    /// Pull voice_note_id + voice_cdn_url pairs from HOUSEHOLD_STATE_SYNC into the cache.
    void cacheVoiceCdnUrlsFromHouseholdSync(const char* json);
    void saveVoiceCdnCacheToStorage();
    void loadVoiceCdnCacheFromStorage();
    /// Pull ready evolution asset URLs into RAM side-cache; prefetch into slabs (sim/native).
    void cacheEvolutionFromHouseholdSync(const char* json);
    /// Prefetch one pending entry: store (/evo) + slabs (HTTPS on device, synthetic on sim).
    bool prefetchEvolutionAssets();
    /// Caller must hold evolution lock.
    bool prefetchEvolutionAssetsUnlocked();
    /// Queue prefetch for Core 0 loop (never block MQTT/NFC parse path).
    void requestEvolutionPrefetch();
    /// Bind L1 plate on Standby when resident for this child's next quest.
    bool tryBindEvolutionL1ForChild(const char* childId, const char* questId);
    /// Stock nest buddy by hero_type (for countdown Power Ring — keeps AI reward secret).
    const void* resolveChildStockBuddyImg(const char* childId);
    /// Ensure AI pet companion plate for a child's quest is stored in RAM store or SD mirror.
    bool ensureEvolutionPlateStored(const char* childId, const char* questId);
    /// Pet plates live at /evo/{child}/{petKey}/v1/l1.bin. Peek only (never fetches on the
    /// UI path); drops a stored plate whose l1_url / l1_sha256 changed since it was fetched.
    bool peekCurrentPetPlate(const char* childId, const PetPackEntry& entry,
                             const uint8_t*& data, size_t& len);
    /// Active Pet Arena plate for Home / Executing; queues a fetch when missing.
    bool peekActivePetPlate(const char* childId, const uint8_t*& data, size_t& len);
    void queuePetPlateFetch(const char* childId, const char* petKey, bool resetBackoff);
    /// After HOUSEHOLD_STATE_SYNC: queue missing pack plates (active pets first).
    void queueWarmPetPlates();
    /// Real CDN fetch (or the explicit synthetic fallback in offline builds) into the store.
    bool fetchPetPlate(const char* childId, const PetPackEntry& entry, uint8_t* buf);
    /// update(): bounded-backoff fetch of queued pet plates; rebinds Collection on success.
    void drainPendingPetPlateFetches();
    /// Last archived AI L1 for child → avatar slot; else stock buddy by hero_type.
    /// `slot` 0..3 indexes household-board / split-Executing avatar descriptors.
    const void* resolveChildAvatarImg(const char* childId, uint8_t slot);
    /// NFC complete: pointer-swap to Geared + play latch when both slabs ready.
    bool tryPlayEvolutionOnComplete(const char* childId, const char* questId,
                                    const char* congratsLine);
    /// Queue congrats WAV CDN play (Core 0) — same pattern as voice notes.
    void requestEvolutionCongratsPlay(const char* wavUrl);
    void drainPendingEvolutionCongrats();
    adapters::SdEvolutionMirror& evolutionSdMirror() { return m_evolutionSd; }
    /// Once per quest: play voice note in the [start−3min, start) window.
    void maybePlayPreStartVoiceNotes(uint32_t currentEpoch);
    bool wasPreStartVoicePlayed(const char* childId, const char* questId, uint32_t startTime) const;
    void markPreStartVoicePlayed(const char* childId, const char* questId, uint32_t startTime);

    /// Once per quest: play ear-catching alert cue 1 minute before scheduled start.
    void maybePlayPreStartQuestAlert(uint32_t currentEpoch);
    bool wasQuestPreStartAlertPlayed(const char* childId, const char* questId, uint32_t startTime) const;
    void markQuestPreStartAlertPlayed(const char* childId, const char* questId, uint32_t startTime);
    /// Queue CDN/WELCOME play for Core 0 scheduler (safe from LVGL Core 1 taps).
    void requestVoicePlay(bool hasVoiceNote, const char* voiceNoteId);
    void drainPendingVoicePlay();

    /// Dedup keys for T−3min voice reminders (avoid replaying every scheduler tick).
    static constexpr size_t kVoicePreStartLeadSec = 180;
    static constexpr size_t kMaxVoicePreStartPlayed = 8;
    struct VoicePreStartKey {
        char childId[domain::kMaxChildIdLen]{};
        char questId[domain::kMaxQuestIdLen]{};
        uint32_t startTime = 0;
    };
    VoicePreStartKey m_voicePreStartPlayed[kMaxVoicePreStartPlayed]{};

    /// Dedup keys for T−1min quest alert chime (avoid replaying every scheduler tick).
    static constexpr size_t kQuestPreStartAlertLeadSec = 60;
    static constexpr size_t kMaxQuestPreStartAlertPlayed = 8;
    struct QuestAlertKey {
        char childId[domain::kMaxChildIdLen]{};
        char questId[domain::kMaxQuestIdLen]{};
        uint32_t startTime = 0;
    };
    QuestAlertKey m_questAlertPlayed[kMaxQuestPreStartAlertPlayed]{};

    bool m_quietTimeActive = false;

    /// Evolution asset URL side-cache (RAM; rebuilt on each HOUSEHOLD_STATE_SYNC).
    domain::EvolutionAssetCache m_evolutionAssets{};
    /// Two resident THIMG1 slabs (L1 + Geared) for the focused prefetch target.
    domain::EvolutionPrefetchEngine m_evolutionPrefetch{};
    /// Local /evo asset store (RAM + optional SD mirror on device).
    domain::EvolutionAssetStore m_evolutionStore{};
    adapters::SdEvolutionMirror m_evolutionSd{};
    /// Serialize Core 0 HTTPS prefetch vs Core 1 store→slab resident swap.
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    SemaphoreHandle_t m_evolutionMutex = nullptr;
#endif
    void lockEvolution() const {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (m_evolutionMutex) xSemaphoreTake(m_evolutionMutex, portMAX_DELAY);
#endif
    }
    void unlockEvolution() const {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (m_evolutionMutex) xSemaphoreGive(m_evolutionMutex);
#endif
    }
};

} // namespace tappyheroes::app

