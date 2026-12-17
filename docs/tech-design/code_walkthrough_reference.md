# Tappy Heroes: Detailed Code Walkthrough & Implementation Reference

| Document Metadata | Specification |
| :--- | :--- |
| **Document Type** | Comprehensive Code Walkthrough & Architecture Reference Guide |
| **Status** | Implementation Complete (Commit `bdb945a`) |
| **Target Hardware** | WT32-SC01 Plus (ESP32-S3, 8MB PSRAM, 16MB Flash) |
| **Firmware Stack** | FreeRTOS Dual-Core SMP, LovyanGFX, LVGL v8, C++17 |
| **Architectural Pattern** | Hexagonal Architecture (Ports & Adapters) / Clean Architecture |
| **AI Quest Evolution** | [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) — Muse-primary Geared + WAV (not precreated fire VFX) |

---

## Table of Contents

1. [Architectural Overview & Repository File Map](#1-architectural-overview--repository-file-map)
2. [Domain Layer Deep Dive (Pure C++17)](#2-domain-layer-deep-dive-pure-c17)
   - [HeroEntities.h](#21-heroentitiesh)
   - [AntiCheatEngine.h](#22-anticheatengineh)
   - [PointLedger.h](#23-pointledgerh)
3. [Hardware Abstraction Layer (HAL Interface Contracts)](#3-hardware-abstraction-layer-hal-interface-contracts)
   - [INfcReader.h](#31-infcreaderh)
   - [IAudioEngine.h](#32-iaudioengineh)
   - [IDisplayEngine.h](#33-idisplayengineh)
   - [IStorageService.h](#34-istorageserviceh)
   - [ICloudTransport.h](#35-icloudtransporth)
4. [Application Orchestration Layer](#4-application-orchestration-layer)
   - [AppEvent.h](#41-appeventh)
   - [TappyHeroesCoordinator.h & .cpp](#42-tappyheroescoordinatorh--cpp)
5. [Concrete Hardware Adapters (WT32-SC01 Plus)](#5-concrete-hardware-adapters-wt32-sc01-plus)
   - [Pn532NfcAdapter.h](#51-pn532nfcadapterh)
   - [I2sAudioAdapter.h](#52-i2saudioadapterh)
   - [LvglDisplayAdapter.h](#53-lvgldisplayadapterh)
   - [NvsStorageAdapter.h](#54-nvsstorageadapterh)
6. [Firmware Entrypoint & FreeRTOS Concurrency](#6-firmware-entrypoint--freertos-concurrency)
   - [src/main.cpp](#61-srcmaincpp)
7. [Unit Testing Suite & CI/CD Pipeline](#7-unit-testing-suite--cicd-pipeline)
   - [test_domain.cpp](#71-test_domaincpp)
   - [ci.yml](#72-ciyml)

---

## 1. Architectural Overview & Repository File Map

The codebase is organized into four concentric architectural rings. Dependencies point strictly inwards: **Adapters $\rightarrow$ Ports (HAL) $\rightarrow$ Application $\rightarrow$ Domain**.

```
tappy-heroes/
├── include/
│   ├── domain/                         # Pure C++17 Domain Logic (Zero Hardware Dependencies)
│   │   ├── HeroEntities.h              # Habits, Task records, Hero Profile models
│   │   ├── AntiCheatEngine.h           # Hardware cooldown & debounce engine
│   │   └── PointLedger.h               # XP math, level curves, silent overnight revoke
│   ├── hal/                            # Hardware Abstraction Layer (Abstract Interface Contracts)
│   │   ├── INfcReader.h                # Tag polling & block I/O contract
│   │   ├── IAudioEngine.h              # Auditory cues & PCM DMA contract
│   │   ├── IDisplayEngine.h            # UI dashboard & celebration animations contract
│   │   ├── IStorageService.h           # NVS & record persistence contract
│   │   └── ICloudTransport.h           # MQTTS & time synchronization contract
│   ├── app/                            # Application Orchestration & Event Schemas
│   │   ├── AppEvent.h                  # Inter-task messaging event structures
│   │   └── TappyHeroesCoordinator.h      # Master dependency-injected coordinator
│   ├── adapters/                       # Concrete Hardware Drivers (WT32-SC01 Plus)
│   │   ├── Pn532NfcAdapter.h           # Adafruit PN532 High-Speed UART (HSU) driver adapter
│   │   ├── I2sAudioAdapter.h           # MAX98357A / NS4168 I2S audio adapter
│   │   ├── LvglDisplayAdapter.h        # LovyanGFX ST7796S + LVGL v8 UI adapter
│   │   └── NvsStorageAdapter.h         # ESP32 Preferences non-volatile storage adapter
│   ├── AudioPlayer.h                   # Low-level I2S DMA driver
│   ├── AudioUtils.h                    # Audio calculation utilities
│   ├── DisplayConfig.h                 # LovyanGFX panel pinout configurations
│   ├── NfcUtils.h                      # NFC UID formatting & serialization helpers
│   └── lv_conf.h                       # LVGL v8 framework configuration
├── src/
│   ├── TappyHeroesCoordinator.cpp        # Application state machine implementation
│   └── main.cpp                        # System bootloader & FreeRTOS task coordinator
├── test/
│   ├── test_native_domain/             # Native unit test suite (runs on host/CI without HW)
│   │   └── test_domain.cpp             # 9 unit tests with mock HAL objects
│   ├── test_native_audio/              # Audio buffer math tests
│   ├── test_native_display/            # LVGL headless layout tests
│   └── test_native_nfc/                # NFC serialization & checksum tests
├── extras/
│   └── hw_test_demo/
│       └── main.cpp                    # 7-subsystem standalone FreeRTOS diagnostic suite
├── docs/
│   ├── business plan/bplan.md          # Comprehensive Business Plan
│   └── tech-design/
│       ├── hardware_tech_design.md     # Master Technical Design Specification
│       └── code_walkthrough_reference.md # This document
└── .github/workflows/
    └── ci.yml                          # Automated GitHub Actions CI pipeline
```

---

## 2. Domain Layer Deep Dive (Pure C++17)

The Domain layer is located under `include/domain/`. It contains **no Arduino or ESP-IDF includes**. Any compiler on any platform can compile this logic.

### 2.1 `HeroEntities.h`
[`include/domain/HeroEntities.h`](../../include/domain/HeroEntities.h)

#### Code Walkthrough:
* **`enum class HabitCategory : uint8_t`**: Categorizes habits into `HYGIENE` (brushing teeth, bathing), `NUTRITION` (drinking water, eating greens), `RESPONSIBILITY` (making the bed, organizing toys), `ACADEMIC` (reading, homework), and `CUSTOM`.
* **`enum class TaskStatus : uint8_t`**: Tracks the progression of a chore through its lifecycle:
  1. `PENDING`: Initial state before execution.
  2. `COMPLETED_LOCAL`: Optimistically celebrated on the Hub immediately upon NFC tap.
  3. `AUDIT_PENDING`: Awaiting nocturnal parent summary review.
  4. `APPROVED_FINAL`: Auto-approved at midnight or explicitly validated by parent.
  5. `REVOKED`: Silent point deduction if parent flagged the chore as falsified.
* **`struct HabitDefinition`**:
  ```cpp
  struct HabitDefinition {
      uint16_t habitId;
      HabitCategory category;
      char name[32];
      uint16_t basePoints;
      uint32_t cooldownSeconds; // Hardware-level anti-cheat lockout (e.g. 43200s for 12h)
  };
  ```
  Specifies the task name, points awarded, and the **mandatory hardware lockout period** in seconds.
* **`struct CompletedTaskRecord`**: A 16-byte audit ledger record containing `recordId`, `habitId`, `completionEpoch`, `earnedPoints`, and cloud synchronization flags.
* **`struct HeroProfile`**:
  Contains the player's character state: `heroId`, `name`, `level`, `currentXp`, `totalPoints`, `activeCostumeId`, and `unlockedBadgeCount`.
  Provides a static factory helper `HeroProfile::createDefault(uint16_t id, const char* name)`.

---

### 2.2 `AntiCheatEngine.h`
[`include/domain/AntiCheatEngine.h`](../../include/domain/AntiCheatEngine.h)

#### Purpose & Design:
Children naturally attempt rapid-fire tapping of the NFC tag to game the reward system. The `AntiCheatEngine` prevents this directly at the hardware layer without needing a cloud round-trip.

#### Code Walkthrough:
* **Data Storage (`CooldownEntry m_entries[MAX_TRACKED_HABITS]`):**
  Uses a fixed-size ring buffer (`MAX_TRACKED_HABITS = 32`) storing pairs of `{habitId, lastCompletionEpoch}`. Zero heap allocation guarantees zero memory fragmentation on the microcontroller.
* **`isActionAllowed(uint16_t habitId, uint32_t currentEpoch, uint32_t requiredCooldownSec)`:**
  Iterates through tracked habits. If a record exists:
  ```cpp
  if (currentEpoch >= m_entries[i].lastCompletionEpoch) {
      uint32_t elapsed = currentEpoch - m_entries[i].lastCompletionEpoch;
      return elapsed >= requiredCooldownSec;
  }
  return false; // Clock skew protection: if currentEpoch is older, block by default
  ```
  Returns `true` if the elapsed time exceeds the required cooldown window.
* **`getRemainingCooldown(uint16_t habitId, uint32_t currentEpoch, uint32_t requiredCooldownSec)`:**
  Calculates the exact number of seconds remaining before the child can repeat the habit. Used by the UI to display helpful notices (e.g., *"Wait 45 minutes"*).
* **`recordAction(uint16_t habitId, uint32_t currentEpoch)`:**
  Updates the timestamp of the completed habit or appends a new entry if under capacity.

---

### 2.3 `PointLedger.h`
[`include/domain/PointLedger.h`](../../include/domain/PointLedger.h)

#### Purpose & Design:
Governs avatar progression, level progression calculations, and nocturnal audit revocations.

#### Code Walkthrough:
* **Level Scaling Math (`xpRequiredForLevel`):**
  $$\text{XP}_{\text{required}} = \text{currentLevel} \times 100$$
  Level 1 requires 100 XP to reach Level 2; Level 2 requires 200 XP to reach Level 3, providing a smooth, motivating progression curve.
* **`awardPoints(HeroProfile& hero, uint16_t points)`:**
  Adds points to `hero.totalPoints` and `hero.currentXp`. Contains a `while` loop handling overflow and multi-level jumps in a single transaction, returning `true` if the avatar leveled up (used to trigger the fanfare audio cue).
* **Silent Nocturnal Revocation (`revokePoints`):**
  ```cpp
  static void revokePoints(HeroProfile& hero, uint16_t pointsToDeduct) {
      if (!hero.isValid) return;
      hero.totalPoints = (hero.totalPoints >= pointsToDeduct) ? (hero.totalPoints - pointsToDeduct) : 0;
      hero.currentXp = (hero.currentXp >= pointsToDeduct) ? (hero.currentXp - pointsToDeduct) : 0;
  }
  ```
  **Critical Pedagogical Design:** Points are subtracted silently overnight. The character's level (`hero.level`) is **never downgraded**. This avoids negative emotional spirals and preserves a constructive coaching moment for the parent in the morning.

---

## 3. Hardware Abstraction Layer (HAL Interface Contracts)

All interfaces in `include/hal/` are pure virtual C++ contracts (`= 0`).

```
                      +-------------------+
                      |   Domain Logic    |
                      +---------+---------+
                                │
                      +---------▼---------+
                      | Application Layer |
                      +---------+---------+
                                │
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                 ▼
      ┌───────────────┐ ┌───────────────┐ ┌───────────────┐
      │  INfcReader   │ │ IAudioEngine  │ │IDisplayEngine │ ...
      └───────▲───────┘ └───────▲───────┘ └───────▲───────┘
              │                 │                 │
      ┌───────┴───────┐ ┌───────┴───────┐ ┌───────┴───────┐
      │Pn532NfcAdapter│ │I2sAudioAdapter│ │LvglDisplayAdp.│
      └───────────────┘ └───────────────┘ └───────────────┘
```

### 3.1 `INfcReader.h`
[`include/hal/INfcReader.h`](../../include/hal/INfcReader.h)
* **`NfcTagResult`**: Returns detection flag, 7-byte UID array, UID length, and tag type.
* **`initialize()`**: Initializes the peripheral bus.
* **`pollTag(NfcTagResult& outResult, uint32_t timeoutMs)`**: Non-blocking or timed scan for 13.56 MHz ISO14443A passive cards/bands.
* **`readPayload(...)` / `writePayload(...)`**: Block read/write operations for authenticated sectors.

### 3.2 `IAudioEngine.h`
[`include/hal/IAudioEngine.h`](../../include/hal/IAudioEngine.h)
* **`AudioCue`**: Predefined cues: `CHORE_SUCCESS`, `LEVEL_UP`, `COOLDOWN_REJECT`, `HERO_TAG_SCAN`, `WELCOME`.
* **`initialize(int bclk, int lrc, int dout, uint32_t sampleRate)`**: Configures I2S DMA.
* **`playCue(AudioCue cue)`**: Triggers sound effects.
* **`playPcmBuffer(const int16_t* samples, size_t numBytes)`**: Streams arbitrary PCM voice audio.
* **`setVolume(uint8_t percent)` / `isPlaying()` / `stop()`**: Playback control.

### 3.3 `IDisplayEngine.h`
[`include/hal/IDisplayEngine.h`](../../include/hal/IDisplayEngine.h)
* **`showCelebrationScreen(const char* taskName, uint16_t points)`**: Immediate dopamine UI with confetti/fanfare.
* **`showHeroDashboard(const HeroProfile& hero)`**: Renders avatar name, level badge, and XP bar.
* **`showCooldownNotice(const char* taskName, uint32_t remainingSec)`**: Visual countdown notice when a chore is tapped before cooldown expires.
* **`showWifiSetupQr(const char* pairingCode)`**: Wi-Fi onboarding screen.
* **`update()`**: Periodic tick driving LVGL timers and animations.

### 3.4 `IStorageService.h`
[`include/hal/IStorageService.h`](../../include/hal/IStorageService.h)
* **`saveHeroProfile(...)` / `loadHeroProfile(...)`**: Persists hero stats across power cycles.
* **`appendTaskRecord(...)` / `getUnsyncedRecords(...)` / `markRecordsSynced(...)`**: Offline-first transaction ledger for batch cloud syncing.
* **`factoryReset()`**: Erases persistent storage.

### 3.5 `ICloudTransport.h`
[`include/hal/ICloudTransport.h`](../../include/hal/ICloudTransport.h)
* **`connect(...)` / `disconnect()` / `isConnected()`**: Connection lifecycle.
* **`publishTelemetry(topic, json)`**: Pushes completed tasks to AWS IoT Core / MQTT broker.
* **`subscribe(topic)`**: Listens for parental audit revocations and firmware updates.
* **`syncNetworkTime()`**: SNTP epoch time synchronization.

---

## 4. Application Orchestration Layer

### 4.1 `AppEvent.h`
[`include/app/AppEvent.h`](../../include/app/AppEvent.h)
Defines an asynchronous message container `AppEvent` containing an `EventType` enum (`NFC_TAG_DETECTED`, `CHORE_CONFIRMED`, `COOLDOWN_BLOCKED`, `AUDIO_FINISHED`, `WIFI_STATE_CHANGED`, `NOCTURNAL_REVOKE`) and an optimized union payload (`nfc`, `chore`, `cooldown`, `wifi`, `revoke`).

### 4.2 `TappyHeroesCoordinator.h` & `TappyHeroesCoordinator.cpp`
[`include/app/TappyHeroesCoordinator.h`](../../include/app/TappyHeroesCoordinator.h) | [`src/TappyHeroesCoordinator.cpp`](../../src/TappyHeroesCoordinator.cpp)

#### Dependency Injection Constructor:
```cpp
TappyHeroesCoordinator::TappyHeroesCoordinator(
    hal::INfcReader* nfc,
    hal::IAudioEngine* audio,
    hal::IDisplayEngine* display,
    hal::IStorageService* storage,
    hal::ICloudTransport* cloud
);
```
The Coordinator does not create any hardware objects. It receives pointers to abstract HAL interfaces, allowing physical drivers to be swapped with mock drivers in unit tests.

#### Chore Execution Flow (`handleChoreCompleted`):
```
[User Taps NFC Tag / Triggers Chore]
                  │
                  ▼
   AntiCheatEngine::isActionAllowed()
        ├── FALSE ──► Play COOLDOWN_REJECT audio cue
        │             Display showCooldownNotice(remainingSec)
        │             Return false
        │
        └── TRUE  ──► AntiCheatEngine::recordAction(epoch)
                      PointLedger::awardPoints(hero, points)
                      StorageService::appendTaskRecord(record)
                      Play CHORE_SUCCESS or LEVEL_UP audio cue
                      Display showCelebrationScreen(taskName, points)
                      Return true
```

#### Silent Nocturnal Revocation Flow (`handleAuditRevocation`):
```cpp
void TappyHeroesCoordinator::handleAuditRevocation(uint32_t recordId, uint16_t pointsToDeduct) {
    PointLedger::revokePoints(m_hero, pointsToDeduct);
    if (m_storage) m_storage->saveHeroProfile(m_hero);
    if (m_display) m_display->showHeroDashboard(m_hero); // Silently updated for morning
}
```

---

## 5. Concrete Hardware Adapters (WT32-SC01 Plus)

Located under `include/adapters/`.

### 5.1 `Pn532NfcAdapter.h`
[`include/adapters/Pn532NfcAdapter.h`](../../include/adapters/Pn532NfcAdapter.h)
* Implements `hal::INfcReader`.
* Uses dedicated **High-Speed UART (HSU)** via `HardwareSerial(2)` at 115,200 baud on GPIO 10 (RX) and GPIO 11 (TX).
* In `initialize()`: Sets up `HardwareSerial`, verifies non-zero firmware version from chip, and configures `SAMConfig()`.
* In `pollTag()`: Non-blocking asynchronous IRQ tag scanning via `startPassiveTargetIDDetection()` and `readDetectedPassiveTargetID()`, with guaranteed FIFO draining to eliminate bus hangs.

### 5.2 `I2sAudioAdapter.h`
[`include/adapters/I2sAudioAdapter.h`](../../include/adapters/I2sAudioAdapter.h)
* Implements `hal::IAudioEngine`.
* Wraps the low-level `AudioPlayer` class.
* Synthesizes mathematical sine wave audio cues in internal SRAM on demand:
  * `CHORE_SUCCESS`: 880 Hz (A5 chord tone)
  * `LEVEL_UP`: 1174.66 Hz (D6 high arpeggio tone)
  * `COOLDOWN_REJECT`: 220 Hz (A3 low warning buzz)
  * `HERO_TAG_SCAN`: 659.25 Hz (E5 chirping cue)
  * `WELCOME`: 523.25 Hz (C5 welcome chime)
* Streams 16-bit PCM buffers across the I2S DMA controller with volume scaling.

### 5.3 `LvglDisplayAdapter.h`
[`include/adapters/LvglDisplayAdapter.h`](../../include/adapters/LvglDisplayAdapter.h)
* Implements `hal::IDisplayEngine`.
* Controls the 480×320 ST7796S parallel LCD via LovyanGFX and manages the LVGL v8 widget tree.
* Constructs the Tappy Heroes dashboard:
  * Dark tech aesthetic background (`#0A0E17`).
  * Top title bar with custom cyan branding (`#00E5FF`).
  * Dynamic Avatar Name & Level label.
  * Real-time XP progress bar (`#00FF88` animated indicator).
  * Rounded central status card (`#131B2A`) with live feedback.

### 5.4 `NvsStorageAdapter.h`
[`include/adapters/NvsStorageAdapter.h`](../../include/adapters/NvsStorageAdapter.h)
* Implements `hal::IStorageService`.
* Wraps the ESP32 `Preferences` library (backed by the NVS flash partition).
* Persists binary structs `HeroProfile` and `CompletedTaskRecord` without external filesystem overhead.

---

## 6. Firmware Entrypoint & FreeRTOS Concurrency

### 6.1 `src/main.cpp`
[`src/main.cpp`](../../src/main.cpp)

#### Dual-Core Task Allocation:
```
                  ┌─────────────────────────────────────┐
                  │          ESP32-S3 Firmware          │
                  └──────────────────┬──────────────────┘
                                     │
            ┌────────────────────────┴────────────────────────┐
            ▼                                                 ▼
┌───────────────────────┐                         ┌───────────────────────┐
│        CORE 0         │                         │        CORE 1         │
│ (Background / Sensing)│                         │ (Foreground / Display)│
├───────────────────────┤                         ├───────────────────────┤
│ taskNfcScanner        │                         │ Arduino loop()        │
│ Priority 2, 6KB Stack │                         │ Priority 1, 16KB      │
│ Polls PN532 via HSU   │                         │ Drains MQTT/NFC/UI    │
│ Enqueues UID only     │                         │ LVGL + HTTPS WAV fetch│
└───────────────────────┘                         └───────────────────────┘
Also on Core 0: `t_quest_sched` (8KB, QuestView/heap), esp-mqtt task (20KB, enqueue-only DATA),
`t_audio` (8KB). Voice CDN fetches run on Core 1 via `HttpWavStreamer` (4 KB heap window, streamed PCM).
See `hardware_tech_design.md` §3.1 and `system-architecture.md` §11.3.
```

#### Dedicated Peripheral Isolation (Zero Mutex Contention):
The capacitive touch screen (FT6336U) operates independently on hardware I2C0 (GPIO 5 & 6), while the PN532 NFC reader operates on dedicated hardware UART2 (GPIO 10 & 11) via High-Speed UART (HSU). Because the peripherals use completely separate silicon controllers, no FreeRTOS mutex or bus sharing is required, eliminating bus contention and I2C clock stretching entirely.

#### PSRAM Double-Buffering:
```cpp
buf1 = (lv_color_t*)ps_malloc(SCREEN_W * 40 * sizeof(lv_color_t));
buf2 = (lv_color_t*)ps_malloc(SCREEN_W * 40 * sizeof(lv_color_t));
lv_disp_draw_buf_init(&drawBuf, buf1, buf2, SCREEN_W * 40);
```
Two 40-line display buffers are allocated in external 8MB Octal PSRAM, enabling tear-free rendering while conserving internal SRAM.

---

## 7. Unit Testing Suite & CI/CD Pipeline

### 7.1 `test_domain.cpp`
[`test/test_native_domain/test_domain.cpp`](../../test/test_native_domain/test_domain.cpp)

Runs natively on host (x86) and in CI. Contains 9 test cases verifying the system using mock HAL objects:

| Test Case | Target Tested | Verification Objective |
| :--- | :--- | :--- |
| `test_hero_profile_defaults` | `HeroProfile` | Validates default avatar name, initial level 1, 0 XP, and validity flags. |
| `test_anticheat_initial_action_allowed` | `AntiCheatEngine` | Verifies that unrecorded actions are permitted with 0 remaining cooldown. |
| `test_anticheat_cooldown_blocks_rapid_actions` | `AntiCheatEngine` | Verifies that tapping within a 12h cooldown window is rejected, and passes after cooldown expires. |
| `test_anticheat_multiple_distinct_habits` | `AntiCheatEngine` | Verifies that cooldowns for Habit A and Habit B are tracked independently without cross-talk. |
| `test_point_ledger_leveling_formula` | `PointLedger` | Validates level threshold progression ($100 \times \text{level}$) and remainder carry-over. |
| `test_point_ledger_multi_level_jump` | `PointLedger` | Validates jumping from Level 1 to Level 3 on high point awards. |
| `test_point_ledger_silent_revocation` | `PointLedger` | Verifies point deductions while preserving avatar level intact. |
| `test_coordinator_chore_flow` | `TappyHeroesCoordinator` | Tests full dependency injection flow: celebration screens, audio cues, and cooldown rejection. |
| `test_coordinator_audit_revocation` | `TappyHeroesCoordinator` | Tests end-to-end nocturnal reconciliation. |

### 7.2 `.github/workflows/ci.yml`
[`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)
Runs automatically on every push or PR:
1. Cross-compiles production firmware: `pio run -e wt32-sc01-plus`
2. Cross-compiles diagnostic test firmware: `pio run -e hw-test`
3. Executes native unit tests on Ubuntu runner: `pio test -e native --verbose`
