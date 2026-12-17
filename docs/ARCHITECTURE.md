# Tappy Heroes — System & Technical Architecture

> **TL;DR:** Tappy Heroes is a distributed IoT + Web + Edge AI platform combining an **ESP32-S3 hardware hub** (LVGL v8 UI, PN532 NFC, I2S audio), a **native SDL2 desktop simulator** compiling the exact same C++ core, an **offline-first React/Three.js Companion PWA**, and **Cloudflare Workers + Durable Objects** for multi-parent coordination, zero-secret AI proxying, and signed OTA distribution.

---

## 1. End-to-End System Topology

```mermaid
flowchart TB
    subgraph Hardware["Physical Layer (ESP32-S3 Hub — WT32-SC01 Plus)"]
        NFC["PN532 NFC Reader\n(Hero Bands & Quest Tokens)"]
        DISP["ST7796S 480x320 LCD\n+ FT6336U Touch (LVGL v8)"]
        AUDIO["I2S DAC + Speaker\n(Cheers & Voice Prompts)"]
        CORE["C++17 Hexagonal Core\n(TappyHeroesCoordinator + Domain)"]
        NFC --> CORE
        CORE --> DISP
        CORE --> AUDIO
    end

    subgraph Sim["Desktop Simulator (sim/)"]
        SDL["SDL2 Window + Mouse/Key\n(Same LVGL + C++ Core)"]
    end

    subgraph Transport["Real-Time Messaging"]
        MQTT["MQTTS / WSS Broker\n(TLS 1.2+, HFMP Envelopes)"]
    end

    subgraph Client["Companion PWA (app/)"]
        PWA["React 19 + TypeScript\n+ Tailwind CSS"]
        IDB["IndexedDB\n(Offline-First SOT)"]
        THREE["Three.js 3D Pet Arena\n+ Web Audio 16kHz Pipeline"]
        PWA <--> IDB
        PWA <--> THREE
    end

    subgraph Edge["Cloudflare Edge (workers/ & scripts/cdn/)"]
        EDGE["tappy-heroes Worker\n+ HouseholdCoordinatorDO"]
        AI["gemini-gateway / coach-gateway\n(Zero-Client-Secret AI Proxy)"]
        CDN["ota-cdn & voice-upload Workers\n+ Cloudflare R2"]
    end

    CORE <-->|"MQTTS :8883"| MQTT
    SDL <-->|"MQTTS / TCP"| MQTT
    PWA <-->|"WSS :8084"| MQTT
    PWA <-->|"HTTPS / Bearer"| EDGE
    PWA <-->|"HTTPS / Bearer"| AI
    PWA -->|"PUT Audio / Art"| CDN
    CORE -->|"HTTPS Manifest + BIN"| CDN
```

---

## 2. Embedded Hub Firmware (`hub/`)

### 2.1 Hardware Platform
* **SoC:** Espressif **ESP32-S3** (Dual-Core Xtensa LX7 @ 240 MHz, 8 MB Octal PSRAM, 16 MB Flash) on WT32-SC01 Plus.
* **Display & Touch:** 3.5" 480×320 8-bit parallel ST7796S LCD with FT6336U capacitive touch, driven by LovyanGFX + LVGL v8.
* **Peripherals:** PN532 NFC reader (silicone Hero Bands & physical quest tokens), I2S audio amplifier/speaker, and NVS flash storage.

### 2.2 Dual-Core FreeRTOS & PSRAM Strategy
* **Core 0 (Connectivity & Background):** Wi-Fi STA, MQTTS TLS client, HTTP/HTTPS downloads (voice prompts, evolution art, OTA binaries).
* **Core 1 (Real-Time UI & Input):** LVGL v8 render loop, capacitive touch polling, PN532 NFC scanning, and I2S audio playback.
* **PSRAM Offloading:** LVGL framebuffers, `TappyHeroesCoordinator` state, and remote diagnostic ring buffers are explicitly allocated in 8 MB PSRAM to preserve scarce internal SRAM for MQTTS/HTTPS mbedTLS handshakes.

### 2.3 Hexagonal Architecture (Ports & Adapters)
The firmware isolates pure domain logic from hardware and transport details:

| Layer | Path | Responsibility |
| :--- | :--- | :--- |
| **Domain** | [`hub/include/domain/`](../hub/include/domain/) | Pure C++17 state & rules: `PointLedger`, `AntiCheatEngine`, `QuestBandRegistry`, `HeroProgression`, `EvolutionSync`, `Sha256`, `Thimg1` |
| **HAL Ports** | [`hub/include/hal/`](../hub/include/hal/) | Abstract interfaces: `IDisplayEngine`, `ICloudTransport`, `INfcReader`, `IAudioEngine`, `IStorageService`, `IOtaUpdateEngine` |
| **Application** | [`hub/src/app/TappyHeroesCoordinator.cpp`](../hub/src/app/TappyHeroesCoordinator.cpp) | Orchestrates NFC taps, quest cohort windows, desired-state consumption, and outbox draining |
| **Adapters** | [`hub/src/adapters/`](../hub/src/adapters/) | Concrete ESP32 implementations (`Esp32MqttCloudAdapter`, `LvglDisplayAdapter`, `Pn532NfcAdapter`, `Esp32OtaAdapter`, `NvsStorageAdapter`) |

---

## 3. Desktop Hardware Simulator (`sim/`)

To avoid slow flash-and-serial cycles for UI and distributed-protocol work, `sim/` compiles the **exact same `hub/include/domain/`, `hub/src/app/TappyHeroesCoordinator.cpp`, and LVGL v8 UI** into a native desktop binary using CMake and SDL2:
* **1:1 Glass Parity:** Renders the 480×320 hub glass in a desktop window where mouse clicks map to capacitive touch.
* **Deterministic Automation:** Supports stdin/FIFO NFC tag injection, headless/windowed execution, and real MQTTS/Mosquitto connectivity.
* **Shared Protocol Path:** Exercises the real coordinator JSON parser, outbox, and LVGL scenes rather than mocked stubs.

---

## 4. Companion PWA (`app/`)

Built with **React 19, TypeScript, Vite, Tailwind CSS, IndexedDB, and Three.js**:
* **Parent-Only Control Plane:** Manages household profiles, quests, NFC band pairing, AI Coach planning, and review approvals.
* **Offline-First Storage:** IndexedDB serves as the local source of truth (`household`, `quests`, `pointLedger`, `outbox`, `pets`), queuing mutations when offline and syncing automatically on reconnect.
* **3D Pet Arena (Three.js):** Interactive 3D pet stage with pre-generated and AI-evolved 3D GLB companions, dress-up gear, and voice-triggered skill performances.
* **In-Browser Audio Pipeline:** Uses the Web Audio API to record parent encouragement notes and downsample them client-side to **16 kHz, 16-bit mono WAV** before uploading to R2 for direct ESP32 I2S playback.

---

## 5. Distributed Sync & State Machines

### 5.1 Desired / Reported State Synchronization (SSOT)
State divergence between the PWA and Hub is prevented using a **Desired vs. Reported** model over MQTT:
* **Desired State (`HOUSEHOLD_STATE_SYNC`):** The PWA publishes the authoritative household snapshot (children, quests, band mappings, evolution art URLs, `configVersion`) within a strict **16 KiB** payload ceiling.
* **Anti-Entropy Handshake:** On connect or reconnect, `SYNC_HANDSHAKE_REQUEST` / `SYNC_HANDSHAKE_RESPONSE` reconciles `configVersion` and triggers a full sync only when out of date.
* **Reported Outcomes:** The Hub never mutates canonical point totals locally as an unverified authority; it publishes idempotent quest outcome events (`event_id` + `attempt`) via a persistent outbox until acknowledged.

### 5.2 Quest Lifecycle & Multi-Child Cohort
Quests support both solo and shared multi-child (`quest_id` cohort) execution on a single shared hub glass:

```mermaid
stateDiagram-v2
    [*] --> Scheduled : Parent creates quest (PWA)
    Scheduled --> Synced : HOUSEHOLD_STATE_SYNC -> Hub
    Synced --> Executing : Due time auto-wake or Hero Band tap
    Executing --> Executing : Sibling band tap joins shared cohort
    Executing --> Completed : Quest NFC / Hold-to-Finish
    Completed --> PendingReview : Hub publishes outcome (Outbox)
    PendingReview --> Approved : Parent approves (PointLedger credit)
```

