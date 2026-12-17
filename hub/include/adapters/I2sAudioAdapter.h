// =============================================================================
// Tappy Heroes — Adapters: I2S Audio Hardware Adapter
// Multi-voice procedural sound effects engine with FreeRTOS background task
// Board: WT32-SC01 Plus (MAX98357A / NS4168 Amp on I2S_NUM_1)
// =============================================================================
#pragma once

#include "hal/IAudioEngine.h"
#include "board/AudioPlayer.h"
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/queue.h>

namespace tappyheroes::adapters {

class I2sAudioAdapter : public hal::IAudioEngine {
public:
    explicit I2sAudioAdapter(AudioPlayer* player);
    ~I2sAudioAdapter() override;

    /// Initializes I2S amplifier and spawns FreeRTOS background audio task on Core 0
    bool initialize(int bclkPin, int lrcPin, int doutPin, uint32_t sampleRate = 22050) override;

    /// Dispatches audio cue to FreeRTOS background queue for non-blocking playback
    bool playCue(hal::AudioCue cue) override;

    /// Plays audio cue synchronously on calling thread
    bool playCueSynchronous(hal::AudioCue cue);

    /// Streams raw 16-bit PCM buffer over DMA
    bool playPcmBuffer(const int16_t* samples, size_t numBytes) override;

    /// Configures active PCM stream format (sample rate in Hz, channel count: 1=mono, 2=stereo)
    bool configureStreamFormat(uint32_t sampleRate, uint8_t channels = 1) override;

    /// Sets volume (0 to 100%)
    void setVolume(uint8_t volumePercent) override;

    /// Gets current volume level
    uint8_t getVolume() const { return m_volumePercent; }

    /// Returns true if audio is actively generating and streaming
    bool isPlaying() const override { return m_isPlaying; }

    /// Stops playback and clears DMA buffer
    void stop() override;

private:
    void renderCue(hal::AudioCue cue);
    /// Streams one rotating stock cheer phrase (16 kHz PCM). Caller owns m_isPlaying.
    void renderStockCheerPhrase();
    /// Streams one rotating timeout encourage phrase (16 kHz PCM). Caller owns m_isPlaying.
    void renderStockEncouragePhrase();
    /// Kevin MacLeod (incompetech) stinger PCM for musical UI cues. false → procedural.
    bool renderIncompetechSfx(const char* cueId);
    static void audioTaskEntry(void* param);
    bool ensureSampleRate(uint32_t sampleRate);

    AudioPlayer* m_player;
    bool m_initialized;
    volatile bool m_isPlaying;
    uint8_t m_volumePercent;
    QueueHandle_t m_cueQueue;
    TaskHandle_t m_taskHandle;
    uint32_t m_sampleRate;
    uint32_t m_cueSampleRate;
    uint32_t m_streamSampleRate = 16000;
    uint8_t m_streamChannels = 1;
    int m_bclkPin;
    int m_lrcPin;
    int m_doutPin;
};

} // namespace tappyheroes::adapters
