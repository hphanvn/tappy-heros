# Quest System Architecture (Hub ↔ App)

| Field | Value |
| :--- | :--- |
| **Status** | Canon — quest lifecycle SSOT |
| **Updated** | 2026-11-11 |
| **Product** | Tappy Heroes Hero Hub + companion PWA |
| **Audience** | Firmware, PWA, product |
| **Paired** | [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md) · [`hub-kid-ux.md`](./hub-kid-ux.md) · [`dual-quest-workflow.md`](./dual-quest-workflow.md) · [`multi-kid-household-architecture.md`](./multi-kid-household-architecture.md) · [`app-parent-ux.md`](./app-parent-ux.md) · [`pet-companion-gameplay.md`](./pet-companion-gameplay.md) · [`game-play-design.md`](./game-play-design.md) · [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) |

This document is the **single map** of how quests work. Older walkthroughs that disagree with this file are stale.

---

## 1. One-sentence product contract

> Parents **define** quests on the phone; kids **do** them on the hub with a Quest Band; the phone **reviews** points and hosts **Pet Arena** — never the reverse.

---

## 2. Authority split (do not blur)

```text
┌──────────────────────────────────────────────────────────────────────────┐
│  CONFIG (desired)          PWA owns          HOUSEHOLD_STATE_SYNC        │
│  kids, quests, bands,       monotonic          full replace of hub       │
│  schedules, voice URLs     config_version      quest lists + metadata     │
├──────────────────────────────────────────────────────────────────────────┤
│  EXECUTION (reported)      Hub owns           QUEST_OUTCOME + outbox      │
│  NFC complete, timeout,    Add-Wins CRDT      persist → publish → ACK     │
│  points HWM                points HWM         handshake drains missed     │
├──────────────────────────────────────────────────────────────────────────┤
│  PET PACK (desired)        PWA owns           pet_companion + pet_collection │
│  Arena pack → Collection   display-only hub   exact species list mirror   │
├──────────────────────────────────────────────────────────────────────────┤
│  SIDE PATHS (non-blocking) Optional Muse plates · voice CDN · coach      │
│  Never block NFC complete. Missing optional art → active pet / stock.    │
└──────────────────────────────────────────────────────────────────────────┘
```

| Domain | Authority | Mechanism |
|---|---|---|
| Roster, titles, times, assignees, bands | PWA | Snapshot replace + ACK |
| `is_completed` today, balances | Event stream | Add-Wins / high-water mark |
| Pet Arena pack / active pet | PWA desired | `pet_companion` + `pet_collection` |
| Who may complete right now | Hub band session + Executing cohort | NFC only |

---

## 3. Lifecycle state machine

### 3.1 Parent (PWA)

```text
Draft ──collapse/save──► Synced (assignees ≥ 1)
                              │
                              ├─► Evolution: generating → awaiting_approval → ready|rejected
                              └─► Review (after hub outcome): approve / undo points
```

Rules:

1. **`assignedChildIds = []` → unassigned** — stays off the hub (not “everyone”).
2. New quests default to **all living kids** so first-run is frictionless; parents can uncheck.
3. Collapse card = save + sync chores; optional Muse job may run in parallel. Pet Companion progression must not wait on Muse Approve (see multi-kid I2 split).
4. Empty household must never publish a wipe snapshot.

### 3.2 Hub session gate

```text
Loading / household board (asleep)
   │ Quest Band NFC only (or due auto-wake → Doing)
   ▼
Band session = household board (+ Collection via name tap)
   │ due + session  →  Doing (Executing)
   │ sync alone     →  stay board / Loading (refresh data only)
   ▼
Inactivity → Loading (clear session)
```

Due while asleep → **auto-wake glass into Doing** (`m_alarmWakeActive`; `hub-kid-ux.md` §8). NFC still required to complete — no phantom completes. Sync alone must not open Standby.

### 3.3 Executing cohort (shared window)

One quest id + one `start_time` across N assignees = **one** Power Ring:

| Event | Effect |
|---|---|
| Activate | Deadline = max estimate among incomplete; purge same-cohort pending |
| Sibling NFC | That name drops; **deadline unchanged** |
| Last NFC / timeout | Clear Executing → next unrelated pending or household board |
| Non-cohort band | Ignored while window active |

### 3.4 Outcome path

```text
NFC in window
  → mark complete + award points (hub local)
  → Pet Companion progression (hatch/skill) + optional Muse Geared/WAV celebration
  → celebrate (kid copy: quest name / cohort hint — never quest pts)
  → QUEST_OUTCOME → NVS outbox → MQTT
  → PWA persist IDB FIRST → QUEST_OUTCOME_ACK
  → next sync pushes balances / is_completed (cannot regress Add-Wins)
```

---

## 4. Clean module boundaries

### 4.1 PWA

