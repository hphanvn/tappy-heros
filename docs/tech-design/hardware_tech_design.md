# Tappy Heroes: Hardware Technical Design & Prototype Architecture

| Document Metadata | Specification |
| :--- | :--- |
| **Document Version** | 1.0.0 (RFC / Master Technical Design) |
| **Status** | Approved for Prototype Implementation |
| **Target Prototype Platform** | WT32-SC01 Plus (ESP32-S3-WROOM-1-N16R8) |
| **Architectural Pattern** | Hexagonal Architecture (Ports & Adapters) / Clean Architecture |
| **Frameworks** | FreeRTOS (Dual-Core SMP), LovyanGFX, LVGL v8, C++17 |
| **Enterprise Upgrade Path** | AWS IoT Core / Zephyr RTOS / Secure Element (ATECC608B) |
| **LLM Reusability** | Fully Decoupled Interfaces (Claude 3.5/3.7 & OpenAI o1/GPT-4o Ready) |

---

## 1. Executive Summary & Core Architectural Tenets

This document specifies the technical design of the **Tappy Heroes Hardware Hub**, translating the business and operational strategy defined in [`docs/business-plan/bplan.md`](../business-plan/bplan.md) into an enterprise-grade embedded systems blueprint.

> **2026-11 note:** Nest Egg / `PrintableCapsule` domain below is **retired**. Live kid reward = Pet Companion ([`pet-companion-gameplay.md`](./pet-companion-gameplay.md)). Prefer that doc + [`hub-kid-ux.md`](./hub-kid-ux.md) for Collection / standby.

```
+-------------------------------------------------------------------------------+
|                       HERO'S FORGE ARCHITECTURAL PILLARS                      |
+-------------------------------------------------------------------------------+
| 1. Physical-Digital Content Decoupling                                        |
|    - Hub = Real-world tactile trigger & instant dopamine feedback loop        |
|    - Mobile App = High-definition educational video curriculum & marketplace  |
|                                                                               |
| 2. Universal LLM Reusability (Clean / Hexagonal Architecture)                 |
|    - Pure C++ domain logic isolated from FreeRTOS, ESP32, and Arduino headers |
|    - Any module can be fed to Claude or OpenAI for independent refactoring    |
|                                                                               |
| 3. Zero-Trust Offline-First Reliability                                       |
|    - Immediate optimistic UI updates with zero cloud latency blocking         |
|    - Estimate-duration countdown on quest Executing (tap once; timeout → undone). Quest NFC stays one-shot (`cooldownSeconds=0`). Legacy habit cooldown anti-cheat still applies on `publishCloud` completions with `cooldownSeconds > 0`. Due quests auto-wake Doing (`m_alarmWakeActive`); NFC still completes. |
|                                                                               |
| 4. Seamless Big-Tech (Mag 7) Scalability Path                                 |
|    - Modular HAL enables 150-unit pilot to scale to 10M+ units via simple     |
|      board-support-package (BSP) swaps without rewriting core game logic       |
+-------------------------------------------------------------------------------+
```

> [!IMPORTANT]
> ### Current Implementation Status (v1.0 Single-Household Pilot)
> This document describes the long-term hardware architecture target. The firmware actually running today (post `kiddoji.com` production deploy, 2026-09) is a smaller v1.0 pilot for one household. Key differences from the prose below:
> - **SoftAP captive portal Wi-Fi provisioning is implemented** (`WifiProvisioningPortal`, `DNSServer` + `WebServer`, broadcasts `Kiddoji-Setup-XXXX`), started automatically on boot when no Wi-Fi is stored — see §3.4 below. MQTT broker URI/credentials still require **USB Serial CLI** (`MQTT <uri>`, `MQTTAUTH <user> <pass>`, `HOUSEHOLD <id>`, `STATUS`), persisted to NVS via `NvsStorageAdapter`. No BLE provisioning exists.
> - **MQTT broker is EMQX Cloud Serverless** (free tier, single shared broker) with username/password authentication over TLS — not X.509 client certificates. TLS server verification uses a **pinned CA certificate** (`TAPPYHEROES_EMQX_CA_CERT` in [Esp32MqttCloudAdapter.cpp](../../src/Esp32MqttCloudAdapter.cpp)); the Arduino/ESP-IDF bundled Mozilla CA store (`arduino_esp_crt_bundle_attach`) failed to initialize on-device and was replaced with this pinned cert.
> - **Household ID is hardcoded to `"hh-1"`** — no multi-tenant provisioning backend exists.
> - **OTA firmware is served from Cloudflare R2** (`cdn.kiddoji.com`, bucket `tappyheroes-ota`), deployed via [scripts/ota/deploy_ota.sh](../../scripts/ota/deploy_ota.sh) and triggered on-device via the serial `OTA <manifest_url>` command. The dual-slot A/B rollback mechanics described in this doc are accurate and implemented.

---

## 2. Hexagonal System Architecture (Ports & Adapters)

To guarantee that the firmware can be fine-tuned or redesigned with any frontier LLM (Claude, OpenAI, Gemini) and ported across silicon vendors without rewriting domain logic, the software strictly follows **Hexagonal Architecture (Ports and Adapters)**.

```mermaid
graph TD
    subgraph Infrastructure_Adapters [Infrastructure Layer: Hardware & Network Adapters]
        NFC_Drv[PN532 HSU UART Driver]
        Audio_Drv[I2S DMA Audio Driver]
        Display_Drv[LVGL / LovyanGFX Driver]
        Storage_Drv[NVS / LittleFS Driver]
        Cloud_Drv[MQTTS / Wi-Fi Transport]
    end

    subgraph Hardware_Abstraction_Layer [Ports: Abstract C++ Interfaces]
        INfcReader[INfcReader]
        IAudioEngine[IAudioEngine]
        IDisplayEngine[IDisplayEngine]
        IStorageService[IStorageService]
        ICloudTransport[ICloudTransport]
    end

    subgraph Application_Layer [Application Orchestration]
        AppOrchestrator[TappyHeroesApp Coordinator]
        EventBus[Thread-Safe Event Dispatcher]
    end

    subgraph Domain_Layer [Pure Domain Logic - Zero Hardware Dependencies]
        ChoreEngine[Chore & Habit State Machine]
        HeroEntity[Hero Profile & Cosmetics]
        AntiCheat[Local Cooldown & Debounce Engine]
        Ledger[Point & Achievement Ledger]
    end

    NFC_Drv -->|Implements| INfcReader
    Audio_Drv -->|Implements| IAudioEngine
    Display_Drv -->|Implements| IDisplayEngine
    Storage_Drv -->|Implements| IStorageService
    Cloud_Drv -->|Implements| ICloudTransport

    AppOrchestrator -->|Calls| INfcReader
    AppOrchestrator -->|Calls| IAudioEngine
    AppOrchestrator -->|Calls| IDisplayEngine
    AppOrchestrator -->|Calls| IStorageService
    AppOrchestrator -->|Calls| ICloudTransport

    AppOrchestrator -->|Coordinates| EventBus
    AppOrchestrator -->|Executes| ChoreEngine
    AppOrchestrator -->|Updates| HeroEntity
    AppOrchestrator -->|Enforces| AntiCheat
    AppOrchestrator -->|Writes| Ledger
```

