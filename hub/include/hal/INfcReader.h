// =============================================================================
// Tappy Heroes — HAL Port: INfcReader
// Abstract interface for NFC reader hardware (PN532, ST25R3916, MFRC522, etc.)
// =============================================================================
#pragma once

#include <cstdint>
#include <cstddef>

namespace tappyheroes::hal {

struct NfcTagResult {
    bool detected;
    uint8_t uid[7];
    uint8_t uidLength;
    uint32_t tagType;
};

class INfcReader {
public:
    virtual ~INfcReader() = default;

    /// Initializes hardware interface (I2C/SPI bus, SAM config)
    virtual bool initialize() = 0;

    /// Non-blocking or timed poll for passive ISO14443A tag
    virtual bool pollTag(NfcTagResult& outResult, uint32_t timeoutMs = 100) = 0;

    /// Reads raw data block from authenticated tag
    virtual bool readPayload(uint8_t blockAddr, uint8_t* outBuffer, size_t bufferSize) = 0;

    /// Writes raw data block to authenticated tag
    virtual bool writePayload(uint8_t blockAddr, const uint8_t* inBuffer, size_t bufferSize) = 0;

    /// Returns hardware health/connectivity status
    virtual bool isOperational() const = 0;
};

} // namespace tappyheroes::hal

