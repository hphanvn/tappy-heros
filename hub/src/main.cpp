// =============================================================================
// Tappy Heroes - Main Entry Point (Hexagonal Architecture / FreeRTOS Multi-Task)
// Board:  WT32-SC01 Plus (ESP32-S3)
// Peripherals: PN532 NFC, MAX98357A I2S amp, ST7796S TFT + FT5x06 touch
// =============================================================================

#include <Arduino.h>
#include <Wire.h>
#include <lvgl.h>
#include <nvs_flash.h>
#include <Preferences.h>
#include "board/BuildConfig.h"
#include "board/Log.h"
#include "board/HardwarePinout.h"
#include "board/DisplayConfig.h"
#include "board/AudioPlayer.h"

// Hexagonal Architecture Headers
#include "domain/HeroEntities.h"
#include "domain/AntiCheatEngine.h"
#include "domain/PointLedger.h"
#include "hal/INfcReader.h"
#include "hal/IAudioEngine.h"
#include "hal/IDisplayEngine.h"
#include "hal/IStorageService.h"
#include "app/TappyHeroesCoordinator.h"
#include "app/StackWatermark.h"
#include "adapters/Pn532NfcAdapter.h"
#include "board/NfcUtils.h"
#include "adapters/I2sAudioAdapter.h"
#include "adapters/LvglDisplayAdapter.h"
#include "adapters/NvsStorageAdapter.h"
#include "adapters/StaticHeroRegistry.h"
#include "adapters/SystemSecurityAdapter.h"
#include "adapters/Esp32OtaAdapter.h"
#include "adapters/Esp32MqttCloudAdapter.h"
#include "adapters/WifiProvisioningPortal.h"
#include <WiFi.h>
#include <esp_heap_caps.h>
#include <cstring>
#include <new>

// ---------------------------------------------------------------------------
// Display constants
// ---------------------------------------------------------------------------
static constexpr uint16_t SCREEN_W = 480;
static constexpr uint16_t SCREEN_H = 320;

// LVGL draw buffer — prefer PSRAM (see setup); frees internal DRAM for MQTTS TLS.
static lv_disp_draw_buf_t  drawBuf;
static lv_color_t*         buf1 = nullptr;
static lv_color_t*         buf2 = nullptr;

// ---------------------------------------------------------------------------
// Hardware Instances & Adapters
// ---------------------------------------------------------------------------
static LGFX tft;
static AudioPlayer rawAudioPlayer;

// Hero Registry
static tappyheroes::adapters::StaticHeroRegistry heroRegistry;

// NFC Subsystem via pure High-Speed UART (HSU) on GPIO 10 (RX) and GPIO 11 (TX)
static tappyheroes::adapters::Pn532NfcAdapter  nfcAdapter(PIN_NFC_RX, PIN_NFC_TX);
static tappyheroes::adapters::I2sAudioAdapter  audioAdapter(&rawAudioPlayer);
static tappyheroes::adapters::LvglDisplayAdapter displayAdapter(&tft, PIN_BL_PWM, &heroRegistry, &audioAdapter);
static tappyheroes::adapters::NvsStorageAdapter storageAdapter;
static tappyheroes::adapters::Esp32OtaAdapter otaAdapter(&displayAdapter);
#ifndef TAPPYHEROES_MQTT_URI
// Must match the PWA's EMQX Cloud Serverless deployment (see VITE_MQTT_BROKER_URL).
// Public broker.emqx.io is a different cluster — pairing will time out if the hub is there.
#define TAPPYHEROES_MQTT_URI "mqtts://your-broker.emqxsl.com:8883"
#endif
#ifndef TAPPYHEROES_MQTT_PASS
#define TAPPYHEROES_MQTT_PASS ""
#endif

static tappyheroes::adapters::Esp32MqttCloudAdapter cloudAdapter("hh-1", TAPPYHEROES_MQTT_URI);
static tappyheroes::adapters::WifiProvisioningPortal wifiProvisioning;

static tappyheroes::app::TappyHeroesCoordinator* s_coordinator = nullptr;

// ---------------------------------------------------------------------------
// LVGL <-> LovyanGFX bridge callbacks
// ---------------------------------------------------------------------------
static void lvgl_flush_cb(lv_disp_drv_t* drv, const lv_area_t* area, lv_color_t* color_p) {
    uint32_t w = (area->x2 - area->x1 + 1);
    uint32_t h = (area->y2 - area->y1 + 1);

    static uint32_t flushCount = 0;
    flushCount++;
    if (flushCount <= 40) {
        TH_LOGF("[LVGL Flush #%u] Area: (%d,%d) to (%d,%d) [%ux%u]\n",
                      flushCount, area->x1, area->y1, area->x2, area->y2, w, h);
    }

    tft.startWrite();
    tft.setWindow(area->x1, area->y1, area->x2, area->y2);
    tft.writePixels((const lgfx::rgb565_t*)color_p, w * h);
    tft.endWrite();

    lv_disp_flush_ready(drv);
}

static bool s_wasEnergySavingOnPress = false;

static void lvgl_touch_cb(lv_indev_drv_t* drv, lv_indev_data_t* data) {
    uint16_t tx, ty;
    if (tft.getTouch(&tx, &ty)) {
        if (displayAdapter.isEnergySaving()) {
            displayAdapter.wakeUp();
            s_wasEnergySavingOnPress = true;
            data->state = LV_INDEV_STATE_REL;
            return;
        }
        if (s_wasEnergySavingOnPress) {
            data->state = LV_INDEV_STATE_REL;
            return;
        }
        displayAdapter.notifyActivity();
        data->state   = LV_INDEV_STATE_PR;
        data->point.x = tx;
        data->point.y = ty;
    } else {
        s_wasEnergySavingOnPress = false;
        data->state = LV_INDEV_STATE_REL;
    }
}

// ---------------------------------------------------------------------------
// FreeRTOS Background NFC Polling Task
// ---------------------------------------------------------------------------
static TaskHandle_t s_nfcTaskHandle = nullptr;

static void taskNfcScanner(void* pvParameters) {
    (void)pvParameters;
    TH_LOGLN("[FreeRTOS: t_nfc_scan] Task started on Core 0");

    if (!nfcAdapter.isOperational()) {
        TH_LOGLN("[FreeRTOS: t_nfc_scan] PN532 NFC not detected - task suspended cleanly");
        s_nfcTaskHandle = nullptr;
        vTaskDelete(NULL);
        return;
    }

    TH_LOGLN("[FreeRTOS: t_nfc_scan] PN532 NFC active & polling for Hero Bands...");

    tappyheroes::hal::NfcTagResult tag{};

    while (true) {
        static uint32_t lastWmMs = 0;
        static uint8_t lastUid[7] = {0};
        static uint8_t lastUidLen = 0;
        static uint32_t lastAcceptedMs = 0;
        // Ignore same-UID re-reads while the kid holds the band (keeps poll alive).
        static constexpr uint32_t kSameUidCooldownMs = 250;

        tappyheroes::app::logStackWatermarkPeriodic("t_nfc_scan", lastWmMs, millis(), 60000);

        // SoftAP / Pair QR owns the glass — do not poll PN532 (Core 0 Wi‑Fi SoftAP needs the CPU).
        if (s_coordinator->isMatingGlassActive() || wifiProvisioning.isActive()) {
            vTaskDelay(pdMS_TO_TICKS(500));
            continue;
        }

        // 15ms PN532 timeout — minimize detect latency.
        if (nfcAdapter.pollTag(tag, 15)) {
            const uint32_t nowMs = millis();
            const bool sameUid =
                lastUidLen == tag.uidLength &&
                tag.uidLength > 0 &&
                std::memcmp(lastUid, tag.uid, tag.uidLength) == 0;
            if (sameUid && (nowMs - lastAcceptedMs) < kSameUidCooldownMs) {
                vTaskDelay(pdMS_TO_TICKS(5));
                continue;
            }

            lastUidLen = tag.uidLength;
            if (tag.uidLength > 0) {
                const uint8_t n = (tag.uidLength > sizeof(lastUid)) ? sizeof(lastUid) : tag.uidLength;
                std::memcpy(lastUid, tag.uid, n);
                lastUidLen = n;
            }
            lastAcceptedMs = nowMs;

            // Hot path first: wake + sound + enqueue BEFORE Serial logging (DEV Serial is slow).
            uint32_t currentEpoch = cloudAdapter.getCurrentEpoch();
            displayAdapter.notifyActivity();
            if (displayAdapter.isEnergySaving()) {
                displayAdapter.wakeUp();
            }
            audioAdapter.playCue(tappyheroes::hal::AudioCue::HERO_TAG_SCAN);
            s_coordinator->enqueueTagScan(tag, currentEpoch);

            char uidStr[32] = {0};
            nfc::formatUid(tag.uid, tag.uidLength, uidStr, sizeof(uidStr));
            TH_LOGF("[NFC] Hero Band Detected! UID: %s (Length: %u bytes) - queued\n",
                          uidStr, tag.uidLength);
        }

        vTaskDelay(pdMS_TO_TICKS(8));
    }
}