### 2.1 Pure Domain Layer (Standard C++17)

The Domain layer has **zero dependencies** on ESP-IDF, Arduino, FreeRTOS, or external hardware headers. It can be compiled and unit-tested natively on macOS, Linux, or Windows x86.

#### Domain Data Structures & Contracts (`include/domain/`)

```cpp
// include/domain/HeroEntities.h
#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace tappyheroes::domain {

enum class HabitCategory : uint8_t {
    HYGIENE = 0,     // Teeth brushing, hand washing, bathing
    NUTRITION = 1,   // Water intake, vegetable consumption
    RESPONSIBILITY = 2, // Bed making, toy cleanup, pet care
    ACADEMIC = 3,    // Reading, homework, instrument practice
    CUSTOM = 4
};

enum class TaskStatus : uint8_t {
    PENDING = 0,
    COMPLETED_LOCAL = 1,
    AUDIT_PENDING = 2,
    APPROVED_FINAL = 3,
    REVOKED = 4
};

struct HabitDefinition {
    uint16_t habitId;
    HabitCategory category;
    char name[32];
    uint16_t basePoints;
    uint32_t cooldownSeconds; // Hardware-level anti-cheat lockout (e.g. 43200s for 12h)
};

struct CompletedTaskRecord {
    uint32_t recordId;
    uint16_t habitId;
    uint32_t completionEpoch;
    uint16_t earnedPoints;
    TaskStatus status;
    uint8_t syncedWithCloud;
};

struct HeroProfile {
    uint16_t heroId;
    char name[32];
    uint8_t level;
    uint32_t currentXp;
    uint32_t totalPoints;
    uint16_t activeCostumeId;
    uint8_t unlockedBadgeCount;
    bool isValid;
};

} // namespace tappyheroes::domain
```

#### Anti-Cheat Cooldown Engine (`include/domain/AntiCheatEngine.h`)

```cpp
#pragma once
#include "HeroEntities.h"
#include <cstdint>

namespace tappyheroes::domain {

class AntiCheatEngine {
public:
    static constexpr size_t MAX_TRACKED_HABITS = 32;

    struct CooldownEntry {
        uint16_t habitId;
        uint32_t lastCompletionEpoch;
    };

    bool isActionAllowed(uint16_t habitId, uint32_t currentEpoch, uint32_t requiredCooldownSec) const {
        for (size_t i = 0; i < m_count; ++i) {
            if (m_entries[i].habitId == habitId) {
                if ((currentEpoch - m_entries[i].lastCompletionEpoch) < requiredCooldownSec) {
                    return false; // Action blocked by local hardware cooldown
                }
                return true;
            }
        }
        return true; // No prior completion recorded
    }

    void recordAction(uint16_t habitId, uint32_t currentEpoch) {
        for (size_t i = 0; i < m_count; ++i) {
            if (m_entries[i].habitId == habitId) {
                m_entries[i].lastCompletionEpoch = currentEpoch;
                return;
            }
        }
        if (m_count < MAX_TRACKED_HABITS) {
            m_entries[m_count++] = {habitId, currentEpoch};
        }
    }

private:
    CooldownEntry m_entries[MAX_TRACKED_HABITS];
    size_t m_count = 0;
};

} // namespace tappyheroes::domain
```

---

### 2.2 Hardware Abstraction Layer (HAL Interfaces)

Every hardware driver implements an abstract interface contract located under `include/hal/`. This allows Claude, OpenAI, or human engineers to write mock drivers for CI testing or write drop-in replacements for new microcontrollers.

#### NFC Interface (`include/hal/INfcReader.h`)
```cpp
#pragma once
#include <cstdint>
#include <cstddef>

namespace tappyheroes::hal {

struct NfcTagResult {
    bool detected;
    uint8_t uid[7];
    uint8_t uidLength;
    uint32_t tagType; // e.g. MIFARE_CLASSIC, NTAG215
};

class INfcReader {
public:
    virtual ~INfcReader() = default;
    virtual bool initialize() = 0;
    virtual bool pollTag(NfcTagResult& outResult, uint32_t timeoutMs) = 0;
    virtual bool readPayload(uint8_t blockAddr, uint8_t* outBuffer, size_t bufferSize) = 0;
    virtual bool writePayload(uint8_t blockAddr, const uint8_t* inBuffer, size_t bufferSize) = 0;
    virtual bool isOperational() const = 0;
};

} // namespace tappyheroes::hal
```

#### Audio Engine Interface (`include/hal/IAudioEngine.h`)
```cpp
#pragma once
#include <cstdint>
#include <cstddef>

namespace tappyheroes::hal {

enum class AudioCue : uint8_t {
    CHORE_SUCCESS = 0,
    LEVEL_UP = 1,
    COOLDOWN_REJECT = 2,
    HERO_TAG_SCAN = 3,
    WELCOME = 4
};

class IAudioEngine {
public:
    virtual ~IAudioEngine() = default;
    virtual bool initialize(int bclkPin, int lrcPin, int doutPin, uint32_t sampleRate = 44100) = 0;
    virtual bool playCue(AudioCue cue) = 0;
    virtual bool playPcmBuffer(const int16_t* samples, size_t numBytes) = 0;
    virtual void setVolume(uint8_t volumePercent) = 0; // 0 to 100%
    virtual bool isPlaying() const = 0;
    virtual void stop() = 0;
};

} // namespace tappyheroes::hal
```

#### Display Engine Interface (`include/hal/IDisplayEngine.h`)
```cpp
#pragma once
#include "domain/HeroEntities.h"
#include <cstdint>

namespace tappyheroes::hal {

class IDisplayEngine {
public:
    virtual ~IDisplayEngine() = default;
    virtual bool initialize() = 0;
    virtual void showCelebrationScreen(const char* taskName, uint16_t pointsEarned) = 0;
    virtual void showHeroDashboard(const domain::HeroProfile& hero) = 0;
    virtual void showCooldownNotice(const char* taskName, uint32_t remainingSec) = 0;
    virtual void showWifiSetupQr(const char* blePairingCode) = 0;
    virtual void setBacklightBrightness(uint8_t brightness) = 0; // 0 to 255
    virtual void pollTouch() = 0;
};

} // namespace tappyheroes::hal
```

#### Storage Interface (`include/hal/IStorageService.h`)
```cpp
#pragma once
#include "domain/HeroEntities.h"
#include <cstddef>

namespace tappyheroes::hal {

class IStorageService {
public:
    virtual ~IStorageService() = default;
    virtual bool initialize() = 0;
    virtual bool saveHeroProfile(const domain::HeroProfile& profile) = 0;
    virtual bool loadHeroProfile(domain::HeroProfile& outProfile) = 0;
    virtual bool appendTaskRecord(const domain::CompletedTaskRecord& record) = 0;
    virtual size_t getUnsyncedRecords(domain::CompletedTaskRecord* outArray, size_t maxCount) = 0;
    virtual bool markRecordsSynced(uint32_t upToRecordId) = 0;
};

} // namespace tappyheroes::hal
```

