// =============================================================================
// Tappy Heroes - Embedded NFC Tests (run on ESP32-S3 hardware)
//
// Tests PN532 NFC reader connectivity over High-Speed UART (HSU).
// Run with: pio test -e wt32-sc01-plus -f test_embedded_nfc
// =============================================================================

#include <Arduino.h>
#include <unity.h>
#include <HardwareSerial.h>
#include <Adafruit_PN532.h>
#include "board/HardwarePinout.h"
#include "board/NfcUtils.h"

static HardwareSerial* nfcSerial = nullptr;
static Adafruit_PN532* pn532 = nullptr;

// =====================================================================
//  1. Hardware Connectivity Tests
// =====================================================================

void test_nfc_hsu_init() {
    nfcSerial = new HardwareSerial(2);
    nfcSerial->begin(115200, SERIAL_8N1, PIN_NFC_RX, PIN_NFC_TX);

    pn532 = new Adafruit_PN532(PIN_NFC_RST, nfcSerial);
    pn532->begin();

    uint32_t versiondata = pn532->getFirmwareVersion();
    if (!versiondata) {
        // Try reversed orientation
        nfcSerial->end();
        nfcSerial->begin(115200, SERIAL_8N1, PIN_NFC_TX, PIN_NFC_RX);
        pn532->begin();
        versiondata = pn532->getFirmwareVersion();
    }

    // PN532 should return non-zero firmware version
    TEST_ASSERT_NOT_EQUAL(0, versiondata);

    TH_LOGF("[NFC] PN532 firmware via HSU: 0x%08lX\n", (unsigned long)versiondata);
}

void test_nfc_sam_config() {
    TEST_ASSERT_NOT_NULL(pn532);
    bool ok = pn532->SAMConfig();
    TEST_ASSERT_TRUE(ok);
}

void test_nfc_passive_target_timeout() {
    TEST_ASSERT_NOT_NULL(pn532);

    pn532->setPassiveActivationRetries(0x01);

    // With no tag present, readPassiveTargetID should time out
    uint8_t uid[7];
    uint8_t uidLength;
    bool found = pn532->readPassiveTargetID(
        PN532_MIFARE_ISO14443A, uid, &uidLength, 200  // 200ms timeout
    );
    // Expect no tag during automated test
    TEST_ASSERT_FALSE(found);
}

// =====================================================================
//  2. Cleanup
// =====================================================================

void test_nfc_cleanup() {
    if (pn532) {
        delete pn532;
        pn532 = nullptr;
    }
    if (nfcSerial) {
        nfcSerial->end();
        delete nfcSerial;
        nfcSerial = nullptr;
    }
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

    RUN_TEST(test_nfc_hsu_init);
    RUN_TEST(test_nfc_sam_config);
    RUN_TEST(test_nfc_passive_target_timeout);
    RUN_TEST(test_nfc_cleanup);

    UNITY_END();
}

void loop() {}