/// SoftAP setup must not share Core 0 with PN532 polling — start NFC only after provisioning.
static void startNfcScannerTaskIfNeeded() {
    if (s_nfcTaskHandle != nullptr) return;
    if (wifiProvisioning.isActive()) return;
    if (!nfcAdapter.isOperational()) {
        // PN532 not probed yet — ensureRuntimeServices() must run first.
        return;
    }
    // Stack tuned to 3KB (field watermark shows ~1.8KB used) to preserve internal DRAM.
    xTaskCreatePinnedToCore(taskNfcScanner, "t_nfc_scan", 3072, NULL, 3, &s_nfcTaskHandle, 0);
}

static bool s_audioInitialized = false;
static TaskHandle_t s_questSchedHandle = nullptr;
static bool s_questTapBound = false;
static bool s_securityAudited = false;

/// I2S init corrupts the LCD bus once — never do this while SoftAP owns Core 0 / the glass.
static void ensureAudioInitialized() {
    if (s_audioInitialized) return;
    if (wifiProvisioning.isActive()) return;
    if (audioAdapter.initialize(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT, 22050)) {
        TH_LOGLN("[Audio] I2S DAC initialised with FreeRTOS background worker on Core 0");
        tft.begin();
        tft.setRotation(3);
        tft.setBrightness(240);
        lv_obj_invalidate(lv_scr_act());
        lv_refr_now(NULL);
        TH_LOGLN("[Display] Recovered display bus after I2S initialization");
    } else {
        TH_LOGLN("[WARN] Audio init failed - proceeding without I2S");
    }
    s_audioInitialized = true;
}

static void startQuestSchedulerIfNeeded() {
    if (s_questSchedHandle != nullptr) return;
    if (wifiProvisioning.isActive()) return;
    xTaskCreatePinnedToCore([](void*) {
        TH_LOGLN("[FreeRTOS: t_quest_sched] Quest scheduler started on Core 0");
        for (;;) {
            static uint32_t lastWmMs = 0;
            tappyheroes::app::logStackWatermarkPeriodic("t_quest_sched", lastWmMs, millis(), 60000);
            if (wifiProvisioning.isActive()) {
                vTaskDelay(pdMS_TO_TICKS(1000));
                continue;
            }
            // Boot-gate readiness is latched inside tickQuestScheduler (single owner).
            s_coordinator->tickQuestScheduler(cloudAdapter.getCurrentEpoch());
            vTaskDelay(pdMS_TO_TICKS(1000));
        }
    // 10 KiB — ensures safe headroom when due quest auto-wake & cohort activation fire.
    }, "t_quest_sched", 10240, NULL, 1, &s_questSchedHandle, 0);
}

static void bindQuestTapCallbackIfNeeded() {
    if (s_questTapBound) return;
    displayAdapter.setQuestTapCallback([](uint8_t questIndex) {
        s_coordinator->onDashboardQuestRowTapped(questIndex);
    });
    s_questTapBound = true;
}

/// Lean path before STA+MQTTS — owner/MQTT handler only (keeps internal DRAM for TLS).
static void ensureMqttPathReady() {
    if (wifiProvisioning.isActive()) return;
    (void)s_coordinator->ensureMqttRuntime();
}

/// After SoftAP (or once MQTTS is up / connecting): NFC/audio/OTA/household + tasks.
static void ensurePostNetworkRuntime() {
    if (wifiProvisioning.isActive()) return;

    if (!s_securityAudited) {
        tappyheroes::adapters::SystemSecurityAdapter::runAudit();
        s_securityAudited = true;
    }

    (void)s_coordinator->ensureRuntimeServices();
    ensureAudioInitialized();
    bindQuestTapCallbackIfNeeded();
    startNfcScannerTaskIfNeeded();
    startQuestSchedulerIfNeeded();
}

// ---------------------------------------------------------------------------
// Zero-Friction Hardware Onboarding & Network State Transition Helpers
// ---------------------------------------------------------------------------
static void onProvisioningWifiSubmitted(const char* ssid, const char* password, void* userData);


// When MQTT is slow on first connect, unpaired hubs must not fall through to the
// Hero Loading screen. Pair QR is shown as soon as home Wi-Fi is up; the subtitle
// flips to "online" once the broker connects (claim still needs MQTT).
static bool s_pairQrAwaitingMqtt = false;

// SoftAP /save must return immediately — connect runs on the main loop.
static char s_pendingWifiSsid[64]{};
static char s_pendingWifiPass[64]{};
static volatile bool s_pendingWifiConnect = false;

static void startSoftApWithQr(const char* contextTag) {
    wifiProvisioning.setCredentialsSubmittedHandler(onProvisioningWifiSubmitted);
    displayAdapter.showSplashStatus("Starting setup Wi-Fi...");
    wifiProvisioning.start();
    if (!wifiProvisioning.isActive() || wifiProvisioning.getApSsid()[0] == '\0') {
        displayAdapter.showSplashStatus("Setup Wi-Fi failed - reboot hub");
        TH_LOGF("[%s] SoftAP failed to start\n", contextTag ? contextTag : "System");
        return;
    }
    char wifiQr[128]{};
    wifiProvisioning.buildWifiQrString(wifiQr, sizeof(wifiQr));
    displayAdapter.showSoftApQr(wifiQr, wifiProvisioning.getApSsid(), wifiProvisioning.getApPassword());
    s_coordinator->setMatingGlassActive(true);
    TH_LOGF("[%s] SoftAP setup screen shown: SSID=%s IP=%s\n",
            contextTag ? contextTag : "System",
            wifiProvisioning.getApSsid(),
            WiFi.softAPIP().toString().c_str());
}

static void showClaimPairQr(const char* reason) {
    // Forget / CDN pause can leave Wi-Fi up with no MQTT client. Kick the broker
    // before we decide the Pair subtitle, or glass stays on "connecting..." forever.
    if (!cloudAdapter.isConnected()) {
        // Explicit Pair/Forget remint may preempt an HTTPS lease; periodic kicks must not.
        cloudAdapter.ensureMqttBrokerRunning(/*preemptHttpsLease=*/true);
    }

    char pairingUrl[224];
    const char* manualCode = nullptr;
    if (s_coordinator->isQrModeCoParent() && s_coordinator->getCoparentNonce()[0] != '\0') {
        manualCode = s_coordinator->getCoparentNonce();
        std::snprintf(pairingUrl, sizeof(pairingUrl),
                      "https://app.kiddoji.com/join#h=%s&e=%s&i=%s",
                      cloudAdapter.getHubId(),
                      s_coordinator->getPairEpoch(),
                      s_coordinator->getCoparentNonce());
    } else {
        s_coordinator->mintClaimNonce();
        manualCode = s_coordinator->getClaimNonce();
        std::snprintf(pairingUrl, sizeof(pairingUrl),
                      "https://app.kiddoji.com/pair#h=%s&e=%s&s=%s",
                      cloudAdapter.getHubId(),
                      s_coordinator->getActiveQrPairEpoch(),
                      s_coordinator->getPairSecret());
    }
    const bool cloudReady = cloudAdapter.isConnected();
    const bool authMissing = !cloudAdapter.hasMqttCredentials();

    // Skip splash delay on Forget/reclaim remints — parents already waited on glass.
    const bool skipSplash =
        reason &&
        (std::strstr(reason, "pair-request") || std::strstr(reason, "reclaim") ||
         std::strstr(reason, "unpaired-force") || std::strstr(reason, "skip-unpaired"));
    if (!skipSplash) {
        displayAdapter.showSplashStatus(
            s_coordinator->isQrModeCoParent()
                ? "Add Co-Parent"
                : (s_coordinator->hasOwnerClientId() ? "Re-pair phone" : "Ready to pair"));
        delay(400);
    }

    // SoftAP is off here — Pair UI must not ask parents to join Kiddoji-Setup.
    displayAdapter.showPairQr(pairingUrl, WiFi.SSID().c_str(), cloudReady, authMissing, manualCode);
    s_coordinator->setMatingGlassActive(true);
    s_pairQrAwaitingMqtt = !cloudReady;
    // Phone pair-wait needs telemetry for this hubId; pulse fast while QR is up.
    cloudAdapter.setPairingPresenceBoost(true);
    // Never log raw secrets or invite tokens to RemoteDiagLog / Serial on device hardware.
    TH_LOG_ALWAYSF(
        "[System] Pair QR shown (%s): hub=%s epoch=%s s=*** (wifi=%s owner=%s mqtt=%s auth=%s deferred=%s paused=%s)\n",
        reason ? reason : "ok", cloudAdapter.getHubId(), s_coordinator->getActiveQrPairEpoch(),
        WiFi.SSID().c_str(),
        s_coordinator->hasOwnerClientId() ? "yes" : "no",
        cloudReady ? "up" : "pending",
        authMissing ? "missing" : "ok",
        cloudAdapter.isMqttStartDeferred() ? "yes" : "no",
        cloudAdapter.isMqttBrokerPaused() ? "yes" : "no");
    if (authMissing) {
        TH_LOG_ALWAYSLN("[System] MQTT username empty - Pair claim blocked until MQTTAUTH or factory bake");
    }
}

