// =============================================================================
// Simulator OTA engine — resolves a canned manifest and "applies" a new version
// so MQTT FIRMWARE_UPDATE can be e2e-tested without real flash.
// =============================================================================
#pragma once

#include "board/Log.h"
#include "hal/IOtaUpdateEngine.h"

#include <cstring>

namespace tappyheroes {
namespace sim {

class SimOtaEngine : public hal::IOtaUpdateEngine {
public:
    static constexpr const char* kDefaultVersion = "sim-1.0.0";
    static constexpr const char* kAppliedVersion = "sim-2.0.0";
    static constexpr const char* kSimBinaryUrl =
        "https://cdn.kiddoji.com/ota/sim-firmware.bin";

    /** Telemetry + e2e read the version last applied (or default). */
    static const char* reportedFirmwareVersion() {
        return s_reportedVersion[0] ? s_reportedVersion : kDefaultVersion;
    }

    bool initialize() override {
        if (!s_reportedVersion[0]) {
            std::strncpy(s_reportedVersion, kDefaultVersion, sizeof(s_reportedVersion) - 1);
        }
        m_state = hal::OtaState::IDLE;
        m_lastError[0] = '\0';
        return true;
    }

    hal::OtaState getState() const override { return m_state; }
    uint8_t getProgressPercent() const override { return m_progress; }
    const char* getLastError() const override { return m_lastError; }

    bool checkForUpdate(const char* manifestUrl, hal::OtaManifest& outManifest) override {
        m_progress = 0;
        if (!manifestUrl || !manifestUrl[0]) {
            setError("empty_manifest_url");
            return false;
        }
        if (std::strncmp(manifestUrl, "https://", 8) != 0 &&
            std::strncmp(manifestUrl, "http://", 7) != 0) {
            setError("bad_url");
            return false;
        }
        std::memset(&outManifest, 0, sizeof(outManifest));
        std::strncpy(outManifest.version, kAppliedVersion, sizeof(outManifest.version) - 1);
        std::strncpy(outManifest.downloadUrl, kSimBinaryUrl, sizeof(outManifest.downloadUrl) - 1);
        outManifest.sizeBytes = 1024;
        m_state = hal::OtaState::CHECKING;
        TH_LOGF("[SimOta] Manifest OK url=%s → %s (v%s)\n", manifestUrl, kSimBinaryUrl,
                kAppliedVersion);
        return true;
    }

    bool performUpdate(const char* binaryUrl,
                       hal::OtaProgressCallback onProgress = nullptr) override {
        if (!binaryUrl || !binaryUrl[0]) {
            setError("empty_binary_url");
            return false;
        }
        m_state = hal::OtaState::DOWNLOADING;
        m_progress = 10;
        if (onProgress) onProgress(10, "Pouring in magic... don't unplug!");
        m_progress = 45;
        if (onProgress) onProgress(45, "Writing to flash...");
        m_progress = 85;
        if (onProgress) onProgress(85, "Almost done — sealing the spell...");
        m_progress = 100;
        if (onProgress) onProgress(100, "All set! Restarting the hub...");
        std::strncpy(s_reportedVersion, kAppliedVersion, sizeof(s_reportedVersion) - 1);
        s_reportedVersion[sizeof(s_reportedVersion) - 1] = '\0';
        m_state = hal::OtaState::SUCCESS;
        m_lastError[0] = '\0';
        TH_LOG_ALWAYSF("[SimOta] SUCCESS applied firmware_version=%s from %s\n",
                       s_reportedVersion, binaryUrl);
        return true;
    }

    bool confirmRunningFirmwareValid() override { return true; }
    bool rollbackToPreviousPartition() override { return false; }

private:
    void setError(const char* msg) {
        m_state = hal::OtaState::FAILED;
        if (msg) {
            std::strncpy(m_lastError, msg, sizeof(m_lastError) - 1);
            m_lastError[sizeof(m_lastError) - 1] = '\0';
        }
        TH_LOGF("[SimOta] ERROR %s\n", m_lastError);
    }

    inline static char s_reportedVersion[64] = {};
    hal::OtaState m_state = hal::OtaState::IDLE;
    uint8_t m_progress = 0;
    char m_lastError[96]{};
};

} // namespace sim
} // namespace tappyheroes
