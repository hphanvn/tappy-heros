# Kidoji / Tappy Heroes Companion Web Application
## Production Technical Design Document (TDD) & Product Requirements Document (PRD)

| Document Metadata | Specification |
| :--- | :--- |
| **Document Title** | Kidoji / Tappy Heroes Companion PWA: Master System Architecture |
| **Document Version** | 1.0.0 (Production Release / Enterprise RFC) |
| **Author** | Principal Software Architect & Lead Distributed Systems Engineer |
| **Status** | Historical master TDD — **kid reward canon moved** (see banner below) |
| **Target Platforms** | Cross-Platform PWA (iOS 16.4+, Android 10+, macOS, Windows 11) |
| **Hardware Counterpart** | ESP32-S3 Hero Hub (WT32-SC01 Plus, Dual-Core Xtensa LX7, 8MB PSRAM, 16MB Flash) |
| **Backend & Cloud Stack**| Node.js/TypeScript (Clean/Hexagonal Architecture), PostgreSQL 16, EMQX / AWS IoT Core |
| **Compliance Standard** | Strict Zero-PII (COPPA, GDPR-K, FERPA, California AB 2273 Age-Appropriate Design Code) |
| **Kid reward (live)** | [`pet-companion-gameplay.md`](../tech-design/pet-companion-gameplay.md) — Pet Arena ↔ Hub Collection |
| **Optional Muse plates** | [`ai-hero-evolution-architecture.md`](../tech-design/ai-hero-evolution-architecture.md) — celebration side path only |

> **2026-11 canon override:** Nest Egg / printable capsules / `capsule_delta` gameplay in this document is **retired**. Live kid reward is Pet Companion. Prefer [`../tech-design/`](../tech-design/) canon docs + [`../README.md`](../README.md) over sections below that conflict.

---

## 1. Executive Summary & Product Vision

**Tappy Heroes** (companion software historically branded Kidoji) is an educational gamification and habit-formation platform for children aged 3–12 and their parents.

The software platform translates physical-world habits verified on the **ESP32-S3 Hero Hub** (via NFC Quest Bands) into a pet-companion habit game on the glass + parent PWA, with optional educational curriculum surfaces.

### Strategic Architectural Objective: Storeless Progressive Web Application (PWA)
To ensure maximum business agility, zero app store review delays, and total immunity to Apple App Store and Google Play 15%–30% platform billing fees, the application is architected as an installable **Progressive Web Application (PWA)**:
1. **Zero App-Store Intermediary:** Direct-to-consumer delivery via modern web standards (`manifest.webmanifest`, Service Workers, W3C Web Push, CacheStorage API, IndexedDB).
2. **100% Retained Revenue:** SaaS subscriptions, digital battle passes ("Hero Pass"), physical NFC merchandise, and affiliate milestone purchases are processed directly via **Stripe Elements** and direct affiliate APIs with 0% platform tax.
3. **Instant Universal Deployment:** Features, OTA triggers, and bug fixes deploy globally across iOS, Android, and Desktop in seconds without waiting for platform review queues.