static const char* wifiStatusReason(wl_status_t st) {
    switch (st) {
        case WL_CONNECTED: return "Connected";
        case WL_NO_SSID_AVAIL: return "SSID not found (needs 2.4GHz)";
        case WL_CONNECT_FAILED: return "Wrong password / auth failed";
        case WL_CONNECTION_LOST: return "Connection lost";
        case WL_DISCONNECTED: return "Timed out / DHCP failed";
        default: return "Connect failed";
    }
}

static bool handleWifiAndCloudConnection(const char* ssid, const char* password) {
    char statusBuf[96];
    std::snprintf(statusBuf, sizeof(statusBuf), "Connecting to Wi-Fi: %s...", ssid);
    TH_LOGF("\n[System] %s\n", statusBuf);
    displayAdapter.showSplashStatus(statusBuf);

    cloudAdapter.connect(ssid, password);

    uint32_t startMs = millis();
    uint32_t lastSec = 0;
    constexpr uint32_t kWifiTimeoutMs = 25000;
    while (!cloudAdapter.isWifiConnected() && (millis() - startMs < kWifiTimeoutMs)) {
        displayAdapter.update();
        delay(150);
        uint32_t elapsedSec = (millis() - startMs) / 1000;
        if (elapsedSec != lastSec && elapsedSec > 2) {
            lastSec = elapsedSec;
            std::snprintf(statusBuf, sizeof(statusBuf), "Connecting to Wi-Fi (%us)...",
                          (unsigned)((kWifiTimeoutMs / 1000) - elapsedSec));
            displayAdapter.showSplashStatus(statusBuf);
        }
    }

    if (cloudAdapter.isWifiConnected()) {
        tappyheroes::adapters::Esp32MqttCloudAdapter::configureNetworkStability();
        TH_LOGF("[System] Wi-Fi Connected! IP: %s (RSSI: %d dBm)\n",
                      WiFi.localIP().toString().c_str(), WiFi.RSSI());
        // Only persist credentials once they're proven to actually work.
        storageAdapter.saveString("wifi_ssid", ssid);
        storageAdapter.saveString("wifi_pass", password);
        displayAdapter.showSplashStatus("Saying hi to Tappy Heroes...");

        startMs = millis();
        while (!cloudAdapter.isConnected() && (millis() - startMs < 8000)) {
            cloudAdapter.loop();
            displayAdapter.update();
            delay(150);
        }

        // Wi-Fi succeeded — mark gate progress.
        s_coordinator->getAppState().setWifiReady(true);
        if (cloudAdapter.isConnected()) {
            TH_LOGLN("[System] Connected to Tappy Heroes Cloud & App!");
            s_coordinator->getAppState().setMqttReady(true);
            if (cloudAdapter.isTimeSynced()) {
                s_coordinator->getAppState().setNtpReady(true);
            }
            // Unpaired hub: show Pair QR so the phone can auto-claim via deep link.
            if (!s_coordinator->hasOwnerClientId()) {
                showClaimPairQr("mqtt-ready");
            } else {
                displayAdapter.showSplashStatus("All set!");
                delay(1200);
                displayAdapter.transitionToLoading();
                // Prefer Ready copy when NVS already restored quests; otherwise wait for
                // companion sync. tickQuestScheduler also refreshes once the gate is open.
                if (s_coordinator->getAppState().hasReceivedFirstSync()) {
                    displayAdapter.setLoadingStatusText("Tap Quest Band to finish!");
                    TH_LOGLN("[System] Loading Screen active - Ready (cached household)");
                } else {
                    displayAdapter.setLoadingStatusText("Getting your quests...");
                    TH_LOGLN("[System] Loading Screen active - Getting your quests...");
                }
            }
        } else if (!s_coordinator->hasOwnerClientId()) {
            // Unpaired + MQTT still down (DNS/TLS often >8s, or auth not baked).
            // Show Pair QR now — parents expect the claim screen after Wi-Fi. Subtitle
            // stays "connecting" until the broker is up; claim still needs MQTT.
            if (!cloudAdapter.hasMqttCredentials()) {
                TH_LOG_ALWAYSLN("[System] MQTT auth missing after Wi-Fi - showing Pair QR with auth error");
            } else {
                TH_LOG_ALWAYSLN("[System] MQTT not ready yet - showing Pair QR while cloud connects");
            }
            showClaimPairQr(cloudAdapter.hasMqttCredentials() ? "wifi-ready-mqtt-pending"
                                                              : "wifi-ready-mqtt-auth-missing");
        } else {
            // Already paired: Loading is fine while MQTT catches up.
            TH_LOGLN("[System] Cloud connection pending - entering Loading Screen");
            displayAdapter.showSplashStatus("Wi-Fi OK (Cloud reconnecting...)");
            delay(1200);
            displayAdapter.transitionToLoading();
            displayAdapter.setLoadingStatusText("Saying hi to Tappy Heroes...");
        }
        return true;
    } else {
        char failBuf[96];
        std::snprintf(failBuf, sizeof(failBuf), "Wi-Fi Failed: %s", wifiStatusReason(WiFi.status()));
        TH_LOGF("[System] %s (status code %d)\n", failBuf, static_cast<int>(WiFi.status()));
        displayAdapter.showSplashStatus(failBuf);
        delay(3000);
        // Give the parent a fresh chance to pick a network/re-enter the password —
        // without this, a wrong password would strand the Hub with no broadcasting AP.
        startSoftApWithQr("System");
        return false;
    }
}

// Fired by WifiProvisioningPortal once the parent submits SSID/password via the captive portal form.
// Must return quickly so the captive portal HTTP response finishes; STA+MQTT runs in loop().
static void onProvisioningWifiSubmitted(const char* ssid, const char* password, void* /*userData*/) {
    TH_LOGF("[Setup] Wi-Fi credentials received via captive portal for SSID: %s\n", ssid);
    if (!ssid || !ssid[0]) return;
    std::strncpy(s_pendingWifiSsid, ssid, sizeof(s_pendingWifiSsid) - 1);
    s_pendingWifiSsid[sizeof(s_pendingWifiSsid) - 1] = '\0';
    std::strncpy(s_pendingWifiPass, password ? password : "", sizeof(s_pendingWifiPass) - 1);
    s_pendingWifiPass[sizeof(s_pendingWifiPass) - 1] = '\0';
    wifiProvisioning.stop();
    s_coordinator->setMatingGlassActive(false);
    s_pendingWifiConnect = true;
}

static void simulateAppConnectionFlow() {
    TH_LOGLN("[System] Simulating Zero-Friction Onboarding connection sequence...");
    displayAdapter.showSplashStatus("Connecting to Wi-Fi: Home_WiFi...");
    for (int i = 0; i < 8; ++i) { displayAdapter.update(); delay(120); }

    displayAdapter.showSplashStatus("Saying hi to Tappy Heroes...");
    for (int i = 0; i < 8; ++i) { displayAdapter.update(); delay(120); }

    displayAdapter.showSplashStatus("All set!");
    for (int i = 0; i < 10; ++i) { displayAdapter.update(); delay(120); }

    displayAdapter.transitionToLoading();
    TH_LOGLN("[System] Simulation complete - Loading Screen active!");
}