---

## 3. FreeRTOS Dual-Core Concurrency & Execution Model

The ESP32-S3 contains two Xtensa LX7 cores running at 240 MHz. To prevent UI frame drops and avoid race conditions on the shared I2C bus, tasks are assigned strict core affinities, priorities, and synchronization primitives.

```
+---------------------------------------------------------------------------------------+
|                                ESP32-S3 CORE ALLOCATION (pilot as shipped)            |
+-------------------------------------------+-------------------------------------------+
|                  CORE 0                   |                  CORE 1                   |
|     (Background / I/O / Sensing)          |      (Foreground / UI / Drain)            |
+-------------------------------------------+-------------------------------------------+
| mqtt_task  20KB: enqueue MQTT only        | Arduino loop 16KB: drain + LVGL + HTTPS   |
| t_nfc_scan  6KB: enqueue UID only         |   (MQTT/NFC/UI queues before lv_timer)    |
| t_quest_sched 8KB: QuestView / heap       |                                           |
| t_audio     8KB: I2S cue / PCM jobs       |                                           |
+-------------------------------------------+-------------------------------------------+
```

### 3.1 Task Priority & Resource Matrix (implemented pilot)

| Task Name | Function | Core | Priority | Stack (Bytes) | Period / Trigger | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| `mqtt_task` (esp-mqtt) | TLS MQTT client | 0 | (IDF) | **20,480** | broker events | **Enqueue only** on DATA → `MqttInboundQueue` |
| `t_nfc_scan` | PN532 poll | 0 | 2 | **6,144** | ~15 ms poll | **Enqueue UID only** → `NfcInboundQueue` |
| `t_quest_sched` | Due-quest watchdog | 0 | 1 | **8,192** | 1 Hz | Uses `QuestView` / heap — never `ChildProfile[]` on stack |
| `t_audio` | I2S DMA worker | 0 | 2 | **8,192** | cue / PCM jobs | Keep chunk buffers small |
| Arduino `loop` | LVGL + drain queues | 1 | 1 | **16,384** (`ARDUINO_LOOP_STACK_SIZE`) | continuous | MQTT/NFC/UI drain **before** `lv_timer_handler` |

**Courier rule:** Core 0 workers copy small envelopes into FreeRTOS queues. JSON parse, `ChildProfile`, LVGL, and HTTPS WAV download run on Core 1 `loop` / coordinator only.

**Permanent practice (do not regress):**
1. Never put `ChildProfile`, `ChildProfile[N]`, or `DueQuestCandidate[kMaxChildren * kMaxQuests]` on Core 0 / thin-task stacks — use `QuestView`, summaries, or heap.
2. MQTT DATA and NFC poll paths are **courier-only** (copy topic/UID into a queue; return).
3. Prefer heap for ≥1 KB scratch buffers on `loop` (OTA 4 KB, HTTP stream window, dashboard `ChildProfile`).
4. Log `uxTaskGetStackHighWaterMark` periodically; treat &lt; 512 words remaining as a warn floor.
5. Bump `FW_BUILD` banner on every stack-sensitive firmware change so Serial proves the flash.

OTA download uses a **heap** 4 KB stream buffer (not `uint8_t buff[4096]` on the loop stack).
HTTPS voice prompts use a **4 KB heap stream window** (`HttpWavStreamer`) — play PCM as it arrives; never malloc the full WAV.

### 3.1b Stack watermarks
Every long-running task logs `uxTaskGetStackHighWaterMark` about once per minute (`StackWatermark.h`). Warn when remaining &lt; **512 words** (~2 KB).
### 3.2 Thread-Safe Inter-Task Event Bus

Tasks communicate via a unified, thread-safe Event Queue (`s_eventQueue`), eliminating direct cross-task coupling:

```cpp
// include/app/AppEvent.h
#pragma once
#include <cstdint>

namespace tappyheroes::app {

enum class EventType : uint8_t {
    NFC_TAG_DETECTED,
    CHORE_CONFIRMED,
    COOLDOWN_TRIGGERED,
    AUDIO_PLAYBACK_FINISHED,
    WIFI_STATE_CHANGED,
    CLOUD_SYNC_SUCCESS,
    DAILY_AUDIT_REVOKE,
    PROVISIONING_MODE_TRIGGERED,
    NEW_BAND_SCANNED,
    BAND_ASSIGNED
};

struct AppEvent {
    EventType type;
    union {
        struct {
            uint8_t uid[7];
            uint8_t uidLength;
        } nfc;
        struct {
            uint16_t habitId;
            uint16_t earnedPoints;
        } chore;
        struct {
            uint16_t habitId;
            uint32_t remainingSeconds;
        } cooldown;
        struct {
            bool connected;
            int8_t rssi;
        } wifi;
        struct {
            uint8_t uid[7];
            uint8_t uidLength;
            char childId[37];
            char nickname[32];
        } bandSetup;
    } payload;
};

} // namespace tappyheroes::app
```

### 3.3 Hardware Peripheral Bus Isolation

In previous prototypes, sharing an open-drain I2C bus between touch and NFC risked clock-stretching lockups. In Tappy Heroes, the subsystems are **physically and architecturally isolated**:
* **Capacitive Touch (FT6336U):** Operates on dedicated hardware **I2C0** (GPIO 5 & 6) at 400 kHz Fast-Mode.
* **NFC Reader (PN532):** Operates on dedicated **Hardware UART2 (High-Speed UART / HSU)** (GPIO 10=RX, GPIO 11=TX) at 115,200 baud with hardware IRQ on GPIO 12.

Because the PN532 uses a point-to-point push-pull serial interface, **no I2C clock stretching is possible**, no bus hang can affect the display or touch controller, and no inter-peripheral mutex locking is required.

### 3.4 Hardware Onboarding & Provisioning State Machine

The firmware orchestrates first-boot setup, Wi-Fi connectivity, and pairing through an autonomous state machine managed by `TappyHeroesCoordinator`:

```
+---------------------------------------------------------------------------------------+
|                       FIRMWARE ONBOARDING STATE MACHINE                               |
+---------------------------------------------------------------------------------------+
|                                                                                       |
|  +--------------------+   Missing / Bad NVS    +----------------------------------+   |
|  |  POWER-ON BOOT     | ---------------------> |   STATE_PROVISIONING (SoftAP)    |   |
|  +--------------------+                        +----------------------------------+   |
|            | Valid NVS Credentials                              | Credentials Saved   |
|            v                                                    v (NVS Flash)         |
|  +--------------------+                        +----------------------------------+   |
|  | STATE_CONNECTING   |                        | RESTART WIFI (WIFI_MODE_STA)     |   |
|  +--------------------+                        +----------------------------------+   |
|            | Wi-Fi Connected & TLS MQTTS Established            |                     |
|            +----------------------------------------------------+                     |
|            |                                                                          |
|            v                                                                          |
|  +--------------------+   Unclaimed Hub Token  +----------------------------------+   |
|  | STATE_PAIRING_QR   | <--------------------- | Render 3.5" LCD Setup QR Code    |   |
|  +--------------------+                        +----------------------------------+   |
|            | Claim Confirmed via MQTT                                                 |
|            v                                                                          |
|  +--------------------+                        +----------------------------------+   |
|  | STATE_OPERATIONAL  | <--------------------> | HUB-SIDE "TAP-TO-ASSIGN"         |   |
|  | (Chore / Idle Loop)|                        | (PN532 Tag -> MQTT Discovery)    |   |
|  +--------------------+                        +----------------------------------+   |
+---------------------------------------------------------------------------------------+
```

