# Tappy Heroes (Hero-Forge)

**A full-stack IoT, Embedded C++, Edge AI, and Progressive Web App platform** that turns daily kid routines into a physical-digital quest game—combining an **ESP32-S3 touchscreen NFC hub**, a **native SDL2 hardware simulator**, an **offline-first React + Three.js companion PWA**, and **Cloudflare Workers + Durable Objects**.

---

## Visual Showcase

| Hub Glass — Household Board | Hub Glass — Active Quest | Hub Glass — Celebration |
| :---: | :---: | :---: |
| ![Hub Household Board](docs/redesign/evidence/hub-01-household-board.png) | ![Hub Active Quest](docs/redesign/evidence/hub-02-doing-power-ring.png) | ![Hub Quest Complete](docs/redesign/evidence/hub-03-quest-complete.png) |

| Hub Glass — Pet Collection | Companion PWA — Parent Quests |
| :---: | :---: |
| ![Hub Pet Collection](docs/redesign/evidence/hub-04-collection.png) | ![Companion PWA Quests](docs/redesign/evidence/app-02-quests.jpg) |

---

## System Architecture

```mermaid
flowchart LR
    NFC["PN532 NFC\nHero Bands"] --> HUB["ESP32-S3 Hub\nLVGL v8 + C++17 Core"]
    SIM["SDL2 Desktop Sim\n(Shared C++ Core)"] <-->|"MQTTS / TCP"| MQTT["MQTTS / WSS Broker"]
    HUB <-->|"MQTTS :8883"| MQTT
    MQTT <-->|"WSS :8084"| PWA["Companion PWA\nReact + IndexedDB + Three.js"]
    PWA <-->|"HTTPS"| EDGE["Cloudflare Workers\nDurable Objects + AI Proxy + R2"]
    HUB -->|"HTTPS OTA & Media"| EDGE
```

> Deep dive: **[System & Technical Architecture (`docs/ARCHITECTURE.md`)](docs/ARCHITECTURE.md)**

---

## Key Engineering Highlights

* **Embedded C++17 Hexagonal Architecture & PSRAM Tuning (`hub/`):** Pure domain logic (`PointLedger`, `AntiCheatEngine`, `QuestBandRegistry`, `HeroProgression`) is decoupled from ESP32-S3 HAL adapters (`LvglDisplayAdapter`, `Esp32MqttCloudAdapter`, `Pn532NfcAdapter`). LVGL framebuffers, coordinator state, and diagnostics are offloaded to 8 MB PSRAM to keep internal SRAM free for mbedTLS MQTTS/HTTPS handshakes across dual-core FreeRTOS tasks.
* **1:1 Native Desktop Simulator (`sim/`):** Compiles the exact same C++17 domain, `TappyHeroesCoordinator`, and LVGL v8 UI into a native SDL2 binary via CMake—enabling instant desktop UI iteration and deterministic automated E2E testing without flashing hardware.
* **Distributed Desired/Reported Sync & Durable Objects:** Household state uses an anti-entropy handshake (`SYNC_HANDSHAKE_REQUEST`/`RESPONSE`), a 16 KiB `HOUSEHOLD_STATE_SYNC` snapshot budget, and an idempotent hub outbox. Multi-parent coordination and hub claiming are serialized by a Cloudflare Durable Object (`HouseholdCoordinatorDO`) with single-writer edit locks.
* **Zero-Secret Edge AI & Media Pipeline (`workers/`, `scripts/cdn/`):** All LLM, image generation, and R2 upload credentials stay server-side in Cloudflare Workers (`gemini-gateway`, `coach-gateway`, `voice-upload`, `ota-cdn`). The PWA downsamples parent voice notes in-browser via Web Audio API to **16 kHz 16-bit mono WAV** for direct ESP32 I2S playback.
* **Full-Stack Deterministic System E2E:** CI runs native C++ unit tests (`pio test -e native`), Vitest suites, a `<100ms` invariant pre-flight gate (`scripts/agent/check-invariants.mjs`), and real end-to-end Playwright + Mosquitto + SDL2 simulator + local Durable Object suites (`pair-sync`, `nfc-lifecycle`, `dual-quest`, `pwa-smoke`, `pair-v2-resilience`).

