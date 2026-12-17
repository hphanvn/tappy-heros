// =============================================================================
// Tappy Heroes — Native NFC Utility Tests (run in CI, no hardware)
//
// Tests pure-logic NFC helpers: UID formatting/parsing, hero data
// serialisation/deserialisation, validation.
// Run with: pio test -e native -f test_native_nfc
// =============================================================================

#include <unity.h>
#include "board/NfcUtils.h"
#include <cstring>

// =====================================================================
//  1. UID Formatting
// =====================================================================

void test_format_uid_4_bytes() {
    uint8_t uid[] = {0x04, 0xA3, 0x2B, 0x7F};
    char out[32];
    size_t len = nfc::formatUid(uid, 4, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("04:A3:2B:7F", out);
    TEST_ASSERT_EQUAL_UINT32(11, len);
}

void test_format_uid_7_bytes() {
    uint8_t uid[] = {0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07};
    char out[32];
    nfc::formatUid(uid, 7, out, sizeof(out));
    TEST_ASSERT_EQUAL_STRING("01:02:03:04:05:06:07", out);
}

void test_format_uid_null_safe() {
    char out[32];
    TEST_ASSERT_EQUAL_UINT32(0, nfc::formatUid(nullptr, 4, out, sizeof(out)));
    TEST_ASSERT_EQUAL_UINT32(0, nfc::formatUid(nullptr, 0, nullptr, 0));
}

void test_format_uid_small_buffer() {
    uint8_t uid[] = {0xAA, 0xBB, 0xCC, 0xDD};
    char out[6];  // Only room for "AA:BB" (5 chars + null)
    nfc::formatUid(uid, 4, out, sizeof(out));
    // Should write partial but not overflow
    TEST_ASSERT_EQUAL_STRING("AA:BB", out);
}

// =====================================================================
//  2. UID Parsing
// =====================================================================

void test_parse_uid_4_bytes() {
    uint8_t uid[10];
    uint8_t len = nfc::parseUid("04:A3:2B:7F", uid, 10);
    TEST_ASSERT_EQUAL_UINT8(4, len);
    TEST_ASSERT_EQUAL_UINT8(0x04, uid[0]);
    TEST_ASSERT_EQUAL_UINT8(0xA3, uid[1]);
    TEST_ASSERT_EQUAL_UINT8(0x2B, uid[2]);
    TEST_ASSERT_EQUAL_UINT8(0x7F, uid[3]);
}

void test_parse_uid_lowercase() {
    uint8_t uid[10];
    uint8_t len = nfc::parseUid("aa:bb:cc", uid, 10);
    TEST_ASSERT_EQUAL_UINT8(3, len);
    TEST_ASSERT_EQUAL_UINT8(0xAA, uid[0]);
    TEST_ASSERT_EQUAL_UINT8(0xBB, uid[1]);
    TEST_ASSERT_EQUAL_UINT8(0xCC, uid[2]);
}

void test_parse_uid_null_safe() {
    uint8_t uid[10];
    TEST_ASSERT_EQUAL_UINT8(0, nfc::parseUid(nullptr, uid, 10));
    TEST_ASSERT_EQUAL_UINT8(0, nfc::parseUid("AA:BB", nullptr, 10));
}

void test_parse_uid_roundtrip() {
    uint8_t original[] = {0xDE, 0xAD, 0xBE, 0xEF};
    char hex[32];
    nfc::formatUid(original, 4, hex, sizeof(hex));

    uint8_t parsed[10];
    uint8_t len = nfc::parseUid(hex, parsed, 10);
    TEST_ASSERT_EQUAL_UINT8(4, len);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(original, parsed, 4);
}

// =====================================================================
//  3. UID Comparison
// =====================================================================

void test_uid_equal_same() {
    uint8_t a[] = {0x01, 0x02, 0x03};
    uint8_t b[] = {0x01, 0x02, 0x03};
    TEST_ASSERT_TRUE(nfc::uidEqual(a, 3, b, 3));
}

void test_uid_equal_different() {
    uint8_t a[] = {0x01, 0x02, 0x03};
    uint8_t b[] = {0x01, 0x02, 0x04};
    TEST_ASSERT_FALSE(nfc::uidEqual(a, 3, b, 3));
}

void test_uid_equal_different_length() {
    uint8_t a[] = {0x01, 0x02, 0x03};
    uint8_t b[] = {0x01, 0x02, 0x03, 0x04};
    TEST_ASSERT_FALSE(nfc::uidEqual(a, 3, b, 4));
}

// =====================================================================
//  4. Hero Data Init
// =====================================================================

void test_hero_init_defaults() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    TEST_ASSERT_FALSE(hero.valid);
    TEST_ASSERT_EQUAL_UINT8(1, hero.level);
    TEST_ASSERT_EQUAL_UINT16(0, hero.heroId);
    TEST_ASSERT_EQUAL_UINT32(0, hero.experience);
    TEST_ASSERT_EQUAL_STRING("", hero.name);
}

// =====================================================================
//  5. Hero Data Serialisation
// =====================================================================

