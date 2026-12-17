// =============================================================================
// Tappy Heroes — HTTP WAV streamer (HTTPS CDN → I2S)
// Streams 16 kHz mono PCM WAV in small heap windows — never holds the full file
// and never runs on mqtt_task / t_nfc_scan (Core 1 loop / coordinator only).
// =============================================================================
#pragma once

#include "hal/IAudioEngine.h"

#include <cstdint>
#include <cstdlib>
#include <cstring>

#if defined(ARDUINO)
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include <WiFiClient.h>
#include <Arduino.h>
#endif

namespace tappyheroes::adapters {

/// Max playable prompt (~15s @ 16kHz 16-bit mono ≈ 480KB). Reject larger.
static constexpr size_t kMaxWavBytes = 480 * 1024;
/// HTTP read + I2S play window — keeps loop stack + heap pressure low.
static constexpr size_t kStreamWindowBytes = 4096;

inline bool streamWavUrlToAudio(const char* url, tappyheroes::hal::IAudioEngine* audio) {
    if (!url || !url[0] || !audio) return false;

#if !defined(ARDUINO)
    (void)url;
    (void)audio;
    return false;
#else
    if (std::strncmp(url, "https://", 8) != 0 && std::strncmp(url, "http://", 7) != 0) {
        TH_LOGF("[HttpWav] Reject non-HTTP URL: %s\n", url);
        return false;
    }

    const bool isHttps = (std::strncmp(url, "https://", 8) == 0);
    // ESP32 ships without a full public CA store — CDN TLS fails unless we
    // use WiFiClientSecure with setInsecure (same pattern as most OTA boards).
    WiFiClientSecure tlsClient;
    WiFiClient plainClient;
    if (isHttps) {
        tlsClient.setInsecure();
        tlsClient.setTimeout(15000);
    }

    HTTPClient http;
    http.setConnectTimeout(8000);
    http.setTimeout(15000);
    const bool began = isHttps ? http.begin(tlsClient, url) : http.begin(plainClient, url);
    if (!began) {
        TH_LOGLN("[HttpWav] HTTP begin failed");
        return false;
    }

    const int code = http.GET();
    if (code != HTTP_CODE_OK) {
        TH_LOGF("[HttpWav] GET failed HTTP %d\n", code);
        http.end();
        return false;
    }

    const int contentLen = http.getSize();
    if (contentLen > 0 && static_cast<size_t>(contentLen) > kMaxWavBytes) {
        TH_LOGF("[HttpWav] Reject oversized WAV (%d bytes)\n", contentLen);
        http.end();
        return false;
    }

    // Heap window only — never uint8_t chunk[N] on the Arduino loop stack under LVGL.
    uint8_t* window = static_cast<uint8_t*>(std::malloc(kStreamWindowBytes));
    if (!window) {
        TH_LOGLN("[HttpWav] OOM allocating stream window");
        http.end();
        return false;
    }

    WiFiClient* stream = http.getStreamPtr();
    auto readExact = [&](uint8_t* dest, size_t want, size_t& totalRead) -> size_t {
        size_t got = 0;
        while (got < want && totalRead < kMaxWavBytes) {
            if (!stream->connected() && stream->available() == 0) break;
            const size_t avail = stream->available();
            if (avail == 0) {
                delay(1);
                continue;
            }
            const size_t need = want - got;
            const size_t toRead = (avail > need) ? need : avail;
            const int n = stream->readBytes(dest + got, toRead);
            if (n <= 0) break;
            got += static_cast<size_t>(n);
            totalRead += static_cast<size_t>(n);
        }
        return got;
    };

    size_t totalRead = 0;
    // Pull enough bytes to parse RIFF/WAVE header + fmt chunk + data chunk tag.
    size_t headerFilled = readExact(window, (kStreamWindowBytes < 1024) ? kStreamWindowBytes : 1024, totalRead);
    if (headerFilled < 44) {
        TH_LOGLN("[HttpWav] Truncated / empty response");
        std::free(window);
        http.end();
        return false;
    }

    size_t pcmFileOffset = 0;
    size_t pcmBytesExpected = 0;
    bool haveDataSize = false;
    uint32_t wavSampleRate = 16000;
    uint16_t wavChannels = 1;
    uint16_t wavBitsPerSample = 16;

    if (std::memcmp(window, "RIFF", 4) == 0 && headerFilled >= 44) {
        // Walk chunks after RIFF/WAVE (offset 12) to parse "fmt " and find "data".
        size_t cursor = 12;
        while (cursor + 8 <= headerFilled) {
            char id[5] = {0};
            std::memcpy(id, window + cursor, 4);
            uint32_t chunkSize = 0;
            std::memcpy(&chunkSize, window + cursor + 4, sizeof(chunkSize));

            if (std::strcmp(id, "fmt ") == 0 && cursor + 8 + 16 <= headerFilled) {
                uint16_t audioFormat = 0;
                std::memcpy(&audioFormat, window + cursor + 8, sizeof(audioFormat));
                std::memcpy(&wavChannels, window + cursor + 10, sizeof(wavChannels));
                std::memcpy(&wavSampleRate, window + cursor + 12, sizeof(wavSampleRate));
                std::memcpy(&wavBitsPerSample, window + cursor + 22, sizeof(wavBitsPerSample));
                TH_LOGF("[HttpWav] WAV fmt: format=%u channels=%u rate=%u bits=%u\n",
                        audioFormat, wavChannels, static_cast<unsigned>(wavSampleRate), wavBitsPerSample);
            } else if (std::strcmp(id, "data") == 0) {
                pcmFileOffset = cursor + 8;
                pcmBytesExpected = chunkSize;
                haveDataSize = (chunkSize > 0);
                break;
            }
            // Chunk header (8) + payload; pad odd sizes to word boundary.
            size_t advance = 8 + static_cast<size_t>(chunkSize);
            if (chunkSize & 1u) advance += 1;
            cursor += advance;
        }
        if (pcmFileOffset == 0) {
            // Fallback: classic 44-byte PCM header.
            pcmFileOffset = 44;
            uint32_t dataSz = 0;
            std::memcpy(&dataSz, window + 40, sizeof(dataSz));
            if (dataSz > 0) {
                pcmBytesExpected = dataSz;
                haveDataSize = true;
            }
        }
    }

    if (wavSampleRate >= 8000 && wavSampleRate <= 48000) {
        audio->configureStreamFormat(wavSampleRate, static_cast<uint8_t>(wavChannels));
    }

    if (haveDataSize && pcmBytesExpected > kMaxWavBytes) {
        TH_LOGF("[HttpWav] Reject oversized PCM payload (%u bytes)\n",
                      static_cast<unsigned>(pcmBytesExpected));
        std::free(window);
        audio->configureStreamFormat(22050, 1);
        http.end();
        return false;
    }

    // Bytes already buffered past the PCM start belong to the first play window.
    size_t pcmPlayed = 0;
    size_t buffered = headerFilled;
    if (pcmFileOffset > buffered) {
        // Need more header bytes before PCM starts (unusual large fmt chunks).
        while (buffered < pcmFileOffset && totalRead < kMaxWavBytes) {
            const size_t need = pcmFileOffset - buffered;
            const size_t room = kStreamWindowBytes - buffered;
            const size_t want = (need > room) ? room : need;
            if (want == 0) {
                // Shift window — keep only the unread tail relative to file.
                TH_LOGLN("[HttpWav] Header exceeds stream window");
                std::free(window);
                http.end();
                return false;
            }
            const size_t n = readExact(window + buffered, want, totalRead);
            if (n == 0) break;
            buffered += n;
        }
        if (buffered < pcmFileOffset) {
            TH_LOGLN("[HttpWav] Incomplete WAV header");
            std::free(window);
            http.end();
            return false;
        }
    }

    bool checkedEnergy = false;
    auto playSlice = [&](const uint8_t* pcm, size_t nbytes) -> bool {
        if (nbytes < 2) return true;
        // Ensure even byte count for int16 samples.
        if (nbytes & 1u) nbytes -= 1;
        if (nbytes == 0) return true;
        // Reject legacy FakeTts silent uploads (near-zero PCM) so the hub can
        // fall back to STOCK_CHEER instead of "playing" silence.
        if (!checkedEnergy) {
            checkedEnergy = true;
            const auto* samples = reinterpret_cast<const int16_t*>(pcm);
            const size_t n = nbytes / sizeof(int16_t);
            int16_t peak = 0;
            for (size_t i = 0; i < n; ++i) {
                const int16_t a = samples[i] < 0 ? static_cast<int16_t>(-samples[i]) : samples[i];
                if (a > peak) peak = a;
            }
            if (peak < 800) {
                TH_LOGF("[HttpWav] Near-silent PCM (peak=%d) — treat as missing\n",
                        static_cast<int>(peak));
                return false;
            }
        }
        return audio->playPcmBuffer(reinterpret_cast<const int16_t*>(pcm), nbytes);
    };

    // First slice: PCM already sitting in `window` after pcmFileOffset.
    if (buffered > pcmFileOffset) {
        const size_t first = buffered - pcmFileOffset;
        if (!playSlice(window + pcmFileOffset, first)) {
            std::free(window);
            audio->configureStreamFormat(22050, 1);
            http.end();
            return false;
        }
        pcmPlayed += first;
    }

    // Subsequent slices: refill window from the network and play immediately.
    while (totalRead < kMaxWavBytes) {
        if (haveDataSize && pcmPlayed >= pcmBytesExpected) break;
        size_t want = kStreamWindowBytes;
        if (haveDataSize) {
            const size_t remain = pcmBytesExpected - pcmPlayed;
            if (remain < want) want = remain;
        }
        if (want == 0) break;
        if (!stream->connected() && stream->available() == 0) break;

        const size_t n = readExact(window, want, totalRead);
        if (n == 0) break;
        if (!playSlice(window, n)) {
            std::free(window);
            audio->configureStreamFormat(22050, 1);
            http.end();
            return false;
        }
        pcmPlayed += n;
    }

    http.end();
    std::free(window);
    audio->configureStreamFormat(22050, 1);
    TH_LOGF("[HttpWav] Streamed %u PCM bytes from CDN (no full-file heap)\n",
                  static_cast<unsigned>(pcmPlayed));
    return pcmPlayed >= 2;
#endif
}

} // namespace tappyheroes::adapters
