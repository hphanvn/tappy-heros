# Tappy Heroes Companion PWA

This directory contains the production codebase for the **Tappy Heroes Companion Progressive Web Application (PWA)**, architected to run cross-platform on iOS, Android, macOS, and Windows without app-store dependencies or fees.

For the full Technical Design Document (TDD) and Product Requirements Document (PRD), refer to [`docs/app-design/system-architecture.md`](../docs/app-design/system-architecture.md).

## Parent UX

Primary navigation, assignment rules, copy tokens, and first-run checklist for the companion PWA:
[`docs/tech-design/app-parent-ux.md`](../docs/tech-design/app-parent-ux.md).

## Architectural Structure (Clean / Hexagonal)

```text
app/
├── package.json               # Modern React 19 + TypeScript + Vite + PWA dependencies
├── tsconfig.json              # Strict TypeScript compiler configuration
├── vite.config.ts             # Vite PWA with Workbox offline cache & manifest configuration
└── src/
    ├── domain/                # Pure TypeScript Domain Layer (Zero External Framework Dependencies)
    │   ├── entities/
    │   │   ├── PointLedger.ts # 100,000-Point Zero-Sum Closed Household Economy Ledger
    │   │   ├── ChildProfile.ts# COPPA/GDPR-K Strict Zero-PII Profile Entity
    │   │   ├── ChoreTask.ts   # Task State Machine, Cooldowns & Execution Models
    │   │   └── Household.ts   # Pseudonymous Tenant Household Entity
    │   └── ports/
    │       ├── IPointLedgerRepository.ts # Inverted Ledger Persistence Contract
    │       ├── IMqttBrokerClient.ts      # Cloud IoT Pub/Sub Interface
    │       └── IAudioRecorderPort.ts     # Voice Prompt Downsampler Interface
    └── adapters/              # Concrete Infrastructure Adapters
        ├── audio/
        │   └── WebAudioRecorder.ts       # In-browser 16kHz 16-bit Mono PCM Downsampler (ESP32 Safeguard)
        └── pwa/
            └── installPrompt.ts          # Storeless iOS Safari & Android Install Flow
```

## Key Engineering Features

1. **Storeless Progressive Web App (PWA):** Eliminates 15%–30% Apple/Google platform taxes by processing subscriptions directly via Stripe Elements.
2. **Zero-PII Compliance (COPPA / GDPR-K):** No legal names, phone numbers, schools, or geolocation. Children are identified strictly by internal UUIDs and local nicknames.
3. **Event-Sourced 100k Point Ledger:** Implements an append-only, zero-sum closed economy pegged to 100,000 points per child with atomic parent-child transfers and cycle resets.
4. **IoT Hardware Sync:** Communicates with the ESP32-S3 Hero Hub via an authoritative MQTT broker using WebSockets over TLS.
5. **In-Browser Audio Resampler:** Uses the Web Audio API to downsample high-bitrate microphone audio to 16kHz 16-bit Mono PCM WAV to protect the ESP32-S3's PSRAM from buffer overruns.

## Build modes (DEV / RELEASE)

| Mode | Commands | Behavior |
|---|---|---|
| **DEV** (default) | `npm run build`, `npm run build:dev`, `npm run dev` | Verbose `log.*` / console; `VITE_TH_BUILD=dev` |
| **RELEASE** | `npm run build:release` | Production minify; `console.log/info/debug/warn` silenced via `installDevConsole()` |

Prefer `import { log } from './lib/logger'` for diagnostics — do not add feature noise via raw `console.log`.

## Development Commands

```bash
# Install dependencies
npm install

# Start local development server (DEV)
npm run dev

# Build DEV bundle & PWA service worker (default for now)
npm run build

# Build RELEASE / store bundle (debug console gated)
npm run build:release

# Run unit tests
npm test
```