#if TH_FACTORY_WIPE_NVS
/// One-shot full NVS erase for factory-* images, then mark wipe id so later boots keep data.
static void maybeFactoryWipeNvs() {
    Preferences marker;
    if (!marker.begin("th_factory", false)) {
        TH_LOG_ALWAYSLN("[Factory] Could not open th_factory namespace - skipping wipe");
        return;
    }
    const String done = marker.getString("wipe_id", "");
    if (done == TH_FACTORY_WIPE_ID) {
        marker.end();
        // Same binary rebooted / re-uploaded without a new factory build — keep Wi-Fi + pair.
        TH_LOG_ALWAYSF("[Factory] NVS wipe already applied (%s) - keeping Wi-Fi SSID and stored data\n",
                       TH_FACTORY_WIPE_ID);
        TH_LOG_ALWAYSLN("[Factory] Re-run FACTORY-* Build+Upload (new wipe token) or send FACTORYRESET");
        return;
    }
    marker.end();

    TH_LOG_ALWAYSF("[Factory] Wiping entire NVS including Wi-Fi SSID (token %s)...\n",
                   TH_FACTORY_WIPE_ID);
    esp_err_t err = nvs_flash_erase();
    if (err != ESP_OK) {
        TH_LOG_ALWAYSF("[Factory] nvs_flash_erase failed: %d\n", static_cast<int>(err));
        return;
    }
    err = nvs_flash_init();
    if (err != ESP_OK) {
        TH_LOG_ALWAYSF("[Factory] nvs_flash_init failed: %d\n", static_cast<int>(err));
        return;
    }

    // Belt-and-suspenders: erase STA credentials even if a Wi-Fi NVS remnant survived.
    WiFi.mode(WIFI_STA);
    WiFi.disconnect(true /* wifioff */, true /* eraseAP */);
    WiFi.mode(WIFI_OFF);

    // Clear persisted LittleFS quest outbox files so factory builds start clean.
    if (LittleFS.begin(false /* formatOnFail */, "/littlefs", 4, "spiffs")) {
        if (LittleFS.exists("/qoutbox.bin")) LittleFS.remove("/qoutbox.bin");
        if (LittleFS.exists("/qoutbox.tmp")) LittleFS.remove("/qoutbox.tmp");
        LittleFS.end();
    }

    Preferences mark;
    if (mark.begin("th_factory", false)) {
        mark.putString("wipe_id", TH_FACTORY_WIPE_ID);
        mark.end();
    }
    TH_LOG_ALWAYSLN("[Factory] NVS wiped (Wi-Fi cleared) - expect SoftAP setup, then Pair QR after online");
}
#endif