> [!IMPORTANT]
> ### Current Implementation Status (v1.0 Single-Household Pilot) — Read This First
> Most of this document describes the **target enterprise-scale architecture** (multi-tenant PostgreSQL, Redis, Stripe Connect, AWS IoT Core, a REST API backend). As of the `kiddoji.com` production deploy (2026-09), what is **actually running** is a deliberately smaller v1.0 pilot for a single household. Treat the rest of this doc as the long-term roadmap, and this box as ground truth for what exists today:
>
> | Concern | Enterprise Vision (rest of doc) | Actual v1.0 Implementation |
> |---|---|---|
> | Backend / API server | Node.js hexagonal microservices + PostgreSQL 16 + Redis | **None deployed.** The MQTT broker *is* the entire backend — there is no REST API, no database server. Client state lives in the PWA's IndexedDB and the Hub's NVS flash. |
> | MQTT broker | EMQX Enterprise cluster / AWS IoT Core, X.509 client certs, JWT bearer tokens | **EMQX Cloud Serverless** (free tier), single shared broker. Auth is a plain username/password pair over TLS — see [Esp32MqttCloudAdapter.cpp](../../src/Esp32MqttCloudAdapter.cpp) and [MqttWebSocketAdapter.ts](../../app/src/adapters/mqtt/MqttWebSocketAdapter.ts). No client certs, no JWT issuance backend yet (that's Phase 5 future work). |
> | Household / tenancy | Multi-tenant, parent accounts, OIDC auth | **Single hardcoded household** (`"hh-1"`, see `cloudAdapter` construction in [main.cpp](../../src/main.cpp)). No login, no OIDC, no multi-family support. |
> | Hub Wi-Fi & broker provisioning | SoftAP captive portal + BLE (§7.3 Phase 1) | **SoftAP captive portal implemented** for Wi-Fi (`WifiProvisioningPortal`: broadcasts `Kiddoji-Setup-XXXX`, DNS-hijack + HTML form, see [WifiProvisioningPortal.h](../../include/adapters/WifiProvisioningPortal.h)), started automatically on boot when no Wi-Fi is stored. MQTT broker URI/credentials still require **USB Serial CLI** (`MQTT <uri>`, `MQTTAUTH <user> <pass>`, `HOUSEHOLD <id>`) — no phone-driven flow for those yet. No BLE code exists. |
> | Hub claiming / pairing backend | `POST /api/v1/hubs/claim` REST endpoint | **Does not exist.** The Hub still renders the `app.kiddoji.com/setup?hub_id=...` QR code on boot, but there is no cloud claim API behind it — pairing today is manual (same household id on both sides). |
> | PWA hosting | Enterprise CDN + Edge WAF | **Cloudflare Pages** at `app.kiddoji.com` (auto-deployed from the `main` branch of `hphanvn/Tappy-Heroes`, build command `cd app && npm install && npm run build`, output `app/dist`). |
> | OTA firmware CDN | Multi-region enterprise CDN | **Cloudflare R2** bucket `tappyheroes-ota` behind `cdn.kiddoji.com`. Deployed via [scripts/ota/deploy_ota.sh](../../scripts/ota/deploy_ota.sh); triggered on the Hub via the serial `OTA <manifest_url>` command. |
> | Payments / video / affiliate (§8, §9) | Stripe Connect, Cloudflare Stream, Amazon PA-API | **Not built.** Remains aspirational future scope. |
>
> If you're reading this years from now and something in the sections below doesn't match the code, trust the code (and this table) over the prose.

---

## 2. End-to-End System Architecture

The distributed system consists of five distinct architectural tiers communicating over secure, encrypted protocols:
1. **PWA Client Layer:** Offline-first responsive SPA executing in browser sandboxes.
2. **Edge Delivery & Ingest Layer:** Anycast CDN, WAF, and Web Push Service.
3. **Authoritative Cloud Broker Layer:** Dual-protocol MQTT cluster (MQTTS for Hubs, MQTT over WebSockets for PWAs).
4. **Backend Application & Domain Services:** Hexagonal microservices managing the event-sourced ledger, creator marketplace, and affiliate triggers.
5. **IoT Hardware Tier:** Embedded FreeRTOS ESP32-S3 Hero Hub running physical NFC, capacitive touch, display animations, and audio output.

### 2.1 Complete Architectural Blueprint (Mermaid Diagram)

```mermaid
flowchart TB
    subgraph Client_PWA ["Client Layer: Tappy Heroes Companion PWA (Installable Mobile Web)"]
        UI["Mobile-First React 19 UI<br/>(Tailwind CSS + Lucide)"]
        SW["Service Worker<br/>(CacheStorage + Background Sync)"]
        IDB[("IndexedDB / SQLite WASM<br/>Offline Event Queue")]
        AudioWorklet["Web Audio API Worklet<br/>(16kHz 16-bit Mono PCM Downsampler)"]
        PushRecv["W3C Push Receiver<br/>(VAPID Subscription)"]
        StripeElem["Stripe Elements / Checkout<br/>(Zero App-Store Tax)"]
        VideoPlayer["Adaptive Video Engine<br/>(HLS / Mux / Cloudflare Stream)"]
        
        UI <--> SW
        UI <--> IDB
        UI --> AudioWorklet
        SW <--> PushRecv
        UI --> StripeElem
        UI --> VideoPlayer
    end

    subgraph Edge_Gateway ["Edge & Routing Layer"]
        CDN["CloudFront / Cloudflare Edge<br/>(Static Assets & Audio CDN)"]
        EdgeWAF["Edge WAF & Rate Limiting<br/>(OAuth 2.0 / OIDC Verification)"]
    end

    subgraph Cloud_Broker ["Authoritative Cloud Message Broker (EMQX / AWS IoT Core)"]
        MqttWSS["MQTT over WebSockets (WSS)<br/>Port 8084 (TLS 1.3)<br/>Topic: households/{h_id}/pwa/*"]
        MqttTLS["MQTTS Native TCP<br/>Port 8883 (mTLS / X.509)<br/>Topic: households/{h_id}/hubs/{hub_id}/*"]
        BrokerCore["Cluster Message Routing Core &<br/>Message Retention Engine"]
        
        MqttWSS <--> BrokerCore
        MqttTLS <--> BrokerCore
    end

    subgraph Backend_Services ["Hexagonal Backend Microservices (Node.js / Go)"]
        LedgerSvc["Event-Sourced Ledger Engine<br/>(100,000 Pts Closed Economy)"]
        AuditWorker["Parental Audit & Auto-Approval Worker<br/>(Midnight Settlement Cron)"]
        AudioTranscoder["Audio Memo Pipeline & S3 Storage<br/>(ESP32 Memory Safeguard)"]
        CreatorSvc["Creator Marketplace & Video Gateway<br/>(Stripe Connect Revenue Share)"]
        AffiliateSvc["Milestone Affiliate Engine<br/>(Amazon PA-API Price Tracker)"]
        PushDispatcher["Web Push Dispatcher<br/>(RFC 8030 / RFC 8291 VAPID)"]
    end

    subgraph Persistence_Layer ["Authoritative Storage Layer"]
        PG[("PostgreSQL 16 Enterprise<br/>- Append-Only Event Ledger<br/>- Zero-PII User Namespaces<br/>- Task Schedules & Catalogs")]
        S3[("AWS S3 / Cloudflare R2<br/>- 16kHz PCM WAV Audio Memos<br/>- 2D Transcoded Spritesheets")]
        Redis[("Redis Cluster<br/>- Session Cache & Idempotency Keys<br/>- Rate Limiting Tokens")]
    end

    subgraph Hardware_IoT ["IoT Hardware Tier: ESP32-S3 Hero Hub (WT32-SC01 Plus)"]
        ESP_Core["ESP32-S3 Dual-Core Xtensa LX7<br/>(FreeRTOS SMP, 8MB PSRAM)"]
        PN532["PN532 NFC Module<br/>(HSU UART2 @ 115200)"]
        MAX98357A["MAX98357A I2S DAC / Amp<br/>(16kHz Mono Speaker)"]
        LCD_Panel["ST7796S 3.5' Parallel LCD<br/>(LVGL v8 @ 35 FPS)"]
        NvsStorage["NVS / SPIFFS Local Ledger<br/>(Offline Cooldown & Anti-Cheat)"]
        
        ESP_Core <--> PN532
        ESP_Core --> MAX98357A
        ESP_Core --> LCD_Panel
        ESP_Core <--> NvsStorage
    end

    subgraph External_APIs ["External Enterprise Integrations"]
        GoogleApple["Google & Apple OIDC<br/>(Federated Zero-PII Auth)"]
        StripeCore["Stripe API & Connect<br/>(Subscriptions & Educator Payouts)"]
        AmazonAPI["Amazon Product Advertising API<br/>(Dynamic Milestone Commerce)"]
        StreamCDN["Cloudflare Stream / Mux<br/>(Adaptive HLS Video CDN)"]
    end

    %% Inter-tier connections
    UI <-- "HTTPS / WSS" --> EdgeWAF
    EdgeWAF --> Backend_Services
    SW <-- "Cache Sync" --> CDN
    
    UI <-- "WSS (Port 8084)" --> MqttWSS
    ESP_Core <-- "MQTTS (Port 8883)" --> MqttTLS
    
    BrokerCore <--> LedgerSvc
    BrokerCore <--> AudioTranscoder
    BrokerCore <--> AuditWorker
    
    LedgerSvc --> PG
    LedgerSvc --> Redis
    AuditWorker --> PG
    AuditWorker --> PushDispatcher
    AudioTranscoder --> S3
    CreatorSvc --> PG
    CreatorSvc --> StripeCore
    CreatorSvc --> StreamCDN
    AffiliateSvc --> AmazonAPI
    AffiliateSvc --> PushDispatcher
    PushDispatcher --> PushRecv
    
    UI --> GoogleApple
    UI --> StripeCore
    VideoPlayer --> StreamCDN
```

---

## 3. Application Delivery & Cross-Platform Client Architecture

### 3.1 PWA Core Stack & Storeless Distribution Engine

The client is built using a modern, reactive TypeScript SPA stack optimized for zero-overhead mobile execution:
* **Core Framework:** React 19 + Vite + TypeScript.
* **Styling & Design System:** Tailwind CSS with a strict mobile-first viewport design system adhering to the 480×320 dark mythic palette of the hardware Hub (Pitch Black `#000000`, Obsidian `#0D1117`, Slate `#161B22`, Mythic Gold `#F59E0B`, Radiant Emerald `#10B981`, Cyber Blue `#38BDF8`).
* **Service Worker Engine:** Custom Workbox service worker (`sw.ts`) providing `Stale-While-Revalidate` for application shell and static assets, and `Cache-First` for creator video thumbnails and audio cues.

#### Storeless Installation Prompt Engine (`InstallPromptManager`)
Because Apple iOS Safari does not fire the standard `beforeinstallprompt` event available in Chromium browsers, the PWA implements an intelligent heuristic engine:

```typescript
// app/src/infrastructure/pwa/InstallPromptManager.ts
export type PlatformType = 'ios' | 'android' | 'desktop' | 'standalone';

export class InstallPromptManager {
  private deferredPrompt: any = null;

  public detectPlatform(): PlatformType {
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches 
      || (window.navigator as any).standalone === true;
    if (isStandalone) return 'standalone';

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(userAgent);
    const isAndroid = /android/.test(userAgent);

    if (isIos) return 'ios';
    if (isAndroid) return 'android';
    return 'desktop';
  }

  public registerInstallPrompt(callback: (canPrompt: boolean) => void): void {
    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.deferredPrompt = e;
      callback(true);
    });
  }

  public async triggerAndroidInstall(): Promise<boolean> {
    if (!this.deferredPrompt) return false;
    this.deferredPrompt.prompt();
    const { outcome } = await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;
    return outcome === 'accepted';
  }
}
```

* **iOS Guided Onboarding:** When `detectPlatform() === 'ios'`, the PWA renders an interactive overlay illustrating the two-step Safari installation:
  1. Tap the Safari **Share** icon (`square.and.arrow.up`).
  2. Tap **"Add to Home Screen"** (`plus.app`).
  3. Explains user benefits: Fullscreen UI, offline habit access, and **instant bedtime/recap push notifications** (enabled natively since iOS 16.4 for standalone Home Screen PWAs).

### 3.2 W3C Web Push Notification Engine (RFC 8030 / RFC 8291)

The PWA delivers critical habit lifecycle alerts across Android, Windows, macOS, and iOS 16.4+ using the standard W3C Push API and VAPID key pairs:
* **VAPID Key Generation:** Elliptic Curve P-256 public/private key pair. The public key is embedded in client code; the private key is held exclusively in cloud secrets.
* **Subscription Management:** On successful parental onboarding, the browser requests push permission and subscribes to the browser's push service (Apple APNs Web Push / Google FCM Web Push). The client dispatches the generated `PushSubscription` (Endpoint, `p256dh` key, `auth` secret) to the backend database.

#### Push Notification Event Types
1. `DAILY_AUDIT_READY` (Triggered at 8:00 PM local time): *"Leo finished 4 habits today. Review before midnight auto-approval."*
2. `MILESTONE_UNLOCKED` (Instantaneous on point threshold): *"10,000 points reached! Ignis the Phoenix evolved to Rank 2."*
3. `AFFILIATE_REWARD_ALERT` (Milestone reached): *"Leo unlocked the 50,000 point reward goal! Tap to review the pre-selected LEGO set."*
4. `HUB_OFFLINE_WARNING`: *"Hero Hub in Leo's bedroom lost Wi-Fi connection over 3 hours ago."*

---

## 4. Hexagonal Domain Architecture & Clean Ports

To guarantee long-term testability, framework independence, and zero vendor lock-in, all business rules reside inside a pure TypeScript **Domain Layer** with zero imports from React, Vite, Axios, Firebase, or external cloud SDKs.

```
app/
├── src/
│   ├── domain/                         # Pure TypeScript (Zero Framework Dependencies)
│   │   ├── entities/
│   │   │   ├── PointLedger.ts          # Append-only double-entry financial ledger
│   │   │   ├── ChildProfile.ts         # Zero-PII child representation
│   │   │   ├── Household.ts            # Anonymous household tenant boundary
│   │   │   ├── ChoreTask.ts            # Habit state machine & cooldowns
│   │   │   └── MilestoneReward.ts      # 10k interval reward progression
│   │   ├── ports/
│   │   │   ├── IPointLedgerRepository.ts
│   │   │   ├── IChoreTaskRepository.ts
│   │   │   ├── IChildProfileRepository.ts
│   │   │   ├── IMqttBrokerClient.ts
│   │   │   ├── IAudioRecorderPort.ts
│   │   │   ├── IPushNotificationPort.ts
│   │   │   └── IPaymentGatewayPort.ts
│   │   └── services/
│   │       ├── PointCalculationService.ts
│   │       └── ParentalAuditService.ts
│   ├── infrastructure/                 # Concrete Adapters & External Clients
│   │   ├── persistence/
│   │   │   ├── PostgresLedgerAdapter.ts
│   │   │   └── IndexedDbOfflineCacheAdapter.ts
│   │   ├── mqtt/
│   │   │   └── MqttWebSocketAdapter.ts
│   │   ├── audio/
│   │   │   └── WebAudioWorkletDownsampler.ts
│   │   └── pwa/
│   │       ├── InstallPromptManager.ts
│   │       └── PushNotificationManager.ts
│   └── ui/                             # Presentation Layer (React 19, Tailwind)
│       ├── components/
│       ├── pages/
│       └── hooks/
```

### 4.1 Core Domain Entity Contracts

```typescript
// app/src/domain/entities/PointLedger.ts
export type LedgerEntryType = 
  | 'CHORE_EARNED' 
  | 'OVERNIGHT_REVOKE' 
  | 'BONUS_AWARD' 
  | 'CYCLE_SETTLEMENT_RESET';

export interface LedgerTransaction {
  id: string; // UUIDv4
  householdId: string;
  childId: string;
  entryType: LedgerEntryType;
  pointsDelta: number; // Positive for child credit, negative for debit
  runningChildBalance: number;
  runningParentBalance: number;
  taskId?: string;
  reason: string;
  idempotencyKey: string;
  createdAt: number; // Unix Epoch Milliseconds
}

export class PointLedger {
  public static readonly TOTAL_HOUSEHOLD_ECONOMY = 100000;

  constructor(
    public readonly childId: string,
    public readonly householdId: string,
    private _childBalance: number,
    private _parentBalance: number,
    private _cycleIndex: number
  ) {
    if (_childBalance + _parentBalance !== PointLedger.TOTAL_HOUSEHOLD_ECONOMY) {
      throw new Error(`Economy Invariant Violated: Total points must equal ${PointLedger.TOTAL_HOUSEHOLD_ECONOMY}`);
    }
  }

  public get childBalance(): number { return this._childBalance; }
  public get parentBalance(): number { return this._parentBalance; }
  public get cycleIndex(): number { return this._cycleIndex; }

  public applyChoreReward(taskId: string, points: number, idempotencyKey: string): LedgerTransaction {
    if (points <= 0) throw new Error("Points reward must be positive");
    if (this._parentBalance < points) {
      points = this._parentBalance; // Clamp to available pool
    }

    this._parentBalance -= points;
    this._childBalance += points;

    return {
      id: crypto.randomUUID(),
      householdId: this.householdId,
      childId: this.childId,
      entryType: 'CHORE_EARNED',
      pointsDelta: points,
      runningChildBalance: this._childBalance,
      runningParentBalance: this._parentBalance,
      taskId,
      reason: `Chore completion verified: ${taskId}`,
      idempotencyKey,
      createdAt: Date.now()
    };
  }

  public revokeChore(taskId: string, points: number, reason: string, idempotencyKey: string): LedgerTransaction {
    if (points <= 0) throw new Error("Revocation points must be positive");
    const pointsToDeduct = Math.min(this._childBalance, points);

    this._childBalance -= pointsToDeduct;
    this._parentBalance += pointsToDeduct;

    return {
      id: crypto.randomUUID(),
      householdId: this.householdId,
      childId: this.childId,
      entryType: 'OVERNIGHT_REVOKE',
      pointsDelta: -pointsToDeduct,
      runningChildBalance: this._childBalance,
      runningParentBalance: this._parentBalance,
      taskId,
      reason: `Parental audit revocation: ${reason}`,
      idempotencyKey,
      createdAt: Date.now()
    };
  }

  public executeCycleSettlement(): LedgerTransaction {
    if (this._childBalance < PointLedger.TOTAL_HOUSEHOLD_ECONOMY) {
      throw new Error("Cycle settlement can only occur when child balance reaches 100,000 points");
    }

    const resetDelta = -this._childBalance;
    this._childBalance = 0;
    this._parentBalance = PointLedger.TOTAL_HOUSEHOLD_ECONOMY;
    this._cycleIndex += 1;

    return {
      id: crypto.randomUUID(),
      householdId: this.householdId,
      childId: this.childId,
      entryType: 'CYCLE_SETTLEMENT_RESET',
      pointsDelta: resetDelta,
      runningChildBalance: 0,
      runningParentBalance: PointLedger.TOTAL_HOUSEHOLD_ECONOMY,
      reason: `Cycle ${this._cycleIndex - 1} Completed. 100,000 point ceiling achieved. Economy replenished.`,
      idempotencyKey: `cycle_settlement_${this.childId}_${this._cycleIndex}`,
      createdAt: Date.now()
    };
  }
}
```

### 4.2 Port Interfaces (Dependency Inversion)

```typescript
// app/src/domain/ports/IPointLedgerRepository.ts
export interface IPointLedgerRepository {
  getLedger(householdId: string, childId: string): Promise<PointLedger>;
  recordTransaction(tx: LedgerTransaction): Promise<void>;
  getTransactionHistory(childId: string, limit: number, offset: number): Promise<LedgerTransaction[]>;
}

// app/src/domain/ports/IMqttBrokerClient.ts
export interface IMqttBrokerClient {
  connect(jwtToken: string): Promise<void>;
  disconnect(): Promise<void>;
  subscribe(topic: string, handler: (payload: Uint8Array) => void): Promise<void>;
  publish(topic: string, payload: Uint8Array, qos?: 0 | 1 | 2): Promise<void>;
  isConnected(): boolean;
}
```

---

## 5. Zero-PII Privacy & Child Safety (COPPA & GDPR-K Compliance)

Tappy Heroes treats data minimization as a core security boundary rather than a compliance afterthought.

### 5.1 Identity & Household Namespace Segregation
1. **No Real Parent Identifiers:** The platform integrates federated OAuth 2.0 / OIDC (Google Sign-In and Apple Sign-In via Web JS SDK). The backend records only the opaque sub identifier (`oauth_sub: VARCHAR(128)`) and an email hash strictly for account recovery and Stripe billing receipts.
2. **Anonymous Household Pseudonyms:** Households are designated solely by a parent-chosen alias (e.g., `"The Phan Family"`, `"Dragon Slayers"`).
3. **Child Profile Isolation:**
   * Unique identifier: Internal random `UUIDv4`.
   * Nickname: Local display handle (`"Leo"`, `"Sparky"`).
   * Age Bracket: Discretized enum (`EARLY_3_5`, `PRIMARY_6_8`, `PRETEEN_9_12`).
   * **Strictly Prohibited Fields:** No legal names, dates of birth, school names, physical home addresses, GPS coordinates, or biometric voiceprints.

### 5.2 Cryptographic / Cognitive Parental Gate
Under FTC COPPA Section 312.5 and Apple App Store Review Guideline 1.3 (Kids Category parity), any action that initiates external navigation, alters economic point balances, or modifies billing requires parental verification.

```mermaid
flowchart TD
    A[User attempts sensitive action:<br/>Stripe Checkout / Balance Edit / Outbound Link] --> B{Gate Mode}
    B -- Standard (Default) --> C[Generate Arithmetic Challenge<br/>Multiplication / Division of 2-digit numbers<br/>e.g. 17 × 4 = ?]
    B -- High Security --> D[WebAuthn Biometric Prompt /<br/>Re-Authentication Token]
    C --> E{User Submits Answer within 20s?}
    E -- Correct --> F[Issue Ephemeral Parental Gate JWT<br/>Validity: 5 minutes]
    E -- Incorrect / Timeout --> G[Abort Action & Lock Gate for 60s]
    D --> H{Biometric Authenticated?}
    H -- Success --> F
    H -- Fail --> G
    F --> I[Execute Sensitive Business Logic]
```

---

## 6. Gamification Economy & Event-Sourced Point Ledger

### 6.0 Single source of truth (kid points)

| Layer | Store | Role |
|---|---|---|
| **Authority** | PWA `PointLedger` **per child** (IndexedDB `ledger_balances`) | Closed economy; all credits/revokes/cycle settles |
| **Hub mirror** | `AppState` / `ChildProfile.currentPoints` | Only hub store for kid coins; LCD Dashboard binds this |
| **Wire** | `HOUSEHOLD_STATE_SYNC.children[].current_points` | Full replace of hub balances (authoritative after ACK) |
| **Wire (audit)** | `points/reconcile` + `child_id` + `authoritative_child_balance` | Silent patch of one child’s AppState balance |

`HeroProfile.totalPoints` is **deprecated** for kid UI (legacy RPG field / NVS only). Hub coin labels must never read it.

### 6.1 Zero-Sum Closed Economy (100,000 Point Ceiling)

Traditional gamification apps suffer from uncontrolled point inflation, rendering rewards meaningless over time. Tappy Heroes implements an **immutable, zero-sum, closed household economy**:

$$\text{Balance}_{\text{Parent}} + \text{Balance}_{\text{Child}} = 100,000 \quad (\forall t)$$

* **Initial State:** Parent Pool = 100,000 pts; Child Balance = 0 pts.
* **Chore Completion:** Atomic transfer of $P$ points from Parent Pool to Child Balance.
* **Overnight Revocation:** Atomic transfer of $P$ points back from Child Balance to Parent Pool.
* **Cycle Victory Settlement:** When Child Balance reaches exactly $100,000 \text{ pts}$:
  * Major celebration triggered on physical Hub LCD screen and PWA.
  * Settlement transaction executed: Child balance resets to 0; Parent pool replenishes to 100,000.
  * Lifetime Cycle Counter (`cycle_index`) increments by 1.

### 6.2 Milestone Tiers & Verification Queue

Milestones trigger rewards at exact 10,000-point intervals:

| Milestone Level | Point Threshold | Virtual Reward (Instant) | Real-World Contextual Affiliate Trigger |
| :---: | :---: | :--- | :--- |
| **Tier 1** | 10,000 pts | Rank 1 Bronze Badge + Sound Pack | Custom Certificate of Achievement (PDF download) |
| **Tier 2** | 20,000 pts | Companion Avatar Pet Accessory | Book / Educational Comic Reward Link |
| **Tier 3** | 30,000 pts | Silver Hero Shield LCD Frame | Science Experiment Kit / Art Supply Set |
| **Tier 4** | 40,000 pts | Mythic Dashboard Theme (Nebula) | Board Game / STEM Building Kit |
| **Tier 5** | 50,000 pts | **Major Mid-Cycle Evolution** | **Mid-Tier Physical Milestone (LEGO Set, Scooter)** |
| **Tier 6** | 60,000 pts | Golden Phoenix Avatar Unlock | Educational Robotics / Coding Kit |
| **Tier 7** | 70,000 pts | Mythic Celebration Chime Cue | Sports Equipment / Rollerblades |
| **Tier 8** | 80,000 pts | Celestial Dashboard Background | Family Outing / Theme Park Voucher |
| **Tier 9** | 90,000 pts | Diamond Guardian RPG Title | Musical Instrument / Advanced Craft Kit |
| **Tier 10** | **100,000 pts** | **Grand Champion Crown & Cycle Reset**| **Grand Milestone Fulfillment (Bicycle, Tablet)** |

#### End-of-Day Asynchronous Audit Workflow
1. Child scans NFC band on Hub after brushing teeth.
2. Hub immediately plays positive chime and renders local visual reward (zero latency).
3. Record pushed to cloud with status `PENDING_APPROVAL`.
4. At 8:00 PM local time, parent receives a consolidated Web Push notification summarizing the day's tasks.
5. If teeth were not brushed, parent taps **"Revoke"** with reason `"Teeth not brushed"`.
6. Points are silently deducted overnight.
7. Unreviewed tasks automatically finalize and commit at 00:00:00 local time via background cron.

---

## 7. IoT Hardware Sync & In-Browser Audio Pipeline

### 7.1 Authoritative Cloud Broker & MQTT Protocols

Because browsers are sandboxed and cannot initiate direct UDP broadcasts or TCP socket connections on local LANs without browser extensions, all PWA-to-Hub communications are brokered through an enterprise MQTT cluster (e.g., **EMQX Enterprise** or **AWS IoT Core**):

* **Hub Connection:** Native MQTTS on TCP Port 8883 (TLS 1.3 with X.509 device certificates burned during factory provisioning).
* **PWA Client Connection:** MQTT over Secure WebSockets (`wss://`) on Port 8084 authenticated via ephemeral JWT bearer tokens.

> [!NOTE]
> **v1.0 reality:** the X.509 client-certificate and JWT bearer token auth described above is the enterprise-scale target, not what's deployed. The running v1.0 pilot uses a single **EMQX Cloud Serverless** broker with plain username/password authentication over TLS on both the Hub (`Esp32MqttCloudAdapter::setCredentials()`, persisted to NVS) and the PWA (`VITE_MQTT_USERNAME`/`VITE_MQTT_PASSWORD`). The Hub verifies the broker's TLS certificate against a **pinned CA certificate** (EMQX Cloud's issuing CA, embedded as `TAPPYHEROES_EMQX_CA_CERT` in [Esp32MqttCloudAdapter.cpp](../../src/Esp32MqttCloudAdapter.cpp)) — the Arduino-ESP32 bundled Mozilla CA store (`arduino_esp_crt_bundle_attach`) was tried first but failed to initialize on-device (`esp_crt_bundle.c: Failed to attach bundle`), so a pinned single cert is used instead. See the status table in §1 for the full picture.

#### Topic Topology & Wire Contracts

```text
households/{household_id}/
├── hubs/{hub_id}/
│   ├── telemetry        (Hub -> Cloud: Periodic health, battery, Wi-Fi RSSI)
│   ├── tasks/inbound    (Hub -> Cloud: Real-time NFC tag scan events)
│   ├── tasks/outbound   (Cloud -> Hub: Habit catalog updates & schedule sync)
│   ├── points/reconcile (Cloud -> Hub: Silent overnight revocations & balance sync)
│   ├── setup            (Bidirectional: new_band_scanned from Hub, band_assigned from Cloud/PWA)
│   └── audio/prompt     (Cloud -> Hub: Voice prompt audio memo dispatch)
└── pwa/
    ├── events           (Cloud -> PWA: Unified state change stream for open tabs)
    └── commands         (PWA -> Cloud: Task approval, manual point awards, voice memo dispatch)
```

### 7.2 Web Audio API 16kHz 16-bit Mono Downsampling Pipeline

#### The Embedded Memory Safeguard Constraint
The ESP32-S3 Hero Hub features 8MB of Octal PSRAM and drives a MAX98357A I2S mono Class-D amplifier. If the PWA uploaded standard browser audio (48kHz, 32-bit Float Stereo @ 1,536 kbps), streaming it to the microcontroller would rapidly deplete DMA buffers, trigger heap fragmentation, and cause audio stuttering.

To protect hardware stability, the PWA executes an in-browser downsampling pipeline via the **Web Audio API (`AudioContext` + `AudioWorklet`)** that converts audio at the point of capture into **16-bit Mono, 16kHz Little-Endian PCM WAV**:

```typescript
// app/src/infrastructure/audio/WebAudioWorkletDownsampler.ts
export class WebAudioWorkletDownsampler {
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private pcmChunks: Int16Array[] = [];

  public async startRecording(): Promise<void> {
    this.pcmChunks = [];
    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        sampleRate: 48000,
        echoCancellation: true,
        noiseSuppression: true
      }
    });

    this.audioContext = new AudioContext({ sampleRate: 48000 });
    const source = this.audioContext.createMediaStreamSource(this.mediaStream);

    // Register inline AudioWorkletProcessor for downsampling
    const workletCode = `
      class DownsamplerProcessor extends AudioWorkletProcessor {
        constructor() {
          super();
          this.targetSampleRate = 16000;
          this.sourceSampleRate = 48000;
          this.ratio = this.sourceSampleRate / this.targetSampleRate; // 3:1 downsampling
        }

        process(inputs, outputs, parameters) {
          const input = inputs[0];
          if (!input || !input[0]) return true;
          const inputChannel = input[0];
          
          const outputLength = Math.floor(inputChannel.length / this.ratio);
          const pcm16 = new Int16Array(outputLength);

          for (let i = 0; i < outputLength; i++) {
            const inputIndex = Math.floor(i * this.ratio);
            // Clamp float [-1.0, 1.0] to signed 16-bit integer [-32768, 32767]
            let sample = Math.max(-1, Math.min(1, inputChannel[inputIndex]));
            pcm16[i] = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
          }

          this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
          return true;
        }
      }
      registerProcessor('downsampler-processor', DownsamplerProcessor);
    `;

    const blob = new Blob([workletCode], { type: 'application/javascript' });
    const workletUrl = URL.createObjectURL(blob);
    await this.audioContext.audioWorklet.addModule(workletUrl);

    this.workletNode = new AudioWorkletNode(this.audioContext, 'downsampler-processor');
    this.workletNode.port.onmessage = (e: MessageEvent) => {
      this.pcmChunks.push(new Int16Array(e.data));
    };

    source.connect(this.workletNode);
  }

  public async stopRecording(): Promise<Uint8Array> {
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach(t => t.stop());
    }
    if (this.audioContext) {
      await this.audioContext.close();
    }

    // Concatenate PCM buffers and encode RIFF WAV header
    const totalSamples = this.pcmChunks.reduce((acc, c) => acc + c.length, 0);
    const combinedPcm = new Int16Array(totalSamples);
    let offset = 0;
    for (const chunk of this.pcmChunks) {
      combinedPcm.set(chunk, offset);
      offset += chunk.length;
    }

    return this.encodeWav(combinedPcm, 16000);
  }

  private encodeWav(samples: Int16Array, sampleRate: number): Uint8Array {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);

    // RIFF chunk descriptor
    this.writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    this.writeString(view, 8, 'WAVE');

    // fmt sub-chunk (PCM format)
    this.writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
    view.setUint16(20, 1, true);  // AudioFormat (1 = Linear PCM)
    view.setUint16(22, 1, true);  // NumChannels (1 = Mono)
    view.setUint32(24, sampleRate, true); // SampleRate (16000)
    view.setUint32(28, sampleRate * 2, true); // ByteRate (16000 * 1 channel * 2 bytes)
    view.setUint16(32, 2, true);  // BlockAlign (1 channel * 2 bytes)
    view.setUint16(34, 16, true); // BitsPerSample (16-bit)

    // data sub-chunk
    this.writeString(view, 36, 'data');
    view.setUint32(40, samples.length * 2, true);

    // Write PCM samples (Little Endian)
    const byteView = new Int16Array(buffer, 44, samples.length);
    byteView.set(samples);

    return new Uint8Array(buffer);
  }

  private writeString(view: DataView, offset: number, string: string): void {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }
}
```

* **Bandwidth & Payload Savings:** A 10-second high-bitrate stereo recording is compressed from 1.9 MB down to **320 KB** of pure 16kHz mono WAV, streamed directly to S3 and signaled to the Hub for immediate DMA playback.

### 7.3 Zero-Friction Hardware Onboarding & Hub-Side Tap-to-Assign

Bringing a physical smart IoT hub and passive NFC accessories into a family home requires zero friction. Traditional consumer hardware onboarding suffers from high drop-off rates due to Bluetooth pairing failures, mobile app store installation fatigue, and Apple WebKit's strict sandboxing constraints (notably the total blocking of the W3C Web NFC API in iOS Safari).

Kidoji resolves these friction points through an integrated 3-phase onboarding sequence combining **SoftAP Captive Portal provisioning**, **App-Store-Free PWA installation**, and **Hub-Side Hardware "Tap-to-Assign"** wristband provisioning.

> [!NOTE]
> **v1.0 reality:** Phase 1 (SoftAP + captive portal) is **implemented** — see [WifiProvisioningPortal.h](../../include/adapters/WifiProvisioningPortal.h) (`DNSServer` + `WebServer`, broadcasts `Kiddoji-Setup-XXXX`, serves an HTML form with a live Wi-Fi scan list). The `POST /api/wifi/save` endpoint in the diagram below is actually `POST /save` served by the Hub itself (not a cloud API). The `/api/v1/hubs/claim` backend in Phase 2 below is **not implemented** — the Hub still displays the same QR code and the same MQTT `setup` topic flow (Phase 3, "Tap-to-Assign") works exactly as documented, but there is no cloud claim API behind the QR code yet; pairing today is manual (same household id on both sides).

```mermaid
sequenceDiagram
    autonumber
    actor Parent
    participant Phone as Parent Smartphone (Safari / Chrome)
    participant Hub as ESP32-S3 Hero Hub
    participant Cloud as Cloud MQTT & API Backend
    actor Child

    rect rgb(240, 245, 255)
    Note over Parent,Hub: Phase 1: Wi-Fi Provisioning via SoftAP (No Bluetooth)
    Hub->>Hub: First Boot: No Wi-Fi NVS credentials detected
    Hub->>Hub: Launch SoftAP (SSID: "Kidoji-Setup-XXXX", IP: 192.168.4.1) & DNS Server
    Parent->>Hub: Connects phone Wi-Fi to "Kidoji-Setup-XXXX"
    Hub-->>Phone: DNS Hijack triggers OS Captive Network Assistant (CNA)
    Phone->>Parent: Renders Wi-Fi Selection Portal (Scans local SSIDs)
    Parent->>Phone: Selects Home Wi-Fi SSID & enters Passphrase
    Phone->>Hub: POST /api/wifi/save { ssid: "HomeNet", pass: "Secret123" }
    Hub->>Hub: Store credentials in NVS, switch to WIFI_MODE_STA
    Hub->>Hub: Connect to Home Wi-Fi & establish TLS MQTTS connection
    end

    rect rgb(245, 255, 240)
    Note over Parent,Cloud: Phase 2: App-Store-Free PWA Installation & Pairing
    Hub->>Hub: Render 3.5" LCD Setup Screen with High-Contrast QR Code
    Note over Hub: URL: https://app.kiddoji.com/setup?hub_id=HF-HUB-4A1B&claim_token=TK-8891
    Parent->>Hub: Scans QR Code with native phone Camera app
    Hub-->>Phone: Opens URL directly in Safari / Chrome (Zero App Store friction)
    Phone->>Parent: Displays "Add to Home Screen" Install Banner & Guides A2HS
    Parent->>Phone: Taps "Add to Home Screen" -> Launches installed Standalone PWA
    Phone->>Cloud: POST /api/v1/hubs/claim { hub_id: "HF-HUB-4A1B", claim_token: "TK-8891" }
    Cloud->>Cloud: Link Hub to Parent's Household in PostgreSQL
    Phone->>Cloud: Subscribe to MQTT: households/{h_id}/hubs/{hub_id}/setup
    end

    rect rgb(255, 245, 240)
    Note over Parent,Child: Phase 3: "Tap-to-Assign" via Hub Hardware (Bypassing iOS Web NFC)
    Phone->>Parent: Prompts: "Tap new Quest Band on the Hero Hub screen to assign"
    Child->>Hub: Taps unencoded passive NFC band on Hub PN532 / FM17550 reader
    Hub->>Hub: Reads raw 7-byte factory UID (e.g. 04A1B2C3D4E5F6)
    Hub->>Cloud: Publish MQTT: households/{h_id}/hubs/{hub_id}/setup<br/>{"action": "new_band_scanned", "uid": "04A1B2C3D4E5F6", ...}
    Cloud->>Phone: Relays via WebSocket MQTT to PWA
    Phone->>Parent: Slides up Modal: "New Band Detected! Assign to which child?"<br/>[Leo] [Maya] [+ New Child]
    Parent->>Phone: Selects "Leo" & Color: "Dragon Crimson"
    Phone->>Cloud: POST /api/v1/bands/assign { uid: "04A1B2C3D4E5F6", child_id: "leo-uuid" }
    Cloud->>Hub: Publish MQTT: households/{h_id}/hubs/{hub_id}/setup<br/>{"action": "band_assigned", "uid": "04A1B2C3D4E5F6", "child_id": "leo-uuid", "nickname": "Leo"}
    Hub->>Hub: Commit to NVS QuestBandRegistry (04A1B2C3D4E5F6 = Leo)
    Hub-->>Child: Plays Hero Chime (I2S MAX98357A) & displays Leo's Avatar on LCD!
    end
```

#### Detailed Architecture by Phase

##### Phase 1: Wi-Fi Provisioning via SoftAP (No Bluetooth)
* **The Anti-Bluetooth Rationale:** Web Bluetooth is completely unsupported in iOS Safari, and native BLE onboarding suffers from permission rejections, pairing PIN failures, and high drop-off rates among non-technical parents.
* **SoftAP & DNS Hijacking:**
  - On unconfigured first boot (or when NVS credentials fail to connect after 3 retries), the ESP32-S3 starts a SoftAP network (`Kidoji-Setup-[MAC]`) at `192.168.4.1` using `esp_wifi`.
  - A lightweight DNS server (`lwip/dns`) intercepts all incoming DNS queries (standard port 53) and returns `192.168.4.1`.
  - This automatically triggers the operating system's native **Captive Network Assistant (CNA)** on iOS (Apple CNA / `hotspot-detect.html`) and Android (`CaptivePortalLogin` / `/generate_204`), popping up the configuration screen immediately without the user having to type an IP address.
  - The onboard `esp_http_server` delivers a lightweight, responsive HTML5 portal listing visible 2.4 GHz SSIDs scanned via `esp_wifi_scan_start()`.
  - Upon submission, Wi-Fi credentials are encrypted and stored in `nvs_flash`. The Hub disables SoftAP, transitions to `WIFI_MODE_STA`, connects to the home router, and establishes an encrypted TLS 1.3 MQTTS session to the cloud broker on port 8883.

##### Phase 2: App-Store-Free PWA Installation & Instant Pairing
* **LCD-Rendered Claiming QR Code:**
  - Upon establishing its MQTT connection, the Hub generates a cryptographically signed, single-use claim token and renders a crisp QR Code on its 3.5" 320x480 IPS LCD using the onboard graphics engine (`LovyanGFX` / `lvgl` with `qrcode`).
  - The QR encodes: `https://app.kiddoji.com/setup?hub_id=HF-HUB-[MAC]&claim_token=[TOKEN]`.
* **Zero App Store Friction:**
  - Scanning the QR Code with the native iOS Camera or Android Lens opens the web app directly in Safari or Chrome, requiring no Apple App Store or Google Play account, no 200MB app download, and zero app review gating.
* **Enforced "Install-First" PWA Flow:**
  - The `/setup` landing page detects standalone display mode (`display-mode: standalone` or `navigator.standalone`). If running inside a standard browser tab, it guides the parent to install the PWA immediately (using the custom `IosInstallModal` share-sheet walkthrough on iOS, or triggering `beforeinstallprompt` on Android) before completing account creation.
  - Once launched from the Home Screen, the PWA claims the Hub via backend REST API, associating the `hub_id` with the authenticated parent's household in PostgreSQL.

##### Phase 3: "Tap-to-Assign" via Hub Hardware (Bypassing iOS Web NFC)
* **The iOS Safari Web NFC Roadblock:**
  - Apple WebKit does not implement the W3C Web NFC standard in Safari or WebKit webviews. Attempting to scan NFC tags via a browser on an iPhone throws `ReferenceError: NDEFReader is not defined`.
* **Hardware Hub Offload Solution:**
  - Rather than requiring the smartphone to scan the NFC wristbands, Kidoji leverages the **ESP32-S3 Hero Hub's native PN532 / FM17550 NFC hardware module**.
  - **Standard Unencoded Tags:** Quest Bands use standard, unencoded off-the-shelf NTAG213, NTAG215, or Mifare Ultralight passive silicone wristbands. No proprietary pre-encoding or cryptographic pre-flashing at the factory is required.
* **The Real-Time Hardware Discovery Flow:**
  1. The parent navigates to the **Quest Bands** tab in the PWA and taps **"Add Quest Band"** (or reaches the band setup step in the initial onboarding wizard).
  2. The PWA opens a WebSocket MQTT listener on `households/{household_id}/hubs/{hub_id}/setup`.
  3. The parent or child taps the new wristband against the Hero Hub's front NFC scanning surface.
  4. The Hub's PN532 reader reads the factory burned 7-byte serial UID (`04:A1:B2:C3:D4:E5:F6`).
  5. The Hub publishes an MQTT event to `households/{household_id}/hubs/{hub_id}/setup`:
     ```json
     {
       "action": "new_band_scanned",
       "hub_id": "HF-HUB-4A1B",
       "household_id": "hh-90210",
       "uid": "04A1B2C3D4E5F6",
       "tag_type": "NTAG213",
       "timestamp": "2026-09-07T20:15:30Z"
     }
     ```
  6. The PWA receives this message over its WebSocket connection in under 100 milliseconds and displays an animated slide-up sheet: *"New Quest Band detected! Who wears this band?"*.
  7. The parent taps the child's avatar (e.g., "Leo"), selects a band color (e.g., Dragon Crimson), and taps "Confirm Assignment".
  8. The PWA posts the association to `/api/v1/bands/assign`, which commits the record in PostgreSQL and dispatches an MQTT confirmation back to the Hub on `households/{household_id}/hubs/{hub_id}/setup`:
     ```json
     {
       "action": "band_assigned",
       "hub_id": "HF-HUB-4A1B",
       "household_id": "hh-90210",
       "uid": "04A1B2C3D4E5F6",
       "child_id": "c7a1f2e0-4b8c-4912-b03a-86e921d7b102",
       "nickname": "Leo",
       "color": "crimson",
       "assigned_at": "2026-09-07T20:15:32Z"
     }
     ```
  9. The Hub receives the payload, writes the mapping into its local `QuestBandRegistry` (NVS flash storage), plays a triumphant I2S hero chime, renders Leo's hero avatar on the LCD screen, and is instantly armed for local habit verification—both online and fully offline.

#### Edge Cases & Reliability Strategies
* **Sibling Band Reassignment:** If siblings swap wristbands, the parent taps "Reassign Band" in the PWA. The cloud issues an updated `band_assigned` payload with the new `child_id`. The Hub atomically overwrites the UID entry in NVS without requiring a device reboot or hardware wipe.
* **Tap Debounce & Anti-Ghosting:** The Hub firmware enforces a 1,500ms sliding debounce window on identical UIDs to prevent rapid double-scanning from flooding the MQTT setup topic.
* **Offline Local Band Fallback:** Once stored in the Hub's local `QuestBandRegistry`, band identification is entirely local. Even if the home Wi-Fi disconnects, the child can continue tapping their band on the Hub to earn points, which are buffered into the local offline SQLite ledger.
* **Serial Code / QR Fallback:** Every silicone band also features a micro laser-etched 6-character alphanumeric code on the inner band clasp. Parents on desktop browsers without a Hub nearby can manually type this code or scan the inner clasp with a laptop webcam.

---


## 8. Multi-Tier Monetization & Milestone Affiliate Engine

### 8.1 Zero-Store-Tax Payment Architecture (Stripe Elements)

By architecting Kidoji as a PWA, all subscription transactions bypass Apple's and Google's In-App Purchase (IAP) mandates:
* **Direct Stripe Integration:** Uses `@stripe/stripe-js` to render PCI-compliant Stripe Payment Element cards and Apple Pay / Google Pay web sheets directly on the user's browser.
* **100% Margin Retention:** The platform avoids the 15% (Small Business Program) to 30% standard App Store cut, retaining standard card processing rates (2.9% + $0.30).

#### Subscription Tier Structure
1. **Tier 1: Freemium (Ad-Supported)**
   * Basic routine scheduling and task logging.
   * Rewarded video advertisements and occasional interstitials (via Google AdMob for Web / Google AdSense) to unlock bonus cosmetic items and task templates.
   * Ads are strictly filtered for COPPA compliance and locked behind the Parental Gate.
2. **Tier 2: Premium SaaS ($7.99 / Month or $69.99 / Year)**
   * Unlimited child profiles and multi-hub synchronization.
   * **Advanced Behavioral Analytics:** Consistency metrics, habit velocity charts, and morning routine latency trends.
   * **Predictive Routine Scheduling:** Machine learning suggestions adapting bedtime and chore sequences to family cadence.
   * **Ad-Free Creator Video Masterclasses:** Full access to curated life-skills curriculum.

### 8.2 Milestone E-Commerce Affiliate Engine

Parents frequently fail to follow through on promised chore rewards due to friction. The Milestone Affiliate Engine connects virtual point achievements directly to high-intent physical retail:

```mermaid
sequenceDiagram
    autonumber
    actor Child
    actor Parent
    participant Hub as ESP32-S3 Hub
    participant Cloud as Cloud Broker & Backend
    participant PAAPI as Amazon Product Advertising API
    participant PWA as Parent PWA Client

    Parent->>PWA: Configure Milestone: Tier 5 (50,000 pts) = "LEGO Space Shuttle"
    PWA->>Cloud: Store Milestone Target (ASIN: B08N5N4R1D)
    Cloud->>PAAPI: Query Price & Stock Status (Batch Cron)
    
    Child->>Hub: Completes Routine & Reaches 50,000 Points
    Hub->>Cloud: Publish Point Update (50,000 Milestone Triggered)
    Cloud->>PAAPI: Check Current Inventory & Real-Time Price
    PAAPI-->>Cloud: In Stock ($49.99, Prime Eligible)
    
    Cloud->>PWA: Dispatch Web Push: "Leo hit 50,000 pts! Order promised reward."
    Parent->>PWA: Opens Notification -> Renders Frictionless Milestone Card
    Parent->>PWA: Clicks "Purchase on Amazon with 1-Tap"
    PWA->>Parent: Redirects to Amazon via Dynamic Affiliate Link (tag=kidoji-20)
    Note over Cloud: Tappy Heroes captures 3%–8% retail affiliate commission
```

---

## 9. Educational Content & Creator Marketplace

### 9.1 Adaptive Video Delivery Subsystem (Cloudflare Stream / Mux)

To guarantee distraction-free learning without YouTube algorithms or unwanted advertisements:
* **Free Tier Content:** Embeds unlisted, manually vetted educational links configured with restricted parameters (`controls=1&modestbranding=1&rel=0&iv_load_policy=3`).
* **Premium Tier Content:** High-definition video streamed via **Cloudflare Stream** or **Mux Video** using adaptive bitrate streaming (HLS/DASH). Playback URLs are protected using short-lived, signed JSON Web Tokens (valid for 2 hours) tied to the parent's active subscription ID.

### 9.2 Creator Marketplace & Stripe Connect Infrastructure

To scale life-skills instruction beyond in-house production, independent early childhood educators, child psychologists, and pediatric therapists can publish masterclasses:
1. **Curriculum Onboarding:** Creators upload 1080p masterclasses (e.g., *"Conquering Bedtime Anxiety"*, *"Sensory-Friendly Toothbrushing"*).
2. **Platform Revenue Sharing:** Tappy Heroes retains a **30% platform take-rate**. The remaining 70% of the subscription content pool is distributed proportionally to creators based on verified completion minutes.
3. **Automated Payouts via Stripe Connect:** Creators connect their bank accounts via Stripe Connect (Custom/Express onboarding). Payout calculations run monthly, and funds transfer automatically with zero manual payroll overhead.

---

## 10. Database Schemas (PostgreSQL Production DDL)

Below is the authoritative, production-grade PostgreSQL 16 relational DDL supporting zero-PII user namespaces, the append-only event-sourced ledger, and creator marketplace revenue tracking:

```sql
-- PostgreSQL 16 Authoritative Production Schema
-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Enum Types
CREATE TYPE age_bracket_enum AS ENUM ('EARLY_3_5', 'PRIMARY_6_8', 'PRETEEN_9_12');
CREATE TYPE task_category_enum AS ENUM ('HYGIENE', 'NUTRITION', 'RESPONSIBILITY', 'ACADEMIC', 'CUSTOM');
CREATE TYPE task_status_enum AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REVOKED', 'AUTO_APPROVED');
CREATE TYPE subscription_tier_enum AS ENUM ('FREE_TIER', 'PREMIUM_MONTHLY', 'PREMIUM_ANNUAL');
CREATE TYPE ledger_entry_enum AS ENUM ('CHORE_EARNED', 'OVERNIGHT_REVOKE', 'BONUS_AWARD', 'CYCLE_SETTLEMENT_RESET');

-- 1. Household Namespaces (Strict Zero-PII)
CREATE TABLE households (
    household_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name VARCHAR(64) NOT NULL, -- e.g., "The Phan Family"
    parent_email_hash VARCHAR(64) NOT NULL UNIQUE, -- SHA-256 hash for lookup
    stripe_customer_id VARCHAR(128),
    subscription_tier subscription_tier_enum NOT NULL DEFAULT 'FREE_TIER',
    subscription_status VARCHAR(32) NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Child Profiles (Zero-PII Identity)
CREATE TABLE child_profiles (
    child_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES households(household_id) ON DELETE CASCADE,
    local_nickname VARCHAR(32) NOT NULL, -- e.g., "Leo"
    age_bracket age_bracket_enum NOT NULL,
    active_hero_slug VARCHAR(32) NOT NULL DEFAULT 'dragon',
    active_costume_id INT NOT NULL DEFAULT 0,
    current_cycle_index INT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_child_per_household UNIQUE (household_id, local_nickname)
);

-- 3. Hardware Hub Registry
CREATE TABLE hardware_hubs (
    hub_id VARCHAR(64) PRIMARY KEY, -- e.g. "HF-HUB-84F703B821A4" (eFuse MAC based)
    household_id UUID NOT NULL REFERENCES households(household_id) ON DELETE CASCADE,
    friendly_room_name VARCHAR(64) NOT NULL DEFAULT 'Child Bedroom',
    firmware_version VARCHAR(32) NOT NULL,
    last_heartbeat TIMESTAMPTZ,
    last_ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Habit & Chore Task Definitions
CREATE TABLE task_definitions (
    task_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES households(household_id) ON DELETE CASCADE,
    category task_category_enum NOT NULL,
    title VARCHAR(64) NOT NULL,
    base_points INT NOT NULL CHECK (base_points > 0 AND base_points <= 2000),
    cooldown_seconds INT NOT NULL DEFAULT 43200, -- 12 hours anti-cheat lockout
    icon_slug VARCHAR(32) NOT NULL DEFAULT 'star',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Task Execution & Parent Verification Queue
CREATE TABLE task_executions (
    execution_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES task_definitions(task_id),
    child_id UUID NOT NULL REFERENCES child_profiles(child_id) ON DELETE CASCADE,
    hub_id VARCHAR(64) REFERENCES hardware_hubs(hub_id),
    status task_status_enum NOT NULL DEFAULT 'PENDING_APPROVAL',
    points_awarded INT NOT NULL,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    verified_at TIMESTAMPTZ,
    revoked_reason TEXT,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE
);

CREATE INDEX idx_task_executions_child_status ON task_executions(child_id, status);
CREATE INDEX idx_task_executions_completed_at ON task_executions(completed_at);

-- 6. Append-Only Event-Sourced Point Ledger (100,000 Point Ceiling)
CREATE TABLE ledger_transactions (
    transaction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES households(household_id) ON DELETE CASCADE,
    child_id UUID NOT NULL REFERENCES child_profiles(child_id) ON DELETE CASCADE,
    execution_id UUID REFERENCES task_executions(execution_id),
    entry_type ledger_entry_enum NOT NULL,
    points_delta INT NOT NULL,
    running_child_balance INT NOT NULL CHECK (running_child_balance >= 0 AND running_child_balance <= 100000),
    running_parent_balance INT NOT NULL CHECK (running_parent_balance >= 0 AND running_parent_balance <= 100000),
    reason TEXT NOT NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Invariant: Child + Parent must ALWAYS sum to 100,000 points
    CONSTRAINT chk_economy_constant_sum CHECK ((running_child_balance + running_parent_balance) = 100000)
);

CREATE INDEX idx_ledger_child ON ledger_transactions(child_id, created_at DESC);

-- 7. Milestone Rewards & Affiliate Target Configuration
CREATE TABLE milestone_rewards (
    milestone_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    child_id UUID NOT NULL REFERENCES child_profiles(child_id) ON DELETE CASCADE,
    point_threshold INT NOT NULL CHECK (point_threshold % 10000 = 0 AND point_threshold <= 100000),
    reward_name VARCHAR(128) NOT NULL,
    affiliate_asin VARCHAR(32), -- Amazon ASIN
    affiliate_url TEXT,
    target_price_cents INT,
    is_claimed BOOLEAN NOT NULL DEFAULT FALSE,
    claimed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_milestone_threshold UNIQUE (child_id, point_threshold)
);

-- 8. Creator Marketplace & Video Curriculum
CREATE TABLE creator_profiles (
    creator_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    display_name VARCHAR(128) NOT NULL,
    bio TEXT,
    stripe_connect_account_id VARCHAR(128) NOT NULL UNIQUE,
    payouts_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE curriculum_videos (
    video_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_id UUID NOT NULL REFERENCES creator_profiles(creator_id) ON DELETE RESTRICT,
    title VARCHAR(128) NOT NULL,
    description TEXT,
    age_bracket age_bracket_enum NOT NULL,
    duration_seconds INT NOT NULL,
    mux_asset_id VARCHAR(128),
    cloudflare_stream_id VARCHAR(128),
    thumbnail_url TEXT,
    is_premium BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. W3C Push Subscriptions Registry
CREATE TABLE push_subscriptions (
    subscription_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES households(household_id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh_key TEXT NOT NULL,
    auth_token TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Quest Bands Registry (Tap-to-Assign NFC Mapping)
CREATE TABLE quest_bands (
    band_uid VARCHAR(14) PRIMARY KEY, -- 7-byte uppercase hex (e.g. '04A1B2C3D4E5F6')
    household_id UUID NOT NULL REFERENCES households(household_id) ON DELETE CASCADE,
    child_id UUID REFERENCES child_profiles(child_id) ON DELETE SET NULL,
    serial_code VARCHAR(12) NOT NULL UNIQUE, -- Laser-etched fallback code (e.g. 'KF-7890')
    color_theme VARCHAR(32) NOT NULL DEFAULT 'dragon_crimson',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_quest_bands_household ON quest_bands(household_id);
CREATE INDEX idx_quest_bands_child ON quest_bands(child_id);
```

---

## 11. Hardware API & MQTT Wire Contracts

All telemetry, state synchronizations, and voice memos are exchanged via strictly validated JSON payloads over MQTT.

### 11.1 Task Inbound Contract (Hub → Cloud)
* **Topic:** `households/{household_id}/hubs/{hub_id}/tasks/inbound`
* **QoS:** `1` (At Least Once Delivery)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "HubTaskInboundEvent",
  "type": "object",
  "required": [
    "event_id",
    "hub_id",
    "child_id",
    "task_id",
    "nfc_uid",
    "timestamp",
    "points_awarded",
    "anti_cheat_passed"
  ],
  "properties": {
    "event_id": { "type": "string", "format": "uuid" },
    "hub_id": { "type": "string", "pattern": "^HF-HUB-[0-9A-F]{12}$" },
    "child_id": { "type": "string", "format": "uuid" },
    "task_id": { "type": "string", "format": "uuid" },
    "nfc_uid": { "type": "string", "pattern": "^[0-9A-F]{14}$" },
    "timestamp": { "type": "integer", "description": "Unix epoch seconds" },
    "points_awarded": { "type": "integer", "minimum": 1, "maximum": 2000 },
    "anti_cheat_passed": { "type": "boolean" },
    "battery_millivolts": { "type": "integer", "minimum": 3000, "maximum": 4200 }
  }
}
```

### 11.2 Silent Overnight Revocation & Balance Reconcile Contract (Cloud → Hub)
* **Topic:** `households/{household_id}/hubs/{hub_id}/points/reconcile`
* **QoS:** `1`

```json
{
  "action": "AUDIT_RECONCILIATION",
  "reconciliation_id": "8f3d6b14-c112-45e0-94d5-8f6a9e102911",
  "timestamp": 1725580800,
  "child_id": "4a7b3c21-0011-2233-4455-66778899aabb",
  "client_id": "phone-device-uuid",
  "revocations": [
    {
      "task_id": "c71a39b2-2431-48e2-b7e1-382a938c1102",
      "deduct_points": 50,
      "reason": "Teeth were not brushed thoroughly"
    }
  ],
  "authoritative_child_balance": 14250,
  "authoritative_parent_balance": 85750,
  "cycle_index": 1
}
```
* **Firmware Behavior:** Hub applies `authoritative_child_balance` to `AppState` for `child_id` (focused child fallback), persists the household snapshot, and refreshes the Dashboard coin label from AppState — never from `HeroProfile.totalPoints`. No audio chirps.

### 11.3 Voice Prompt Distribution Contract (Cloud → Hub)
* **Topic:** `households/{household_id}/hubs/{hub_id}/audio/prompt`
* **QoS:** `1`
* **Hard rule:** MQTT carries **metadata only**. Never embed WAV bytes, base64, or `data:audio…` in the payload (that overflows EMQX/ESP MQTT buffers and worker stacks).

```json
{
  "prompt_id": "b1e2a345-9876-4321-abcd-ef0123456789",
  "voice_note_id": "b1e2a345-9876-4321-abcd-ef0123456789",
  "child_id": "4a7b3c21-0011-2233-4455-66778899aabb",
  "quest_id": "quest-brush-teeth",
  "wav_cdn_url": "https://cdn.tappyheroes.io/audio/households/hh-1/prompt_bedtime.wav",
  "wav_byte_size": 320044,
  "sample_rate": 16000,
  "bits_per_sample": 16,
  "channels": 1,
  "auto_play": true,
  "expires_at": 1725610000
}
```

#### Transport split (mandatory)
| Channel | Carries | Max size guidance |
|---|---|---|
| MQTT `audio/prompt` | IDs + HTTPS URL + format flags (+ `client_id` for exclusive pair) | ≤ 1–2 KB JSON |
| HTTPS CDN / R2 | PCM/Opus WAV blob | ≤ ~480 KB (~15 s @ 16 kHz mono PCM); prefer Opus later |
| `HOUSEHOLD_STATE_SYNC` | `has_voice_note` + `voice_note_id` + optional `voice_cdn_url` | metadata only; no audio bytes |

#### Hub behavior
1. Parse `voice_note_id` / `wav_cdn_url` on **Core 1 loop** (after MQTT inbound queue drain — never on `mqtt_task`). Accept legacy aliases `cdn_url` / `url`. Require paired `client_id` on `audio/prompt` (same as other desired-state topics).
2. Cache up to 8 note-id → CDN URL slots (from `audio/prompt` and from `HOUSEHOLD_STATE_SYNC.voice_cdn_url`) so multi-quest households do not overwrite each other.
3. If `wav_cdn_url` present → cache HTTPS URL (NVS-backed 8-slot cache). Do **not** play on `audio/prompt` / sync — `auto_play` is ignored.
4. Play the note only: (a) once in the **3-minute window before `start_time`**, or (b) when the kid taps the quest row on the Dashboard. CDN stream uses `WiFiClientSecure` + `setInsecure` on ESP32, 4 KB heap windows, 16 kHz PCM.
5. If URL absent when play is requested → `WELCOME` cue.
6. Reject payloads containing `data:audio` / `wav_base64`.

#### PWA behavior
1. Record with Web Audio → 16 kHz mono PCM WAV (existing downsampler), cap ~15 s.
2. Store blob in IndexedDB under `voice_note_id`. Set `hasVoiceNote` only after a successful save (checkbox navigates to recorder; does not mark the quest early).
3. If `VITE_VOICE_CDN_UPLOAD_URL` is set → `uploadVoiceNoteToCdn()` PUTs WAV to the Cloudflare Worker → R2; receive `https://cdn.kiddoji.com/voice/...`. Persist `voiceCdnUrl` on the task.
4. Publish `audio/prompt` metadata with `client_id` + `wav_cdn_url` (HTTPS only, never `data:`).
5. Push `HOUSEHOLD_STATE_SYNC` including `has_voice_note`, `voice_note_id`, and `voice_cdn_url` so the hub can play after reboot without a fresh `audio/prompt`.
6. Without upload env vars, still save locally and toast loudly; hub uses WELCOME cue until CDN is wired.

#### CDN upload worker (optional but required for real playback)
* Source: [`scripts/cdn/voice-upload-worker.js`](../../scripts/cdn/voice-upload-worker.js) + [`scripts/cdn/wrangler.voice-upload.toml`](../../scripts/cdn/wrangler.voice-upload.toml)
* Deploy: `wrangler deploy -c scripts/cdn/wrangler.voice-upload.toml` then `wrangler secret put UPLOAD_TOKEN …`
* PWA env: `VITE_VOICE_CDN_UPLOAD_URL`, `VITE_VOICE_CDN_UPLOAD_TOKEN`, `VITE_VOICE_CDN_PUBLIC_BASE` (see `app/.env.example`)

#### Future size wins
* Prefer Opus/AMR-WB over raw PCM for CDN objects (~5–10× smaller).
* Decode Opus on-hub or transcode at the edge to 16 kHz PCM for I2S.
### 11.4 Quest Band Registry Sync Contract (Cloud → Hub)
* **Topic:** `households/{household_id}/hubs/{hub_id}/bands/sync`
* **QoS:** `1` (At Least Once Delivery, Retained)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "title": "QuestBandRegistrySyncEvent",
  "type": "object",
  "required": ["action", "version", "timestamp", "bands"],
  "properties": {
    "action": { "type": "string", "enum": ["BAND_REGISTRY_SYNC"] },
    "version": { "type": "integer" },
    "timestamp": { "type": "integer" },
    "bands": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["nfc_uid", "child_id", "local_nickname", "is_active"],
        "properties": {
          "nfc_uid": { "type": "string", "pattern": "^[0-9A-F]{14}$" },
          "child_id": { "type": "string", "format": "uuid" },
          "local_nickname": { "type": "string" },
          "color": { "type": "string" },
          "is_active": { "type": "boolean" }
        }
      }
    }
  }
}
```

### 11.5 Hardware Hub Setup & Tap-to-Assign Contracts

Topic: `households/{household_id}/hubs/{hub_id}/setup` (Bidirectional)

#### 11.5.1 Hub Event: `new_band_scanned` (Hub -> Cloud & PWA)
Fired by the ESP32-S3 Hero Hub when an unregistered or detected NFC tag is tapped to the physical reader.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "HubNewBandScannedEvent",
  "type": "object",
  "required": ["action", "hub_id", "household_id", "uid", "tag_type", "timestamp"],
  "properties": {
    "action": { "type": "string", "enum": ["new_band_scanned"] },
    "hub_id": { "type": "string", "pattern": "^HF-HUB-[0-9A-F]{4,12}$" },
    "household_id": { "type": "string", "format": "uuid" },
    "uid": { "type": "string", "pattern": "^[0-9A-F]{8,14}$" },
    "tag_type": { "type": "string", "enum": ["NTAG213", "NTAG215", "NTAG216", "MIFARE_ULTRALIGHT", "UNKNOWN"] },
    "timestamp": { "type": "string", "format": "date-time" },
    "rssi_dbm": { "type": "integer" }
  }
}
```

