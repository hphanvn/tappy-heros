// =============================================================================
// Tappy Heroes — Application: TappyHeroesCoordinator Implementation
// =============================================================================

#include "app/TappyHeroesCoordinator.h"
#include "app/HfmpWire.h"
#include "app/RemoteDiagLog.h"
#include <cstdint>
#include "domain/HeroDefinition.h"
#include "adapters/HttpWavStreamer.h"
#include "adapters/SyntheticEvolutionFetcher.h"
#include "adapters/EvolutionHttpsFetcher.h"
#include "adapters/SdEvolutionMirror.h"

#if defined(ARDUINO) || defined(TH_HUB_SIM)
#include <Arduino.h> // millis() / delay() — ESP firmware or desktop hub sim
#endif
#if defined(ARDUINO)
#include <esp_system.h>
#include <esp_sntp.h>
#include <HTTPClient.h>
#include <sys/time.h>
#else
#include <chrono>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <cstddef>
#include <random>
#include "board/NativeSerial.h"
#endif

#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <cstddef>

namespace tappyheroes::app {
namespace {

/** True only for `"expect_ack": true` (not `"expect_ack": false`). */
bool jsonExpectsAckTrue(const char* json) {
    if (!json) return false;
    const char* key = std::strstr(json, "\"expect_ack\"");
    if (!key) return false;
    const char* colon = std::strchr(key, ':');
    if (!colon) return false;
    const char* p = colon + 1;
    while (*p == ' ' || *p == '\t') {
        ++p;
    }
    return std::strncmp(p, "true", 4) == 0;
}

} // namespace

TappyHeroesCoordinator::TappyHeroesCoordinator(
    hal::INfcReader* nfc,
    hal::IAudioEngine* audio,
    hal::IDisplayEngine* display,
    hal::IStorageService* storage,
    hal::ICloudTransport* cloud,
    domain::IHeroRegistry* heroRegistry,
    hal::IOtaUpdateEngine* ota
) : m_nfc(nfc),
    m_audio(audio),
    m_display(display),
    m_storage(storage),
    m_cloud(cloud),
    m_heroRegistry(heroRegistry),
    m_ota(ota),
    m_hero{},
    m_antiCheat{},
    m_bandRegistry{},
    m_appState{},
    m_uiQueue{},
    m_mqttQueue{},
    m_nextRecordId(1),
    m_lastSyncDrainMs(0),
    m_lastSyncRequestMs(0),
    m_lastBootStatusPostMs(0),
    m_lastPostedBootStatus{},
    m_pendingDashboardEpoch(0)
{
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    m_evolutionMutex = xSemaphoreCreateMutex();
#endif
}

bool TappyHeroesCoordinator::initializeSoftApShell() {
    TH_LOGLN("[Coordinator] SoftAP shell init (defer NFC/OTA/SD/household)...");
    bool ok = true;

    if (!m_coreInitialized) {
        if (!m_uiQueue.begin()) {
            TH_LOGLN("[Coordinator] WARN: UI command queue init failed");
        }
        // MQTT/NFC inbound queues wait for ensureRuntimeServices — SoftAP must not pay for them.
        if (m_storage) {
            TH_LOGLN("[Coordinator] SoftAP shell: storage only...");
            if (!m_storage->initialize()) {
                TH_LOGLN("[Coordinator] Storage init returned false");
                ok = false;
            }
        }
        if (m_display) {
            TH_LOGLN("[Coordinator] SoftAP shell: display adapter...");
            if (!m_display->initialize()) {
                TH_LOGLN("[Coordinator] Display init returned false");
                ok = false;
            }
        }
        m_coreInitialized = true;
    }

    TH_LOGLN("[Coordinator] SoftAP shell ready");
    return ok;
}

bool TappyHeroesCoordinator::ensureMqttRuntime() {
    if (m_mqttRuntimeReady) return true;

    TH_LOGLN("[Coordinator] ensureMqttRuntime() — lean path before MQTTS TLS...");
    bool ok = true;

    if (!m_coreInitialized) {
        if (!m_uiQueue.begin()) {
            TH_LOGLN("[Coordinator] WARN: UI command queue init failed");
        }
        if (m_storage && !m_storage->initialize()) {
            TH_LOGLN("[Coordinator] Storage init returned false");
            ok = false;
        }
        if (m_display && !m_display->initialize()) {
            TH_LOGLN("[Coordinator] Display init returned false");
            ok = false;
        }
        m_coreInitialized = true;
    }

    if (!m_mqttQueue.begin()) {
        TH_LOGLN("[Coordinator] WARN: MQTT inbound queue init failed");
    }
    if (!m_nfcQueue.begin()) {
        TH_LOGLN("[Coordinator] WARN: NFC inbound queue init failed");
    }

    // Owner + household id only — skip household snapshot / voice / bands (large heap).
    if (m_storage) {
        loadConfigVersionFromStorage();
        loadOwnerClientIdFromStorage();
        const uint32_t lastRec = m_storage->getLastRecordId();
        if (lastRec >= m_nextRecordId) {
            m_nextRecordId = lastRec + 1;
        }
        ensureOutboxEventEpoch();
    }

    if (m_cloud) {
        TH_LOGLN("[Coordinator] Wiring Cloud Transport message handler...");
        m_cloud->setMessageHandler(onMqttMessageReceived, this);

        if (m_storage) {
            char savedHh[64] = {0};
            char savedUri[128] = {0};
            if (m_storage->loadHouseholdConfig(savedHh, sizeof(savedHh), savedUri, sizeof(savedUri))) {
                if (savedHh[0] != '\0') {
                    m_cloud->setHouseholdId(savedHh);
                }
            }
        }
    }

    m_mqttRuntimeReady = true;
    TH_LOGLN("[Coordinator] ensureMqttRuntime() complete");
    return ok;
}

bool TappyHeroesCoordinator::ensureRuntimeServices() {
    if (m_runtimeServicesReady) return true;

    TH_LOGLN("[Coordinator] ensureRuntimeServices() — lazy post-network init...");
    bool ok = ensureMqttRuntime();

    if (m_ota) {
        TH_LOGLN("[Coordinator] Initializing OTA & verifying partition health...");
        m_ota->initialize();
        m_ota->confirmRunningFirmwareValid();
    }

    if (m_heroRegistry) {
        TH_LOGLN("[Coordinator] Initializing Hero Registry...");
        m_heroRegistry->initialize();
    }

    // Evolution SD is optional — missing card must not brick boot (EV-H-07).
    (void)m_evolutionSd.begin();

    if (m_storage) {
        // Load or create default hero profile
        if (!m_storage->loadHeroProfile(m_hero)) {
            TH_LOGLN("[Coordinator] Creating default hero profile...");
            uint16_t defaultId = 101;
            const char* defaultName = "Stephen the Brave";
            if (m_heroRegistry && m_heroRegistry->getActiveHero()) {
                defaultId = m_heroRegistry->getActiveHero()->id;
            }
            m_hero = domain::HeroProfile::createDefault(defaultId, defaultName);
            m_storage->saveHeroProfile(m_hero);
        } else if (strcmp(m_hero.name, "Ignis the Baby Dragon") == 0 || strcmp(m_hero.name, "Leo the Brave") == 0) {
            strncpy(m_hero.name, "Stephen the Brave", sizeof(m_hero.name) - 1);
        } else if (std::strcmp(m_hero.name, "Ignis the Baby Dragon") == 0 || std::strcmp(m_hero.name, "Leo the Brave") == 0) {
            std::strncpy(m_hero.name, "Stephen the Brave", sizeof(m_hero.name) - 1);
            m_hero.name[sizeof(m_hero.name) - 1] = '\0';
            m_storage->saveHeroProfile(m_hero);
        }

        if (m_heroRegistry) {
            m_heroRegistry->setActiveHero(m_hero.heroId);
        }

        TH_LOGF("[Coordinator] Hero loaded: %s (Level %u, XP %u, Points %u)\n",
                      m_hero.name, m_hero.level, m_hero.currentXp, m_hero.totalPoints);

        loadBandRegistryFromStorage();
        // Owner / config version already loaded in ensureMqttRuntime (idempotent NVS reads).
        loadConfigVersionFromStorage();
        loadOwnerClientIdFromStorage();
        loadHouseholdSnapshotFromStorage();
        loadVoiceCdnCacheFromStorage();
        m_hero.totalPoints =
            domain::PointLedger::normalizeChildEconomyPoints(m_hero.totalPoints);
        if (m_appState.childCount() > 0) {
            uint32_t pts = 0;
            char idBuf[domain::kMaxChildIdLen]{};
            char nameBuf[domain::kMaxChildNameLen]{};
            uint8_t qCount = 0;
            if (m_appState.copyChildSummaryAt(0, idBuf, sizeof(idBuf), nameBuf, sizeof(nameBuf),
                                              &qCount, &pts)) {
                m_hero.totalPoints = pts;
            }
            if (m_storage) {
                m_storage->saveHeroProfile(m_hero);
            }
        }

        const uint32_t lastRec = m_storage->getLastRecordId();
        if (lastRec >= m_nextRecordId) {
            m_nextRecordId = lastRec + 1;
        }
    }

    bool nfcOnline = false;
    if (m_nfc) {
        TH_LOGLN("[Coordinator] Initializing NFC reader...");
        if (!m_nfc->initialize()) {
            TH_LOGLN("[Coordinator] NFC init returned false - continuing safely without NFC");
            ok = false;
            nfcOnline = false;
        } else {
            TH_LOGLN("[Coordinator] NFC init OK");
            nfcOnline = m_nfc->isOperational();
        }
    }

    m_runtimeServicesReady = true;

    // Boot Loading copy only when SoftAP/Pair is not owning the glass.
    if (m_display && !m_matingGlassActive) {
        m_appState.setUiScreen(UiScreen::BootLoading);
        m_display->showHeroLoadingScreen();
        if (!nfcOnline) {
            m_display->setLoadingStatusText("NFC reader offline - check band cable");
        } else {
            char bootLabel[64]{};
            m_appState.getBootStatusLabel(bootLabel, sizeof(bootLabel));
            m_display->setLoadingStatusText(bootLabel[0] ? bootLabel : "Getting your quests...");
        }
        TH_LOGLN("[Coordinator] Boot Loading screen shown");
    }

    TH_LOGLN("[Coordinator] ensureRuntimeServices() complete");
    return ok;
}

bool TappyHeroesCoordinator::initialize() {
    TH_LOGLN("[Coordinator] Starting initialize()...");
    // Full path (known Wi‑Fi / native tests): shell bits + deferred runtime in one shot.
    bool ok = initializeSoftApShell();
    if (!ensureRuntimeServices()) {
        ok = false;
    }
    TH_LOGLN("[Coordinator] initialize() complete");
    return ok;
}

bool TappyHeroesCoordinator::enqueueTagScan(const hal::NfcTagResult& tagResult, uint32_t currentEpoch) {
    if (!tagResult.detected || tagResult.uidLength == 0) return false;
    // t_nfc_scan / Core 0: enqueue UID only — never parse AppState / LVGL / large stack objects here.
    if (!m_nfcQueue.enqueue(tagResult.uid, tagResult.uidLength, currentEpoch)) {
        TH_LOGLN("[Coordinator] WARN: NFC inbound queue full - dropping scan");
        return false;
    }
    return true;
}

bool TappyHeroesCoordinator::handleTagScanned(const hal::NfcTagResult& tagResult, uint32_t currentEpoch) {
    if (!tagResult.detected) {
        return false;
    }

    // Parent unpair challenge owns the glass — do not let a band tap steal the code screen.
    if (m_unpairPending) {
        TH_LOGLN("[Coordinator] Unpair challenge active - ignoring NFC UI navigation");
        holdUnpairChallengeUi();
        return false;
    }

    // SoftAP / Pair QR owns the glass — never ShowLoading (that remints nonce via recover).
    if (m_matingGlassActive) {
        TH_LOGLN("[Coordinator] Mating glass active - ignoring NFC (keep Pair/SoftAP)");
        return false;
    }

    char uidStr[16] = {0};
    domain::QuestBandRegistry::formatBytesToUid(tagResult.uid, tagResult.uidLength, uidStr, sizeof(uidStr));
    TH_LOGF("[Coordinator] NFC Tag Scanned! UID: %s\n", uidStr);

    const domain::QuestBandEntry* band = m_bandRegistry.findBandByUid(uidStr);
    const char* childId = nullptr;
    const char* nickname = nullptr;

    if (band && band->isActive) {
        childId = band->childId;
        nickname = band->localNickname;
        // Stale NVS safeguard: if the child profile was deleted in the PWA but the tag
        // binding was not pruned yet, treat the tap as unregistered instead of showing
        // a ghost nickname from the deleted profile.
        if (childId && childId[0] != '\0' && !m_appState.hasChildId(childId)) {
            TH_LOGF(
                "[Coordinator] Orphan band binding %s -> missing child %s - clearing and treating as new\n",
                uidStr, childId);
            m_bandRegistry.removeBandByUid(uidStr);
            saveBandRegistryToStorage();
            childId = nullptr;
            nickname = nullptr;
        } else {
            TH_LOGF("[Coordinator] Quest Band matched child: %s (ID: %s, Color: %s)\n",
                          nickname, childId, band->color);

            // Lightweight name resolve — avoid ~1.6KB ChildProfile copy on the tap path.
            char childName[domain::kMaxChildNameLen]{};
            char heroType[domain::kMaxHeroTypeLen]{};
            if (childId && childId[0] &&
                m_appState.copyChildStandbyFields(childId, childName, sizeof(childName),
                                                  heroType, sizeof(heroType)) &&
                childName[0] != '\0') {
                std::strncpy(m_hero.name, childName, sizeof(m_hero.name) - 1);
                m_hero.name[sizeof(m_hero.name) - 1] = '\0';
            } else if (nickname && nickname[0] != '\0') {
                std::strncpy(m_hero.name, nickname, sizeof(m_hero.name) - 1);
                m_hero.name[sizeof(m_hero.name) - 1] = '\0';
            }
        }
    }

    // Unregistered tap → setup channel for PWA "link band". Needs MQTT only — do NOT wait
    // for NTP + first household sync (boot gate). That made Step 2/2 taps feel dead while
    // telemetry was already green.
    if (!childId) {
        const bool mqttUp = m_cloud && m_cloud->isConnected();
        if (!mqttUp) {
            TH_LOGLN("[Coordinator] Unregistered band tap ignored - MQTT not connected yet");
            return false;
        }
        TH_LOGF("[Coordinator] Unregistered Quest Band: %s -> Publishing to setup channel%s\n",
                uidStr,
                m_appState.isBootGateOpen() ? "" : " (boot gate still closed — setup-only)");

        // Sound already played on Core 0 — show UI first, MQTT can wait.
        enqueueUi(UiCommand::bandNotice(uidStr));

        char* setupPayload = static_cast<char*>(std::malloc(320));
        if (setupPayload) {
            std::snprintf(setupPayload, 320,
                "{\"action\":\"new_band_scanned\",\"hub_id\":\"%s\",\"household_id\":\"%s\",\"uid\":\"%s\",\"tag_type\":\"NTAG213\",\"timestamp\":%u}",
                m_cloud->getHubId() ? m_cloud->getHubId() : "HF-HUB-UNKNOWN",
                m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "hh-default",
                uidStr,
                currentEpoch
            );
            m_cloud->publishSetupEvent(setupPayload);
            TH_LOGF("[Coordinator] Published new_band_scanned to setup topic: %s\n", setupPayload);
            std::free(setupPayload);
        }
        return true;
    }

    if (!m_appState.isBootGateOpen()) {
        // Registered band: Nest / Executing still need full gate (quests + clock).
        TH_LOGLN("[Coordinator] Boot gate closed - ignoring registered-band NFC until Wi-Fi/MQTT/NTP/sync ready");
        // Do not enqueue ShowLoading — that steals Pair QR via recover-from-loading.
        return false;
    }

    // Sound already triggered on Core 0 at detect time.

    // Active shared Executing cohort — one NFC completes (wake UI if needed, no 2s gate).
    ActiveQuestRef active = m_appState.activeQuest();
    if (active.active && childId && m_appState.childBelongsToActiveCohort(childId)) {
        const bool needWakeUi =
            (m_appState.uiScreen() != UiScreen::QuestActive) ||
            (m_display && m_display->isLoadingScreenActive());
        if (needWakeUi) {
            TH_LOGF("[Coordinator] NFC one-tap complete: wake Executing then finish for %s\n",
                    childId);
            m_bandSessionActive = true;
            m_alarmWakeActive = false;
            m_appState.setFocusedChildId(childId);
            m_appState.setUiScreen(UiScreen::QuestActive);
            m_lastSessionWakeMs = 0;
            if (m_display) {
                m_display->wakeUp();
            }
            refreshActiveQuestExecutingUi(currentEpoch);
        }
        return completeActiveQuestViaNfc(childId, uidStr, currentEpoch);
    }

    // Other bands must not steal the glass while a quest cohort is running.
    if (active.active && childId) {
        const bool glassOnLoading = (m_appState.uiScreen() == UiScreen::BootLoading) ||
                                    (m_display && m_display->isLoadingScreenActive());
        if (glassOnLoading && m_appState.uiScreen() != UiScreen::QuestActive) {
            // Non-cohort band: only wake the active quest UI (cannot finish for sibling).
            TH_LOGF("[Coordinator] NFC tap from household board while another quest active: "
                    "waking to active quest %s\n",
                    active.questId);
            m_bandSessionActive = true;
            m_alarmWakeActive = false;
            m_appState.setUiScreen(UiScreen::QuestActive);
            m_lastSessionWakeMs = 0;
            if (m_display) {
                m_display->wakeUp();
            }
            refreshActiveQuestExecutingUi(currentEpoch);
            return true;
        }
        TH_LOGF("[Coordinator] Ignoring band for child %s - active cohort quest=%s\n",
                childId, active.questId);
        return false;
    }

    // Known band + synced child → Character Standby, or Executing if a quest is already due.
    if (childId && m_appState.hasChildId(childId)) {
        return enqueueStandbyForChildId(childId, currentEpoch);
    }

    TH_LOGF("[Coordinator] Child profile not in AppState yet (band childId=%s, appStateChildren=%u) - ignoring tap\n",
                  childId ? childId : "(null)",
                  static_cast<unsigned>(m_appState.childCount()));
    for (size_t i = 0; i < m_appState.childCount(); ++i) {
        char idBuf[domain::kMaxChildIdLen]{};
        if (m_appState.copyChildIdAt(i, idBuf, sizeof(idBuf))) {
            TH_LOGF("[Coordinator]   AppState child[%u]=%s\n",
                          static_cast<unsigned>(i), idBuf);
        }
    }
    return false;
}

bool TappyHeroesCoordinator::handleChoreCompleted(const domain::HabitDefinition& habit, uint32_t currentEpoch) {
    return handleChoreCompleted(habit, currentEpoch, nullptr, nullptr, true);
}

bool TappyHeroesCoordinator::handleChoreCompleted(const domain::HabitDefinition& habit, uint32_t currentEpoch,
                                                const char* childId, const char* nfcUid,
                                                bool publishCloud) {
    return handleChoreCompleted(habit, currentEpoch, childId, nfcUid, publishCloud, true, 0);
}

bool TappyHeroesCoordinator::handleChoreCompleted(const domain::HabitDefinition& habit, uint32_t currentEpoch,
                                                const char* childId, const char* nfcUid,
                                                bool publishCloud, bool showCelebration,
                                                uint8_t heroStageForCelebration,
                                                const char* congratsLine) {
    // Quest NFC path uses one-shot tap + estimate window (cooldownSeconds==0, publishCloud=false).
    // Legacy / cloud-publish habits still enforce hardware anti-cheat cooldown.
    if (publishCloud && habit.cooldownSeconds > 0) {
        if (!m_antiCheat.isActionAllowed(habit.habitId, currentEpoch, habit.cooldownSeconds)) {
            const uint32_t remaining = m_antiCheat.getRemainingCooldown(
                habit.habitId, currentEpoch, habit.cooldownSeconds);
            if (m_audio && !m_quietTimeActive) {
                m_audio->playCue(hal::AudioCue::COOLDOWN_REJECT);
            }
            enqueueUi(UiCommand::cooldown(habit.name, remaining));
            return false;
        }
        m_antiCheat.recordAction(habit.habitId, currentEpoch);
    }

    // RPG XP only — kid coin balance lives exclusively in AppState.currentPoints.
    bool leveledUp = domain::PointLedger::awardXp(m_hero, habit.basePoints);

    // 4. Record task in local audit log (durable outbox — synced only after PWA ACK)
    domain::CompletedTaskRecord record{};
    record.recordId = m_nextRecordId++;
    record.habitId = habit.habitId;
    record.completionEpoch = currentEpoch;
    record.earnedPoints = habit.basePoints;
    record.status = domain::TaskStatus::COMPLETED_LOCAL;
    record.syncedWithCloud = 0;
    std::strncpy(record.outcome, "completed", sizeof(record.outcome) - 1);

    if (childId) {
        std::strncpy(record.childId, childId, sizeof(record.childId) - 1);
        record.childId[sizeof(record.childId) - 1] = '\0';
    }
    if (nfcUid) {
        std::strncpy(record.nfcUid, nfcUid, sizeof(record.nfcUid) - 1);
        record.nfcUid[sizeof(record.nfcUid) - 1] = '\0';
    }

    // Save state to NVS AFTER audiovisual feedback — kids feel the tap first.
    // CHORE_SUCCESS / LEVEL_UP already append a spoken STOCK_CHEER phrase in the
    // audio adapter (chime → "Good job!" / …) so celebration always has a voice.
    if (m_audio && showCelebration && !m_quietTimeActive) {
        if (leveledUp) {
            m_audio->playCue(hal::AudioCue::LEVEL_UP);
        } else {
            m_audio->playCue(hal::AudioCue::CHORE_SUCCESS);
        }
    }

    if (showCelebration) {
        enqueueUi(UiCommand::celebration(habit.name, habit.basePoints, heroStageForCelebration,
                                         congratsLine));
    }

    if (m_storage) {
        m_storage->saveHeroProfile(m_hero);
        // When publishCloud is false (active-quest NFC path), publishQuestOutcome owns
        // the durable outbox row — skip appending a duplicate habit-only record.
        if (publishCloud) {
            m_storage->appendTaskRecord(record);
        }
    }

    // Cloud ingest: publish if online; stay unsynced until QUEST_OUTCOME_ACK.
    if (publishCloud) {
        tryPublishOutcomeRecord(record);
    }

    return true;
}

void TappyHeroesCoordinator::handleAuditRevocation(uint32_t recordId, uint32_t pointsToDeduct) {
    (void)recordId;
    // Silent nocturnal point deduction against AppState kid economy (not HeroProfile coins).
    char focused[domain::kMaxChildIdLen]{};
    m_appState.getFocusedChildId(focused, sizeof(focused));
    if (focused[0] && pointsToDeduct > 0) {
        domain::ChildProfile child = domain::ChildProfile::makeEmpty();
        if (m_appState.getChildById(focused, child)) {
            const uint32_t next =
                (child.currentPoints > pointsToDeduct) ? (child.currentPoints - pointsToDeduct) : 0u;
            m_appState.setChildCurrentPoints(focused, next);
            saveHouseholdSnapshotToStorage();
        }
    }
    domain::PointLedger::revokeXp(m_hero, pointsToDeduct);
    if (m_storage) {
        m_storage->saveHeroProfile(m_hero);
    }

    // Refresh household board (combined home) — never push Nest/Standby.
    if (m_bandSessionActive) {
        m_appState.setUiScreen(UiScreen::BootLoading);
        enqueueLoadingReadyPrompt();
    }
}


bool TappyHeroesCoordinator::handleBandRegistrySyncJson(const char* json) {
    if (!json) return false;
    TH_LOGLN("[Coordinator] Processing BAND_REGISTRY_SYNC JSON payload...");

    uint32_t incomingLockEpoch = 0;
    if (!acceptIncomingLockEpoch(json, incomingLockEpoch)) {
        publishDesiredStateSyncAck(json, "BAND_REGISTRY_SYNC_ACK", false, "stale_lock_epoch");
        return true;
    }

    bool applied = false;
    uint32_t incomingVersion = 0;
    if (!acceptIncomingConfigVersion(json, applied, incomingVersion)) {
        TH_LOGF("[Coordinator] Ignoring stale BAND_REGISTRY_SYNC (incoming=%u applied=%u)\n",
                      static_cast<unsigned>(incomingVersion),
                      static_cast<unsigned>(m_appState.appliedConfigVersion()));
        publishDesiredStateSyncAck(json, "BAND_REGISTRY_SYNC_ACK", false, "stale_version");
        return true;
    }

    if (m_bandRegistry.parseSyncPayloadJson(json)) {
        TH_LOGF("[Coordinator] Band Registry synchronized: %u active Quest Bands\n",
                      static_cast<unsigned>(m_bandRegistry.getBandCount()));
        saveBandRegistryToStorage();
        if (applied) {
            saveConfigVersionToStorage();
        }
        maybePublishBandRegistrySyncAck(json);
        // Refresh Loading copy after empty→assigned (or still-empty) registry sync.
        if (!m_bandSessionActive && m_appState.uiScreen() == UiScreen::BootLoading) {
            enqueueLoadingReadyPrompt();
        }
        return true;
    }
    return false;
}


bool TappyHeroesCoordinator::handleBandAssignedJson(const char* json) {
    if (!json) return false;
    TH_LOGF("[Coordinator] Processing incoming band_assigned MQTT payload: %s\n", json);

    char uid[32] = {0};
    // Must fit UUID (36) — QuestBandEntry::childId[40] / domain::kMaxChildIdLen.
    char childId[domain::kMaxChildIdLen] = {0};
    char nickname[32] = {0};
    char color[24] = "dragon_crimson";

    auto extractField = [](const char* src, const char* key, char* dest, size_t destSize) {
        const char* p = std::strstr(src, key);
        if (!p) return false;
        const char* colon = std::strchr(p, ':');
        if (!colon) return false;
        const char* openQuote = std::strchr(colon, '\"');
        if (!openQuote) return false;
        const char* closeQuote = std::strchr(openQuote + 1, '\"');
        if (!closeQuote) return false;
        size_t len = closeQuote - (openQuote + 1);
        if (len >= destSize) len = destSize - 1;
        std::memcpy(dest, openQuote + 1, len);
        dest[len] = '\0';
        return true;
    };

    if (!extractField(json, "\"uid\"", uid, sizeof(uid))) {
        TH_LOGLN("[Coordinator] band_assigned payload missing uid");
        return false;
    }
    extractField(json, "\"child_id\"", childId, sizeof(childId));
    extractField(json, "\"nickname\"", nickname, sizeof(nickname));
    extractField(json, "\"color\"", color, sizeof(color));

    TH_LOGF("[Coordinator] Successfully assigned Quest Band: UID=%s, Child=%s, Nickname=%s, Color=%s\n",
                  uid, childId, nickname, color);

    m_bandRegistry.registerOrUpdateBand(uid, childId, nickname, color, true);
    saveBandRegistryToStorage();

    if (nickname[0] != '\0') {
        // Cache display name for the eventual NFC tap; do not navigate yet.
        std::strncpy(m_hero.name, nickname, sizeof(m_hero.name) - 1);
        m_hero.name[sizeof(m_hero.name) - 1] = '\0';
        if (m_storage) {
            m_storage->saveHeroProfile(m_hero);
        }
    }

    if (m_audio && !m_quietTimeActive) {
        m_audio->playCue(hal::AudioCue::LEVEL_UP);
    }
    // Stay on Loading until the child physically taps the Quest Band.
    m_appState.setUiScreen(UiScreen::BootLoading);
    UiCommand opened = UiCommand::make(UiCommandType::BootGateOpened);
    std::strncpy(opened.textA, "Tap Quest Band to finish!", sizeof(opened.textA) - 1);
    enqueueUi(opened);
    TH_LOGLN("[Coordinator] band_assigned - Loading until Quest Band tap");

    return true;
}

bool TappyHeroesCoordinator::handlePointsReconcileJson(const char* json) {
    if (!json) return false;
    TH_LOGLN("[Coordinator] Processing AUDIT_RECONCILIATION JSON payload...");

    uint32_t incomingLockEpoch = 0;
    if (!acceptIncomingLockEpoch(json, incomingLockEpoch)) {
        return true;
    }

    // Kid economy SOT: apply authoritative balance to AppState (by child_id when present).
    char childId[domain::kMaxChildIdLen]{};
    extractJsonStringField(json, "child_id", childId, sizeof(childId));

    const char* authBalKey = std::strstr(json, "\"authoritative_child_balance\"");
    if (authBalKey) {
        const char* colon = std::strchr(authBalKey, ':');
        if (colon) {
            uint32_t authBalance = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
            uint32_t cycleIdx = 1;
            const char* cycleKey = std::strstr(json, "\"cycle_index\"");
            if (cycleKey) {
                const char* cColon = std::strchr(cycleKey, ':');
                if (cColon) cycleIdx = static_cast<uint32_t>(std::strtoul(cColon + 1, nullptr, 10));
            }
            const uint32_t normalized =
                domain::PointLedger::normalizeChildEconomyPoints(authBalance);
            TH_LOGF("[Coordinator] Authoritative kid balance: %u pts (cycle %u) child=%s\n",
                          static_cast<unsigned>(normalized),
                          static_cast<unsigned>(cycleIdx),
                          childId[0] ? childId : "(focused)");

            bool applied = false;
            if (childId[0]) {
                applied = m_appState.setChildCurrentPoints(childId, normalized);
            }
            if (!applied) {
                char focused[domain::kMaxChildIdLen]{};
                m_appState.getFocusedChildId(focused, sizeof(focused));
                if (focused[0]) {
                    applied = m_appState.setChildCurrentPoints(focused, normalized);
                }
            }
            if (applied) {
                saveHouseholdSnapshotToStorage();
            }
            // Keep deprecated hero.totalPoints mirrored for NVS/CLI only — not for glass coins.
            domain::PointLedger::setAuthoritativeBalance(m_hero, normalized, cycleIdx);
        }
    }

    if (m_storage) {
        m_storage->saveHeroProfile(m_hero);
    }
    // Refresh household board from AppState (quest points stay parent-only).
    if (m_bandSessionActive) {
        m_appState.setUiScreen(UiScreen::BootLoading);
        enqueueLoadingReadyPrompt();
    }

    return true;
}

bool TappyHeroesCoordinator::applyPhoneWallClockFromJson(const char* json) {
    if (!json) return false;
    bool applied = false;
    uint32_t utcFromPhone = 0;

    // Optional tz_offset_minutes (minutes east of UTC) for quests / fallback clock.
    const char* tzKey = std::strstr(json, "\"tz_offset_minutes\"");
    if (tzKey) {
        const char* colon = std::strchr(tzKey, ':');
        if (colon) {
            int32_t tz = static_cast<int32_t>(std::strtol(colon + 1, nullptr, 10));
            if (tz < -14 * 60) tz = -14 * 60;
            if (tz > 14 * 60) tz = 14 * 60;
            m_appState.setHouseholdTzOffsetMinutes(static_cast<int16_t>(tz));
            if (m_storage) {
                m_storage->saveHouseholdTzOffsetMinutes(static_cast<int16_t>(tz));
            }
            applied = true;
            TH_LOGF("[Coordinator] Household tz_offset_minutes=%d from phone\n",
                    static_cast<int>(tz));
        }
    }

    // Synchronize system clock if incoming payload has a valid epoch timestamp.
    const char* tsPtr = std::strstr(json, "\"timestamp\"");
    if (!tsPtr) {
        tsPtr = std::strstr(json, "\"ts\"");
    }
    if (tsPtr) {
        const char* colon = std::strchr(tsPtr, ':');
        if (colon) {
            uint32_t incomingTimestamp = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
            if (incomingTimestamp > 1700000000u) {
                utcFromPhone = incomingTimestamp;
#if defined(ARDUINO)
                // Paired phone is the authoritative wall-clock source; stop SNTP from
                // overwriting settimeofday with a divergent NTP epoch.
                esp_sntp_stop();
#endif
#if defined(ARDUINO) || defined(ESP_PLATFORM)
                time_t cur = 0;
                time(&cur);
                if (cur < 1700000000 ||
                    std::abs(static_cast<long>(cur) - static_cast<long>(incomingTimestamp)) > 2) {
                    struct timeval tv = {static_cast<time_t>(incomingTimestamp), 0};
                    settimeofday(&tv, nullptr);
                    TH_LOGF("[Coordinator] Synchronized system time from PWA: %u UTC\n",
                            incomingTimestamp);
                }
#endif
                // Pair can land before SNTP — open boot gate clock with phone wall time.
                m_appState.setNtpReady(true);
                applied = true;
            }
        }
    }

    // phone_local_epoch: civil local encoded as unix-like — glass shows HH:MM with tz=0.
    // Prefer this over utc+tz so Free-time / day-1 clocks match the phone without NTP races.
    bool gotLocalEpoch = false;
    uint32_t localEpoch = 0;
    const char* localKey = std::strstr(json, "\"phone_local_epoch\"");
    if (localKey) {
        const char* colon = std::strchr(localKey, ':');
        if (colon) {
            localEpoch = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
            if (localEpoch > 1700000000u) {
                gotLocalEpoch = true;
            }
        }
    }

    // If UTC timestamp was missing in payload, synthesize it from phone_local_epoch and tz offset
    if (utcFromPhone == 0 && gotLocalEpoch && m_appState.hasHouseholdTzOffset()) {
        const int64_t synthesizedUtc = static_cast<int64_t>(localEpoch) -
                                       static_cast<int64_t>(m_appState.householdTzOffsetMinutes()) * 60;
        if (synthesizedUtc > 1700000000LL) {
            utcFromPhone = static_cast<uint32_t>(synthesizedUtc);
#if defined(ARDUINO)
            esp_sntp_stop();
#endif
#if defined(ARDUINO) || defined(ESP_PLATFORM)
            time_t cur = 0;
            time(&cur);
            if (cur < 1700000000 ||
                std::abs(static_cast<long>(cur) - static_cast<long>(utcFromPhone)) > 2) {
                struct timeval tv = {static_cast<time_t>(utcFromPhone), 0};
                settimeofday(&tv, nullptr);
                TH_LOGF("[Coordinator] Synchronized system time from phone_local_epoch: %u UTC\n",
                        utcFromPhone);
            }
#endif
            m_appState.setNtpReady(true);
            applied = true;
        }
    }

    if (gotLocalEpoch) {
        const uint32_t utcRef =
            utcFromPhone > 0
                ? utcFromPhone
                : (m_cloud ? m_cloud->getCurrentEpoch() : localEpoch);
        m_appState.setPhoneLocalClock(localEpoch, utcRef);
        applied = true;
        TH_LOGF("[Coordinator] phone_local_epoch=%u (utc_ref=%u) for glass clock\n",
                static_cast<unsigned>(localEpoch), static_cast<unsigned>(utcRef));
    } else if (utcFromPhone > 1700000000u && m_appState.hasHouseholdTzOffset()) {
        const int64_t computed =
            static_cast<int64_t>(utcFromPhone) +
            static_cast<int64_t>(m_appState.householdTzOffsetMinutes()) * 60;
        if (computed > 1700000000LL) {
            const uint32_t synLocalEpoch = static_cast<uint32_t>(computed);
            m_appState.setPhoneLocalClock(synLocalEpoch, utcFromPhone);
            applied = true;
            TH_LOGF("[Coordinator] Synthesized phone_local_epoch=%u (utc=%u tz=%d) for glass clock\n",
                    static_cast<unsigned>(synLocalEpoch), static_cast<unsigned>(utcFromPhone),
                    static_cast<int>(m_appState.householdTzOffsetMinutes()));
        }
    }

    if (applied) {
        if (m_display) {
            const uint32_t utcNow =
                utcFromPhone > 0 ? utcFromPhone : (m_cloud ? m_cloud->getCurrentEpoch() : 0);
            const int16_t tz =
                m_appState.hasHouseholdTzOffset() ? m_appState.householdTzOffsetMinutes() : 0;
            if (utcNow > 1700000000u) {
                m_display->setLoadingTimingUtc(utcNow);
            }
            if (m_appState.hasPhoneLocalClock()) {
                m_display->setLoadingClock(m_appState.phoneLocalClockNow(utcNow), 0);
            } else if (utcNow > 1700000000u) {
                m_display->setLoadingClock(utcNow, tz);
            }
        }
        if (!m_bandSessionActive) {
            const UiScreen screen = m_appState.uiScreen();
            if (screen == UiScreen::BootLoading || screen == UiScreen::Idle) {
                enqueueLoadingReadyPrompt();
            }
        }
    }
    return applied;
}

void TappyHeroesCoordinator::onTimeSynced(uint32_t currentEpoch) {
    if (currentEpoch == 0 && m_cloud) {
        currentEpoch = m_cloud->getCurrentEpoch();
    }
    if (currentEpoch == 0) return;
    TH_LOGF("[Coordinator] Clock synchronized (%u UTC) — updating household UI\n",
            static_cast<unsigned>(currentEpoch));
    m_appState.setNtpReady(true);
    if (!m_bandSessionActive) {
        const UiScreen screen = m_appState.uiScreen();
        if (screen == UiScreen::BootLoading || screen == UiScreen::Idle) {
            enqueueLoadingReadyPrompt();
        }
    }
}

bool TappyHeroesCoordinator::handleHouseholdStateSyncJson(const char* json) {
    if (!json) return false;
    TH_LOGLN("[Coordinator] Applying HOUSEHOLD_STATE_SYNC into AppState...");

    applyPhoneWallClockFromJson(json);
    updateSeatDisplayNameFromJson(json);

    uint32_t incomingLockEpoch = 0;
    if (!acceptIncomingLockEpoch(json, incomingLockEpoch)) {
        publishDesiredStateSyncAck(json, "HOUSEHOLD_STATE_SYNC_ACK", false, "stale_lock_epoch");
        return true;
    }

    bool applied = false;
    uint32_t incomingVersion = 0;
    if (!acceptIncomingConfigVersion(json, applied, incomingVersion)) {
        TH_LOGF("[Coordinator] Ignoring stale HOUSEHOLD_STATE_SYNC (incoming=%u applied=%u)\n",
                      static_cast<unsigned>(incomingVersion),
                      static_cast<unsigned>(m_appState.appliedConfigVersion()));
        publishDesiredStateSyncAck(json, "HOUSEHOLD_STATE_SYNC_ACK", false, "stale_version");
        // Still clear interim pair/reclaim "getting quests..." copy on Loading.
        if (!m_bandSessionActive && m_appState.uiScreen() == UiScreen::BootLoading) {
            enqueueLoadingReadyPrompt();
        }
        return true;
    }

    if (!m_appState.applyHouseholdStateSyncJson(json)) {
        TH_LOGLN("[Coordinator] HOUSEHOLD_STATE_SYNC parse failed");
        return false;
    }
    m_liveHouseholdSyncThisBoot = true;
    // Persist per-quest CDN URLs so reboot / missed audio/prompt still plays the note.
    cacheVoiceCdnUrlsFromHouseholdSync(json);
    // Evolution URLs → RAM side-cache (pixels fetched later; quest gameplay never waits).
    cacheEvolutionFromHouseholdSync(json);
    queueWarmPetPlates();
    saveHouseholdSnapshotToStorage();

    // Phase 2 HFMP: optional sections.bands in the same desired message (same rev).
    if (std::strstr(json, "\"sections\"") &&
        m_bandRegistry.parseSyncPayloadJson(json, /*requireBandRegistryAction=*/false)) {
        TH_LOGF("[Coordinator] Unified desired applied sections.bands: %u active Quest Bands\n",
                      static_cast<unsigned>(m_bandRegistry.getBandCount()));
        saveBandRegistryToStorage();
    }

    if (applied) {
        saveConfigVersionToStorage();
    }

    // Banished party when combo-quest boss flips to defeated via PWA sync.
    {
        const auto boss = m_appState.weekendBoss();
        if (boss.active && boss.defeated && !m_lastBossDefeatedShown) {
            m_lastBossDefeatedShown = true;
            if (m_display) {
                m_display->showBossBanishedScreen("Team win");
            }
        } else if (!boss.defeated) {
            m_lastBossDefeatedShown = false;
        }
    }

    const size_t childCount = m_appState.childCount();
    TH_LOGF("[Coordinator] HOUSEHOLD_STATE_SYNC applied: %u child(ren)\n",
                  static_cast<unsigned>(childCount));

    // Drop tag→child mappings for profiles that are no longer in the household snapshot.
    // Without this, deleting a child in the PWA left the NFC tag bound in hub RAM/NVS.
    const size_t pruned = m_bandRegistry.pruneOrphanChildBands(
        [this](const char* childId) { return m_appState.hasChildId(childId); });
    bool bandsUpdated = pruned > 0;
    if (pruned > 0) {
        TH_LOGF("[Coordinator] Pruned %u orphan Quest Band binding(s) after child sync\n",
                      static_cast<unsigned>(pruned));
    }

    for (size_t i = 0; i < childCount; ++i) {
        char idBuf[domain::kMaxChildIdLen]{};
        char nameBuf[domain::kMaxChildNameLen]{};
        uint8_t qCount = 0;
        uint32_t pts = 0;
        if (!m_appState.copyChildSummaryAt(i, idBuf, sizeof(idBuf), nameBuf, sizeof(nameBuf),
                                          &qCount, &pts)) {
            continue;
        }
        TH_LOGF("[Coordinator]   child[%u]=%s name=%s quests=%u pts=%u\n",
                      static_cast<unsigned>(i), idBuf, nameBuf,
                      static_cast<unsigned>(qCount), static_cast<unsigned>(pts));
    }

    // Bind quest_band_uid from child JSON into the local band registry (quests may be empty).
    // ChildProfile ~3KB — one heap scratch for the whole pass (never on loopTask stack).
    {
        auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
        if (child) {
            for (size_t i = 0; i < childCount; ++i) {
                if (!m_appState.getChildByIndex(i, *child) || child->questBandUid[0] == '\0') {
                    continue;
                }
                if (m_bandRegistry.registerOrUpdateBand(
                        child->questBandUid, child->childId,
                        child->name[0] ? child->name : "Hero", "dragon_crimson", true)) {
                    bandsUpdated = true;
                    TH_LOGF("[Coordinator]   bound Quest Band %s -> %s\n",
                                  child->questBandUid, child->childId);
                }
            }
            std::free(child);
        }
    }
    if (bandsUpdated) {
        saveBandRegistryToStorage();
    }

    // Confirm to the companion app when Add Child (or any expect_ack sync) is waiting.
    maybePublishHouseholdStateSyncAck(json);

    const UiScreen priorScreen = m_appState.uiScreen();
    const uint32_t epoch = m_cloud ? m_cloud->getCurrentEpoch() : 0;

    // Executing dismiss must run even if the boot gate is momentarily closed —
    // settled one-shot omit must not leave the Power Ring hung until timeout.
    if (priorScreen == UiScreen::QuestActive) {
        // Keep Executing unless: (1) no remaining incomplete assignee on the wire,
        // (2) solo quest completed, or (3) shared cohort fully done.
        // I4: if glass child's copy vanished but a sibling still has the cohort quest,
        // re-anchor — never dismiss the second kid's window.
        ActiveQuestRef active = m_appState.activeQuest();
        // Timeout already cleared slots but left QuestActive briefly (miss overlay).
        // Do not auto-wake during that window — board is under the miss toast.
        if (!active.active) {
            if (m_missOverlayPending) {
                TH_LOGLN("[Coordinator] Sync applied - miss overlay pending; skip auto-wake");
                return true;
            }
            TH_LOGLN("[Coordinator] Sync applied - zombie QuestActive; returning to household board");
            advanceAfterQuestWindow(nullptr, epoch);
            return true;
        }
        if (active.active) {
            QuestView view{};
            const bool glassHasQuest =
                m_appState.copyQuestView(active.childId, active.questId, view);
            char lastChild[domain::kMaxChildIdLen]{};
            std::strncpy(lastChild, active.childId, sizeof(lastChild) - 1);

            if (!glassHasQuest) {
                refreshActiveQuestExecutingUi(epoch);
                {
                    ActiveQuestRef after = m_appState.activeQuest();
                    QuestView reanchored{};
                    if (after.active &&
                        m_appState.copyQuestView(after.childId, after.questId, reanchored)) {
                        TH_LOGF("[Coordinator] Sync applied - glass quest omitted; "
                                "re-anchored Executing to %s\n", after.childId);
                        return true;
                    }
                }
                TH_LOGLN("[Coordinator] Sync applied - glass child's quest withdrawn; "
                         "dismissing Executing (no remaining cohort member)");
                m_appState.clearActiveQuest();
                if (tryActivateDueQuestsAfterSync(epoch)) return true;
                advanceAfterQuestWindow(lastChild, epoch);
                return true;
            }

            if (active.cohortStartTime != 0 &&
                m_appState.cohortIncompleteCount(active.questId, active.cohortStartTime) == 0) {
                TH_LOGLN("[Coordinator] Sync applied - active cohort complete; dismissing Executing");
                m_appState.clearActiveQuest();
                if (tryActivateDueQuestsAfterSync(epoch)) return true;
                advanceAfterQuestWindow(lastChild, epoch);
                return true;
            }

            if (active.cohortStartTime == 0 && view.isCompleted) {
                TH_LOGLN("[Coordinator] Sync applied - active quest completed; dismissing Executing");
                m_appState.clearActiveQuest();
                if (tryActivateDueQuestsAfterSync(epoch)) return true;
                advanceAfterQuestWindow(lastChild, epoch);
                return true;
            }
        }
        TH_LOGLN("[Coordinator] Sync applied - Quest Active unchanged");
        // New unrelated dues from this sync can still fill free panes.
        tryActivateDueQuestsAfterSync(epoch);
        return true;
    }

    if (!m_appState.isBootGateOpen()) {
        postBootStatusUi(true);
        return true;
    }

    // Sync must never open Standby/Dashboard by itself — only a Quest Band NFC tap does.
    // Due-quest alarms may leave Loading for Quest Executing, but sync alone stays asleep.
    // Guard with m_bandSessionActive: Standby inactivity returns the glass to Loading while
    // AppState can still look Idle+focused — without this flag, sync would "revive" Standby.
    char focused[domain::kMaxChildIdLen]{};
    m_appState.getFocusedChildId(focused, sizeof(focused));

    if (m_bandSessionActive && priorScreen == UiScreen::Dashboard) {
        // Nest Home v2: Dashboard demoted — land on Nest Home instead.
        if (focused[0] && enqueueStandbyForChildId(focused, epoch)) {
            TH_LOGLN("[Coordinator] Sync refreshed Nest Home (was Dashboard)");
        } else {
            TH_LOGLN("[Coordinator] Sync applied - Nest unchanged (no focused child)");
        }
        return true;
    }

    if (m_bandSessionActive && priorScreen == UiScreen::Idle && focused[0] != '\0') {
        // Keep Standby on screen, re-bind quest rows and active pet from the fresh AppState.
        auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
        if (child && m_appState.getChildById(focused, *child)) {
            prepareDashboardForChild(*child, epoch);
            applyHeroTypeForChild(*child);
            TH_LOGF("[Coordinator] Sync applied - Standby active, refreshed quest rows and pet for %s\n",
                          focused);
        } else {
            TH_LOGLN("[Coordinator] Sync applied - Standby session active, UI unchanged");
        }
        std::free(child);
        return true;
    }

    // Collection is a deliberate kid browse — sync must not yank them back to Loading
    // (that also made Back feel broken when a refresh raced the transition), but due-quest
    // alarms must still interrupt Collection into Executing (see COL-05).
    if (priorScreen == UiScreen::Collection) {
        if (tryActivateDueQuestsAfterSync(epoch)) return true;
        if (focused[0]) {
            enqueueUi(UiCommand::collection(focused));
            TH_LOGF("[Coordinator] Sync applied - Collection refreshed for %s\n", focused);
        } else {
            TH_LOGLN("[Coordinator] Sync applied - Collection unchanged (no focused child)");
        }
        return true;
    }

    // BootLoading / Idle-without-band-session / stale Idle after hibernate: stay on Loading.
    // Preserve m_alarmWakeActive across this path so a concurrent due-scheduler arm is not
    // cleared before activateQuest runs (sync drain vs t_quest_sched race).
    enterAsleepSession(/*clearAlarmWake=*/false);
    enqueueLoadingReadyPrompt();
    refreshLoadingHouseholdBoardUi(epoch);
    if (m_appState.childCount() == 0) {
        TH_LOGLN("[Coordinator] Sync applied - Loading (no children yet; add a child in the app)");
    } else if (m_bandRegistry.getBandCount() == 0) {
        TH_LOGLN("[Coordinator] Sync applied - Loading (no Quest Band assigned yet)");
    } else {
        TH_LOGLN("[Coordinator] Sync applied - Loading until Quest Band tap or due quest");
    }
    // If a due quest is already live, arm auto-wake now so sync cannot strand the glass
    // on Loading until the next scheduler tick.
    tryActivateDueQuestsAfterSync(epoch);
    return true;
}


void TappyHeroesCoordinator::maybePublishHouseholdStateSyncAck(const char* json) {
    publishDesiredStateSyncAck(json, "HOUSEHOLD_STATE_SYNC_ACK", true, nullptr);
}

void TappyHeroesCoordinator::publishDesiredStateSyncAck(const char* json, const char* action,
                                                        bool ok, const char* reason) {
    if (!json || !action || !m_cloud || !m_cloud->isConnected()) return;
    if (!jsonExpectsAckTrue(json)) return;

    char requestId[48] = {0};
    if (!hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField)) return;

    const uint32_t applied = m_appState.appliedConfigVersion();
    char payload[hfmp::kPayloadCap];
    if (hfmp::formatDesiredAckWithEpoch(payload, sizeof(payload), action, requestId,
                                        m_cloud->getHubId(), m_cloud->getHouseholdId(),
                                        m_cloud->getCurrentEpoch(), applied, m_appliedLockEpoch,
                                        ok, reason) < 0) {
        return;
    }
    if (publishHfmpEvt(payload)) {
        TH_LOGF("[Coordinator] Published %s request_id=%s ok=%s applied=%u\n",
                      action, requestId, ok ? "true" : "false",
                      static_cast<unsigned>(applied));
    } else {
        TH_LOGF("[Coordinator] Failed to publish %s\n", action);
    }
}


void TappyHeroesCoordinator::tickQuestScheduler(uint32_t currentEpoch) {
    const uint32_t effectiveEpoch = currentEpoch != 0 ? currentEpoch : (m_cloud ? m_cloud->getCurrentEpoch() : 0);
    if (m_cloud && m_cloud->isTimeSynced() && !m_appState.isNtpReady()) {
        onTimeSynced(effectiveEpoch);
    }

    // Demote stale parent presence after 90s silence (marshaled onto Core 1 via UiCommandQueue).
    checkParentPresenceTimeout(effectiveEpoch);

    // Standby/Dashboard inactivity returns the glass to Loading — clear the band session
    // so a subsequent HOUSEHOLD_STATE_SYNC cannot revive Standby without a new NFC tap.
    if (m_display && m_display->consumeReturnedToLoading()) {
        enterAsleepSession(/*clearAlarmWake=*/true);
    }

    // Household name tap → Collection (archived adventure-art plates).
    // Check before consumeWokeFromEnergySaving so waking the glass via a kid-row tap
    // does not enqueue BootGateOpened and kick the kid back to Loading.
    {
        char collectionChild[domain::kMaxChildIdLen]{};
        if (m_display && m_display->consumeCollectionKidTap(collectionChild, sizeof(collectionChild))) {
            if (!collectionChild[0]) {
                m_appState.getFocusedChildId(collectionChild, sizeof(collectionChild));
            }
            if (collectionChild[0]) {
                (void)m_display->consumeWokeFromEnergySaving();
                m_appState.setFocusedChildId(collectionChild);
                enqueueUi(UiCommand::collection(collectionChild));
                TH_LOGF("[Coordinator] Opening Collection for child=%s\n", collectionChild);
                return;
            }
        }
    }

    // Backlight wake: rebind household "in N hours" from hub UTC — do not wait for phone.
    if (m_display && m_display->consumeWokeFromEnergySaving()) {
        const UiScreen screen = m_appState.uiScreen();
        if (screen != UiScreen::Collection && !m_display->isCollectionScreenActive() &&
            (screen == UiScreen::BootLoading || screen == UiScreen::Idle ||
             m_display->isLoadingScreenActive())) {
            TH_LOGLN("[Coordinator] Screen wake → refresh household remaining-time labels");
            enqueueLoadingReadyPrompt();
        }
    }

    // Standby "Ready now" tap / countdown — bypass Nest and open Executing for focused child.
    if (m_display && m_display->consumeStandbyReadyQuestTap() && m_bandSessionActive) {
        char focused[domain::kMaxChildIdLen]{};
        m_appState.getFocusedChildId(focused, sizeof(focused));
        if (focused[0] && tryActivateDueQuestForChildWithGrace(focused, currentEpoch)) {
            TH_LOGF("[Coordinator] Standby Ready → Executing for %s\n", focused);
            return;
        }
    }

    // Grown-up Forget phone (app deleted / deadlock escape) — defer to Core 1 update()
    // so Core 0 (t_quest_sched) never calls LVGL display APIs concurrently with Core 1.
    if (m_display && m_display->consumeForgetPhoneConfirm()) {
        m_pendingGlassUnpairRequested.store(true);
        return;
    }

    // Dashboard-tap voice must run on Core 0 even before boot gate / overlays.
    drainPendingVoicePlay();
#if !defined(ARDUINO) || defined(TH_HUB_SIM)
    // On ESP32 hardware, update() on Core 1 owns evolution HTTPS prefetch/congrats so
    // Core 0 (t_quest_sched) never races pauseBrokerForHeavyHttps() with loopTask.
    drainPendingEvolutionCongrats();
    drainPendingEvolutionPrefetch();
#endif

    // Timeout must not depend on boot gate (gate can flap; Power Ring UI ticks locally).
    {
        bool timedOut = false;
        for (size_t slot = 0; slot < AppState::kMaxActiveQuests; ++slot) {
            ActiveQuestRef active{};
            if (!m_appState.activeQuestBySlot(slot, active)) continue;
            if (active.deadlineEpoch != 0 && currentEpoch >= active.deadlineEpoch) {
                timeoutActiveQuestAt(slot, currentEpoch);
                timedOut = true;
            }
        }
        if (timedOut) return;
    }

    if (!m_appState.isBootGateOpen()) {
        if (m_cloud && m_cloud->isTimeSynced()) {
            m_appState.setNtpReady(true);
        }
        if (m_cloud && m_cloud->isConnected()) {
            m_appState.setMqttReady(true);
        }
        if (m_cloud && m_cloud->isWifiConnected()) {
            m_appState.setWifiReady(true);
        }
        // Never touch LVGL here (runs on Core 0) — marshal status / sync request.
        postBootStatusUi(false);
#if !defined(ARDUINO) || defined(TH_HUB_SIM)
        requestHouseholdSyncFromApp();
#endif
        if (m_appState.isBootGateOpen()) {
            // Do not auto-open Dashboard from a cached band registry — wait for NFC tap.
            m_appState.setUiScreen(UiScreen::BootLoading);
            enqueueLoadingReadyPrompt();
            m_bootReadyPromptSent = true;
            TH_LOGLN("[Coordinator] Boot gate OPEN - Loading until Quest Band tap");
        }
        return;
    }

    // Gate already open at first tick (NVS quests + Wi-Fi set in main before scheduler):
    // still clear hardcoded "Getting your quests..." from main.cpp.
    if (!m_bootReadyPromptSent) {
        m_bootReadyPromptSent = true;
        if (!m_bandSessionActive && m_appState.uiScreen() == UiScreen::BootLoading) {
            enqueueLoadingReadyPrompt();
            TH_LOGLN("[Coordinator] Boot gate already open - refreshed Loading ready prompt");
        }
    }

    // Hold household return while "Time's up" is readable AND encourage audio finishes.
    if (m_missOverlayPending) {
        const bool minHoldDone = currentEpoch >= m_missOverlayUntilEpoch;
        const bool hardMax = m_missOverlayMaxEpoch != 0 && currentEpoch >= m_missOverlayMaxEpoch;
        const bool audioDone = !m_audio || !m_audio->isPlaying();
        if (minHoldDone && (audioDone || hardMax)) {
            if (hardMax && !audioDone) {
                TH_LOGLN("[Coordinator] Miss overlay hard-max — advancing while encourage still playing");
            }
            m_missOverlayPending = false;
            m_missOverlayUntilEpoch = 0;
            m_missOverlayMaxEpoch = 0;
            char childId[domain::kMaxChildIdLen]{};
            std::strncpy(childId, m_missAdvanceChildId, sizeof(childId) - 1);
            m_missAdvanceChildId[0] = '\0';
            advanceAfterQuestWindow(childId, currentEpoch);
        }
        return;
    }

    // Quiet time / automatic bedtime sleep mode update (10:00 PM - 6:00 AM)
    updateQuietTime(currentEpoch);

    // Parent voice notes: play once in the 3-minute window before startTime
    // (not on MQTT sync / audio/prompt, and not when Executing begins).
    maybePlayPreStartVoiceNotes(currentEpoch);

    // Fun ear-catching alert cue: play 1 minute before scheduled quest start.
    maybePlayPreStartQuestAlert(currentEpoch);

    // Active quest window — Core 0 owns deadline; Core 1 LVGL timer owns the Power Ring clock.
    // Do not enqueue ShowQuestActive every second (UiCommandQueue drops → frozen ring).
    {
        ActiveQuestRef active = m_appState.activeQuest();
        if (active.active) {
            const uint32_t remaining = (active.deadlineEpoch > currentEpoch)
                ? (active.deadlineEpoch - currentEpoch) : 0;
            m_lastCountdownSec = remaining;
            // Queue newly due unrelated quests, then promote into free panes (max 4).
            QuestScheduler::collectDueQuests(m_appState, currentEpoch, nullptr, nullptr);
            fillFreeActiveSlotsFromPending(currentEpoch);
            // If ShowQuestActive was dropped / board stole the glass, re-paint Doing —
            // otherwise kids stay stuck on household "Ready now - go!".
            const bool glassStuckOnBoard =
                (m_appState.uiScreen() != UiScreen::QuestActive) ||
                (m_display && m_display->isLoadingScreenActive());
            if (glassStuckOnBoard) {
                TH_LOGLN("[Coordinator] Active quest but board still up — re-open Executing");
                m_appState.setUiScreen(UiScreen::QuestActive);
                refreshActiveQuestExecutingUi(currentEpoch);
            }
            return;
        }
    }

    // Band session on Nest: auto-open Doing for the focused child's due quest (NTP grace).
    if (m_bandSessionActive && !m_appState.activeQuest().active) {
        char focused[domain::kMaxChildIdLen]{};
        m_appState.getFocusedChildId(focused, sizeof(focused));
        if (focused[0] && tryActivateDueQuestForChildWithGrace(focused, currentEpoch)) {
            return;
        }
    }

    DueQuestCandidate first{};
    bool hasFirst = false;
    QuestScheduler::collectDueQuests(m_appState, currentEpoch, &first, &hasFirst);
    if (hasFirst && !m_quietTimeActive) {
        // Due quest: wake glass into Doing so kids see the quest is live.
        // Completion still requires Quest Band NFC (no phantom completes).
        if (!m_bandSessionActive) {
            m_alarmWakeActive = true;
            TH_LOGF("[Coordinator] Due quest auto-wake: child=%s quest=%s\n",
                    first.childId, first.questId);
        }
        activateQuest(first.childId, first.questId, currentEpoch);
        fillFreeActiveSlotsFromPending(currentEpoch);
        return;
    }

    // Promote pending into free Executing slots (up to 4 unrelated dues on glass).
    if (!m_quietTimeActive && (m_bandSessionActive || m_alarmWakeActive || m_appState.activeQuestCount() > 0)) {
        fillFreeActiveSlotsFromPending(currentEpoch);
    }
}

void TappyHeroesCoordinator::showDashboardForChild(const domain::ChildProfile& child, uint32_t currentEpoch) {
    // Nest Home v2: never open the points Dashboard — bind chrome on Standby / Nest.
    if (!m_display) return;
    applyHeroTypeForChild(child);
    prepareDashboardForChild(child, currentEpoch);
    m_appState.setUiScreen(UiScreen::Dashboard); // legacy enum; glass shows Nest
    m_display->showCharacterStandby(m_hero);
}

void TappyHeroesCoordinator::applyHeroTypeForChild(const domain::ChildProfile& child) {
    if (!m_display) return;
    const uint8_t stage = domain::effectiveHeroStage(child.heroStage, child.currentPoints);
    m_display->applyStandbyHeroType(child.heroType, stage, child.activeItem);
    // Standby copy is "Hi, I am {name} Hero!" — use the child's name, not a default.
    if (child.name[0]) {
        std::strncpy(m_hero.name, child.name, sizeof(m_hero.name) - 1);
        m_hero.name[sizeof(m_hero.name) - 1] = '\0';
    }

    // Cute Pet Companion Gameplay: show the child's active pet from Pet Arena on Standby!
    bool boundActivePet = false;
    {
        const uint8_t* data = nullptr;
        size_t len = 0;
        if (peekActivePetPlate(child.childId, data, len)) {
            boundActivePet = m_display->bindEvolutionThimg1(data, len);
        }
    }

    if (!boundActivePet) {
        constexpr size_t kMaxPlates = 8;
        domain::EvolutionAssetStore::L1Plate plates[kMaxPlates]{};
        const size_t n = m_evolutionStore.listL1ForChild(child.childId, plates, kMaxPlates);
        for (size_t i = 0; i < n; ++i) {
            if (m_appState.isQuestCompletedOrInCollection(child.childId, plates[i].questId)) {
                if (m_display->bindEvolutionThimg1(plates[i].data, plates[i].len)) {
                    break;
                }
            }
        }
    }

    const auto boss = m_appState.weekendBoss();
    m_display->setWeekendBossHud(boss.active, boss.name, boss.hp, boss.hpMax, boss.comboActive,
                                 boss.episodeTitle, boss.defeated);
}

void TappyHeroesCoordinator::bindChildQuestUi(const domain::ChildProfile& child, uint32_t currentEpoch) {
    if (!m_display) return;

    uint8_t order[3] = {0, 0, 0};
    const uint8_t shown = domain::orderQuestsForDashboard(child.quests, child.questCount, order, 3);

    for (uint8_t i = 0; i < 3; ++i) {
        if (i < shown) {
            const domain::QuestInfo& q = child.quests[order[i]];
            char timing[40];
            domain::formatQuestTimingLabel(timing, sizeof(timing), currentEpoch, q.startTime);
            m_display->bindDashboardQuestRow(i, q.questName, timing, q.points, q.isCompleted);
        } else {
            m_display->bindDashboardQuestRow(i, "", "", 0, false);
        }
    }

    const bool pulseNext = (shown > 0) && !child.quests[order[0]].isCompleted &&
                           child.quests[order[0]].questName[0] != '\0';
    m_display->setDashboardNextQuestPulse(pulseNext);

    const domain::QuestInfo* next = domain::findNextQuest(child.quests, child.questCount);
    if (next) {
        m_display->bindStandbyNextQuest(next->questName, next->startTime, currentEpoch);
        // Progressive enhancement: show L1 when prefetched for this next quest.
        (void)tryBindEvolutionL1ForChild(child.childId, next->questId);
    } else {
        m_display->bindStandbyNextQuest("", 0, currentEpoch);
    }
}

void TappyHeroesCoordinator::prepareDashboardForChild(const domain::ChildProfile& child,
                                                    uint32_t currentEpoch) {
    if (!m_display) return;
    const uint32_t ptsLeft = domain::pointsToNextMilestone(child.currentPoints);
    m_display->prepareDashboardForChild(child.name, child.currentPoints, ptsLeft, child.nextRewardName);
    bindChildQuestUi(child, currentEpoch);
}

bool TappyHeroesCoordinator::tryActivateDueQuestForChild(const char* childId, uint32_t currentEpoch) {
    if (!childId || childId[0] == '\0' || currentEpoch == 0 || !m_bandSessionActive) return false;
    if (m_appState.activeQuest().active) return false;

    auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
    if (!child || !m_appState.getChildById(childId, *child)) {
        std::free(child);
        return false;
    }

    const domain::QuestInfo* best = nullptr;
    for (uint8_t qi = 0; qi < child->questCount; ++qi) {
        const domain::QuestInfo& q = child->quests[qi];
        if (q.isCompleted || q.startTime == 0 || q.startTime > currentEpoch) continue;
        if (m_appState.isTimedOutOccurrenceSuppressed(q.questId, q.startTime, currentEpoch)) {
            continue;
        }
        if (!best || q.startTime < best->startTime ||
            (q.startTime == best->startTime && std::strcmp(q.questId, best->questId) < 0)) {
            best = &q;
        }
    }
    if (!best) {
        std::free(child);
        return false;
    }

    char questId[domain::kMaxQuestIdLen]{};
    std::strncpy(questId, best->questId, sizeof(questId) - 1);
    std::free(child);
    activateQuest(childId, questId, currentEpoch);
    return m_appState.activeQuest().active &&
           std::strcmp(m_appState.activeQuest().childId, childId) == 0 &&
           std::strcmp(m_appState.activeQuest().questId, questId) == 0;
}

bool TappyHeroesCoordinator::tryActivateDueQuestForChildWithGrace(const char* childId,
                                                                  uint32_t currentEpoch) {
    // Standby Ready path already allowed +180s NTP lag — NFC due-bypass must match,
    // otherwise kids land on Nest "Ready now" and need a second glass tap for Doing.
    static constexpr uint32_t kDueActivateGraceSec = 180;
    if (tryActivateDueQuestForChild(childId, currentEpoch)) return true;
    if (currentEpoch == 0) return false;
    return tryActivateDueQuestForChild(childId, currentEpoch + kDueActivateGraceSec);
}

bool TappyHeroesCoordinator::enqueueStandbyForChildId(const char* childId, uint32_t currentEpoch) {
    if (!childId || childId[0] == '\0') return false;
    if (!m_appState.hasChildId(childId)) return false;

    m_bandSessionActive = true;
    m_alarmWakeActive = false;
    m_appState.setFocusedChildId(childId);
    m_pendingDashboardEpoch = currentEpoch;

    // Quest already due → one NFC opens Doing (no Nest hop).
    if (tryActivateDueQuestForChildWithGrace(childId, currentEpoch)) {
        m_lastSessionWakeMs = 0;
        TH_LOGF("[Coordinator] Due quest ready - bypassing Nest/Loading for %s\n", childId);
        return true;
    }
    m_lastSessionWakeMs = millis();

    // Nothing due: stay on household board (Nest/Standby is folded into Loading).
    // Glass tap never opens an individual hero screen.
    char childName[domain::kMaxChildNameLen]{};
    char heroType[domain::kMaxHeroTypeLen]{};
    if (m_appState.copyChildStandbyFields(childId, childName, sizeof(childName),
                                          heroType, sizeof(heroType))) {
        if (childName[0]) {
            std::strncpy(m_hero.name, childName, sizeof(m_hero.name) - 1);
            m_hero.name[sizeof(m_hero.name) - 1] = '\0';
        }
        TH_LOGF("[Coordinator] Household board focus child=%s hero_type='%s' (no Nest hop)\n",
                childId, heroType[0] ? heroType : "(none)");
    }
    m_appState.setUiScreen(UiScreen::BootLoading);
    enqueueLoadingReadyPrompt();
    return true;
}

bool TappyHeroesCoordinator::enqueueDashboardForChildId(const char* childId, uint32_t currentEpoch) {
    // Nest Home v2: legacy Dashboard entry points land on Nest Home.
    return enqueueStandbyForChildId(childId, currentEpoch);
}

bool TappyHeroesCoordinator::enqueueDashboardForRegisteredBand(uint32_t currentEpoch) {
    const size_t bandCount = m_bandRegistry.getBandCount();
    for (size_t i = 0; i < bandCount; ++i) {
        const domain::QuestBandEntry* band = m_bandRegistry.getBandByIndex(i);
        if (!band || !band->isActive || band->childId[0] == '\0') continue;
        if (enqueueDashboardForChildId(band->childId, currentEpoch)) {
            TH_LOGF("[Coordinator] Nest focus via band->child %s (%s)\n",
                          band->childId, band->localNickname);
            return true;
        }
    }
    return false;
}

void TappyHeroesCoordinator::rememberVoiceCdnUrl(const char* voiceNoteId, const char* cdnUrl) {
    if (!cdnUrl || !cdnUrl[0]) return;
    if (std::strncmp(cdnUrl, "http://", 7) != 0 && std::strncmp(cdnUrl, "https://", 8) != 0) {
        return;
    }
    // Reject data: / oversized
    if (std::strstr(cdnUrl, "data:")) return;

    // Update existing slot or shift in at front.
    int found = -1;
    if (voiceNoteId && voiceNoteId[0]) {
        for (size_t i = 0; i < kVoiceCdnCacheSlots; ++i) {
            if (std::strcmp(m_voiceCdnCache[i].noteId, voiceNoteId) == 0) {
                found = static_cast<int>(i);
                break;
            }
        }
    }
    if (found > 0) {
        VoiceCdnEntry move = m_voiceCdnCache[found];
        for (int i = found; i > 0; --i) {
            m_voiceCdnCache[i] = m_voiceCdnCache[i - 1];
        }
        m_voiceCdnCache[0] = move;
    } else if (found < 0) {
        for (size_t i = kVoiceCdnCacheSlots - 1; i > 0; --i) {
            m_voiceCdnCache[i] = m_voiceCdnCache[i - 1];
        }
        m_voiceCdnCache[0] = VoiceCdnEntry{};
        if (voiceNoteId && voiceNoteId[0]) {
            std::strncpy(m_voiceCdnCache[0].noteId, voiceNoteId, sizeof(m_voiceCdnCache[0].noteId) - 1);
        }
    }
    std::strncpy(m_voiceCdnCache[0].url, cdnUrl, sizeof(m_voiceCdnCache[0].url) - 1);
    m_voiceCdnCache[0].url[sizeof(m_voiceCdnCache[0].url) - 1] = '\0';

    std::strncpy(m_lastVoiceCdnUrl, cdnUrl, sizeof(m_lastVoiceCdnUrl) - 1);
    m_lastVoiceCdnUrl[sizeof(m_lastVoiceCdnUrl) - 1] = '\0';
    if (voiceNoteId && voiceNoteId[0]) {
        std::strncpy(m_lastVoiceNoteId, voiceNoteId, sizeof(m_lastVoiceNoteId) - 1);
        m_lastVoiceNoteId[sizeof(m_lastVoiceNoteId) - 1] = '\0';
    }
}

bool TappyHeroesCoordinator::lookupVoiceCdnUrl(const char* voiceNoteId, char* outUrl,
                                               size_t outLen) const {
    if (!outUrl || outLen == 0) return false;
    outUrl[0] = '\0';
    if (voiceNoteId && voiceNoteId[0]) {
        for (size_t i = 0; i < kVoiceCdnCacheSlots; ++i) {
            if (m_voiceCdnCache[i].noteId[0] &&
                std::strcmp(m_voiceCdnCache[i].noteId, voiceNoteId) == 0 &&
                m_voiceCdnCache[i].url[0]) {
                std::strncpy(outUrl, m_voiceCdnCache[i].url, outLen - 1);
                outUrl[outLen - 1] = '\0';
                return true;
            }
        }
    }
    // Fallback: newest cached URL when id unknown / empty.
    if (m_voiceCdnCache[0].url[0]) {
        std::strncpy(outUrl, m_voiceCdnCache[0].url, outLen - 1);
        outUrl[outLen - 1] = '\0';
        return true;
    }
    if (m_lastVoiceCdnUrl[0]) {
        std::strncpy(outUrl, m_lastVoiceCdnUrl, outLen - 1);
        outUrl[outLen - 1] = '\0';
        return true;
    }
    return false;
}

void TappyHeroesCoordinator::cacheEvolutionFromHouseholdSync(const char* json) {
    if (!json) return;

    // EvolutionAssetEntry ~800B × 16 ≈ 12.8KB — never on Arduino loopTask (stack canary).
    static_assert(sizeof(domain::EvolutionAssetEntry) * domain::kMaxEvolutionAssetSlots > 4096,
                  "Evolution parse buffer must stay on the heap");
    auto* parsed = static_cast<domain::EvolutionAssetEntry*>(
        std::malloc(sizeof(domain::EvolutionAssetEntry) * domain::kMaxEvolutionAssetSlots));
    if (!parsed) {
        TH_LOGLN("[Evolution] OOM allocating asset parse buffer — skip URL cache");
        return;
    }
    std::memset(parsed, 0,
                sizeof(domain::EvolutionAssetEntry) * domain::kMaxEvolutionAssetSlots);
    const size_t n =
        AppState::parseEvolutionAssetsFromSyncJson(json, parsed, domain::kMaxEvolutionAssetSlots);

    // Snapshot prior local states so a re-sync does not thrash HTTPS (Failed→Pending forever).
    // Heap only — 16×EvolutionAssetEntry ≈ 12KB must not sit on loopTask stack.
    auto* prior = static_cast<domain::EvolutionAssetEntry*>(
        std::malloc(sizeof(domain::EvolutionAssetEntry) * domain::kMaxEvolutionAssetSlots));
    size_t priorCount = 0;
    if (prior) {
        priorCount = m_evolutionAssets.count();
        for (size_t i = 0; i < priorCount && i < domain::kMaxEvolutionAssetSlots; ++i) {
            prior[i] = m_evolutionAssets.slots()[i];
        }
    }

    // Rebuild cache from this sync snapshot (GC unreferenced quests).
    m_evolutionAssets.clear();
    size_t cached = 0;
    size_t needFetch = 0;
    for (size_t i = 0; i < n; ++i) {
        parsed[i].localState = domain::EvolutionLocalState::PendingFetch;
        if (prior) {
            for (size_t p = 0; p < priorCount; ++p) {
                if (std::strcmp(prior[p].childId, parsed[i].childId) != 0 ||
                    std::strcmp(prior[p].questId, parsed[i].questId) != 0) {
                    continue;
                }
                const bool sameUrls =
                    std::strcmp(prior[p].l1Url, parsed[i].l1Url) == 0 &&
                    std::strcmp(prior[p].gearedUrl, parsed[i].gearedUrl) == 0 &&
                    prior[p].manifestVersion == parsed[i].manifestVersion;
                // Preserve Ready only — Failed must retry (CDN was down / fake MemoryObjectStore
                // URL / transient HTTPS). Sticky Failed left Nest on stock art forever.
                if (sameUrls && prior[p].localState == domain::EvolutionLocalState::Ready) {
                    parsed[i].localState = domain::EvolutionLocalState::Ready;
                }
                break;
            }
        }
        if (m_evolutionAssets.remember(parsed[i])) {
            ++cached;
            if (parsed[i].localState == domain::EvolutionLocalState::PendingFetch ||
                parsed[i].localState == domain::EvolutionLocalState::MetaCached) {
                ++needFetch;
            }
            TH_LOGF("[Evolution] META_CACHED child=%s quest=%s status=ready "
                    "local=%s l1=%s\n",
                    parsed[i].childId, parsed[i].questId,
                    parsed[i].localState == domain::EvolutionLocalState::Ready
                        ? "ready"
                        : parsed[i].localState == domain::EvolutionLocalState::Failed
                              ? "failed"
                              : "pending",
                    parsed[i].l1Url);
        }
    }
    std::free(prior);
    prior = nullptr;
    std::free(parsed);
    parsed = nullptr;

    // Log non-ready evolution meta from AppState (generating/failed — no prefetch).
    // ChildProfile ~3KB — heap scratch (same loopTask stack budget).
    auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
    const size_t childCount = m_appState.childCount();
    if (child) {
        for (size_t ci = 0; ci < childCount; ++ci) {
            if (!m_appState.getChildByIndex(ci, *child)) continue;
            for (uint8_t qi = 0; qi < child->questCount; ++qi) {
                const auto& evo = child->quests[qi].evolution;
                if (evo.status == domain::EvolutionSyncStatus::None) continue;
                if (evo.status == domain::EvolutionSyncStatus::Ready ||
                    evo.status == domain::EvolutionSyncStatus::PartialReady) {
                    continue; // already logged above with URLs
                }
                TH_LOGF("[Evolution] status=%s child=%s quest=%s class=%s (no prefetch)\n",
                        domain::evolutionStatusLabel(evo.status), child->childId,
                        child->quests[qi].questId,
                        evo.classId[0] ? evo.classId : "-");
            }
        }
        std::free(child);
    }

    if (cached > 0) {
        TH_LOGF("[Evolution] Cached %u ready asset set(s) from HOUSEHOLD_STATE_SYNC "
                "(%u need fetch)\n",
                static_cast<unsigned>(cached), static_cast<unsigned>(needFetch));
        // Never block MQTT parse on HTTPS — drain on Core 0 loop (EV-H-13).
        if (needFetch > 0) {
            requestEvolutionPrefetch();
        }
    }
}

void TappyHeroesCoordinator::requestEvolutionPrefetch() {
    m_pendingEvolutionPrefetch = true;
}

bool TappyHeroesCoordinator::hasPendingEvolutionFetch() const {
    for (size_t i = 0; i < m_evolutionAssets.count(); ++i) {
        const auto& e = m_evolutionAssets.slots()[i];
        if (e.localState == domain::EvolutionLocalState::PendingFetch ||
            e.localState == domain::EvolutionLocalState::MetaCached) {
            return true;
        }
    }
    return false;
}

void TappyHeroesCoordinator::drainPendingEvolutionPrefetch() {
    if (!m_pendingEvolutionPrefetch) return;
    m_pendingEvolutionPrefetch = false;
    // One HTTPS fetch per loop tick (never starve MQTT/NFC). Re-arm while more remain
    // so multi-kid ready art all land in /evo — not just the first PendingFetch slot.
    (void)prefetchEvolutionAssets();
    if (hasPendingEvolutionFetch()) {
        m_pendingEvolutionPrefetch = true;
    }
}

void TappyHeroesCoordinator::requestEvolutionCongratsPlay(const char* wavUrl) {
    m_pendingEvolutionCongrats = false;
    m_pendingEvolutionCongratsUrl[0] = '\0';
    if (!wavUrl || !wavUrl[0]) return;
    if (std::strncmp(wavUrl, "http://", 7) != 0 && std::strncmp(wavUrl, "https://", 8) != 0) {
        return;
    }
    std::strncpy(m_pendingEvolutionCongratsUrl, wavUrl, sizeof(m_pendingEvolutionCongratsUrl) - 1);
    m_pendingEvolutionCongratsUrl[sizeof(m_pendingEvolutionCongratsUrl) - 1] = '\0';
    m_pendingEvolutionCongrats = true;
}

void TappyHeroesCoordinator::drainPendingEvolutionCongrats() {
    if (!m_pendingEvolutionCongrats) return;
    m_pendingEvolutionCongrats = false;
    char url[domain::kMaxEvolutionUrlLen]{};
    std::strncpy(url, m_pendingEvolutionCongratsUrl, sizeof(url) - 1);
    m_pendingEvolutionCongratsUrl[0] = '\0';
    if (!url[0]) return;
    TH_LOGF("[Evolution] EVOLUTION_CONGRATS_WAV url=%s\n", url);
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    // Pause MQTTS first — concurrent CDN TLS fails under DRAM pressure (see #279 / voice).
    if (m_cloud) m_cloud->pauseBrokerForHeavyHttpsReason("evo_congrats");
    const bool streamed = m_audio && adapters::streamWavUrlToAudio(url, m_audio);
    if (m_cloud) m_cloud->resumeBrokerAfterHeavyHttps();
    if (streamed) {
        return;
    }
    // CDN miss / TLS fail / legacy silent FakeTts WAV — quest success cue already
    // spoke a stock cheer; do not queue a second phrase.
    TH_LOGLN("[Evolution] Congrats WAV missing/silent — stock cheer already in success cue");
#else
    // Hub sim / native: log is the observable (no I2S CDN).
    (void)m_audio;
#endif
}

bool TappyHeroesCoordinator::prefetchEvolutionAssets() {
    lockEvolution();
    const bool ok = prefetchEvolutionAssetsUnlocked();
    // Snapshot bind target under the lock; call tryBind *after* unlock — evolution
    // mutex is non-recursive and tryBind → ensureEvolutionResident locks again.
    char bindChild[domain::kMaxChildIdLen]{};
    char bindQuest[domain::kMaxQuestIdLen]{};
    bool shouldBind = false;
    if (ok && m_evolutionPrefetch.l1Ready()) {
        char focused[domain::kMaxChildIdLen]{};
        m_appState.getFocusedChildId(focused, sizeof(focused));
        if (focused[0]) {
            auto* child =
                static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
            if (child && m_appState.getChildById(focused, *child)) {
                const domain::QuestInfo* next =
                    domain::findNextQuest(child->quests, child->questCount);
                if (next && m_evolutionPrefetch.matches(focused, next->questId)) {
                    std::strncpy(bindChild, focused, sizeof(bindChild) - 1);
                    std::strncpy(bindQuest, next->questId, sizeof(bindQuest) - 1);
                    shouldBind = true;
                }
            }
            std::free(child);
        }
    }
    unlockEvolution();
    if (shouldBind) {
        // QUEST_L1_READY after Nest already painted: rebind so PWA art shows without
        // waiting for another ShowStandby / band tap.
        (void)tryBindEvolutionL1ForChild(bindChild, bindQuest);
    }
    if (ok) {
        // Fresh L1 in /evo — refresh household board (mystery thumbs), Collection, + Executing avatars.
        const uint32_t epoch = m_cloud ? m_cloud->getCurrentEpoch() : 0;
        const UiScreen screen = m_appState.uiScreen();
        if (screen == UiScreen::Idle || screen == UiScreen::BootLoading) {
            refreshLoadingHouseholdBoardUi(epoch);
        } else if (screen == UiScreen::Collection ||
                   (m_display && m_display->isCollectionScreenActive())) {
            char focused[domain::kMaxChildIdLen]{};
            m_appState.getFocusedChildId(focused, sizeof(focused));
            if (focused[0]) {
                enqueueUi(UiCommand::collection(focused));
            }
        } else if (screen == UiScreen::QuestActive && m_appState.activeQuestCount() >= 2) {
            refreshActiveQuestExecutingUi(epoch);
        }
    }
    return ok;
}

bool TappyHeroesCoordinator::prefetchEvolutionAssetsUnlocked() {
    // Prefer focused child's next incomplete quest when it still needs pixels;
    // otherwise first PendingFetch / MetaCached slot (multi-kid drain).
    const domain::EvolutionAssetEntry* target = nullptr;
    char focused[domain::kMaxChildIdLen]{};
    m_appState.getFocusedChildId(focused, sizeof(focused));
    if (focused[0]) {
        auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
        if (child && m_appState.getChildById(focused, *child)) {
            const domain::QuestInfo* next =
                domain::findNextQuest(child->quests, child->questCount);
            if (next) {
                const auto* e = m_evolutionAssets.find(focused, next->questId);
                if (e && (e->localState == domain::EvolutionLocalState::PendingFetch ||
                          e->localState == domain::EvolutionLocalState::MetaCached)) {
                    target = e;
                }
            }
        }
        std::free(child);
    }
    if (!target) {
        for (size_t i = 0; i < m_evolutionAssets.count(); ++i) {
            const auto& e = m_evolutionAssets.slots()[i];
            if (e.localState == domain::EvolutionLocalState::PendingFetch ||
                e.localState == domain::EvolutionLocalState::MetaCached) {
                target = &e;
                break;
            }
        }
    }
    if (!target) return false;

    // Mark in-flight on the cache entry (mutable lookup).
    if (auto* mut = m_evolutionAssets.findMutable(target->childId, target->questId)) {
        mut->localState = domain::EvolutionLocalState::PendingFetch;
    }

    TH_LOGF("[Evolution] QUEST_PENDING_ASSETS child=%s quest=%s\n", target->childId,
            target->questId);
    m_residentCongratsWavUrl[0] = '\0';
    if (target->congratsWavUrl[0]) {
        std::strncpy(m_residentCongratsWavUrl, target->congratsWavUrl,
                     sizeof(m_residentCongratsWavUrl) - 1);
        m_residentCongratsWavUrl[sizeof(m_residentCongratsWavUrl) - 1] = '\0';
    }

    // GC orphans before fetch (soft budget / unreferenced quests).
    domain::EvolutionStoreKey refs[domain::kMaxEvolutionAssetSlots]{};
    size_t refCount = 0;
    for (size_t i = 0; i < m_evolutionAssets.count() && refCount < domain::kMaxEvolutionAssetSlots;
         ++i) {
        const auto& e = m_evolutionAssets.slots()[i];
        if (!e.hasUrls()) continue;
        domain::evolutionCopyStr(refs[refCount].childId, sizeof(refs[refCount].childId),
                                 e.childId);
        domain::evolutionCopyStr(refs[refCount].questId, sizeof(refs[refCount].questId),
                                 e.questId);
        refs[refCount].manifestVersion = e.manifestVersion;
        ++refCount;
    }
    const size_t gcN = m_evolutionStore.enforceSoftBudget(
        domain::kEvoSoftBudgetBytes, refs, refCount, target->childId, target->questId);
    if (gcN > 0) {
        TH_LOGF("[Evolution] GC deleted %u file(s); used=%u\n", static_cast<unsigned>(gcN),
                static_cast<unsigned>(m_evolutionStore.usedBytes()));
    }

    // Heap windows — never ~75 KiB THIMG1 slabs on the Arduino loop stack.
    // Use evoAlloc to place slabs into PSRAM (2MB available) so internal DRAM isn't starved.
    uint8_t* l1Buf = static_cast<uint8_t*>(domain::evoAlloc(domain::kEvoSlabCap));
    uint8_t* gearedBuf = static_cast<uint8_t*>(domain::evoAlloc(domain::kEvoSlabCap));
    if (!l1Buf || !gearedBuf) {
        domain::evoFree(l1Buf);
        domain::evoFree(gearedBuf);
        TH_LOGLN("[Evolution] OOM allocating fetch windows");
        if (auto* mut = m_evolutionAssets.findMutable(target->childId, target->questId)) {
            mut->localState = domain::EvolutionLocalState::Failed;
        }
        return false;
    }
    size_t l1Len = 0;
    size_t gearedLen = 0;

#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    const char* l1Sha = target->l1Sha;
    const char* gearedSha = target->gearedSha;
    const uint32_t l1Bytes = target->l1Bytes;
    const uint32_t gearedBytes = target->gearedBytes;
#else
    // Synthetic plates — MQTT fixture sha/bytes are placeholders; verify THIMG1 only.
    const char* l1Sha = "";
    const char* gearedSha = "";
    const uint32_t l1Bytes = 0;
    const uint32_t gearedBytes = 0;
#endif

    // Dual-TLS trap (#279 / voice CDN / OTA): MQTTS holds mbedtls DRAM, so a concurrent
    // WiFiClientSecure GET for L1/Geared/congrats returns HTTP -1 under heap pressure.
    // Congrats WAV stream already pauses; plate prefetch must too. RAII so every early
    // return (403 / Failed / OOM mid-WAV) still resumes the broker.
    struct EvoHttpsPauseGuard {
        hal::ICloudTransport* cloud;
        explicit EvoHttpsPauseGuard(hal::ICloudTransport* c) : cloud(c) {
            if (cloud) cloud->pauseBrokerForHeavyHttpsReason("evo_prefetch");
        }
        ~EvoHttpsPauseGuard() {
            if (cloud) cloud->resumeBrokerAfterHeavyHttps();
        }
        EvoHttpsPauseGuard(const EvoHttpsPauseGuard&) = delete;
        EvoHttpsPauseGuard& operator=(const EvoHttpsPauseGuard&) = delete;
    } evoHttpsPause(m_cloud);

    auto l1St = m_evolutionStore.fetchAndStore(
        target->childId, target->questId, target->manifestVersion, "l1.bin", target->l1Url, l1Sha,
        l1Bytes, adapters::httpsEvolutionFetch, l1Buf, domain::kEvoSlabCap, l1Len);
    if (l1St != domain::EvolutionFetchStatus::Ok) {
        TH_LOGF("[Evolution] L1 fetch %s child=%s quest=%s — generating cute companion plate fallback\n",
                domain::evolutionFetchStatusLabel(l1St), target->childId, target->questId);
        l1St = m_evolutionStore.fetchAndStore(
            target->childId, target->questId, target->manifestVersion, "l1.bin", target->l1Url, "",
            0, adapters::evolutionFetchIoFromLegacy, l1Buf, domain::kEvoSlabCap, l1Len);
        if (l1St == domain::EvolutionFetchStatus::Ok) {
            TH_LOGLN("[Evolution] L1 cute companion plate OK (fallback stored)");
        } else {
            domain::evoFree(l1Buf);
            domain::evoFree(gearedBuf);
            if (auto* mut = m_evolutionAssets.findMutable(target->childId, target->questId)) {
                mut->localState = domain::EvolutionLocalState::Failed;
            }
            return false;
        }
    }

    auto gSt = m_evolutionStore.fetchAndStore(
        target->childId, target->questId, target->manifestVersion, "geared.bin",
        target->gearedUrl, gearedSha, gearedBytes, adapters::httpsEvolutionFetch, gearedBuf,
        domain::kEvoSlabCap, gearedLen);
    if (gSt != domain::EvolutionFetchStatus::Ok) {
        TH_LOGF("[Evolution] Geared fetch %s child=%s quest=%s — generating cute companion plate fallback\n",
                domain::evolutionFetchStatusLabel(gSt), target->childId, target->questId);
        gSt = m_evolutionStore.fetchAndStore(
            target->childId, target->questId, target->manifestVersion, "geared.bin",
            target->gearedUrl, "", 0, adapters::evolutionFetchIoFromLegacy, gearedBuf,
            domain::kEvoSlabCap, gearedLen);
        if (gSt == domain::EvolutionFetchStatus::Ok) {
            TH_LOGLN("[Evolution] Geared cute companion plate OK (fallback stored)");
        } else {
            TH_LOGF("[Evolution] Geared fetch %s — L1 kept\n",
                    domain::evolutionFetchStatusLabel(gSt));
            gearedLen = 0;
        }
    }

    // Best-effort congrats WAV into store on device only (synthetic fetcher is THIMG1-only).
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    if (target->congratsWavUrl[0]) {
        uint8_t* wavBuf = static_cast<uint8_t*>(domain::evoAlloc(128 * 1024));
        if (wavBuf) {
            size_t wavLen = 0;
            const auto wSt = m_evolutionStore.fetchAndStore(
                target->childId, target->questId, target->manifestVersion, "congrats.wav",
                target->congratsWavUrl, "", 0, adapters::httpsEvolutionFetch, wavBuf, 128 * 1024,
                wavLen);
            if (wSt == domain::EvolutionFetchStatus::Ok && m_evolutionSd.available()) {
                char wavPath[160];
                domain::evoBuildAssetPath(wavPath, sizeof(wavPath), target->childId,
                                          target->questId, target->manifestVersion,
                                          "congrats.wav");
                (void)m_evolutionSd.mirrorWrite(wavPath, wavBuf, wavLen);
            } else if (wSt != domain::EvolutionFetchStatus::Ok) {
                TH_LOGF("[Evolution] Congrats WAV fetch %s (plates still OK)\n",
                        domain::evolutionFetchStatusLabel(wSt));
            }
            domain::evoFree(wavBuf);
        }
    }
#endif

    // Mirror L1/Geared plates to SD when mounted (reboot restore path).
    if (m_evolutionSd.available() && l1Len > 0) {
        char p[160];
        domain::evoBuildAssetPath(p, sizeof(p), target->childId, target->questId,
                                  target->manifestVersion, "l1.bin");
        (void)m_evolutionSd.mirrorWrite(p, l1Buf, l1Len);
        if (gearedLen > 0) {
            domain::evoBuildAssetPath(p, sizeof(p), target->childId, target->questId,
                                      target->manifestVersion, "geared.bin");
            (void)m_evolutionSd.mirrorWrite(p, gearedBuf, gearedLen);
        }
    }

    // Bind into resident slabs via a one-shot fetch that serves store buffers.
    struct SlabLoadCtx {
        const uint8_t* l1;
        size_t l1Len;
        const uint8_t* geared;
        size_t gearedLen;
    } ctx{l1Buf, l1Len, gearedBuf, gearedLen};

    auto loadFromCtx = [](const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                          void* vctx) -> bool {
        outLen = 0;
        auto* c = static_cast<SlabLoadCtx*>(vctx);
        if (!c || !url || !out) return false;
        const bool geared = adapters::urlLooksGeared(url);
        const uint8_t* src = geared ? c->geared : c->l1;
        const size_t n = geared ? c->gearedLen : c->l1Len;
        if (!src || n == 0 || n > outCap) return false;
        std::memcpy(out, src, n);
        outLen = n;
        return true;
    };

    domain::EvolutionAssetEntry entry = *target;
    entry.l1Sha[0] = '\0';
    entry.gearedSha[0] = '\0';
    const bool ok = m_evolutionPrefetch.prefetch(entry, loadFromCtx, &ctx);
    domain::evoFree(l1Buf);
    domain::evoFree(gearedBuf);
    if (auto* mut = m_evolutionAssets.findMutable(target->childId, target->questId)) {
        mut->localState =
            ok ? domain::EvolutionLocalState::Ready : domain::EvolutionLocalState::Failed;
    }
    if (ok && m_evolutionPrefetch.l1Ready()) {
        TH_LOGF("[Evolution] QUEST_L1_READY child=%s quest=%s geared=%s store=%uB\n",
                target->childId, target->questId,
                m_evolutionPrefetch.gearedReady() ? "yes" : "no",
                static_cast<unsigned>(m_evolutionStore.usedBytes()));
    } else {
        TH_LOGF("[Evolution] prefetch failed child=%s quest=%s\n", target->childId,
                target->questId);
    }
    return ok;
}

bool TappyHeroesCoordinator::ensureEvolutionResident(const char* childId, const char* questId,
                                                     bool requireGeared) {
    if (!childId || !questId) return false;
    lockEvolution();

#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t nowMs = millis();
#else
    const uint32_t nowMs = 0;
#endif
    // Never clear slabs mid-celebration (prefetch() → clear() drops the play latch).
    if (m_evolutionPrefetch.isPlaying(nowMs)) {
        const bool ok =
            m_evolutionPrefetch.matches(childId, questId) &&
            (requireGeared ? m_evolutionPrefetch.bothReady() : m_evolutionPrefetch.l1Ready());
        unlockEvolution();
        return ok;
    }

    if (m_evolutionPrefetch.matches(childId, questId)) {
        if (requireGeared ? m_evolutionPrefetch.bothReady() : m_evolutionPrefetch.l1Ready()) {
            unlockEvolution();
            return true;
        }
    }

    const auto* entry = m_evolutionAssets.find(childId, questId);
    if (!entry || !entry->hasUrls()) {
        unlockEvolution();
        return false;
    }

    // Still waiting on HTTPS — don't block Standby/NFC; keep draining on Core 0.
    if (entry->localState == domain::EvolutionLocalState::PendingFetch ||
        entry->localState == domain::EvolutionLocalState::MetaCached) {
        requestEvolutionPrefetch();
        unlockEvolution();
        return false;
    }
    if (entry->localState != domain::EvolutionLocalState::Ready) {
        unlockEvolution();
        return false;
    }

    char l1Path[160]{};
    char gearedPath[160]{};
    domain::evoBuildAssetPath(l1Path, sizeof(l1Path), childId, questId, entry->manifestVersion,
                              "l1.bin");
    domain::evoBuildAssetPath(gearedPath, sizeof(gearedPath), childId, questId,
                              entry->manifestVersion, "geared.bin");

    // Read store/SD straight into resident slab buffers (no ~300KB temp heap peak).
    struct StoreLoadCtx {
        domain::EvolutionAssetStore* store;
        adapters::SdEvolutionMirror* sd;
        const char* l1Path;
        const char* gearedPath;
        bool l1Ok;
        bool gearedOk;
    } ctx{&m_evolutionStore, &m_evolutionSd, l1Path, gearedPath, false, false};

    auto loadFromStore = [](const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                            void* vctx) -> bool {
        outLen = 0;
        auto* c = static_cast<StoreLoadCtx*>(vctx);
        if (!c || !url || !out || !c->store) return false;
        const bool geared = adapters::urlLooksGeared(url);
        const char* path = geared ? c->gearedPath : c->l1Path;
        if (!c->store->read(path, out, outCap, outLen) || outLen == 0) {
            if (c->sd && c->sd->available()) {
                (void)c->sd->mirrorRead(path, out, outCap, outLen);
            }
        }
        if (geared) {
            c->gearedOk = outLen > 0;
        } else {
            c->l1Ok = outLen > 0;
        }
        return outLen > 0;
    };

    domain::EvolutionAssetEntry loadEntry = *entry;
    const bool ok = m_evolutionPrefetch.prefetch(loadEntry, loadFromStore, &ctx);
    if (!ctx.l1Ok) {
        TH_LOGF("[Evolution] Store miss for resident L1 child=%s quest=%s — requeue fetch\n",
                childId, questId);
        if (auto* mut = m_evolutionAssets.findMutable(childId, questId)) {
            mut->localState = domain::EvolutionLocalState::PendingFetch;
        }
        requestEvolutionPrefetch();
        unlockEvolution();
        return false;
    }
    if (requireGeared && !ctx.gearedOk) {
        TH_LOGF("[Evolution] Store miss for resident Geared child=%s quest=%s (L1 resident=%s)\n",
                childId, questId, ctx.l1Ok ? "yes" : "no");
        if (!ctx.l1Ok) {
            if (auto* mut = m_evolutionAssets.findMutable(childId, questId)) {
                mut->localState = domain::EvolutionLocalState::PendingFetch;
            }
            requestEvolutionPrefetch();
        }
        unlockEvolution();
        return false;
    }
    if (!ok) {
        TH_LOGF("[Evolution] Resident slab load failed child=%s quest=%s\n", childId, questId);
        unlockEvolution();
        return false;
    }

    m_residentCongratsWavUrl[0] = '\0';
    if (entry->congratsWavUrl[0]) {
        std::strncpy(m_residentCongratsWavUrl, entry->congratsWavUrl,
                     sizeof(m_residentCongratsWavUrl) - 1);
        m_residentCongratsWavUrl[sizeof(m_residentCongratsWavUrl) - 1] = '\0';
    }

    TH_LOGF("[Evolution] Resident slabs loaded from store child=%s quest=%s geared=%s\n", childId,
            questId, m_evolutionPrefetch.gearedReady() ? "yes" : "no");
    const bool ready =
        requireGeared ? m_evolutionPrefetch.bothReady() : m_evolutionPrefetch.l1Ready();
    unlockEvolution();
    return ready;
}

bool TappyHeroesCoordinator::tryBindEvolutionL1ForChild(const char* childId, const char* questId) {
    if (!m_display || !childId || !questId) return false;
    if (!m_appState.isQuestCompletedOrInCollection(childId, questId)) {
        // Keep AI reward plate hidden until quest completion
        return false;
    }
    // Pet Arena parity: celebration art must match the active arena companion, not a
    // stale career/quest L1 left in the asset store from an earlier sync.
    {
        const uint8_t* data = nullptr;
        size_t len = 0;
        if (peekActivePetPlate(childId, data, len) && m_display->bindEvolutionThimg1(data, len)) {
            TH_LOGF("[Evolution] Bound active pet plate child=%s quest=%s\n", childId, questId);
            return true;
        }
    }
    if (!ensureEvolutionResident(childId, questId, /*requireGeared=*/false)) {
        return false;
    }
    if (m_display->bindEvolutionThimg1(m_evolutionPrefetch.l1Bytes(),
                                       m_evolutionPrefetch.l1Len())) {
        TH_LOGF("[Evolution] Bound L1 plate child=%s quest=%s\n", childId, questId);
        return true;
    }
    return false;
}

const void* TappyHeroesCoordinator::resolveChildStockBuddyImg(const char* childId) {
    if (!childId || !childId[0]) return nullptr;
    {
        const uint8_t* data = nullptr;
        size_t len = 0;
        if (m_display && peekActivePetPlate(childId, data, len)) {
            const void* dsc = m_display->bindAvatarThimg1Slot(0, data, len);
            if (dsc) return dsc;
        }
    }
    char heroType[domain::kMaxHeroTypeLen]{};
    uint8_t heroStage = 1;
    if (m_heroRegistry &&
        m_appState.copyChildStandbyFields(childId, nullptr, 0, heroType, sizeof(heroType),
                                          &heroStage) &&
        heroType[0]) {
        if (const auto* def = m_heroRegistry->getHeroBySlug(heroType)) {
            return domain::standbyImgForStage(*def, domain::clampHeroStage(heroStage));
        }
    }
    return nullptr;
}

namespace {
uint32_t petPlateSourceSig(const PetPackEntry& e) {
    uint32_t h = 2166136261u;
    auto mix = [&h](const char* str) {
        for (const char* p = str; p && *p; ++p) {
            h ^= static_cast<uint8_t>(*p);
            h *= 16777619u;
        }
        h ^= static_cast<uint8_t>('|');
        h *= 16777619u;
    };
    mix(e.l1Url);
    mix(e.l1Sha256);
    return h;
}

void petPlatePath(char* out, size_t outLen, const char* childId, const char* petKey) {
    domain::evoBuildAssetPath(out, outLen, childId, petKey, 1, "l1.bin");
}

uint32_t coordinatorMillis() {
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    return millis();
#else
    static uint32_t fakeMs = 0;
    return fakeMs += 50;
#endif
}
} // namespace

bool TappyHeroesCoordinator::peekCurrentPetPlate(const char* childId, const PetPackEntry& entry,
                                                 const uint8_t*& data, size_t& len) {
    data = nullptr;
    len = 0;
    if (!childId || !childId[0] || !entry.petKey[0]) return false;
    char path[160]{};
    petPlatePath(path, sizeof(path), childId, entry.petKey);
    const uint32_t sig = petPlateSourceSig(entry);
    for (auto& slot : m_petPlateSig) {
        if (std::strcmp(slot.petKey, entry.petKey) != 0) continue;
        if (slot.sig != sig) {
            // Same pet, new art (re-generated L1 / new sha): never keep serving the old plate.
            if (m_evolutionStore.remove(path)) {
                TH_LOGF("[Evolution] Pet plate source changed child=%s pet=%s species=%s - "
                        "invalidated\n", childId, entry.petKey, entry.speciesId);
            }
            slot.petKey[0] = '\0';
            return false;
        }
        break;
    }
    return m_evolutionStore.peek(path, data, len) && data && len > 0;
}

bool TappyHeroesCoordinator::peekActivePetPlate(const char* childId, const uint8_t*& data,
                                                size_t& len) {
    data = nullptr;
    len = 0;
    PetPackEntry entry{};
    if (!m_appState.getChildActivePetEntry(childId, entry)) return false;
    if (peekCurrentPetPlate(childId, entry, data, len)) return true;
    queuePetPlateFetch(childId, entry.petKey, /*resetBackoff=*/false);
    return false;
}

void TappyHeroesCoordinator::queuePetPlateFetch(const char* childId, const char* petKey,
                                                bool resetBackoff) {
    if (!childId || !childId[0] || !petKey || !petKey[0]) return;
    PetPlateJob* freeSlot = nullptr;
    for (auto& job : m_petPlateJobs) {
        if (job.used && std::strcmp(job.childId, childId) == 0 &&
            std::strcmp(job.petKey, petKey) == 0) {
            if (resetBackoff && job.attempts >= kPetPlateMaxAttempts) {
                job.attempts = 0;
                job.notBeforeMs = 0;
            }
            return;
        }
        if (!job.used && !freeSlot) freeSlot = &job;
    }
    if (!freeSlot) {
        TH_LOGF("[Evolution] Pet plate queue full - deferring child=%s pet=%s\n", childId, petKey);
        return;
    }
    *freeSlot = PetPlateJob{};
    std::strncpy(freeSlot->childId, childId, sizeof(freeSlot->childId) - 1);
    std::strncpy(freeSlot->petKey, petKey, sizeof(freeSlot->petKey) - 1);
    freeSlot->used = true;
}

void TappyHeroesCoordinator::queueWarmPetPlates() {
    auto* pack = static_cast<PetPackEntry*>(
        std::malloc(sizeof(PetPackEntry) * domain::kMaxPetCollectionPerChild));
    if (!pack) return;
    char childIds[domain::kMaxChildren][domain::kMaxChildIdLen]{};
    const size_t childCount = m_appState.copyChildIds(childIds, domain::kMaxChildren);
    // Active pets first for every kid (Home / Executing art), then the rest of each shelf
    // while the RAM store keeps headroom for quest celebration plates.
    for (int pass = 0; pass < 2; ++pass) {
        for (size_t ci = 0; ci < childCount; ++ci) {
            const size_t n =
                m_appState.getChildPetPack(childIds[ci], pack, domain::kMaxPetCollectionPerChild);
            for (size_t i = 0; i < n; ++i) {
                if ((pass == 0) != pack[i].active) continue;
                if (pass == 1 && m_evolutionStore.fileCount() + 8 >= domain::kEvoMaxStoreSlots) {
                    continue;
                }
                const uint8_t* data = nullptr;
                size_t len = 0;
                if (!peekCurrentPetPlate(childIds[ci], pack[i], data, len)) {
                    queuePetPlateFetch(childIds[ci], pack[i].petKey, /*resetBackoff=*/true);
                }
            }
        }
    }
    std::free(pack);
}

bool TappyHeroesCoordinator::fetchPetPlate(const char* childId, const PetPackEntry& entry,
                                           uint8_t* buf) {
    size_t got = 0;
    if (adapters::collectionPlateFetchIsSynthetic(entry.l1Url)) {
        // Offline build (native / sim https): explicit, species-tagged synthetic plate.
        char synthUrl[160];
        std::snprintf(synthUrl, sizeof(synthUrl), "https://synthetic.invalid/pet/%s/%s/l1.bin",
                      entry.speciesId, entry.petKey);
        const auto st = m_evolutionStore.fetchAndStore(
            childId, entry.petKey, 1, "l1.bin", synthUrl, "", 0, adapters::collectionPlateFetch,
            buf, domain::kEvoSlabCap, got);
        if (st == domain::EvolutionFetchStatus::Ok) {
            TH_LOGF("[Evolution] Collection plate SYNTHETIC fallback (no network fetch in this "
                    "build) child=%s pet=%s species=%s\n", childId, entry.petKey, entry.speciesId);
            return true;
        }
        TH_LOGF("[Evolution] Collection plate synthetic fallback %s child=%s pet=%s species=%s\n",
                domain::evolutionFetchStatusLabel(st), childId, entry.petKey, entry.speciesId);
        return false;
    }
    const auto st = m_evolutionStore.fetchAndStore(
        childId, entry.petKey, 1, "l1.bin", entry.l1Url, entry.l1Sha256, entry.l1Bytes,
        adapters::collectionPlateFetch, buf, domain::kEvoSlabCap, got);
    if (st == domain::EvolutionFetchStatus::Ok) {
        TH_LOGF("[Evolution] Collection plate fetched (real HTTP) child=%s pet=%s species=%s "
                "bytes=%u sha=%s\n", childId, entry.petKey, entry.speciesId,
                static_cast<unsigned>(got), entry.l1Sha256[0] ? "verified" : "none");
        return true;
    }
    TH_LOGF("[Evolution] Collection plate fetch %s child=%s pet=%s species=%s\n",
            domain::evolutionFetchStatusLabel(st), childId, entry.petKey, entry.speciesId);
    return false;
}

void TappyHeroesCoordinator::drainPendingPetPlateFetches() {
    const uint32_t now = coordinatorMillis();
    bool anyDue = false;
    for (const auto& job : m_petPlateJobs) {
        if (job.used && job.attempts < kPetPlateMaxAttempts &&
            static_cast<int32_t>(now - job.notBeforeMs) >= 0) {
            anyDue = true;
            break;
        }
    }
    if (!anyDue) return;

    auto* entry = static_cast<PetPackEntry*>(std::malloc(sizeof(PetPackEntry)));
    auto* pack = static_cast<PetPackEntry*>(
        std::malloc(sizeof(PetPackEntry) * domain::kMaxPetCollectionPerChild));
    uint8_t* buf = static_cast<uint8_t*>(domain::evoAlloc(domain::kEvoSlabCap));
    if (!entry || !pack || !buf) {
        std::free(entry);
        std::free(pack);
        domain::evoFree(buf);
        TH_LOGLN("[Evolution] OOM allocating pet plate fetch window");
        return;
    }

    // Same dual-TLS trap as quest plates: pause MQTTS around real CDN GETs (RAII).
    struct PetHttpsPauseGuard {
        hal::ICloudTransport* cloud = nullptr;
        bool paused = false;
        void pause() {
            if (!paused && cloud) {
                cloud->pauseBrokerForHeavyHttpsReason("evo_prefetch");
                paused = true;
            }
        }
        ~PetHttpsPauseGuard() {
            if (paused && cloud) cloud->resumeBrokerAfterHeavyHttps();
        }
    } guard;
    guard.cloud = m_cloud;

    constexpr size_t kMaxFetchesPerDrain = 3;
    size_t fetched = 0;
    bool storeChanged = false;
    bool activeChanged = false;
    for (auto& job : m_petPlateJobs) {
        if (fetched >= kMaxFetchesPerDrain) break;
        if (!job.used || job.attempts >= kPetPlateMaxAttempts) continue;
        if (static_cast<int32_t>(now - job.notBeforeMs) < 0) continue;

        bool found = false;
        const size_t n = m_appState.getChildPetPack(job.childId, pack, domain::kMaxPetCollectionPerChild);
        for (size_t i = 0; i < n; ++i) {
            if (std::strcmp(pack[i].petKey, job.petKey) == 0) {
                *entry = pack[i];
                found = true;
                break;
            }
        }
        if (!found) {
            job.used = false;  // pet left the shelf
            continue;
        }
        const uint8_t* data = nullptr;
        size_t len = 0;
        if (peekCurrentPetPlate(job.childId, *entry, data, len)) {
            job.used = false;
            continue;
        }
        if (!adapters::collectionPlateFetchIsSynthetic(entry->l1Url)) guard.pause();
        ++fetched;
        if (fetchPetPlate(job.childId, *entry, buf)) {
            const uint32_t sig = petPlateSourceSig(*entry);
            PetPlateSig* sigSlot = nullptr;
            for (auto& slot : m_petPlateSig) {
                if (std::strcmp(slot.petKey, entry->petKey) == 0) {
                    sigSlot = &slot;
                    break;
                }
                if (!sigSlot && slot.petKey[0] == '\0') sigSlot = &slot;
            }
            if (sigSlot) {
                std::strncpy(sigSlot->petKey, entry->petKey, sizeof(sigSlot->petKey) - 1);
                sigSlot->petKey[sizeof(sigSlot->petKey) - 1] = '\0';
                sigSlot->sig = sig;
            }
            storeChanged = true;
            activeChanged = activeChanged || entry->active;
            job.used = false;
            continue;
        }
        ++job.attempts;
        if (job.attempts >= kPetPlateMaxAttempts) {
            TH_LOGF("[Evolution] Pet plate gave up after %u attempts child=%s pet=%s "
                    "(placeholder kept until next sync / Collection open)\n",
                    static_cast<unsigned>(job.attempts), job.childId, job.petKey);
        } else {
            uint32_t backoff = 2000u << job.attempts;
            if (backoff > 60000u) backoff = 60000u;
            job.notBeforeMs = now + backoff;
            TH_LOGF("[Evolution] Pet plate retry %u/%u in %u ms child=%s pet=%s\n",
                    static_cast<unsigned>(job.attempts),
                    static_cast<unsigned>(kPetPlateMaxAttempts), static_cast<unsigned>(backoff),
                    job.childId, job.petKey);
        }
    }
    std::free(entry);
    std::free(pack);
    domain::evoFree(buf);

    if (!storeChanged) return;
    // Store slots are zero-copy into LVGL: rebuild Collection from the current store.
    const bool collectionVisible = m_collectionChildId[0] &&
        (m_appState.uiScreen() == UiScreen::Collection ||
         (m_display && m_display->isCollectionScreenActive()));
    if (collectionVisible) {
        enqueueUi(UiCommand::collection(m_collectionChildId));
    } else if (activeChanged && m_appState.uiScreen() == UiScreen::BootLoading &&
               !m_bandSessionActive) {
        enqueueLoadingReadyPrompt();
    }
}

bool TappyHeroesCoordinator::ensureEvolutionPlateStored(const char* childId, const char* questId) {
    if (!childId || !questId || !childId[0] || !questId[0]) return false;

    const auto* entry = m_evolutionAssets.find(childId, questId);
    // Stale-cache guard: if sync marked this quest PendingFetch (URL/species changed after
    // an Arena pet switch), drop the old L1 so we re-synthesize/refetch instead of keeping
    // career art that no longer matches Pet Arena.
    const bool mustRefresh =
        entry && (entry->localState == domain::EvolutionLocalState::PendingFetch ||
                  entry->localState == domain::EvolutionLocalState::MetaCached);

    // 1. Check if already present in RAM store
    constexpr size_t kMaxCheck = 16;
    domain::EvolutionAssetStore::L1Plate plates[kMaxCheck]{};
    const size_t n = m_evolutionStore.listL1ForChild(childId, plates, kMaxCheck);
    for (size_t i = 0; i < n; ++i) {
        if (std::strcmp(plates[i].questId, questId) == 0) {
            if (!mustRefresh) return true;
            char stalePath[160]{};
            domain::evoBuildAssetPath(stalePath, sizeof(stalePath), childId, questId,
                                      plates[i].manifestVersion, "l1.bin");
            (void)m_evolutionStore.remove(stalePath);
            break;
        }
    }

    const uint16_t mVer = (entry && entry->manifestVersion > 0) ? entry->manifestVersion : 1;

    // 2. Check if present on SD card mirror
    char l1Path[160]{};
    domain::evoBuildAssetPath(l1Path, sizeof(l1Path), childId, questId, mVer, "l1.bin");
    if (m_evolutionSd.available()) {
        uint8_t* sdBuf = static_cast<uint8_t*>(std::malloc(domain::kEvoSlabCap));
        if (sdBuf) {
            size_t sdLen = 0;
            if (m_evolutionSd.mirrorRead(l1Path, sdBuf, domain::kEvoSlabCap, sdLen) && sdLen > 0) {
                m_evolutionStore.writeAtomic(l1Path, sdBuf, sdLen);
                std::free(sdBuf);
                return true;
            }
            std::free(sdBuf);
        }
    }

    // 3. Fallback / offline / on-demand plate generation.
    // Prefer the child's active Pet Arena species so quest celebration art matches
    // the arena companion — never invent a default cyber_pup dummy.
    const char* l1Url = (entry && entry->l1Url[0]) ? entry->l1Url : nullptr;
    char fakeUrl[128]{};
    char fakeGUrl[128]{};
    char petSpecies[domain::kMaxHeroTypeLen]{};
    const bool hasPet =
        m_appState.getChildPetSpecies(childId, petSpecies, sizeof(petSpecies)) && petSpecies[0];
    if (!l1Url) {
        if (!hasPet) {
            // No pet + no CDN URL → refuse to synthesize a dummy career/pet plate.
            return false;
        }
        std::snprintf(fakeUrl, sizeof(fakeUrl), "https://hub.local/evo/%s/%s/%s/l1.bin", childId, petSpecies, questId);
        l1Url = fakeUrl;
    }
    const char* gUrl = (entry && entry->gearedUrl[0]) ? entry->gearedUrl : nullptr;
    if (!gUrl) {
        if (!hasPet) {
            gUrl = l1Url; // reuse l1 URL shape only when CDN entry lacked geared
        } else {
            std::snprintf(fakeGUrl, sizeof(fakeGUrl), "https://hub.local/evo/%s/%s/%s/geared.bin", childId, petSpecies, questId);
            gUrl = fakeGUrl;
        }
    }

    uint8_t* synthBuf = static_cast<uint8_t*>(std::malloc(domain::kEvoSlabCap));
    if (!synthBuf) return false;
    size_t synthLen = 0;

    auto st = m_evolutionStore.fetchAndStore(
        childId, questId, mVer, "l1.bin", l1Url, "", 0,
        adapters::evolutionFetchIoFromLegacy, synthBuf, domain::kEvoSlabCap, synthLen);
    if (st == domain::EvolutionFetchStatus::Ok) {
        (void)m_evolutionStore.fetchAndStore(
            childId, questId, mVer, "geared.bin", gUrl, "", 0,
            adapters::evolutionFetchIoFromLegacy, synthBuf, domain::kEvoSlabCap, synthLen);
        domain::EvolutionAssetEntry synthEntry{};
        std::strncpy(synthEntry.childId, childId, sizeof(synthEntry.childId) - 1);
        std::strncpy(synthEntry.questId, questId, sizeof(synthEntry.questId) - 1);
        std::strncpy(synthEntry.l1Url, l1Url, sizeof(synthEntry.l1Url) - 1);
        std::strncpy(synthEntry.gearedUrl, gUrl, sizeof(synthEntry.gearedUrl) - 1);
        synthEntry.manifestVersion = 1;
        synthEntry.localState = domain::EvolutionLocalState::Ready;
        m_evolutionAssets.remember(synthEntry);
        std::free(synthBuf);
        return true;
    }
    std::free(synthBuf);
    return false;
}

const void* TappyHeroesCoordinator::resolveChildAvatarImg(const char* childId, uint8_t slot) {
    if (!childId || !childId[0]) return nullptr;
    // 1. Cute Pet Companion: active pet from Pet Arena displays on household board
    {
        const uint8_t* data = nullptr;
        size_t len = 0;
        if (m_display && peekActivePetPlate(childId, data, len)) {
            const void* dsc = m_display->bindAvatarThimg1Slot(slot, data, len);
            if (dsc) return dsc;
        }
    }

    // 2. Look up newest rewarded AI plate from collection (deduplicated, sorted seq descending)
    constexpr size_t kMaxPlates = 16;
    char completedQuests[kMaxPlates][domain::kMaxQuestIdLen]{};
    const size_t qCount = m_appState.getChildCompletedEvolutionQuestIds(childId, completedQuests, kMaxPlates);
    for (size_t qi = 0; qi < qCount; ++qi) {
        ensureEvolutionPlateStored(childId, completedQuests[qi]);
    }
    domain::EvolutionAssetStore::L1Plate plates[kMaxPlates]{};
    const size_t n = m_evolutionStore.listL1ForChild(childId, plates, kMaxPlates);
    for (size_t i = 0; i < n; ++i) {
        const bool isRewarded = m_appState.isQuestCompletedOrInCollection(childId, plates[i].questId);
        if (isRewarded && m_display) {
            const void* dsc = m_display->bindAvatarThimg1Slot(slot, plates[i].data, plates[i].len);
            if (dsc) return dsc;
        }
    }
    // No AI pet / rewarded plate yet — household board stays text-only (no chibi filler).
    return nullptr;
}

bool TappyHeroesCoordinator::tryPlayEvolutionOnComplete(const char* childId, const char* questId,
                                                        const char* congratsLine) {
    if (!childId || !questId) return false;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t nowMs = millis();
#else
    const uint32_t nowMs = 0;
#endif
    if (m_evolutionPrefetch.isPlaying(nowMs)) {
        TH_LOGLN("[Evolution] EVOLUTION_PLAYING latch — ignore spam trigger");
        return true; // latch held; do not restart
    }
    // Prefer geared plate; fall back to L1 plate if geared is not resident yet
    bool resident = ensureEvolutionResident(childId, questId, /*requireGeared=*/true);
    if (!resident) {
        resident = ensureEvolutionResident(childId, questId, /*requireGeared=*/false);
    }
    if (!resident) {
        TH_LOGF("[Evolution] NFC complete without resident plate — generating on-demand cute companion child=%s quest=%s\n",
                childId, questId);
        if (ensureEvolutionPlateStored(childId, questId)) {
            resident = ensureEvolutionResident(childId, questId, /*requireGeared=*/false);
        }
    }
    if (!resident) {
        TH_LOGF("[Evolution] NFC complete without resident plate — stock path child=%s quest=%s\n",
                childId, questId);
        return false;
    }
    if (!m_evolutionPrefetch.beginPlay(nowMs)) {
        return false;
    }
    if (m_display) {
        const uint8_t* artBytes = m_evolutionPrefetch.gearedReady()
                                      ? m_evolutionPrefetch.gearedBytes()
                                      : m_evolutionPrefetch.l1Bytes();
        const size_t artLen = m_evolutionPrefetch.gearedReady()
                                  ? m_evolutionPrefetch.gearedLen()
                                  : m_evolutionPrefetch.l1Len();
        (void)m_display->bindEvolutionThimg1(artBytes, artLen);
    }
    TH_LOGF("[Evolution] EVOLUTION_PLAYING child=%s quest=%s congrats=%s\n", childId, questId,
            (congratsLine && congratsLine[0]) ? congratsLine : "Quest complete!");
    // Congrats WAV once per play latch (E3 DoD) — Core 0 drain, never on NFC task.
    const char* wav = nullptr;
    if (m_residentCongratsWavUrl[0] && m_evolutionPrefetch.matches(childId, questId)) {
        wav = m_residentCongratsWavUrl;
    } else if (const auto* assets = m_evolutionAssets.find(childId, questId)) {
        if (assets->congratsWavUrl[0]) wav = assets->congratsWavUrl;
    }
    if (wav) {
        requestEvolutionCongratsPlay(wav);
    } else {
        TH_LOGLN("[Evolution] EVOLUTION_CONGRATS_WAV missing url — silent celebration");
    }
    return true;
}

void TappyHeroesCoordinator::cacheVoiceCdnUrlsFromHouseholdSync(const char* json) {
    if (!json) return;
    // Walk each "voice_cdn_url" occurrence; resolve voice_note_id from the same object.
    const char* cursor = json;
    size_t cached = 0;
    while ((cursor = std::strstr(cursor, "\"voice_cdn_url\"")) != nullptr) {
        char url[256]{};
        char noteId[40]{};

        const char* colon = std::strchr(cursor, ':');
        if (!colon) {
            ++cursor;
            continue;
        }
        const char* q1 = std::strchr(colon, '"');
        if (!q1) {
            ++cursor;
            continue;
        }
        // Skip null / empty.
        if (std::strncmp(q1 + 1, "http", 4) != 0) {
            cursor = q1 + 1;
            continue;
        }
        const char* q2 = std::strchr(q1 + 1, '"');
        if (!q2) {
            ++cursor;
            continue;
        }
        size_t urlLen = static_cast<size_t>(q2 - (q1 + 1));
        if (urlLen >= sizeof(url)) urlLen = sizeof(url) - 1;
        std::memcpy(url, q1 + 1, urlLen);
        url[urlLen] = '\0';

        // Object start: walk back to the nearest '{' before this key.
        const char* objStart = cursor;
        while (objStart > json && *objStart != '{') {
            --objStart;
        }
        const char* objEnd = (*objStart == '{') ? std::strchr(objStart, '}') : nullptr;
        if (objStart && objEnd && objEnd > objStart) {
            const char* idKey = std::strstr(objStart, "\"voice_note_id\"");
            if (idKey && idKey < objEnd) {
                const char* idColon = std::strchr(idKey, ':');
                const char* idQ1 = idColon ? std::strchr(idColon, '"') : nullptr;
                const char* idQ2 = idQ1 ? std::strchr(idQ1 + 1, '"') : nullptr;
                if (idQ1 && idQ2 && idQ2 < objEnd) {
                    size_t idLen = static_cast<size_t>(idQ2 - (idQ1 + 1));
                    if (idLen >= sizeof(noteId)) idLen = sizeof(noteId) - 1;
                    std::memcpy(noteId, idQ1 + 1, idLen);
                    noteId[idLen] = '\0';
                }
            }
        }

        rememberVoiceCdnUrl(noteId[0] ? noteId : nullptr, url);
        ++cached;
        cursor = q2 + 1;
    }
    if (cached > 0) {
        saveVoiceCdnCacheToStorage();
        TH_LOGF("[Coordinator] Cached %u voice CDN URL(s) from HOUSEHOLD_STATE_SYNC\n",
                      static_cast<unsigned>(cached));
    }
}

void TappyHeroesCoordinator::saveVoiceCdnCacheToStorage() {
    if (!m_storage) return;
    (void)m_storage->saveVoiceCdnCache(m_voiceCdnCache, sizeof(m_voiceCdnCache));
}

void TappyHeroesCoordinator::loadVoiceCdnCacheFromStorage() {
    if (!m_storage) return;
    size_t readSize = 0;
    VoiceCdnEntry loaded[kVoiceCdnCacheSlots]{};
    if (!m_storage->loadVoiceCdnCache(loaded, sizeof(loaded), readSize)) {
        TH_LOGLN("[Coordinator] No voice CDN cache in NVS");
        return;
    }
    if (readSize < sizeof(VoiceCdnEntry)) {
        TH_LOGLN("[Coordinator] Voice CDN cache truncated - ignoring");
        return;
    }
    const size_t slots = readSize / sizeof(VoiceCdnEntry);
    const size_t n = (slots < kVoiceCdnCacheSlots) ? slots : kVoiceCdnCacheSlots;
    size_t restored = 0;
    for (size_t i = 0; i < n; ++i) {
        if (!loaded[i].url[0]) continue;
        if (std::strncmp(loaded[i].url, "http://", 7) != 0 &&
            std::strncmp(loaded[i].url, "https://", 8) != 0) {
            continue;
        }
        m_voiceCdnCache[i] = loaded[i];
        m_voiceCdnCache[i].url[sizeof(m_voiceCdnCache[i].url) - 1] = '\0';
        m_voiceCdnCache[i].noteId[sizeof(m_voiceCdnCache[i].noteId) - 1] = '\0';
        ++restored;
        if (i == 0) {
            std::strncpy(m_lastVoiceCdnUrl, m_voiceCdnCache[0].url, sizeof(m_lastVoiceCdnUrl) - 1);
            m_lastVoiceCdnUrl[sizeof(m_lastVoiceCdnUrl) - 1] = '\0';
            if (m_voiceCdnCache[0].noteId[0]) {
                std::strncpy(m_lastVoiceNoteId, m_voiceCdnCache[0].noteId,
                             sizeof(m_lastVoiceNoteId) - 1);
                m_lastVoiceNoteId[sizeof(m_lastVoiceNoteId) - 1] = '\0';
            }
        }
    }
    TH_LOGF("[Coordinator] Restored %u voice CDN URL(s) from NVS\n",
                  static_cast<unsigned>(restored));
}

void TappyHeroesCoordinator::playVoicePromptOrCue(bool hasVoiceNote, const char* voiceNoteId) {
    if (!m_audio || m_quietTimeActive) return;
    if (!hasVoiceNote) return;

    char url[256]{};
    if (lookupVoiceCdnUrl(voiceNoteId, url, sizeof(url))) {
        TH_LOGF("[Coordinator] Fetching voice CDN: %s\n", url);
        // Same dual-TLS trap as OTA (#279): MQTTS holds mbedtls DRAM, so a concurrent
        // WiFiClientSecure GET to the voice CDN returns HTTP -1 and we wrongly fall
        // back to WELCOME. Pause the broker for the stream, then resume.
        if (m_cloud) m_cloud->pauseBrokerForHeavyHttpsReason("voice_cdn");
        const bool streamed = adapters::streamWavUrlToAudio(url, m_audio);
        if (m_cloud) m_cloud->resumeBrokerAfterHeavyHttps();
        if (streamed) {
            return;
        }
        TH_LOGLN("[Coordinator] CDN fetch failed - falling back to WELCOME cue");
    } else {
        TH_LOGLN("[Coordinator] Voice note flagged but no wav_cdn_url cached - WELCOME cue");
    }
    m_audio->playCue(hal::AudioCue::WELCOME);
}

void TappyHeroesCoordinator::requestVoicePlay(bool hasVoiceNote, const char* voiceNoteId) {
    m_pendingVoicePlay = true;
    m_pendingVoiceHasNote = hasVoiceNote;
    m_pendingVoiceNoteId[0] = '\0';
    if (voiceNoteId && voiceNoteId[0]) {
        std::strncpy(m_pendingVoiceNoteId, voiceNoteId, sizeof(m_pendingVoiceNoteId) - 1);
        m_pendingVoiceNoteId[sizeof(m_pendingVoiceNoteId) - 1] = '\0';
    }
}

void TappyHeroesCoordinator::drainPendingVoicePlay() {
    if (!m_pendingVoicePlay) return;
    m_pendingVoicePlay = false;
    const bool hasNote = m_pendingVoiceHasNote;
    char noteId[40]{};
    std::strncpy(noteId, m_pendingVoiceNoteId, sizeof(noteId) - 1);
    m_pendingVoiceNoteId[0] = '\0';
    m_pendingVoiceHasNote = false;
    if (m_quietTimeActive) return;
    if (hasNote) {
        playVoicePromptOrCue(true, noteId[0] ? noteId : nullptr);
    }
}

bool TappyHeroesCoordinator::wasPreStartVoicePlayed(const char* childId, const char* questId,
                                                    uint32_t startTime) const {
    if (!childId || !questId) return true;
    for (size_t i = 0; i < kMaxVoicePreStartPlayed; ++i) {
        const VoicePreStartKey& k = m_voicePreStartPlayed[i];
        if (k.startTime == startTime &&
            std::strcmp(k.childId, childId) == 0 &&
            std::strcmp(k.questId, questId) == 0) {
            return true;
        }
    }
    return false;
}

void TappyHeroesCoordinator::markPreStartVoicePlayed(const char* childId, const char* questId,
                                                     uint32_t startTime) {
    if (!childId || !questId) return;
    // Prefer an empty slot; otherwise overwrite the oldest (index last).
    size_t slot = kMaxVoicePreStartPlayed - 1;
    for (size_t i = 0; i < kMaxVoicePreStartPlayed; ++i) {
        if (m_voicePreStartPlayed[i].questId[0] == '\0') {
            slot = i;
            break;
        }
    }
    VoicePreStartKey& k = m_voicePreStartPlayed[slot];
    k = VoicePreStartKey{};
    std::strncpy(k.childId, childId, sizeof(k.childId) - 1);
    std::strncpy(k.questId, questId, sizeof(k.questId) - 1);
    k.startTime = startTime;
}

void TappyHeroesCoordinator::maybePlayPreStartVoiceNotes(uint32_t currentEpoch) {
    if (!m_audio || currentEpoch == 0 || m_quietTimeActive || isQuietTime(currentEpoch)) return;

    // ChildProfile ~1.9KB — heap scratch (scheduler runs on Core 0 thin stack).
    auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
    if (!child) return;

    const size_t childCount = m_appState.childCount();
    for (size_t ci = 0; ci < childCount; ++ci) {
        if (!m_appState.getChildByIndex(ci, *child)) continue;
        for (uint8_t qi = 0; qi < child->questCount; ++qi) {
            const domain::QuestInfo& q = child->quests[qi];
            if (!q.hasVoiceNote || q.isCompleted || q.startTime == 0) continue;
            // Window: startTime − 3 minutes ≤ now < startTime
            if (currentEpoch >= q.startTime) continue;
            if (q.startTime - currentEpoch > kVoicePreStartLeadSec) continue;
            if (wasPreStartVoicePlayed(child->childId, q.questId, q.startTime)) continue;

            TH_LOGF("[Coordinator] Pre-start voice (T-%umin): child=%s quest=%s\n",
                          static_cast<unsigned>((q.startTime - currentEpoch + 59) / 60),
                          child->childId, q.questId);
            markPreStartVoicePlayed(child->childId, q.questId, q.startTime);
            playVoicePromptOrCue(true, q.voiceNoteId);
            std::free(child);
            // One reminder per scheduler tick — avoid stacking multiple CDN streams.
            return;
        }
    }
    std::free(child);
}

bool TappyHeroesCoordinator::wasQuestPreStartAlertPlayed(const char* childId, const char* questId,
                                                         uint32_t startTime) const {
    if (!childId || !questId) return true;
    for (size_t i = 0; i < kMaxQuestPreStartAlertPlayed; ++i) {
        const QuestAlertKey& k = m_questAlertPlayed[i];
        if (k.startTime == startTime &&
            std::strcmp(k.childId, childId) == 0 &&
            std::strcmp(k.questId, questId) == 0) {
            return true;
        }
    }
    return false;
}

void TappyHeroesCoordinator::markQuestPreStartAlertPlayed(const char* childId, const char* questId,
                                                          uint32_t startTime) {
    if (!childId || !questId) return;
    size_t slot = kMaxQuestPreStartAlertPlayed - 1;
    for (size_t i = 0; i < kMaxQuestPreStartAlertPlayed; ++i) {
        if (m_questAlertPlayed[i].questId[0] == '\0') {
            slot = i;
            break;
        }
    }
    QuestAlertKey& k = m_questAlertPlayed[slot];
    k = QuestAlertKey{};
    std::strncpy(k.childId, childId, sizeof(k.childId) - 1);
    std::strncpy(k.questId, questId, sizeof(k.questId) - 1);
    k.startTime = startTime;
}

void TappyHeroesCoordinator::maybePlayPreStartQuestAlert(uint32_t currentEpoch) {
    if (!m_audio || currentEpoch == 0 || m_quietTimeActive || isQuietTime(currentEpoch)) return;

    // ChildProfile ~1.9KB — heap scratch (scheduler runs on Core 0 thin stack).
    auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
    if (!child) return;

    bool shouldPlay = false;
    const size_t childCount = m_appState.childCount();
    for (size_t ci = 0; ci < childCount; ++ci) {
        if (!m_appState.getChildByIndex(ci, *child)) continue;
        for (uint8_t qi = 0; qi < child->questCount; ++qi) {
            const domain::QuestInfo& q = child->quests[qi];
            if (q.isCompleted || q.startTime == 0) continue;
            // Window: startTime − 60 seconds ≤ now < startTime
            if (currentEpoch >= q.startTime) continue;
            if (q.startTime - currentEpoch > kQuestPreStartAlertLeadSec) continue;
            if (wasQuestPreStartAlertPlayed(child->childId, q.questId, q.startTime)) continue;

            TH_LOGF("[Coordinator] Pre-start alert (T-%us): child=%s quest=%s\n",
                    static_cast<unsigned>(q.startTime - currentEpoch),
                    child->childId, q.questId);
            markQuestPreStartAlertPlayed(child->childId, q.questId, q.startTime);
            shouldPlay = true;
        }
    }
    std::free(child);

    if (shouldPlay) {
        if (m_display) {
            m_display->wakeUp();
        }
        m_audio->playCue(hal::AudioCue::QUEST_PRE_START);
    }
}

bool TappyHeroesCoordinator::isQuietTime(uint32_t currentEpoch) const {
#if defined(TH_HUB_SIM)
    // In simulator E2E suites, quiet time must not suppress scheduled test alarms
    // regardless of what wall-clock hour the developer or CI runs the test at.
    (void)currentEpoch;
    return false;
#else
    if (currentEpoch < 1700000000u) return false; // Clock not yet synchronized
    uint32_t localEpoch = 0;
    if (m_appState.hasPhoneLocalClock()) {
        localEpoch = m_appState.phoneLocalClockNow(currentEpoch);
    } else if (m_appState.hasHouseholdTzOffset()) {
        localEpoch = static_cast<uint32_t>(static_cast<int64_t>(currentEpoch) +
                     static_cast<int64_t>(m_appState.householdTzOffsetMinutes()) * 60);
    } else {
        localEpoch = currentEpoch;
    }
    const uint32_t secOfDay = localEpoch % 86400;
    const uint8_t hour = static_cast<uint8_t>(secOfDay / 3600);
    // Quiet time / sleep mode: 10:00 PM (22:00) to 6:00 AM (06:00)
    return (hour >= 22 || hour < 6);
#endif
}

void TappyHeroesCoordinator::updateQuietTime(uint32_t currentEpoch) {
    if (currentEpoch == 0) return;
    const bool quiet = isQuietTime(currentEpoch);
    if (quiet != m_quietTimeActive) {
        m_quietTimeActive = quiet;
        if (quiet) {
            TH_LOGLN("[Coordinator] Quiet Time activated (10 PM - 6 AM): Screen sleeping, audio cues silenced");
            if (m_display) {
                m_display->setQuietTime(true);
            }
            if (m_audio) {
                m_audio->stop();
            }
            // Bedtime ends open windows through the normal timeout outcome path (outbox + PWA
            // UNDONE) instead of silently dropping the Executing slot.
            const size_t timedOut = timeoutAllActiveQuestsForSleep(currentEpoch);
            if (timedOut > 0 || m_appState.uiScreen() != UiScreen::BootLoading) {
                enterAsleepSession(/*clearAlarmWake=*/true);
            }
        } else {
            TH_LOGLN("[Coordinator] Quiet Time deactivated (6 AM): Restoring normal daytime mode");
            if (m_display) {
                m_display->setQuietTime(false);
            }
            enqueueLoadingReadyPrompt();
        }
    }
}

void TappyHeroesCoordinator::onDashboardQuestRowTapped(uint8_t questIndex) {
    if (questIndex >= 3) return;

    char focusedId[domain::kMaxChildIdLen]{};
    m_appState.getFocusedChildId(focusedId, sizeof(focusedId));
    if (focusedId[0] == '\0') {
        TH_LOGLN("[Coordinator] Dashboard quest tap ignored — no focused child");
        return;
    }

    domain::ChildProfile child = domain::ChildProfile::makeEmpty();
    if (!m_appState.getChildById(focusedId, child)) {
        TH_LOGF("[Coordinator] Dashboard quest tap ignored — child %s missing\n", focusedId);
        return;
    }

    uint8_t order[3] = {0, 0, 0};
    const uint8_t shown = domain::orderQuestsForDashboard(child.quests, child.questCount, order, 3);
    if (questIndex >= shown) return;

    const domain::QuestInfo& q = child.quests[order[questIndex]];
    TH_LOGF("[Coordinator] Dashboard quest tap: child=%s quest=%s voice=%d\n",
                  focusedId, q.questId, q.hasVoiceNote ? 1 : 0);

    if (q.hasVoiceNote) {
        // Defer CDN stream to Core 0 scheduler — blocking HTTPS+I2S on Core 1 blanks LVGL.
        requestVoicePlay(true, q.voiceNoteId);
    } else if (m_audio && !m_quietTimeActive) {
        m_audio->playCue(hal::AudioCue::TAP_FEEDBACK);
    }
}

void TappyHeroesCoordinator::enterAsleepSession(bool clearAlarmWake) {
    m_bandSessionActive = false;
    if (clearAlarmWake) {
        m_alarmWakeActive = false;
    }
    m_lastSessionWakeMs = 0;
    m_appState.clearFocusedChildId();
    // Drop zombie Executing when forcing Loading (reclaim / miss / idle timeout).
    if (m_appState.activeQuest().active) {
        m_appState.clearActiveQuest();
    }
    m_appState.setUiScreen(UiScreen::BootLoading);
    enqueueUi(UiCommand::make(UiCommandType::ShowLoading));
    TH_LOGLN("[Coordinator] Asleep session - household board until Quest Band tap");
}

void TappyHeroesCoordinator::fillLoadingReadyPrompt(char* out, size_t outLen) const {
    if (!out || outLen == 0) return;
    if (m_nfc && !m_nfc->isOperational()) {
        std::strncpy(out, "NFC reader offline - check cable", outLen - 1);
    } else if (m_storage && m_storage->isOutboxBacklogFull()) {
        std::strncpy(out, "Sync backlog full - open the app", outLen - 1);
    } else if (m_appState.childCount() == 0) {
        std::strncpy(out, "Add a child in the app", outLen - 1);
    } else if (m_bandRegistry.getBandCount() == 0) {
        std::strncpy(out, "Assign Quest Band in the app", outLen - 1);
    } else {
        std::strncpy(out, "Tap Quest Band to finish!", outLen - 1);
    }
    out[outLen - 1] = '\0';
}

void TappyHeroesCoordinator::enqueueLoadingReadyPrompt() {
    char prompt[64]{};
    fillLoadingReadyPrompt(prompt, sizeof(prompt));
    UiCommand opened = UiCommand::make(UiCommandType::BootGateOpened);
    std::strncpy(opened.textA, prompt, sizeof(opened.textA) - 1);
    // Stamp epoch for household board clock + next-quest rows (applied on UI thread).
    opened.u0 = m_cloud ? m_cloud->getCurrentEpoch() : 0;
    enqueueUi(opened);
}

void TappyHeroesCoordinator::refreshLoadingHouseholdBoardUi(uint32_t currentEpoch) {
    if (!m_display) return;

    // phone_local_epoch (civil) beats utc+tz — matches PWA HH:MM even before SNTP.
    uint32_t clockEpoch = currentEpoch;
    int16_t tz = 0;
    bool haveTz = false;
    if (m_appState.hasPhoneLocalClock()) {
        clockEpoch = m_appState.phoneLocalClockNow(currentEpoch);
        tz = 0;
        haveTz = true;
    } else if (m_appState.hasHouseholdTzOffset()) {
        tz = m_appState.householdTzOffsetMinutes();
        haveTz = true;
    }
    m_display->clearLoadingKidRows();
    // Timing UTC must be set before kid rows so live "in N hours" can recompute on wake.
    m_display->setLoadingTimingUtc(currentEpoch);

    auto* scratch =
        static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
    if (!scratch) {
        m_display->setLoadingClock(clockEpoch, tz);
        return;
    }

    constexpr uint8_t kMaxRows = 4; // MVP household kid cap
    uint8_t row = 0;
    const size_t childCount = m_appState.childCount();
    for (size_t i = 0; i < childCount && row < kMaxRows; ++i) {
        if (!m_appState.getChildByIndex(i, *scratch)) continue;
        const domain::QuestInfo* next =
            domain::findNextQuest(scratch->quests, scratch->questCount);
        if (!haveTz && scratch->questCount > 0) {
            tz = scratch->quests[0].tzOffsetMinutes;
            haveTz = true;
            m_appState.setHouseholdTzOffsetMinutes(tz);
            if (m_storage) {
                m_storage->saveHouseholdTzOffsetMinutes(tz);
            }
        }
        // No upcoming quest → no household-board tile (never invent "Free time!").
        if (!next) continue;

        char when[40]{};
        bool dueNow = false;
        if (!haveTz) {
            tz = next->tzOffsetMinutes;
            haveTz = true;
            m_appState.setHouseholdTzOffsetMinutes(tz);
            if (m_storage) {
                m_storage->saveHouseholdTzOffsetMinutes(tz);
            }
        }
        domain::formatKidFriendlyTimeUntil(when, sizeof(when), currentEpoch, next->startTime);
        dueNow = (next->startTime != 0 && currentEpoch >= next->startTime);
        // AI pet plate only — null leaves the tile text-only (no mystery/stock chibi).
        const void* avatarImg = resolveChildAvatarImg(scratch->childId, row);
        m_display->bindLoadingKidRow(row, scratch->name, next->questName, when, dueNow, avatarImg,
                                    scratch->childId, next->startTime);
        ++row;
    }
    std::free(scratch);
    m_display->setLoadingClock(clockEpoch, tz);
}

void TappyHeroesCoordinator::advanceAfterQuestWindow(const char* lastChildId, uint32_t currentEpoch) {
    // Prefer filling free dual/quad slots from pending before leaving Executing.
    if (m_appState.activeQuestCount() > 0) {
        fillFreeActiveSlotsFromPending(currentEpoch);
        refreshActiveQuestExecutingUi(currentEpoch);
        return;
    }

    if (m_bandSessionActive) {
        PendingQuestActivation next{};
        if (m_appState.popNextPendingActivation(next)) {
            activateQuest(next.childId, next.questId, currentEpoch);
            fillFreeActiveSlotsFromPending(currentEpoch);
            return;
        }
        // Return to household board (combined home) — not individual Nest/Standby.
        if (lastChildId && lastChildId[0]) {
            m_appState.setFocusedChildId(lastChildId);
            m_pendingDashboardEpoch = currentEpoch;
        }
        m_appState.setUiScreen(UiScreen::BootLoading);
        enqueueLoadingReadyPrompt();
        return;
    }

    // No band session: leave pending activations queued until NFC opens a session.
    m_alarmWakeActive = false;
    enterAsleepSession(/*clearAlarmWake=*/true);
    enqueueLoadingReadyPrompt();
}

bool TappyHeroesCoordinator::tryActivateDueQuestsAfterSync(uint32_t epoch) {
    if (m_quietTimeActive || isQuietTime(epoch)) {
        return false;
    }
    DueQuestCandidate first{};
    bool hasFirst = false;
    QuestScheduler::collectDueQuests(m_appState, epoch, &first, &hasFirst);
    if (!hasFirst) {
        // Glass may already hold a slot — still promote sibling unrelated dues.
        if (m_appState.activeQuestCount() == 0) return false;
        fillFreeActiveSlotsFromPending(epoch);
        return m_appState.activeQuestCount() > 0;
    }
    if (!m_bandSessionActive) {
        m_alarmWakeActive = true;
    }
    TH_LOGF("[Coordinator] Due quest auto-wake (post-sync): child=%s quest=%s\n",
            first.childId, first.questId);
    activateQuest(first.childId, first.questId, epoch);
    fillFreeActiveSlotsFromPending(epoch);
    return m_appState.activeQuestCount() > 0;
}

void TappyHeroesCoordinator::fillFreeActiveSlotsFromPending(uint32_t currentEpoch) {
    // Kids who already have a Doing pane keep extra dues parked here so we can still
    // promote *other* kids into free panes (do not break the fill loop on same-child).
    PendingQuestActivation deferred[AppState::kMaxPendingActivations]{};
    size_t deferredCount = 0;
    while (m_appState.activeQuestCount() < AppState::kMaxActiveQuests) {
        PendingQuestActivation next{};
        if (!m_appState.popNextPendingActivation(next)) break;
        if (m_appState.isDueCoveredByActive(next.childId, next.questId, next.startTime)) {
            continue;
        }
        if (m_appState.findActiveSlotForChild(next.childId) != AppState::kNoActiveSlot) {
            if (deferredCount < AppState::kMaxPendingActivations) {
                deferred[deferredCount++] = next;
            }
            continue;
        }
        if (!m_bandSessionActive && !m_alarmWakeActive && m_appState.activeQuestCount() == 0) {
            // Re-queue — need a wake path before opening glass.
            m_appState.enqueuePendingActivation(next);
            break;
        }
        if (!m_bandSessionActive && m_appState.activeQuestCount() == 0) {
            m_alarmWakeActive = true;
        }
        const size_t before = m_appState.activeQuestCount();
        activateQuest(next.childId, next.questId, currentEpoch);
        if (m_appState.activeQuestCount() == before) {
            // Slot still full or activate skipped — stop to avoid busy loop.
            m_appState.enqueuePendingActivation(next);
            break;
        }
    }
    for (size_t i = 0; i < deferredCount; ++i) {
        m_appState.enqueuePendingActivation(deferred[i]);
    }
}

void TappyHeroesCoordinator::activateQuest(const char* childId, const char* questId, uint32_t currentEpoch) {
    if (!childId || !questId) return;

    // Band session or due auto-wake may open Doing; NFC still required to complete.
    // Already-live Executing panes may also accept sibling unrelated dues into free slots.
    if (!m_bandSessionActive && !m_alarmWakeActive && m_appState.activeQuestCount() == 0) {
        TH_LOGF("[Coordinator] activateQuest skipped (no band/alarm wake): child=%s quest=%s\n",
                      childId, questId);
        return;
    }

    // Stack-light: QuestView ≪ ChildProfile (~1.6KB). Safe on t_quest_sched.
    QuestView view{};
    if (!m_appState.copyQuestView(childId, questId, view)) return;
    if (view.isCompleted) return;
    if (view.startTime != 0 &&
        m_appState.isTimedOutOccurrenceSuppressed(questId, view.startTime, currentEpoch)) {
        TH_LOGF("[Coordinator] activateQuest skipped (timed-out occurrence): child=%s quest=%s start=%u\n",
                childId, questId, static_cast<unsigned>(view.startTime));
        return;
    }

    const uint32_t cohortStart = view.startTime;
    // Shared dual-quest window: duration = max estimate across incomplete assignees.
    uint16_t minutes = m_appState.cohortMaxEstimateMinutes(questId, cohortStart);
    if (minutes == 0) minutes = view.estimateDurationMinutes ? view.estimateDurationMinutes : 15;
    if (minutes > 240) minutes = 240;
    const uint32_t durationSec = static_cast<uint32_t>(minutes) * 60U;
    const uint32_t deadline = currentEpoch + durationSec;

    // Cohort mates must not re-activate with a fresh countdown.
    m_appState.removePendingForCohort(questId, cohortStart);

    char label[64];
    bool showHeroAvatar = true;
    if (!m_appState.buildQuestExecutingLabel(childId, questId, label, sizeof(label),
                                            &showHeroAvatar)) {
        std::strncpy(label, view.childName, sizeof(label) - 1);
        label[sizeof(label) - 1] = '\0';
        showHeroAvatar = true;
    }

    if (!m_appState.setActiveQuest(childId, questId, currentEpoch, deadline, cohortStart)) {
        // All slots busy with unrelated windows — keep in pending for later.
        PendingQuestActivation pend{};
        std::strncpy(pend.childId, childId, sizeof(pend.childId) - 1);
        std::strncpy(pend.questId, questId, sizeof(pend.questId) - 1);
        pend.startTime = cohortStart;
        m_appState.enqueuePendingActivation(pend);
        TH_LOGF("[Coordinator] activateQuest deferred (slots full): child=%s quest=%s\n",
                childId, questId);
        return;
    }
    m_appState.setUiScreen(UiScreen::QuestActive);
    m_lastCountdownSec = durationSec;
    // Do not arm m_lastSessionWakeMs here — that blocked NFC complete while Executing
    // was already on glass. Debounce is armed only on Loading/Nest NFC wake paths.
    if (m_display) {
        m_display->wakeUp();
    }
    // Paint from AppState so dual/quad layout can show all active slots.
    refreshActiveQuestExecutingUi(currentEpoch);
    TH_LOGF("[Coordinator] Quest ACTIVE: child=%s quest=%s voice=%d estimate=%umin "
                  "deadline=%u cohortStart=%u incomplete=%u slots=%u showHero=%d\n",
                  childId, questId, view.hasVoiceNote ? 1 : 0,
                  static_cast<unsigned>(minutes), static_cast<unsigned>(deadline),
                  static_cast<unsigned>(cohortStart),
                  static_cast<unsigned>(m_appState.cohortIncompleteCount(questId, cohortStart)),
                  static_cast<unsigned>(m_appState.activeQuestCount()),
                  showHeroAvatar ? 1 : 0);
}

void TappyHeroesCoordinator::refreshActiveQuestExecutingUi(uint32_t currentEpoch) {
    const size_t slotCount = m_appState.activeQuestCount();
    if (slotCount == 0) return;

    // Multi unrelated: simplified panes (ring + name + countdown).
    if (slotCount >= 2) {
        // Pack remaining into UiCommand via a synthetic single enqueue; UI thread
        // rebuilds panes from AppState (see ShowQuestActive drain).
        ActiveQuestRef first{};
        if (!m_appState.activeQuestAt(0, first)) return;
        const uint32_t remaining = (first.deadlineEpoch > currentEpoch)
            ? (first.deadlineEpoch - currentEpoch) : 0;
        m_lastCountdownSec = remaining;
        m_appState.setUiScreen(UiScreen::QuestActive);
        // flag bit in u0 unused; textA marks multi so drain uses AppState panes.
        UiCommand cmd = UiCommand::questActive("MULTI", "active", 0, false, remaining, true);
        enqueueUi(cmd);
        return;
    }

    ActiveQuestRef active = m_appState.activeQuest();
    if (!active.active) return;

    QuestView view{};
    if (!m_appState.copyQuestView(active.childId, active.questId, view)) {
        // Anchor may have completed — pick any remaining incomplete cohort member for labels.
        // Use stack-light lookup (char[40]) — NEVER stack a 3.2KB ChildProfile on t_quest_sched!
        char nextChildId[domain::kMaxChildIdLen]{};
        if (!m_appState.findNextIncompleteCohortChild(active.questId, active.cohortStartTime,
                                                      nextChildId, sizeof(nextChildId),
                                                      nullptr, 0)) {
            return;
        }
        if (!m_appState.copyQuestView(nextChildId, active.questId, view)) return;
        m_appState.setActiveQuest(nextChildId, active.questId,
                                  active.activatedEpoch, active.deadlineEpoch,
                                  active.cohortStartTime);
        active = m_appState.activeQuest();
    }

    char label[64];
    bool showHeroAvatar = true;
    if (!m_appState.buildQuestExecutingLabel(active.childId, active.questId, label, sizeof(label),
                                            &showHeroAvatar)) {
        std::strncpy(label, view.childName, sizeof(label) - 1);
        label[sizeof(label) - 1] = '\0';
        showHeroAvatar = true;
    }

    const uint32_t remaining = (active.deadlineEpoch > currentEpoch)
        ? (active.deadlineEpoch - currentEpoch) : 0;
    m_lastCountdownSec = remaining;
    m_appState.setUiScreen(UiScreen::QuestActive);
    enqueueQuestCountdownUi(label, view.questName, view.points, view.hasVoiceNote,
                            remaining, showHeroAvatar);
}

bool TappyHeroesCoordinator::completeActiveQuestViaNfc(const char* childId, const char* nfcUid, uint32_t currentEpoch) {
    if (!childId) return false;
    const size_t slot = m_appState.findActiveSlotForChild(childId);
    if (slot == AppState::kNoActiveSlot) return false;
    ActiveQuestRef active{};
    if (!m_appState.activeQuestBySlot(slot, active) || !active.active) return false;

    if (active.deadlineEpoch != 0 && currentEpoch > active.deadlineEpoch) {
        timeoutActiveQuestAt(slot, currentEpoch);
        return false;
    }

    QuestView view{};
    if (!m_appState.copyQuestView(childId, active.questId, view)) return false;
    if (view.isCompleted) {
        TH_LOGLN("[Coordinator] Extra NFC tap ignored (this hero already finished)");
        return true;
    }

    uint32_t awarded = 0;
    if (!m_appState.markQuestCompleted(childId, active.questId, &awarded)) {
        return false;
    }

    m_bandSessionActive = true;
    m_alarmWakeActive = false;
    // Leave m_lastSessionWakeMs unchanged so a cohort mate can NFC-complete immediately
    // (re-arming the 2s gate here blocked sibling taps on dual quests).
    m_appState.setFocusedChildId(childId);

    // Hero Evolution: Geared plate + play latch when both slabs resident (else stock).
    char evoCongrats[64]{};
    {
        char classLabel[48]{};
        char congratsLine[64]{};
        if (m_appState.copyQuestEvolutionLabels(childId, active.questId, classLabel, sizeof(classLabel),
                                               congratsLine, sizeof(congratsLine))) {
            if (classLabel[0]) {
                std::snprintf(evoCongrats, sizeof(evoCongrats), "Hatched a %s!", classLabel);
            } else if (congratsLine[0]) {
                std::strncpy(evoCongrats, congratsLine, sizeof(evoCongrats) - 1);
            }
        }
    }
    const bool evolutionPlayed =
        tryPlayEvolutionOnComplete(childId, active.questId, evoCongrats);

    // Celebration uses current (post-complete) stage art — no evolve morph overlay.
    uint8_t celebrationStage = 1;
    char heroTypeAfter[domain::kMaxHeroTypeLen]{};
    char activeItemAfter[domain::kMaxCosmeticIdLen]{};
    const bool hadAfter = m_appState.copyChildStandbyFields(
        childId, nullptr, 0, heroTypeAfter, sizeof(heroTypeAfter),
        &celebrationStage, activeItemAfter, sizeof(activeItemAfter));
    celebrationStage = domain::clampHeroStage(celebrationStage);

    domain::HabitDefinition habit{
        200, domain::HabitCategory::CUSTOM, "", awarded, 0
    };
    std::strncpy(habit.name, view.questName, sizeof(habit.name) - 1);
    const bool ok = handleChoreCompleted(
        habit, currentEpoch, childId, nfcUid, false, true, celebrationStage,
        evolutionPlayed && evoCongrats[0] ? evoCongrats : nullptr);

    // Persist AppState kid balance after NFC award (SOT); do not mirror onto HeroProfile coins.
    saveHouseholdSnapshotToStorage();

    // Refresh Standby from post-complete stage — keep Geared plate if evolution played.
    if (hadAfter && !evolutionPlayed) {
        domain::ChildProfile after = domain::ChildProfile::makeEmpty();
        if (m_appState.getChildById(childId, after)) {
            applyHeroTypeForChild(after);
        } else if (m_display) {
            m_display->applyStandbyHeroType(heroTypeAfter, celebrationStage, activeItemAfter);
        }
    } else if (evolutionPlayed) {
        TH_LOGLN("[Evolution] Keeping Geared plate through celebration");
    }

    // Cloud outcome after local celebration is queued — never block the feel of the tap.
    publishQuestOutcome(childId, active.questId, nfcUid, currentEpoch, awarded, "completed");

    const size_t remaining = m_appState.cohortIncompleteCount(active.questId, active.cohortStartTime);
    if (remaining > 0) {
        // Re-anchor to a still-incomplete hero so Executing labels stay coherent.
        char nextId[domain::kMaxChildIdLen]{};
        char finishedName[domain::kMaxChildNameLen]{};
        char waitingName[domain::kMaxChildNameLen]{};
        uint8_t treatPct = 0;
        m_appState.getChildNameAndProgress(childId, finishedName, sizeof(finishedName), &treatPct);
        if (!m_appState.findNextIncompleteCohortChild(active.questId, active.cohortStartTime,
                                                      nextId, sizeof(nextId),
                                                      waitingName, sizeof(waitingName))) {
            std::strncpy(nextId, childId, sizeof(nextId) - 1);
            nextId[sizeof(nextId) - 1] = '\0';
        }
        m_appState.setActiveQuest(nextId, active.questId,
                                  active.activatedEpoch, active.deadlineEpoch,
                                  active.cohortStartTime);
        // Kid-facing cohort chip — dual-quest-workflow follow-up.
        if (m_display && finishedName[0] && waitingName[0]) {
            char detail[120];
            if (remaining == 1) {
                std::snprintf(detail, sizeof(detail),
                              "#F8FAFC %s#\n#38BDF8 %s done - %s still going!#",
                              view.questName[0] ? view.questName : "Quest",
                              finishedName, waitingName);
            } else {
                std::snprintf(detail, sizeof(detail),
                              "#F8FAFC %s#\n#38BDF8 %s done - %u heroes still going!#",
                              view.questName[0] ? view.questName : "Quest",
                              finishedName, static_cast<unsigned>(remaining));
            }
            m_display->setCelebrationDetail(detail);
        }
        // Force countdown UI refresh even if remaining seconds unchanged.
        m_lastCountdownSec = UINT32_MAX;
        refreshActiveQuestExecutingUi(currentEpoch);
        TH_LOGF("[Coordinator] Cohort continue: %u hero(s) left, deadline=%u unchanged\n",
                      static_cast<unsigned>(remaining),
                      static_cast<unsigned>(active.deadlineEpoch));
        return ok;
    }

    // Clear only this Executing slot — sibling unrelated panes may still be live.
    m_appState.clearActiveQuestAt(slot);
    m_lastCountdownSec = UINT32_MAX;
    advanceAfterQuestWindow(childId, currentEpoch);
    return ok;
}


void TappyHeroesCoordinator::enqueueQuestCountdownUi(const char* childName, const char* questName,
                                                   uint32_t points, bool hasVoice,
                                                   uint32_t remainingSec,
                                                   bool showHeroAvatar) {
    enqueueUi(UiCommand::questActive(childName, questName, points, hasVoice, remainingSec,
                                     showHeroAvatar));
}

void TappyHeroesCoordinator::publishQuestOutcome(const char* childId, const char* questId,
                                               const char* nfcUid, uint32_t currentEpoch,
                                               uint32_t points, const char* outcome) {
    if (!questId || questId[0] == '\0') return;

    // Always enqueue to the durable NVS outbox first. Mark synced only after
    // QUEST_OUTCOME_ACK from the PWA — MQTT QoS1 alone does not mean the app received it.
    domain::CompletedTaskRecord record{};
    record.recordId = m_nextRecordId++;
    record.habitId = 0;
    record.completionEpoch = currentEpoch;
    record.earnedPoints = points;
    record.status = domain::TaskStatus::COMPLETED_LOCAL;
    record.syncedWithCloud = 0;
    if (childId && childId[0]) {
        std::strncpy(record.childId, childId, sizeof(record.childId) - 1);
        record.childId[sizeof(record.childId) - 1] = '\0';
    }
    if (nfcUid && nfcUid[0]) {
        std::strncpy(record.nfcUid, nfcUid, sizeof(record.nfcUid) - 1);
        record.nfcUid[sizeof(record.nfcUid) - 1] = '\0';
    }
    std::strncpy(record.questId, questId, sizeof(record.questId) - 1);
    record.questId[sizeof(record.questId) - 1] = '\0';
    std::strncpy(record.outcome, outcome && outcome[0] ? outcome : "unknown",
                 sizeof(record.outcome) - 1);
    record.outcome[sizeof(record.outcome) - 1] = '\0';

    if (m_storage) {
        if (!m_storage->appendTaskRecord(record)) {
            if (m_storage->isOutboxBacklogFull()) {
                TH_LOGF("[Coordinator] !!! SYNC BACKLOG FULL - outcome record_id=%u not queued "
                        "(older unsent outcomes kept); publishing live only\n",
                        static_cast<unsigned>(record.recordId));
            } else {
                TH_LOGLN("[Coordinator] WARN: failed to persist quest outcome outbox row");
            }
        }
    }

    if (tryPublishOutcomeRecord(record)) {
        TH_LOGF("[Coordinator] Quest outcome '%s' published (awaiting ACK) record_id=%u\n",
                      record.outcome, static_cast<unsigned>(record.recordId));
    } else {
        TH_LOGF("[Coordinator] Quest outcome '%s' queued offline record_id=%u\n",
                      record.outcome, static_cast<unsigned>(record.recordId));
    }
}

bool TappyHeroesCoordinator::tryPublishOutcomeRecord(const domain::CompletedTaskRecord& record) {
    if (!m_cloud || !m_cloud->isConnected()) return false;

    char taskIdBuf[48];
    if (record.questId[0] != '\0') {
        std::strncpy(taskIdBuf, record.questId, sizeof(taskIdBuf) - 1);
        taskIdBuf[sizeof(taskIdBuf) - 1] = '\0';
    } else {
        std::snprintf(taskIdBuf, sizeof(taskIdBuf), "%u", static_cast<unsigned>(record.habitId));
    }

    const char* outcome = record.outcome[0] ? record.outcome : "unknown";
    const bool isTimeout = std::strcmp(outcome, "timeout") == 0;
    const bool isCompleted = std::strcmp(outcome, "completed") == 0;

    uint32_t currentPts = 0;
    if (record.childId[0] != '\0') {
        currentPts = m_appState.getChildPoints(record.childId);
    }

    char eventId[hfmp::kOutcomeEventIdCap];
    formatOutcomeEventId(record.recordId, eventId, sizeof(eventId));

    char payloadBuf[hfmp::kPayloadCap];
    const int n = hfmp::formatOutcomeWithEventId(
        payloadBuf, sizeof(payloadBuf), record.recordId, eventId, m_cloud->getHubId(),
        record.childId, taskIdBuf, record.nfcUid, record.completionEpoch, record.earnedPoints,
        currentPts, outcome, isTimeout ? "UNDONE" : "COMPLETED", isCompleted);
    if (n < 0 || static_cast<size_t>(n) >= sizeof(payloadBuf)) {
        return false;
    }

    return publishHfmpEvt(payloadBuf);
}

void TappyHeroesCoordinator::ensureOutboxEventEpoch() {
    if (m_outboxEventEpoch != 0) return;
    uint32_t epoch = 0;
    if (m_storage && m_storage->loadOutboxEpoch(epoch) && epoch != 0) {
        m_outboxEventEpoch = epoch;
        return;
    }
    while (epoch == 0) {
#if defined(ARDUINO)
        epoch = static_cast<uint32_t>(esp_random());
#else
        std::random_device rd;
        epoch = static_cast<uint32_t>(rd());
#endif
    }
    m_outboxEventEpoch = epoch;
    const bool saved = m_storage && m_storage->saveOutboxEpoch(epoch);
    TH_LOGF("[Coordinator] Outbox event epoch minted %08x (persisted=%d)\n",
            static_cast<unsigned>(epoch), saved ? 1 : 0);
}

void TappyHeroesCoordinator::formatOutcomeEventId(uint32_t recordId, char* out, size_t outLen) {
    ensureOutboxEventEpoch();
    const uint32_t legacyCeiling = m_storage ? m_storage->getLegacyEventIdCeiling() : 0;
    const char* hub = (m_cloud && m_cloud->getHubId()) ? m_cloud->getHubId() : "";
    hfmp::formatOutcomeEventId(out, outLen, hub, m_outboxEventEpoch, recordId, legacyCeiling);
}

void TappyHeroesCoordinator::timeoutActiveQuest(uint32_t currentEpoch) {
    // Compat: timeout the first active slot.
    for (size_t slot = 0; slot < AppState::kMaxActiveQuests; ++slot) {
        ActiveQuestRef active{};
        if (m_appState.activeQuestBySlot(slot, active)) {
            timeoutActiveQuestAt(slot, currentEpoch);
            return;
        }
    }
}

bool TappyHeroesCoordinator::recordActiveQuestTimeoutAt(size_t slot, uint32_t currentEpoch,
                                                        QuestView& view, char* lastChildId,
                                                        size_t lastChildIdLen) {
    ActiveQuestRef active{};
    if (!m_appState.activeQuestBySlot(slot, active) || !active.active) return false;

    char questId[domain::kMaxQuestIdLen]{};
    std::strncpy(questId, active.questId, sizeof(questId) - 1);
    const uint32_t cohortStart = active.cohortStartTime;

    view = QuestView{};
    m_appState.copyQuestView(active.childId, questId, view);

    // Suppress this occurrence even if a child's startTime already drifted mid-window
    // (otherwise collectDueQuests / sync re-opens Executing and looks "stuck").
    const uint32_t occurrenceStart =
        cohortStart != 0 ? cohortStart : (view.startTime != 0 ? view.startTime : 0);
    if (occurrenceStart != 0) {
        m_appState.rememberTimedOutOccurrence(questId, occurrenceStart, currentEpoch);
        m_appState.removePendingForCohort(questId, occurrenceStart);
    }

    // Time out every remaining incomplete assignee in this shared window.
    std::strncpy(lastChildId, active.childId, lastChildIdLen - 1);
    lastChildId[lastChildIdLen - 1] = '\0';
    auto* scratch = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
    if (scratch) {
        for (size_t i = 0; i < m_appState.childCount(); ++i) {
            if (!m_appState.getChildByIndex(i, *scratch)) continue;
            const domain::QuestInfo* q = scratch->findQuestById(questId);
            if (!q || q->isCompleted) continue;
            if (cohortStart != 0 && q->startTime != cohortStart) continue;
            if (cohortStart == 0 && std::strcmp(scratch->childId, active.childId) != 0) continue;

            m_appState.markQuestTimedOut(scratch->childId, questId, currentEpoch);
            publishQuestOutcome(scratch->childId, questId, nullptr, currentEpoch, 0, "timeout");
            std::strncpy(lastChildId, scratch->childId, lastChildIdLen - 1);
            lastChildId[lastChildIdLen - 1] = '\0';
            if (!view.questName[0]) {
                m_appState.copyQuestView(scratch->childId, questId, view);
            }
        }
        std::free(scratch);
    }

    m_appState.clearActiveQuestAt(slot);
    m_lastCountdownSec = UINT32_MAX;
    // Persist rolled/zeroed start_time so reboot cannot revive the timed-out window.
    saveHouseholdSnapshotToStorage();
    return true;
}

size_t TappyHeroesCoordinator::timeoutAllActiveQuestsForSleep(uint32_t currentEpoch) {
    size_t timedOut = 0;
    for (size_t slot = 0; slot < AppState::kMaxActiveQuests; ++slot) {
        ActiveQuestRef active{};
        if (!m_appState.activeQuestBySlot(slot, active) || !active.active) continue;
        char questId[domain::kMaxQuestIdLen]{};
        std::strncpy(questId, active.questId, sizeof(questId) - 1);
        QuestView view{};
        char lastChildId[domain::kMaxChildIdLen]{};
        if (recordActiveQuestTimeoutAt(slot, currentEpoch, view, lastChildId, sizeof(lastChildId))) {
            ++timedOut;
            TH_LOGF("[Coordinator] Quest TIMEOUT (sleep): quest=%s (%s) cohortStart=%u slot=%u\n",
                    questId, view.questName, static_cast<unsigned>(active.cohortStartTime),
                    static_cast<unsigned>(slot));
        }
    }
    if (timedOut > 0) {
        m_missOverlayPending = false;
        m_missAdvanceChildId[0] = '\0';
    }
    return timedOut;
}

void TappyHeroesCoordinator::timeoutActiveQuestAt(size_t slot, uint32_t currentEpoch) {
    ActiveQuestRef active{};
    if (!m_appState.activeQuestBySlot(slot, active) || !active.active) return;
    char questId[domain::kMaxQuestIdLen]{};
    std::strncpy(questId, active.questId, sizeof(questId) - 1);
    const uint32_t cohortStart = active.cohortStartTime;
    QuestView view{};
    char lastChildId[domain::kMaxChildIdLen]{};
    if (!recordActiveQuestTimeoutAt(slot, currentEpoch, view, lastChildId, sizeof(lastChildId))) return;

    if (m_audio && !m_quietTimeActive) {
        // Warm spoken encourage — not the harsh cooldown buzz.
        // Miss-overlay hold waits for isPlaying() to clear before household return.
        m_audio->playCue(hal::AudioCue::STOCK_ENCOURAGE);
    }

    // Leave QuestActive immediately so sync/scheduler cannot treat the glass as live
    // Executing during the miss overlay (zombie uiScreen → auto-wake loop).
    m_appState.setUiScreen(UiScreen::BootLoading);
    if (lastChildId[0]) {
        m_appState.setFocusedChildId(lastChildId);
    }
    enqueueLoadingReadyPrompt();

    enqueueUi(UiCommand::questMissed(view.questName[0] ? view.questName : "Quest"));
    m_missOverlayPending = true;
    // Min readable hold (~4s); stay longer if encourage is still speaking.
    m_missOverlayUntilEpoch = currentEpoch + 4;
    // Hard cap so a stuck isPlaying() cannot park the board forever.
    m_missOverlayMaxEpoch = currentEpoch + 12;
    std::strncpy(m_missAdvanceChildId, lastChildId, sizeof(m_missAdvanceChildId) - 1);
    m_missAdvanceChildId[sizeof(m_missAdvanceChildId) - 1] = '\0';

    TH_LOGF("[Coordinator] Quest TIMEOUT (undone): quest=%s (%s) cohortStart=%u slot=%u remainSlots=%u\n",
                  questId, view.questName, static_cast<unsigned>(cohortStart),
                  static_cast<unsigned>(slot),
                  static_cast<unsigned>(m_appState.activeQuestCount()));
}

bool TappyHeroesCoordinator::handleAudioPromptJson(const char* json) {
    if (!json) return false;
    TH_LOGLN("[Coordinator] Processing audio/prompt (metadata only - no WAV on MQTT)...");

    // Extract optional fields with tiny stack locals.
    char voiceNoteId[40]{};
    char cdnUrl[256]{};

    auto extractQuoted = [](const char* src, const char* key, char* dest, size_t destSize) -> bool {
        if (!src || !key || !dest || destSize == 0) return false;
        dest[0] = '\0';
        const char* p = std::strstr(src, key);
        if (!p) return false;
        const char* colon = std::strchr(p, ':');
        if (!colon) return false;
        const char* open = std::strchr(colon, '\"');
        if (!open) return false;
        const char* close = std::strchr(open + 1, '\"');
        if (!close) return false;
        size_t len = static_cast<size_t>(close - (open + 1));
        if (len >= destSize) len = destSize - 1;
        std::memcpy(dest, open + 1, len);
        dest[len] = '\0';
        return dest[0] != '\0';
    };

    extractQuoted(json, "\"voice_note_id\"", voiceNoteId, sizeof(voiceNoteId));
    if (!voiceNoteId[0]) {
        extractQuoted(json, "\"prompt_id\"", voiceNoteId, sizeof(voiceNoteId));
    }
    // Prefer wav_cdn_url (contract); accept legacy cdn_url / url aliases.
    extractQuoted(json, "\"wav_cdn_url\"", cdnUrl, sizeof(cdnUrl));
    if (!cdnUrl[0]) {
        extractQuoted(json, "\"cdn_url\"", cdnUrl, sizeof(cdnUrl));
    }
    if (!cdnUrl[0]) {
        extractQuoted(json, "\"url\"", cdnUrl, sizeof(cdnUrl));
    }

    if (voiceNoteId[0]) {
        std::strncpy(m_lastVoiceNoteId, voiceNoteId, sizeof(m_lastVoiceNoteId) - 1);
        m_lastVoiceNoteId[sizeof(m_lastVoiceNoteId) - 1] = '\0';
    }
    if (cdnUrl[0]) {
        rememberVoiceCdnUrl(voiceNoteId[0] ? voiceNoteId : nullptr, cdnUrl);
        saveVoiceCdnCacheToStorage();
        TH_LOGF("[Coordinator] Cached voice CDN URL (%u chars) note=%s\n",
                      static_cast<unsigned>(std::strlen(cdnUrl)),
                      m_lastVoiceNoteId[0] ? m_lastVoiceNoteId : "(none)");
    } else {
        TH_LOGLN("[Coordinator] audio/prompt without wav_cdn_url - stub until CDN upload");
    }

    // Reject accidental base64 / embedded audio in MQTT (hard size guard).
    if (std::strstr(json, "data:audio") || std::strstr(json, "\"wav_base64\"")) {
        TH_LOGLN("[Coordinator] REJECTED embedded audio on MQTT - use HTTPS CDN only");
        return false;
    }

    // Never auto-play on sync/prompt — voice plays at T−3min or Dashboard tap only.
    (void)std::strstr(json, "\"auto_play\""); // accepted in payload for compat; ignored
    return true;
}

bool TappyHeroesCoordinator::handleFactoryResetJson(const char* json) {
    if (!json) return false;
    TH_LOGLN("[Coordinator] *** FACTORY RESET COMMAND RECEIVED ***");

    // Validate action field
    if (!std::strstr(json, "\"factory_reset\"") && !hfmp::hasKind(json, "factory_reset")) {
        TH_LOGLN("[Coordinator] Factory reset rejected - missing 'factory_reset' action");
        return false;
    }

    char requestId[48]{};
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);

    // 1. Pre-mint the next epoch and flush ACK + retained unpaired state BEFORE tearing down Wi-Fi.
    char nextEpoch[48]{};
    PairingCrypto::generatePairEpoch(nextEpoch, sizeof(nextEpoch));
    if (m_cloud && m_cloud->isConnected()) {
        clearAllParentSeatsAndLock(/*bumpGeneration=*/true);
        std::strncpy(m_pairEpoch, nextEpoch, sizeof(m_pairEpoch) - 1);
        m_pairEpoch[sizeof(m_pairEpoch) - 1] = '\0';
        m_hubCmdKey[0] = '\0';
        m_seatRev = 0;
        clearRetainedRevocationTopic();
        publishHubPairingAck("FACTORY_RESET_ACK", requestId[0] ? requestId : "factory_reset",
                             true, "factory_reset");
        m_cloud->setPairingTelemetry(m_pairEpoch, false);
        publishRetainedPairingState();
#if defined(ARDUINO) || defined(TH_HUB_SIM)
        const uint32_t t0 = millis();
        while ((millis() - t0) < 300u) {
            m_cloud->loop();
            delay(20);
        }
#endif
    }

    // 2. Execute full Zero-Leak wipe (erases Wi-Fi STA credentials on device).
    const bool wipedOk = wipeHouseholdState(/*keepWifi=*/false, /*publishUnpaired=*/false);
    if (m_storage && nextEpoch[0]) {
        std::strncpy(m_pairEpoch, nextEpoch, sizeof(m_pairEpoch) - 1);
        m_pairEpoch[sizeof(m_pairEpoch) - 1] = '\0';
        m_storage->savePairEpoch(m_pairEpoch);
    }

    // 3. Visual feedback before reboot.
    enqueueUi(UiCommand::loadingText("Factory Reset - Restarting..."));
    enqueueUi(UiCommand::make(UiCommandType::ShowLoading));
    drainUiQueue();

    // 4. Brief delay for visual feedback, then hard restart.
    //    On reboot, no WiFi credentials will be found in NVS, so the hub
    //    will automatically enter SoftAP provisioning mode (Kiddoji-Setup-XXXX).
#if defined(ARDUINO)
    if (m_display) m_display->update();
    delay(1500);
    ESP.restart();
#endif

    return wipedOk;
}

static constexpr char kDefaultOtaManifestUrl[] = "https://cdn.kiddoji.com/ota/manifest.json";

bool TappyHeroesCoordinator::handleFirmwareUpdateJson(const char* json) {
    if (!json) return false;
    // Legacy action strings OR HFMP kind (PWA dual-emits both on /cmd).
    if (!std::strstr(json, "\"FIRMWARE_UPDATE\"") && !std::strstr(json, "\"firmware_update\"") &&
        !hfmp::hasKind(json, "ota_start")) {
        return false;
    }

    char requestId[48]{};
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);

    if (!m_ota) {
        publishFirmwareUpdateAck(requestId, false, "ota_unavailable");
        TH_LOGLN("[Coordinator] FIRMWARE_UPDATE rejected - no OTA engine");
        return false;
    }
    if (m_pendingOtaUrl[0] != '\0') {
        publishFirmwareUpdateAck(requestId, false, "ota_busy");
        TH_LOGLN("[Coordinator] FIRMWARE_UPDATE rejected - update already queued");
        return false;
    }

    char url[256]{};
    // Prefer explicit fields; fall back to CDN manifest for one-tap parent updates.
    if (!extractJsonStringField(json, "url", url, sizeof(url)) || url[0] == '\0') {
        extractJsonStringField(json, "download_url", url, sizeof(url));
    }
    if (url[0] == '\0') {
        extractJsonStringField(json, "manifest_url", url, sizeof(url));
    }
    if (url[0] == '\0') {
        std::strncpy(url, kDefaultOtaManifestUrl, sizeof(url) - 1);
    }

    // Reject non-http(s) schemes.
    if (std::strncmp(url, "https://", 8) != 0 && std::strncmp(url, "http://", 7) != 0) {
        publishFirmwareUpdateAck(requestId, false, "bad_url");
        TH_LOGLN("[Coordinator] FIRMWARE_UPDATE rejected - URL must be http(s)");
        return false;
    }

    const bool isManifest =
        std::strstr(url, ".json") != nullptr ||
        std::strstr(url, "manifest") != nullptr;

    std::strncpy(m_pendingOtaUrl, url, sizeof(m_pendingOtaUrl) - 1);
    m_pendingOtaUrl[sizeof(m_pendingOtaUrl) - 1] = '\0';
    m_pendingOtaIsManifest = isManifest;
    std::strncpy(m_pendingOtaRequestId, requestId, sizeof(m_pendingOtaRequestId) - 1);
    m_pendingOtaRequestId[sizeof(m_pendingOtaRequestId) - 1] = '\0';

    // Flip the glass to the Magic upgrade overlay immediately on accept — before
    // MQTT drain / HTTPS pause — so Nest (or energy-saving) is never the wrong image
    // while the PWA already shows "Starting update…".
    if (m_display) {
        m_display->showOtaProgress(0, "Pouring in magic... don't unplug!");
    }
    // Live progress while MQTT is still up (ESP32 will pause MQTTS for the binary).
    publishOtaProgress(requestId, 0, "Pouring in magic... don't unplug!", "downloading");

    // ACK ok=true immediately so the companion PWA receives confirmation
    // without hanging on "Starting update..." while the download / flash proceeds.
    publishFirmwareUpdateAck(requestId, true,
                             isManifest ? "downloading" : "downloading_binary");
    TH_LOGF("[Coordinator] FIRMWARE_UPDATE accepted (%s): %s\n",
                  isManifest ? "manifest" : "binary", m_pendingOtaUrl);
    return true;
}

void TappyHeroesCoordinator::publishFirmwareUpdateAck(const char* requestId, bool ok,
                                                      const char* reason) {
    publishHubPairingAck("FIRMWARE_UPDATE_ACK",
                         requestId && requestId[0] ? requestId : "",
                         ok,
                         reason);
#if defined(ARDUINO)
    // Yield to the FreeRTOS scheduler so the MQTT network task can transmit
    // the enqueued ACK before any heavy network or flash operations.
    vTaskDelay(pdMS_TO_TICKS(100));
#endif
}

void TappyHeroesCoordinator::publishOtaProgress(const char* requestId, uint8_t percent,
                                                const char* status, const char* stage) {
    if (!m_cloud || !m_cloud->isConnected()) return;

    char payload[hfmp::kPayloadCap];
    if (hfmp::formatOtaProgress(payload, sizeof(payload), requestId,
                                m_cloud->getHubId(), m_cloud->getHouseholdId(),
                                m_cloud->getCurrentEpoch(), percent, status, stage) < 0) {
        return;
    }

    // QoS 0 telemetry is lightweight and avoids outbox queue contention
    (void)publishHfmpEvt(payload, 0);
}

namespace {
bool hasSufficientTlsMemory() {
    // Arduino-ESP32 mbedTLS allocates SSL context and TLS packet buffers in internal DRAM
    // (MALLOC_CAP_INTERNAL, ~45KB per TLS session). PSRAM presence does NOT expand internal DRAM.
    // When MQTTS is active, free internal DRAM drops to ~30KB with high fragmentation,
    // causing concurrent WiFiClientSecure HTTPS connections to fail with download_connect_failed.
    // Therefore, always pause MQTTS during OTA download on embedded ESP32 targets.
#if defined(ESP_PLATFORM) || defined(ARDUINO_ARCH_ESP32)
    return false;
#else
    return true;
#endif
}

/** After pauseBrokerForHeavyHttps + resume, wait for MQTTS before publishing ACKs. */
bool waitBrokerConnected(hal::ICloudTransport* cloud, uint32_t timeoutMs) {
    if (!cloud) return false;
    if (cloud->isConnected()) return true;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t start = millis();
    while ((millis() - start) < timeoutMs) {
        cloud->loop();
        if (cloud->isConnected()) return true;
        delay(20);
    }
#else
    (void)timeoutMs;
#endif
    return cloud->isConnected();
}
} // namespace

void TappyHeroesCoordinator::drainPendingOtaUpdate() {
    if (m_pendingOtaUrl[0] == '\0' || !m_ota) return;

    char url[256];
    char requestId[48];
    const bool isManifest = m_pendingOtaIsManifest;
    std::strncpy(url, m_pendingOtaUrl, sizeof(url) - 1);
    url[sizeof(url) - 1] = '\0';
    std::strncpy(requestId, m_pendingOtaRequestId, sizeof(requestId) - 1);
    requestId[sizeof(requestId) - 1] = '\0';
    m_pendingOtaUrl[0] = '\0';
    m_pendingOtaRequestId[0] = '\0';
    m_pendingOtaIsManifest = false;

    TH_LOGF("[Coordinator] Starting OTA (%s): %s\n", isManifest ? "manifest" : "binary", url);

    // Keep / re-assert the Magic upgrade overlay (also shown on accept). Otherwise Nest
    // or energy-saving brightness 0 can leave the wrong image while the phone shows progress.
    if (m_display) {
        m_display->showOtaProgress(0, "Pouring in magic... don't unplug!");
    }

    const bool needPause = !hasSufficientTlsMemory();

    const char* binaryUrl = url;
    char resolved[256]{};
    char expectedSha[65]{};
    uint32_t expectedBytes = 0;
    bool brokerPaused = false;

    // Emit one more live progress tick while MQTTS is still up, then pause for HTTPS.
    if (needPause && m_cloud && m_cloud->isConnected()) {
        publishOtaProgress(requestId, 5, "Pouring in magic... don't unplug!", "downloading");
#if defined(ARDUINO)
        vTaskDelay(pdMS_TO_TICKS(120));
#endif
    }

    if (isManifest) {
        if (needPause && m_cloud) {
            m_cloud->pauseBrokerForHeavyHttpsReason("ota_manifest");
            brokerPaused = true;
#if defined(ARDUINO)
            vTaskDelay(pdMS_TO_TICKS(400));
#endif
        }
        hal::OtaManifest manifest{};
        if (!m_ota->checkForUpdate(url, manifest) || manifest.downloadUrl[0] == '\0') {
            const char* err = m_ota->getLastError();
            if (brokerPaused && m_cloud) {
                m_cloud->resumeBrokerAfterHeavyHttps();
                (void)waitBrokerConnected(m_cloud, 15000);
            }
            const char* failReason = err && err[0] ? err : "manifest_failed";
            publishOtaProgress(requestId, 0, failReason, "failed");
            publishFirmwareUpdateAck(requestId, false, failReason);
            TH_LOGF("[Coordinator] OTA manifest failed: %s\n", failReason);
            if (m_display) m_display->hideOtaProgress();
            return;
        }
        std::strncpy(resolved, manifest.downloadUrl, sizeof(resolved) - 1);
        binaryUrl = resolved;
        std::memcpy(expectedSha, manifest.sha256, sizeof(expectedSha) - 1);
        expectedBytes = manifest.sizeBytes;
        TH_LOGF("[Coordinator] OTA resolved binary: %s (v%s)\n",
                      binaryUrl, manifest.version[0] ? manifest.version : "?");
    }

    if (!brokerPaused && needPause && m_cloud) {
#if defined(ARDUINO)
        vTaskDelay(pdMS_TO_TICKS(100));
#endif
        m_cloud->pauseBrokerForHeavyHttpsReason("ota_binary");
        brokerPaused = true;
#if defined(ARDUINO)
        // Let MQTTS teardown free internal DRAM before WiFiClientSecure begins —
        // otherwise download_connect_failed is common and the glass never leaves Nest/Executing.
        vTaskDelay(pdMS_TO_TICKS(400));
#endif
    }

    // When MQTT stays up (sim / ample TLS heap), stream live percent to the PWA.
    if (!brokerPaused) {
        publishOtaProgress(requestId, 10, "Pouring in magic... don't unplug!", "downloading");
    }

    // Pass live progress callback to the OTA engine
    char reqIdCopy[48]{};
    std::strncpy(reqIdCopy, requestId, sizeof(reqIdCopy) - 1);
    auto progressCb = [this, reqIdCopy, needPause](uint8_t percent, const char* msg) {
        if (!needPause && m_cloud && m_cloud->isConnected()) {
            const char* stage = (percent >= 100) ? "restarting" : "downloading";
            publishOtaProgress(reqIdCopy, percent, msg, stage);
        }
    };

    // performUpdate shows progress UI, flashes, and reboots on success.
    if (!m_ota->performUpdateVerified(binaryUrl, expectedSha, expectedBytes, progressCb)) {
        const char* err = m_ota->getLastError();
        if (needPause && m_cloud) {
            m_cloud->resumeBrokerAfterHeavyHttps();
            (void)waitBrokerConnected(m_cloud, 15000);
        }
        const char* failReason = err && err[0] ? err : "download_failed";
        // Real-time failure to the PWA (stage=failed) before / with the NACK.
        publishOtaProgress(requestId, 0, failReason, "failed");
        publishFirmwareUpdateAck(requestId, false, failReason);
        TH_LOGF("[Coordinator] OTA performUpdate failed: %s\n", failReason);
        if (m_display) {
            char failMsg[96];
            snprintf(failMsg, sizeof(failMsg), "Failed: %s", failReason);
            m_display->showOtaProgress(0, failMsg);
#if defined(ARDUINO)
            vTaskDelay(pdMS_TO_TICKS(3000));
#endif
            m_display->hideOtaProgress();
        }
        // Restore Executing if a quest was active when OTA stole the glass.
#if defined(ARDUINO) || defined(TH_HUB_SIM)
        refreshActiveQuestExecutingUi(m_cloud ? m_cloud->getCurrentEpoch() : 0);
#endif
    }
}

void TappyHeroesCoordinator::drainOfflineSyncQueue() {
    if (!m_cloud || !m_cloud->isConnected() || !m_storage) return;

    domain::CompletedTaskRecord records[8];
    size_t count = m_storage->getUnsyncedRecords(records, 8);
    if (count == 0) return;

    TH_LOGF("[Coordinator] Draining %u unsynced quest-outcome record(s) (awaiting ACK)...\n",
                  static_cast<unsigned>(count));

    for (size_t i = 0; i < count; ++i) {
        // Do not mark synced on publish — PWA must ACK with QUEST_OUTCOME_ACK.
        if (tryPublishOutcomeRecord(records[i])) {
            TH_LOGF("[Coordinator] Re-published outbox record_id=%u quest=%s\n",
                          static_cast<unsigned>(records[i].recordId),
                          records[i].questId[0] ? records[i].questId : "(legacy)");
        }
    }
}

void TappyHeroesCoordinator::onMqttConnected() {
    TH_LOGLN("[Coordinator] MQTT connected - flushing quest-outcome outbox");
    publishRetainedPairingState();
    m_lastSyncDrainMs = 0;
    drainOfflineSyncQueue();
}

bool TappyHeroesCoordinator::handleQuestOutcomeAckJson(const char* json) {
    if (!json || !m_storage) return false;
    if (!std::strstr(json, "QUEST_OUTCOME_ACK")) return false;

    const char* key = std::strstr(json, "\"record_id\"");
    if (!key) return false;
    const char* colon = std::strchr(key, ':');
    if (!colon) return false;
    const uint32_t recordId = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
    if (recordId == 0) return false;

    // An ACK echoing another epoch's event_id (pre-reset hub life) must not clear a new row.
    // Bare "evt-qout-<n>" is the legacy/fallback form older PWAs synthesize: accept it.
    char ackEventId[hfmp::kOutcomeEventIdCap]{};
    if (extractJsonStringField(json, "event_id", ackEventId, sizeof(ackEventId)) &&
        std::strncmp(ackEventId, "evt-qout-", 9) == 0 &&
        ackEventId[9 + std::strspn(ackEventId + 9, "0123456789")] != '\0') {
        char expected[hfmp::kOutcomeEventIdCap]{};
        formatOutcomeEventId(recordId, expected, sizeof(expected));
        if (std::strcmp(ackEventId, expected) != 0) {
            TH_LOGF("[Coordinator] QUEST_OUTCOME_ACK ignored - event_id %s != %s\n", ackEventId,
                    expected);
            return false;
        }
    }

    if (m_storage->markRecordSyncedById(recordId)) {
        TH_LOGF("[Coordinator] QUEST_OUTCOME_ACK - marked record_id=%u synced\n",
                      static_cast<unsigned>(recordId));
        return true;
    }
    TH_LOGF("[Coordinator] QUEST_OUTCOME_ACK for unknown record_id=%u\n",
                  static_cast<unsigned>(recordId));
    return false;
}

bool TappyHeroesCoordinator::handleSyncHandshakeRequestJson(const char* json) {
    if (!json || !m_cloud || !m_cloud->isConnected()) return false;

    char requestId[48]{};
    if (!hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField)) {
        std::strncpy(requestId, "handshake_auto", sizeof(requestId) - 1);
    }

    char clientId[64]{};
    const bool hasClientId = hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    const bool hasOwner = (m_ownerClientId[0] != '\0');
    const int senderSeat = hasClientId ? seatIndexForClientId(clientId) : -1;

    // Reject non-owner clients if hub is already claimed
    if (hasOwner && senderSeat < 0) {
        TH_LOGF("[Coordinator] SYNC_HANDSHAKE rejected - client_id '%s' is not a paired parent\n",
                hasClientId ? clientId : "(none)");
        char resp[512];
        const uint32_t currentApplied = m_appState.appliedConfigVersion();
        const uint32_t latestRecId = (m_nextRecordId > 1) ? (m_nextRecordId - 1) : 0;
        std::snprintf(resp, sizeof(resp),
            "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"sync\",\"kind\":\"handshake_ack\","
            "\"id\":\"hs_%s\",\"corr\":\"%s\","
            "\"action\":\"SYNC_HANDSHAKE_RESPONSE\",\"request_id\":\"%s\",\"hub_id\":\"%s\","
            "\"household_id\":\"%s\",\"firmware_version\":\"%s\",\"applied_config_version\":%u,\"rev\":%u,"
            "\"latest_record_id\":%u,\"timestamp\":%u,\"ts\":%u,"
            "\"ok\":false,\"paired\":false,\"reason\":\"not_owner\",\"pending_records\":[]}",
            requestId, requestId, requestId,
            m_cloud->getHubId() ? m_cloud->getHubId() : "",
            m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "",
            TH_FIRMWARE_VERSION,
            static_cast<unsigned>(currentApplied),
            static_cast<unsigned>(currentApplied),
            static_cast<unsigned>(latestRecId),
            static_cast<unsigned>(time(nullptr)),
            static_cast<unsigned>(time(nullptr)));
        // QoS 1 — presence probes must receive a reply on real hardware.
        publishHfmpEvt(resp, 1);
        return true;
    }

    // Reject handshake if hub is completely unpaired
    if (!hasOwner) {
        TH_LOGLN("[Coordinator] SYNC_HANDSHAKE rejected - hub has no owner (unpaired)");
        char resp[512];
        const uint32_t currentApplied = m_appState.appliedConfigVersion();
        const uint32_t latestRecId = (m_nextRecordId > 1) ? (m_nextRecordId - 1) : 0;
        std::snprintf(resp, sizeof(resp),
            "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"sync\",\"kind\":\"handshake_ack\","
            "\"id\":\"hs_%s\",\"corr\":\"%s\","
            "\"action\":\"SYNC_HANDSHAKE_RESPONSE\",\"request_id\":\"%s\",\"hub_id\":\"%s\","
            "\"household_id\":\"%s\",\"firmware_version\":\"%s\",\"applied_config_version\":%u,\"rev\":%u,"
            "\"latest_record_id\":%u,\"timestamp\":%u,\"ts\":%u,"
            "\"ok\":false,\"paired\":false,\"reason\":\"not_paired\",\"pending_records\":[]}",
            requestId, requestId, requestId,
            m_cloud->getHubId() ? m_cloud->getHubId() : "",
            m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "",
            TH_FIRMWARE_VERSION,
            static_cast<unsigned>(currentApplied),
            static_cast<unsigned>(currentApplied),
            static_cast<unsigned>(latestRecId),
            static_cast<unsigned>(time(nullptr)),
            static_cast<unsigned>(time(nullptr)));
        publishHfmpEvt(resp, 1);
        return true;
    }

    uint32_t pwaConfigVersion = 0;
    (void)extractConfigVersion(json, pwaConfigVersion);

    // App open / reconnect — refresh glass clock from phone without waiting for quest sync.
    applyPhoneWallClockFromJson(json);
    updateSeatDisplayNameFromJson(json);

    // Ownership is Pair-QR + HUB_CLAIM only — never adopt client_id from handshake.

    // Paged outbox replay: the PWA walks pages with after_record_id until more=false.
    uint32_t afterRecordId = 0;
    if (const char* afterKey = std::strstr(json, "\"after_record_id\"")) {
        if (const char* colon = std::strchr(afterKey, ':')) {
            afterRecordId = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
        }
    }

    // One extra row beyond the page cap detects "more" without a second scan.
    constexpr size_t kHandshakePageRecords = 16;
    constexpr size_t kHandshakeRespCap = 4096;
    constexpr size_t kHandshakeRecCap = 384;
    domain::CompletedTaskRecord* records = static_cast<domain::CompletedTaskRecord*>(
        std::malloc(sizeof(domain::CompletedTaskRecord) * (kHandshakePageRecords + 1)));
    char* resp = static_cast<char*>(std::malloc(kHandshakeRespCap));
    if (!records || !resp) {
        std::free(records);
        std::free(resp);
        TH_LOGLN("[Coordinator] SYNC_HANDSHAKE - OOM building response");
        return false;
    }
    size_t fetchedCount = 0;
    if (m_storage) {
        fetchedCount = m_storage->getUnsyncedRecordsAfter(afterRecordId, records, kHandshakePageRecords + 1);
    }

    const uint32_t currentApplied = m_appState.appliedConfigVersion();
    const uint32_t latestRecId = (m_nextRecordId > 1) ? (m_nextRecordId - 1) : 0;

    int headerLen = std::snprintf(resp, kHandshakeRespCap,
        "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"sync\",\"kind\":\"handshake_ack\","
        "\"id\":\"hs_%s\",\"corr\":\"%s\","
        "\"action\":\"SYNC_HANDSHAKE_RESPONSE\",\"request_id\":\"%s\",\"hub_id\":\"%s\","
        "\"household_id\":\"%s\",\"firmware_version\":\"%s\",\"applied_config_version\":%u,\"rev\":%u,"
        "\"applied_lock_epoch\":%u,\"household_gen\":%u,\"seat\":%d,"
        "\"latest_record_id\":%u,\"timestamp\":%u,\"ts\":%u,\"ok\":true,\"paired\":true,"
        "\"backlog_full\":%s,\"pending_records\":[",
        requestId, requestId, requestId,
        m_cloud->getHubId() ? m_cloud->getHubId() : "",
        m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "",
        TH_FIRMWARE_VERSION,
        static_cast<unsigned>(currentApplied),
        static_cast<unsigned>(currentApplied),
        static_cast<unsigned>(m_appliedLockEpoch),
        static_cast<unsigned>(m_householdGen),
        senderSeat,
        static_cast<unsigned>(latestRecId),
        static_cast<unsigned>(time(nullptr)),
        static_cast<unsigned>(time(nullptr)),
        (m_storage && m_storage->isOutboxBacklogFull()) ? "true" : "false");
    if (headerLen < 0 || static_cast<size_t>(headerLen) >= kHandshakeRespCap) {
        std::free(records);
        std::free(resp);
        return false;
    }
    size_t written = static_cast<size_t>(headerLen);

    // Reserve room for the trailer so a record is only included when the page can still close.
    constexpr size_t kTrailerReserve = 64;
    size_t includedCount = 0;
    uint32_t nextAfter = afterRecordId;
    const size_t pageLimit = fetchedCount < kHandshakePageRecords ? fetchedCount : kHandshakePageRecords;
    for (size_t i = 0; i < pageLimit; ++i) {
        char recBuf[kHandshakeRecCap];
        char eventId[hfmp::kOutcomeEventIdCap];
        formatOutcomeEventId(records[i].recordId, eventId, sizeof(eventId));
        const char* outcome = records[i].outcome[0] ? records[i].outcome : "completed";
        const char* taskId = records[i].questId[0] ? records[i].questId : "unknown";
        const int n = std::snprintf(recBuf, sizeof(recBuf),
            "%s{\"record_id\":%u,\"event_id\":\"%s\",\"child_id\":\"%s\",\"task_id\":\"%s\","
            "\"points_awarded\":%u,\"timestamp\":%u,\"outcome\":\"%s\",\"status\":\"%s\"}",
            (includedCount > 0) ? "," : "",
            static_cast<unsigned>(records[i].recordId),
            eventId,
            records[i].childId,
            taskId,
            static_cast<unsigned>(records[i].earnedPoints),
            static_cast<unsigned>(records[i].completionEpoch),
            outcome,
            std::strcmp(outcome, "timeout") == 0 ? "UNDONE" : "COMPLETED");
        if (n < 0 || static_cast<size_t>(n) >= sizeof(recBuf)) {
            // Cannot happen with bounded record fields; never skip silently - end the page here.
            TH_LOGF("[Coordinator] SYNC_HANDSHAKE record_id=%u too large - paging stops\n",
                    static_cast<unsigned>(records[i].recordId));
            break;
        }
        if (written + static_cast<size_t>(n) + kTrailerReserve >= kHandshakeRespCap) break;
        std::memcpy(resp + written, recBuf, static_cast<size_t>(n) + 1);
        written += static_cast<size_t>(n);
        nextAfter = records[i].recordId;
        ++includedCount;
    }
    const bool more = includedCount < fetchedCount;
    std::snprintf(resp + written, kHandshakeRespCap - written,
                  "],\"more\":%s,\"next_after_record_id\":%u}",
                  more ? "true" : "false", static_cast<unsigned>(nextAfter));
    std::free(records);
    const size_t unsyncedCount = includedCount;

    // QoS 1: presence probes and reconnect anti-entropy must land on real hardware.
    bool ok = publishHfmpEvt(resp, 1);
    std::free(resp);

    // Immediately push a live telemetry heartbeat with latest firmware_version
    publishTelemetryState();

    TH_LOGF("[Coordinator] SYNC_HANDSHAKE handled: req=%s, cfg_ver=%u, unsynced=%u, pub=%d, "
            "after=%u, more=%d, next_after=%u\n",
                  requestId, static_cast<unsigned>(currentApplied),
                  static_cast<unsigned>(unsyncedCount), ok ? 1 : 0,
                  static_cast<unsigned>(afterRecordId), more ? 1 : 0,
                  static_cast<unsigned>(nextAfter));

    // If the hub has not yet received a live HOUSEHOLD_STATE_SYNC this boot (so RAM-backed
    // Evolution L1 plates for Collection are still empty, or roster is awaiting push),
    // immediately trigger SYNC_REQUEST.
    if (!m_liveHouseholdSyncThisBoot) {
        m_lastSyncRequestMs = 0;
        requestHouseholdSyncFromApp();
    }

    drainOfflineSyncQueue();
    return ok;
}

void TappyHeroesCoordinator::update() {
    // NFC first — never let MQTT JSON parsing delay kid tap feedback.
    drainNfcQueue();
    // Immediate household kid-row tap → Collection (don't wait up to 1000ms for t_quest_sched).
    {
        char collectionChild[domain::kMaxChildIdLen]{};
        if (m_display && m_display->consumeCollectionKidTap(collectionChild, sizeof(collectionChild))) {
            if (!collectionChild[0]) {
                m_appState.getFocusedChildId(collectionChild, sizeof(collectionChild));
            }
            if (collectionChild[0]) {
                (void)m_display->consumeWokeFromEnergySaving();
                m_appState.setFocusedChildId(collectionChild);
                enqueueUi(UiCommand::collection(collectionChild));
                TH_LOGF("[Coordinator] Opening Collection for child=%s\n", collectionChild);
            }
        }
    }
    // Apply UI (Standby / celebration) before heavier cloud work.
    drainUiQueue();
    // Deferred MQTT payloads (HOUSEHOLD_STATE_SYNC can be large).
    drainMqttQueue();
    // Grown-up menu / glass forget & factory reset (Core 1 only — LVGL safe).
    if (m_display) {
        if (m_display->consumeForgetPhoneConfirm() || m_display->consumeGlassUnpairRequest()) {
            m_pendingGlassUnpairRequested.store(true);
        }
        if (m_display->consumeGlassFactoryResetRequest()) {
            m_pendingGlassFactoryResetRequested.store(true);
        }
    }
    if (m_pendingGlassFactoryResetRequested.exchange(false)) {
        handleFactoryResetJson("{\"action\":\"factory_reset\",\"source\":\"glass\"}");
        return;
    }
    if (m_pendingGlassUnpairRequested.exchange(false)) {
        forgetPairedPhoneFromGlass();
    }
    // Owner unpair challenge timeout (code shown on glass).
    tickPendingUnpair();
    // Remote OTA after MQTT drain so FIRMWARE_UPDATE_ACK can leave first.
    drainPendingOtaUpdate();
    // Evolution HTTPS/store prefetch + congrats WAV (never on NFC/MQTT parse path).
    drainPendingEvolutionPrefetch();
    drainPendingEvolutionCongrats();
    // Collection / active-pet plates (bounded backoff; never on the UI command path).
    drainPendingPetPlateFetches();
    // Opt-in hub Serial tee → PWA Log (QoS 0 batches; never on mqtt_task).
    drainRemoteDiagLog();

#if defined(ARDUINO) || defined(TH_HUB_SIM)
    uint32_t now = millis();
    if (m_cloud && m_cloud->isConnected() && (now - m_lastSyncDrainMs >= 30000 || m_lastSyncDrainMs == 0)) {
        m_lastSyncDrainMs = now;
        drainOfflineSyncQueue();
    }
    // Ask the companion app for household state while waiting for first sync.
    requestHouseholdSyncFromApp();
#endif
}


void TappyHeroesCoordinator::enqueueUi(const UiCommand& cmd) {
    if (!m_uiQueue.enqueue(cmd)) {
        TH_LOGLN("[Coordinator] WARN: UI queue full - dropping command");
    }
}

void TappyHeroesCoordinator::postBootStatusUi(bool force) {
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t now = millis();
#else
    static uint32_t fakeNow = 0;
    const uint32_t now = ++fakeNow;
#endif
    char status[64];
    // Once first sync is in, use band-aware Ready/setup copy (matches fillLoadingReadyPrompt).
    if (m_appState.hasReceivedFirstSync()) {
        fillLoadingReadyPrompt(status, sizeof(status));
    } else {
        m_appState.getBootStatusLabel(status, sizeof(status));
    }
    if (!force && std::strcmp(status, m_lastPostedBootStatus) == 0) {
        return;
    }
    if (!force && (now - m_lastBootStatusPostMs) < 500) {
        return;
    }
    std::strncpy(m_lastPostedBootStatus, status, sizeof(m_lastPostedBootStatus) - 1);
    m_lastPostedBootStatus[sizeof(m_lastPostedBootStatus) - 1] = '\0';
    m_lastBootStatusPostMs = now;
    enqueueUi(UiCommand::loadingText(status));
}


void TappyHeroesCoordinator::requestHouseholdSyncFromApp() {
    if (!m_cloud) {
        m_wasMqttConnected = false;
        return;
    }
    const bool mqttUp = m_cloud->isConnected();
    if (!mqttUp) {
        m_wasMqttConnected = false;
        return;
    }

#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t now = millis();
#else
    static uint32_t fakeNow = 1000;
    const uint32_t now = (fakeNow += 1000);
#endif

    // Force an immediate SYNC_REQUEST + outbox drain when MQTT just became connected again.
    if (mqttUp && !m_wasMqttConnected) {
        m_lastSyncRequestMs = 0;
        onMqttConnected();
    }
    m_wasMqttConnected = mqttUp;

    // Unpaired: no owner to answer SYNC_REQUEST — skip chatter until HUB_CLAIM.
    if (m_ownerClientId[0] == '\0') return;

    // Before live sync this boot: poll every 15s so a closed app can catch up when opened.
    // After live sync: 5 min safety net only — avoid perpetual fleet chatter.
    // Reconnect resets the timer above so catch-up is still snappy.
    const uint32_t intervalMs = m_liveHouseholdSyncThisBoot ? 300000u : 15000u;
    if (m_lastSyncRequestMs != 0 && (now - m_lastSyncRequestMs) < intervalMs) return;
    m_lastSyncRequestMs = now;

    // needs_snapshot: ask the PWA for a full push until we get a live MQTT sync this boot.
    // Cached NVS quests can open the boot gate without the app, but we still refresh when
    // the companion comes online.
    const bool needsSnapshot = !m_liveHouseholdSyncThisBoot;
    const uint32_t applied = m_appState.appliedConfigVersion();
    char payload[hfmp::kPayloadCap];
    if (hfmp::formatWantDesired(payload, sizeof(payload), m_cloud->getHubId(),
                                m_cloud->getHouseholdId(), m_cloud->getCurrentEpoch(), applied,
                                needsSnapshot) < 0) {
        return;
    }
    // QoS 1: hub-driven recovery must reach the phone after reconnect / reboot.
    if (publishHfmpEvt(payload, 1)) {
        TH_LOGF("[Coordinator] Published SYNC_REQUEST applied_config_version=%u needs_snapshot=%s interval_ms=%u\n",
                      static_cast<unsigned>(applied),
                      needsSnapshot ? "true" : "false",
                      static_cast<unsigned>(intervalMs));
    }
}


void TappyHeroesCoordinator::applyUiCommand(const UiCommand& cmd) {
    if (!m_display) return;
    // While the unpair code is on glass, reject navigation / status overwrites so kids
    // (or sync) cannot hide the digits the parent needs.
    if (m_unpairPending) {
        switch (cmd.type) {
            case UiCommandType::SetLoadingText:
            case UiCommandType::ShowLoading:
            case UiCommandType::BootGateOpened:
            case UiCommandType::RefreshBootStatus:
            case UiCommandType::ShowDashboard:
            case UiCommandType::ShowQuestActive:
            case UiCommandType::ShowCelebration:
            case UiCommandType::ShowQuestMissed:
            case UiCommandType::ShowCooldown:
            case UiCommandType::ShowBandNotice:
            case UiCommandType::ShowHeroDashboard:
            case UiCommandType::ShowStandby:
            case UiCommandType::ShowCollection:
                holdUnpairChallengeUi();
                return;
            default:
                break;
        }
    }
    switch (cmd.type) {
        case UiCommandType::SetLoadingText:
            m_display->setLoadingStatusText(cmd.textA);
            break;
        case UiCommandType::ShowLoading:
            // Never cover a live Executing window with the household board.
            if (m_appState.uiScreen() == UiScreen::QuestActive &&
                m_appState.activeQuestCount() > 0) {
                TH_LOGLN("[Coordinator] Ignoring ShowLoading while QuestActive");
                break;
            }
            m_appState.setUiScreen(UiScreen::BootLoading);
            m_display->showHeroLoadingScreen();
            refreshLoadingHouseholdBoardUi(cmd.u0 ? cmd.u0
                                                  : (m_cloud ? m_cloud->getCurrentEpoch() : 0));
            break;
        case UiCommandType::BootGateOpened:
            if (m_appState.uiScreen() == UiScreen::QuestActive &&
                m_appState.activeQuestCount() > 0) {
                TH_LOGLN("[Coordinator] Ignoring BootGateOpened while QuestActive");
                break;
            }
            if (m_appState.uiScreen() == UiScreen::Collection ||
                (m_display && m_display->isCollectionScreenActive())) {
                refreshLoadingHouseholdBoardUi(cmd.u0 ? cmd.u0
                                                      : (m_cloud ? m_cloud->getCurrentEpoch() : 0));
                TH_LOGLN("[Coordinator] Updated background household board while Collection active");
                break;
            }
            m_display->setLoadingStatusText(
                cmd.textA[0] ? cmd.textA : "Tap Quest Band to finish!");
            m_display->showHeroLoadingScreen();
            refreshLoadingHouseholdBoardUi(cmd.u0 ? cmd.u0
                                                  : (m_cloud ? m_cloud->getCurrentEpoch() : 0));
            break;
        case UiCommandType::RefreshBootStatus:
            postBootStatusUi(true);
            break;
        case UiCommandType::ShowDashboard:
            // Nest Home v2: legacy Dashboard commands land on Standby.
            // Fall through intentionally.
        case UiCommandType::ShowStandby: {
            m_display->showCharacterStandby(m_hero);
            char focusedId[domain::kMaxChildIdLen]{};
            m_appState.getFocusedChildId(focusedId, sizeof(focusedId));
            auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
            if (child && focusedId[0] && m_appState.getChildById(focusedId, *child)) {
                const uint32_t epoch = (cmd.type == UiCommandType::ShowDashboard && cmd.u0)
                    ? cmd.u0
                    : m_pendingDashboardEpoch;
                prepareDashboardForChild(*child, epoch ? epoch : m_pendingDashboardEpoch);
            }
            std::free(child);
            break;
        }
        case UiCommandType::ShowCollection: {
            // Never steal glass from a live Executing window.
            if (m_appState.uiScreen() == UiScreen::QuestActive &&
                m_appState.activeQuestCount() > 0) {
                TH_LOGLN("[Coordinator] Ignoring ShowCollection while QuestActive");
                break;
            }
            const char* childId = cmd.textA;
            if (!childId[0]) break;
            char kidName[domain::kMaxChildNameLen]{};
            uint8_t treatPct = 0;
            if (!m_appState.getChildNameAndProgress(childId, kidName, sizeof(kidName), &treatPct) || !kidName[0]) {
                std::strncpy(kidName, "Hero", sizeof(kidName) - 1);
            }
            m_display->clearCollectionPlates();
            std::strncpy(m_collectionChildId, childId, sizeof(m_collectionChildId) - 1);
            m_collectionChildId[sizeof(m_collectionChildId) - 1] = '\0';
            constexpr size_t kCollectionMax = domain::kMaxPetCollectionPerChild;
            // Pet Collection = exact PWA Pet Arena AI pack, one plate per pet, active first.
            // Missing art → placeholder pedestal + background fetch (never blocks the glass).
            auto* pack = static_cast<PetPackEntry*>(std::malloc(sizeof(PetPackEntry) * kCollectionMax));
            const size_t packCount = pack ? m_appState.getChildPetPack(childId, pack, kCollectionMax) : 0;
            size_t boundCount = 0;
            size_t pendingCount = 0;
            for (size_t pi = 0; pi < packCount; ++pi) {
                const uint8_t slot = static_cast<uint8_t>(pi);
                const uint8_t* data = nullptr;
                size_t len = 0;
                const void* dsc = nullptr;
                if (peekCurrentPetPlate(childId, pack[pi], data, len)) {
                    dsc = m_display->bindCollectionThimg1Slot(slot, data, len);
                }
                if (dsc) {
                    m_display->bindCollectionPlate(slot, dsc);
                    ++boundCount;
                    if (pack[pi].active) m_display->setCollectionSpotlight(slot);
                } else {
                    m_display->bindCollectionPlaceholder(slot);
                    queuePetPlateFetch(childId, pack[pi].petKey, /*resetBackoff=*/true);
                    ++pendingCount;
                }
            }
            std::free(pack);

            m_display->setCollectionTreatProgress(treatPct);
            m_appState.setUiScreen(UiScreen::Collection);
            m_display->showCollectionScreen(kidName);
            TH_LOGF("[Coordinator] Collection bound %u plate(s) (pack=%u, pending=%u) for %s "
                    "treatTrail=%u\n",
                    static_cast<unsigned>(boundCount), static_cast<unsigned>(packCount),
                    static_cast<unsigned>(pendingCount), kidName, static_cast<unsigned>(treatPct));
            break;
        }
        case UiCommandType::ShowQuestActive: {
            const size_t activeCount = m_appState.activeQuestCount();
            // 2..4 unrelated dues → simplified split panes from AppState.
            if (activeCount >= 2 && m_display) {
                hal::QuestActivePane panes[AppState::kMaxActiveQuests]{};
                char paneChildIds[AppState::kMaxActiveQuests][domain::kMaxChildIdLen]{};
                size_t n = 0;
                const uint32_t epoch = m_cloud ? m_cloud->getCurrentEpoch() : 0;
                for (size_t i = 0; i < activeCount && n < AppState::kMaxActiveQuests; ++i) {
                    ActiveQuestRef a{};
                    if (!m_appState.activeQuestAt(i, a)) continue;
                    // Belt-and-suspenders: never paint two panes for the same childId.
                    bool alreadyPainted = false;
                    for (size_t pi = 0; pi < n; ++pi) {
                        if (std::strcmp(paneChildIds[pi], a.childId) == 0) {
                            alreadyPainted = true;
                            break;
                        }
                    }
                    if (alreadyPainted) continue;
                    QuestView view{};
                    if (!m_appState.copyQuestView(a.childId, a.questId, view)) continue;
                    std::strncpy(panes[n].childName, view.childName, sizeof(panes[n].childName) - 1);
                    std::strncpy(paneChildIds[n], a.childId, sizeof(paneChildIds[n]) - 1);
                    panes[n].remainingSec = (a.deadlineEpoch > epoch)
                        ? (a.deadlineEpoch - epoch) : 0;
                    panes[n].totalSec = (a.deadlineEpoch > a.activatedEpoch)
                        ? (a.deadlineEpoch - a.activatedEpoch)
                        : panes[n].remainingSec;
                    // Ring center: companion buddy (stock hero buddy) while executing.
                    // Keep AI adventure reward plate a surprise until Quest Complete celebration!
                    panes[n].avatarImg = resolveChildStockBuddyImg(a.childId);
                    ++n;
                }
                if (n >= 2) {
                    m_display->showQuestActivePanes(panes, n);
                    break;
                }
            }
            const uint32_t pts = cmd.u0;
            const bool showHeroAvatar = (cmd.u1 & (1u << 31)) == 0;
            const uint32_t remainingSec = cmd.u1 & 0x7FFFFFFFu;
            const void* soloAvatar = nullptr;
            uint32_t originalTotalSec = 0;
            ActiveQuestRef active = m_appState.activeQuest();
            if (active.active && active.deadlineEpoch > active.activatedEpoch) {
                originalTotalSec = active.deadlineEpoch - active.activatedEpoch;
            }
            // When showing the hero avatar, bind the active kid's companion art.
            if (showHeroAvatar && m_display) {
                char heroType[domain::kMaxHeroTypeLen]{};
                char childName[domain::kMaxChildNameLen]{};
                char activeItem[domain::kMaxCosmeticIdLen]{};
                uint8_t heroStage = 1;
                if (active.active &&
                    m_appState.copyChildStandbyFields(active.childId,
                                                      childName, sizeof(childName),
                                                      heroType, sizeof(heroType),
                                                      &heroStage, activeItem, sizeof(activeItem))) {
                    m_display->applyStandbyHeroType(heroType, heroStage, activeItem);
                    // Power Ring center: companion buddy (stock hero buddy) while executing.
                    // Keep AI adventure reward plate a surprise until Quest Complete celebration!
                    soloAvatar = resolveChildStockBuddyImg(active.childId);
                    if (childName[0]) {
                        std::strncpy(m_hero.name, childName, sizeof(m_hero.name) - 1);
                        m_hero.name[sizeof(m_hero.name) - 1] = '\0';
                    }
                }
            }
            m_display->showQuestActiveScreen(cmd.textA, cmd.textB, pts, cmd.flag,
                                             remainingSec, showHeroAvatar, soloAvatar,
                                             originalTotalSec);
            break;
        }
        case UiCommandType::ShowCelebration:
            m_display->showCelebrationScreen(
                cmd.textA, cmd.u0,
                static_cast<uint8_t>(cmd.u1 > 255 ? 0 : cmd.u1),
                cmd.textB[0] ? cmd.textB : nullptr);
            break;
        case UiCommandType::ShowQuestMissed:
            m_display->showQuestMissedScreen(cmd.textA);
            break;
        case UiCommandType::ShowCooldown:
            m_display->showCooldownNotice(cmd.textA, cmd.u0);
            break;
        case UiCommandType::ShowBandNotice:
            m_display->showBandScannedNotice(cmd.textA);
            break;
        case UiCommandType::RefreshActiveParents:
            m_display->setActiveParentsState(buildActiveParentsDisplayState());
            break;
        case UiCommandType::ShowHeroDashboard: {
            // Nest Home v2: never open points Dashboard — show Nest / buddy.
            char childId[domain::kMaxChildIdLen]{};
            m_appState.getFocusedChildId(childId, sizeof(childId));
            auto* child = static_cast<domain::ChildProfile*>(std::malloc(sizeof(domain::ChildProfile)));
            if (child && childId[0] && m_appState.getChildById(childId, *child)) {
                const uint32_t epoch = m_cloud ? m_cloud->getCurrentEpoch() : 0;
                prepareDashboardForChild(*child, epoch);
                m_appState.setUiScreen(UiScreen::Idle);
                m_display->showCharacterStandby(m_hero);
            } else if (m_display) {
                m_display->showCharacterStandby(m_hero);
            }
            std::free(child);
            break;
        }
        default:
            break;
    }
}

void TappyHeroesCoordinator::drainUiQueue() {
    UiCommand cmd;
    while (m_uiQueue.dequeue(cmd)) {
        applyUiCommand(cmd);
    }
}


void TappyHeroesCoordinator::onMqttMessageReceived(const char* topic, const char* payload, size_t length, void* userData) {
    auto* self = static_cast<TappyHeroesCoordinator*>(userData);
    if (!self || !topic || !payload || length == 0) return;

    // mqtt_task: copy only. Never parse JSON / touch LVGL / Serial.printf here.
    if (!self->m_mqttQueue.enqueueCopy(topic, payload, length)) {
        // Queue full / OOM — count for loop-task logging (Serial here risks mqtt stack blowups).
        self->m_mqttInboundDropCount++;
    }
}

void TappyHeroesCoordinator::drainMqttQueue() {
    if (m_mqttInboundDropCount > 0) {
        const uint32_t dropped = m_mqttInboundDropCount;
        m_mqttInboundDropCount = 0;
        TH_LOGF("[Coordinator] MQTT inbound dropped %u message(s) (queue full/OOM) — "
                "PWA may see sync ACK timeout while telemetry still looks Online\n",
                static_cast<unsigned>(dropped));
    }
    MqttInboundMessage msg;
    // Drain up to full depth each tick so household+bands+handshake bursts cannot
    // stall behind a depth-4 queue when we previously only pulled 2/tick.
    for (int i = 0; i < static_cast<int>(MqttInboundQueue::kDepth) && m_mqttQueue.dequeue(msg); ++i) {
        if (msg.payload) {
            bool suppressDeferredLog = false;
            if (m_ownerClientId[0] != '\0') {
                char cid[64] = {0};
                if (hfmp::extractClientId(msg.payload, cid, sizeof(cid), extractJsonStringField)) {
                    if (seatIndexForClientId(cid) < 0 &&
                        !std::strstr(msg.payload, "HUB_CLAIM") &&
                        !std::strstr(msg.payload, "\"claim\"") &&
                        !std::strstr(msg.payload, "SHOW_PAIR_QR")) {
                        suppressDeferredLog = true;
                    }
                }
            }
            if (!suppressDeferredLog) {
                TH_LOGF("[Coordinator] MQTT deferred OK: topic=%s (%u bytes) - parsing on loop task\n",
                              msg.topic, static_cast<unsigned>(msg.length));
            }
            dispatchMqttMessage(msg.topic, msg.payload);
            std::free(msg.payload);
            msg.payload = nullptr;
        }
    }
}

void TappyHeroesCoordinator::drainNfcQueue() {
    NfcInboundEvent ev;
    // One scan per loop tick keeps Core 1 responsive for LVGL.
    if (!m_nfcQueue.dequeue(ev)) return;

    hal::NfcTagResult tag{};
    tag.detected = true;
    tag.uidLength = ev.uidLength;
    if (ev.uidLength > 0) {
        const uint8_t n = (ev.uidLength > sizeof(tag.uid)) ? sizeof(tag.uid) : ev.uidLength;
        std::memcpy(tag.uid, ev.uid, n);
        tag.uidLength = n;
    }
    TH_LOGF("[Coordinator] NFC deferred OK: uidLen=%u - handling on loop task\n",
                  static_cast<unsigned>(tag.uidLength));
    handleTagScanned(tag, ev.epoch);
}

void TappyHeroesCoordinator::dispatchMqttMessage(const char* topic, const char* payload) {
    if (!topic || !payload) return;

    int presenceSeat = -1;
    if (hfmp::topicIsParentPresence(topic, presenceSeat)) {
        handleParentPresenceTopicJson(presenceSeat, payload);
        return;
    }

    if (hfmp::topicEndsWith(topic, "/revocation")) {
        handleRevocationTopicJson(payload);
        return;
    }

    // HFMP Phase 3 preferred cmd plane — route by kind/action (not topic fan-out).
    if (hfmp::topicIsCmd(topic)) {
        dispatchHfmpCmd(payload);
        return;
    }

    if (std::strstr(topic, "/admin")) {
        // Legacy action strings + HFMP kind aliases (Phase 1 dual-emit).
        if (std::strstr(payload, "\"HUB_CLAIM\"") || hfmp::hasKind(payload, "claim")) {
            handleHubClaimJson(payload);
        } else if (std::strstr(payload, "\"HUB_RELEASE\"") || hfmp::hasKind(payload, "release")) {
            handleHubReleaseJson(payload);
        } else if (std::strstr(payload, "\"SYNC_SEATS\"") || hfmp::hasKind(payload, "sync_seats")) {
            handleSyncSeatsJson(payload);
        } else if (hfmp::hasKind(payload, "arm_coparent_invite") ||
                   std::strstr(payload, "\"ARM_COPARENT_INVITE\"")) {
            handleArmCoparentInviteJson(payload);
        } else if (hfmp::hasKind(payload, "register_coparent") ||
                   std::strstr(payload, "\"REGISTER_COPARENT\"")) {
            handleRegisterCoparentJson(payload);
        } else if (std::strstr(payload, "\"factory_reset\"") ||
                   hfmp::hasKind(payload, "factory_reset")) {
            // When owned, ONLY Seat 0 Primary (+ v2 HMAC sig when active) may erase.
            char cid[64]{};
            hfmp::extractClientId(payload, cid, sizeof(cid), extractJsonStringField);
            const bool isSeat0 = (m_ownerClientId[0] == '\0') ||
                                 (cid[0] != '\0' && std::strcmp(cid, m_ownerClientId) == 0);
            if (m_ownerClientId[0] != '\0' &&
                (!isSeat0 || !verifyV2CommandAuth(payload, "FACTORY_RESET"))) {
                char reqId[48]{};
                hfmp::extractRequestId(payload, reqId, sizeof(reqId), extractJsonStringField);
                publishHubPairingAck("FACTORY_RESET_ACK", reqId, false,
                                     isSeat0 ? "invalid_sig" : "not_owner");
                TH_LOGLN("[Coordinator] factory_reset rejected - Seat 0 + valid auth required");
            } else {
                handleFactoryResetJson(payload);
            }
        } else if (std::strstr(payload, "\"SHOW_PAIR_QR\"") ||
                   std::strstr(payload, "\"show_pair_qr\"") ||
                   hfmp::hasKind(payload, "show_qr")) {
            char qrMode[24]{};
            extractJsonStringField(payload, "qr_mode", qrMode, sizeof(qrMode));
            if (std::strcmp(qrMode, "coparent") == 0 && hasOwnerClientId()) {
                if (hasCoParentClientId()) {
                    char reqId[48]{};
                    hfmp::extractRequestId(payload, reqId, sizeof(reqId), extractJsonStringField);
                    char buf[hfmp::kPayloadCap];
                    if (hfmp::formatInviteAck(buf, sizeof(buf), "SHOW_PAIR_QR_ACK", reqId,
                                              m_cloud ? m_cloud->getHubId() : "",
                                              m_cloud ? m_cloud->getHouseholdId() : "",
                                              currentTimeSec(), false, "household_full",
                                              m_householdGen) > 0) {
                        publishHfmpEvt(buf);
                    }
                    return;
                }
                if (!authorizePairedClient(payload, /*allowUnclaimed=*/false) ||
                    !verifyV2CommandAuth(payload, "SHOW_PAIR_QR")) {
                    publishOwnershipRejectedAck(payload, "HOUSEHOLD_STATE_SYNC_ACK");
                    return;
                }
                m_qrModeCoParent = true;
                char invNonce[16]{};
                if (extractJsonStringField(payload, "invite_nonce", invNonce, sizeof(invNonce)) && invNonce[0]) {
                    armCoparentNonce(invNonce, 600u);
                } else {
                    mintCoparentNonce(600u);
                }
                requestShowPairQr();
                TH_LOGLN("[Coordinator] SHOW_PAIR_QR (coparent) requested - showing Seat 2 QR");
            } else {
                // Reclaim: allowed without owner match so a reinstalled PWA can show Pair QR,
                // but the glass nonce/secret still gates the subsequent HUB_CLAIM (proximity).
                m_qrModeCoParent = false;
                requestShowPairQr();
                TH_LOGLN("[Coordinator] SHOW_PAIR_QR requested - main loop will mint nonce + show QR");
            }
        } else if (std::strstr(payload, "\"FIRMWARE_UPDATE\"") ||
                   std::strstr(payload, "\"firmware_update\"") ||
                   hfmp::hasKind(payload, "ota_start")) {
            if (!authorizePairedClient(payload, /*allowUnclaimed=*/false) ||
                !verifyV2CommandAuth(payload, "FIRMWARE_UPDATE")) {
                // Always ACK so the PWA waitForPairingAck does not time out.
                char requestId[48]{};
                hfmp::extractRequestId(payload, requestId, sizeof(requestId), extractJsonStringField);
                publishHubPairingAck(
                    "FIRMWARE_UPDATE_ACK",
                    requestId,
                    false,
                    m_ownerClientId[0] ? "not_owner" : "not_paired");
                TH_LOGLN("[Coordinator] FIRMWARE_UPDATE rejected - not authorized");
            } else {
                handleFirmwareUpdateJson(payload);
            }
        }
        return;
    }

    // Intercept QUEST_OUTCOME_ACK before owner check so outbox clears reliably
    if (std::strstr(topic, "tasks/outbound") &&
        (std::strstr(payload, "QUEST_OUTCOME_ACK") || hfmp::hasKind(payload, "outcome_ack"))) {
        handleQuestOutcomeAckJson(payload);
        return;
    }

    // Intercept SYNC_HANDSHAKE_REQUEST before owner check so reconnection handshake works reliably
    if (std::strstr(topic, "tasks/outbound") &&
        (std::strstr(payload, "SYNC_HANDSHAKE_REQUEST") || hfmp::hasKind(payload, "handshake"))) {
        handleSyncHandshakeRequestJson(payload);
        return;
    }

    // Desired-state channels require the paired phone (second device blocked until unpair).
    if (std::strstr(topic, "/setup") ||
        std::strstr(topic, "bands/sync") ||
        std::strstr(topic, "points/reconcile") ||
        std::strstr(topic, "tasks/outbound") ||
        std::strstr(topic, "audio/prompt")) {
        if (!authorizePairedClient(payload, /*allowUnclaimed=*/false)) {
            const char* ackAction = "HOUSEHOLD_STATE_SYNC_ACK";
            if (std::strstr(topic, "bands/sync")) {
                ackAction = "BAND_REGISTRY_SYNC_ACK";
            }
            publishOwnershipRejectedAck(payload, ackAction);
            if (m_ownerClientId[0] == '\0') {
                TH_LOGLN("[Coordinator] Rejected MQTT desired-state - hub not paired yet (scan Pair QR)");
            } else {
                static uint32_t s_lastRejectedLegacyLogMs = 0;
                const uint32_t nowMs = millis();
                if (nowMs - s_lastRejectedLegacyLogMs > 30000) {
                    s_lastRejectedLegacyLogMs = nowMs;
                    TH_LOGLN("[Coordinator] Rejected MQTT desired-state - hub paired to another phone (suppressing repeated logs)");
                }
            }
            return;
        }
    }

    if (std::strstr(topic, "/setup")) {
        if (std::strstr(payload, "\"band_assigned\"") || hfmp::hasKind(payload, "band_assign")) {
            handleBandAssignedJson(payload);
        }
    } else if (std::strstr(topic, "bands/sync")) {
        handleBandRegistrySyncJson(payload);
    } else if (std::strstr(topic, "points/reconcile")) {
        handlePointsReconcileJson(payload);
    } else if (std::strstr(topic, "tasks/outbound")) {
        if (std::strstr(payload, "QUEST_OUTCOME_ACK") || hfmp::hasKind(payload, "outcome_ack")) {
            handleQuestOutcomeAckJson(payload);
            return;
        }
        const bool isHousehold =
            std::strstr(payload, "HOUSEHOLD_STATE_SYNC") != nullptr ||
            hfmp::hasKind(payload, "desired") ||
            std::strstr(payload, "\"quests\"") != nullptr;
        if (isHousehold) {
            handleHouseholdStateSyncJson(payload);
        } else {
            TH_LOGLN("[Coordinator] Ignoring legacy HABIT_CATALOG_SYNC (quests live in HOUSEHOLD_STATE_SYNC)");
        }
    } else if (std::strstr(topic, "audio/prompt")) {
        handleAudioPromptJson(payload);
    }
}

void TappyHeroesCoordinator::dispatchHfmpCmd(const char* payload) {
    if (!payload) return;

    // Pair / OTA / reclaim — same auth rules as legacy /admin.
    if (std::strstr(payload, "\"HUB_CLAIM\"") || hfmp::hasKind(payload, "claim")) {
        handleHubClaimJson(payload);
        return;
    }
    if (std::strstr(payload, "\"HUB_RELEASE\"") || hfmp::hasKind(payload, "release")) {
        handleHubReleaseJson(payload);
        return;
    }
    if (std::strstr(payload, "\"SYNC_SEATS\"") || hfmp::hasKind(payload, "sync_seats")) {
        handleSyncSeatsJson(payload);
        return;
    }
    if (hfmp::hasKind(payload, "arm_coparent_invite") ||
        std::strstr(payload, "\"ARM_COPARENT_INVITE\"")) {
        handleArmCoparentInviteJson(payload);
        return;
    }
    if (hfmp::hasKind(payload, "register_coparent") ||
        std::strstr(payload, "\"REGISTER_COPARENT\"")) {
        handleRegisterCoparentJson(payload);
        return;
    }
    if (std::strstr(payload, "\"factory_reset\"") || hfmp::hasKind(payload, "factory_reset")) {
        char cid[64]{};
        hfmp::extractClientId(payload, cid, sizeof(cid), extractJsonStringField);
        const bool isSeat0 = (m_ownerClientId[0] == '\0') ||
                             (cid[0] != '\0' && std::strcmp(cid, m_ownerClientId) == 0);
        if (m_ownerClientId[0] != '\0' &&
            (!isSeat0 || !verifyV2CommandAuth(payload, "FACTORY_RESET"))) {
            char reqId[48]{};
            hfmp::extractRequestId(payload, reqId, sizeof(reqId), extractJsonStringField);
            publishHubPairingAck("FACTORY_RESET_ACK", reqId, false,
                                 isSeat0 ? "invalid_sig" : "not_owner");
            TH_LOGLN("[Coordinator] factory_reset rejected - Seat 0 + valid auth required");
        } else {
            handleFactoryResetJson(payload);
        }
        return;
    }
    if (std::strstr(payload, "\"SHOW_PAIR_QR\"") || std::strstr(payload, "\"show_pair_qr\"") ||
        hfmp::hasKind(payload, "show_qr")) {
        char qrMode[24]{};
        extractJsonStringField(payload, "qr_mode", qrMode, sizeof(qrMode));
        if (std::strcmp(qrMode, "coparent") == 0 && hasOwnerClientId()) {
            if (hasCoParentClientId()) {
                char reqId[48]{};
                hfmp::extractRequestId(payload, reqId, sizeof(reqId), extractJsonStringField);
                char buf[hfmp::kPayloadCap];
                if (hfmp::formatInviteAck(buf, sizeof(buf), "SHOW_PAIR_QR_ACK", reqId,
                                          m_cloud ? m_cloud->getHubId() : "",
                                          m_cloud ? m_cloud->getHouseholdId() : "",
                                          currentTimeSec(), false, "household_full",
                                          m_householdGen) > 0) {
                    publishHfmpEvt(buf);
                }
                return;
            }
            if (!authorizePairedClient(payload, /*allowUnclaimed=*/false) ||
                !verifyV2CommandAuth(payload, "SHOW_PAIR_QR")) {
                publishOwnershipRejectedAck(payload, "HOUSEHOLD_STATE_SYNC_ACK");
                return;
            }
            m_qrModeCoParent = true;
            char invNonce[16]{};
            if (extractJsonStringField(payload, "invite_nonce", invNonce, sizeof(invNonce)) && invNonce[0]) {
                armCoparentNonce(invNonce, 600u);
            } else {
                mintCoparentNonce(600u);
            }
            requestShowPairQr();
            TH_LOGLN("[Coordinator] SHOW_PAIR_QR (coparent) requested - showing Seat 2 QR");
            return;
        }
        m_qrModeCoParent = false;
        requestShowPairQr();
        TH_LOGLN("[Coordinator] SHOW_PAIR_QR requested - main loop will mint nonce + show QR");
        return;
    }
    if (std::strstr(payload, "\"FIRMWARE_UPDATE\"") || std::strstr(payload, "\"firmware_update\"") ||
        hfmp::hasKind(payload, "ota_start")) {
        if (!authorizePairedClient(payload, /*allowUnclaimed=*/false) ||
            !verifyV2CommandAuth(payload, "FIRMWARE_UPDATE")) {
            char requestId[48]{};
            hfmp::extractRequestId(payload, requestId, sizeof(requestId), extractJsonStringField);
            publishHubPairingAck("FIRMWARE_UPDATE_ACK", requestId, false,
                                 m_ownerClientId[0] ? "not_owner" : "not_paired");
            TH_LOGLN("[Coordinator] FIRMWARE_UPDATE rejected - not authorized");
        } else {
            handleFirmwareUpdateJson(payload);
        }
        return;
    }

    // Handshake / outcome ACK — before owner gate (reconnect / outbox drain).
    if (std::strstr(payload, "QUEST_OUTCOME_ACK") || hfmp::hasKind(payload, "outcome_ack")) {
        handleQuestOutcomeAckJson(payload);
        return;
    }
    if (std::strstr(payload, "SYNC_HANDSHAKE_REQUEST") ||
        std::strstr(payload, "FIRMWARE_QUERY") ||
        std::strstr(payload, "TELEMETRY_REQUEST") ||
        hfmp::hasKind(payload, "handshake") ||
        hfmp::hasKind(payload, "firmware_query")) {
        handleSyncHandshakeRequestJson(payload);
        return;
    }

    // Remaining cmd kinds require the paired phone.
    if (!authorizePairedClient(payload, /*allowUnclaimed=*/false)) {
        const char* ackAction = "HOUSEHOLD_STATE_SYNC_ACK";
        if (std::strstr(payload, "BAND_REGISTRY_SYNC") ||
            (hfmp::hasKind(payload, "desired") && std::strstr(payload, "\"bands\"") &&
             !std::strstr(payload, "HOUSEHOLD_STATE_SYNC") && !std::strstr(payload, "\"quests\""))) {
            ackAction = "BAND_REGISTRY_SYNC_ACK";
        }
        publishOwnershipRejectedAck(payload, ackAction);
        if (m_ownerClientId[0] == '\0') {
            TH_LOGLN("[Coordinator] Rejected MQTT cmd - hub not paired yet (scan Pair QR)");
        } else {
            static uint32_t s_lastRejectedCmdLogMs = 0;
            const uint32_t nowMs = millis();
            if (nowMs - s_lastRejectedCmdLogMs > 30000) {
                s_lastRejectedCmdLogMs = nowMs;
                TH_LOGLN("[Coordinator] Rejected MQTT cmd - hub paired to another phone (suppressing repeated logs)");
            }
        }
        return;
    }

    if (std::strstr(payload, "\"band_assigned\"") || hfmp::hasKind(payload, "band_assign")) {
        handleBandAssignedJson(payload);
        return;
    }
    if (std::strstr(payload, "BAND_REGISTRY_SYNC") &&
        !std::strstr(payload, "HOUSEHOLD_STATE_SYNC")) {
        handleBandRegistrySyncJson(payload);
        return;
    }
    if (std::strstr(payload, "AUDIT_RECONCILIATION") ||
        hfmp::hasKind(payload, "points_reconcile")) {
        handlePointsReconcileJson(payload);
        return;
    }
    if (hfmp::hasKind(payload, "audio")) {
        handleAudioPromptJson(payload);
        return;
    }
    if (std::strstr(payload, "DIAG_LOG_SUBSCRIBE") || hfmp::hasKind(payload, "diag_subscribe")) {
        handleDiagSubscribeJson(payload);
        return;
    }
    if (hfmp::hasKind(payload, "parent_presence") || std::strstr(payload, "\"PARENT_PRESENCE\"")) {
        handleParentPresenceSummaryJson(payload);
        return;
    }
    if (std::strstr(payload, "HOUSEHOLD_STATE_SYNC") || hfmp::hasKind(payload, "desired") ||
        std::strstr(payload, "\"quests\"") != nullptr) {
        handleHouseholdStateSyncJson(payload);
        return;
    }
    TH_LOGLN("[Coordinator] Ignoring unrecognized HFMP cmd payload");
}

bool TappyHeroesCoordinator::publishHfmpEvt(const char* payload, int qos) {
    if (!payload || !m_cloud || !m_cloud->isConnected()) return false;
    const char* hh = m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";
    const char* hub = m_cloud->getHubId() ? m_cloud->getHubId() : "";
    char evtTopic[160];
    char inboundTopic[160];
    if (hfmp::formatEvtTopic(evtTopic, sizeof(evtTopic), hh, hub) < 0) return false;
    if (hfmp::formatLegacyInboundTopic(inboundTopic, sizeof(inboundTopic), hh, hub) < 0) return false;
    // Diag logs and periodic SYNC_REQUEST polls must never duplicate onto legacy tasks/inbound.
    const bool isDiag = (std::strstr(payload, "\"diag_log\"") != nullptr);
    const bool isSyncReq = (std::strstr(payload, "\"want_desired\"") != nullptr ||
                            std::strstr(payload, "\"SYNC_REQUEST\"") != nullptr);

    // Preferred /evt first, then legacy inbound (tests assert last topic is inbound).
    const bool a = m_cloud->publishTelemetry(evtTopic, payload, qos);
    const bool b = (isDiag || isSyncReq) ? true : m_cloud->publishTelemetry(inboundTopic, payload, qos);
    return a || b;
}

bool TappyHeroesCoordinator::handleDiagSubscribeJson(const char* json) {
    if (!json) return false;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t now = millis();
#else
    const uint32_t now = 1;
#endif
    // Privacy guard: never enable remote diag streaming while Pair QR / SoftAP owns the glass.
    if (m_matingGlassActive) {
        diag::setStreaming(false, now, 0);
        return false;
    }
    // enabled: true/false (default true when key absent but kind present).
    bool enabled = true;
    if (const char* key = std::strstr(json, "\"enabled\"")) {
        const char* colon = std::strchr(key, ':');
        if (colon) {
            const char* p = colon + 1;
            while (*p == ' ' || *p == '\t') ++p;
            if (std::strncmp(p, "false", 5) == 0) enabled = false;
        }
    }
    uint32_t ttlMs = diag::kDefaultTtlMs;
    if (const char* key = std::strstr(json, "\"ttl_sec\"")) {
        const char* colon = std::strchr(key, ':');
        if (colon) {
            const unsigned sec = static_cast<unsigned>(std::strtoul(colon + 1, nullptr, 10));
            if (sec > 0 && sec <= 3600u) {
                ttlMs = sec * 1000u;
            }
        }
    }
    diag::setStreaming(enabled, now, ttlMs);
    TH_LOGF("[Coordinator] diag_subscribe enabled=%s ttl_ms=%u\n", enabled ? "true" : "false",
            static_cast<unsigned>(ttlMs));
    return true;
}

void TappyHeroesCoordinator::drainRemoteDiagLog() {
    if (m_matingGlassActive) return;
    if (!m_cloud || !m_cloud->isConnected()) return;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t now = millis();
#else
    static uint32_t fakeNow = 0;
    const uint32_t now = (fakeNow += 250);
#endif
    if (!diag::isStreaming(now)) return;
    char buf[1536];
    const char* hh = m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";
    const char* hub = m_cloud->getHubId() ? m_cloud->getHubId() : "";
    const uint32_t epoch = m_cloud->getCurrentEpoch();
    const int n = diag::formatBatchEvt(buf, sizeof(buf), hub, hh, epoch, now);
    if (n <= 0) return;
    // QoS 0 — debug stream must not compete with outcome/sync reliability.
    (void)publishHfmpEvt(buf, 0);
}

void TappyHeroesCoordinator::saveBandRegistryToStorage() {
    if (!m_storage) return;
    // Persist active bands only — full 32-slot class (~3.5KB) was starving NVS
    // alongside household snapshot chunks (NOT_ENOUGH_SPACE in field logs).
    const size_t cap =
        domain::QuestBandRegistry::MAX_QUEST_BANDS * sizeof(domain::QuestBandEntry) + 32;
    auto* buf = static_cast<uint8_t*>(std::malloc(cap));
    if (!buf) {
        TH_LOGLN("[Coordinator] WARN: OOM serializing band registry");
        return;
    }
    size_t n = 0;
    if (!m_bandRegistry.serializeCompact(buf, cap, n)) {
        TH_LOGLN("[Coordinator] WARN: band registry serialize failed");
        std::free(buf);
        return;
    }
    if (m_storage->saveBandRegistry(buf, n)) {
        TH_LOGF("[Coordinator] Band Registry saved to NVS (%u band(s), %u bytes)\n",
                static_cast<unsigned>(m_bandRegistry.getBandCount()), static_cast<unsigned>(n));
    } else {
        TH_LOGF("[Coordinator] WARN: band registry NVS save failed (%u bytes)\n",
                static_cast<unsigned>(n));
    }
    std::free(buf);
}

void TappyHeroesCoordinator::loadBandRegistryFromStorage() {
    if (!m_storage) return;
    const size_t cap =
        domain::QuestBandRegistry::MAX_QUEST_BANDS * sizeof(domain::QuestBandEntry) + 32;
    auto* buf = static_cast<uint8_t*>(std::malloc(cap));
    if (!buf) {
        TH_LOGLN("[Coordinator] WARN: OOM loading band registry");
        return;
    }
    size_t readSize = 0;
    if (!m_storage->loadBandRegistry(buf, cap, readSize) || readSize == 0) {
        TH_LOGLN("[Coordinator] No prior Band Registry found in NVS - initialized empty");
        std::free(buf);
        return;
    }
    if (m_bandRegistry.deserializeCompactOrLegacy(buf, readSize)) {
        TH_LOGF("[Coordinator] Loaded %u Quest Bands from NVS storage (%u bytes)\n",
                static_cast<unsigned>(m_bandRegistry.getBandCount()),
                static_cast<unsigned>(readSize));
    } else {
        TH_LOGLN("[Coordinator] WARN: band registry NVS blob invalid - initialized empty");
        m_bandRegistry.clear();
    }
    std::free(buf);
}

namespace {
struct HouseholdSnapshotBlob {
    static constexpr uint32_t kMagic = 0x54485053u; // THPS
    /// v2 appends per-pet plate keys to ChildProfile; v1 blobs are migrated on load.
    static constexpr uint16_t kVersion = 2;
    static constexpr uint16_t kVersionV1 = 1;
    uint32_t magic = kMagic;
    uint16_t version = kVersion;
    uint16_t childCount = 0;
    uint32_t configVersion = 0;
    domain::ChildProfile children[domain::kMaxChildren]{};
};

/// ~15KB — never stack-allocate on Arduino loopTask (stack canary / crash).
HouseholdSnapshotBlob* allocHouseholdSnapshotBlob() {
    auto* blob = static_cast<HouseholdSnapshotBlob*>(std::malloc(sizeof(HouseholdSnapshotBlob)));
    if (blob) {
        std::memset(blob, 0, sizeof(*blob));
        blob->magic = HouseholdSnapshotBlob::kMagic;
        blob->version = HouseholdSnapshotBlob::kVersion;
    }
    return blob;
}

void freeHouseholdSnapshotBlob(HouseholdSnapshotBlob* blob) {
    std::free(blob);
}

/// ChildProfile stride in v1 blobs: everything before the v2 pet-key fields, padded.
constexpr size_t kChildProfileStrideV1 =
    ((offsetof(domain::ChildProfile, petCollectionPetKey) + alignof(domain::ChildProfile) - 1) /
     alignof(domain::ChildProfile)) *
    alignof(domain::ChildProfile);
static_assert(kChildProfileStrideV1 < sizeof(domain::ChildProfile),
              "v2 ChildProfile must only append fields");

/// Re-stride v1 children in place (zeroing the v2 tail). False when truncated.
bool migrateHouseholdSnapshotV1(HouseholdSnapshotBlob* blob, size_t readSize) {
    const size_t headerBytes = offsetof(HouseholdSnapshotBlob, children);
    const size_t count = blob->childCount;
    if (readSize < headerBytes + count * kChildProfileStrideV1) return false;
    auto* base = reinterpret_cast<uint8_t*>(blob->children);
    for (size_t i = count; i-- > 0;) {
        uint8_t* dst = base + i * sizeof(domain::ChildProfile);
        std::memmove(dst, base + i * kChildProfileStrideV1, kChildProfileStrideV1);
        std::memset(dst + kChildProfileStrideV1, 0,
                    sizeof(domain::ChildProfile) - kChildProfileStrideV1);
    }
    blob->version = HouseholdSnapshotBlob::kVersion;
    return true;
}
} // namespace

void TappyHeroesCoordinator::saveHouseholdSnapshotToStorage() {
    if (!m_storage) return;
    HouseholdSnapshotBlob* blob = allocHouseholdSnapshotBlob();
    if (!blob) {
        TH_LOGLN("[Coordinator] WARN: OOM allocating household snapshot");
        return;
    }
    size_t count = 0;
    if (!m_appState.copyChildrenSnapshot(blob->children, domain::kMaxChildren, count)) {
        freeHouseholdSnapshotBlob(blob);
        return;
    }
    blob->childCount = static_cast<uint16_t>(count);
    blob->configVersion = m_appState.appliedConfigVersion();
    // Only persist when there is at least one assigned quest (boot wait skip criterion).
    // If parents removed all quests, invalidate the cache so boot waits again.
    size_t quests = 0;
    for (size_t i = 0; i < count; ++i) {
        quests += blob->children[i].questCount;
    }
    // Persist only used children — full 8×ChildProfile (~24KB) filled NVS and caused
    // hh_s0 / band_reg NOT_ENOUGH_SPACE even for a 1-child household.
    const size_t headerBytes = offsetof(HouseholdSnapshotBlob, children);
    const size_t blobBytes = headerBytes + count * sizeof(domain::ChildProfile);
    if (quests == 0) {
        blob->magic = 0;
        blob->version = 0;
        blob->childCount = 0;
        if (m_storage->saveHouseholdSnapshot(blob, headerBytes)) {
            TH_LOGLN("[Coordinator] Cleared household snapshot - no assigned quests");
        }
        freeHouseholdSnapshotBlob(blob);
        return;
    }
    if (m_storage->saveHouseholdSnapshot(blob, blobBytes)) {
        TH_LOGF("[Coordinator] Household snapshot saved (%u child, %u quest, cfg=%u, %u bytes)\n",
                      static_cast<unsigned>(count),
                      static_cast<unsigned>(quests),
                      static_cast<unsigned>(blob->configVersion),
                      static_cast<unsigned>(blobBytes));
    } else {
        TH_LOGF("[Coordinator] WARN: failed to persist household snapshot (%u bytes)\n",
                static_cast<unsigned>(blobBytes));
    }
    freeHouseholdSnapshotBlob(blob);
}

void TappyHeroesCoordinator::loadHouseholdSnapshotFromStorage() {
    if (!m_storage) return;
    HouseholdSnapshotBlob* blob = allocHouseholdSnapshotBlob();
    if (!blob) {
        TH_LOGLN("[Coordinator] WARN: OOM loading household snapshot");
        return;
    }
    size_t readSize = 0;
    if (!m_storage->loadHouseholdSnapshot(blob, sizeof(*blob), readSize)) {
        TH_LOGLN("[Coordinator] No household quest snapshot in NVS - waiting for app sync");
        freeHouseholdSnapshotBlob(blob);
        return;
    }
    const size_t headerBytes = offsetof(HouseholdSnapshotBlob, children);
    if (readSize < headerBytes ||
        blob->magic != HouseholdSnapshotBlob::kMagic ||
        (blob->version != HouseholdSnapshotBlob::kVersion &&
         blob->version != HouseholdSnapshotBlob::kVersionV1)) {
        TH_LOGLN("[Coordinator] Household snapshot invalid - ignoring");
        freeHouseholdSnapshotBlob(blob);
        return;
    }
    if (blob->childCount > domain::kMaxChildren) {
        blob->childCount = static_cast<uint16_t>(domain::kMaxChildren);
    }
    if (blob->version == HouseholdSnapshotBlob::kVersionV1) {
        if (!migrateHouseholdSnapshotV1(blob, readSize)) {
            TH_LOGLN("[Coordinator] Household snapshot v1 truncated - ignoring");
            freeHouseholdSnapshotBlob(blob);
            return;
        }
        readSize = headerBytes + static_cast<size_t>(blob->childCount) * sizeof(domain::ChildProfile);
        TH_LOGF("[Coordinator] Household snapshot v1 migrated (%u child)\n",
                static_cast<unsigned>(blob->childCount));
    }
    // Compact NVS writes used-children only; reject truncated blobs.
    const size_t need = headerBytes + static_cast<size_t>(blob->childCount) *
                                        sizeof(domain::ChildProfile);
    if (readSize < need) {
        TH_LOGLN("[Coordinator] Household snapshot truncated - ignoring");
        freeHouseholdSnapshotBlob(blob);
        return;
    }
    if (!m_appState.restoreChildrenSnapshot(blob->children, blob->childCount, blob->configVersion)) {
        TH_LOGLN("[Coordinator] Household snapshot restore failed");
        freeHouseholdSnapshotBlob(blob);
        return;
    }
    TH_LOGF("[Coordinator] Restored household snapshot: %u child, %u quest, firstSync=%s\n",
                  static_cast<unsigned>(m_appState.childCount()),
                  static_cast<unsigned>(m_appState.totalAssignedQuestCount()),
                  m_appState.hasReceivedFirstSync() ? "yes" : "no");
    freeHouseholdSnapshotBlob(blob);
}


void TappyHeroesCoordinator::saveConfigVersionToStorage() {
    if (!m_storage) return;
    const uint32_t version = m_appState.appliedConfigVersion();
    if (m_storage->saveConfigVersion(version)) {
        TH_LOGF("[Coordinator] Persisted applied_config_version=%u to NVS\n",
                      static_cast<unsigned>(version));
    }
}

void TappyHeroesCoordinator::loadConfigVersionFromStorage() {
    if (!m_storage) return;
    uint32_t version = 0;
    if (m_storage->loadConfigVersion(version)) {
        m_appState.setAppliedConfigVersion(version);
        TH_LOGF("[Coordinator] Loaded applied_config_version=%u from NVS\n",
                      static_cast<unsigned>(version));
    }
}

bool TappyHeroesCoordinator::extractConfigVersion(const char* json, uint32_t& outVersion) {
    return hfmp::extractRev(json, outVersion);
}

bool TappyHeroesCoordinator::acceptIncomingConfigVersion(const char* json, bool& outApplied, uint32_t& outVersion) {
    outApplied = false;
    outVersion = 0;
    const uint32_t applied = m_appState.appliedConfigVersion();
    if (!extractConfigVersion(json, outVersion)) {
        // Legacy payloads without config_version remain accepted.
        return true;
    }
    if (outVersion < applied) {
        return false;
    }
    m_appState.setAppliedConfigVersion(outVersion);
    outApplied = true;
    return true;
}

void TappyHeroesCoordinator::maybePublishBandRegistrySyncAck(const char* json) {
    publishDesiredStateSyncAck(json, "BAND_REGISTRY_SYNC_ACK", true, nullptr);
}

uint32_t TappyHeroesCoordinator::currentTimeSec() const {
    if (m_cloud && m_cloud->getCurrentEpoch() > 0) {
        return m_cloud->getCurrentEpoch();
    }
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    return static_cast<uint32_t>(millis() / 1000u);
#else
    return 1u;
#endif
}

int TappyHeroesCoordinator::seatIndexForClientId(const char* clientId) const {
    if (!clientId || !clientId[0]) return -1;
    if (m_ownerClientId[0] != '\0' && std::strcmp(clientId, m_ownerClientId) == 0) return 0;
    if (m_coParentClientId[0] != '\0' && std::strcmp(clientId, m_coParentClientId) == 0) return 1;
    return -1;
}

hal::ActiveParentsDisplayState TappyHeroesCoordinator::buildActiveParentsDisplayState() const {
    hal::ActiveParentsDisplayState st{};
    st.pairedCount = pairedSeatCount();
    if (m_ownerClientId[0] != '\0') {
        st.seats[0].paired = true;
        const char* srcName = m_parentPresence[0].name[0]
            ? m_parentPresence[0].name
            : (m_pairedPhoneName[0] ? m_pairedPhoneName : "Parent 1");
        std::strncpy(st.seats[0].name, srcName, sizeof(st.seats[0].name) - 1);
        st.seats[0].online = m_parentPresence[0].online;
        st.seats[0].editing = m_parentPresence[0].online && m_parentPresence[0].editing;
    }
    if (m_coParentClientId[0] != '\0') {
        st.seats[1].paired = true;
        const char* srcName = m_parentPresence[1].name[0]
            ? m_parentPresence[1].name
            : (m_coParentPhoneName[0] ? m_coParentPhoneName : "Parent 2");
        std::strncpy(st.seats[1].name, srcName, sizeof(st.seats[1].name) - 1);
        st.seats[1].online = m_parentPresence[1].online;
        st.seats[1].editing = m_parentPresence[1].online && m_parentPresence[1].editing;
    }
    return st;
}

void TappyHeroesCoordinator::refreshActiveParentsDisplay() {
    const hal::ActiveParentsDisplayState st = buildActiveParentsDisplayState();
    m_appState.setPairedPhone(st.pairedCount > 0, m_pairedPhoneName);
    if (m_display) {
        m_display->setActiveParentsState(st);
    }
}

bool TappyHeroesCoordinator::acceptIncomingLockEpoch(const char* json, uint32_t& outEpoch) {
    outEpoch = 0;
    const bool hasEpoch = hfmp::extractLockEpoch(json, outEpoch);
    if (m_appliedLockEpoch > 0 && (!hasEpoch || outEpoch < m_appliedLockEpoch)) {
        TH_LOGF("[Coordinator] Rejected stale lock_epoch (incoming=%u applied=%u)\n",
                static_cast<unsigned>(outEpoch),
                static_cast<unsigned>(m_appliedLockEpoch));
        return false;
    }
    if (hasEpoch && outEpoch > m_appliedLockEpoch) {
        m_appliedLockEpoch = outEpoch;
        if (m_storage) {
            m_storage->saveAppliedLockEpoch(m_appliedLockEpoch);
        }
    }
    return true;
}

void TappyHeroesCoordinator::updateSeatDisplayNameFromJson(const char* json) {
    if (!json) return;
    char phoneName[48]{};
    if (!extractJsonStringField(json, "phone_name", phoneName, sizeof(phoneName)) || !phoneName[0]) {
        return;
    }
    char clientId[64]{};
    int seat = 0;
    if (hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField)) {
        seat = seatIndexForClientId(clientId);
        if (seat < 0) return;
    } else if (!hasOwnerClientId()) {
        return;
    }
    if (seat == 0 && std::strcmp(m_pairedPhoneName, phoneName) != 0) {
        std::strncpy(m_pairedPhoneName, phoneName, sizeof(m_pairedPhoneName) - 1);
        m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
        std::strncpy(m_parentPresence[0].name, phoneName, sizeof(m_parentPresence[0].name) - 1);
        if (m_storage) m_storage->savePairedPhoneName(m_pairedPhoneName);
        if (m_display) m_display->setPairingState(hasOwnerClientId(), m_pairedPhoneName);
        refreshActiveParentsDisplay();
        TH_LOGF("[Coordinator] Updated Seat 0 name=%s\n", m_pairedPhoneName);
    } else if (seat == 1 && std::strcmp(m_coParentPhoneName, phoneName) != 0) {
        std::strncpy(m_coParentPhoneName, phoneName, sizeof(m_coParentPhoneName) - 1);
        m_coParentPhoneName[sizeof(m_coParentPhoneName) - 1] = '\0';
        std::strncpy(m_parentPresence[1].name, phoneName, sizeof(m_parentPresence[1].name) - 1);
        if (m_storage) m_storage->saveCoParentPhoneName(m_coParentPhoneName);
        refreshActiveParentsDisplay();
        TH_LOGF("[Coordinator] Updated Seat 1 name=%s\n", m_coParentPhoneName);
    }
}

void TappyHeroesCoordinator::clearAllParentSeatsAndLock(bool bumpGeneration) {
    m_ownerClientId[0] = '\0';
    m_pairedPhoneName[0] = '\0';
    m_coParentClientId[0] = '\0';
    m_coParentPhoneName[0] = '\0';
    m_claimNonce[0] = '\0';
    m_pairSecret[0] = '\0';
    m_pairSecretIssuedMs = 0;
    m_pendingPairEpoch[0] = '\0';
    m_hubCmdKey[0] = '\0';
    m_coparentNonce[0] = '\0';
    m_coparentNonceIssuedMs = 0;
    m_coparentNonceTtlMs = 0;
    m_qrModeCoParent = false;
    m_appliedLockEpoch = 0;
    m_seatRev = 0;
    m_parentPresence[0] = ParentPresenceSlot{};
    m_parentPresence[1] = ParentPresenceSlot{};
    if (bumpGeneration) {
        ++m_householdGen;
    }
    if (m_cloud) {
        m_cloud->setPairingTelemetry(m_pairEpoch, false);
    }
}

void TappyHeroesCoordinator::loadOwnerClientIdFromStorage() {
    m_ownerClientId[0] = '\0';
    m_pairedPhoneName[0] = '\0';
    m_coParentClientId[0] = '\0';
    m_coParentPhoneName[0] = '\0';
    m_pairEpoch[0] = '\0';
    m_hubCmdKey[0] = '\0';
    m_seatRev = 0;
    m_parentPresence[0] = ParentPresenceSlot{};
    m_parentPresence[1] = ParentPresenceSlot{};
    if (!m_storage) return;
    if (m_storage->loadOwnerClientId(m_ownerClientId, sizeof(m_ownerClientId))) {
        TH_LOGF("[Coordinator] Primary seat loaded owner_cid=%s\n", m_ownerClientId);
        m_storage->loadPairedPhoneName(m_pairedPhoneName, sizeof(m_pairedPhoneName));
        if (m_pairedPhoneName[0]) {
            TH_LOGF("[Coordinator] Paired phone name=%s\n", m_pairedPhoneName);
        }
    } else {
        TH_LOGLN("[Coordinator] Hub unpaired - waiting for HUB_CLAIM from one phone");
    }
    if (m_storage->loadCoParentClientId(m_coParentClientId, sizeof(m_coParentClientId))) {
        TH_LOGF("[Coordinator] Co-parent seat loaded owner2_cid=%s\n", m_coParentClientId);
        m_storage->loadCoParentPhoneName(m_coParentPhoneName, sizeof(m_coParentPhoneName));
    }
    (void)m_storage->loadPairEpoch(m_pairEpoch, sizeof(m_pairEpoch));
    (void)m_storage->loadHubCmdKey(m_hubCmdKey, sizeof(m_hubCmdKey));
    (void)m_storage->loadSeatRev(m_seatRev);
    ensurePairEpochAndSecrets();
    uint32_t gen = 1;
    if (m_storage->loadHouseholdGeneration(gen) && gen > 0) {
        m_householdGen = gen;
    } else {
        m_householdGen = 1;
    }
    uint32_t lockEp = 0;
    if (m_storage->loadAppliedLockEpoch(lockEp)) {
        m_appliedLockEpoch = lockEp;
    } else {
        m_appliedLockEpoch = 0;
    }
    int16_t savedTz = 0;
    if (m_storage->loadHouseholdTzOffsetMinutes(savedTz)) {
        m_appState.setHouseholdTzOffsetMinutes(savedTz);
        TH_LOGF("[Coordinator] Restored paired phone tz_offset_minutes=%d from NVS\n",
                static_cast<int>(savedTz));
    }
    if (m_cloud) {
        m_cloud->setPairingTelemetry(m_pairEpoch, hasOwnerClientId());
    }
    if (m_display) {
        m_display->setPairingState(hasOwnerClientId(), m_pairedPhoneName);
    }
    refreshActiveParentsDisplay();
}

void TappyHeroesCoordinator::persistOwnerClientId() {
    if (!m_storage) return;
    if (m_storage->saveOwnerClientId(m_ownerClientId)) {
        TH_LOGF("[Coordinator] Persisted owner_cid=%s\n",
                      m_ownerClientId[0] ? m_ownerClientId : "(cleared)");
    } else {
        TH_LOGLN("[Coordinator] Failed to persist owner_cid");
    }
    m_storage->savePairedPhoneName(m_ownerClientId[0] ? m_pairedPhoneName : "");
    m_storage->saveCoParentClientId(m_coParentClientId);
    m_storage->saveCoParentPhoneName(m_coParentClientId[0] ? m_coParentPhoneName : "");
    m_storage->saveHouseholdGeneration(m_householdGen);
    m_storage->saveAppliedLockEpoch(m_appliedLockEpoch);
    m_storage->savePairEpoch(m_pairEpoch);
    m_storage->saveHubCmdKey(m_ownerClientId[0] ? m_hubCmdKey : "");
    m_storage->saveSeatRev(m_seatRev);
    if (m_ownerClientId[0] == '\0') {
        m_storage->clearHouseholdTzOffsetMinutes();
    }
    if (m_cloud) {
        m_cloud->setPairingTelemetry(m_pairEpoch, hasOwnerClientId());
    }
    if (m_display) {
        m_display->setPairingState(hasOwnerClientId(), m_pairedPhoneName);
    }
    refreshActiveParentsDisplay();
}

bool TappyHeroesCoordinator::extractJsonStringField(const char* json, const char* key,
                                                     char* out, size_t outLen) {
    if (!json || !key || !out || outLen == 0) return false;
    out[0] = '\0';
    char needle[80];
    std::snprintf(needle, sizeof(needle), "\"%s\"", key);
    const char* found = std::strstr(json, needle);
    if (!found) return false;
    const char* colon = std::strchr(found, ':');
    if (!colon) return false;
    const char* q1 = std::strchr(colon, '"');
    if (!q1) return false;
    const char* q2 = std::strchr(q1 + 1, '"');
    if (!q2) return false;
    size_t len = static_cast<size_t>(q2 - (q1 + 1));
    if (len >= outLen) len = outLen - 1;
    std::memcpy(out, q1 + 1, len);
    out[len] = '\0';
    return out[0] != '\0';
}

bool TappyHeroesCoordinator::authorizePairedClient(const char* json, bool allowUnclaimed) {
    if (m_ownerClientId[0] == '\0') {
        return allowUnclaimed;
    }
    char clientId[64] = {0};
    if (!hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField)) {
        return false;
    }
    return seatIndexForClientId(clientId) >= 0;
}

uint32_t TappyHeroesCoordinator::monotonicMs() {
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    return static_cast<uint32_t>(millis());
#else
    using namespace std::chrono;
    return static_cast<uint32_t>(
        duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count());
#endif
}

bool TappyHeroesCoordinator::isPairSecretExpired() const {
    if (m_pairSecret[0] == '\0') return true;
    const uint32_t nowMs = monotonicMs();
    return static_cast<uint32_t>(nowMs - m_pairSecretIssuedMs) >= kPairSecretTtlMs;
}

bool TappyHeroesCoordinator::isCoparentNonceExpired() const {
    if (m_coparentNonce[0] == '\0') return true;
    if (m_coparentNonceTtlMs == 0) return false;
    const uint32_t nowMs = monotonicMs();
    return static_cast<uint32_t>(nowMs - m_coparentNonceIssuedMs) >= m_coparentNonceTtlMs;
}

void TappyHeroesCoordinator::armCoparentNonce(const char* nonce, uint32_t ttlSec) {
    if (!nonce || nonce[0] == '\0') {
        mintCoparentNonce(ttlSec);
        return;
    }
    std::strncpy(m_coparentNonce, nonce, sizeof(m_coparentNonce) - 1);
    m_coparentNonce[sizeof(m_coparentNonce) - 1] = '\0';
    m_coparentNonceIssuedMs = monotonicMs();
    m_coparentNonceTtlMs = (ttlSec > 0 ? ttlSec : 600u) * 1000u;
}

void TappyHeroesCoordinator::ensurePairEpochAndSecrets() {
    bool changed = false;
    if (m_pairEpoch[0] == '\0') {
        PairingCrypto::generatePairEpoch(m_pairEpoch, sizeof(m_pairEpoch));
        if (m_storage) m_storage->savePairEpoch(m_pairEpoch);
        changed = true;
    }
    if (m_pairSecret[0] == '\0') {
        PairingCrypto::generateRandomHex(16, m_pairSecret, sizeof(m_pairSecret));
        m_pairSecretIssuedMs = monotonicMs();
    }
    if (changed && m_cloud) {
        m_cloud->setPairingTelemetry(m_pairEpoch, hasOwnerClientId());
    }
}

void TappyHeroesCoordinator::clearRetainedRevocationTopic() {
    if (!m_cloud || !m_cloud->isConnected()) return;
    const char* hh = m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";
    const char* hub = m_cloud->getHubId() ? m_cloud->getHubId() : "";
    if (!hh[0] || !hub[0]) return;
    char topic[160];
    std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/revocation", hh, hub);
    m_cloud->publishTelemetry(topic, "", 1, /*retain=*/true);
}

bool TappyHeroesCoordinator::wipeHouseholdState(bool keepWifi, bool publishUnpaired) {
    diag::setStreaming(false, monotonicMs(), 0);
    if (m_unpairPending) {
        cancelPendingUnpair(nullptr);
    }
    bool wipedOk = true;
    if (m_storage) {
        wipedOk = m_storage->wipeHouseholdData(keepWifi);
        TH_LOGF("[Coordinator] wipeHouseholdData(keepWifi=%s): %s\n",
                keepWifi ? "true" : "false", wipedOk ? "OK" : "FAILED");
    }
    (void)m_evolutionSd.clearAll();

    m_bandRegistry.clear();
    m_appState.clear();
    m_appState.clearHouseholdRoster();
    clearAllParentSeatsAndLock(/*bumpGeneration=*/true);
    m_unpairWrongAttempts = 0;
    for (size_t i = 0; i < kVoiceCdnCacheSlots; ++i) {
        m_voiceCdnCache[i] = VoiceCdnEntry{};
    }
    m_lastVoiceNoteId[0] = '\0';
    m_lastVoiceCdnUrl[0] = '\0';
    m_pendingVoicePlay = false;
    m_pendingVoiceHasNote = false;
    m_pendingVoiceNoteId[0] = '\0';
    for (size_t i = 0; i < kMaxVoicePreStartPlayed; ++i) {
        m_voicePreStartPlayed[i] = VoicePreStartKey{};
    }
    m_antiCheat.reset();
    m_hero = domain::HeroProfile::createDefault(101, "Stephen the Brave");
    m_liveHouseholdSyncThisBoot = false;
    m_lastSyncRequestMs = 0;

    if (wipedOk || !m_storage) {
        m_nextRecordId = 1;
        m_outboxEventEpoch = 0;
        ensureOutboxEventEpoch();
    }

    // Mint a brand-new cryptographic pairing epoch + claim secret.
    PairingCrypto::generatePairEpoch(m_pairEpoch, sizeof(m_pairEpoch));
    PairingCrypto::generateRandomHex(16, m_pairSecret, sizeof(m_pairSecret));
    m_pairSecretIssuedMs = monotonicMs();
    m_pendingPairEpoch[0] = '\0';
    if (m_storage && keepWifi) {
        m_storage->savePairEpoch(m_pairEpoch);
        m_storage->saveHouseholdGeneration(m_householdGen);
        saveConfigVersionToStorage();
        saveHouseholdSnapshotToStorage();
    }
    if (m_cloud) {
        m_cloud->setPairingTelemetry(m_pairEpoch, false);
    }
    if (m_display) {
        m_display->setPairingState(false, nullptr);
    }
    refreshActiveParentsDisplay();

    if (publishUnpaired && m_cloud && m_cloud->isConnected()) {
        clearRetainedRevocationTopic();
        publishRetainedPairingState();
    }
    return wipedOk;
}

bool TappyHeroesCoordinator::verifyV2CommandAuth(const char* json, const char* actionName) const {
    if (!json || !actionName) return false;
    // Legacy v1 hubs without a derived hub_cmd_key allow unsigned v1 commands.
    if (m_hubCmdKey[0] == '\0') return true;

    char pairEpoch[64]{};
    char sig[64]{};
    char clientId[64]{};
    char requestId[64]{};
    extractJsonStringField(json, "pair_epoch", pairEpoch, sizeof(pairEpoch));
    extractJsonStringField(json, "sig", sig, sizeof(sig));
    hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);
    if (pairEpoch[0] == '\0' || std::strcmp(pairEpoch, m_pairEpoch) != 0) {
        return false;
    }
    if (sig[0] == '\0') return false;
    const char* hubId = (m_cloud && m_cloud->getHubId()) ? m_cloud->getHubId() : "";
    char expectedSig[33]{};
    PairingCrypto::computeCommandSig(m_hubCmdKey, hubId, m_pairEpoch, actionName,
                                     requestId, clientId, expectedSig);
    return PairingCrypto::constTimeEqual(sig, expectedSig);
}

void TappyHeroesCoordinator::publishV2ClaimAck(const char* requestId, const char* reason,
                                                 const char* attestation) {
    if (!m_cloud || !m_cloud->isConnected()) return;
    const char* rid = (requestId && requestId[0]) ? requestId : "";
    const char* hub = m_cloud->getHubId() ? m_cloud->getHubId() : "";
    const char* hh = m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";
    char payload[hfmp::kPayloadCap];
    const int n = std::snprintf(
        payload, sizeof(payload),
        "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"pair\",\"kind\":\"claim_ack\","
        "\"id\":\"%s\",\"corr\":\"%s\",\"action\":\"HUB_CLAIM_ACK\","
        "\"request_id\":\"%s\",\"hub_id\":\"%s\",\"household_id\":\"%s\","
        "\"ts\":%u,\"ok\":true,\"reason\":\"%s\","
        "\"pair_epoch\":\"%s\",\"attestation\":\"%s\"}",
        rid, rid, rid, hub, hh,
        static_cast<unsigned>(m_cloud->getCurrentEpoch()),
        reason ? reason : "claimed",
        m_pairEpoch,
        attestation ? attestation : "");
    if (n > 0 && static_cast<size_t>(n) < sizeof(payload)) {
        publishHfmpEvt(payload, 1);
    }
}

void TappyHeroesCoordinator::mintCoparentNonce(uint32_t ttlSec) {
#if defined(ARDUINO)
    const unsigned token = static_cast<unsigned>(esp_random() & 0xFFFFFF);
#else
    static unsigned cseq = 0xC2u;
    cseq = (cseq * 1103515245u + 12345u) & 0xFFFFFF;
    const unsigned token = cseq;
#endif
    char nonceBuf[16]{};
    std::snprintf(nonceBuf, sizeof(nonceBuf), "%06x", token);
    armCoparentNonce(nonceBuf, ttlSec);
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    TH_LOGLN("[Coordinator] Minted coparent invite credentials");
#else
    TH_LOGF("[Coordinator] Minted coparent invite nonce=%s\n", m_coparentNonce);
#endif
}


void TappyHeroesCoordinator::mintClaimNonce() {
    // 6 hex chars — short enough for QR/LCD fallback, rotated each pair screen.
#if defined(ARDUINO)
    const unsigned token = static_cast<unsigned>(esp_random() & 0xFFFFFF);
#else
    static unsigned seq = 0xA5u;
    seq = (seq * 1103515245u + 12345u) & 0xFFFFFF;
    const unsigned token = seq;
#endif
    std::snprintf(m_claimNonce, sizeof(m_claimNonce), "%06x", token);
    PairingCrypto::generateRandomHex(16, m_pairSecret, sizeof(m_pairSecret));
    m_pairSecretIssuedMs = monotonicMs();
    if (hasOwnerClientId()) {
        // Reclaim QR uses a candidate epoch until HUB_CLAIM succeeds, never breaking current seats on cancel.
        PairingCrypto::generatePairEpoch(m_pendingPairEpoch, sizeof(m_pendingPairEpoch));
    } else if (m_pairEpoch[0] == '\0') {
        PairingCrypto::generatePairEpoch(m_pairEpoch, sizeof(m_pairEpoch));
        if (m_storage) m_storage->savePairEpoch(m_pairEpoch);
    }
    if (m_cloud) {
        m_cloud->setPairingTelemetry(m_pairEpoch, hasOwnerClientId());
    }
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    TH_LOGLN("[Coordinator] Minted claim nonce=***");
#else
    TH_LOGF("[Coordinator] Minted claim nonce=%s\n", m_claimNonce);
#endif
}

void TappyHeroesCoordinator::requestShowPairQr() {
    diag::setStreaming(false, monotonicMs(), 0);
    m_showPairQrRequested = true;
}

bool TappyHeroesCoordinator::consumeShowPairQrRequest() {
    if (!m_showPairQrRequested) return false;
    // Unpair glass-code must stay visible; drop Pair QR until challenge ends.
    if (m_unpairPending) {
        m_showPairQrRequested = false;
        TH_LOGLN("[Coordinator] SHOW_PAIR_QR ignored - unpair challenge owns the glass");
        holdUnpairChallengeUi();
        return false;
    }
    m_showPairQrRequested = false;
    return true;
}

bool TappyHeroesCoordinator::handleHubClaimJson(const char* json) {
    if (!json) return false;

    char clientId[64] = {0};
    char requestId[48] = {0};
    char nonce[16] = {0};
    char hubIdField[40] = {0};
    char pairEpochField[64] = {0};
    char claimProof[80] = {0};
    hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);
    extractJsonStringField(json, "nonce", nonce, sizeof(nonce));
    extractJsonStringField(json, "hub_id", hubIdField, sizeof(hubIdField));
    extractJsonStringField(json, "pair_epoch", pairEpochField, sizeof(pairEpochField));
    const bool hasClaimProof = extractJsonStringField(json, "claim_proof", claimProof, sizeof(claimProof));
    // Legacy QR used token=claim-XXXXXX — accept either field name.
    if (nonce[0] == '\0') {
        extractJsonStringField(json, "token", nonce, sizeof(nonce));
        if (std::strncmp(nonce, "claim-", 6) == 0) {
            std::memmove(nonce, nonce + 6, std::strlen(nonce + 6) + 1);
        }
    }

    if (clientId[0] == '\0') {
        publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "missing_client_id");
        return false;
    }

    // Optional hub_id must match this device when present (defense in depth).
    const char* selfId = (m_cloud && m_cloud->getHubId()) ? m_cloud->getHubId() : "";
    if (hubIdField[0] != '\0' && selfId[0] != '\0' && std::strcmp(hubIdField, selfId) != 0) {
        publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "wrong_hub");
        TH_LOGLN("[Coordinator] HUB_CLAIM rejected - hub_id mismatch");
        return false;
    }

    // Unpair challenge owns the glass — do not transfer ownership mid-code entry.
    if (m_unpairPending) {
        publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "unpair_pending");
        TH_LOGLN("[Coordinator] HUB_CLAIM rejected - unpair challenge active");
        return false;
    }

    const bool hasOwner = m_ownerClientId[0] != '\0';
    char joinMode[24]{};
    extractJsonStringField(json, "join_mode", joinMode, sizeof(joinMode));
    if (std::strcmp(joinMode, "coparent") == 0) {
        if (!hasOwner) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "not_paired");
            return false;
        }
        if (std::strcmp(m_ownerClientId, clientId) == 0) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, true, "already_owner");
            return true;
        }
        if (hasCoParentClientId() && std::strcmp(m_coParentClientId, clientId) == 0) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, true, "already_coparent");
            return true;
        }
        if (hasCoParentClientId()) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "household_full");
            TH_LOGLN("[Coordinator] HUB_CLAIM (coparent) rejected - household_full (2/2 seats)");
            return false;
        }
        if (pairEpochField[0] != '\0' && m_pairEpoch[0] != '\0' &&
            std::strcmp(pairEpochField, m_pairEpoch) != 0) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "epoch_mismatch");
            return false;
        }
        const bool coparentNonceValid =
            m_coparentNonce[0] != '\0' &&
            nonce[0] != '\0' &&
            std::strcmp(nonce, m_coparentNonce) == 0 &&
            !isCoparentNonceExpired();
        if (!coparentNonceValid) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "invalid_nonce");
            TH_LOGLN("[Coordinator] HUB_CLAIM (coparent) rejected - invalid or expired invite nonce");
            return false;
        }
        std::strncpy(m_coParentClientId, clientId, sizeof(m_coParentClientId) - 1);
        m_coParentClientId[sizeof(m_coParentClientId) - 1] = '\0';
        char cpName[48]{};
        if (extractJsonStringField(json, "phone_name", cpName, sizeof(cpName)) && cpName[0]) {
            std::strncpy(m_coParentPhoneName, cpName, sizeof(m_coParentPhoneName) - 1);
        } else {
            std::strncpy(m_coParentPhoneName, "Co-Parent", sizeof(m_coParentPhoneName) - 1);
        }
        m_coParentPhoneName[sizeof(m_coParentPhoneName) - 1] = '\0';
        m_coparentNonce[0] = '\0';
        m_coparentNonceIssuedMs = 0;
        m_coparentNonceTtlMs = 0;
        ++m_seatRev;
        m_qrModeCoParent = false;
        m_matingGlassActive = false;
        persistOwnerClientId();
        publishHubPairingAck("HUB_CLAIM_ACK", requestId, true, "coparent_joined");
        TH_LOGF("[Coordinator] HUB_CLAIM ok Seat 1 client_id=%s (coparent_joined)\n",
                m_coParentClientId);
        publishRetainedPairingState();
        m_appState.setUiScreen(UiScreen::BootLoading);
        enqueueUi(UiCommand::make(UiCommandType::ShowLoading));
        if (m_appState.hasReceivedFirstSync()) {
            enqueueLoadingReadyPrompt();
        }
        return true;
    }

    const bool isSameOwner = hasOwner && std::strcmp(m_ownerClientId, clientId) == 0;
    const bool isSameCoParent = hasCoParentClientId() && std::strcmp(m_coParentClientId, clientId) == 0;
    if (isSameCoParent) {
        publishHubPairingAck("HUB_CLAIM_ACK", requestId, true, "already_coparent");
        return true;
    }

    bool v2Authorized = false;
    char derivedCmdKey[65]{};
    const char* targetEpoch = nullptr;
    if (hasClaimProof) {
        const char* activeQrEp = getActiveQrPairEpoch();
        if (pairEpochField[0] == '\0' || !activeQrEp[0] ||
            std::strcmp(pairEpochField, activeQrEp) != 0) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "epoch_mismatch");
            TH_LOGLN("[Coordinator] v2 HUB_CLAIM rejected - pair_epoch mismatch");
            return false;
        }
        if (isPairSecretExpired()) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "secret_expired");
            TH_LOGLN("[Coordinator] v2 HUB_CLAIM rejected - pair_secret expired");
            return false;
        }
        char expectedProof[65]{};
        PairingCrypto::computeClaimProof(m_pairSecret, selfId, pairEpochField, clientId, expectedProof);
        if (!PairingCrypto::constTimeEqual(claimProof, expectedProof)) {
            publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "invalid_claim_proof");
            TH_LOGLN("[Coordinator] v2 HUB_CLAIM rejected - invalid claim_proof");
            return false;
        }
        PairingCrypto::deriveHubCmdKey(m_pairSecret, selfId, pairEpochField, derivedCmdKey);
        targetEpoch = pairEpochField;
        v2Authorized = true;
    } else {
        const bool nonceMatches =
            m_claimNonce[0] != '\0' && nonce[0] != '\0' && std::strcmp(nonce, m_claimNonce) == 0;
        // Same owner re-claim (idempotent) — no nonce required on legacy v1.
        if (!isSameOwner && !nonceMatches) {
            if (hasOwner && hasCoParentClientId()) {
                publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "household_full");
                TH_LOGLN("[Coordinator] HUB_CLAIM rejected - household_full (2/2 seats)");
            } else if (hasOwner) {
                publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "already_paired");
                TH_LOGLN("[Coordinator] HUB_CLAIM rejected - already paired to another phone");
            } else {
                publishHubPairingAck("HUB_CLAIM_ACK", requestId, false, "invalid_nonce");
                TH_LOGLN("[Coordinator] HUB_CLAIM rejected - invalid or missing claim nonce");
            }
            return false;
        }
    }

    const bool wasEmpty = !hasOwner;
    const bool transferred = hasOwner && !isSameOwner;
    const bool epochRotated = v2Authorized && transferred;
    if (epochRotated) {
        // Zero-Leak hard rule: physical v2 reclaim wipes prior owner's household/SD/outbox before binding Seat 0.
        if (m_storage) (void)m_storage->wipeHouseholdData(/*keepWifi=*/true);
        (void)m_evolutionSd.clearAll();
        m_bandRegistry.clear();
        m_appState.clear();
        m_appState.clearHouseholdRoster();
        m_antiCheat.reset();
        m_nextRecordId = 1;
        m_outboxEventEpoch = 0;
        ensureOutboxEventEpoch();
        clearRetainedRevocationTopic();
    }

    std::strncpy(m_ownerClientId, clientId, sizeof(m_ownerClientId) - 1);
    m_ownerClientId[sizeof(m_ownerClientId) - 1] = '\0';
    if (transferred) {
        m_coParentClientId[0] = '\0';
        m_coParentPhoneName[0] = '\0';
        m_parentPresence[1] = ParentPresenceSlot{};
        m_appliedLockEpoch = 0;
        m_seatRev = 0;
        ++m_householdGen;
    }
    if (v2Authorized) {
        std::strncpy(m_pairEpoch, targetEpoch, sizeof(m_pairEpoch) - 1);
        m_pairEpoch[sizeof(m_pairEpoch) - 1] = '\0';
        std::strncpy(m_hubCmdKey, derivedCmdKey, sizeof(m_hubCmdKey) - 1);
        m_hubCmdKey[sizeof(m_hubCmdKey) - 1] = '\0';
        m_pendingPairEpoch[0] = '\0';
        m_pairSecret[0] = '\0';
        m_pairSecretIssuedMs = 0;
    }
    char phoneName[48]{};
    if (extractJsonStringField(json, "phone_name", phoneName, sizeof(phoneName)) && phoneName[0]) {
        std::strncpy(m_pairedPhoneName, phoneName, sizeof(m_pairedPhoneName) - 1);
        m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
    } else if (m_pairedPhoneName[0] == '\0' || transferred) {
        std::strncpy(m_pairedPhoneName, "Companion Phone", sizeof(m_pairedPhoneName) - 1);
        m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
    }
    m_qrModeCoParent = false;
    m_coparentNonce[0] = '\0';
    m_coparentNonceIssuedMs = 0;
    m_coparentNonceTtlMs = 0;
    persistOwnerClientId();
    // Always consume nonce/secret on success so a leftover Pair QR cannot be replayed.
    m_claimNonce[0] = '\0';
    m_matingGlassActive = false;
    applyPhoneWallClockFromJson(json);

    const char* reason = wasEmpty ? "claimed" : (transferred ? "reclaimed" : "already_owner");
    if (v2Authorized) {
        char attestation[33]{};
        PairingCrypto::computeHubAttestation(m_hubCmdKey, selfId, m_pairEpoch, clientId,
                                             requestId, attestation);
        publishV2ClaimAck(requestId, reason, attestation);
    } else {
        publishHubPairingAck("HUB_CLAIM_ACK", requestId, true, reason);
    }
    TH_LOGF("[Coordinator] HUB_CLAIM ok client_id=%s (%s)\n", m_ownerClientId, reason);
    publishRetainedPairingState();

    m_bandSessionActive = false;
    m_alarmWakeActive = false;
    m_appState.clearFocusedChildId();
    m_appState.clearActiveQuest();
    m_appState.setUiScreen(UiScreen::BootLoading);
    m_liveHouseholdSyncThisBoot = false;
    m_lastSyncRequestMs = 0;
    if (transferred) {
        m_appState.setAppliedConfigVersion(0);
        saveConfigVersionToStorage();
        TH_LOGLN("[Coordinator] Reclaim reset applied_config_version=0 for new owner snapshot");
    }

    enqueueUi(UiCommand::make(UiCommandType::ShowLoading));

    if (m_appState.childCount() == 0) {
        m_appState.markFirstSyncReceived();
        enqueueUi(UiCommand::loadingText(transferred ? "Phone re-paired — add a child in the app"
                                                    : "All set! Add a child in the app"));
        enqueueLoadingReadyPrompt();
        return true;
    }

    enqueueUi(UiCommand::loadingText(transferred ? "Phone re-paired - getting quests..."
                                                : "All set! Getting your quests..."));

    if (m_appState.hasReceivedFirstSync()) {
        enqueueLoadingReadyPrompt();
    }
    return true;
}

bool TappyHeroesCoordinator::handleHubReleaseJson(const char* json) {
    if (!json) return false;

    char clientId[64] = {0};
    char requestId[48] = {0};
    char confirmCode[16] = {0};
    hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);
    extractJsonStringField(json, "confirm_code", confirmCode, sizeof(confirmCode));
    if (confirmCode[0] == '\0') {
        extractJsonStringField(json, "code", confirmCode, sizeof(confirmCode));
    }

    if (m_ownerClientId[0] == '\0') {
        cancelPendingUnpair(nullptr);
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "already_unpaired");
        return true;
    }

    if (!verifyV2CommandAuth(json, "HUB_RELEASE")) {
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "invalid_sig");
        TH_LOGLN("[Coordinator] HUB_RELEASE rejected - invalid v2 signature or epoch");
        return false;
    }

    // Seat 1 leave / remove co-parent (does not require glass code; leaves Seat 0 & roster intact).
    uint32_t targetSeat = 0;
    const bool hasTargetSeat = hfmp::extractUintField(json, "target_seat", targetSeat);
    if (hasTargetSeat && targetSeat == 1) {
        const int callerSeat = seatIndexForClientId(clientId);
        if (callerSeat < 0) {
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "not_owner");
            return false;
        }
        m_coParentClientId[0] = '\0';
        m_coParentPhoneName[0] = '\0';
        m_parentPresence[1] = ParentPresenceSlot{};
        ++m_seatRev;
        persistOwnerClientId();
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "coparent_removed");
        TH_LOGLN("[Coordinator] HUB_RELEASE ok - Seat 1 co-parent removed (Seat 0 preserved)");
        publishRetainedPairingState();
        return true;
    }

    if (clientId[0] == '\0' || std::strcmp(clientId, m_ownerClientId) != 0) {
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "not_owner");
        TH_LOGLN("[Coordinator] HUB_RELEASE rejected - not the paired phone");
        return false;
    }

    const bool transferPrimary =
        std::strstr(json, "\"transfer_primary\":true") != nullptr ||
        std::strstr(json, "\"transfer_primary\": true") != nullptr;

    // Direct Unpair (PWA 2s hold): requires Seat 0 match above (and HMAC sig when v2 hub_cmd_key is active).
    const bool directUnpair =
        (std::strstr(json, "\"direct\":true") != nullptr ||
         std::strstr(json, "\"direct\": true") != nullptr);
    if (directUnpair) {
        if (m_unpairPending) {
            cancelPendingUnpair(nullptr);
        }
        if (transferPrimary && m_coParentClientId[0] != '\0') {
            std::strncpy(m_ownerClientId, m_coParentClientId, sizeof(m_ownerClientId) - 1);
            m_ownerClientId[sizeof(m_ownerClientId) - 1] = '\0';
            std::strncpy(m_pairedPhoneName, m_coParentPhoneName, sizeof(m_pairedPhoneName) - 1);
            m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
            m_parentPresence[0] = m_parentPresence[1];
            m_coParentClientId[0] = '\0';
            m_coParentPhoneName[0] = '\0';
            m_parentPresence[1] = ParentPresenceSlot{};
            ++m_seatRev;
            persistOwnerClientId();
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "primary_transferred");
            publishRetainedPairingState();
            return true;
        }
        wipeHouseholdState(/*keepWifi=*/true, /*publishUnpaired=*/true);
        requestShowPairQr();
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "released");
        TH_LOGLN("[Coordinator] Direct v2 HUB_RELEASE ok - hub wiped & Pair QR requested");
        return true;
    }

    // Explicit cancel from the app (modal dismissed) — clear glass challenge.
    if (extractJsonCancelFlag(json)) {
        if (m_unpairPending) {
            cancelPendingUnpair(nullptr);
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "cancelled");
            TH_LOGLN("[Coordinator] HUB_RELEASE cancelled by owner - challenge cleared");
            return true;
        }
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "already_unpaired");
        return true;
    }

    // Legacy Phase 2: owner typed the code shown on the hub glass.
    if (confirmCode[0] != '\0') {
        if (transferPrimary) m_unpairTransferPrimary = true;
        if (!m_unpairPending || m_unpairCode[0] == '\0') {
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "code_expired");
            TH_LOGLN("[Coordinator] HUB_RELEASE rejected - no active unpair code (start again)");
            return false;
        }
#if defined(ARDUINO) || defined(TH_HUB_SIM)
        if (static_cast<uint32_t>(monotonicMs() - m_unpairStartedMs) >= kUnpairChallengeTtlMs) {
            cancelPendingUnpair(nullptr);
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "code_expired");
            return false;
        }
#endif
        if (std::strcmp(confirmCode, m_unpairCode) != 0) {
            ++m_unpairWrongAttempts;
            if (m_unpairWrongAttempts >= 5) {
                cancelPendingUnpair(nullptr);
                publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "code_locked");
                TH_LOGLN("[Coordinator] HUB_RELEASE locked after 5 wrong code attempts");
                return false;
            }
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, "wrong_code");
            TH_LOGLN("[Coordinator] HUB_RELEASE rejected - wrong unpair code");
            return false;
        }
        return confirmPendingUnpairWithCode(confirmCode, requestId);
    }

    // Legacy Phase 1: mint a code, show it ONLY on glass, ACK awaiting_code (code never on MQTT).
    if (m_unpairPending) {
        if (requestId[0] != '\0' && std::strcmp(m_unpairRequestId, requestId) == 0) {
            publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "awaiting_code");
            return true;
        }
        cancelPendingUnpair(nullptr);
    }
    m_claimNonce[0] = '\0';
    const uint32_t code = mintUnpairCode();
    std::snprintf(m_unpairCode, sizeof(m_unpairCode), "%04u", static_cast<unsigned>(code % 10000u));
    std::strncpy(m_unpairRequestId, requestId, sizeof(m_unpairRequestId) - 1);
    m_unpairRequestId[sizeof(m_unpairRequestId) - 1] = '\0';
    m_unpairPending = true;
    m_unpairTransferPrimary = transferPrimary;
    m_unpairWrongAttempts = 0;
    m_unpairStartedMs = monotonicMs();
    showUnpairCodeOnGlass(code % 10000u);
    publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "awaiting_code");
    TH_LOGF("[Coordinator] HUB_RELEASE challenge armed - enter on-glass code in app (expires ~120s)\n");
#if !defined(ARDUINO)
    TH_LOGF("[Coordinator] Unpair glass code (test): %s\n", m_unpairCode);
#endif
    return true;
}

uint32_t TappyHeroesCoordinator::mintUnpairCode() {
#if defined(ARDUINO)
    return 1000u + (esp_random() % 9000u);
#else
    const uint32_t code = m_unpairCodeSeq;
    m_unpairCodeSeq = 1000u + ((m_unpairCodeSeq * 1103515245u + 12345u) % 9000u);
    return code;
#endif
}

void TappyHeroesCoordinator::showUnpairCodeOnGlass(uint32_t code) {
    if (!m_display) return;
    char prompt[48];
    std::snprintf(prompt, sizeof(prompt), "Ask a grown-up: %04u",
                  static_cast<unsigned>(code % 10000u));
    m_display->showHeroLoadingScreen();
    m_display->setLoadingStatusText(prompt);
    m_display->notifyActivity();
    m_display->wakeUp();
}

bool TappyHeroesCoordinator::forgetPairedPhoneFromGlass() {
    if (m_ownerClientId[0] == '\0') {
        TH_LOGLN("[Coordinator] Forget phone ignored — already unpaired");
        requestShowPairQr();
        return false;
    }
    if (m_unpairPending) {
        cancelPendingUnpair("glass_forget");
    }

    publishHubPairingAck("HUB_RELEASE_ACK", "glass_unpair", true, "released");
    wipeHouseholdState(/*keepWifi=*/true, /*publishUnpaired=*/true);
    TH_LOGLN("[Coordinator] Glass Forget phone cleared owner + co-parent + household roster");

    requestShowPairQr();
    if (m_display) {
        m_display->setLoadingStatusText("Phone forgotten — scan Pair QR");
        m_display->notifyActivity();
        m_display->wakeUp();
    }
    return true;
}

bool TappyHeroesCoordinator::confirmPendingUnpairWithCode(const char* code,
                                                          const char* ackRequestId) {
    if (!m_unpairPending || !code || code[0] == '\0') return false;
    if (std::strcmp(code, m_unpairCode) != 0) return false;

    char requestId[48];
    if (ackRequestId && ackRequestId[0]) {
        std::strncpy(requestId, ackRequestId, sizeof(requestId) - 1);
    } else {
        std::strncpy(requestId, m_unpairRequestId, sizeof(requestId) - 1);
    }
    requestId[sizeof(requestId) - 1] = '\0';

    if (m_unpairTransferPrimary && m_coParentClientId[0] != '\0') {
        std::strncpy(m_ownerClientId, m_coParentClientId, sizeof(m_ownerClientId) - 1);
        m_ownerClientId[sizeof(m_ownerClientId) - 1] = '\0';
        std::strncpy(m_pairedPhoneName, m_coParentPhoneName, sizeof(m_pairedPhoneName) - 1);
        m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
        m_parentPresence[0] = m_parentPresence[1];
        m_coParentClientId[0] = '\0';
        m_coParentPhoneName[0] = '\0';
        m_parentPresence[1] = ParentPresenceSlot{};
        m_unpairPending = false;
        m_unpairTransferPrimary = false;
        m_unpairWrongAttempts = 0;
        m_unpairCode[0] = '\0';
        m_unpairRequestId[0] = '\0';
        m_unpairStartedMs = 0;
        ++m_seatRev;
        persistOwnerClientId();
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "primary_transferred");
        TH_LOGF("[Coordinator] HUB_RELEASE ok - primary transferred to Seat 0=%s\n",
                m_ownerClientId);
        publishRetainedPairingState();
        return true;
    }

    m_unpairPending = false;
    m_unpairTransferPrimary = false;
    m_unpairWrongAttempts = 0;
    m_unpairCode[0] = '\0';
    m_unpairRequestId[0] = '\0';
    m_unpairStartedMs = 0;

    wipeHouseholdState(/*keepWifi=*/true, /*publishUnpaired=*/true);
    requestShowPairQr();

    publishHubPairingAck("HUB_RELEASE_ACK", requestId, true, "released");
    TH_LOGLN("[Coordinator] HUB_RELEASE ok - hub unpaired; Pair QR requested");
    return true;
}

void TappyHeroesCoordinator::cancelPendingUnpair(const char* reason) {
    if (!m_unpairPending) return;
    char requestId[48];
    std::strncpy(requestId, m_unpairRequestId, sizeof(requestId) - 1);
    requestId[sizeof(requestId) - 1] = '\0';
    m_unpairPending = false;
    m_unpairTransferPrimary = false;
    m_unpairWrongAttempts = 0;
    m_unpairCode[0] = '\0';
    m_unpairRequestId[0] = '\0';
    m_unpairStartedMs = 0;

    char ready[64]{};
    fillLoadingReadyPrompt(ready, sizeof(ready));
    if (m_display) {
        m_display->setLoadingStatusText(ready[0] ? ready : "Tap Quest Band to finish!");
    }

    if (reason && reason[0] && requestId[0]) {
        publishHubPairingAck("HUB_RELEASE_ACK", requestId, false, reason);
        TH_LOGF("[Coordinator] Unpair challenge cancelled (%s)\n", reason);
    }
}

void TappyHeroesCoordinator::tickPendingUnpair() {
    if (!m_unpairPending) return;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    holdUnpairChallengeUi();
    if (static_cast<uint32_t>(monotonicMs() - m_unpairStartedMs) >= kUnpairChallengeTtlMs) {
        cancelPendingUnpair("unpair_timeout");
    }
#endif
}

bool TappyHeroesCoordinator::handleSyncSeatsJson(const char* json) {
    if (!json) return false;
    char clientId[64]{};
    char requestId[48]{};
    hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);
    const char* hub = m_cloud && m_cloud->getHubId() ? m_cloud->getHubId() : "";
    const char* hh = m_cloud && m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";

    auto sendSeatAck = [&](bool ok, const char* reason) {
        char buf[hfmp::kPayloadCap];
        const int n = std::snprintf(
            buf, sizeof(buf),
            "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"pair\",\"kind\":\"sync_seats_ack\","
            "\"id\":\"%s\",\"corr\":\"%s\",\"action\":\"SYNC_SEATS_ACK\","
            "\"request_id\":\"%s\",\"hub_id\":\"%s\",\"household_id\":\"%s\","
            "\"ok\":%s,\"reason\":\"%s\",\"seat_rev\":%u}",
            requestId, requestId, requestId, hub, hh,
            ok ? "true" : "false", reason ? reason : "",
            static_cast<unsigned>(m_seatRev));
        if (n > 0 && static_cast<size_t>(n) < sizeof(buf)) {
            publishHfmpEvt(buf, 1);
        }
    };

    if (!hasOwnerClientId() || std::strcmp(clientId, m_ownerClientId) != 0) {
        sendSeatAck(false, hasOwnerClientId() ? "not_owner" : "not_paired");
        return false;
    }
    if (!verifyV2CommandAuth(json, "SYNC_SEATS")) {
        sendSeatAck(false, "invalid_sig");
        return false;
    }
    uint32_t incomingRev = m_seatRev;
    (void)hfmp::extractUintField(json, "seat_rev", incomingRev);
    if (incomingRev < m_seatRev) {
        sendSeatAck(false, "stale_seat_rev");
        return false;
    }

    char seat0Name[48]{};
    if (extractJsonStringField(json, "seat0_name", seat0Name, sizeof(seat0Name)) && seat0Name[0]) {
        std::strncpy(m_pairedPhoneName, seat0Name, sizeof(m_pairedPhoneName) - 1);
        m_pairedPhoneName[sizeof(m_pairedPhoneName) - 1] = '\0';
    }
    char seat1Cid[64]{};
    if (extractJsonStringField(json, "seat1_client_id", seat1Cid, sizeof(seat1Cid)) && seat1Cid[0]) {
        std::strncpy(m_coParentClientId, seat1Cid, sizeof(m_coParentClientId) - 1);
        m_coParentClientId[sizeof(m_coParentClientId) - 1] = '\0';
        char seat1Name[48]{};
        if (extractJsonStringField(json, "seat1_name", seat1Name, sizeof(seat1Name)) && seat1Name[0]) {
            std::strncpy(m_coParentPhoneName, seat1Name, sizeof(m_coParentPhoneName) - 1);
        } else if (m_coParentPhoneName[0] == '\0') {
            std::strncpy(m_coParentPhoneName, "Co-Parent", sizeof(m_coParentPhoneName) - 1);
        }
        m_coParentPhoneName[sizeof(m_coParentPhoneName) - 1] = '\0';
    } else {
        m_coParentClientId[0] = '\0';
        m_coParentPhoneName[0] = '\0';
        m_parentPresence[1] = ParentPresenceSlot{};
    }
    m_seatRev = incomingRev;
    persistOwnerClientId();
    publishRetainedPairingState();
    sendSeatAck(true, "synced");
    return true;
}

bool TappyHeroesCoordinator::handleRevocationTopicJson(const char* json) {
    if (!json || !hasOwnerClientId() || m_hubCmdKey[0] == '\0') return false;
    char revEpoch[64]{};
    char sig[64]{};
    char hubIdField[40]{};
    extractJsonStringField(json, "revoked_pair_epoch", revEpoch, sizeof(revEpoch));
    if (revEpoch[0] == '\0') {
        extractJsonStringField(json, "pair_epoch", revEpoch, sizeof(revEpoch));
    }
    extractJsonStringField(json, "sig", sig, sizeof(sig));
    extractJsonStringField(json, "hub_id", hubIdField, sizeof(hubIdField));

    const char* selfId = (m_cloud && m_cloud->getHubId()) ? m_cloud->getHubId() : "";
    if (hubIdField[0] != '\0' && selfId[0] != '\0' && std::strcmp(hubIdField, selfId) != 0) {
        return false;
    }
    if (revEpoch[0] == '\0' || std::strcmp(revEpoch, m_pairEpoch) != 0) {
        // Stale tombstone from a different epoch — safe to clear if empty-check passed or ignore.
        return false;
    }
    char expectedSig[33]{};
    PairingCrypto::computeRevocationSig(m_hubCmdKey, selfId, m_pairEpoch, expectedSig);
    if (!PairingCrypto::constTimeEqual(sig, expectedSig)) {
        TH_LOGLN("[Coordinator] /revocation tombstone rejected - invalid signature");
        return false;
    }
    TH_LOGLN("[Coordinator] /revocation tombstone verified - wiping hub & re-arming Pair QR");
    clearRetainedRevocationTopic();
    wipeHouseholdState(/*keepWifi=*/true, /*publishUnpaired=*/true);
    requestShowPairQr();
    return true;
}

void TappyHeroesCoordinator::holdUnpairChallengeUi() {
    if (!m_unpairPending || m_unpairCode[0] == '\0') return;
    if (!m_display) return;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    static uint32_t lastHoldMs = 0;
    const uint32_t now = millis();
    if (lastHoldMs != 0 && (now - lastHoldMs) < 2000u) {
        m_display->notifyActivity();
        return;
    }
    lastHoldMs = now;
#endif
    char prompt[48];
    std::snprintf(prompt, sizeof(prompt), "Ask a grown-up: %s", m_unpairCode);
    m_display->showHeroLoadingScreen();
    m_display->setLoadingStatusText(prompt);
    m_display->notifyActivity();
    m_display->wakeUp();
}

bool TappyHeroesCoordinator::extractJsonCancelFlag(const char* json) {
    if (!json) return false;
    if (std::strstr(json, "\"cancel\":true") || std::strstr(json, "\"cancel\": true")) return true;
    if (std::strstr(json, "\"abort\":true") || std::strstr(json, "\"abort\": true")) return true;
    return false;
}

void TappyHeroesCoordinator::publishHubPairingAck(const char* action, const char* requestId,
                                                   bool ok, const char* reason) {
    if (!m_cloud || !m_cloud->isConnected() || !action) return;

    char payload[hfmp::kPayloadCap];
    if (hfmp::formatPairingAck(payload, sizeof(payload), action, requestId,
                               m_cloud->getHubId(), m_cloud->getHouseholdId(),
                               m_cloud->getCurrentEpoch(), ok, reason) < 0) {
        return;
    }

    if (publishHfmpEvt(payload)) {
        TH_LOGF("[Coordinator] Published %s ok=%s reason=%s\n",
                      action, ok ? "true" : "false", reason ? reason : "");
    }
}

void TappyHeroesCoordinator::publishOwnershipRejectedAck(const char* json,
                                                          const char* syncAckAction) {
    if (!json || !syncAckAction || !m_cloud || !m_cloud->isConnected()) return;
    if (!jsonExpectsAckTrue(json)) return;

#if defined(ARDUINO)
    if (m_ownerClientId[0] != '\0') {
        const uint32_t nowMs = millis();
        if (m_lastRejectAckMs != 0 && (nowMs - m_lastRejectAckMs < 2000)) {
            return;
        }
        m_lastRejectAckMs = nowMs;
    }
#endif

    char requestId[48] = {0};
    if (!hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField)) {
        std::strncpy(requestId, "unauthorized", sizeof(requestId) - 1);
    }

    const char* reason = m_ownerClientId[0] ? "already_paired" : "not_paired";

    const uint32_t applied = m_appState.appliedConfigVersion();
    char payload[hfmp::kPayloadCap];
    if (hfmp::formatDesiredAck(payload, sizeof(payload), syncAckAction, requestId,
                               m_cloud->getHubId(), m_cloud->getHouseholdId(),
                               m_cloud->getCurrentEpoch(), applied, false, reason) < 0) {
        return;
    }
    if (publishHfmpEvt(payload)) {
        TH_LOGF("[Coordinator] Published %s ok=false reason=%s request_id=%s\n",
                      syncAckAction, reason, requestId);
    }
}

void TappyHeroesCoordinator::publishRetainedPairingState() {
    if (!m_cloud || !m_cloud->isConnected()) return;
    const char* hh = m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";
    const char* hub = m_cloud->getHubId() ? m_cloud->getHubId() : "";
    if (!hh[0] || !hub[0]) return;

    char topic[160];
    std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/pairing", hh, hub);

    const bool paired = (m_ownerClientId[0] != '\0');
    char verifier[65]{};
    char seat0Hash[17]{};
    if (paired && m_hubCmdKey[0] != '\0') {
        PairingCrypto::deriveClaimVerifier(m_hubCmdKey, verifier);
    }
    if (paired) {
        PairingCrypto::computeSeatHash(m_ownerClientId, seat0Hash);
    }

    char payload[640];
    std::snprintf(payload, sizeof(payload),
        "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"pairing\",\"kind\":\"hub_status\","
        "\"type\":\"PAIRING_STATE\",\"state\":\"%s\","
        "\"action\":\"HUB_PAIRING_STATUS\",\"hub_id\":\"%s\",\"household_id\":\"%s\","
        "\"paired\":%s,\"pair_epoch\":\"%s\",\"claim_verifier\":\"%s\","
        "\"seat0_hash\":\"%s\",\"seat_rev\":%u,\"seat_count\":%u,"
        "\"household_gen\":%u,\"applied_lock_epoch\":%u,\"ts\":%u}",
        paired ? "paired" : "unpaired",
        hub, hh, paired ? "true" : "false", m_pairEpoch, verifier, seat0Hash,
        static_cast<unsigned>(m_seatRev),
        static_cast<unsigned>(pairedSeatCount()),
        static_cast<unsigned>(m_householdGen),
        static_cast<unsigned>(m_appliedLockEpoch),
        static_cast<unsigned>(time(nullptr)));

    m_cloud->publishTelemetry(topic, payload, 1, /*retain=*/true);
    TH_LOGF("[Coordinator] Published retained PAIRING_STATE state=%s paired=%s seats=%u epoch=%s\n",
            paired ? "paired" : "unpaired", paired ? "true" : "false",
            static_cast<unsigned>(pairedSeatCount()), m_pairEpoch);
}

bool TappyHeroesCoordinator::handleArmCoparentInviteJson(const char* json) {
    if (!json) return false;
    char clientId[64]{};
    char requestId[48]{};
    char inviteNonce[16]{};
    hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);

    const char* hub = m_cloud ? m_cloud->getHubId() : "";
    const char* hh = m_cloud ? m_cloud->getHouseholdId() : "";
    const uint32_t epoch = currentTimeSec();

    auto sendAck = [&](bool ok, const char* reason) {
        char buf[hfmp::kPayloadCap];
        if (hfmp::formatInviteAck(buf, sizeof(buf), "ARM_COPARENT_INVITE_ACK", requestId, hub, hh,
                                  epoch, ok, reason, m_householdGen) > 0) {
            publishHfmpEvt(buf);
        }
    };

    if (!hasOwnerClientId()) {
        sendAck(false, "not_paired");
        return false;
    }
    if (std::strcmp(clientId, m_ownerClientId) != 0) {
        sendAck(false, "not_owner");
        return false;
    }
    if (!verifyV2CommandAuth(json, "ARM_COPARENT_INVITE")) {
        sendAck(false, "invalid_sig");
        return false;
    }
    if (hasCoParentClientId()) {
        sendAck(false, "household_full");
        return false;
    }

    uint32_t ttlSec = 600u;
    hfmp::extractUintField(json, "ttl_sec", ttlSec);
    if (ttlSec < 30u || ttlSec > 3600u) ttlSec = 600u;

    if (extractJsonStringField(json, "invite_nonce", inviteNonce, sizeof(inviteNonce)) && inviteNonce[0]) {
        armCoparentNonce(inviteNonce, ttlSec);
    } else {
        mintCoparentNonce(ttlSec);
    }
    sendAck(true, "armed");
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    TH_LOGF("[Coordinator] Co-parent invite armed ttl=%us\n", static_cast<unsigned>(ttlSec));
#else
    TH_LOGF("[Coordinator] Co-parent invite armed nonce=%s ttl=%us\n",
            m_coparentNonce, static_cast<unsigned>(ttlSec));
#endif
    return true;
}

bool TappyHeroesCoordinator::handleRegisterCoparentJson(const char* json) {
    if (!json) return false;
    char clientId[64]{};
    char requestId[48]{};
    char coParentId[64]{};
    char coParentName[48]{};
    hfmp::extractClientId(json, clientId, sizeof(clientId), extractJsonStringField);
    hfmp::extractRequestId(json, requestId, sizeof(requestId), extractJsonStringField);
    extractJsonStringField(json, "coparent_cid", coParentId, sizeof(coParentId));
    if (coParentId[0] == '\0') {
        extractJsonStringField(json, "coparent_client_id", coParentId, sizeof(coParentId));
    }
    extractJsonStringField(json, "coparent_name", coParentName, sizeof(coParentName));

    const char* hub = m_cloud ? m_cloud->getHubId() : "";
    const char* hh = m_cloud ? m_cloud->getHouseholdId() : "";
    const uint32_t epoch = currentTimeSec();

    auto sendAck = [&](bool ok, const char* reason) {
        char buf[hfmp::kPayloadCap];
        if (hfmp::formatInviteAck(buf, sizeof(buf), "REGISTER_COPARENT_ACK", requestId, hub, hh,
                                  epoch, ok, reason, m_householdGen) > 0) {
            publishHfmpEvt(buf);
        }
    };

    if (!hasOwnerClientId() || std::strcmp(clientId, m_ownerClientId) != 0) {
        sendAck(false, hasOwnerClientId() ? "not_owner" : "not_paired");
        return false;
    }
    if (!verifyV2CommandAuth(json, "REGISTER_COPARENT")) {
        sendAck(false, "invalid_sig");
        return false;
    }
    if (coParentId[0] == '\0' || std::strcmp(coParentId, m_ownerClientId) == 0) {
        sendAck(false, "bad_request");
        return false;
    }
    if (hasCoParentClientId() && std::strcmp(m_coParentClientId, coParentId) != 0) {
        sendAck(false, "household_full");
        return false;
    }

    std::strncpy(m_coParentClientId, coParentId, sizeof(m_coParentClientId) - 1);
    m_coParentClientId[sizeof(m_coParentClientId) - 1] = '\0';
    std::strncpy(m_coParentPhoneName,
                 coParentName[0] ? coParentName : "Co-Parent",
                 sizeof(m_coParentPhoneName) - 1);
    m_coParentPhoneName[sizeof(m_coParentPhoneName) - 1] = '\0';
    m_coparentNonce[0] = '\0';
    m_coparentNonceIssuedMs = 0;
    m_coparentNonceTtlMs = 0;
    ++m_seatRev;
    persistOwnerClientId();
    publishRetainedPairingState();
    sendAck(true, "coparent_registered");
    TH_LOGF("[Coordinator] Registered Seat 1 co-parent=%s name=%s\n",
            m_coParentClientId, m_coParentPhoneName);
    return true;
}

void TappyHeroesCoordinator::handleParentPresenceTopicJson(int seat, const char* json) {
    if (!json || seat < 0 || seat > 1) return;
    if (seat == 0 && !hasOwnerClientId()) return;
    if (seat == 1 && !hasCoParentClientId()) return;

    const bool online =
        std::strstr(json, "\"online\":true") != nullptr ||
        std::strstr(json, "\"online\": true") != nullptr;
    const bool editing =
        online && (std::strstr(json, "\"editing\":true") != nullptr ||
                   std::strstr(json, "\"editing\": true") != nullptr);
    char name[48]{};
    if (extractJsonStringField(json, "name", name, sizeof(name)) && name[0]) {
        std::strncpy(m_parentPresence[seat].name, name, sizeof(m_parentPresence[seat].name) - 1);
        m_parentPresence[seat].name[sizeof(m_parentPresence[seat].name) - 1] = '\0';
    }
    m_parentPresence[seat].online = online;
    m_parentPresence[seat].editing = editing;
    m_parentPresence[seat].lastSeenSec = currentTimeSec();
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    m_parentPresence[seat].lastSeenMs = millis();
#else
    m_parentPresence[seat].lastSeenMs = m_parentPresence[seat].lastSeenSec * 1000u;
#endif
    TH_LOGF("[Coordinator] Presence topic seat=%d online=%s editing=%s\n",
            seat, online ? "true" : "false", editing ? "true" : "false");
    refreshActiveParentsDisplay();
}

bool TappyHeroesCoordinator::handleParentPresenceSummaryJson(const char* json) {
    if (!json) return false;
    const char* seatsKey = std::strstr(json, "\"seats\"");
    if (!seatsKey) return false;
    const char* arrStart = std::strchr(seatsKey, '[');
    if (!arrStart) return false;
    const char* arrEnd = std::strchr(arrStart, ']');
    if (!arrEnd) return false;

    const uint32_t nowSec = currentTimeSec();
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t nowMs = millis();
#else
    const uint32_t nowMs = nowSec * 1000u;
#endif

    const char* cur = arrStart + 1;
    while (cur < arrEnd) {
        const char* objStart = std::strchr(cur, '{');
        if (!objStart || objStart >= arrEnd) break;
        const char* objEnd = std::strchr(objStart, '}');
        if (!objEnd || objEnd > arrEnd) break;
        const size_t objLen = static_cast<size_t>(objEnd - objStart + 1);
        char item[160]{};
        const size_t copyLen = objLen < sizeof(item) - 1 ? objLen : sizeof(item) - 1;
        std::memcpy(item, objStart, copyLen);
        item[copyLen] = '\0';

        uint32_t seatVal = 99;
        if (hfmp::extractUintField(item, "s", seatVal) && seatVal <= 1) {
            const bool seatPaired = (seatVal == 0) ? hasOwnerClientId() : hasCoParentClientId();
            if (seatPaired) {
                const bool on =
                    std::strstr(item, "\"on\":true") != nullptr ||
                    std::strstr(item, "\"on\": true") != nullptr;
                const bool ed =
                    on && (std::strstr(item, "\"ed\":true") != nullptr ||
                           std::strstr(item, "\"ed\": true") != nullptr);
                char nm[48]{};
                if (extractJsonStringField(item, "n", nm, sizeof(nm)) && nm[0]) {
                    std::strncpy(m_parentPresence[seatVal].name, nm,
                                 sizeof(m_parentPresence[seatVal].name) - 1);
                    m_parentPresence[seatVal].name[sizeof(m_parentPresence[seatVal].name) - 1] = '\0';
                }
                m_parentPresence[seatVal].online = on;
                m_parentPresence[seatVal].editing = ed;
                m_parentPresence[seatVal].lastSeenSec = nowSec;
                m_parentPresence[seatVal].lastSeenMs = nowMs;
            }
        }
        cur = objEnd + 1;
    }

    refreshActiveParentsDisplay();
    return true;
}

void TappyHeroesCoordinator::checkParentPresenceTimeout(uint32_t currentEpoch) {
    bool changed = false;
#if defined(ARDUINO) || defined(TH_HUB_SIM)
    const uint32_t nowMs = millis();
#endif
    for (int seat = 0; seat < 2; ++seat) {
        if (!m_parentPresence[seat].online) continue;
        bool timedOut = false;
        if (currentEpoch > 0 && m_parentPresence[seat].lastSeenSec > 0 &&
            currentEpoch > m_parentPresence[seat].lastSeenSec &&
            (currentEpoch - m_parentPresence[seat].lastSeenSec) > kParentPresenceTimeoutSec) {
            timedOut = true;
        }
#if defined(ARDUINO) || defined(TH_HUB_SIM)
        if (!timedOut && m_parentPresence[seat].lastSeenMs > 0 &&
            (nowMs - m_parentPresence[seat].lastSeenMs) > kParentPresenceTimeoutMs) {
            timedOut = true;
        }
#endif
        if (timedOut) {
            m_parentPresence[seat].online = false;
            m_parentPresence[seat].editing = false;
            changed = true;
            TH_LOGF("[Coordinator] Parent presence timeout seat=%d -> offline\n", seat);
        }
    }
    if (changed) {
        enqueueUi(UiCommand::make(UiCommandType::RefreshActiveParents));
    }
}

void TappyHeroesCoordinator::publishTelemetryState() {
    if (!m_cloud || !m_cloud->isConnected()) return;
    const char* hh = m_cloud->getHouseholdId() ? m_cloud->getHouseholdId() : "";
    const char* hub = m_cloud->getHubId() ? m_cloud->getHubId() : "";
    if (!hh[0] || !hub[0]) return;

    char topic[160];
    std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/telemetry", hh, hub);

    char payload[384];
#ifndef TH_FIRMWARE_VERSION
#define TH_FIRMWARE_VERSION "V000.000.001"
#endif
    std::snprintf(payload, sizeof(payload),
        "{\"device_id\":\"%s\",\"firmware_version\":\"%s\",\"timestamp\":%u,\"uptime_seconds\":%lu,\"wifi_connected\":true}",
        hub,
        TH_FIRMWARE_VERSION,
        m_cloud->getCurrentEpoch(),
        static_cast<unsigned long>(millis() / 1000));

    // Live presence beat — retain=false (PWA ignores retain=1 telemetry by design).
    m_cloud->publishTelemetry(topic, payload, 0, /*retain=*/false);
    TH_LOGF("[Coordinator] Published live telemetry firmware=%s -> %s\n",
            TH_FIRMWARE_VERSION, topic);
}


} // namespace tappyheroes::app

