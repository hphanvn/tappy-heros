# Single Source of Truth (SSOT) & Anti-Entropy Sync Architecture

| Field | Value |
| :--- | :--- |
| **Status** | Canon Architecture (v2.0 — Implemented & Verified) |
| **Date** | 2026-10-04 |
| **Product** | Tappy Heroes Companion PWA + WT32-SC01 Plus ESP32-S3 Hero Hub |
| **Audience** | Firmware, Mobile/PWA, and Cloud Infrastructure Engineers |
| **Related** | [`quest-system-architecture.md`](./quest-system-architecture.md), [`pet-companion-gameplay.md`](./pet-companion-gameplay.md), [`system-architecture.md`](../app-design/system-architecture.md) |
| **Updated** | 2026-11-11 — Nest Egg / `printable_capsule` retired; pet pack is desired-state |
| **vNext wire** | [`mqtt_protocol_vnext.md`](./mqtt_protocol_vnext.md) — unified HFMP envelope / modes (design; dual-parse rollout) |

---

## 1. Problem Statement & Historical Root Causes

The companion PWA and the Hero Hub **do not share a single central database**; they communicate over an MQTT broker (`EMQX Serverless` over WebSockets/TLS). 

Historically, this caused split-brain desynchronization in real-world family environments:
1. **Monolithic Snapshot Overwrite Race**: `HOUSEHOLD_STATE_SYNC` previously bundled static configuration (kid names, schedules) with volatile runtime state (`is_completed`, `current_points`, legacy `printable_capsule`). When parents opened the app or edited a quest, the PWA's stale snapshot overwrote real-world NFC quest completions on the Hub.
2. **Ephemeral Web App Lifecycle vs 24/7 Embedded Hardware**: Mobile operating systems (iOS Safari / Android Chrome) suspend background browser tabs after 30 seconds, severing MQTT WebSockets. NFC completions published by the Hub were missed by the PWA and remained trapped in the Hub's NVS outbox without an active handshake to drain them upon PWA resume.
3. **Dual State Mutation Engines**: Independent gameplay calculations on the Hub and PWA created divergent loot / nest progress (Nest Egg loop now retired).

---