#### 1. SoftAP Captive Portal Architecture (`STATE_PROVISIONING`)

> [!NOTE]
> **Implemented in v1.0** via [WifiProvisioningPortal.h](../../include/adapters/WifiProvisioningPortal.h) (`DNSServer` + Arduino-ESP32's `WebServer`, not `esp_http_server`/`esp_wifi` directly — same outcome, simpler Arduino-framework APIs). Behavior matches the description below with two differences: the AP SSID is `Kiddoji-Setup-<last 2 MAC bytes>` (not the full MAC), and the form posts to `/save` (not `/api/wifi/save`) served by the Hub itself, not a cloud endpoint.

* **Trigger:** Boot sequence checks `nvs_flash`. If Wi-Fi SSID/password is absent, the Hub enters SoftAP provisioning (see [main.cpp](../../src/main.cpp) `setup()` — no stored `wifi_ssid` calls `wifiProvisioning.start()`). A 3-retry-then-fallback policy is not yet implemented; it only triggers on a totally empty NVS.
* **Network Setup:** `WiFi.mode(WIFI_AP_STA)` + `WiFi.softAP(ssid)` with SSID `Kiddoji-Setup-[last 2 MAC bytes]` (open network), default SoftAP IP `192.168.4.1/24`.
* **DNS Redirection (CNA Capture):** `DNSServer` intercepts port 53 and responds to all domain queries with the SoftAP IP. This triggers the Apple Captive Network Assistant (CNA) and Android `CaptivePortalLogin` splash window on most phones (OS-dependent; some phones require manually opening a browser to any address).
* **Portal Server:** Arduino `WebServer` delivers an embedded HTML page:
  - Scans and lists visible 2.4 GHz SSIDs via `WiFi.scanNetworks()` in a `<select>` dropdown.
  - Captures selected SSID and password via `POST /save`.
  - On submit, the credentials are handed to `main.cpp`'s `onProvisioningWifiSubmitted()` callback, which persists them to NVS (`wifi_ssid`/`wifi_pass`, the same keys as the Serial CLI path below), stops the SoftAP/DNS/HTTP servers, and connects via the existing `handleWifiAndCloudConnection()`.

#### 1b. Fallback / Advanced Provisioning: USB Serial CLI
* Serial provisioning remains available as a fallback (e.g. for headless testing, or reconfiguring broker/household settings that the captive portal doesn't expose).
* A parent connects the Hub over USB and, in a serial terminal, runs `WIFI <ssid> <password>`. This calls `handleWifiAndCloudConnection()` and saves both values to NVS (`wifi_ssid`/`wifi_pass`) for automatic reconnect on every subsequent boot.
* `MQTT <broker_uri>` and `MQTTAUTH <username> <password>` configure and persist the broker endpoint and credentials the same way (`mqtt_uri`/`mqtt_user`/`mqtt_pass` NVS keys), and `HOUSEHOLD <id>` sets the active household. `STATUS` prints the current Wi-Fi/MQTT/hero state for debugging.
* See [main.cpp](../../src/main.cpp) `setup()` and the Serial CLI block in `loop()` for the exact implementation.

#### 2. LCD Dynamic QR Code Pairing (`STATE_PAIRING_QR`)
* **Display Engine:** Uses `LovyanGFX` with `qrcode` library to render a high-contrast 240x240 pixel QR code centered on the 3.5" IPS display (`ST7796S` parallel bus).
* **Payload:** `https://app.kiddoji.com/setup?hub_id=HF-HUB-[MAC]&claim_token=[TOKEN]`.
* **Flow:** Scanning the QR with the native smartphone camera launches the Kidoji PWA in Safari/Chrome. The setup route enforces Add-to-Home-Screen (A2HS) installation before claiming the Hub and associating it with the household.

#### 3. Hub-Side Hardware "Tap-to-Assign" Flow
* **Constraint Solved:** Apple WebKit has completely disabled the W3C Web NFC API in iOS Safari. Shifting tag scanning to the physical Hub hardware eliminates mobile browser compatibility issues.
* **Hardware Tag Detection:**
  - Standard unencoded NTAG213/215 wristbands are tapped to the Hub's PN532 HSU module.
  - `t_nfc_scan` captures the factory 7-byte silicon UID via hardware IRQ.
  - `TappyHeroesCoordinator` checks the local `QuestBandRegistry`.
  - If the UID is not registered, the Hub dispatches `new_band_scanned` on `households/{h_id}/hubs/{hub_id}/setup`.
  - The parent assigns the band in the PWA. The cloud transmits `band_assigned` back to the Hub on the setup topic.
  - The Hub persists the mapping in `QuestBandRegistry`, rings a triumphant I2S hero chime (MAX98357A), and shows the child's hero avatar on the screen.

---

## 4. Hardware Interconnect & Pin Mapping (WT32-SC01 Plus)

The prototype utilizes the **WT32-SC01 Plus** development board (ESP32-S3). All physical peripheral pins are assigned below:

```
+------------------------------------------------------------------------------------+
|                         WT32-SC01 PLUS PIN ASSIGNMENTS                             |
+------------------------------------------------------------------------------------+
| Subsystem              | Signal Name    | ESP32-S3 GPIO | Interface / Protocol     |
+------------------------+----------------+---------------+--------------------------+
| ST7796S Parallel LCD   | LCD_D0..D7     | 9,46,3,8,     | 8-bit 8080 Parallel Bus  |
|                        |                | 18,17,16,15   |                          |
|                        | LCD_WR, LCD_RD | 47, -1        | Write Clock (Read = NC)  |
|                        | LCD_RS, LCD_CS | 0, 4          | Register Select, Chip Sel|
|                        | LCD_RST        | 4             | Hardware Reset           |
+------------------------+----------------+---------------+--------------------------+
| Backlight PWM          | LCD_BL         | GPIO 45       | LEDC PWM (5 kHz, 8-bit)  |
+------------------------+----------------+---------------+--------------------------+
| FT6336U Touch          | TOUCH_SDA      | GPIO 6        | Dedicated Touch I2C0 Bus |
|                        | TOUCH_SCL      | GPIO 5        | 400 kHz Fast-Mode        |
|                        | TOUCH_INT      | GPIO 7        | Active-Low Touch Detect  |
+------------------------+----------------+---------------+--------------------------+
| NFC Reader (Ext IO)    | EXT_IO1 (RX)   | GPIO 10       | Dedicated Hardware UART2  |
|                        | EXT_IO2 (TX)   | GPIO 11       | High-Speed UART (HSU)     |
|                        | EXT_IO3 (IRQ)  | GPIO 12       | Active-Low Tag Interrupt  |
|                        | Peripherals:   | PN532 NFC Reader (HSU Mode @ 115,200 baud)|
+------------------------+----------------+---------------+--------------------------+
| Audio DAC / Amp        | I2S_BCLK       | GPIO 36       | Bit Clock                |
| (Built-in Speaker Amp) | I2S_LRC        | GPIO 35       | Word Select / Left-Right |
|                        | I2S_DOUT       | GPIO 37       | Serial Audio Data Out    |
+------------------------+----------------+---------------+--------------------------+
| MicroSD Card           | SD_CS, SD_DI   | GPIO 41, 40   | SPI Bus                  |
|                        | SD_CLK, SD_DO  | GPIO 39, 38   |                          |
+------------------------+----------------+---------------+--------------------------+
```

---

### 4.1 Recommended NFC Reader Pinout (PN532 <-> WT32-SC01 Plus)

The **Extended IO Interface** (`MX1.25-8P` socket on the rear of the WT32-SC01 Plus) connects directly to the **Adafruit PN532** or **PN532 V3 Breakout** using the **High-Speed UART (HSU)** protocol:

#### Pinout Mapping Table

| WT32 Socket Pin | Board Label | ESP32-S3 GPIO | Wire Signal | Target PN532 Pin | Function & Purpose |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **Pin 1** | `+5V` | — | Power (Red) | **VCC** | 5V rail (direct from USB-C) powers PN532 LDO cleanly |
| **Pin 2** | `GND` | — | Ground (Black) | **GND** | System common ground |
| **Pin 3** | `EXT_IO1` | **GPIO 10** | UART RX (Green) | **SDA / TXD** | Serial Data out of PN532 into ESP32 RX |
| **Pin 4** | `EXT_IO2` | **GPIO 11** | UART TX (Yellow) | **SCL / RXD** | Serial Data out of ESP32 into PN532 RX |
| *Pin 5* | `EXT_IO3` | **GPIO 12** | IRQ (Blue) | **IRQ** | Active-low tag interrupt (triggers non-blocking read) |
| *Pin 6* | `EXT_IO4` | **GPIO 13** | RST (White) | **RSTO / RSTPD_N**| Breakouts: RSTO. Production PCB: RSTPD_N |
| *Pin 7* | `EXT_IO5` | GPIO 14 | — | — | Reserved for future expansion (e.g. ambient light) |
| *Pin 8* | `EXT_IO6` | GPIO 21 | — | — | Reserved for future expansion (e.g. WS2812 RGB) |

> [!WARNING]
> **Breakout Module Limitation (RSTO vs RSTPD_N):** On standard commercial PN532 V3 breakout modules, Pin 6 is connected to `RSTO` (Reset *Output* from the PN532), NOT the chip's reset input. Driving this pin LOW from the MCU will *not* reset the module. For mass-production hardware, refer to the [Production NFC Reliability Guide](hardware_nfc_production_guide.md) for P-FET power gating and true `RSTPD_N` (Pin 40) routing.

#### Physical Socket Diagram (Rear of WT32-SC01 Plus)

```
       WT32-SC01 Plus Rear View — 8-Pin MX1.25 Extended IO Socket
 ───────────────────────────────────────────────────────────────────────
   Pin 1     Pin 2     Pin 3     Pin 4     Pin 5     Pin 6   Pin 7 Pin 8
    [▲]       [ ]       [ ]       [ ]       [ ]       [ ]     [ ]   [ ]
     │         │         │         │         │         │
    +5V       GND     EXT_IO1   EXT_IO2   EXT_IO3   EXT_IO4  (Reserved)
                      (GPIO10)  (GPIO11)  (GPIO12)  (GPIO13)
     │         │         │         │         │         │
     ▼         ▼         ▼         ▼         ▼         ▼
    VCC       GND     TXD(SDA)  RXD(SCL)    IRQ      (RST)
  ─────────────────────────────────────────────────────────────
             PN532 NFC Module in HSU (UART) Mode
```

> [!TIP]
> **Pin 1 Locator:** On the PCB silkscreen next to the 8-pin connector, Pin 1 is marked with a small triangle `▲` or a numeral `1`. Wire pins sequentially from Pin 1 (`+5V`) across to Pin 4 (`TXD/RXD`), with Pin 5 (`IRQ`) and Pin 6 (`RST`) connected.

---

### 4.2 Engineering Rationale for HSU (UART) Mode

1. **Zero I2C Clock Stretching or Bus Hangs:**
   The PN532 I2C interface relies on open-drain clock stretching, which can hold SCL at 0V if an RF transaction is interrupted. High-Speed UART uses asynchronous push-pull framing where clock stretching is physically impossible.
2. **Dedicated Bus Isolation (UART2 vs I2C0):**
   The capacitive touch screen (FT6336U) uses hardware I2C0 on GPIO 5 & 6 at 400 kHz. By assigning the PN532 to dedicated hardware UART2 (`HardwareSerial` on GPIO 10 & 11 at 115200 baud), touch polling and NFC RF scanning never conflict.
3. **RF Power Supply Stability:**
   The PN532 RF field emission draws ~100–150 mA current pulses when polling for ISO14443A cards or wristbands. Powering the PN532 from Pin 1 (`+5V`, powered directly from the USB-C rail) avoids voltage sag on the ESP32-S3's internal 3.3V reference regulator.
4. **No Boot / Strapping Pin Conflicts:**
   GPIO 10, 11, 12, and 13 are standard GPIOs completely free from ESP32-S3 strapping pins (GPIO 0, GPIO 45, GPIO 46).
5. **Identical Wiring to I2C:**
   On standard PN532 breakout boards, SDA is physically TXD and SCL is physically RXD. Moving to HSU requires **zero wiring changes**—only the DIP switches are changed.

---

### 4.3 PN532 Module DIP Switch / Jumper Configuration

The PN532 **must** be set to **HSU (High-Speed UART) mode**:

* **Standard Red/Blue Breakout Boards (V3):**
  - Locate the 2-position slide / DIP switches (`CH1` / `CH2` or `1` / `2`):
    - **Switch 1 (`SEL0`):** **OFF (0)**
    - **Switch 2 (`SEL1`):** **OFF (0)**
* **Adafruit PN532 Breakout Board:**
  - **`SEL0`:** **0** (Low / Open)
  - **`SEL1`:** **0** (Low / Open)
* **Default UART Parameters:**
  - Baud Rate: **115,200 baud**
  - Data Bits: **8**, Parity: **None**, Stop Bits: **1 (8N1)**
  - Flow Control: **None**

---

### 4.4 Solderless Wire Harness Specification

For production and pilot assembly:
* **Cable Assembly:** 8-Pin MX1.25 male plug to 4-Pin / 6-Pin 2.54mm female Dupont header (150mm length, 26 AWG twisted pairs):
  - Wire 1 (Red): `+5V` -> PN532 VCC
  - Wire 2 (Black): `GND` -> PN532 GND
  - Wire 3 (Green): `EXT_IO1` (GPIO 10, ESP32 RX) -> PN532 TXD (SDA pin)
  - Wire 4 (Yellow): `EXT_IO2` (GPIO 11, ESP32 TX) -> PN532 RXD (SCL pin)
  - Wire 5 (Blue): `EXT_IO3` (GPIO 12) -> PN532 IRQ
  - Wire 6 (White): `EXT_IO4` (GPIO 13) -> PN532 RSTO
* **Speaker Enclosure:** 2-pin JST-PH (2.0mm pitch) twisted pair directly into the CQRobot 3W 8Ω acoustic chamber.

---

## 5. Data Contracts & Cloud Ingest Pipeline

### 5.1 NFC Band Architecture & Memory Layout (NTAG213 / NTAG215 / MIFARE)

In the modern zero-friction architecture, Quest Bands are **standard, unencoded factory passive NFC wristbands** (NTAG213, NTAG215, NTAG216, or Mifare Ultralight). They require **no pre-flashing or proprietary factory encoding**. The Hub reads the factory 7-byte silicon UID (e.g. `04A1B2C3D4E5F6`), which is bound dynamically via the Hub-side "Tap-to-Assign" flow and cached locally in the Hub's `QuestBandRegistry` (persisted to NVS).

*(Optional / Offline Legacy Tag Memory Layout)*
For air-gapped or standalone deployments without cloud synchronization, the Hub can optionally format and verify on-tag memory blocks directly:

| Block Address | Byte Range | Content | Description |
| :--- | :--- | :--- | :--- |
| Block 4 (Sector 1) | Bytes 0–1 | `0x48 0x46` | Tappy Heroes Magic Identifier (`"HF"`) |
| Block 4 | Byte 2 | `uint8_t version` | Tag format version (`0x01`) |
| Block 4 | Byte 3 | `uint8_t role` | Character Class (`1=Warrior, 2=Mage, 3=Rogue`) |
| Block 4 | Bytes 4–7 | `uint32_t heroId`| Unique Hero Profile ID |
| Block 5 | Bytes 0–15 | `char name[16]` | ASCII Child/Hero Nickname (e.g., `"Leo"`) |
| Block 6 | Bytes 0–3 | `uint32_t checksum`| CRC32 of Blocks 4 & 5 for tamper detection |

### 5.2 MQTTS Telemetry Payload (Hub → Cloud)

When Wi-Fi is connected, completed chores are pushed as lightweight JSON or CBOR packets:

```json
{
  "device_id": "HF-HUB-84F703B821A4",
  "firmware_version": "1.0.0",
  "timestamp": 1725580800,
  "events": [
    {
      "record_id": 1042,
      "hero_id": 9012,
      "habit_id": 101,
      "completed_at": 1725579600,
      "points": 50,
      "anti_cheat_passed": true
    }
  ]
}
```

### 5.3 MQTTS Nocturnal Audit Reconciliation (Cloud → Hub)

Parents can revoke falsified chores overnight. The cloud pushes revocation instructions during the night:

```json
{
  "action": "AUDIT_RECONCILIATION",
  "revocations": [
    {
      "record_id": 1042,
      "deduct_points": 50,
      "reason": "Teeth not brushed"
    }
  ]
}
```
* **Firmware Action:** The Hub silently deducts 50 points from the local ledger, records the revocation in NVS, and remains silent (no alarms, buzzers, or notifications). When the child wakes up, their point total reflects the change, setting up the calm coaching conversation.

### 5.4 MQTTS Quest Band Registry Synchronization (Cloud → Hub)

When a parent uses the companion PWA's **Tap-to-Assign** flow to register, unpair, or reassign a physical Quest Band, the cloud broker dispatches an updated band registry payload to all Hubs in the household:

* **Topic:** `households/{household_id}/hubs/{hub_id}/bands/sync`
* **QoS:** `1` (At Least Once Delivery, Retained)

```json
{
  "action": "BAND_REGISTRY_SYNC",
  "version": 4,
  "timestamp": 1725581200,
  "bands": [
    {
      "nfc_uid": "04A1B2C3D4E5F6",
      "child_id": "4a7b3c21-0011-2233-4455-66778899aabb",
      "local_nickname": "Leo",
      "color": "crimson",
      "is_active": true
    },
    {
      "nfc_uid": "04D9E8F7A6B5C4",
      "child_id": "9f8e7d6c-5544-3322-1100-aabbccddeeff",
      "local_nickname": "Maya",
      "color": "emerald",
      "is_active": true
    }
  ]
}
```

* **Firmware Resolution Pipeline:**
  1. `t_net` receives the JSON payload and parses the `bands` array.
  2. Updates the local NVS / LittleFS key-value registry (`band_registry`) with the 7-byte hexadecimal UID keys.
  3. When `t_nfc_scan` detects a tag tap via the PN532, `TappyHeroesCoordinator` performs an immediate $O(1)$ memory lookup on the scanned UID.
  4. Resolves the specific child ID, loads their local active hero profile and cooldown timers, and displays the personalized celebration animation (e.g., *"Awesome job, Leo!"*) with zero cloud round-trip delay.

### 5.5 MQTTS Hardware Hub Setup & Tap-to-Assign Channel

* **Topic:** `households/{household_id}/hubs/{hub_id}/setup`
* **Direction:** Bidirectional (Hub $\leftrightarrow$ Cloud & PWA)
* **QoS:** `1`

#### Inbound Event: `new_band_scanned` (Hub -> Cloud & PWA)
Emitted by `t_nfc_scan` and `TappyHeroesCoordinator` when an unregistered tag is tapped on the Hub's PN532:
```json
{
  "action": "new_band_scanned",
  "hub_id": "HF-HUB-84F703B821A4",
  "household_id": "a98e21f0-7b32-411a-8c90-95123d48102a",
  "uid": "04A1B2C3D4E5F6",
  "tag_type": "NTAG213",
  "timestamp": "2026-09-07T20:15:30.120Z",
  "rssi_dbm": -42
}
```

#### Outbound Command: `band_assigned` (Cloud/PWA -> Hub)
Dispatched by the backend after the parent confirms child assignment in the PWA:
```json
{
  "action": "band_assigned",
  "hub_id": "HF-HUB-84F703B821A4",
  "household_id": "a98e21f0-7b32-411a-8c90-95123d48102a",
  "uid": "04A1B2C3D4E5F6",
  "child_id": "c7a1f2e0-4b8c-4912-b03a-86e921d7b102",
  "nickname": "Leo",
  "color": "crimson",
  "assigned_at": "2026-09-07T20:15:32.450Z",
  "status": "ACTIVE"
}
```
* **Firmware Action:** The Hub receives `band_assigned`, stores the mapping in `QuestBandRegistry` (persisting to NVS), triggers a triumphant I2S celebratory chime via the MAX98357A, and renders Leo's hero avatar on the LCD screen.

---


## 6. Enterprise Scalability Roadmap (Mag 7 / 10M+ Scale)

This table outlines how the design transitions from the 150-unit prototype to high-volume manufacturing:

```
[ Prototype: WT32-SC01 Plus ] ──────► [ Pilot Batch (150 Units) ] ──────► [ Mass Production (100k - 10M+) ]
  - ESP32-S3 Dev Board                  - SLS/MJF 3D Printed Nylon          - Injection Molded Enclosure
  - PN532 Breakout                      - Solderless Molex Harnesses        - Single Custom 4-Layer PCB
  - Software eFuse Identity             - Standard FreeRTOS / LVGL          - ATECC608B Secure Element
  - Local Wi-Fi Testing                 - AWS IoT Core Device Staging       - Global Zero-Touch Provisioning
```

| Subsystem | Prototype (Current) | Mass Production Scale (Tier-1 Enterprise) |
| :--- | :--- | :--- |
| **SoC / Module** | WT32-SC01 Plus (ESP32-S3-WROOM-1) | Custom 4-layer PCB with ESP32-S3-WROOM-2 or Nordic nRF5340 coprocessor |
| **Hardware Security** | ESP32 eFuse MAC address | **Microchip ATECC608B / NXP SE050 Secure Element** (X.509 private keys unextractable) |
| **NFC Frontend** | PN532 (HSU UART breakout) | **STMicroelectronics ST25R3916** (Automotive/industrial grade NFC transceiver) |
| **Display Panel** | ST7796S 3.5" Parallel LCD | Custom MIPI-DSI or QSPI IPS LCD with optically bonded chemically strengthened cover glass |
| **Firmware Framework** | Arduino-ESP32 / FreeRTOS | **Native ESP-IDF 5.x or Zephyr RTOS** (Zero Arduino overhead, MISRA-C compliance) |
| **Cloud Broker** | Test MQTT Broker | **AWS IoT Core Fleet Provisioning** with automated Just-In-Time Certificate Registration (JITR) |
| **OTA Delivery** | Dual-slot OTA partition | **Cryptographically signed A/B OTA (RSA-3072)** with automatic rollback watchdog |

### 6.1 Near-Term Retail Path: Per-Device MQTT Identity Provisioning (10–1,000 Units)

The 10M-unit mass-production table above (ATECC608B secure elements, custom PCBs, AWS IoT Core JITR) is the *long-term* vision and is **not** the right next step. If the goal is selling a small batch (tens to low-hundreds of units) on the current WT32-SC01 Plus + EMQX Cloud stack, the priority is fixing one specific gap discovered during v1.0 bring-up: **every Hub currently needs its MQTT broker URI and username/password typed in by hand over USB serial** (`MQTT <uri>` / `MQTTAUTH <user> <pass>`, persisted to NVS — see §3.4 "1b"). That is a one-time acceptable step for a single hobbyist device, but it does not scale and, worse, if all units shared one hardcoded credential, a single extracted device would compromise every household's MQTT traffic.

#### Why per-device credentials matter (even before any secure element hardware)
* **Blast radius:** if one unit's flash is dumped (physically accessible to whoever owns it), only *that* unit's traffic should be exposed — not every customer's.
* **Revocation:** a stolen/returned/decommissioned unit's access should be individually revocable without rotating every other customer's credentials.
* **Audit:** EMQX Cloud's per-username connection logs become meaningful (traceable to one physical device) instead of all units looking identical on the broker.

#### Concrete provisioning design (build on existing factory tooling)
The project already has a factory-provisioning script for Secure Boot v2 / Flash Encryption eFuse burning: [scripts/security/provision_device.py](../../scripts/security/provision_device.py) (invoked once per physical unit at flash time, with `--confirm-permanent-burn`). The plan is to extend this same "factory jig" step to also mint and inject a unique MQTT identity, instead of a human typing `MQTTAUTH` per unit:

1. **Mint a unique credential per unit.** Generate a random per-device username (e.g. `hub-<hub_id>`, where `hub_id` is the MAC-derived ID already computed in `Esp32MqttCloudAdapter::initHubId()`) and a strong random password.
2. **Register it with EMQX Cloud programmatically**, via the EMQX Cloud Management API (`docs.emqx.com/en/cloud/latest/api/api_overview.html`) rather than clicking "Add" in the dashboard per device. **Verify before building this:** confirm the Serverless tier's API supports authentication-list creation — if it's Dedicated-Flex-only, budget for a tier upgrade before scaling past a handful of units.
3. **Scope each credential with an ACL rule** in EMQX Cloud's Authorization settings using the `%u` (username) placeholder, restricting each device to `households/+/hubs/<its-own-hub-id>/#` only. This means all units can share one broker deployment safely — a compromised device can't snoop on or spoof another household's topics.
4. **Inject the credential at flash time, not over serial.** Instead of a human running `MQTTAUTH` interactively, have the factory-jig script push the same command over the serial port programmatically right after flashing (scripted, not manual), or — better — pre-bake it into an NVS partition image built with `esptool.py`/`parttool.py` and flashed alongside the firmware image, so first boot already has valid credentials with zero interactive steps.
5. **Household binding stays separate from MQTT ACLs.** Because topics are already scoped by `hub_id` (not `household_id`), the customer-facing "claim" flow (QR code → PWA, still aspirational per §3.4/§7.3) only needs to record *which hub_id belongs to which household* as metadata — it never needs to touch EMQX ACLs at claim time. This keeps the retail provisioning step (factory-side) fully decoupled from the claiming step (customer-side).
6. **Revocation:** deleting a unit's entry from EMQX Cloud's Authentication list instantly cuts off that specific device — the reason per-device credentials were worth building over a shared one.

#### Interim stepping stone (acceptable for the first 10–20 beta units only)
Until the automation above is built, baking **one shared** broker credential into firmware at build time (via a gitignored secrets file + `platformio.ini` build flags, rather than typing it over serial per unit) is a reasonable stopgap for a small friends-and-family beta batch — but it must **not** be the final retail mechanism, since one leaked device's credential would expose every unit ever flashed with it.

#### Related, adjacent debt to flag before wider retail sale
* [scripts/security/generate_keys.py](../../scripts/security/generate_keys.py) currently generates **one shared** AES-256 flash-encryption key (`keys/flash_encryption_key.bin`) used across all devices. For true per-device isolation at retail scale, switch to ESP32-S3's internal "Release mode" flash encryption (chip generates its own key internally, never exposed outside silicon) instead of a pre-generated key shared across the batch.
* Check EMQX Cloud Serverless connection/session quotas (free tier is capped, e.g. ~1,000 sessions) before selling past a small batch — a tier upgrade (Dedicated Flex) may be required.

---

## 7. Verification & Test Strategy

### 7.1 Native Host Unit Testing (CI/CD)
Because all domain logic is isolated from hardware, the entire chore engine, anti-cheat cooldowns, and point calculators are covered by unit tests running under `test/test_native_*/` using the host's native GCC/Clang compiler:
* `test_native_nfc`: Validates UID parsing, checksum math, and hero serialisation.
* `test_native_audio`: Validates volume clamping, buffer duration math, and sample rate checks.
* `test_native_anticheat`: Validates 12-hour lockout windows, epoch rollover, and max-capacity ring buffers.

### 7.2 Embedded Integration Testing (On-Board Unity)
Hardware peripherals are verified directly on the ESP32-S3 hardware:
* `test_embedded_nfc`: Probes PN532 firmware version and SAMConfig over High-Speed UART (HSU).
* `test_embedded_audio`: Generates test sine waves via I2S DMA and measures buffer underrun flags.
* `test_embedded_ble`: Validates BLE 5.0 advertising beacons and factory MAC integrity.
* `test_embedded_wifi`: Validates 802.11 b/g/n active RF scans and LwIP station mode.

### 7.3 Stack Profiling
During prototype runtime, every FreeRTOS task executes a periodic watermark check via `include/app/StackWatermark.h`:
```cpp
tappyheroes::app::logStackWatermarkPeriodic("t_nfc_scan", lastMs, millis(), 60000);
// internally:
UBaseType_t remaining = uxTaskGetStackHighWaterMark(nullptr);
if (remaining < 512) {
    Serial.printf("[StackWARN] %s high-water=%u words\n", label, remaining);
}
```
Wired on `t_nfc_scan`, `t_quest_sched`, and Arduino `loop`. Tune stacks from measured high-water marks before production lock.

Flash verification: Serial must show `FW_BUILD: quest-power-ring-v11` (or later). Older images without the banner are not this build.
---

## 8. Clean Architecture & Zero-Spaghetti Engineering Governance

To maintain long-term maintainability, prevent technical debt, and ensure that any module can be audited, refactored, or enhanced by human engineers or autonomous AI agents without regression, the firmware repository enforces strict Clean Architecture and anti-spaghetti guidelines.

### 8.1 Inviolable Hexagonal Layer Boundaries

```mermaid
graph TD
    subgraph Layer_Domain [Domain Core: include/domain/]
        Entities[HeroEntities.h / POD Structs]
        AntiCheat[AntiCheatEngine.h / Logic]
        Ledger[PointLedger.h / Math]
        Registry[QuestBandRegistry.h / Registry]
        Catalog[PetCompanion / Collection pack]
    end

    subgraph Layer_Ports [HAL Ports: include/hal/]
        INfc[INfcReader]
        IAudio[IAudioEngine]
        IDisplay[IDisplayEngine]
        IStorage[IStorageService]
        ICloud[ICloudTransport]
        IOta[IOtaUpdateEngine]
    end

    subgraph Layer_App [Application Orchestration: include/app/]
        Coordinator[TappyHeroesCoordinator]
    end

    subgraph Layer_Adapters [Adapters & Drivers: include/adapters/ & src/]
        Pn532[Pn532NfcAdapter]
        I2s[I2sAudioAdapter]
        Lvgl[LvglDisplayAdapter]
        Nvs[NvsStorageAdapter]
        Mqtt[Esp32MqttCloudAdapter]
        Ota[Esp32OtaAdapter]
    end

    subgraph Layer_Root [Composition Root: src/main.cpp]
        Main[setup / loop / FreeRTOS Tasks]
    end

    Layer_App --> Layer_Domain
    Layer_App --> Layer_Ports
    Layer_Adapters --> Layer_Ports
    Layer_Root --> Layer_Adapters
    Layer_Root --> Layer_App
```

### 8.2 Firmware Anti-Spaghetti Tenets

1. **Zero Hardware/Framework Leakage in Domain Core:**
   - Files in `include/domain/` MUST be pure C++17.
   - **Strictly Prohibited in Domain:** `#include <Arduino.h>`, `#include "freertos/*"`, `#include <esp_*.h>`, `<WiFi.h>`, or any third-party peripheral driver header.
   - Domain logic must compile cleanly on native host Linux/macOS/Windows GCC/Clang compilers without any ESP32 BSP dependencies.

2. **Strict Inversion of Control via Ports:**
   - The application coordinator (`TappyHeroesCoordinator`) depends ONLY on abstract HAL interfaces defined in `include/hal/`.
   - The coordinator NEVER instantiates concrete hardware drivers or imports adapter headers. All dependencies are injected via constructor.

3. **Composition Root Discipline (`src/main.cpp`):**
   - `src/main.cpp` is strictly a **Composition Root** responsible for:
     1. Pinout declarations.
     2. Hardware adapter instantiation.
     3. Dependency injection into `TappyHeroesCoordinator`.
     4. FreeRTOS background task spawning.
   - **Strictly Prohibited in `main.cpp`:** Direct chore point calculations, anti-cheat timestamp checks, raw wire JSON parsing, or direct storage mutations. All business logic routes through the Coordinator.

4. **Modularity & God Object Prevention:**
   - No class or adapter should exceed single-responsibility bounds.
   - UI screen builders (`LvglDisplayAdapter`) maintain modular separation between screens (Splash, QR Onboarding, Loading Forge, Standby, Dashboard, and Modals).
   - Display adapter code interacts with domain objects only through read-only view models and delegates user actions via typed callbacks.

5. **No Circular Dependencies:**
   - The dependency graph flows strictly inwards: `Adapters` $\rightarrow$ `Ports` $\leftarrow$ `Coordinator` $\rightarrow$ `Domain`.
   - Circular `#include` directives or forward-declaration dependency hacks are strictly forbidden.

6. **No Magic Numbers:**
   - All hardware GPIO pins, timeouts, screen geometries, and frequencies are declared as typed constants in `HardwarePinout.h` or configuration headers.

7. **Deterministic Concurrency & Thread Isolation:**
   - **Core 0:** Dedicated to high-frequency polling and hardware DMA (PN532 UART, I2S Audio DMA worker, MQTT network client loop).
   - **Core 1:** Dedicated to UI rendering, LVGL timers, and touch coordinate updates.
   - Cross-core state sharing uses thread-safe primitives or atomic structures; no raw pointer race conditions.

8. **Zero Dynamic Allocations in High-Frequency Loops:**
   - FreeRTOS polling loops (e.g., `taskNfcScanner`) must use static stack buffers; calling `malloc` or `new` in 35Hz polling loops is strictly prohibited to eliminate heap fragmentation.



### Household board + Collection (post-NFC) — current UX

1. NFC band match → resolve child from `HOUSEHOLD_STATE_SYNC`.
2. Prefer **active Pet Arena companion** (`pet_companion` / `pet_collection`); else stock dragon standby.
3. Tap kid **name** → Collection (exact `pet_collection` plates). Quest complete celebration prefers `active_pet_<species>`.
4. Historical “Character Standby via `heroType` only” / Nest Egg nest fill is **retired** — see [`hub-kid-ux.md`](./hub-kid-ux.md).


### Active quest countdown
On quest alarm the hub shows a dedicated **Quest Executing** Power Ring screen (LVGL arc + hero art). Remaining time is shown as a draining ring with urgency colors (emerald → amber → red + pulse) so kids do not need to read the clock. Tiny `m:ss` stays for parents. Hint: **Done? Tap the Quest Band**. First NFC tap within the window completes and then shows **Quest Complete**; timeout returns to Dashboard with no celebration. Flash banner: `FW_BUILD: quest-power-ring-v11`.
