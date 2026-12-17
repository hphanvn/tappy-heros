# Multi-Kid Household Architecture

| Field | Value |
| :--- | :--- |
| **Status** | Canon — multi-actor quest + glass |
| **Updated** | 2026-11-11 |
| **Product** | Tappy Heroes Hero Hub + companion PWA |
| **Paired** | [`quest-system-architecture.md`](./quest-system-architecture.md) · [`dual-quest-workflow.md`](./dual-quest-workflow.md) · [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md) · [`pet-companion-gameplay.md`](./pet-companion-gameplay.md) · [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) |

This document is the **principal design** for households with 2+ kids. It supersedes any code path that treats Nest focus or “first child” as a gate for the second kid’s quests.

---

## 1. Problem class (industry framing)

This is a **multi-actor shared-session** problem on a **single physical glass**:

| Concept | Tappy Heroes | Industrial analogue |
|---|---|---|
| Actor | Child + Quest Band | Player / terminal / seat |
| Shared job | Dual quest (`quest_id` + `start_time`) when **both** kids have a wire row | Shared raid / table order / multi-passenger check-in |
| Solo job | Per-child quest row on the wire | Personal ticket |
| Device | One hub LCD + one NFC reader | One kiosk / one POS lane |
| Optional Muse plate | Parent-approved CDN look when present on the quest row | Celebration side path — **never** Collection |
| Pet pack | Per-child `pet_collection` mirrored on Hub Collection | Exact Pet Arena shelf |

**Split planes (do not conflate):**

| Plane | Authority / gate | Notes |
| :--- | :--- | :--- |
| Quest chore row | Wire membership (I2 below) | NFC complete never waits on a second art download once the row is present |
| Muse `evolution` fragment | Optional when `ready` | `in_collection: false` always |
| Pet Arena pack | Desired `pet_companion` + `pet_collection` | Hub Collection exact match — independent of Muse |

---

## 2. Invariants (must always hold)

### I1 — Per-child roster identity

- Each living child has a stable `child_id` on every `HOUSEHOLD_STATE_SYNC`.
- Optional `quest_band_uid` binds NFC → child. Missing band ⇒ no NFC complete for that child; **due auto-wake still allowed**.
- Hub `BandRegistry` replaces bindings from sync (delete child ⇒ band free).

### I2 — Quest wire membership (per child)

For each living assignee of an active (non-settled) task, `HouseholdQuestSync` includes that kid’s quest row when **either**:

1. `evolutionSyncFragmentForChild` returns a fragment (typically Muse `ready`), **or**
2. That kid already has a non-revoked completion / done-today for the quest (post-NFC silent sync must keep `is_completed` — never drop the row after tap).

| Layer | When present |
|---|---|
| Quest row + optional `evolution` | Ready Muse fragment (celebration URLs; `in_collection: false`) |
| Quest row without `evolution` | Completion already recorded (keep wire truth) |
| Omit entire quest row for that kid | No ready fragment **and** no completion yet |
| `pet_collection` / `pet_companion` | Independent desired fields — not gated by Muse |

Shared assignees are independent: Leo has a fragment + Mia does not ⇒ Leo’s row only until Mia qualifies. When Mia’s row appears with the **same** `quest_id` / `start_time`, the shared Executing cohort can form (I3).

Still omitted (unchanged):

- Unassigned tasks (`assignedChildIds = []`)
- One-shot tasks fully settled by parent Review approval

**Product note:** Pet Companion progression runs on the PWA after outcome ingest and must not invent Collection plates from Muse L1s. Hub Collection membership comes only from `pet_collection` ([`pet-companion-gameplay.md`](./pet-companion-gameplay.md)).

### I3 — Shared Executing cohort

Same `quest_id` + same `start_time` across N incomplete kids **on the wire** ⇒ **one** Power Ring:

1. Activate once (deadline = max estimate among incomplete).
2. Any cohort band may NFC-complete **that** child only.
3. Deadline does not reset when a sibling finishes.
4. Non-cohort bands ignored while the window is active (single-glass constraint).
5. Timeout marks all remaining incomplete members together.

### I4 — Glass anchor may move; cohort must not die

If sync withdraws the **glass child’s** copy (edge: settled omit, art revoked, partial payload) but another incomplete cohort member still has the quest:

- **Re-anchor** `ActiveQuestRef.childId` to a remaining member.
- Refresh Executing UI.
- Do **not** dismiss the window.

Dismiss only when no incomplete cohort member remains on the wire.