*Example Payload:*
```json
{
  "action": "new_band_scanned",
  "hub_id": "HF-HUB-4A1B",
  "household_id": "a98e21f0-7b32-411a-8c90-95123d48102a",
  "uid": "04A1B2C3D4E5F6",
  "tag_type": "NTAG213",
  "timestamp": "2026-09-07T20:15:30.120Z",
  "rssi_dbm": -42
}
```

#### 11.5.2 Cloud/PWA Command: `band_assigned` (Cloud/PWA -> Hub)
Dispatched after the parent confirms child assignment in the PWA. Instructs the Hub to persist the mapping into its local NVS `QuestBandRegistry`, trigger the I2S audio celebration, and render the child avatar on screen.

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "CloudBandAssignedEvent",
  "type": "object",
  "required": ["action", "hub_id", "household_id", "uid", "child_id", "nickname", "assigned_at"],
  "properties": {
    "action": { "type": "string", "enum": ["band_assigned"] },
    "hub_id": { "type": "string", "pattern": "^HF-HUB-[0-9A-F]{4,12}$" },
    "household_id": { "type": "string", "format": "uuid" },
    "uid": { "type": "string", "pattern": "^[0-9A-F]{8,14}$" },
    "child_id": { "type": "string", "format": "uuid" },
    "nickname": { "type": "string", "maxLength": 32 },
    "color": { "type": "string", "enum": ["crimson", "gold", "emerald", "slate", "violet", "cyan"] },
    "assigned_at": { "type": "string", "format": "date-time" },
    "status": { "type": "string", "enum": ["ACTIVE", "REVOKED"] }
  }
}
```

*Example Payload:*
```json
{
  "action": "band_assigned",
  "hub_id": "HF-HUB-4A1B",
  "household_id": "a98e21f0-7b32-411a-8c90-95123d48102a",
  "uid": "04A1B2C3D4E5F6",
  "child_id": "c7a1f2e0-4b8c-4912-b03a-86e921d7b102",
  "nickname": "Leo",
  "color": "crimson",
  "assigned_at": "2026-09-07T20:15:32.450Z",
  "status": "ACTIVE"
}
```

---


### Child `hero_type` → Character Standby (hub)

`HOUSEHOLD_STATE_SYNC` children objects include:

| Field | Purpose |
|---|---|
| `hero_type` / `active_hero_slug` | Companion slug (e.g. `"dragon"`). Hub maps this to built-in standby art. |
| `quest_band_uid` | NFC UID of the child's Quest Band (required when creating a child in the PWA). Bound into the hub band registry on sync. |
| `quests[]` | Right-hand Quest Dashboard list (blank when empty). |
| `estimate_duration_minutes` | Parent estimate (default 15). Hub shows a countdown; timeout marks the quest undone. |

When the PWA publishes `HOUSEHOLD_STATE_SYNC` with `expect_ack: true` and `request_id` (Add Child create), the hub replies on `tasks/inbound` with:

```json
{"action":"HOUSEHOLD_STATE_SYNC_ACK","request_id":"<uuid>","hub_id":"...","household_id":"...","timestamp":123,"ok":true}
```

The Add Child modal stays open until that ACK arrives (name + band + hero are confirmed; quests may still be empty).

**Post-NFC flow:** Band tap → **Character Standby** for that child. If `hero_type` matches a registered companion (today: `dragon`), show its art; otherwise replace the character image with **"Character pending"** (title / Touch Me chrome unchanged). Touch Standby → **Quest Dashboard** with synced quests; empty slots stay blank (no placeholder cards).


## 12. Offline Fault Recovery & Conflict Resolution Strategy

> **Canonical sync design (2026-10-04):** see
> [`docs/tech-design/sync_desired_reported_architecture.md`](../tech-design/sync_desired_reported_architecture.md).
> That document defines the **Single Source of Truth (SSOT)** architecture: Anti-Entropy Reconnect
> Handshake (`SYNC_HANDSHAKE_REQUEST/RESPONSE`), Add-Wins CRDT quest merge, Points High-Water Mark,
> and `capsule_delta` event telemetry. Section 12 below retains the historical cloud/REST aspiration; the
> **implemented v2.0 production architecture** uses MQTT + IndexedDB outbox + Hub NVS outbox with anti-entropy reconciliation.

Both the PWA and the ESP32-S3 Hero Hub operate in intermittently connected environments (spotty home Wi-Fi, airplane mode, outdoor mobile usage, mobile browser background tab suspension).

### 12.0 Implemented v2.0 Single Source of Truth (SSOT) Architecture (MQTT)

| Mechanism | Behavior |
| :--- | :--- |
| **Separation of Authority** | PWA owns **Configuration Authority** (profiles, quest definitions, NFC bindings) via monotonic `config_version`. Execution events (NFC completions, Power increments) are append-only deltas. |
| **Anti-Entropy Handshake** | On MQTT reconnect or browser tab resume, PWA sends `SYNC_HANDSHAKE_REQUEST`. Hub replies with `SYNC_HANDSHAKE_RESPONSE` containing `applied_config_version`, `latest_record_id`, and un-ACKed outbox records. |
| **Add-Wins CRDT Quest Merge** | If a quest is marked `isCompleted: true` on either Hub (via NFC) or PWA, it can never be regressed back to uncompleted by an incoming snapshot (`mergeAddWinsQuests`). |
| **Points High-Water Mark** | Hub preserves whichever point balance is higher (`existing->currentPoints > incoming.currentPoints`), preventing offline earned points from being wiped out. |
| **Capsule Delta Telemetry** | **RETIRED** — Nest Egg `capsule_delta` is not live SSOT. Prefer `pet_companion` / `pet_collection` on desired sync ([`pet-companion-gameplay.md`](../tech-design/pet-companion-gameplay.md)). |
| **Monotonic `config_version`** | Monotonic desired revision owned by PWA; echoed by Hub as `applied_config_version` (NVS `cfg_ver`). Hub only adopts newer versions. |
| `expect_ack` + `request_id` | Required for structural mutations (add/remove child, band link changes). |
| IndexedDB `pending_sync_queue` | Durable outbox drained on reconnect. |

### 12.1 Client Offline Persistence Model
* The PWA maintains an offline **IndexedDB Transaction Store** (`pending_sync_queue`).
* When the parent approves a chore or awards points while disconnected, the transaction is committed optimistically to the local UI state and serialized into `pending_sync_queue` with:
  - `idempotency_key: crypto.randomUUID()`
  - `client_timestamp: Date.now()`
  - `client_sequence: number`

```mermaid
sequenceDiagram
    autonumber
    participant PWA as Parent PWA (Offline)
    participant IDB as IndexedDB Queue
    participant Cloud as Cloud Ingest Service
    participant PG as PostgreSQL Ledger
    participant Hub as ESP32-S3 Hub

    Note over PWA,IDB: Wi-Fi Disconnected
    PWA->>IDB: Write Action: Approve Task (Idempotency Key: K-901)
    PWA->>PWA: Optimistically Update UI
    
    Note over PWA,Cloud: Wi-Fi Restored (Service Worker Reconnect)
    PWA->>Cloud: POST /api/v1/sync/drain-queue (Batch Payload)
    Cloud->>PG: BEGIN TRANSACTION
    Cloud->>PG: INSERT INTO ledger_transactions ... ON CONFLICT (idempotency_key) DO NOTHING
    PG-->>Cloud: 1 Row Inserted (Committed)
    Cloud->>PG: COMMIT
    Cloud-->>PWA: HTTP 200 OK (Sync Acknowledged)
    PWA->>IDB: Delete K-901 from Queue
    
    Cloud->>Hub: MQTT Publish: Authoritative Balance Sync
    Hub->>Hub: Reconcile Local Counters