## 2. Core SSOT Principles (v2.0 Canon)

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                    SINGLE SOURCE OF TRUTH (SSOT) PARADIGM                   │
│                                                                             │
│  DOMAIN                   AUTHORITY         MECHANISM                       │
│  ─────────────────────────────────────────────────────────────────────────  │
│  Configuration State      Companion PWA     Full Snapshot Replace           │
│  (Roster, Quests, Bands)  (Parents)         • Monotonic `config_version`    │
│                                             • Stamped `request_id` + ACK    │
│                                                                             │
│  Execution Events         Event Stream      Append-Only Event Delta Log     │
│  (NFC taps, Completions)  (Hub & PWA)       • Add-Wins CRDT Quest Merge     │
│                                             • High-Water Mark Point Floor   │
│  Pet Arena pack           Companion PWA     • `pet_companion` + `pet_collection` │
│  (Hub Collection mirror)  (Parents/kids UI) • Exact species list on glass   │
│                                                                             │
│  Reconnection             Both Sides        Anti-Entropy Handshake          │
│  (App open / Tab resume)                    • `SYNC_HANDSHAKE_REQUEST`      │
│                                             • `SYNC_HANDSHAKE_RESPONSE`     │
└─────────────────────────────────────────────────────────────────────────────┘
```

1. **Separation of Authority**:
   - **Configuration Authority (PWA)**: Children profiles, names, quest schedules, NFC band bindings, **Pet Arena pack** (`pet_companion` + `pet_collection`). PWA owns `config_version`.
   - **Event Authority (Append-Only Event Stream)**: Quest completions and NFC taps (points). Nest Egg / capsule power is **retired** — do not reintroduce.
2. **Add-Wins CRDT & High-Water Mark Merge**:
   - **Quest Completion**: Once completed on-device today (`isCompleted == true`), an incoming snapshot from PWA cannot regress the quest to `false`.
   - **Points High-Water Mark**: Hub preserves whichever point balance is higher (`existing->currentPoints > incoming.currentPoints`).
3. **Anti-Entropy Reconnection Handshake**:
   - On every MQTT connect or mobile tab resume (`document.visibilityState === 'visible'`), PWA emits `SYNC_HANDSHAKE_REQUEST`.
   - Hub responds with `SYNC_HANDSHAKE_RESPONSE` containing `applied_config_version`, `latest_record_id`, and all unacknowledged outbox records from NVS.
   - PWA ingests records into IndexedDB, updates `PointLedger`, acknowledges via `QUEST_OUTCOME_ACK`, and reconciles `config_version`.
4. **Pet pack desired-state (Hub Collection)**:
   - PWA serializes the exact Pet Arena shelf as `pet_collection` (+ active `pet_companion`) on `HOUSEHOLD_STATE_SYNC`.
   - Hub Collection binds **only** that list — never invent career/adventure L1 plates. Canon: [`pet-companion-gameplay.md`](./pet-companion-gameplay.md).
5. **Outcome telemetry**:
   - Hub completion events carry `current_points_after` (and identity fields). Legacy `capsule_delta` / `printable_capsule` are **retired** and must not be treated as live SSOT.

---

## 3. Wire Contracts & Topic Topology

Topics are scoped per household:
```text
households/{hh}/hubs/{hubId}/tasks/outbound   # PWA → Hub: Desired config, Handshake Request, ACKs
households/{hh}/hubs/{hubId}/tasks/inbound    # Hub → PWA: Event stream, Handshake Response, ACKs
households/{hh}/hubs/{hubId}/bands/sync       # PWA → Hub: Desired band bindings (full replace)
households/{hh}/hubs/{hubId}/admin            # PWA → Hub: Claims, Unpair, Firmware OTA
households/{hh}/hubs/{hubId}/telemetry        # Hub → PWA: Liveness heartbeats & firmware info
```

### 3.1 Anti-Entropy Handshake Contract

#### Request: `SYNC_HANDSHAKE_REQUEST` (PWA $\rightarrow$ Hub)
```json
{
  "action": "SYNC_HANDSHAKE_REQUEST",
  "request_id": "req_handshake_uuid",
  "household_id": "hh-1",
  "client_id": "device_client_id",
  "pwa_config_version": 43,
  "last_received_record_id": 14,
  "timestamp": 1728000000
}
```

#### Response: `SYNC_HANDSHAKE_RESPONSE` (Hub $\rightarrow$ PWA)
```json
{
  "action": "SYNC_HANDSHAKE_RESPONSE",
  "request_id": "req_handshake_uuid",
  "hub_id": "HF-HUB-01",
  "household_id": "hh-1",
  "applied_config_version": 42,
  "latest_record_id": 16,
  "timestamp": 1728000010,
  "pending_records": [
    {
      "record_id": 15,
      "child_id": "child_stephen",
      "task_id": "quest_teeth_am",
      "points_awarded": 50,
      "timestamp": 1727999800,
      "outcome": "completed",
      "status": "COMPLETED"
    }
  ]
}
```

### 3.2 Quest Outcome Event Contract

Published by Hub on `tasks/inbound`:
```json
{
  "event_id": "evt-qout-15",
  "record_id": 15,
  "hub_id": "HF-HUB-01",
  "child_id": "child_stephen",
  "task_id": "quest_teeth_am",
  "nfc_uid": "04A1B2C3D4",
  "timestamp": 1727999800,
  "points_awarded": 50,
  "current_points_after": 150,
  "outcome": "completed",
  "status": "COMPLETED",
  "anti_cheat_passed": true
}
```

Pet hatch / skill unlock runs on the **PWA** after outcome ingest (`applyGameplayAfterQuestComplete`), then the next desired snapshot carries updated `pet_companion` / `pet_collection`. Hub does not invent nest Power.

### 3.3 Pet pack on desired sync (excerpt)

```json
{
  "child_id": "child_stephen",
  "pet_companion": { "species_id": "cyber_pup", "display_name": "Cyber Pup" },
  "pet_collection": [
    { "species_id": "cyber_pup" },
    { "species_id": "neon_kitty" }
  ]
}
```

Hard rules: Hub Collection plate count == `pet_collection.length` (or 1 from `pet_companion` alone); never pad with completed Muse/career quest L1s.

---

## 4. Subsystem Implementations

### 4.1 Hub Firmware (ESP32-S3)
* **`hub/include/app/AppState.h`**:
  - `parseAndApplyUnlocked`: Add-Wins CRDT for completions + points HWM; parses `pet_companion` / `pet_collection` into `ChildProfile`.
  - Collection membership: `getChildPetCollection` — exact Pet Arena pack (no career fallback).
* **`hub/src/app/TappyHeroesCoordinator.cpp`**:
  - `handleSyncHandshakeRequestJson`: Gathers un-ACKed outbox records from NVS and emits `SYNC_HANDSHAKE_RESPONSE`.
  - `tryPublishOutcomeRecord`: Publishes completion + `current_points_after` (no capsule delta).
  - `ShowCollection`: binds plates from `pet_collection` only; celebration prefers `active_pet_<species>`.

### 4.2 Companion PWA (React)
* **`app/src/domain/entities/SyncContracts.ts`**: Handshake + outcome ACK helpers.
* **`app/src/domain/services/HouseholdQuestSync.ts`**:
  - `getPetArenaPackForSync()` — exact Arena shelf on the wire.
  - Quest `evolution.in_collection` stays false; optional Muse URLs may align to active pet for celebration only.
* **`app/src/App.tsx`**: Handshake on connect / `visibilitychange`; ingest outcomes → ledger → ACK; pet progression then desired re-sync.

---

## 5. Verification & Guarantees

| Invariant | Mechanism | Status |
| :--- | :--- | :--- |
| **No Quest Regression** | Add-Wins CRDT in `AppState.h` | ✅ Verified |
| **No Point Regression** | High-Water Mark in `AppState.h` | ✅ Verified |
| **Zero Lost Offline Taps** | Durable NVS Outbox + Handshake Drain | ✅ Verified |
| **Collection ≡ Pet Arena** | Desired `pet_collection` only; suite `hub-collection` | ✅ Verified |
| **Reconnection Reconcile** | Auto-handshake on tab resume (`visibilitychange`) | ✅ Verified |

**Retired (do not re-verify as live):** `printable_capsule`, `capsule_delta`, Nest Egg Power hatch — see [`archive/nest-egg-gameplay-legacy.md`](./archive/nest-egg-gameplay-legacy.md).