// ---------------------------------------------------------------------------
// Arduino setup() & loop()
// ---------------------------------------------------------------------------
void setup() {
    Serial.begin(115200);
    delay(1000);

    // Always-on boot identity (operational, not debug spam).
    TH_LOG_ALWAYSLN("\n==========================================");
    TH_LOG_ALWAYSLN("  Tappy Heroes - Hexagonal Hardware Hub");
    TH_LOG_ALWAYSF("  FW_BUILD: kid-ux-v20-sunny-nest (%s)\n", TH_BUILD_NAME);
    TH_LOG_ALWAYSLN("==========================================");
    TH_LOG_ALWAYSLN("Compiled: " __DATE__ " " __TIME__);
#if TH_FACTORY_WIPE_NVS
    maybeFactoryWipeNvs();
#endif
    TH_LOGLN("If crash logs still show old ELF SHA / no kid-ux-v20-sunny-nest, re-flash this build.");
    TH_LOG_ALWAYSF("[Memory] PSRAM Found: %s, Free Heap: %u (internal=%u, largest=%u), Free PSRAM: %u bytes\n",
                   psramFound() ? "YES" : "NO",
                   ESP.getFreeHeap(),
                   heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
                   heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
                   ESP.getFreePsram());

    // Security audit deferred until post-SoftAP (ensurePostNetworkRuntime) — keep setup lean.

    // 1. LovyanGFX display hardware initialization + Backlight pin assertion
    pinMode(PIN_BL_PWM, OUTPUT);
    digitalWrite(PIN_BL_PWM, HIGH);

    tft.begin();
    tft.setRotation(3);  // Landscape 480x320, rotated 180°
    tft.setBrightness(240);
    pinMode(PIN_BL_PWM, OUTPUT);
    digitalWrite(PIN_BL_PWM, HIGH);

    TH_LOGF("[Display] LovyanGFX panel initialized: %dx%d (rotation %d)\n",
                  tft.width(), tft.height(), tft.getRotation());

    // Hardware startup banner test to confirm display hardware & backlight are physically driven
    tft.fillScreen(TFT_NAVY);
    tft.setTextColor(TFT_GOLD, TFT_NAVY);
    tft.setTextSize(2);
    tft.drawString("Tappy Heroes Initializing...", 50, 145);
    delay(800);

    // 2. LVGL Graphics Framework initialization
    TH_LOGLN("[LVGL] Initializing LVGL core...");
    lv_init();
    TH_LOGLN("[LVGL] Core initialized successfully");

    // Prefer PSRAM for the LVGL draw buffer so internal DRAM stays free for MQTTS TLS
    // (mbedtls_ssl_setup needs ~40–50KB contiguous internal heap; -0x7F00 = ALLOC_FAILED).
    constexpr size_t BUF_PIXELS = SCREEN_W * 20; // 20 lines (19,200 bytes)
    bool drawBufInPsram = false;
    buf1 = (lv_color_t*)ps_malloc(BUF_PIXELS * sizeof(lv_color_t));
    if (buf1) {
        drawBufInPsram = true;
    } else {
        buf1 = (lv_color_t*)malloc(BUF_PIXELS * sizeof(lv_color_t));
    }
    if (!buf1) {
        TH_LOGLN("[LVGL] CRITICAL ERROR: Failed to allocate draw buffer buf1!");
    } else {
        TH_LOGF("[LVGL] Draw buffer allocated (%u bytes, %s)\n",
                      (unsigned)(BUF_PIXELS * sizeof(lv_color_t)),
                      drawBufInPsram ? "PSRAM" : "internal");
    }
    lv_disp_draw_buf_init(&drawBuf, buf1, nullptr, BUF_PIXELS);

    static lv_disp_drv_t dispDrv;
    lv_disp_drv_init(&dispDrv);
    dispDrv.hor_res = SCREEN_W;
    dispDrv.ver_res = SCREEN_H;
    dispDrv.flush_cb = lvgl_flush_cb;
    dispDrv.draw_buf = &drawBuf;
    lv_disp_drv_register(&dispDrv);

    static lv_indev_drv_t indevDrv;
    lv_indev_drv_init(&indevDrv);
    indevDrv.type = LV_INDEV_TYPE_POINTER;
    indevDrv.read_cb = lvgl_touch_cb;
    lv_indev_drv_register(&indevDrv);
    TH_LOGLN("[LVGL] Drivers registered");

    // 4. Allocate Coordinator in PSRAM (keeps ~65 KB internal DRAM free for MQTTS TLS),
    // then initialize SoftAP-lean coordinator shell (skips NFC/OTA/SD/household restore).
    {
        void* coordMem = nullptr;
        bool coordInPsram = false;
        if (psramFound()) {
            coordMem = heap_caps_malloc(sizeof(tappyheroes::app::TappyHeroesCoordinator),
                                        MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
            coordInPsram = (coordMem != nullptr);
        }
        if (!coordMem) {
            coordMem = std::malloc(sizeof(tappyheroes::app::TappyHeroesCoordinator));
        }
        if (!coordMem) {
            TH_LOG_ALWAYSLN("[Memory] FATAL: Failed to allocate TappyHeroesCoordinator!");
            return;
        }
        s_coordinator = new (coordMem) tappyheroes::app::TappyHeroesCoordinator(
            &nfcAdapter, &audioAdapter, &displayAdapter, &storageAdapter,
            &cloudAdapter, &heroRegistry, &otaAdapter);
        TH_LOG_ALWAYSF("[Memory] Coordinator (%u bytes) allocated in %s\n",
                       static_cast<unsigned>(sizeof(tappyheroes::app::TappyHeroesCoordinator)),
                       coordInPsram ? "PSRAM" : "internal");
    }

    TH_LOGLN("[Setup] SoftAP-lean coordinator shell...");
    s_coordinator->initializeSoftApShell();
    TH_LOG_ALWAYSF("[Memory] After UI init: internal=%u largest=%u psram=%u\n",
                   heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
                   heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
                   ESP.getFreePsram());

    char storedSsid[64] = {0};
    char storedPass[64] = {0};
    const bool hasStoredWifi =
        storageAdapter.loadString("wifi_ssid", storedSsid, sizeof(storedSsid)) &&
        std::strlen(storedSsid) > 0;

    // Seed MQTT broker/auth (cheap NVS) — needed before home Wi‑Fi connect / Pair.
    {
        char storedBrokerUri[128] = {0};
        char storedMqttUser[64] = {0};
        char storedMqttPass[64] = {0};
        const char* cloudUri = tappyheroes::adapters::Esp32MqttCloudAdapter::cloudBrokerUri();
        if (std::strstr(TAPPYHEROES_MQTT_URI, "broker.emqx.io") != nullptr) {
            TH_LOG_ALWAYSLN("[Setup] FATAL bake: TAPPYHEROES_MQTT_URI is public broker.emqx.io - using hard-coded Cloud URI");
        }
        const char* seedUri =
            (std::strstr(TAPPYHEROES_MQTT_URI, "broker.emqx.io") != nullptr) ? cloudUri : TAPPYHEROES_MQTT_URI;

        if (storageAdapter.loadString("mqtt_uri", storedBrokerUri, sizeof(storedBrokerUri)) && std::strlen(storedBrokerUri) > 0) {
            if (tappyheroes::adapters::Esp32MqttCloudAdapter::isPublicEmqxBroker(storedBrokerUri)) {
                TH_LOG_ALWAYSF("[Setup] Migrating MQTT URI off public broker (%s) -> %s\n",
                               storedBrokerUri, seedUri);
                std::strncpy(storedBrokerUri, seedUri, sizeof(storedBrokerUri) - 1);
                storedBrokerUri[sizeof(storedBrokerUri) - 1] = '\0';
                storageAdapter.saveString("mqtt_uri", storedBrokerUri);
            }
            TH_LOG_ALWAYSF("[Setup] MQTT broker URI: %s\n", storedBrokerUri);
            cloudAdapter.setBrokerUri(storedBrokerUri);
        } else {
            TH_LOG_ALWAYSF("[Setup] No MQTT URI in NVS - seeding: %s\n", seedUri);
            cloudAdapter.setBrokerUri(seedUri);
            storageAdapter.saveString("mqtt_uri", seedUri);
        }
        if (storageAdapter.loadString("mqtt_user", storedMqttUser, sizeof(storedMqttUser)) && std::strlen(storedMqttUser) > 0) {
            storageAdapter.loadString("mqtt_pass", storedMqttPass, sizeof(storedMqttPass));
            TH_LOG_ALWAYSF("[Setup] MQTT credentials for user: %s\n", storedMqttUser);
            cloudAdapter.setCredentials(storedMqttUser, storedMqttPass);
        }
#ifdef TAPPYHEROES_MQTT_USER
        else {
            TH_LOG_ALWAYSF("[Setup] No MQTT auth in NVS - seeding firmware user: %s\n", TAPPYHEROES_MQTT_USER);
            cloudAdapter.setCredentials(TAPPYHEROES_MQTT_USER, TAPPYHEROES_MQTT_PASS);
            storageAdapter.saveString("mqtt_user", TAPPYHEROES_MQTT_USER);
            storageAdapter.saveString("mqtt_pass", TAPPYHEROES_MQTT_PASS);
        }
#endif
        if (!cloudAdapter.hasMqttCredentials()) {
            TH_LOG_ALWAYSLN("[Setup] WARNING: No MQTT username - Pair claim will fail until MQTTAUTH or rebuild with secrets/mqtt.env");
        }
    }

    if (hasStoredWifi) {
        storageAdapter.loadString("wifi_pass", storedPass, sizeof(storedPass));
        TH_LOGF("[Setup] Found stored WiFi credentials for SSID: %s\n", storedSsid);
        // Known network — MQTT handler first, then STA+MQTTS.
        // NFC/audio/OTA wait until broker is up (see loop) so TLS keeps internal DRAM.
        ensureMqttPathReady();
        displayAdapter.showSplashScreen();
        handleWifiAndCloudConnection(storedSsid, storedPass);
        if (cloudAdapter.isConnected()) {
            ensurePostNetworkRuntime();
        }
    } else {
        TH_LOGLN("[Setup] No stored WiFi — SoftAP only (NFC/audio/quest/OTA deferred)");
        startSoftApWithQr("Setup");
    }

    // 5. Force immediate first render of SoftAP / splash
    TH_LOGLN("[Setup] Invalidating screen and calling lv_refr_now()...");
    lv_obj_invalidate(lv_scr_act());
    lv_refr_now(NULL);
    TH_LOGLN("[LVGL] Initial frame fully rendered");

    TH_LOGLN(wifiProvisioning.isActive()
                 ? "[System] SoftAP boot complete — captive portal owns Core 0/1 until Connect"
                 : "[System] Boot complete. Running interactive UI on Core 1");
}

void loop() {
    if (!s_coordinator) {
        delay(100);
        return;
    }
    static uint32_t lastWmMs = 0;
    tappyheroes::app::logStackWatermarkPeriodic("loop", lastWmMs, millis(), 60000);

    // Service USB CLI first (DEV / FACTORY-DEV only) so paste is not starved by
    // LVGL refresh / MQTT / SoftAP work. RELEASE and FACTORY-RELEASE compile this out.
#if TH_BUILD_DEV
    while (Serial.available() > 0) {
        // Short timeout so a partial paste does not block the UI for seconds.
        Serial.setTimeout(50);
        String cmd = Serial.readStringUntil('\n');
        cmd.trim();
        if (cmd.length() == 0) {
            break; // no complete line yet — yield back to UI
        }
        if (!cmd.equalsIgnoreCase("SLEEP")) {
            displayAdapter.wakeUp();
        }

        if (cmd.startsWith("WIFI ")) {
            int spaceIdx = cmd.indexOf(' ', 5);
            if (spaceIdx > 5) {
                String ssid = cmd.substring(5, spaceIdx);
                String pass = cmd.substring(spaceIdx + 1);
                ssid.trim();
                if (wifiProvisioning.isActive()) {
                    wifiProvisioning.stop();
                }
                ensureMqttPathReady();
                // NVS persistence + SoftAP retry-on-failure both happen inside this call now.
                bool connected = handleWifiAndCloudConnection(ssid.c_str(), pass.c_str());
                if (cloudAdapter.isConnected()) {
                    ensurePostNetworkRuntime();
                }
                TH_LOGLN(connected
                    ? "[CLI] WiFi connected - credentials saved to NVS for auto-reconnect on next boot"
                    : "[CLI] WiFi connection failed - credentials were NOT saved, SoftAP setup restarted");
            } else {
                TH_LOGLN("[CLI] Usage: WIFI <ssid> <password>");
            }
        } else if (cmd.equalsIgnoreCase("CONNECT") || cmd.equalsIgnoreCase("DEMOCONNECT")) {
            simulateAppConnectionFlow();
        } else if (cmd.equalsIgnoreCase("SETUP") || cmd.equalsIgnoreCase("SOFTAP")) {
            // Debug: force SoftAP Wi-Fi setup screen (local setup network ON).
            startSoftApWithQr("CLI");
        } else if (cmd.equalsIgnoreCase("QR") || cmd.equalsIgnoreCase("PAIR")) {
            // Debug: Pair ownership QR (home Wi-Fi / MQTT; SoftAP off).
            showClaimPairQr("cli-qr");
        } else if (cmd.startsWith("SPLASH")) {
            String status = cmd.substring(6);
            status.trim();
            displayAdapter.showSplashStatus(status.length() > 0 ? status.c_str() : "Connecting to Wi-Fi...");
        } else if (cmd.startsWith("MQTT ")) {
            String uri = cmd.substring(5);
            uri.trim();
            if (tappyheroes::adapters::Esp32MqttCloudAdapter::isPublicEmqxBroker(uri.c_str())) {
                const char* cloudUri = tappyheroes::adapters::Esp32MqttCloudAdapter::cloudBrokerUri();
                TH_LOG_ALWAYSF("\n[CLI] Refusing public broker '%s' - saving %s instead\n",
                               uri.c_str(), cloudUri);
                uri = cloudUri;
            } else {
                TH_LOGF("\n[CLI] Setting MQTT Broker URI to '%s'...\n", uri.c_str());
            }
            cloudAdapter.setBrokerUri(uri.c_str());
            storageAdapter.saveString("mqtt_uri", uri.c_str());
            TH_LOGLN("[CLI] Broker URI saved to NVS for auto-reconnect on next boot");
        } else if (cmd.startsWith("MQTTAUTH ")) {
            int spaceIdx = cmd.indexOf(' ', 9);
            if (spaceIdx > 9) {
                String user = cmd.substring(9, spaceIdx);
                String pass = cmd.substring(spaceIdx + 1);
                user.trim();
                TH_LOGF("\n[CLI] Setting MQTT credentials for user '%s'...\n", user.c_str());
                cloudAdapter.setCredentials(user.c_str(), pass.c_str());
                storageAdapter.saveString("mqtt_user", user.c_str());
                storageAdapter.saveString("mqtt_pass", pass.c_str());
                TH_LOGLN("[CLI] MQTT credentials saved to NVS for auto-reconnect on next boot");
                if (!s_coordinator->hasOwnerClientId()) {
                    // Clear the "Cloud login missing" Pair subtitle; mark online when broker connects.
                    if (cloudAdapter.isConnected()) {
                        displayAdapter.setPairCloudStatus(true, false);
                        s_pairQrAwaitingMqtt = false;
                    } else {
                        displayAdapter.setPairCloudStatus(false, false);
                        s_pairQrAwaitingMqtt = true;
                    }
                }
            } else {
                TH_LOGLN("[CLI] Usage: MQTTAUTH <username> <password>");
            }
        } else if (cmd.startsWith("HOUSEHOLD ")) {
            String hh = cmd.substring(10);
            hh.trim();
            TH_LOGF("\n[CLI] Setting Household ID to '%s'...\n", hh.c_str());
            cloudAdapter.setHouseholdId(hh.c_str());
        } else if (cmd.equalsIgnoreCase("STATUS")) {
            TH_LOGLN("\n==================================================");
            TH_LOGLN("           TAPPY HEROES HARDWARE HUB STATUS         ");
            TH_LOGLN("==================================================");
            TH_LOGF("  Hub ID:          %s\n", cloudAdapter.getHubId());
            TH_LOGF("  Household ID:    %s\n", cloudAdapter.getHouseholdId());
            TH_LOGF("  Wi-Fi Link:      %s (IP: %s, RSSI: %d dBm)\n",
                          cloudAdapter.isWifiConnected() ? "CONNECTED" : "DISCONNECTED",
                          cloudAdapter.isWifiConnected() ? WiFi.localIP().toString().c_str() : "N/A",
                          cloudAdapter.isWifiConnected() ? WiFi.RSSI() : 0);
            TH_LOGF("  MQTT Broker:     %s [%s]\n",
                          cloudAdapter.getBrokerUri(),
                          cloudAdapter.isConnected() ? "CONNECTED" : "DISCONNECTED");
            TH_LOGF("  MQTT Auth:       %s\n",
                          cloudAdapter.hasMqttCredentials() ? "configured" : "MISSING (MQTTAUTH / factory bake)");
            TH_LOGF("  SNTP Epoch:      %u UTC\n", cloudAdapter.getCurrentEpoch());
            TH_LOGF("  Quiet Time:      %s (10 PM - 6 AM)\n",
                          s_coordinator->isQuietTimeActive() ? "ACTIVE (sleeping)" : "INACTIVE");
            {
                const auto& st = s_coordinator->getAppState();
                char bootLabel[64]{};
                st.getBootStatusLabel(bootLabel, sizeof(bootLabel));
                TH_LOGF("  Boot Gate:       %s (firstSync=%s, children=%u, quests=%u)\n",
                              st.isBootGateOpen() ? "OPEN" : "CLOSED",
                              st.hasReceivedFirstSync() ? "yes" : "no",
                              static_cast<unsigned>(st.childCount()),
                              static_cast<unsigned>(st.totalAssignedQuestCount()));
                TH_LOGF("  Boot Label:      %s\n", bootLabel[0] ? bootLabel : "(none)");
                TH_LOGF("  NFC Reader:      %s\n",
                              nfcAdapter.isOperational() ? "ONLINE" : "OFFLINE");
            }
            TH_LOGF("  Active Hero:     %s (Lvl %u, %u XP, %u Pts)\n",
                          s_coordinator->getHero().name, s_coordinator->getHero().level,
                          s_coordinator->getHero().currentXp, s_coordinator->getHero().totalPoints);
            TH_LOGF("  Quest Bands:     %u registered\n",
                          static_cast<unsigned>(s_coordinator->getBandRegistry().getBandCount()));
            for (size_t i = 0; i < s_coordinator->getBandRegistry().getBandCount(); ++i) {
                const auto* b = s_coordinator->getBandRegistry().getBandByIndex(i);
                if (b) {
                    TH_LOGF("    [%u] UID: %s | Child: %s (%s) | Color: %s | Active: %s\n",
                                  static_cast<unsigned>(i + 1), b->nfcUid, b->localNickname, b->childId,
                                  b->color, b->isActive ? "YES" : "NO");
                }
            }
            TH_LOGF("  Assigned Quests: %u total\n",
                          static_cast<unsigned>(s_coordinator->getAppState().totalAssignedQuestCount()));
            TH_LOGLN("==================================================\n");
        } else if (cmd.startsWith("SIMSCAN ")) {
            String uid = cmd.substring(8);
            uid.trim();
            TH_LOGF("\n[CLI] Simulating NFC Band scan with UID: %s...\n", uid.c_str());
            char normUid[16] = {0};
            if (tappyheroes::domain::QuestBandRegistry::normalizeUid(uid.c_str(), normUid, sizeof(normUid))) {
                tappyheroes::hal::NfcTagResult tag{};
                tag.detected = true;
                tag.uidLength = 7;
                for (int i = 0; i < 7; ++i) {
                    char hexPair[3] = {normUid[i * 2], normUid[i * 2 + 1], '\0'};
                    tag.uid[i] = static_cast<uint8_t>(strtol(hexPair, nullptr, 16));
                }
                s_coordinator->handleTagScanned(tag, cloudAdapter.getCurrentEpoch());
            } else {
                TH_LOGLN("[CLI] ERROR: UID must be 14-character hex string (e.g. 04A1B2C3D4E5F6)");
            }
        } else if (cmd.startsWith("SIMASSIGN ")) {
            // Usage: SIMASSIGN <uid> <child_id> <nickname>
            int sp1 = cmd.indexOf(' ', 10);
            int sp2 = (sp1 > 0) ? cmd.indexOf(' ', sp1 + 1) : -1;
            if (sp1 > 0 && sp2 > 0) {
                String uid = cmd.substring(10, sp1);
                String childId = cmd.substring(sp1 + 1, sp2);
                String nickname = cmd.substring(sp2 + 1);
                uid.trim(); childId.trim(); nickname.trim();

                char jsonPayload[384];
                std::snprintf(jsonPayload, sizeof(jsonPayload),
                    "{\"action\":\"BAND_REGISTRY_SYNC\",\"version\":2,\"timestamp\":%u,\"bands\":[{\"nfc_uid\":\"%s\",\"child_id\":\"%s\",\"local_nickname\":\"%s\",\"color\":\"dragon_crimson\",\"is_active\":true}]}",
                    cloudAdapter.getCurrentEpoch(), uid.c_str(), childId.c_str(), nickname.c_str());

                TH_LOGF("\n[CLI] Simulating PWA Tap-to-Assign BAND_REGISTRY_SYNC...\n%s\n", jsonPayload);
                s_coordinator->handleBandRegistrySyncJson(jsonPayload);
            } else {
                TH_LOGLN("[CLI] Usage: SIMASSIGN <uid> <child_id> <nickname>");
            }
        } else if (cmd.startsWith("SIMRECONCILE ")) {
            int pts = cmd.substring(13).toInt();
            if (pts > 0) {
                char jsonPayload[384];
                std::snprintf(jsonPayload, sizeof(jsonPayload),
                    "{\"action\":\"AUDIT_RECONCILIATION\",\"reconciliation_id\":\"rec-sim-1\",\"timestamp\":%u,\"revocations\":[{\"task_id\":\"101\",\"deduct_points\":%d,\"reason\":\"Parent simulated revoke\"}],\"authoritative_child_balance\":%u,\"cycle_index\":1}",
                    cloudAdapter.getCurrentEpoch(), pts,
                    (s_coordinator->getHero().totalPoints >= static_cast<uint32_t>(pts)) ? (s_coordinator->getHero().totalPoints - pts) : 0);

                TH_LOGF("\n[CLI] Simulating Nocturnal Audit Reconciliation...\n%s\n", jsonPayload);
                s_coordinator->handlePointsReconcileJson(jsonPayload);
            } else {
                TH_LOGLN("[CLI] Usage: SIMRECONCILE <points_to_deduct>");
            }
        } else if (cmd.equalsIgnoreCase("SYNC")) {
            TH_LOGLN("\n[CLI] Forcing drain of offline sync queue...");
            s_coordinator->drainOfflineSyncQueue();
        } else if (cmd.startsWith("OTA ")) {
            String url = cmd.substring(4);
            url.trim();
            TH_LOGF("\n[CLI] Over-The-Air upgrade initiated for: %s\n", url.c_str());
            const bool isManifest =
                url.endsWith(".json") || url.indexOf("manifest") >= 0;
            if (isManifest) {
                tappyheroes::hal::OtaManifest manifest{};
                if (!otaAdapter.checkForUpdate(url.c_str(), manifest) ||
                    manifest.downloadUrl[0] == '\0') {
                    TH_LOGF("[CLI] OTA manifest failed: %s\n", otaAdapter.getLastError());
                } else {
                    TH_LOGF("[CLI] Manifest OK — streaming %s\n", manifest.downloadUrl);
                    otaAdapter.performUpdateVerified(manifest.downloadUrl, manifest.sha256,
                                                     manifest.sizeBytes);
                }
            } else {
                otaAdapter.performUpdate(url.c_str());
            }
        } else if (cmd.equalsIgnoreCase("ROLLBACK")) {
            TH_LOGLN("\n[CLI] Partition rollback initiated...");
            otaAdapter.rollbackToPreviousPartition();
        } else if (cmd.equalsIgnoreCase("PARTITIONS")) {
            otaAdapter.printPartitionInfo();
        } else if (cmd.equalsIgnoreCase("FACTORYRESET")) {
            TH_LOGLN("\n[CLI] *** FACTORY RESET - Erasing Wi-Fi and user data (MQTT credentials kept) ***");
            if (storageAdapter.factoryReset()) {
                TH_LOGLN("[CLI] Wi-Fi and user data wiped. Restarting into SoftAP setup...");
                delay(1000);
                ESP.restart();
            } else {
                TH_LOGLN("[CLI] ERROR: Factory reset failed - storage may not be initialized");
            }
        } else if (cmd.equalsIgnoreCase("SLEEP")) {
            TH_LOGLN("\n[CLI] Entering Energy Saving Mode (Backlight OFF)...");
            displayAdapter.setBacklightBrightness(0);
        } else if (cmd.equalsIgnoreCase("WAKE")) {
            TH_LOGLN("\n[CLI] Waking up display from Energy Saving Mode...");
            displayAdapter.wakeUp();
        } else if (cmd.equalsIgnoreCase("DASH") || cmd.equalsIgnoreCase("DASHBOARD")) {
            TH_LOGLN("\n[CLI] Opening Quest Dashboard...");
            displayAdapter.transitionToDashboard();
        } else if (cmd.equalsIgnoreCase("STANDBY") || cmd.equalsIgnoreCase("HERO")) {
            TH_LOGLN("\n[CLI] Returning to Hero Standby Screen...");
            displayAdapter.transitionToStandby();
        } else if (cmd.equalsIgnoreCase("LOADING") || cmd.equalsIgnoreCase("FORGE")) {
            TH_LOGLN("\n[CLI] Returning to Hero Loading Screen...");
            displayAdapter.transitionToLoading();
        } else if (cmd.startsWith("SOUND ")) {
            String s = cmd.substring(6);
            s.trim();
            s.toUpperCase();
            if (s == "1" || s == "SUCCESS" || s == "CHORE") {
                TH_LOGLN("[CLI] Playing CHORE_SUCCESS sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::CHORE_SUCCESS);
            } else if (s == "2" || s == "LEVELUP" || s == "LEVEL") {
                TH_LOGLN("[CLI] Playing LEVEL_UP sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::LEVEL_UP);
            } else if (s == "3" || s == "FIRE" || s == "DRAGON") {
                TH_LOGLN("[CLI] Playing QUEST_COMPLETE sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::QUEST_COMPLETE);
            } else if (s == "4" || s == "TAP" || s == "POP") {
                TH_LOGLN("[CLI] Playing TAP_FEEDBACK sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::TAP_FEEDBACK);
            } else if (s == "5" || s == "SCAN" || s == "NFC") {
                TH_LOGLN("[CLI] Playing HERO_TAG_SCAN sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::HERO_TAG_SCAN);
            } else if (s == "6" || s == "REJECT" || s == "COOLDOWN") {
                TH_LOGLN("[CLI] Playing COOLDOWN_REJECT sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::COOLDOWN_REJECT);
            } else if (s == "7" || s == "WELCOME" || s == "BOOT") {
                TH_LOGLN("[CLI] Playing WELCOME sound...");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::WELCOME);
            } else if (s == "8" || s == "CHEER" || s == "GOODJOB") {
                TH_LOGLN("[CLI] Playing STOCK_CHEER (Good job / Well done / …)…");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::STOCK_CHEER);
            } else if (s == "9" || s == "ENCOURAGE" || s == "TRYAGAIN") {
                TH_LOGLN("[CLI] Playing STOCK_ENCOURAGE (No worries, try again next time / …)…");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::STOCK_ENCOURAGE);
            } else if (s == "10" || s == "ALERT" || s == "PRESTART") {
                TH_LOGLN("[CLI] Playing QUEST_PRE_START (1-minute pre-quest alert)…");
                audioAdapter.playCue(tappyheroes::hal::AudioCue::QUEST_PRE_START);
            } else {
                TH_LOGLN("[CLI] Usage: SOUND <1:SUCCESS | 2:LEVELUP | 3:FIRE | 4:TAP | 5:SCAN | 6:REJECT | 7:WELCOME | 8:CHEER | 9:ENCOURAGE | 10:ALERT>");
            }
        } else if (cmd.equalsIgnoreCase("HELP") || cmd == "?") {
            TH_LOGLN("\n==================================================");
            TH_LOGLN("         TAPPY HEROES SERIAL COMMAND MENU           ");
            TH_LOGLN("==================================================");
            TH_LOGLN("  STATUS                  : Display Hub, Wi-Fi, MQTT, BootGate, NFC, Band Registry, & Hero status");
            TH_LOGLN("  WIFI <ssid> <password>  : Connect device to local Wi-Fi & MQTT broker");
            TH_LOGLN("  MQTT <broker_uri>       : Configure MQTT broker URI (mqtts://...emqxsl.com:8883)");
            TH_LOGLN("  MQTTAUTH <user> <pass>  : Save MQTT username/password to NVS");
            TH_LOGLN("  HOUSEHOLD <hh_id>       : Set household tenant boundary");
            TH_LOGLN("  SYNC                    : Force drain offline un-synced task audit records");
            TH_LOGLN("  SIMSCAN <uid>           : Simulate NFC Quest Band tap (14-char hex UID)");
            TH_LOGLN("  SIMASSIGN <uid> <id> <name> : Simulate PWA Tap-to-Assign band registration");
            TH_LOGLN("  SIMRECONCILE <points>   : Simulate silent nocturnal audit deduction");
            TH_LOGLN("  OTA <manifest_or_bin_url> : Download and arm OTA firmware (https CDN OK)");
            TH_LOGLN("  ROLLBACK                : Force rollback to alternate slot");
            TH_LOGLN("  PARTITIONS              : Display active partition layout");
            TH_LOGLN("  FACTORYRESET            : Erase Wi-Fi and user data (keeps MQTT) and reboot");
            TH_LOGLN("  SLEEP                   : Enter screen Energy Saving Mode (Backlight OFF)");
            TH_LOGLN("  WAKE                    : Wake up display from Energy Saving Mode");
            TH_LOGLN("  SOUND <1-9>             : Test SFX (1 Success … 8 Cheer … 9 Encourage)");
            TH_LOGLN("  HELP / ?                : Show this command menu");
            TH_LOGLN("==================================================\n");
        }
    }
#endif

    // SoftAP captive portal: DNS/HTTP first — LVGL/MQTT must not starve phone sign-in.
    if (wifiProvisioning.isActive()) {
        for (int i = 0; i < 8; ++i) {
            wifiProvisioning.loop();
        }
    }

    // SoftAP /save queued STA+MQTT here so the captive portal HTTP response returns fast.
    if (s_pendingWifiConnect) {
        s_pendingWifiConnect = false;
        char ssid[64];
        char pass[64];
        std::strncpy(ssid, s_pendingWifiSsid, sizeof(ssid) - 1);
        ssid[sizeof(ssid) - 1] = '\0';
        std::strncpy(pass, s_pendingWifiPass, sizeof(pass) - 1);
        pass[sizeof(pass) - 1] = '\0';
        s_pendingWifiSsid[0] = '\0';
        s_pendingWifiPass[0] = '\0';
        // SoftAP already stopped — wire MQTT lean, then STA+MQTTS (heavy runtime later).
        ensureMqttPathReady();
        // NVS persistence happens inside handleWifiAndCloudConnection() on success only.
        (void)handleWifiAndCloudConnection(ssid, pass);
        if (cloudAdapter.isConnected()) {
            ensurePostNetworkRuntime();
        }
    } else if (!wifiProvisioning.isActive()) {
        // Keep NFC/audio/OTA deferred until MQTTS is up (or Wi-Fi-only timeout) so
        // mbedtls_ssl_setup can obtain ~40–50KB internal DRAM.
        ensureMqttPathReady();
        static uint32_t s_wifiUpSinceMs = 0;
        if (cloudAdapter.isWifiConnected()) {
            if (s_wifiUpSinceMs == 0) s_wifiUpSinceMs = millis();
        } else {
            s_wifiUpSinceMs = 0;
        }
        const bool mqttUp = cloudAdapter.isConnected();
        const bool wifiOnlyTimeout =
            s_coordinator->hasOwnerClientId() &&
            s_wifiUpSinceMs != 0 && (millis() - s_wifiUpSinceMs) > 45000 &&
            !cloudAdapter.isMqttStartDeferred();
        if (mqttUp || wifiOnlyTimeout) {
            ensurePostNetworkRuntime();
        }
    }

    displayAdapter.update();
    if (wifiProvisioning.isActive()) {
        // SoftAP: skip coordinator MQTT/NFC drain — portal only.
        for (int i = 0; i < 4; ++i) {
            wifiProvisioning.loop();
        }
    } else {
        // NFC → UI → MQTT (inside update) so tap feedback never waits on sync JSON.
        s_coordinator->update();
        cloudAdapter.loop();
    }

    // Grown-up Menu / Wi-Fi reconnect requested Change Wi-Fi (keeps family & paired phones).
    if (displayAdapter.consumeChangeWifiRequest()) {
        if (!wifiProvisioning.isActive()) {
            startSoftApWithQr("ChangeWifi");
        }
    }

    // Non-stranding Wi-Fi reconnect monitor: temporary router dropouts keep retrying;
    // >25s outage surfaces a non-blocking banner with "Change Wi-Fi" escape hatch.
    {
        static uint32_t s_wifiDownSinceMs = 0;
        static uint32_t s_lastWifiReconKickMs = 0;
        static uint32_t s_wifiReconIntervalMs = 15000u;
        static bool s_wifiReconShown = false;
        const bool haveStoredSsid =
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
            (WiFi.SSID().length() > 0);
#else
            false;
#endif
        if (!wifiProvisioning.isActive() && haveStoredSsid) {
            if (!cloudAdapter.isWifiConnected()) {
                const uint32_t nowW = millis();
                if (s_wifiDownSinceMs == 0) {
                    s_wifiDownSinceMs = nowW;
                    s_lastWifiReconKickMs = nowW;
                    s_wifiReconIntervalMs = 15000u;
                } else {
                    if ((nowW - s_lastWifiReconKickMs) >= s_wifiReconIntervalMs) {
                        s_lastWifiReconKickMs = nowW;
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
                        WiFi.reconnect();
#endif
                        if (s_wifiReconIntervalMs < 60000u) {
                            s_wifiReconIntervalMs = (s_wifiReconIntervalMs * 2u > 60000u)
                                                        ? 60000u
                                                        : (s_wifiReconIntervalMs * 2u);
                        }
                    }
                    if (!s_wifiReconShown && (nowW - s_wifiDownSinceMs) >= 25000u &&
                        !s_coordinator->isMatingGlassActive()) {
                        s_wifiReconShown = true;
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
                        displayAdapter.showWifiReconnecting(WiFi.SSID().c_str(), true);
#else
                        displayAdapter.showWifiReconnecting("", true);
#endif
                    }
                }
            } else {
                s_wifiDownSinceMs = 0;
                s_wifiReconIntervalMs = 15000u;
                if (s_wifiReconShown) {
                    s_wifiReconShown = false;
                    displayAdapter.showWifiReconnecting(nullptr, false);
                }
            }
        }
    }

    // Grown-up "hold to skip" on SoftAP / Pair — unpaired hubs must stay on Pair QR.
    if (displayAdapter.consumeSetupSkipRequest()) {
        if (wifiProvisioning.isActive()) {
            TH_LOGLN("[System] Setup skip ignored during SoftAP Wi-Fi setup");
        } else if (!s_coordinator->hasOwnerClientId()) {
            showClaimPairQr("skip-unpaired-stay-pair");
        } else {
            s_coordinator->setMatingGlassActive(false);
            displayAdapter.transitionToLoading();
            TH_LOGLN("[System] Setup skip → Loading (hub already paired)");
        }
    }

    // After MQTT drain: SHOW_PAIR_QR (reclaim), or promote Pair subtitle when
    // MQTT finally connects after we already showed the claim QR on Wi-Fi.
    if (s_coordinator->consumeShowPairQrRequest()) {
        showClaimPairQr(s_coordinator->hasOwnerClientId() ? "reclaim-request" : "pair-request");
    } else if (s_pairQrAwaitingMqtt && !s_coordinator->hasOwnerClientId()) {
        if (cloudAdapter.isConnected()) {
            s_coordinator->getAppState().setMqttReady(true);
            if (cloudAdapter.isTimeSynced()) {
                s_coordinator->getAppState().setNtpReady(true);
            }
            // Do not remint the nonce — phone may already have scanned the QR.
            displayAdapter.setPairCloudStatus(true, false);
            s_pairQrAwaitingMqtt = false;
            // Glass just flipped to "Hub online" — push presence so a waiting phone claims now.
            cloudAdapter.setPairingPresenceBoost(true);
            TH_LOG_ALWAYSLN("[System] MQTT up - Pair screen marked online");
        } else {
            // Keep kicking a dead/paused broker so Forget → Pair cannot hang forever
            // on "Wi-Fi OK - connecting..." after CDN HTTPS tore MQTT down.
            static uint32_t s_lastPairMqttKickMs = 0;
            const uint32_t nowKick = millis();
            if (s_lastPairMqttKickMs == 0 || (nowKick - s_lastPairMqttKickMs) >= 3000u) {
                s_lastPairMqttKickMs = nowKick;
                cloudAdapter.ensureMqttBrokerRunning();
                displayAdapter.setPairCloudStatus(false, !cloudAdapter.hasMqttCredentials());
                TH_LOG_ALWAYSF("[System] Pair awaiting MQTT — kick (deferred=%s paused=%s)\n",
                               cloudAdapter.isMqttStartDeferred() ? "yes" : "no",
                               cloudAdapter.isMqttBrokerPaused() ? "yes" : "no");
            }
        }
    } else if (!s_coordinator->hasOwnerClientId() && !wifiProvisioning.isActive() &&
               !displayAdapter.isPairQrScreenActive()) {
        // Invariant: no owner ⇒ Pair QR (not Loading / Collection / skipped glass).
        const bool homeWifiUp =
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
            (WiFi.status() == WL_CONNECTED);
#else
            true;
#endif
        if (cloudAdapter.isConnected() || s_pairQrAwaitingMqtt || homeWifiUp) {
            showClaimPairQr(cloudAdapter.isConnected() ? "unpaired-force-pair"
                                                      : "unpaired-force-pair-mqtt-pending");
        }
    }

    // Drop fast telemetry once claimed / off Pair QR (steady 60s cadence again).
    if (s_coordinator->hasOwnerClientId() ||
        (!displayAdapter.isPairQrScreenActive() && !s_pairQrAwaitingMqtt)) {
        cloudAdapter.setPairingPresenceBoost(false);
    }

    // Fast-turn when SoftAP or an NFC tap needs the loop — don't starve the portal/kid.
    if (wifiProvisioning.isActive()) {
        vTaskDelay(pdMS_TO_TICKS(2));
    } else if (s_coordinator->hasPendingNfcScan()) {
        vTaskDelay(pdMS_TO_TICKS(1));
    } else {
        vTaskDelay(pdMS_TO_TICKS(15)); // ~66 Hz smooth UI refresh rate
    }
}

