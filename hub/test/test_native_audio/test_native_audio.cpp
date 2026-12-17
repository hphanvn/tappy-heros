// =============================================================================
// Tappy Heroes — Native Audio Utility Tests (run in CI, no hardware)
//
// Tests pure-logic audio helpers: buffer calculations, volume scaling,
// sample rate validation.
// Run with: pio test -e native -f test_native_audio
// =============================================================================

#include <unity.h>
#include "board/AudioUtils.h"
#include <cstring>

// =====================================================================
//  1. Sample Rate Validation
// =====================================================================

void test_valid_sample_rates() {
    TEST_ASSERT_TRUE(audio::isValidSampleRate(8000));
    TEST_ASSERT_TRUE(audio::isValidSampleRate(16000));
    TEST_ASSERT_TRUE(audio::isValidSampleRate(22050));
    TEST_ASSERT_TRUE(audio::isValidSampleRate(44100));
    TEST_ASSERT_TRUE(audio::isValidSampleRate(48000));
}

void test_invalid_sample_rates() {
    TEST_ASSERT_FALSE(audio::isValidSampleRate(0));
    TEST_ASSERT_FALSE(audio::isValidSampleRate(11025));
    TEST_ASSERT_FALSE(audio::isValidSampleRate(96000));
    TEST_ASSERT_FALSE(audio::isValidSampleRate(44099));
    TEST_ASSERT_FALSE(audio::isValidSampleRate(44101));
}

// =====================================================================
//  2. Buffer Size Calculations
// =====================================================================

void test_buffer_size_1sec_mono_16bit_44k() {
    // 44100 samples/sec * 2 bytes * 1 channel * 1 sec = 88200 bytes
    size_t sz = audio::bufferSizeBytes(44100, 16, 1, 1000);
    TEST_ASSERT_EQUAL_UINT32(88200, sz);
}

void test_buffer_size_1sec_stereo_16bit_44k() {
    // 44100 * 2 * 2 * 1 = 176400
    size_t sz = audio::bufferSizeBytes(44100, 16, 2, 1000);
    TEST_ASSERT_EQUAL_UINT32(176400, sz);
}

void test_buffer_size_500ms_mono_16bit_22k() {
    // 22050 * 2 * 1 * 0.5 = 22050
    size_t sz = audio::bufferSizeBytes(22050, 16, 1, 500);
    TEST_ASSERT_EQUAL_UINT32(22050, sz);
}

void test_buffer_size_zero_duration() {
    size_t sz = audio::bufferSizeBytes(44100, 16, 1, 0);
    TEST_ASSERT_EQUAL_UINT32(0, sz);
}

// =====================================================================
//  3. Buffer Duration Calculations
// =====================================================================

void test_duration_88200_bytes_44k_mono() {
    // 88200 bytes / (44100 * 2) = 1 second = 1000 ms
    uint32_t ms = audio::bufferDurationMs(88200, 44100, 16, 1);
    TEST_ASSERT_EQUAL_UINT32(1000, ms);
}

void test_duration_zero_buffer() {
    uint32_t ms = audio::bufferDurationMs(0, 44100, 16, 1);
    TEST_ASSERT_EQUAL_UINT32(0, ms);
}

void test_duration_zero_sample_rate() {
    uint32_t ms = audio::bufferDurationMs(88200, 0, 16, 1);
    TEST_ASSERT_EQUAL_UINT32(0, ms);
}

// =====================================================================
//  4. Volume Scaling
// =====================================================================

void test_volume_100_no_change() {
    int16_t samples[] = {1000, -1000, 32767, -32768};
    int16_t original[] = {1000, -1000, 32767, -32768};
    audio::scaleVolume(samples, 4, 100);
    TEST_ASSERT_EQUAL_INT16_ARRAY(original, samples, 4);
}

void test_volume_50_halves() {
    int16_t samples[] = {1000, -1000, 100, -100};
    audio::scaleVolume(samples, 4, 50);
    TEST_ASSERT_EQUAL_INT16(500, samples[0]);
    TEST_ASSERT_EQUAL_INT16(-500, samples[1]);
    TEST_ASSERT_EQUAL_INT16(50, samples[2]);
    TEST_ASSERT_EQUAL_INT16(-50, samples[3]);
}

void test_volume_0_silence() {
    int16_t samples[] = {32767, -32768, 1000, -1000};
    audio::scaleVolume(samples, 4, 0);
    for (int i = 0; i < 4; i++) {
        TEST_ASSERT_EQUAL_INT16(0, samples[i]);
    }
}

void test_volume_null_safe() {
    // Should not crash
    audio::scaleVolume(nullptr, 10, 50);
    TEST_PASS();
}

// =====================================================================
//  5. Buffer Validation
// =====================================================================

void test_validate_valid_buffer() {
    int16_t buf[10] = {0};
    TEST_ASSERT_TRUE(audio::validateBuffer(buf, 20));
}

void test_validate_null_fails() {
    TEST_ASSERT_FALSE(audio::validateBuffer(nullptr, 20));
}

void test_validate_zero_size_fails() {
    int16_t buf[10] = {0};
    TEST_ASSERT_FALSE(audio::validateBuffer(buf, 0));
}

void test_validate_odd_size_fails() {
    int16_t buf[10] = {0};
    TEST_ASSERT_FALSE(audio::validateBuffer(buf, 3));
}

// =====================================================================
//  6. Volume Clamping
// =====================================================================

void test_clamp_in_range() {
    TEST_ASSERT_EQUAL_UINT8(50, audio::clampVolume(50));
    TEST_ASSERT_EQUAL_UINT8(0, audio::clampVolume(0));
    TEST_ASSERT_EQUAL_UINT8(100, audio::clampVolume(100));
}

void test_clamp_over() {
    TEST_ASSERT_EQUAL_UINT8(100, audio::clampVolume(150));
    TEST_ASSERT_EQUAL_UINT8(100, audio::clampVolume(255));
}

void test_clamp_under() {
    TEST_ASSERT_EQUAL_UINT8(0, audio::clampVolume(-1));
    TEST_ASSERT_EQUAL_UINT8(0, audio::clampVolume(-100));
}

// =====================================================================
//  Test runner
// =====================================================================

void setUp() {}
void tearDown() {}

int main(int argc, char** argv) {
    UNITY_BEGIN();

    // Sample rates
    RUN_TEST(test_valid_sample_rates);
    RUN_TEST(test_invalid_sample_rates);

    // Buffer size
    RUN_TEST(test_buffer_size_1sec_mono_16bit_44k);
    RUN_TEST(test_buffer_size_1sec_stereo_16bit_44k);
    RUN_TEST(test_buffer_size_500ms_mono_16bit_22k);
    RUN_TEST(test_buffer_size_zero_duration);

    // Buffer duration
    RUN_TEST(test_duration_88200_bytes_44k_mono);
    RUN_TEST(test_duration_zero_buffer);
    RUN_TEST(test_duration_zero_sample_rate);

    // Volume
    RUN_TEST(test_volume_100_no_change);
    RUN_TEST(test_volume_50_halves);
    RUN_TEST(test_volume_0_silence);
    RUN_TEST(test_volume_null_safe);

    // Validation
    RUN_TEST(test_validate_valid_buffer);
    RUN_TEST(test_validate_null_fails);
    RUN_TEST(test_validate_zero_size_fails);
    RUN_TEST(test_validate_odd_size_fails);

    // Clamping
    RUN_TEST(test_clamp_in_range);
    RUN_TEST(test_clamp_over);
    RUN_TEST(test_clamp_under);

    return UNITY_END();
}
