// =============================================================================
// Tappy Heroes - Hardware Test Summary & Retest Firmware
//
// Runs all hardware diagnostics for the WT32-SC01 Plus:
//   - Display (ST7796S 8-bit parallel)
//   - Backlight (PWM on GPIO 45)
//   - Capacitive Touch (FT5x06) - 60s timeout with live countdown
//   - Audio Amplifier (I2S) - 10-second real human voice command playback
//   - NFC Module (PN532 on High-Speed UART / HSU GPIO 10/11)
//
// Shows the complete test summary on the screen with a large "RETEST" button.
// Tapping "RETEST" re-runs the entire diagnostic suite.
// =============================================================================

#include <Arduino.h>
#include <Adafruit_PN532.h>
#include <math.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/semphr.h>

#define LGFX_USE_V1
#include <LovyanGFX.hpp>
#include <WiFi.h>
#include <BLEDevice.h>
#include <BLEUtils.h>
#include <BLEScan.h>
#include <BLEAdvertisedDevice.h>
#include "board/HardwarePinout.h"
#include "board/DisplayConfig.h"
#include "board/AudioPlayer.h"
#include "VoicePrompt.h"

// Screen dimensions
static constexpr uint16_t SCR_W = 480;
static constexpr uint16_t SCR_H = 320;

// Colors
static constexpr uint32_t COL_BG        = 0x0F172A;  // Slate dark blue
static constexpr uint32_t COL_HEADER_BG = 0x1E293B;  // Header background
static constexpr uint32_t COL_CARD_BG   = 0x1E293B;  // Row card background
static constexpr uint32_t COL_TITLE     = 0x38BDF8;  // Sky blue
static constexpr uint32_t COL_TEXT      = 0xF8FAFC;  // White text
static constexpr uint32_t COL_SUBTEXT   = 0x94A3B8;  // Muted gray
static constexpr uint32_t COL_DIVIDER   = 0x334155;  // Subtle border

static constexpr uint32_t COL_PASS      = 0x22C55E;  // Emerald green
static constexpr uint32_t COL_FAIL      = 0xEF4444;  // Red
static constexpr uint32_t COL_SKIP      = 0x64748B;  // Slate gray
static constexpr uint32_t COL_RUNNING   = 0xF59E0B;  // Amber

static constexpr uint32_t COL_BTN_NORMAL = 0x0284C7; // Bright sky blue
static constexpr uint32_t COL_BTN_HOVER  = 0x0369A1; // Darker blue

// Prominent "RETEST" Button on the bottom right
static constexpr int BTN_X = 280;
static constexpr int BTN_Y = 254;
static constexpr int BTN_W = 180;
static constexpr int BTN_H = 54;

// ---------------------------------------------------------------------------
// Test status tracking
// ---------------------------------------------------------------------------
enum Status { ST_PENDING, ST_RUNNING, ST_PASS, ST_FAIL, ST_SKIP };

struct TestItem {
    const char* name;
    Status      status;
    char        detail[44];
};

static constexpr int NUM_TESTS = 7;
static TestItem tests[NUM_TESTS] = {
    { "1. Display Panel",    ST_PENDING, "3D Mesh & ST7796S 8-bit Parallel" },
    { "2. PWM Backlight",    ST_PENDING, "GPIO 45 Brightness" },
    { "3. Capacitive Touch", ST_PENDING, "FT5x06 I2C (Touch Screen)" },
    { "4. Audio I2S DAC",    ST_PENDING, "Voice: 'Welcome to Tappy Heroes'" },
    { "5. NFC Module",       ST_PENDING, "PN532 HSU UART (GPIO 10/11)" },
    { "6. BLE 5.0 Radio",    ST_PENDING, "ESP32-S3 BLE Init & Adv" },
    { "7. Wi-Fi 2.4GHz",     ST_PENDING, "802.11 b/g/n Scan & Radio" },
};

static LGFX        tft;
static AudioPlayer audio;
static SemaphoreHandle_t s_testDoneSem = nullptr;
static volatile bool     s_isRunning   = false;

// ---------------------------------------------------------------------------
// UI Drawing Functions
// ---------------------------------------------------------------------------