```

### 12.2 Multi-Parent Concurrent Modification Resolution
If two parents simultaneously modify or verify chores on different mobile devices:
1. **Append-Only Idempotency:** Double verification calls for the same chore task are resolved via the database unique constraint on `idempotency_key`. The second request yields a no-op `200 OK (Already Processed)`.
2. **Deterministic Sequence Ordering:** All transactions are sequenced by the authoritative PostgreSQL database using monotonic WAL timestamps (`created_at`).
3. **Optimistic Locking on Balances:** Balance mutations check row version hashes before committing:
   ```sql
   UPDATE child_profiles 
   SET current_cycle_index = $1, updated_at = NOW() 
   WHERE child_id = $2 AND updated_at = $3;
   ```
   If a concurrency conflict occurs, the client automatically pulls the authoritative balance from the server and re-applies local uncommitted edits.

---

## 13. System Verification & Test Strategy

| Test Domain | Methodology & Tools | Acceptance Criteria |
| :--- | :--- | :--- |
| **Domain Logic** | Vitest / TypeScript Native Unit Tests | 100% test coverage across `PointLedger`, `ChoreTask`, and `AntiCheat` state machines with zero mocks. |
| **Audio Downsampling** | Web Audio API Mock / Headless Chrome Puppeteer | 48kHz input generates exactly 16kHz mono WAV with valid 44-byte RIFF header and zero sample clipping. |
| **PWA Service Worker** | Lighthouse PWA Audit & Workbox CLI | Lighthouse PWA score **100/100**; passes offline cache inspection; manifest validated. |
| **MQTT Wire Tests** | Mosca / EMQX Docker Testbed + `mqtt.js` | 1,000 concurrent task completions processed without message loss (QoS 1 acknowledgment verification). |
| **PostgreSQL Load Test** | `pgbench` & k6 Stress Testing | Sub-15ms response times on ledger transaction insertion under 500 requests/second. |

---

## 14. Clean Architecture & Zero-Spaghetti Engineering Governance

To guarantee that the Kidoji companion web platform scales seamlessly without accumulating technical debt, rotting into spaghetti code, or degrading Developer Experience (DX), all contributors and autonomous AI agents must adhere to the following architectural governance model.

### 14.1 PWA Clean Architecture Layer Model

```mermaid
graph TD
    subgraph Domain_Core ["Domain Core (app/src/domain/)"]
        Entities["Entities: ChildProfile, ChoreTask, PointLedger, QuestBand, MilestoneReward, HubSetupContracts"]
        DomainServices["Domain Services: QuestBandManager, ParentalAuditService"]
        DomainPorts["Ports / Interfaces: IOfflineStoragePort, ICloudTransportPort, IWebNfcPort"]
    end

    subgraph Infrastructure_Adapters ["Infrastructure / Adapters (app/src/adapters/)"]
        DexieAdapter["IndexedDbOfflineCacheAdapter (Dexie)"]
        MqttAdapter["MqttWebSocketAdapter (MQTT over WS)"]
        WebAudio["WebAudioAdapter (16kHz PCM downsampler)"]
    end

    subgraph Presentation_UI ["Presentation / UI Layer (app/src/ui/)"]
        Components["Tabs & Modals: DashboardTab, QuestsTab, QuestBandsTab, AuditTab, HardwareOnboardingModal"]
        AppCoord["App.tsx / Presentation Hooks"]
    end

    Presentation_UI --> Domain_Core
    Infrastructure_Adapters --> Domain_Core
    Presentation_UI --> Infrastructure_Adapters
