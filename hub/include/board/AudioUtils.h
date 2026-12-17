// =============================================================================
// Tappy Heroes — Audio Utilities (pure C++, no hardware dependency)
//
// Testable helper functions for audio buffer calculations, validation,
// and PCM processing.  Used by AudioPlayer and by native unit tests.
// =============================================================================

#pragma once

#include <cstdint>
#include <cstddef>

namespace audio {

// ---- Standard sample rates -------------------------------------------------
constexpr uint32_t SAMPLE_RATE_8K  = 8000;
constexpr uint32_t SAMPLE_RATE_16K = 16000;
constexpr uint32_t SAMPLE_RATE_22K = 22050;
constexpr uint32_t SAMPLE_RATE_44K = 44100;
constexpr uint32_t SAMPLE_RATE_48K = 48000;

/// Check whether a sample rate is one of the supported standard rates.
inline bool isValidSampleRate(uint32_t rate) {
    return rate == SAMPLE_RATE_8K  || rate == SAMPLE_RATE_16K ||
           rate == SAMPLE_RATE_22K || rate == SAMPLE_RATE_44K ||
           rate == SAMPLE_RATE_48K;
}

/// Calculate the required buffer size (in bytes) for a given duration of audio.
/// @param sampleRate     Samples per second
/// @param bitsPerSample  Bit depth (typically 16)
/// @param channels       Number of channels (1 = mono, 2 = stereo)
/// @param durationMs     Duration in milliseconds
inline size_t bufferSizeBytes(uint32_t sampleRate, uint16_t bitsPerSample,
                               uint8_t channels, uint32_t durationMs) {
    return static_cast<size_t>(
        (uint64_t)sampleRate * (bitsPerSample / 8) * channels * durationMs / 1000
    );
}

/// Calculate the playback duration (in ms) of a PCM buffer.
inline uint32_t bufferDurationMs(size_t bufferBytes, uint32_t sampleRate,
                                  uint16_t bitsPerSample, uint8_t channels) {
    size_t bytesPerFrame = (bitsPerSample / 8) * channels;
    if (bytesPerFrame == 0 || sampleRate == 0) return 0;
    return static_cast<uint32_t>(bufferBytes * 1000ULL / (sampleRate * bytesPerFrame));
}

/// Scale the volume of a 16-bit PCM buffer in-place.
/// @param samples        Pointer to signed 16-bit samples
/// @param count          Number of samples (not bytes)
/// @param volumePercent  0 = silent, 100 = full volume (no-op)
inline void scaleVolume(int16_t* samples, size_t count, uint8_t volumePercent) {
    if (!samples || volumePercent >= 100) return;
    for (size_t i = 0; i < count; i++) {
        samples[i] = static_cast<int16_t>(
            static_cast<int32_t>(samples[i]) * volumePercent / 100
        );
    }
}

/// Validate that a PCM buffer pointer and size are sane for 16-bit playback.
inline bool validateBuffer(const int16_t* samples, size_t numBytes) {
    if (samples == nullptr) return false;
    if (numBytes == 0)      return false;
    if (numBytes % 2 != 0)  return false;   // 16-bit samples → even byte count
    return true;
}

/// Clamp a volume value to the valid 0–100 range.
inline uint8_t clampVolume(int value) {
    if (value < 0)   return 0;
    if (value > 100) return 100;
    return static_cast<uint8_t>(value);
}

} // namespace audio