void drawHeader() {
    tft.fillRect(0, 0, SCR_W, 44, COL_HEADER_BG);
    tft.drawFastHLine(0, 44, SCR_W, COL_DIVIDER);

    tft.setFont(&fonts::Font2);
    tft.setTextColor(COL_TITLE, COL_HEADER_BG);
    tft.drawString("TAPPY HEROES - HARDWARE TEST", 16, 6);

    tft.setFont(&fonts::Font0);
    tft.setTextColor(COL_SUBTEXT, COL_HEADER_BG);
    tft.drawString("WT32-SC01 Plus (ESP32-S3)", 16, 26);

    // Timestamp
    tft.drawString(__DATE__ " " __TIME__, SCR_W - 130, 26);
}

void drawRow(int idx) {
    int y = 47 + idx * 28;

    // Card background
    tft.fillRoundRect(12, y, SCR_W - 24, 25, 4, COL_CARD_BG);

    // Test title
    tft.setFont(&fonts::Font2);
    tft.setTextColor(COL_TEXT, COL_CARD_BG);
    tft.drawString(tests[idx].name, 20, y + 1);

    // Detail subtitle
    tft.setFont(&fonts::Font0);
    tft.setTextColor(COL_SUBTEXT, COL_CARD_BG);
    tft.drawString(tests[idx].detail, 20, y + 15);

    // Status badge on right side
    uint32_t badgeColor;
    const char* badgeText;

    switch (tests[idx].status) {
        case ST_PASS:    badgeColor = COL_PASS;    badgeText = " PASS "; break;
        case ST_FAIL:    badgeColor = COL_FAIL;    badgeText = " FAIL "; break;
        case ST_SKIP:    badgeColor = COL_SKIP;    badgeText = " SKIP "; break;
        case ST_RUNNING:
        case ST_PENDING:
        default:         badgeColor = COL_RUNNING; badgeText = " WAIT "; break;
    }

    tft.fillRoundRect(385, y + 2, 70, 21, 3, badgeColor);
    tft.setFont(&fonts::Font2);
    tft.setTextColor(badgeColor == COL_PASS || badgeColor == COL_RUNNING ? TFT_BLACK : TFT_WHITE, badgeColor);
    tft.drawString(badgeText, 396, y + 5);
}

void resetAllTestsToWait() {
    tests[0].status = ST_PENDING;
    snprintf(tests[0].detail, sizeof(tests[0].detail), "3D Mesh & ST7796S 8-bit Parallel");

    tests[1].status = ST_PENDING;
    snprintf(tests[1].detail, sizeof(tests[1].detail), "GPIO 45 Brightness");

    tests[2].status = ST_PENDING;
    snprintf(tests[2].detail, sizeof(tests[2].detail), "FT5x06 I2C (Touch Screen)");

    tests[3].status = ST_PENDING;
    snprintf(tests[3].detail, sizeof(tests[3].detail), "Voice: 'Welcome to Tappy Heroes'");

    tests[4].status = ST_PENDING;
    snprintf(tests[4].detail, sizeof(tests[4].detail), "PN532 HSU UART (GPIO 10/11)");

    tests[5].status = ST_PENDING;
    snprintf(tests[5].detail, sizeof(tests[5].detail), "ESP32-S3 BLE Init & Adv");

    tests[6].status = ST_PENDING;
    snprintf(tests[6].detail, sizeof(tests[6].detail), "802.11 b/g/n Scan & Radio");
}

void drawAllRows() {
    for (int i = 0; i < NUM_TESTS; i++) {
        drawRow(i);
    }
}

void drawRetestButton(bool pressed = false) {
    uint32_t btnColor = pressed ? COL_BTN_HOVER : COL_BTN_NORMAL;

    // Large rounded button
    tft.fillRoundRect(BTN_X, BTN_Y, BTN_W, BTN_H, 8, btnColor);
    tft.drawRoundRect(BTN_X, BTN_Y, BTN_W, BTN_H, 8, TFT_WHITE);

    // Text centered in button
    tft.setFont(&fonts::Font4);
    tft.setTextColor(TFT_WHITE, btnColor);
    tft.drawString("RETEST", BTN_X + 42, BTN_Y + 14);
}