void test_serialize_basic_hero() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    hero.heroId = 0x0042;
    hero.level  = 5;
    hero.experience = 1500;
    strncpy(hero.name, "Aragorn", sizeof(hero.name));
    hero.valid = true;

    uint8_t buf[64];
    size_t written = nfc::serializeHero(hero, buf, sizeof(buf));

    // 2 + 1 + 4 + 1 + 7 = 15 bytes
    TEST_ASSERT_EQUAL_UINT32(15, written);
}

void test_serialize_buffer_too_small() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    hero.heroId = 1;
    strncpy(hero.name, "Test", sizeof(hero.name));

    uint8_t buf[5];  // Too small for 2+1+4+1+4 = 12
    size_t written = nfc::serializeHero(hero, buf, sizeof(buf));
    TEST_ASSERT_EQUAL_UINT32(0, written);
}

void test_serialize_null_buffer() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    size_t written = nfc::serializeHero(hero, nullptr, 64);
    TEST_ASSERT_EQUAL_UINT32(0, written);
}

// =====================================================================
//  6. Hero Data Deserialisation
// =====================================================================

void test_deserialize_roundtrip() {
    nfc::HeroData original;
    nfc::initHeroData(original);
    original.heroId = 0x1234;
    original.level  = 10;
    original.experience = 99999;
    strncpy(original.name, "Gandalf", sizeof(original.name));
    original.valid = true;

    uint8_t buf[64];
    size_t written = nfc::serializeHero(original, buf, sizeof(buf));
    TEST_ASSERT_GREATER_THAN(0, written);

    nfc::HeroData restored;
    nfc::initHeroData(restored);
    bool ok = nfc::deserializeHero(buf, written, restored);
    TEST_ASSERT_TRUE(ok);
    TEST_ASSERT_TRUE(restored.valid);
    TEST_ASSERT_EQUAL_UINT16(original.heroId, restored.heroId);
    TEST_ASSERT_EQUAL_UINT8(original.level, restored.level);
    TEST_ASSERT_EQUAL_UINT32(original.experience, restored.experience);
    TEST_ASSERT_EQUAL_STRING(original.name, restored.name);
}

void test_deserialize_buffer_too_short() {
    uint8_t buf[4] = {0};
    nfc::HeroData hero;
    bool ok = nfc::deserializeHero(buf, 4, hero);
    TEST_ASSERT_FALSE(ok);
}

void test_deserialize_null_buffer() {
    nfc::HeroData hero;
    bool ok = nfc::deserializeHero(nullptr, 64, hero);
    TEST_ASSERT_FALSE(ok);
}

// =====================================================================
//  7. Hero Validation
// =====================================================================

void test_validate_valid_hero() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    hero.heroId = 1;
    hero.level  = 5;
    strncpy(hero.name, "Frodo", sizeof(hero.name));
    hero.valid = true;
    TEST_ASSERT_TRUE(nfc::validateHero(hero));
}

void test_validate_invalid_no_id() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    hero.heroId = 0;  // Invalid
    hero.valid = true;
    strncpy(hero.name, "Test", sizeof(hero.name));
    TEST_ASSERT_FALSE(nfc::validateHero(hero));
}

void test_validate_invalid_no_name() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    hero.heroId = 1;
    hero.valid = true;
    // name is empty
    TEST_ASSERT_FALSE(nfc::validateHero(hero));
}

void test_validate_invalid_not_valid_flag() {
    nfc::HeroData hero;
    nfc::initHeroData(hero);
    hero.heroId = 1;
    strncpy(hero.name, "Test", sizeof(hero.name));
    hero.valid = false;  // Not marked valid
    TEST_ASSERT_FALSE(nfc::validateHero(hero));
}

// =====================================================================
//  Test runner
// =====================================================================

void setUp() {}
void tearDown() {}

int main(int argc, char** argv) {
    UNITY_BEGIN();

    // UID formatting
    RUN_TEST(test_format_uid_4_bytes);
    RUN_TEST(test_format_uid_7_bytes);
    RUN_TEST(test_format_uid_null_safe);
    RUN_TEST(test_format_uid_small_buffer);

    // UID parsing
    RUN_TEST(test_parse_uid_4_bytes);
    RUN_TEST(test_parse_uid_lowercase);
    RUN_TEST(test_parse_uid_null_safe);
    RUN_TEST(test_parse_uid_roundtrip);

    // UID comparison
    RUN_TEST(test_uid_equal_same);
    RUN_TEST(test_uid_equal_different);
    RUN_TEST(test_uid_equal_different_length);

    // Hero data init
    RUN_TEST(test_hero_init_defaults);

    // Serialisation
    RUN_TEST(test_serialize_basic_hero);
    RUN_TEST(test_serialize_buffer_too_small);
    RUN_TEST(test_serialize_null_buffer);

    // Deserialisation
    RUN_TEST(test_deserialize_roundtrip);
    RUN_TEST(test_deserialize_buffer_too_short);
    RUN_TEST(test_deserialize_null_buffer);

    // Validation
    RUN_TEST(test_validate_valid_hero);
    RUN_TEST(test_validate_invalid_no_id);
    RUN_TEST(test_validate_invalid_no_name);
    RUN_TEST(test_validate_invalid_not_valid_flag);

    return UNITY_END();
}
