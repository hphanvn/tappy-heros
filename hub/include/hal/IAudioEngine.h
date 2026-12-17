// =============================================================================
// Tappy Heroes — HAL Port: IAudioEngine
// Abstract interface for Audio playback (I2S DMA, DAC, Buzzer, etc.)
// =============================================================================
#pragma once

#include <cstdint>
#include <cstddef>

namespace tappyheroes::hal {

enum class AudioCue : uint8_t {
    CHORE_SUCCESS = 0,
    LEVEL_UP = 1,
    COOLDOWN_REJECT = 2,
    HERO_TAG_SCAN = 3,
    WELCOME = 4,
    TAP_FEEDBACK = 5,
    /// Legacy CLI/test cue (quest-complete fire VFX removed from hub UI).
    QUEST_COMPLETE = 6,
    /// Spoken stock cheer ("Good job!", "Well done!", …) — rotates phrases.
    STOCK_CHEER = 7,
    /// Spoken stock encourage on quest timeout ("No worries, try again next time!", …).
    STOCK_ENCOURAGE = 8,
    /// Melodic alert played 1 minute before scheduled quest start.
    QUEST_PRE_START = 9
};

class IAudioEngine {
public:
    virtual ~IAudioEngine() = default;

    /// Initializes audio peripheral hardware
    virtual bool initialize(int bclkPin, int lrcPin, int doutPin, uint32_t sampleRate = 44100) = 0;

    /// Plays a predefined synthesized or cached sound cue
    virtual bool playCue(AudioCue cue) = 0;

    /// Streams raw 16-bit PCM buffer over DMA
    virtual bool playPcmBuffer(const int16_t* samples, size_t numBytes) = 0;

    /// Configures active PCM stream format (sample rate in Hz, channel count: 1=mono, 2=stereo)
    virtual bool configureStreamFormat(uint32_t sampleRate, uint8_t channels = 1) {
        (void)sampleRate;
        (void)channels;
        return true;
    }

    /// Sets output volume percentage (0 to 100%)
    virtual void setVolume(uint8_t volumePercent) = 0;

    /// Returns true if audio is actively playing
    virtual bool isPlaying() const = 0;

    /// Immediately halts audio playback
    virtual void stop() = 0;
};

} // namespace tappyheroes::hal