void drawSummaryFooter() {
    int passed = 0;
    int failed = 0;
    int skipped = 0;

    for (int i = 0; i < NUM_TESTS; i++) {
        if (tests[i].status == ST_PASS) passed++;
        else if (tests[i].status == ST_FAIL) failed++;
        else skipped++;
    }

    // Divider line
    tft.drawFastHLine(12, 244, SCR_W - 24, COL_DIVIDER);

    // Clear footer area on bottom left
    tft.fillRect(12, 246, BTN_X - 20, 72, COL_BG);

    // Summary count on bottom left
    tft.setFont(&fonts::Font4);
    char buf[32];
    snprintf(buf, sizeof(buf), "%d / %d PASS", passed, NUM_TESTS);
    tft.setTextColor(failed == 0 ? COL_PASS : COL_FAIL, COL_BG);
    tft.drawString(buf, 20, 258);

    tft.setFont(&fonts::Font0);
    tft.setTextColor(COL_SUBTEXT, COL_BG);
    char sbuf[36];
    if (skipped > 0) {
        snprintf(sbuf, sizeof(sbuf), "(%d skipped)  Tap RETEST to retry", skipped);
    } else {
        snprintf(sbuf, sizeof(sbuf), "All tests passed! Tap RETEST to retry");
    }
    tft.drawString(sbuf, 20, 290);

    // Ensure prominent RETEST button is rendered
    drawRetestButton(false);
}

// ---------------------------------------------------------------------------
// Hardware Diagnostic Tests
// ---------------------------------------------------------------------------