```

### 14.2 Web App Anti-Spaghetti Tenets

1. **Strict Domain Layer Isolation:**
   - Files in `app/src/domain/` (entities, domain services, ports) must NEVER import React, JSX, DOM APIs (`document`, `window`), or browser-specific storage globals directly.
   - Domain logic must be pure TypeScript, executing identically in browser runtimes, Node.js microservices, and headless Vitest runners with zero mocking required.

2. **The "No Business Logic in UI Components" Rule:**
   - React components in `app/src/ui/components/` are strictly **declarative view renderers** and user interaction dispatchers.
   - **Strictly Prohibited in UI Components:**
     - Performing raw point math, balance caps, or ledger overflow calculations inside `onClick` or `useEffect`.
     - Direct construction or string concatenation of wire MQTT payloads or database queries.
     - Hardcoding anti-cheat validation or age-bracket curriculum logic inside JSX.
   - All mutations must delegate directly to Domain Entities (`PointLedger.applyChoreReward(...)`) or Domain Services (`ParentalAuditService.revokeTask(...)`).

3. **State Management Hygiene & Decomposed Hooks:**
   - Avoid "God Components": `App.tsx` acts as the root layout and presenter, but domain state and async synchronization workflows must be cleanly encapsulated into modular domain structures.
   - Component props must remain targeted and cohesive; avoid passing massive catch-all context objects when only a subset of callbacks is needed.

4. **Single Source of Truth for Data Contracts:**
   - All wire formats, MQTT payload interfaces, and serialization helpers must be formally defined in `app/src/domain/entities/HubSetupContracts.ts`.
   - Both the firmware MQTT handlers and the PWA MQTT listeners strictly mirror these schemas to eliminate contract drift.

5. **Hexagonal Port / Adapter Decoupling:**
   - The UI and domain interact with external storage and messaging strictly through abstract ports (`IOfflineStoragePort`, `ICloudTransportPort`).
   - If IndexedDB is swapped for SQLite WASM, or MQTT is swapped for HTTP REST / SSE, zero lines of domain logic or React rendering code will change.

6. **Defensive Programming & Fail-Safe Defaults:**
   - Every incoming asynchronous wire payload must be validated through safe parsers (e.g., `parseHubNewBandScannedEvent()`) with structured error boundaries before touching application state.
   - Optimistic UI mutations must support deterministic rollback if underlying network transactions fail or are rejected by the authoritative backend.

