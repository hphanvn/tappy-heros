// =============================================================================
// Tappy Heroes — Embedded BLE Tests (run on ESP32-S3 hardware)
//
// Tests ESP32-S3 Bluetooth Low Energy (BLE 5.0) radio, MAC address query,
// advertising, and active scanning.
// Run with: pio test -e wt32-sc01-plus -f test_embedded_ble
// =============================================================================

#include <Arduino.h>
#include <unity.h>
#include <BLEDevice.h>
#include <BLEUtils.h>
#include <BLEScan.h>
#include <BLEAdvertisedDevice.h>

void test_ble_init() {
    BLEDevice::init("Tappy-Heroes-Test");
    TEST_ASSERT_TRUE(BLEDevice::getInitialized());
}

void test_ble_get_address() {
    TEST_ASSERT_TRUE(BLEDevice::getInitialized());
    BLEAddress addr = BLEDevice::getAddress();
    std::string macStr = addr.toString();
    TH_LOGF("[BLE] Hardware MAC Address: %s\n", macStr.c_str());
    TEST_ASSERT_GREATER_THAN(0, macStr.length());
    TEST_ASSERT_NOT_EQUAL(std::string("00:00:00:00:00:00"), macStr);
}

void test_ble_advertising_start() {
    TEST_ASSERT_TRUE(BLEDevice::getInitialized());
    BLEAdvertising* pAdv = BLEDevice::getAdvertising();
    TEST_ASSERT_NOT_NULL(pAdv);
    pAdv->addServiceUUID(BLEUUID((uint16_t)0x180A));
    pAdv->setScanResponse(true);
    BLEDevice::startAdvertising();
    TEST_PASS();
}

void test_ble_scan_devices() {
    TEST_ASSERT_TRUE(BLEDevice::getInitialized());
    BLEScan* pScan = BLEDevice::getScan();
    TEST_ASSERT_NOT_NULL(pScan);
    pScan->setActiveScan(true);
    pScan->setInterval(100);
    pScan->setWindow(99);

    // 2-second scan
    BLEScanResults results = pScan->start(2, false);
    int count = results.getCount();
    TH_LOGF("[BLE] Scan complete: %d device(s) found\n", count);
    pScan->clearResults();
    TEST_PASS();
}

void test_ble_cleanup() {
    BLEDevice::stopAdvertising();
    TEST_PASS();
}

void setUp() {}
void tearDown() {}

void setup() {
    delay(2000);
    UNITY_BEGIN();

    RUN_TEST(test_ble_init);
    RUN_TEST(test_ble_get_address);
    RUN_TEST(test_ble_advertising_start);
    RUN_TEST(test_ble_scan_devices);
    RUN_TEST(test_ble_cleanup);

    UNITY_END();
}

void loop() {}

