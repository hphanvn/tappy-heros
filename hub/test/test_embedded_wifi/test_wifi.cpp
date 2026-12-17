// =============================================================================
// Tappy Heroes — Embedded Wi-Fi Tests (run on ESP32-S3 hardware)
//
// Tests ESP32-S3 802.11 b/g/n Wi-Fi radio, MAC address query, and network scan.
// Run with: pio test -e wt32-sc01-plus -f test_embedded_wifi
// =============================================================================

#include <Arduino.h>
#include <unity.h>
#include <WiFi.h>

void test_wifi_mode_sta() {
    bool ok = WiFi.mode(WIFI_STA);
    TEST_ASSERT_TRUE(ok);
}

void test_wifi_mac_address() {
    String mac = WiFi.macAddress();
    TH_LOGF("[WiFi] Hardware MAC Address: %s\n", mac.c_str());
    TEST_ASSERT_GREATER_THAN(0, mac.length());
    TEST_ASSERT_NOT_EQUAL(String("00:00:00:00:00:00"), mac);
}

void test_wifi_scan_networks() {
    // Synchronous scan for 2.4 GHz channels
    int count = WiFi.scanNetworks(false, true);
    TH_LOGF("[WiFi] Scan complete: %d network(s) found\n", count);
    TEST_ASSERT_GREATER_OR_EQUAL(0, count);

    for (int i = 0; i < min(count, 5); ++i) {
        TH_LOGF("   %d: %s (%d dBm, Ch %d)\n",
                      i + 1, WiFi.SSID(i).c_str(), WiFi.RSSI(i), WiFi.channel(i));
    }

    WiFi.scanDelete();
}

void test_wifi_cleanup() {
    WiFi.disconnect(true);
    WiFi.mode(WIFI_OFF);
    TEST_PASS();
}

void setUp() {}
void tearDown() {}

void setup() {
    delay(2000);
    UNITY_BEGIN();

    RUN_TEST(test_wifi_mode_sta);
    RUN_TEST(test_wifi_mac_address);
    RUN_TEST(test_wifi_scan_networks);
    RUN_TEST(test_wifi_cleanup);

    UNITY_END();
}

void loop() {}

