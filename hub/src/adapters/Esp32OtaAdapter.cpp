// =============================================================================
// Tappy Heroes — Adapters: Esp32OtaAdapter Implementation
// Supports Secure Boot v2 signed binaries, dual-slot A/B rollback, and LCD UI
// HTTPS CDN downloads use WiFiClientSecure + setInsecure (same as voice CDN).
// =============================================================================

#include "adapters/Esp32OtaAdapter.h"
#include "app/OtaImageVerifier.h"
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Update.h>
#include <esp_heap_caps.h>
#include <esp_ota_ops.h>
#include <esp_partition.h>
#include <esp_system.h>
#include <cstring>
#include <cstdlib>

namespace tappyheroes::adapters {

namespace {

bool urlLooksHttps(const char* url) {
    return url && std::strncmp(url, "https://", 8) == 0;
}

bool beginHttpForUrl(HTTPClient& http, WiFiClientSecure& tls, WiFiClient& plain, const char* url) {
    if (!url || !url[0]) return false;
    http.setConnectTimeout(15000);
    http.setReuse(false);
    if (urlLooksHttps(url)) {
        // CDN has no Arduino CA bundle; insecure TLS is intentional (same as voice CDN).
        // Arduino-ESP32 3.x NetworkClientSecure has no setBufferSizes — free TLS heap by
        // pausing MQTTS first (pauseBrokerForHeavyHttps), not by shrinking buffers here.
        tls.setInsecure();
        tls.setTimeout(20000);
        return http.begin(tls, url);
    }
    return http.begin(plain, url);
}

/** Map HTTPClient negative codes to stable PWA toast tokens. */
const char* httpClientFailReason(int httpCode, char* buf, size_t bufLen, const char* prefix) {
    if (!buf || bufLen == 0) return "http_error";
    if (httpCode == HTTPC_ERROR_CONNECTION_REFUSED || httpCode == HTTPC_ERROR_NOT_CONNECTED) {
        // On ESP32 this is usually TLS/connect failure (often MQTTS still holding heap).
        std::snprintf(buf, bufLen, "%s_connect_failed", prefix ? prefix : "cdn");
        return buf;
    }
    if (httpCode == HTTPC_ERROR_TOO_LESS_RAM) {
        std::snprintf(buf, bufLen, "%s_oom", prefix ? prefix : "cdn");
        return buf;
    }
    if (httpCode == HTTPC_ERROR_READ_TIMEOUT) {
        std::snprintf(buf, bufLen, "%s_timeout", prefix ? prefix : "cdn");
        return buf;
    }
    std::snprintf(buf, bufLen, "%s_http_%d", prefix ? prefix : "cdn", httpCode);
    return buf;
}

void extractJsonStringValue(const String& payload, const char* key, char* dest, size_t maxLen) {
    if (!dest || maxLen == 0 || !key) return;
    dest[0] = '\0';
    const int idx = payload.indexOf(key);
    if (idx < 0) return;
    const int start = payload.indexOf('"', idx + static_cast<int>(std::strlen(key)));
    if (start < 0) return;
    const int end = payload.indexOf('"', start + 1);
    if (end <= start) return;
    size_t len = static_cast<size_t>(end - start - 1);
    if (len >= maxLen) len = maxLen - 1;
    std::strncpy(dest, payload.c_str() + start + 1, len);
    dest[len] = '\0';
}

uint32_t extractJsonUint(const String& payload, const char* key) {
    if (!key) return 0;
    const int idx = payload.indexOf(key);
    if (idx < 0) return 0;
    const int colon = payload.indexOf(':', idx);
    if (colon < 0) return 0;
    return static_cast<uint32_t>(payload.substring(colon + 1).toInt());
}

} // namespace

Esp32OtaAdapter::Esp32OtaAdapter(hal::IDisplayEngine* display)
    : m_display(display),
      m_state(hal::OtaState::IDLE),
      m_progressPercent(0)
{
    m_lastError[0] = '\0';
}

bool Esp32OtaAdapter::initialize() {
    TH_LOGLN("[OTA] Initializing ESP32 OTA Update Adapter...");
    printPartitionInfo();
    return true;
}

void Esp32OtaAdapter::printPartitionInfo() const {
    const esp_partition_t* running = esp_ota_get_running_partition();
    const esp_partition_t* next = esp_ota_get_next_update_partition(NULL);
    const esp_partition_t* boot = esp_ota_get_boot_partition();

    TH_LOGLN("--------------------------------------------------");
    TH_LOGLN(" [OTA] Partition Configuration & State:");
    if (running) {
        TH_LOGF("   Running partition : %s (addr: 0x%08x, size: %u KB)\n",
                      running->label, (unsigned)running->address, (unsigned)(running->size / 1024));
        esp_ota_img_states_t ota_state;
        if (esp_ota_get_state_partition(running, &ota_state) == ESP_OK) {
            const char* stateStr = "UNKNOWN";
            switch (ota_state) {
                case ESP_OTA_IMG_NEW:             stateStr = "NEW"; break;
                case ESP_OTA_IMG_PENDING_VERIFY:  stateStr = "PENDING_VERIFY (Rollback active!)"; break;
                case ESP_OTA_IMG_VALID:           stateStr = "VALID (Stable)"; break;
                case ESP_OTA_IMG_INVALID:         stateStr = "INVALID"; break;
                case ESP_OTA_IMG_ABORTED:         stateStr = "ABORTED"; break;
                case ESP_OTA_IMG_UNDEFINED:       stateStr = "UNDEFINED"; break;
            }
            TH_LOGF("   Partition State   : %s (%d)\n", stateStr, ota_state);
        }
    }
    if (boot) {
        TH_LOGF("   Boot partition    : %s (addr: 0x%08x)\n", boot->label, (unsigned)boot->address);
    }
    if (next) {
        TH_LOGF("   Next update slot  : %s (addr: 0x%08x, size: %u KB)\n",
                      next->label, (unsigned)next->address, (unsigned)(next->size / 1024));
    }
    TH_LOGLN("--------------------------------------------------");
}

bool Esp32OtaAdapter::confirmRunningFirmwareValid() {
    const esp_partition_t* running = esp_ota_get_running_partition();
    if (!running) {
        setError("Failed to get running partition");
        return false;
    }

    esp_ota_img_states_t ota_state;
    if (esp_ota_get_state_partition(running, &ota_state) == ESP_OK) {
        if (ota_state == ESP_OTA_IMG_PENDING_VERIFY) {
            TH_LOGLN("[OTA] Booted newly upgraded firmware in PENDING_VERIFY state.");
            TH_LOGLN("[OTA] Self-tests passed. Confirming partition valid and canceling rollback...");
            esp_err_t err = esp_ota_mark_app_valid_cancel_rollback();
            if (err == ESP_OK) {
                TH_LOGLN("[OTA] SUCCESS: Firmware confirmed valid! Automatic rollback canceled.");
                return true;
            } else {
                TH_LOGF("[OTA] ERROR: esp_ota_mark_app_valid_cancel_rollback failed (0x%x)\n", err);
                setError("Failed to mark app valid");
                return false;
            }
        } else {
            TH_LOGF("[OTA] Running partition '%s' is stable (state %d).\n", running->label, ota_state);
            return true;
        }
    }
    return true;
}

bool Esp32OtaAdapter::rollbackToPreviousPartition() {
    TH_LOGLN("[OTA] Manual rollback triggered!");
    const esp_partition_t* running = esp_ota_get_running_partition();
    esp_ota_img_states_t ota_state;
    if (running && esp_ota_get_state_partition(running, &ota_state) == ESP_OK) {
        if (ota_state == ESP_OTA_IMG_PENDING_VERIFY) {
            TH_LOGLN("[OTA] Aborting unverified image and rebooting to previous known-good partition...");
            esp_ota_mark_app_invalid_rollback_and_reboot();
            return true;
        }
    }

    const esp_partition_t* next = esp_ota_get_next_update_partition(NULL);
    if (!next) {
        setError("No alternate partition available for rollback");
        return false;
    }

    TH_LOGF("[OTA] Switching boot target to alternate partition '%s'...\n", next->label);
    esp_err_t err = esp_ota_set_boot_partition(next);
    if (err != ESP_OK) {
        setError("Failed to set alternate boot partition");
        return false;
    }

    m_state = hal::OtaState::ROLLED_BACK;
    TH_LOGLN("[OTA] Alternate partition armed. Restarting system...");
    delay(500);
    esp_restart();
    return true;
}

bool Esp32OtaAdapter::checkForUpdate(const char* manifestUrl, hal::OtaManifest& outManifest) {
    if (!manifestUrl || strlen(manifestUrl) == 0) {
        setError("Manifest URL is empty");
        return false;
    }

    m_state = hal::OtaState::CHECKING;
    updateProgress(0, "Looking for new magic...", nullptr);

    TH_LOGF("[OTA] Manifest GET free_heap=%u largest_internal=%u\n",
            (unsigned)ESP.getFreeHeap(),
            (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT));

    WiFiClientSecure tls;
    WiFiClient plain;
    HTTPClient http;
    http.setTimeout(20000);
    if (!beginHttpForUrl(http, tls, plain, manifestUrl)) {
        setError("manifest_begin_failed");
        m_state = hal::OtaState::FAILED;
        return false;
    }

    int httpCode = http.GET();
    if (httpCode != HTTP_CODE_OK) {
        // Stable reason tokens for PWA toasts (avoid opaque "HTTP error N").
        if (httpCode == HTTP_CODE_NOT_FOUND) {
            setError("manifest_not_published");
        } else if (httpCode == HTTP_CODE_FORBIDDEN || httpCode == HTTP_CODE_UNAUTHORIZED) {
            setError("manifest_forbidden");
        } else {
            char errBuf[64];
            setError(httpClientFailReason(httpCode, errBuf, sizeof(errBuf), "manifest"));
        }
        http.end();
        m_state = hal::OtaState::FAILED;
        return false;
    }

    String payload = http.getString();
    http.end();

    memset(&outManifest, 0, sizeof(outManifest));

    // Accept both hub-native keys and deploy_ota.sh CDN keys.
    extractJsonStringValue(payload, "\"version\"", outManifest.version, sizeof(outManifest.version));
    if (outManifest.version[0] == '\0') {
        extractJsonStringValue(payload, "\"firmware_version\"", outManifest.version,
                              sizeof(outManifest.version));
    }
    extractJsonStringValue(payload, "\"url\"", outManifest.downloadUrl, sizeof(outManifest.downloadUrl));
    if (outManifest.downloadUrl[0] == '\0') {
        extractJsonStringValue(payload, "\"download_url\"", outManifest.downloadUrl,
                              sizeof(outManifest.downloadUrl));
    }
    extractJsonStringValue(payload, "\"sha256\"", outManifest.sha256, sizeof(outManifest.sha256));
    extractJsonStringValue(payload, "\"releaseNotes\"", outManifest.releaseNotes,
                          sizeof(outManifest.releaseNotes));
    if (outManifest.releaseNotes[0] == '\0') {
        extractJsonStringValue(payload, "\"release_notes\"", outManifest.releaseNotes,
                              sizeof(outManifest.releaseNotes));
    }

    outManifest.sizeBytes = extractJsonUint(payload, "\"size\"");
    if (outManifest.sizeBytes == 0) {
        outManifest.sizeBytes = extractJsonUint(payload, "\"file_size\"");
    }

    outManifest.mandatory =
        (payload.indexOf("\"mandatory\":true") >= 0) ||
        (payload.indexOf("\"mandatory\": true") >= 0);

    TH_LOGF("[OTA] Manifest parsed: version=%s, size=%u, url=%s\n",
                  outManifest.version, (unsigned)outManifest.sizeBytes, outManifest.downloadUrl);
    m_state = hal::OtaState::IDLE;
    return (strlen(outManifest.downloadUrl) > 0);
}

bool Esp32OtaAdapter::performUpdate(const char* binaryUrl, hal::OtaProgressCallback onProgress) {
    return streamUpdate(binaryUrl, nullptr, 0, onProgress);
}

bool Esp32OtaAdapter::performUpdateVerified(const char* binaryUrl, const char* expectedSha256Hex,
                                            uint32_t expectedBytes,
                                            hal::OtaProgressCallback onProgress) {
    return streamUpdate(binaryUrl, expectedSha256Hex, expectedBytes, onProgress);
}

bool Esp32OtaAdapter::streamUpdate(const char* binaryUrl, const char* expectedSha256Hex,
                                   uint32_t expectedBytes, hal::OtaProgressCallback onProgress) {
    if (!binaryUrl || strlen(binaryUrl) == 0) {
        setError("Binary URL is empty");
        return false;
    }
    app::OtaImageVerifier verifier;
    if (!verifier.begin(expectedSha256Hex, expectedBytes)) {
        setError("manifest_sha256_invalid");
        m_state = hal::OtaState::FAILED;
        return false;
    }
    if (!verifier.hasDigest()) {
        TH_LOGLN("[OTA] WARN: no sha256 published for this image - integrity relies on "
                 "image checks only");
    }

    TH_LOGF("[OTA] Starting Over-The-Air update from: %s (free_heap=%u)\n", binaryUrl,
            (unsigned)ESP.getFreeHeap());
    m_state = hal::OtaState::DOWNLOADING;
    updateProgress(0, "Pouring in magic... don't unplug!", onProgress);

    WiFiClientSecure tls;
    WiFiClient plain;
    HTTPClient http;
    http.setTimeout(30000);
    if (!beginHttpForUrl(http, tls, plain, binaryUrl)) {
        setError("download_begin_failed");
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    int httpCode = http.GET();
    if (httpCode != HTTP_CODE_OK) {
        char errBuf[64];
        setError(httpClientFailReason(httpCode, errBuf, sizeof(errBuf), "download"));
        http.end();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    int contentLength = http.getSize();
    TH_LOGF("[OTA] Server reported binary size: %d bytes (%.2f MB)\n",
                  contentLength, contentLength / (1024.0f * 1024.0f));

    if (contentLength <= 0) {
        setError("Invalid binary content length");
        http.end();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    const esp_partition_t* targetSlot = esp_ota_get_next_update_partition(NULL);
    if (!targetSlot) {
        setError("No inactive OTA partition found!");
        http.end();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    TH_LOGF("[OTA] Target partition: '%s' at 0x%08x (capacity: %u bytes)\n",
                  targetSlot->label, (unsigned)targetSlot->address, (unsigned)targetSlot->size);

    if ((size_t)contentLength > targetSlot->size) {
        setError("Firmware size exceeds partition slot!");
        http.end();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    if (!Update.begin(contentLength, U_FLASH)) {
        char errBuf[96];
        snprintf(errBuf, sizeof(errBuf), "Update.begin failed: %s", Update.errorString());
        setError(errBuf);
        http.end();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    WiFiClient* stream = http.getStreamPtr();
    // RAII buffer guard — 4KB on heap prevents stack overflow, auto-freed on any exit
    struct OtaBufferGuard {
        uint8_t* ptr;
        explicit OtaBufferGuard(size_t sz) : ptr(static_cast<uint8_t*>(malloc(sz))) {}
        ~OtaBufferGuard() { if (ptr) { free(ptr); ptr = nullptr; } }
        void release() { if (ptr) { free(ptr); ptr = nullptr; } }
    } bufGuard(4096);

    uint8_t* buff = bufGuard.ptr;
    if (!buff) {
        setError("OTA buffer alloc failed");
        http.end();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }
    size_t totalBytesWritten = 0;
    uint8_t lastReportedPercent = 0;
    uint32_t lastFeedTime = millis();

    updateProgress(0, "Pouring in magic... don't unplug!", onProgress);

    while (http.connected() && (totalBytesWritten < (size_t)contentLength)) {
        size_t available = stream->available();
        if (available > 0) {
            size_t readSize = (available > 4096) ? 4096 : available;
            int bytesRead = stream->readBytes(buff, readSize);
            if (bytesRead > 0) {
                // ESP-IDF / ESP32-S3 app image magic is 0xE9 (esp_image_header_t /
                // ESP_IMAGE_HEADER_MAGIC). A prior typo checked 0xE7 and rejected every
                // valid CDN .signed.bin at 0% with invalid_image_magic.
                if (totalBytesWritten == 0 && (uint8_t)buff[0] != 0xE9) {
                    char magicErr[72];
                    std::snprintf(magicErr, sizeof(magicErr),
                                  "invalid_image_magic (got 0x%02X, expected 0xE9)",
                                  (unsigned)(uint8_t)buff[0]);
                    setError(magicErr);
                    Update.abort();
                    http.end();
                    m_state = hal::OtaState::FAILED;
                    updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
                    return false;
                }
                verifier.update(buff, static_cast<size_t>(bytesRead));
                size_t written = Update.write(buff, bytesRead);
                if (written != (size_t)bytesRead) {
                    char errBuf[96];
                    snprintf(errBuf, sizeof(errBuf), "Flash write mismatch (%u vs %d)", (unsigned)written, bytesRead);
                    setError(errBuf);
                    Update.abort();
                    http.end();
                    m_state = hal::OtaState::FAILED;
                    updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
                    return false;
                }
                totalBytesWritten += written;
#if defined(ARDUINO)
                // Yield to FreeRTOS scheduler so TWDT and WiFi/lwIP stack don't starve
                vTaskDelay(pdMS_TO_TICKS(1));
#endif
                uint8_t percent = (uint8_t)((totalBytesWritten * 100ULL) / (size_t)contentLength);
                if (percent != lastReportedPercent) {
                    lastReportedPercent = percent;
                    updateProgress(percent, "Pouring in magic... don't unplug!", onProgress);
                    if (percent % 10 == 0 || percent == 100) {
                        TH_LOGF("[OTA] Progress: %u%% (%u / %d bytes)\n",
                                      percent, (unsigned)totalBytesWritten, contentLength);
                    }
                }
            }
            lastFeedTime = millis();
        } else {
            if (millis() - lastFeedTime > 12000) {
                setError("Network stream timeout (12s)");
                Update.abort();
                http.end();
                m_state = hal::OtaState::FAILED;
                updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
                return false;
            }
            vTaskDelay(pdMS_TO_TICKS(5));
        }
    }

    http.end();

    if (totalBytesWritten != (size_t)contentLength) {
        char errBuf[96];
        snprintf(errBuf, sizeof(errBuf), "Incomplete transfer: %u / %d bytes",
                 (unsigned)totalBytesWritten, contentLength);
        setError(errBuf);
        Update.abort();
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    m_state = hal::OtaState::VERIFYING;
    updateProgress(100, "Almost done — sealing the spell...", onProgress);
    {
        char reason[72];
        if (!verifier.finish(reason, sizeof(reason))) {
            // Never arm a slot whose bytes differ from the published manifest.
            setError(reason);
            Update.abort();
            m_state = hal::OtaState::FAILED;
            updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
            return false;
        }
        if (verifier.hasDigest()) TH_LOGLN("[OTA] sha256 verified against manifest");
    }
    TH_LOGLN("[OTA] Transfer complete. Validating cryptographic signature and partition headers...");

    if (!Update.end(true)) {
        char errBuf[128];
        snprintf(errBuf, sizeof(errBuf), "Verification failed: %s (err %u)",
                 Update.errorString(), Update.getError());
        setError(errBuf);
        m_state = hal::OtaState::FAILED;
        updateProgress(0, "Oops — ask a grown-up to try again", onProgress);
        return false;
    }

    m_state = hal::OtaState::SUCCESS;
    updateProgress(100, "All set! Restarting the hub...", onProgress);
    TH_LOGLN("==================================================");
    TH_LOGLN(" [OTA] SUCCESS: Cryptographic firmware update armed!");
    TH_LOGF(" [OTA] Target slot: '%s'. Restarting in 2 seconds...\n", targetSlot->label);
    TH_LOGLN("==================================================");

    bufGuard.release();
    delay(2000);
    esp_restart();
    return true;
}

void Esp32OtaAdapter::updateProgress(uint8_t percent, const char* msg, hal::OtaProgressCallback cb) {
    m_progressPercent = percent;
    if (m_display) {
        m_display->showOtaProgress(percent, msg);
    }
    if (cb) {
        cb(percent, msg);
    }
}

void Esp32OtaAdapter::setError(const char* msg) {
    if (msg) {
        strncpy(m_lastError, msg, sizeof(m_lastError) - 1);
        m_lastError[sizeof(m_lastError) - 1] = '\0';
        TH_LOGF("[OTA ERROR] %s\n", m_lastError);
    }
}

} // namespace tappyheroes::adapters
