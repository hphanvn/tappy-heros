// =============================================================================
// Tappy Heroes - Adapters: I2sAudioAdapter Implementation
// Multi-voice procedural sound effects engine with FreeRTOS background task
// Board: WT32-SC01 Plus (MAX98357A / NS4168 Amp on I2S_NUM_1)
// =============================================================================

#include "adapters/I2sAudioAdapter.h"
#include "assets/cheer_sounds.h"
#include "assets/encourage_sounds.h"
#include "assets/incompetech_sfx.h"
#include <Arduino.h>
#include <cmath>
#include <cstring>

namespace tappyheroes::adapters {

static constexpr float PI_F = 3.14159265358979323846f;
static constexpr float TWO_PI_F = 6.28318530717958647692f;

I2sAudioAdapter::I2sAudioAdapter(AudioPlayer* player)
    : m_player(player),
      m_initialized(false),
      m_isPlaying(false),
      m_volumePercent(85),
      m_cueQueue(nullptr),
      m_taskHandle(nullptr),
      m_sampleRate(22050),
      m_cueSampleRate(22050),
      m_bclkPin(-1),
      m_lrcPin(-1),
      m_doutPin(-1)
{
}

I2sAudioAdapter::~I2sAudioAdapter() {
    if (m_taskHandle) {
        vTaskDelete(m_taskHandle);
        m_taskHandle = nullptr;
    }
    if (m_cueQueue) {
        vQueueDelete(m_cueQueue);
        m_cueQueue = nullptr;
    }
}

bool I2sAudioAdapter::initialize(int bclkPin, int lrcPin, int doutPin, uint32_t sampleRate) {
    if (!m_player) {
        TH_LOGLN("[Audio] ERROR: AudioPlayer pointer is null!");
        return false;
    }

    m_bclkPin = bclkPin;
    m_lrcPin = lrcPin;
    m_doutPin = doutPin;
    m_sampleRate = sampleRate;
    m_cueSampleRate = sampleRate;
    TH_LOGF("[Audio] Initializing I2S audio on BCLK:%d, LRC:%d, DOUT:%d @ %u Hz...\n",
                  bclkPin, lrcPin, doutPin, (unsigned)sampleRate);

    if (!m_player->begin(bclkPin, lrcPin, doutPin, sampleRate)) {
        TH_LOGLN("[Audio] ERROR: m_player->begin() failed!");
        return false;
    }

    // Create FreeRTOS queue for asynchronous sound cue requests (depth: 8)
    if (!m_cueQueue) {
        m_cueQueue = xQueueCreate(8, sizeof(hal::AudioCue));
    }

    // Spawn background audio worker pinned to Core 0 (leaving Core 1 dedicated to LVGL UI)
    if (!m_taskHandle && m_cueQueue) {
        BaseType_t ret = xTaskCreatePinnedToCore(
            audioTaskEntry,
            "t_audio",
            4096,
            this,
            2,
            &m_taskHandle,
            0 // Pin to Core 0
        );
        if (ret != pdPASS) {
            TH_LOGLN("[Audio] WARN: Failed to create background audio task, fallback to synchronous");
        } else {
            TH_LOGLN("[Audio] FreeRTOS background audio worker initialized on Core 0");
        }
    }

    m_initialized = true;
    TH_LOGLN("[Audio] I2S Audio Engine ready");
    return true;
}

bool I2sAudioAdapter::playCue(hal::AudioCue cue) {
    if (!m_initialized || !m_player) return false;
    (void)ensureSampleRate(m_cueSampleRate);

    // Asynchronous dispatch via FreeRTOS queue (non-blocking for UI thread)
    if (m_cueQueue && m_taskHandle) {
        if (xQueueSend(m_cueQueue, &cue, 0) == pdTRUE) {
            // Latch playing immediately so callers (miss-overlay hold) do not
            // race the audio task's delayed renderCue() start.
            m_isPlaying = true;
            return true;
        }
    }

    // Fallback to synchronous playback if queue is unavailable
    return playCueSynchronous(cue);
}

bool I2sAudioAdapter::playCueSynchronous(hal::AudioCue cue) {
    if (!m_initialized || !m_player) return false;
    (void)ensureSampleRate(m_cueSampleRate);
    renderCue(cue);
    return true;
}

bool I2sAudioAdapter::ensureSampleRate(uint32_t sampleRate) {
    if (!m_player || !m_initialized) return false;
    if (m_sampleRate == sampleRate) return true;
    // Never call begin()/i2s_driver_install again — that blanks the LCD on this board.
    if (!m_player->setSampleRate(sampleRate)) {
        TH_LOGF("[Audio] Failed to switch I2S to %u Hz\n", static_cast<unsigned>(sampleRate));
        return false;
    }
    m_sampleRate = sampleRate;
    return true;
}

bool I2sAudioAdapter::configureStreamFormat(uint32_t sampleRate, uint8_t channels) {
    if (sampleRate < 8000 || sampleRate > 48000) return false;
    m_streamSampleRate = sampleRate;
    m_streamChannels = (channels == 2) ? 2 : 1;
    return ensureSampleRate(sampleRate);
}

bool I2sAudioAdapter::playPcmBuffer(const int16_t* samples, size_t numBytes) {
    if (!m_initialized || !m_player || !samples || numBytes == 0) return false;
    if (!ensureSampleRate(m_streamSampleRate)) {
        return false;
    }
    m_isPlaying = true;
    bool ok = m_player->play(samples, numBytes / sizeof(int16_t), m_streamChannels);
    m_isPlaying = false;
    return ok;
}

void I2sAudioAdapter::setVolume(uint8_t volumePercent) {
    m_volumePercent = (volumePercent > 100) ? 100 : volumePercent;
}

void I2sAudioAdapter::stop() {
    if (m_player) {
        m_player->stop();
    }
    m_isPlaying = false;
}

void I2sAudioAdapter::audioTaskEntry(void* param) {
    auto* self = static_cast<I2sAudioAdapter*>(param);
    TH_LOGLN("[FreeRTOS: t_audio] Background sound synthesizer task active on Core 0");

    hal::AudioCue cue;
    while (true) {
        if (xQueueReceive(self->m_cueQueue, &cue, portMAX_DELAY) == pdTRUE) {
            self->renderCue(cue);
            // Drain queue of rapid duplicates to avoid audio latency lag
            while (xQueueReceive(self->m_cueQueue, &cue, 0) == pdTRUE) {
                self->renderCue(cue);
            }
        }
    }
}

void I2sAudioAdapter::renderStockCheerPhrase() {
    if (!m_player || kCheerSoundCount == 0) return;
    static uint8_t cheerRr = 0;
    const uint8_t idx = cheerRr % static_cast<uint8_t>(kCheerSoundCount);
    cheerRr = static_cast<uint8_t>((cheerRr + 1u) % kCheerSoundCount);
    const CheerSound& clip = kCheerSounds[idx];
    if (!clip.pcm || clip.sampleCount == 0) return;

    TH_LOGF("[Audio] STOCK_CHEER \"%s\" (%u samples @ %u Hz)\n",
            clip.phrase ? clip.phrase : "?",
            static_cast<unsigned>(clip.sampleCount),
            static_cast<unsigned>(kCheerSampleRate));

    if (!ensureSampleRate(kCheerSampleRate)) {
        TH_LOGLN("[Audio] STOCK_CHEER aborted — could not switch to 16 kHz");
        return;
    }

    // Slight boost so spoken cheers sit above the soft procedural chime.
    const float volScale = (static_cast<float>(m_volumePercent) / 100.0f) * 1.15f;
    constexpr size_t CHUNK = 256;
    int16_t chunkBuf[CHUNK];
    size_t offset = 0;
    while (offset < clip.sampleCount) {
        size_t count =
            (clip.sampleCount - offset > CHUNK) ? CHUNK : (clip.sampleCount - offset);
        for (size_t i = 0; i < count; ++i) {
            const float s = static_cast<float>(clip.pcm[offset + i]) * volScale;
            chunkBuf[i] = static_cast<int16_t>(
                s > 32767.0f ? 32767.0f : (s < -32768.0f ? -32768.0f : s));
        }
        m_player->play(chunkBuf, count);
        taskYIELD();
        offset += count;
    }
    (void)ensureSampleRate(m_cueSampleRate);
}

bool I2sAudioAdapter::renderIncompetechSfx(const char* cueId) {
    if (!m_player || !cueId) return false;
    const IncompetechSfx* clip = incompetechSfxFind(cueId);
    if (!clip || !clip->pcm || clip->sampleCount == 0) return false;

    TH_LOGF("[Audio] INCOMPETECH \"%s\" (%s) (%u samples @ %u Hz)\n",
            clip->cueId ? clip->cueId : "?",
            clip->sourceTitle ? clip->sourceTitle : "?",
            static_cast<unsigned>(clip->sampleCount),
            static_cast<unsigned>(kIncompetechSfxSampleRate));

    if (!ensureSampleRate(kIncompetechSfxSampleRate)) {
        TH_LOGLN("[Audio] INCOMPETECH aborted — could not switch to 16 kHz");
        return false;
    }

    const float volScale = (static_cast<float>(m_volumePercent) / 100.0f) * 1.05f;
    constexpr size_t CHUNK = 256;
    int16_t chunkBuf[CHUNK];
    size_t offset = 0;
    while (offset < clip->sampleCount) {
        size_t count =
            (clip->sampleCount - offset > CHUNK) ? CHUNK : (clip->sampleCount - offset);
        for (size_t i = 0; i < count; ++i) {
            const float s = static_cast<float>(clip->pcm[offset + i]) * volScale;
            chunkBuf[i] = static_cast<int16_t>(
                s > 32767.0f ? 32767.0f : (s < -32768.0f ? -32768.0f : s));
        }
        m_player->play(chunkBuf, count);
        taskYIELD();
        offset += count;
    }
    (void)ensureSampleRate(m_cueSampleRate);
    return true;
}

void I2sAudioAdapter::renderStockEncouragePhrase() {
    if (!m_player || kEncourageSoundCount == 0) return;
    static uint8_t encourageRr = 0;
    const uint8_t idx = encourageRr % static_cast<uint8_t>(kEncourageSoundCount);
    encourageRr = static_cast<uint8_t>((encourageRr + 1u) % kEncourageSoundCount);
    const EncourageSound& clip = kEncourageSounds[idx];
    if (!clip.pcm || clip.sampleCount == 0) return;

    TH_LOGF("[Audio] STOCK_ENCOURAGE \"%s\" (%u samples @ %u Hz)\n",
            clip.phrase ? clip.phrase : "?",
            static_cast<unsigned>(clip.sampleCount),
            static_cast<unsigned>(kEncourageSampleRate));

    if (!ensureSampleRate(kEncourageSampleRate)) {
        TH_LOGLN("[Audio] STOCK_ENCOURAGE aborted — could not switch to 16 kHz");
        return;
    }

    const float volScale = (static_cast<float>(m_volumePercent) / 100.0f) * 1.10f;
    constexpr size_t CHUNK = 256;
    int16_t chunkBuf[CHUNK];
    size_t offset = 0;
    while (offset < clip.sampleCount) {
        size_t count =
            (clip.sampleCount - offset > CHUNK) ? CHUNK : (clip.sampleCount - offset);
        for (size_t i = 0; i < count; ++i) {
            const float s = static_cast<float>(clip.pcm[offset + i]) * volScale;
            chunkBuf[i] = static_cast<int16_t>(
                s > 32767.0f ? 32767.0f : (s < -32768.0f ? -32768.0f : s));
        }
        m_player->play(chunkBuf, count);
        taskYIELD();
        offset += count;
    }
    (void)ensureSampleRate(m_cueSampleRate);
}

// -----------------------------------------------------------------------------
// Procedural Sound Synthesis Engine (Multi-Voice Chimes, Fanfares & Roars)
// -----------------------------------------------------------------------------
void I2sAudioAdapter::renderCue(hal::AudioCue cue) {
    if (!m_player) return;
    (void)ensureSampleRate(m_cueSampleRate);
    m_isPlaying = true;

    // Prefer Kevin MacLeod (incompetech.com) CC BY stingers for musical UI cues.
    // Spoken cheer/encourage banks stay TTS; CHORE_SUCCESS still chains a cheer.
    auto tryMacLeod = [this](const char* id) -> bool { return renderIncompetechSfx(id); };
    switch (cue) {
        case hal::AudioCue::CHORE_SUCCESS:
            if (tryMacLeod("chore_success")) {
                renderStockCheerPhrase();
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::QUEST_COMPLETE:
            if (tryMacLeod("quest_complete")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::LEVEL_UP:
            if (tryMacLeod("level_up")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::COOLDOWN_REJECT:
            if (tryMacLeod("cooldown_reject")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::HERO_TAG_SCAN:
            if (tryMacLeod("hero_tag_scan")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::WELCOME:
            if (tryMacLeod("welcome")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::TAP_FEEDBACK:
            if (tryMacLeod("tap_feedback")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::QUEST_PRE_START:
            if (tryMacLeod("quest_pre_start")) {
                m_isPlaying = false;
                return;
            }
            break;
        case hal::AudioCue::STOCK_CHEER:
        case hal::AudioCue::STOCK_ENCOURAGE:
        default:
            break;
    }

    const float masterVol = (static_cast<float>(m_volumePercent) / 100.0f) * 2200.0f;
    const float sr = static_cast<float>(m_sampleRate);
    constexpr size_t CHUNK = 256;
    int16_t chunkBuf[CHUNK];

    // Helper to stream procedural chunks to I2S
    auto streamChunk = [&](size_t count) {
        m_player->play(chunkBuf, count);
        taskYIELD();
    };

    switch (cue) {
        // =====================================================================
        // 1. TAP_FEEDBACK: Crisp, playful bubble pop / water droplet (~65ms)
        // =====================================================================
        case hal::AudioCue::TAP_FEEDBACK: {
            constexpr size_t totalSamples = 1450; // ~65 ms
            float phase = 0.0f;
            size_t sampleIdx = 0;

            while (sampleIdx < totalSamples) {
                size_t count = (totalSamples - sampleIdx > CHUNK) ? CHUNK : (totalSamples - sampleIdx);
                for (size_t i = 0; i < count; ++i) {
                    float t = static_cast<float>(sampleIdx + i) / sr;
                    float progress = static_cast<float>(sampleIdx + i) / static_cast<float>(totalSamples);

                    // Rapid downward parabolic pitch sweep (1700 Hz -> 550 Hz)
                    float freq = 1700.0f - (1150.0f * progress * progress);
                    phase += TWO_PI_F * (freq / sr);
                    if (phase > TWO_PI_F) phase -= TWO_PI_F;

                    // Exponential decay envelope
                    float env = expf(-55.0f * t);

                    // Blend fundamental with harmonic overtone
                    float val = sinf(phase) + (0.22f * sinf(2.0f * phase));
                    chunkBuf[i] = static_cast<int16_t>(val * env * masterVol * 0.85f);
                }
                streamChunk(count);
                sampleIdx += count;
            }
            break;
        }

        // =====================================================================
        // 2. CHORE_SUCCESS: 4-note ascending golden star arpeggio (~440ms)
        // =====================================================================
        case hal::AudioCue::CHORE_SUCCESS: {
            // Notes: C5 (523.25), E5 (659.25), G5 (783.99), C6 (1046.50)
            const float freqs[4] = {523.25f, 659.25f, 783.99f, 1046.50f};
            const size_t noteSamples[4] = {1900, 1900, 2000, 3900}; // total ~9700 samples (~440ms)

            for (int n = 0; n < 4; ++n) {
                float phase1 = 0.0f;
                float phase2 = 0.0f;
                float f1 = freqs[n];
                float f2 = (n == 3) ? 1318.51f : (f1 * 2.0f); // High E6 sparkle on last note
                size_t total = noteSamples[n];
                size_t noteIdx = 0;

                while (noteIdx < total) {
                    size_t count = (total - noteIdx > CHUNK) ? CHUNK : (total - noteIdx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(noteIdx + i) / sr;
                        phase1 += TWO_PI_F * (f1 / sr);
                        if (phase1 > TWO_PI_F) phase1 -= TWO_PI_F;

                        phase2 += TWO_PI_F * (f2 / sr);
                        if (phase2 > TWO_PI_F) phase2 -= TWO_PI_F;

                        // Attack (first 5ms) + exponential bell decay
                        float env = (t < 0.005f) ? (t / 0.005f) : expf(-14.0f * (t - 0.005f));
                        float tone = (0.75f * sinf(phase1)) + (0.25f * sinf(phase2));
                        chunkBuf[i] = static_cast<int16_t>(tone * env * masterVol);
                    }
                    streamChunk(count);
                    noteIdx += count;
                }
            }
            // Always follow the chime with a spoken cheer so kids hear a voice
            // even when Adventure Art CDN congrats is missing/silent.
            renderStockCheerPhrase();
            break;
        }

        // =====================================================================
        // 3. QUEST_COMPLETE: Bright magic sparkle whoosh (~680ms) — all heroes
        // =====================================================================
        case hal::AudioCue::QUEST_COMPLETE: {
            constexpr size_t totalSamples = 15000; // ~680ms
            float phaseHigh = 0.0f;
            float phaseShimmer = 0.0f;
            float lpf = 0.0f;
            uint32_t rng = 987654321;
            size_t sampleIdx = 0;

            while (sampleIdx < totalSamples) {
                size_t count = (totalSamples - sampleIdx > CHUNK) ? CHUNK : (totalSamples - sampleIdx);
                for (size_t i = 0; i < count; ++i) {
                    float t = static_cast<float>(sampleIdx + i) / sr;

                    rng = (rng * 1664525u) + 1013904223u;
                    float whiteNoise = (static_cast<float>(static_cast<int32_t>(rng)) / 2147483648.0f);
                    lpf += 0.18f * (whiteNoise - lpf);

                    float sample = 0.0f;

                    if (t < 0.08f) {
                        // Soft magic swell (C6 → G6)
                        float freq = 1046.5f + (500.0f * (t / 0.08f));
                        phaseHigh += TWO_PI_F * (freq / sr);
                        if (phaseHigh > TWO_PI_F) phaseHigh -= TWO_PI_F;
                        sample = sinf(phaseHigh) * (t / 0.08f) * 0.7f;
                    } else if (t < 0.45f) {
                        // Sparkle burst: bright tone + airy noise
                        phaseHigh += TWO_PI_F * (1318.5f / sr); // E6
                        if (phaseHigh > TWO_PI_F) phaseHigh -= TWO_PI_F;
                        phaseShimmer += TWO_PI_F * (2093.0f / sr); // C7
                        if (phaseShimmer > TWO_PI_F) phaseShimmer -= TWO_PI_F;

                        float env = 1.0f - (0.35f * ((t - 0.08f) / 0.37f));
                        float sparkle = (fabsf(whiteNoise) > 0.92f) ? (whiteNoise * 0.55f) : 0.0f;
                        sample = ((0.45f * sinf(phaseHigh)) + (0.25f * sinf(phaseShimmer))
                                  + (0.25f * lpf) + sparkle) * env;
                    } else {
                        // Gentle shimmer decay
                        float fade = expf(-10.0f * (t - 0.45f));
                        phaseShimmer += TWO_PI_F * (1568.0f / sr);
                        if (phaseShimmer > TWO_PI_F) phaseShimmer -= TWO_PI_F;
                        sample = (0.35f * sinf(phaseShimmer) + 0.2f * lpf) * fade;
                    }

                    chunkBuf[i] = static_cast<int16_t>(sample * masterVol * 0.85f);
                }
                streamChunk(count);
                sampleIdx += count;
            }
            break;
        }

        // =====================================================================
        // 4. LEVEL_UP: Royal triumph fanfare + grand power chord (~780ms)
        // =====================================================================
        case hal::AudioCue::LEVEL_UP: {
            // Melodic fanfare notes: G4, C5, E5, G5, C6
            const float melody[5] = {392.00f, 523.25f, 659.25f, 783.99f, 1046.50f};
            const size_t noteDurations[5] = {1764, 1764, 1984, 2205, 3307}; // ~80, 80, 90, 100, 150 ms

            // Play fanfare arpeggio
            for (int m = 0; m < 5; ++m) {
                float p = 0.0f;
                float freq = melody[m];
                size_t total = noteDurations[m];
                size_t idx = 0;

                while (idx < total) {
                    size_t count = (total - idx > CHUNK) ? CHUNK : (total - idx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(idx + i) / sr;
                        p += TWO_PI_F * (freq / sr);
                        if (p > TWO_PI_F) p -= TWO_PI_F;

                        // Fast attack + sustained bell envelope
                        float env = (t < 0.008f) ? (t / 0.008f) : expf(-9.0f * (t - 0.008f));
                        // Rich brassy harmonics
                        float wave = (0.75f * sinf(p)) + (0.20f * sinf(2.0f * p)) + (0.05f * sinf(3.0f * p));
                        chunkBuf[i] = static_cast<int16_t>(wave * env * masterVol);
                    }
                    streamChunk(count);
                    idx += count;
                }
            }

            // Brief 30ms pause before grand chord
            memset(chunkBuf, 0, sizeof(chunkBuf));
            streamChunk(CHUNK);
            streamChunk(CHUNK);

            // Final Grand Victory Power Chord: C5 + G5 + C6 + E6 (~280ms)
            constexpr size_t chordSamples = 6174;
            float phC5 = 0.0f, phG5 = 0.0f, phC6 = 0.0f, phE6 = 0.0f;
            size_t cIdx = 0;

            while (cIdx < chordSamples) {
                size_t count = (chordSamples - cIdx > CHUNK) ? CHUNK : (chordSamples - cIdx);
                for (size_t i = 0; i < count; ++i) {
                    float t = static_cast<float>(cIdx + i) / sr;
                    phC5 += TWO_PI_F * (523.25f / sr);   if (phC5 > TWO_PI_F) phC5 -= TWO_PI_F;
                    phG5 += TWO_PI_F * (783.99f / sr);   if (phG5 > TWO_PI_F) phG5 -= TWO_PI_F;
                    phC6 += TWO_PI_F * (1046.50f / sr);  if (phC6 > TWO_PI_F) phC6 -= TWO_PI_F;
                    phE6 += TWO_PI_F * (1318.51f / sr);  if (phE6 > TWO_PI_F) phE6 -= TWO_PI_F;

                    float env = (t < 0.012f) ? (t / 0.012f) : expf(-5.5f * (t - 0.012f));
                    float chord = (0.30f * sinf(phC5)) + (0.25f * sinf(phG5)) +
                                  (0.25f * sinf(phC6)) + (0.20f * sinf(phE6));
                    chunkBuf[i] = static_cast<int16_t>(chord * env * masterVol * 1.1f);
                }
                streamChunk(count);
                cIdx += count;
            }
            renderStockCheerPhrase();
            break;
        }

        // =====================================================================
        // 5. COOLDOWN_REJECT: Friendly cartoon "Uh-oh" / Soft Double Boop (~260ms)
        // =====================================================================
        case hal::AudioCue::COOLDOWN_REJECT: {
            const float tones[2] = {329.63f, 261.63f}; // E4 -> C4
            const size_t durations[2] = {1764, 3307};   // ~80ms, ~150ms

            for (int b = 0; b < 2; ++b) {
                float p = 0.0f;
                float freq = tones[b];
                size_t total = durations[b];
                size_t idx = 0;

                while (idx < total) {
                    size_t count = (total - idx > CHUNK) ? CHUNK : (total - idx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(idx + i) / sr;
                        p += TWO_PI_F * (freq / sr);
                        if (p > TWO_PI_F) p -= TWO_PI_F;

                        // Soft, rounded cartoon envelope (no harsh buzzers)
                        float env = (t < 0.010f) ? (t / 0.010f) : expf(-12.0f * (t - 0.010f));
                        float tone = (0.85f * sinf(p)) + (0.15f * sinf(2.0f * p));
                        chunkBuf[i] = static_cast<int16_t>(tone * env * masterVol * 0.75f);
                    }
                    streamChunk(count);
                    idx += count;
                }

                if (b == 0) {
                    // 30ms gap between the two boops
                    memset(chunkBuf, 0, sizeof(chunkBuf));
                    streamChunk(CHUNK);
                    streamChunk(CHUNK);
                }
            }
            break;
        }

        // =====================================================================
        // 6. HERO_TAG_SCAN: Cosmic NFC power-up chirp & ping (~320ms)
        // =====================================================================
        case hal::AudioCue::HERO_TAG_SCAN: {
            constexpr size_t totalSamples = 7050; // ~320ms
            float phase = 0.0f;
            float vibratoPhase = 0.0f;
            size_t sampleIdx = 0;

            while (sampleIdx < totalSamples) {
                size_t count = (totalSamples - sampleIdx > CHUNK) ? CHUNK : (totalSamples - sampleIdx);
                for (size_t i = 0; i < count; ++i) {
                    float t = static_cast<float>(sampleIdx + i) / sr;
                    float progress = static_cast<float>(sampleIdx + i) / static_cast<float>(totalSamples);

                    // Rising frequency sweep with gentle vibrato (380 Hz -> 1200 Hz)
                    vibratoPhase += TWO_PI_F * (14.0f / sr);
                    if (vibratoPhase > TWO_PI_F) vibratoPhase -= TWO_PI_F;
                    float vibrato = 25.0f * sinf(vibratoPhase);

                    float baseFreq = 380.0f + (820.0f * progress);
                    float freq = baseFreq + vibrato;

                    phase += TWO_PI_F * (freq / sr);
                    if (phase > TWO_PI_F) phase -= TWO_PI_F;

                    float env = (progress < 0.70f) ? (0.3f + (0.7f * (progress / 0.70f)))
                                                   : expf(-18.0f * (t - 0.22f));

                    float val = (0.75f * sinf(phase)) + (0.25f * sinf(2.0f * phase));
                    chunkBuf[i] = static_cast<int16_t>(val * env * masterVol * 0.85f);
                }
                streamChunk(count);
                sampleIdx += count;
            }
            break;
        }

        // =====================================================================
        // 7. STOCK_CHEER: Spoken "Good job!" / "Well done!" … (also chained
        //    after CHORE_SUCCESS / LEVEL_UP so quest complete always talks).
        // =====================================================================
        case hal::AudioCue::STOCK_CHEER: {
            renderStockCheerPhrase();
            break;
        }

        // =====================================================================
        // 7b. STOCK_ENCOURAGE: Spoken "No worries, try again next time!" …
        //     on quest timeout / miss overlay (warm support, never shame).
        // =====================================================================
        case hal::AudioCue::STOCK_ENCOURAGE: {
            renderStockEncouragePhrase();
            break;
        }

        // =====================================================================
        // 8. WELCOME: Magical Awakening Bootup Theme (~600ms)
        // =====================================================================
        case hal::AudioCue::WELCOME: {
            // Three ascending fantasy kingdom chords:
            // Chord 1: G4 (392.0) + C5 (523.25)
            // Chord 2: A4 (440.0) + E5 (659.25)
            // Chord 3: C5 (523.25) + G5 (783.99) + C6 (1046.50)
            const float chordF1[3] = {392.00f, 440.00f, 523.25f};
            const float chordF2[3] = {523.25f, 659.25f, 783.99f};
            const float chordF3[3] = {0.0f,    0.0f,    1046.50f};
            const size_t chordDurations[3] = {3300, 3300, 6800}; // ~150, 150, 310 ms

            for (int c = 0; c < 3; ++c) {
                float p1 = 0.0f, p2 = 0.0f, p3 = 0.0f;
                float f1 = chordF1[c], f2 = chordF2[c], f3 = chordF3[c];
                size_t total = chordDurations[c];
                size_t idx = 0;

                while (idx < total) {
                    size_t count = (total - idx > CHUNK) ? CHUNK : (total - idx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(idx + i) / sr;
                        p1 += TWO_PI_F * (f1 / sr); if (p1 > TWO_PI_F) p1 -= TWO_PI_F;
                        p2 += TWO_PI_F * (f2 / sr); if (p2 > TWO_PI_F) p2 -= TWO_PI_F;

                        float tone = (0.50f * sinf(p1)) + (0.50f * sinf(p2));
                        if (f3 > 0.0f) {
                            p3 += TWO_PI_F * (f3 / sr); if (p3 > TWO_PI_F) p3 -= TWO_PI_F;
                            tone = (0.35f * sinf(p1)) + (0.35f * sinf(p2)) + (0.30f * sinf(p3));
                        }

                        float env = (t < 0.015f) ? (t / 0.015f) : expf(-7.0f * (t - 0.015f));
                        chunkBuf[i] = static_cast<int16_t>(tone * env * masterVol * 0.95f);
                    }
                    streamChunk(count);
                    idx += count;
                }
            }
            break;
        }

        // =====================================================================
        // 9. QUEST_PRE_START: Bouncy marimba arpeggio + sparkling bell chime (~720ms)
        //    Alerts child 1 minute before scheduled quest starts.
        // =====================================================================
        case hal::AudioCue::QUEST_PRE_START: {
            // Phrase 1: Playful 5-note bouncy arpeggio (C5, E5, G5, A5, C6)
            const float notes[5] = {523.25f, 659.25f, 783.99f, 880.00f, 1046.50f};
            const size_t noteSamples[5] = {1450, 1450, 1450, 1550, 1900}; // ~65-85ms each

            for (int n = 0; n < 5; ++n) {
                float p1 = 0.0f;
                float p2 = 0.0f;
                float f1 = notes[n];
                float f2 = f1 * 2.0f; // Octave overtone for xylophone/marimba bounce
                size_t total = noteSamples[n];
                size_t noteIdx = 0;

                while (noteIdx < total) {
                    size_t count = (total - noteIdx > CHUNK) ? CHUNK : (total - noteIdx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(noteIdx + i) / sr;
                        p1 += TWO_PI_F * (f1 / sr); if (p1 > TWO_PI_F) p1 -= TWO_PI_F;
                        p2 += TWO_PI_F * (f2 / sr); if (p2 > TWO_PI_F) p2 -= TWO_PI_F;

                        // Snappy attack (2ms) + percussive decay
                        float env = (t < 0.002f) ? (t / 0.002f) : expf(-22.0f * (t - 0.002f));
                        float tone = (0.72f * sinf(p1)) + (0.28f * sinf(p2));
                        chunkBuf[i] = static_cast<int16_t>(tone * env * masterVol * 1.05f);
                    }
                    streamChunk(count);
                    noteIdx += count;
                }
            }

            // Brief 25ms staccato pause
            memset(chunkBuf, 0, sizeof(chunkBuf));
            streamChunk(CHUNK);
            streamChunk(CHUNK);

            // Phrase 2: High double bell chime (G6 blip -> C7 singing bell chime)
            // Note A: G6 blip (~60ms)
            {
                constexpr size_t g6Samples = 1350;
                float pG = 0.0f;
                size_t gIdx = 0;
                while (gIdx < g6Samples) {
                    size_t count = (g6Samples - gIdx > CHUNK) ? CHUNK : (g6Samples - gIdx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(gIdx + i) / sr;
                        pG += TWO_PI_F * (1567.98f / sr); if (pG > TWO_PI_F) pG -= TWO_PI_F;
                        float env = (t < 0.003f) ? (t / 0.003f) : expf(-26.0f * (t - 0.003f));
                        chunkBuf[i] = static_cast<int16_t>(sinf(pG) * env * masterVol * 1.05f);
                    }
                    streamChunk(count);
                    gIdx += count;
                }
            }

            // Note B: Singing C7 chime with magic shimmer (~340ms)
            {
                constexpr size_t c7Samples = 7500;
                float pC6 = 0.0f, pC7 = 0.0f, pShimmer = 0.0f;
                size_t cIdx = 0;
                while (cIdx < c7Samples) {
                    size_t count = (c7Samples - cIdx > CHUNK) ? CHUNK : (c7Samples - cIdx);
                    for (size_t i = 0; i < count; ++i) {
                        float t = static_cast<float>(cIdx + i) / sr;
                        pC6 += TWO_PI_F * (1046.50f / sr); if (pC6 > TWO_PI_F) pC6 -= TWO_PI_F;
                        pC7 += TWO_PI_F * (2093.00f / sr); if (pC7 > TWO_PI_F) pC7 -= TWO_PI_F;
                        pShimmer += TWO_PI_F * (3135.96f / sr); if (pShimmer > TWO_PI_F) pShimmer -= TWO_PI_F;

                        // Resonant chime envelope
                        float env = (t < 0.004f) ? (t / 0.004f) : expf(-8.0f * (t - 0.004f));
                        float chime = (0.28f * sinf(pC6)) + (0.50f * sinf(pC7)) + (0.22f * sinf(pShimmer));
                        chunkBuf[i] = static_cast<int16_t>(chime * env * masterVol * 1.15f);
                    }
                    streamChunk(count);
                    cIdx += count;
                }
            }
            break;
        }

        default:
            break;
    }

    m_isPlaying = false;
}

} // namespace tappyheroes::adapters