| Module | Owns |
|---|---|
| `ChoreTask` / `TaskDefinition` | Quest config entity + assignee helpers |
| `HouseholdQuestSync` | Pure builder: tasks → `HOUSEHOLD_STATE_SYNC` body |
| `SyncOrchestrator` | Revision, outbox, publish, ACK |
| `QuestsPage` / Review / Voice | Parent UX only — no MQTT wire math |
| Pet Companion / Arena | Pack membership → `pet_companion` + `pet_collection` on sync |
| Evolution / Coach | Optional side paths; never Collection membership |

### 4.2 Hub

| Module | Owns |
|---|---|
| `AppState` | Roster RAM, CRDT merge, pet pack parse, cohort helpers, pending queue |
| `QuestScheduler` | Due scan (stack-safe); first + enqueue rest |
| `TappyHeroesCoordinator` | Session gate, activate/complete/timeout, MQTT, UI commands |
| Scenes | Loading / Collection / Doing / celebrate overlays |

**Invariant:** Coordinator may orchestrate; it must not re-implement CRDT or due-sort rules that live in `AppState` / `QuestScheduler`.

---

## 5. Wire shape (quest-relevant)

`HOUSEHOLD_STATE_SYNC` (PWA → hub `tasks/outbound`):

```json
{
  "schema_version": 3,
  "config_version": 42,
  "children": [{
    "child_id": "…",
    "name": "Leo",
    "current_points": 120,
    "quest_band_uid": "04…",
    "quests": [{
      "quest_id": "…",
      "quest_name": "Brush teeth",
      "points": 50,
      "start_time": 1728000000,
      "repeat_weekdays": 127,
      "tz_offset_minutes": -420,
      "estimate_duration_minutes": 15,
      "has_voice_note": true,
      "voice_cdn_url": "https://…",
      "is_completed": false,
      "evolution": { "status": "ready", "l1_url": "…", "geared_url": "…" }
    }]
  }]
}
```

`QUEST_OUTCOME` (hub → PWA `tasks/inbound`): see sync SSOT §3.2 (`current_points_after` — no `capsule_delta`).

Desired sync also carries `pet_companion` + `pet_collection` (exact Pet Arena pack). Optional `evolution` fragment is celebration-only (`in_collection: false`).

---

## 6. UX improvements (locked product intent)

These make the same architecture feel easier and more fun without new engines.

| Who | Improvement | Why |
|---|---|---|
| Parents | **Quick-start quest chips** (Brush teeth, Make bed, …) | Zero blank-title friction |
| Parents | Explicit **Unassigned** vs assigned summary | Matches hub (empty ≠ everyone) |
| Parents | Collapse-to-save remains the only sync verb on Quests | One mental model |
| Kids | Cohort celebrate hint: **“Leo done — Mia still going!”** | Dual-quest feel, not silent name drop |
| Kids | **Pet Collection / active pet** on glass | Points stay parent Review |
| Both | Optional Muse + voice never block NFC | Reliability > spectacle |

Out of MVP (keep listed, don’t build here): durable Evolution job queue, face→art path, SD household snapshot.

---

## 7. Failure & anti-entropy

| Failure | Recovery |
|---|---|
| PWA tab suspended mid-outcome | Hub NVS outbox + `SYNC_HANDSHAKE_*` on resume |
| Stale PWA snapshot | Add-Wins `is_completed` + points HWM on hub |
| CDN art 404 | Synthetic Class Kit / stock buddy; quest still completes |
| NVS full | Compact band_reg + used-children household blob; reclaim + retry |
| Due while Loading | Pending queue; activate only after band session |

---

## 8. Success criteria

1. Parent adds a quest with one tap-chip, assigns kids, collapses → hub has it within one ACK.
2. Kid taps band at due time → Doing immediately (or Nest then Up next).
3. Dual assignees share one ring; first finish celebrates with sibling still-going copy.
4. Phone offline overnight → open app → handshake drains outcomes → Review matches hub.
5. Sync never opens Nest; glass complete never appears without NFC.

---

## 9. Implementation map

| Concern | Primary code |
|---|---|
| Sync body build | `app/src/domain/services/HouseholdQuestSync.ts` |
| Multi-kid invariants | `docs/tech-design/multi-kid-household-architecture.md` |
| Publish / ACK | `app/src/domain/services/SyncOrchestrator.ts` |
| Quests UI | `app/src/ui/components/QuestsPage.tsx` |
| Due / cohort | `hub/include/app/QuestScheduler.h`, `AppState.h` |
| Session + NFC + re-anchor | `hub/src/app/TappyHeroesCoordinator.cpp` |
| Kid overlays | `hub/include/adapters/scenes/OverlayModals.h` |
| Contract QA | `scripts/system-e2e/QUEST_TEST_PLAN.md` |
