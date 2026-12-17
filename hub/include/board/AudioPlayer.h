// =============================================================================
// Tappy Heroes - I2S Audio Player (ESP-IDF native driver)
// License: Apache-2.0 (uses only the ESP-IDF built-in I2S driver)
//
// Provides a robust helper class to play audio through the onboard
// I2S amplifier on the WT32-SC01 Plus.
// Compatible with Arduino-ESP32 v2.x and v3.x (using <driver/i2s.h>).
// =============================================================================

#pragma once

#include <Arduino.h>
#include <driver/i2s.h>
#include <cstring>

/// Audio player wrapping the ESP-IDF I2S driver.
/// Configured for the WT32-SC01 Plus onboard audio amplifier (I2S_NUM_1, stereo frames).
class AudioPlayer {
public:
    explicit AudioPlayer(i2s_port_t port = I2S_NUM_1) : _port(port) {}

    /// Configure and install the I2S driver.
    /// @param bclk  Bit-clock GPIO (36)
    /// @param lrc   Word-select / LRC GPIO (35)
    /// @param dout  Serial-data-out GPIO (37)
    /// @param sampleRate  Sample rate in Hz (e.g. 11025 or 22050)
    bool begin(int bclk, int lrc, int dout, uint32_t sampleRate = 11025) {
        if (_installed && _currentSampleRate == sampleRate) {
            return true; // Already configured with this sample rate
        }
        if (_installed) {
            end();
        }

        i2s_config_t i2s_config = {
            .mode = (i2s_mode_t)(I2S_MODE_MASTER | I2S_MODE_TX),
            .sample_rate = sampleRate,
            .bits_per_sample = I2S_BITS_PER_SAMPLE_16BIT,
            .channel_format = I2S_CHANNEL_FMT_RIGHT_LEFT,  // Standard stereo frames for DAC compatibility
            .communication_format = I2S_COMM_FORMAT_STAND_I2S,
            .intr_alloc_flags = ESP_INTR_FLAG_LEVEL1,
            .dma_buf_count = 6,
            .dma_buf_len = 256,
            .use_apll = false,
            .tx_desc_auto_clear = true,
            .fixed_mclk = 0
        };

        i2s_pin_config_t pin_config = {
            .bck_io_num = bclk,
            .ws_io_num = lrc,
            .data_out_num = dout,
            .data_in_num = I2S_PIN_NO_CHANGE
        };

        esp_err_t err = i2s_driver_install(_port, &i2s_config, 0, NULL);
        if (err != ESP_OK) {
            TH_LOGF("[AudioPlayer] i2s_driver_install failed: %d\n", err);
            return false;
        }

        err = i2s_set_pin(_port, &pin_config);
        if (err != ESP_OK) {
            TH_LOGF("[AudioPlayer] i2s_set_pin failed: %d\n", err);
            i2s_driver_uninstall(_port);
            return false;
        }

        i2s_zero_dma_buffer(_port);
        _installed = true;
        _currentSampleRate = sampleRate;
        TH_LOGF("[AudioPlayer] I2S port %d initialised @ %d Hz\n", _port, sampleRate);
        return true;
    }

    /// Change sample rate without uninstalling the I2S driver.
    /// Full reinstall corrupts the WT32-SC01 Plus LCD_CAM parallel bus (blank screen).
    bool setSampleRate(uint32_t sampleRate) {
        if (!_installed) return false;
        if (_currentSampleRate == sampleRate) return true;
        esp_err_t err = i2s_set_sample_rates(_port, sampleRate);
        if (err != ESP_OK) {
            TH_LOGF("[AudioPlayer] i2s_set_sample_rates(%u) failed: %d\n",
                          (unsigned)sampleRate, (int)err);
            return false;
        }
        i2s_zero_dma_buffer(_port);
        _currentSampleRate = sampleRate;
        TH_LOGF("[AudioPlayer] I2S port %d rate -> %u Hz (no reinstall)\n",
                      _port, (unsigned)sampleRate);
        return true;
    }

    uint32_t sampleRate() const { return _currentSampleRate; }

    /// Play an array of 16-bit PCM samples.
    /// @param samples  Pointer to int16_t PCM data
    /// @param numSamples  Number of 16-bit samples (e.g. for stereo, total int16_t count)
    /// @param channels  1 = mono (duplicated to stereo frames), 2 = already stereo
    /// @return true on success
    bool play(const int16_t* samples, size_t numSamples, uint8_t channels = 1) {
        if (!_installed || samples == nullptr || numSamples == 0) return false;

        if (channels == 2) {
            // Already stereo interleaved (L, R, L, R)
            const uint8_t* bytePtr = reinterpret_cast<const uint8_t*>(samples);
            size_t bytesLeft = numSamples * sizeof(int16_t);
            while (bytesLeft > 0) {
                size_t toWrite = bytesLeft > 1024 ? 1024 : bytesLeft;
                size_t bytesWritten = 0;
                esp_err_t err = i2s_write(_port, bytePtr, toWrite, &bytesWritten, pdMS_TO_TICKS(500));
                if (err != ESP_OK || bytesWritten == 0) {
                    return false;
                }
                bytesLeft -= bytesWritten;
                bytePtr += bytesWritten;
                yield();
            }
            return true;
        }

        // Mono: process in 256-sample chunks on stack in internal SRAM
        int16_t stereoChunk[512]; // 256 left + 256 right
        size_t processed = 0;

        while (processed < numSamples) {
            size_t chunkCount = (numSamples - processed > 256) ? 256 : (numSamples - processed);

            for (size_t i = 0; i < chunkCount; i++) {
                int16_t s = samples[processed + i];
                stereoChunk[i * 2]     = s; // Left channel
                stereoChunk[i * 2 + 1] = s; // Right channel
            }

            size_t bytesToWrite = chunkCount * 2 * sizeof(int16_t);
            size_t bytesWritten = 0;
            esp_err_t err = i2s_write(_port, stereoChunk, bytesToWrite, &bytesWritten, pdMS_TO_TICKS(500));

            if (err != ESP_OK || bytesWritten == 0) {
                return false;
            }
            processed += chunkCount;
            yield();
        }
        return true;
    }

    /// Zero the DMA buffer to stop sound without uninstalling the driver (prevents hardware glitching).
    void stop() {
        if (_installed) {
            i2s_zero_dma_buffer(_port);
        }
    }

    /// Completely release the I2S channel.
    void end() {
        if (_installed) {
            i2s_zero_dma_buffer(_port);
            i2s_driver_uninstall(_port);
            _installed = false;
            _currentSampleRate = 0;
        }
    }

private:
    i2s_port_t _port = I2S_NUM_1;
    bool       _installed = false;
    uint32_t   _currentSampleRate = 0;
};
