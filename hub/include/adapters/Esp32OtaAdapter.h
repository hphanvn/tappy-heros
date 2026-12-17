// =============================================================================
// Tappy Heroes — Adapters: Esp32OtaAdapter
// Hardware implementation of Over-The-Air firmware updates for ESP32-S3
// Supports Secure Boot v2 signed binaries, dual-slot A/B rollback, and LCD UI
// =============================================================================
#pragma once

#include "hal/IOtaUpdateEngine.h"
#include "hal/IDisplayEngine.h"
#include <Arduino.h>
#include <cstring>

namespace tappyheroes::adapters {

class Esp32OtaAdapter : public hal::IOtaUpdateEngine {
public:
    explicit Esp32OtaAdapter(hal::IDisplayEngine* display = nullptr);
    ~Esp32OtaAdapter() override = default;

    void setDisplayEngine(hal::IDisplayEngine* display) {
        m_display = display;
    }

    bool initialize() override;
    hal::OtaState getState() const override { return m_state; }
    uint8_t getProgressPercent() const override { return m_progressPercent; }
    const char* getLastError() const override { return m_lastError; }

    /// Checks if a newer firmware release is available from a manifest URL
    bool checkForUpdate(const char* manifestUrl, hal::OtaManifest& outManifest) override;

    /// Streams signed firmware binary from URL, writes to next slot, verifies, and switches boot target
    bool performUpdate(const char* binaryUrl, hal::OtaProgressCallback onProgress = nullptr) override;

    /// performUpdate + streaming SHA-256 / size check before the slot is armed.
    bool performUpdateVerified(const char* binaryUrl, const char* expectedSha256Hex,
                               uint32_t expectedBytes,
                               hal::OtaProgressCallback onProgress = nullptr) override;

    /// Confirms the currently running firmware is valid to cancel automatic hardware rollback
    bool confirmRunningFirmwareValid() override;

    /// Triggers an immediate rollback to the alternate partition
    bool rollbackToPreviousPartition() override;

    /// Inspects and prints partition status to Serial
    void printPartitionInfo() const;

private:
    bool streamUpdate(const char* binaryUrl, const char* expectedSha256Hex,
                      uint32_t expectedBytes, hal::OtaProgressCallback onProgress);
    void setError(const char* msg);
    void updateProgress(uint8_t percent, const char* msg, hal::OtaProgressCallback cb);

    hal::IDisplayEngine* m_display;
    hal::OtaState m_state;
    uint8_t m_progressPercent;
    char m_lastError[128];
};

} // namespace tappyheroes::adapters