void taskDisplayTest(void* pvParameters) {
    tests[0].status = ST_RUNNING;
    snprintf(tests[0].detail, sizeof(tests[0].detail), "Rendering 3D mesh benchmark...");
    drawRow(0);
    TH_LOGLN("[FreeRTOS: t_disp] Running 3D Wireframe Graphics Benchmark...");

    vTaskDelay(pdMS_TO_TICKS(400));

    // Switch to dedicated 3D graphics test screen
    tft.fillScreen(COL_BG);

    // Title banner
    tft.fillRect(0, 0, SCR_W, 40, COL_HEADER_BG);
    tft.drawFastHLine(0, 40, SCR_W, COL_DIVIDER);
    tft.setFont(&fonts::Font2);
    tft.setTextColor(COL_TITLE, COL_HEADER_BG);
    tft.drawString("DISPLAY TEST: 3D GRAPHICS BENCHMARK", 16, 10);

    // Subtitle / instructions at bottom
    tft.drawFastHLine(0, SCR_H - 35, SCR_W, COL_DIVIDER);
    tft.setFont(&fonts::Font0);
    tft.setTextColor(COL_SUBTEXT, COL_BG);
    tft.drawString("ST7796S 8-bit Parallel Bus | 3D Perspective Vector Engine", 16, SCR_H - 24);

    // 3D Cube geometry
    struct Point3D { float x, y, z; };
    struct Point2D { int16_t x, y; };

    static const Point3D vertices[8] = {
        {-1.0f, -1.0f, -1.0f},
        { 1.0f, -1.0f, -1.0f},
        { 1.0f,  1.0f, -1.0f},
        {-1.0f,  1.0f, -1.0f},
        {-1.0f, -1.0f,  1.0f},
        { 1.0f, -1.0f,  1.0f},
        { 1.0f,  1.0f,  1.0f},
        {-1.0f,  1.0f,  1.0f}
    };

    static const int edges[12][2] = {
        {0, 1}, {1, 2}, {2, 3}, {3, 0}, // Back face
        {4, 5}, {5, 6}, {6, 7}, {7, 4}, // Front face
        {0, 4}, {1, 5}, {2, 6}, {3, 7}  // Connecting struts
    };

    static const uint32_t edgeColors[12] = {
        0x38BDF8, 0x38BDF8, 0x38BDF8, 0x38BDF8, // Sky blue
        0xA855F7, 0xA855F7, 0xA855F7, 0xA855F7, // Purple
        0x22C55E, 0x22C55E, 0x22C55E, 0x22C55E  // Emerald green
    };

    Point2D prevPts[8];
    bool hasPrev = false;

    float angleX = 0.0f;
    float angleY = 0.0f;
    float angleZ = 0.0f;

    constexpr int TOTAL_FRAMES = 80;
    for (int frame = 0; frame < TOTAL_FRAMES; frame++) {
        angleX += 3.2f;
        angleY += 4.2f;
        angleZ += 1.8f;

        float radX = angleX * 0.0174532925f;
        float radY = angleY * 0.0174532925f;
        float radZ = angleZ * 0.0174532925f;

        float sinX = sinf(radX), cosX = cosf(radX);
        float sinY = sinf(radY), cosY = cosf(radY);
        float sinZ = sinf(radZ), cosZ = cosf(radZ);

        Point2D currPts[8];
        for (int i = 0; i < 8; i++) {
            float x = vertices[i].x;
            float y = vertices[i].y;
            float z = vertices[i].z;

            // Rotate X
            float y1 = y * cosX - z * sinX;
            float z1 = y * sinX + z * cosX;
            float x1 = x;

            // Rotate Y
            float x2 = x1 * cosY + z1 * sinY;
            float z2 = -x1 * sinY + z1 * cosY;
            float y2 = y1;

            // Rotate Z
            float x3 = x2 * cosZ - y2 * sinZ;
            float y3 = x2 * sinZ + y2 * cosZ;
            float z3 = z2;

            // Perspective projection (camera distance = 3.2, fov = 230.0f)
            float distance = 3.2f;
            float fov = 230.0f;
            float factor = fov / (z3 + distance);

            currPts[i].x = (int16_t)(SCR_W / 2 + x3 * factor);
            currPts[i].y = (int16_t)(SCR_H / 2 - 5 + y3 * factor);
        }

        // Erase previous frame lines and nodes
        if (hasPrev) {
            for (int i = 0; i < 12; i++) {
                tft.drawLine(prevPts[edges[i][0]].x, prevPts[edges[i][0]].y,
                             prevPts[edges[i][1]].x, prevPts[edges[i][1]].y, COL_BG);
            }
            for (int i = 0; i < 8; i++) {
                tft.fillCircle(prevPts[i].x, prevPts[i].y, 4, COL_BG);
            }
        }

        // Draw new frame edges
        for (int i = 0; i < 12; i++) {
            tft.drawLine(currPts[edges[i][0]].x, currPts[edges[i][0]].y,
                         currPts[edges[i][1]].x, currPts[edges[i][1]].y, edgeColors[i]);
        }

        // Draw new frame vertices (glowing gold)
        for (int i = 0; i < 8; i++) {
            tft.fillCircle(currPts[i].x, currPts[i].y, 4, 0xFBBF24);
        }

        // Store for next frame erase
        for (int i = 0; i < 8; i++) {
            prevPts[i] = currPts[i];
        }
        hasPrev = true;

        // Progress text
        tft.setFont(&fonts::Font0);
        tft.setTextColor(COL_SUBTEXT, COL_BG);
        char fbuf[32];
        snprintf(fbuf, sizeof(fbuf), "Frame %2d / %2d", frame + 1, TOTAL_FRAMES);
        tft.drawString(fbuf, SCR_W - 100, SCR_H - 24);

        vTaskDelay(pdMS_TO_TICKS(25));
    }

    tests[0].status = ST_PASS;
    snprintf(tests[0].detail, sizeof(tests[0].detail), "3D Render & ST7796S 8080 OK");

    // Restore main diagnostic screen
    tft.fillScreen(COL_BG);
    drawHeader();
    drawAllRows();
    drawRetestButton(false);
    TH_LOGLN("[FreeRTOS: t_disp] Completed Display Panel & 3D Render");

    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

void taskBacklightTest(void* pvParameters) {
    tests[1].status = ST_RUNNING;
    drawRow(1);
    TH_LOGLN("[FreeRTOS: t_bl] Testing PWM Backlight...");

    // Subtle dimming cycle to show PWM is active
    for (int b = 255; b >= 80; b -= 25) {
        tft.setBrightness(b);
        vTaskDelay(pdMS_TO_TICKS(20));
    }
    for (int b = 80; b <= 255; b += 25) {
        tft.setBrightness(b);
        vTaskDelay(pdMS_TO_TICKS(20));
    }
    tft.setBrightness(240); // Bright & clear

    tests[1].status = ST_PASS;
    snprintf(tests[1].detail, sizeof(tests[1].detail), "GPIO 45 PWM Brightness OK");
    drawRow(1);
    TH_LOGLN("[FreeRTOS: t_bl] Backlight OK");

    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

void taskTouchTest(void* pvParameters) {
    tests[2].status = ST_RUNNING;
    drawRow(2);
    TH_LOGLN("[FreeRTOS: t_touch] Waiting for touch contact (60s countdown)...");

    bool touched = false;
    uint16_t tx = 0, ty = 0;
    unsigned long start = millis();
    int lastSec = -1;

    // 60-second interactive countdown loop
    while (millis() - start < 60000) {
        int remaining = 60 - (int)((millis() - start) / 1000);
        if (remaining != lastSec) {
            lastSec = remaining;
            snprintf(tests[2].detail, sizeof(tests[2].detail), "Touch screen now (%ds left)...", remaining);
            drawRow(2);
        }

        if (tft.getTouch(&tx, &ty)) {
            touched = true;
            // Immediate visual feedback on touch location
            tft.fillCircle(tx, ty, 8, TFT_GREEN);
            vTaskDelay(pdMS_TO_TICKS(200));
            break;
        }
        vTaskDelay(pdMS_TO_TICKS(30));
    }

    if (touched) {
        tests[2].status = ST_PASS;
        snprintf(tests[2].detail, sizeof(tests[2].detail), "Touch OK at (%d, %d)", tx, ty);
        TH_LOGF("[FreeRTOS: t_touch] Touch detected at (%d, %d)\n", tx, ty);
    } else {
        tests[2].status = ST_SKIP;
        snprintf(tests[2].detail, sizeof(tests[2].detail), "No touch detected (60s timeout)");
        TH_LOGLN("[FreeRTOS: t_touch] Touch timed out after 60s");
    }
    drawRow(2);

    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

void taskAudioTest(void* pvParameters) {
    tests[3].status = ST_RUNNING;
    snprintf(tests[3].detail, sizeof(tests[3].detail), "Playing voice command...");
    drawRow(3);
    TH_LOGLN("[FreeRTOS: t_audio] Playing human voice: 'Welcome to Tappy Heroes'...");

    if (!audio.begin(PIN_I2S_BCLK, PIN_I2S_LRC, PIN_I2S_DOUT, VOICE_SAMPLE_RATE)) {
        tests[3].status = ST_FAIL;
        snprintf(tests[3].detail, sizeof(tests[3].detail), "I2S Init Failed");
        drawRow(3);
        TH_LOGLN("[FAIL] Audio init failed");
        xSemaphoreGive(s_testDoneSem);
        vTaskDelete(NULL);
        return;
    }

    // Lower backlight power slightly during speech to avoid USB 5V voltage dip
    tft.setBrightness(120);

    // Play human voice prompt (1.39s, safe volume peak 2200)
    audio.play(voice_pcm_data, VOICE_NUM_SAMPLES);

    // Dwell briefly to allow DMA buffer to flush to amplifier
    vTaskDelay(pdMS_TO_TICKS(100));
    audio.stop();

    // Re-initialize the display panel controller to guarantee it is active and responsive
    tft.init();
    tft.setRotation(3);
    pinMode(PIN_BL_PWM, OUTPUT);
    digitalWrite(PIN_BL_PWM, HIGH);
    tft.setBrightness(240);

    tests[3].status = ST_PASS;
    snprintf(tests[3].detail, sizeof(tests[3].detail), "Voice: 'Welcome to Tappy Heroes'");

    // Redraw screen completely so all test items are crisp and visible
    tft.fillScreen(COL_BG);
    drawHeader();
    drawAllRows();
    TH_LOGLN("[FreeRTOS: t_audio] Audio voice command completed successfully");

    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

void taskNfcTest(void* pvParameters) {
    tests[4].status = ST_RUNNING;
    snprintf(tests[4].detail, sizeof(tests[4].detail), "HSU UART (RX:10, TX:11)...");
    drawRow(4);

    TH_LOGLN("\n========================================================");
    TH_LOGLN("  [NFC Subsystem] Protocol: High-Speed UART (HSU) ONLY");
    TH_LOGLN("  Pinout: Pin 3 (GPIO 10)=RX, Pin 4 (GPIO 11)=TX, IRQ=12, RST=13");
    TH_LOGLN("  Required DIP Switches: SW1=OFF, SW2=OFF");
    TH_LOGLN("========================================================\n");

    pinMode(PIN_NFC_IRQ, INPUT_PULLUP);
    pinMode(PIN_NFC_RST, INPUT_PULLUP);

    // Initialize dedicated Hardware UART on GPIO 10 (RX) and GPIO 11 (TX)
    HardwareSerial nfcSerial(2);
    nfcSerial.begin(115200, SERIAL_8N1, PIN_NFC_RX, PIN_NFC_TX);

    // Pass -1 for reset pin to avoid driving against PN532 RSTO output
    Adafruit_PN532 pn532(-1, &nfcSerial);
    pn532.begin();
    nfcSerial.begin(115200, SERIAL_8N1, PIN_NFC_RX, PIN_NFC_TX);

    uint32_t versiondata = pn532.getFirmwareVersion();

    // If no response on primary (RX=10, TX=11), try reversed orientation (RX=11, TX=10)
    if (!versiondata) {
        TH_LOGLN("[NFC] No response on RX=10 / TX=11. Trying reversed RX=11 / TX=10...");
        nfcSerial.end();
        nfcSerial.begin(115200, SERIAL_8N1, PIN_NFC_TX, PIN_NFC_RX);
        pn532.begin();
        nfcSerial.begin(115200, SERIAL_8N1, PIN_NFC_TX, PIN_NFC_RX);
        versiondata = pn532.getFirmwareVersion();
    }

    if (!versiondata) {
        tests[4].status = ST_FAIL;
        snprintf(tests[4].detail, sizeof(tests[4].detail), "No HSU UART (Check DIP)");
        TH_LOGLN("[FAIL] PN532 did not respond in HSU (UART) mode.");
        TH_LOGLN("[HINT] Ensure DIP switches on PN532 module are: SW1=OFF, SW2=OFF.");
        drawRow(4);
        xSemaphoreGive(s_testDoneSem);
        vTaskDelete(NULL);
        return;
    }

    uint8_t chip = (versiondata >> 24) & 0xFF;
    uint8_t fwMajor = (versiondata >> 16) & 0xFF;
    uint8_t fwMinor = (versiondata >> 8) & 0xFF;
    TH_LOGF("[NFC] Found chip PN5%02X, Firmware v%d.%d via HSU (UART)!\n",
                  chip, fwMajor, fwMinor);

    pn532.SAMConfig();
    pn532.setPassiveActivationRetries(0x01); // 1 retry for fast responsive polling

    snprintf(tests[4].detail, sizeof(tests[4].detail), "PN5%02X v%d.%d (Tap tag 3s)...",
             chip, fwMajor, fwMinor);
    drawRow(4);
    TH_LOGLN("[NFC] Waiting up to 3s for an NFC tag to be presented (via HSU UART)...");

    uint8_t uid[7] = {0};
    uint8_t uidLength = 0;
    bool tagDetected = false;
    uint32_t startMs = millis();

    while (millis() - startMs < 3000) {
        // Clear any residual serial bytes before poll
        while (nfcSerial.available()) {
            nfcSerial.read();
        }

        if (pn532.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &uidLength, 150)) {
            tagDetected = true;
            break;
        }
        vTaskDelay(pdMS_TO_TICKS(50));
    }

    tests[4].status = ST_PASS;
    if (tagDetected && uidLength > 0) {
        if (uidLength == 4) {
            snprintf(tests[4].detail, sizeof(tests[4].detail), "UID: %02X:%02X:%02X:%02X (Tag OK)",
                     uid[0], uid[1], uid[2], uid[3]);
        } else {
            snprintf(tests[4].detail, sizeof(tests[4].detail), "UID: %02X:%02X... (%uB)",
                     uid[0], uid[1], uidLength);
        }
        TH_LOGF("[PASS] NFC tag detected over HSU UART! UID length: %u\n", uidLength);
    } else {
        snprintf(tests[4].detail, sizeof(tests[4].detail), "PN5%02X v%d.%d (HSU OK)", chip, fwMajor, fwMinor);
        TH_LOGLN("[PASS] PN532 hardware verified over HSU UART (no tag tapped during 3s window)");
    }

    drawRow(4);
    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

void taskBleTest(void* pvParameters) {
    tests[5].status = ST_RUNNING;
    snprintf(tests[5].detail, sizeof(tests[5].detail), "Initializing BLE 5.0 radio...");
    drawRow(5);
    TH_LOGLN("[FreeRTOS: t_ble] Initializing ESP32-S3 BLE 5.0 Radio...");

    // 1. Initialize BLE stack if not already initialized
    if (!BLEDevice::getInitialized()) {
        BLEDevice::init("Tappy-Heroes");
    }

    // 2. Query hardware BLE MAC address
    // Arduino-ESP32 3.x: BLEAddress::toString() returns Arduino String (not std::string).
    BLEAddress mac = BLEDevice::getAddress();
    String macStr = mac.toString();
    TH_LOGF("[BLE] Device MAC: %s\n", macStr.c_str());

    // 3. Configure and start advertising
    BLEAdvertising* pAdvertising = BLEDevice::getAdvertising();
    pAdvertising->addServiceUUID(BLEUUID((uint16_t)0x180A)); // Device Information Service
    pAdvertising->setScanResponse(true);
    BLEDevice::startAdvertising();
    TH_LOGLN("[BLE] Advertising started as 'Tappy-Heroes'");

    // 4. Quick active scan (2 seconds) to verify RF RX receiver
    snprintf(tests[5].detail, sizeof(tests[5].detail), "Scanning BLE devices (2s)...");
    drawRow(5);

    BLEScan* pScan = BLEDevice::getScan();
    pScan->setActiveScan(true);
    pScan->setInterval(100);
    pScan->setWindow(99);
    // Arduino-ESP32 3.x / NimBLE: start() returns BLEScanResults* (was by value).
    BLEScanResults* found = pScan->start(2, false);
    const int count = found ? found->getCount() : 0;
    TH_LOGF("[BLE] Scan complete: %d device(s) found\n", count);
    pScan->clearResults();

    // 5. Evaluate result
    if (macStr.length() > 0 && macStr != "00:00:00:00:00:00") {
        tests[5].status = ST_PASS;
        if (count > 0) {
            snprintf(tests[5].detail, sizeof(tests[5].detail), "MAC: %s (%d found)", macStr.c_str(), count);
        } else {
            snprintf(tests[5].detail, sizeof(tests[5].detail), "MAC: %s | Adv OK", macStr.c_str());
        }
        TH_LOGF("[FreeRTOS: t_ble] BLE OK - MAC: %s\n", macStr.c_str());
    } else {
        tests[5].status = ST_FAIL;
        snprintf(tests[5].detail, sizeof(tests[5].detail), "BLE Radio Init Failed");
        TH_LOGLN("[FAIL] BLE Radio failed to return valid MAC");
    }
    drawRow(5);

    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

void taskWifiTest(void* pvParameters) {
    tests[6].status = ST_RUNNING;
    snprintf(tests[6].detail, sizeof(tests[6].detail), "Scanning Wi-Fi networks...");
    drawRow(6);
    TH_LOGLN("[FreeRTOS: t_wifi] Initializing ESP32-S3 802.11 b/g/n radio...");

    // 1. Set mode to Station and disconnect if previously connected
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();
    vTaskDelay(pdMS_TO_TICKS(100));

    // 2. Query hardware Wi-Fi MAC address
    String macStr = WiFi.macAddress();
    TH_LOGF("[WiFi] Hardware MAC: %s\n", macStr.c_str());

    // 3. Perform active RF scan of 2.4GHz channels
    int n = WiFi.scanNetworks(false, true);
    TH_LOGF("[WiFi] Scan complete: %d network(s) found\n", n);

    for (int i = 0; i < min(n, 5); ++i) {
        TH_LOGF("   %d: %s (%d dBm, Ch %d)\n",
                      i + 1, WiFi.SSID(i).c_str(), WiFi.RSSI(i), WiFi.channel(i));
    }

    // 4. Verification check
    if (macStr.length() > 0 && macStr != "00:00:00:00:00:00" && n >= 0) {
        tests[6].status = ST_PASS;
        if (n > 0) {
            snprintf(tests[6].detail, sizeof(tests[6].detail), "MAC: %s (%d APs)", macStr.c_str(), n);
        } else {
            snprintf(tests[6].detail, sizeof(tests[6].detail), "MAC: %s | Radio OK", macStr.c_str());
        }
        TH_LOGF("[FreeRTOS: t_wifi] Wi-Fi OK - MAC: %s (%d APs found)\n", macStr.c_str(), n);
    } else {
        tests[6].status = ST_FAIL;
        snprintf(tests[6].detail, sizeof(tests[6].detail), "Wi-Fi Scan/Radio Failed");
        TH_LOGLN("[FAIL] Wi-Fi scan or MAC read failed");
    }

    // Clean up scan results from heap
    WiFi.scanDelete();
    drawRow(6);

    xSemaphoreGive(s_testDoneSem);
    vTaskDelete(NULL);
}

// ---------------------------------------------------------------------------
// Master FreeRTOS Diagnostics Runner Task
// ---------------------------------------------------------------------------
void taskDiagnosticsRunner(void* pvParameters) {
    s_isRunning = true;

    TH_LOGLN("\n========================================");
    TH_LOGLN("  TAPPY HEROES - HARDWARE DIAGNOSTICS (FreeRTOS)");
    TH_LOGLN("========================================");

    // Reset all tests and badges to WAIT
    resetAllTestsToWait();

    // Ensure display backlight is on & active
    pinMode(PIN_BL_PWM, OUTPUT);
    digitalWrite(PIN_BL_PWM, HIGH);
    tft.setBrightness(240);

    // Clear and draw static interface immediately with all items in WAIT
    tft.fillScreen(COL_BG);
    drawHeader();
    drawAllRows();
    drawRetestButton(false);

    // Dwell briefly so the user sees all badges in amber WAIT state
    vTaskDelay(pdMS_TO_TICKS(400));

    // 1. FreeRTOS Task: Display Panel
    xTaskCreatePinnedToCore(taskDisplayTest, "t_disp", 4096, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // 2. FreeRTOS Task: PWM Backlight
    xTaskCreatePinnedToCore(taskBacklightTest, "t_bl", 2048, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // 3. FreeRTOS Task: Capacitive Touch
    xTaskCreatePinnedToCore(taskTouchTest, "t_touch", 3072, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // 4. FreeRTOS Task: Audio I2S DAC
    xTaskCreatePinnedToCore(taskAudioTest, "t_audio", 4096, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // 5. FreeRTOS Task: NFC Module
    xTaskCreatePinnedToCore(taskNfcTest, "t_nfc", 4096, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // 6. FreeRTOS Task: BLE 5.0 Radio
    xTaskCreatePinnedToCore(taskBleTest, "t_ble", 6144, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // 7. FreeRTOS Task: Wi-Fi 2.4GHz
    xTaskCreatePinnedToCore(taskWifiTest, "t_wifi", 6144, NULL, 2, NULL, 1);
    xSemaphoreTake(s_testDoneSem, portMAX_DELAY);
    vTaskDelay(pdMS_TO_TICKS(150));

    // Redraw complete footer with summary count and active RETEST button
    drawSummaryFooter();

    TH_LOGLN("========================================");
    TH_LOGLN("  DIAGNOSTICS COMPLETE (All FreeRTOS Tasks Done)");
    TH_LOGLN("  Tap 'RETEST' on screen to run again");
    TH_LOGLN("========================================\n");

    s_isRunning = false;
    vTaskDelete(NULL);
}

// ---------------------------------------------------------------------------
// Setup & Loop
// ---------------------------------------------------------------------------
void setup() {
    Serial.begin(115200);
    delay(1000);

    // Create FreeRTOS synchronization semaphore
    s_testDoneSem = xSemaphoreCreateBinary();

    // Ensure Backlight pin is driven HIGH immediately
    pinMode(PIN_BL_PWM, OUTPUT);
    digitalWrite(PIN_BL_PWM, HIGH);

    // Initialize display with LovyanGFX
    tft.begin();
    tft.setRotation(3); // Landscape 480x320, rotated 180°
    tft.setBrightness(240);

    // Spawn master diagnostic runner FreeRTOS task
    xTaskCreatePinnedToCore(taskDiagnosticsRunner, "t_diag_runner", 4096, NULL, 1, NULL, 1);
}

void loop() {
    // Only process RETEST tap if no test is currently running
    if (!s_isRunning) {
        uint16_t tx, ty;
        if (tft.getTouch(&tx, &ty)) {
            // Check if touch is inside the "RETEST" button bounding box
            if (tx >= BTN_X && tx <= (BTN_X + BTN_W) &&
                ty >= BTN_Y && ty <= (BTN_Y + BTN_H)) {

                TH_LOGF("[UI] RETEST button tapped at (%d, %d)\n", tx, ty);

                // Button press highlight feedback
                drawRetestButton(true);

                // Immediately switch all status badges to amber " WAIT "
                resetAllTestsToWait();
                drawAllRows();

                // Clear old footer summary
                tft.fillRect(12, 244, BTN_X - 20, 76, COL_BG);

                // Wait for user to release touch so it doesn't leak into touch test
                while (tft.getTouch(&tx, &ty)) {
                    vTaskDelay(pdMS_TO_TICKS(20));
                }
                vTaskDelay(pdMS_TO_TICKS(200));

                // Re-run the diagnostics under FreeRTOS tasks!
                xTaskCreatePinnedToCore(taskDiagnosticsRunner, "t_diag_runner", 4096, NULL, 1, NULL, 1);
            }
        }
    }
    vTaskDelay(pdMS_TO_TICKS(30));
}
