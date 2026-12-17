// =============================================================================
// Tappy Heroes — HAL Port: IOtaUpdateEngine
// Abstract interface for Over-The-Air (OTA) firmware updates & rollback
// =============================================================================
#pragma once

#include <cstdint>
#include <cstddef>
#include <functional>

namespace tappyheroes::hal {

enum class OtaState : uint8_t {
    IDLE = 0,
    CHECKING,
    DOWNLOADING,
    VERIFYING,
    APPLYING,
    SUCCESS,
    FAILED,
    ROLLED_BACK
};

struct OtaManifest {
    char version[64];
    uint32_t sizeBytes;
    char sha256[65];
    char downloadUrl[256];
    char releaseNotes[128];
    bool mandatory;
};

using OtaProgressCallback = std::function<void(uint8_t percent, const char* message)>;

class IOtaUpdateEngine {
public:
    virtual ~IOtaUpdateEngine() = default;

    virtual bool initialize() = 0;
    virtual OtaState getState() const = 0;
    virtual uint8_t getProgressPercent() const = 0;
    virtual const char* getLastError() const = 0;

    /// Checks if a newer firmware release is available from a manifest URL
    virtual bool checkForUpdate(const char* manifestUrl, OtaManifest& outManifest) = 0;

    /// Streams signed firmware binary from URL, validates signature, writes to inactive slot
    virtual bool performUpdate(const char* binaryUrl, OtaProgressCallback onProgress = nullptr) = 0;

    /// performUpdate that also requires the streamed image to hash to expectedSha256Hex
    /// (64 hex, empty = none published) and be expectedBytes long (0 = unchecked).
    /// Engines that write real flash must override; the default only serves fakes.
    virtual bool performUpdateVerified(const char* binaryUrl, const char* expectedSha256Hex,
                                       uint32_t expectedBytes,
                                       OtaProgressCallback onProgress = nullptr) {
        (void)expectedSha256Hex;
        (void)expectedBytes;
        return performUpdate(binaryUrl, onProgress);
    }

    /// Confirms the newly booted partition is healthy to cancel rollback
    virtual bool confirmRunningFirmwareValid() = 0;

    /// Forces a rollback to the alternate partition if needed
    virtual bool rollbackToPreviousPartition() = 0;
};

} // namespace tappyheroes::hal

