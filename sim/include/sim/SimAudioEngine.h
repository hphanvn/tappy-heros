// =============================================================================
// Desktop stub for IAudioEngine — logs cues; no I2S hardware.
// =============================================================================
#pragma once

#include "hal/IAudioEngine.h"
#include "board/Log.h"
#include <Arduino.h>

namespace tappyheroes::sim {

class SimAudioEngine : public hal::IAudioEngine {
public:
    bool initialize(int, int, int, uint32_t = 44100) override {
        TH_LOGLN("[SimAudio] initialized (silent stub)");
        return true;
    }

    bool playCue(hal::AudioCue cue) override {
        const char* name = "UNKNOWN";
        switch (cue) {
            case hal::AudioCue::CHORE_SUCCESS: name = "CHORE_SUCCESS"; break;
            case hal::AudioCue::LEVEL_UP: name = "LEVEL_UP"; break;
            case hal::AudioCue::COOLDOWN_REJECT: name = "COOLDOWN_REJECT"; break;
            case hal::AudioCue::HERO_TAG_SCAN: name = "HERO_TAG_SCAN"; break;
            case hal::AudioCue::WELCOME: name = "WELCOME"; break;
            case hal::AudioCue::TAP_FEEDBACK: name = "TAP_FEEDBACK"; break;
            case hal::AudioCue::QUEST_COMPLETE: name = "QUEST_COMPLETE"; break;
            case hal::AudioCue::STOCK_CHEER: name = "STOCK_CHEER"; break;
            case hal::AudioCue::STOCK_ENCOURAGE: name = "STOCK_ENCOURAGE"; break;
            case hal::AudioCue::QUEST_PRE_START: name = "QUEST_PRE_START"; break;
        }
        TH_LOGF("[SimAudio] playCue(%s)\n", name);
        lastCue = cue;
        // Simulate spoken encourage duration so miss-overlay hold can wait.
        if (cue == hal::AudioCue::STOCK_ENCOURAGE) {
            m_playing = true;
            m_playingUntilMs = millis() + 2600;
        } else {
            m_playing = false;
            m_playingUntilMs = 0;
        }
        return true;
    }

    bool playPcmBuffer(const int16_t*, size_t) override { return false; }
    void setVolume(uint8_t) override {}
    bool isPlaying() const override {
        if (!m_playing) return false;
        if (m_playingUntilMs != 0 && millis() >= m_playingUntilMs) {
            m_playing = false;
            m_playingUntilMs = 0;
            return false;
        }
        return true;
    }
    void stop() override {
        m_playing = false;
        m_playingUntilMs = 0;
    }

    hal::AudioCue lastCue = hal::AudioCue::WELCOME;

private:
    mutable bool m_playing = false;
    mutable uint32_t m_playingUntilMs = 0;
};

} // namespace tappyheroes::sim