### I5 — Concurrent unrelated quests (MVP: up to 4)

Different `quest_id`s due at the same time share the glass as **split Executing panes** (max **4**, matching household kid cap). Layout follows the **active count** (2 side-by-side, 3 columns, 4 as 2×2) — not a fixed 4-cell grid. Each pane is ring + name + countdown when space allows. Same-cohort (same quest + start) still uses **one** shared Power Ring (I3). Extra dues beyond 4 slots stay in `pendingActivations[]` and promote when a pane frees.

### I6 — Collapse saves chore; optional Muse Approve adds celebration art

Parent collapse/save:

1. Persist task.
2. Optionally kick Evolution jobs per assignee (side path).
3. `HOUSEHOLD_STATE_SYNC` refreshes roster + pet pack; quest rows follow I2 (ready fragment and/or prior completion).

Parent “Use this” / Approve → mark Muse `ready` → next sync may attach `evolution` on that kid’s quest row (still `in_collection: false`).

---

## 3. State model

```text
                    HOUSEHOLD_STATE_SYNC (desired)
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│ AppState roster                                             │
│  Child[i] { id, band?, quests[] }  ← only ready-art quests  │
│  ActiveQuestRef { childId(anchor), questId, cohortStart,    │
│                   deadline }                                │
│  pendingActivations[] (unrelated dues)                      │
└─────────────────────────────────────────────────────────────┘
          │ due                          │ NFC
          ▼                              ▼
   activateQuest(cohort)          childBelongsToActiveCohort?
          │                              │ yes → complete that child
          ▼                              │ no  → ignore (I5)
   UiScreen::QuestActive                 ▼
                                  remaining? re-anchor UI : clear
```

Adventure Art lives under `TaskDefinition.evolutionByChildId[childId]` on the PWA. The wire always carries `quests[].evolution` when the row is present (ready gate).

---

## 4. Failure modes → required behavior

| Failure | Wrong | Required |
|---|---|---|
| Kid A art `ready`, Kid B `awaiting_approval` | Sync B’s chore without art | A’s row only; B joins after Approve |
| Sync omits glass child’s row mid-Executing | Dismiss Power Ring while siblings remain | Re-anchor to sibling (I4) |
| Second child has no band | “Hub broken” | Auto-wake still works; NFC setup path for unregistered band |
| Two different quests due together | Second band feels dead | Both open as split panes; each band completes its own (I5) |

---

## 5. Module ownership

| Concern | Owner | Must not |
|---|---|---|
| Fan-out + ready-art omit | `HouseholdQuestSync` + `evolutionSyncFragmentForChild` | Sync quest skeleton without ready art |
| Evolution fragment | `evolution/syncWire.ts` | Emit non-ready fragments |
| Cohort membership | `AppState.childBelongsToActiveCohort` | Use “first child only” |
| Due sort / shared activate | `QuestScheduler` | Stack-allocate child arrays |
| Re-anchor on withdraw | `TappyHeroesCoordinator` sync path | Clear Executing while siblings remain |
| Parent art UX | Adventure Art modal / inbox | Sync quest before Approve |

---

## 6. Success criteria (acceptance)

1. Shared quest with A=`ready`, B=`awaiting_approval` → only A appears on hub for that `quest_id`.
2. After B Approve + sync → both kids share `quest_id`/`start_time`; due auto-wake shows both names.
3. B’s band completes B while window stays open for A (or vice versa) once both are on the wire.
4. Mid-Executing sync that drops A’s row re-anchors to B; Power Ring continues.
5. Solo pending art does **not** sync the chore; Approve then syncs with evolution.
6. Native + PWA unit tests cover (1)(4)(5); dual-quest e2e covers (2)(3).

---

## 7. Implementation map

| Piece | Location |
|---|---|
| Sync fan-out (ready-art omit) | `app/src/domain/services/HouseholdQuestSync.ts` |
| Settled / living helpers | `app/src/domain/entities/ChoreTask.ts` |
| Ready evolution fragment | `app/src/domain/evolution/syncWire.ts` |
| Re-anchor on glass withdraw | `hub/src/app/TappyHeroesCoordinator.cpp` |
| Cohort NFC / deadline | `AppState.h`, `completeActiveQuestViaNfc` |
| Contract QA | `scripts/system-e2e/QUEST_TEST_PLAN.md` Q-ASN-* |
| Dual e2e | `app/e2e/system/suites/dual-quest.mjs` |