---

## Tech Stack

| Subsystem | Technologies |
| :--- | :--- |
| **Embedded Hub** | C++17, ESP32-S3 (WT32-SC01 Plus), PlatformIO, FreeRTOS, LVGL v8, LovyanGFX, PN532 NFC, I2S Audio, mbedTLS |
| **Desktop Simulator** | C++17, CMake, SDL2, LVGL v8 |
| **Companion PWA** | React 19, TypeScript, Vite, Tailwind CSS, Three.js, IndexedDB, Web Audio API, MQTT over WSS |
| **Cloud & Edge** | Cloudflare Workers, Durable Objects (`HouseholdCoordinatorDO`), Cloudflare R2, EMQX / Mosquitto MQTTS |
| **Tooling & QA** | Vitest, Playwright, PlatformIO Unity (`native`), Python, GitHub Actions |

---

## Repository Layout

```text
app/                 Companion PWA (React / TypeScript / Vite / IndexedDB / Three.js)
  workers/           Cloudflare Edge Worker + HouseholdCoordinatorDO Durable Object
hub/                 ESP32-S3 firmware (PlatformIO)
  include/domain/    Pure C++17 domain model
  include/hal/       Hardware abstraction ports
  src/app/           TappyHeroesCoordinator & diagnostics
  src/adapters/      ESP32 hardware, LVGL, MQTTS, & OTA adapters
  test/              Native C++17 & embedded unit tests
sim/                 Desktop hub window simulator (CMake + SDL2; shares hub C++ core)
workers/             AI proxy Workers (gemini-gateway, coach-gateway, meta-model-gateway)
scripts/             Asset codegen, ECDSA firmware signing, R2 OTA/voice CDN workers, System E2E
docs/                Architecture & technical design specifications (start at docs/ARCHITECTURE.md)
media/               Source art, audio banks, & character packs
pcb/                 Custom hardware KiCad / 3D assets
```

---

## Quick Start

> **Configuration:** Copy the example env files before running locally (`app/.env.example` → `app/.env.local`, `workers/gemini-gateway/.dev.vars.example` → `.dev.vars`, `secrets/mqtt.env.example` → `secrets/mqtt.env`, `sim/mqtt.env.example` → `sim/mqtt.env`). Never commit real credentials.

### Companion PWA
```bash
cd app
npm install
npm test
npm run build
```

### Native C++ Hub Unit Tests
```bash
pio test -e native
```

### ESP32-S3 Firmware (WT32-SC01 Plus)
```bash
pio run -e wt32-sc01-plus          # DEV build (Serial debug logs)
pio run -e wt32-sc01-plus-release  # RELEASE build (logs compiled out)
```

### Desktop Hub Simulator (SDL2)
```bash
cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release
cmake --build sim/build -j
```

### Pre-Flight Invariants & System E2E
```bash
node scripts/agent/check-invariants.mjs
# Full-stack E2E matrix (sim <-> Mosquitto <-> local DO <-> Playwright)
# See scripts/system-e2e/README.md and .github/workflows/system-e2e.yml
```

---

## Documentation

* **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)** — End-to-end technical & system architecture
* **[`docs/README.md`](docs/README.md)** — Index of canonical protocol, hardware, and UX specifications
* **[`docs/security/secure_boot_and_flash_encryption.md`](docs/security/secure_boot_and_flash_encryption.md)** — ESP32-S3 Secure Boot, Flash Encryption, and signed OTA guide

---

## License

Copyright (c) 2026 hphanvn. All rights reserved. See [`LICENSE`](LICENSE) — published strictly for portfolio review and technical evaluation; commercial use, modification, or redistribution is not permitted without written permission.