### 5.3 Pairing v2 & Dual-Parent Single-Writer Lock
* **Cloudflare Durable Object (`HouseholdCoordinatorDO`):** Implemented in [`app/workers/householdCoordinatorDO.mjs`](../app/workers/householdCoordinatorDO.mjs) and [`app/workers/householdCoordinatorCore.mjs`](../app/workers/householdCoordinatorCore.mjs), providing strongly consistent claim/pair leases, nonce-gated hub ownership, and a single-writer edit lock so two parents cannot overwrite each other's household edits concurrently.

---

## 6. Edge AI & Media Pipeline (`workers/`, `scripts/cdn/`)

All third-party AI and storage credentials live exclusively in Cloudflare Worker secrets—never in the PWA bundle or ESP32 firmware:
* **`workers/gemini-gateway/`:** OpenAI-compatible proxy for Gemini text (AI Coach, quest classification) and image/3D pipelines (2.5D character plates, optional Meshy/Tripo 3D pet generation).
* **`workers/coach-gateway/` & `workers/meta-model-gateway/`:** Pluggable upstream LLM/image gateways behind bearer-token authentication.
* **`scripts/cdn/voice-upload-worker.js` & `ota-cdn-worker.js`:** Authenticated `PUT` endpoints writing parent voice notes and firmware binaries to **Cloudflare R2**, with public `GET` URLs consumed by the ESP32-S3.

---

## 7. Security & OTA Firmware Updates

* **Zero Client Secrets:** Provider keys (`GEMINI_API_KEY`, `META_MODEL_API_KEY`, `UPLOAD_TOKEN`) remain server-side in Cloudflare Workers.
* **Transport Security:** MQTTS (`:8883`) on ESP32 uses the mbedTLS certificate bundle (`arduino_esp_crt_bundle_attach`); PWA uses WSS (`:8084`) with fail-closed auth in production builds.
* **Owner-Gated Admin Commands:** Destructive hub commands (`factory_reset`, reclaim) require owner/nonce verification.
* **Signed Firmware & OTA:** [`scripts/security/`](../scripts/security/) provides ECDSA key generation, firmware signing (`pio_sign_firmware.py`), and verification alongside ESP32 Secure Boot / Flash Encryption guidelines ([`docs/security/secure_boot_and_flash_encryption.md`](./security/secure_boot_and_flash_encryption.md)). OTA deployments publish versioned binaries and manifests to R2 via [`scripts/ota/`](../scripts/ota/) and [`.github/workflows/ota-deploy.yml`](../.github/workflows/ota-deploy.yml).

---

## 8. Verification & Testing Strategy

| Layer | Runner / Tool | Scope |
| :--- | :--- | :--- |
| **Pre-Flight Invariants** | `node scripts/agent/check-invariants.mjs` | Blocks test assertion erosion, frozen domain/HAL mutations, and silent stubs (< 100 ms) |
| **Hub Native Unit Tests** | `pio test -e native` | C++17 domain logic, coordinator state machine, anti-cheat, ledger, SHA-256 |
| **PWA Unit Tests** | `cd app && npm test` (Vitest) | Domain ledgers, sync state, AI adapters, secret-leak guards |
| **System E2E Matrix** | `.github/workflows/system-e2e.yml` | Full-stack `sim` ↔ Mosquitto ↔ local `HouseholdCoordinatorDO` ↔ Playwright PWA (`pair-sync`, `nfc-lifecycle`, `dual-quest`, `empty-fanout`, `pwa-smoke`, `pair-v2-resilience`) |

---

## 9. Detailed Design Specs

For deep-dive protocol wire contracts and subsystem specs, see [`docs/README.md`](./README.md) and:
* [`tech-design/quest-system-architecture.md`](./tech-design/quest-system-architecture.md)
* [`tech-design/sync_desired_reported_architecture.md`](./tech-design/sync_desired_reported_architecture.md)
* [`tech-design/mqtt_protocol_vnext.md`](./tech-design/mqtt_protocol_vnext.md)
* [`tech-design/pairing-v2-architecture.md`](./tech-design/pairing-v2-architecture.md)
* [`tech-design/dual-parent-sync-lock-architecture.md`](./tech-design/dual-parent-sync-lock-architecture.md)
* [`tech-design/hardware_tech_design.md`](./tech-design/hardware_tech_design.md)
