// =============================================================================
// Tappy Heroes - Embedded Audio Tests (run on ESP32-S3 hardware)
//
// Tests I2S audio output via the MAX98357A amplifier.
// Run with: pio test -e wt32-sc01-plus -f test_embedded_audio
// =============================================================================

#include <Arduino.h>
#include <unity.h>
#include "board/HardwarePinout.h"
#include "board/AudioPlayer.h"
#include "board/AudioUtils.h"

static AudioPlayer player;

// =====================================================================
//  1. Initialisation Tests
// =====================================================================

void test_audio_init_valid_pins() {
    bool ok = player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT, 44100);
    TEST_ASSERT_TRUE(ok);
    player.end();
}

void test_audio_init_default_sample_rate() {
    bool ok = player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT);
    TEST_ASSERT_TRUE(ok);
    player.end();
}

// =====================================================================
//  2. Playback Tests
// =====================================================================

void test_play_silence() {
    player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT);

    // 100 samples of silence
    int16_t silence[100] = {0};
    bool ok = player.play(silence, sizeof(silence));
    TEST_ASSERT_TRUE(ok);

    player.end();
}

void test_play_null_buffer_fails() {
    player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT);

    bool ok = player.play(nullptr, 100);
    TEST_ASSERT_FALSE(ok);

    player.end();
}

void test_play_zero_length_fails() {
    player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT);

    int16_t buf[10] = {0};
    bool ok = player.play(buf, 0);
    TEST_ASSERT_FALSE(ok);

    player.end();
}

void test_play_sine_wave() {
    player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT);

    // Generate a 440 Hz sine wave (1 cycle at 44100 Hz)
    constexpr int NUM_SAMPLES = 100;
    int16_t wave[NUM_SAMPLES];
    for (int i = 0; i < NUM_SAMPLES; i++) {
        float t = (float)i / 44100.0f;
        wave[i] = (int16_t)(sinf(2.0f * 3.14159f * 440.0f * t) * 16000);
    }

    bool ok = player.play(wave, sizeof(wave));
    TEST_ASSERT_TRUE(ok);

    player.end();
}

// =====================================================================
//  3. Lifecycle Tests
// =====================================================================

void test_play_without_init_fails() {
    AudioPlayer uninit;
    int16_t buf[10] = {0};
    bool ok = uninit.play(buf, sizeof(buf));
    TEST_ASSERT_FALSE(ok);
}

void test_double_end_safe() {
    player.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT);
    player.end();
    player.end();  // Should not crash
    TEST_PASS();
}

// =====================================================================
//  Test runner
// =====================================================================

void setUp() {}
void tearDown() {}

void setup() {
    delay(2000);
    UNITY_BEGIN();

    RUN_TEST(test_audio_init_valid_pins);
    RUN_TEST(test_audio_init_default_sample_rate);
    RUN_TEST(test_play_silence);
    RUN_TEST(test_play_null_buffer_fails);
    RUN_TEST(test_play_zero_length_fails);
    RUN_TEST(test_play_sine_wave);
    RUN_TEST(test_play_without_init_fails);
    RUN_TEST(test_double_end_safe);

    UNITY_END();
}

void loop() {}
