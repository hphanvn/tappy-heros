# Gameplay System Test Plan (Staff QA)

**Product:** Tappy Heroes — Pet Companion reward, closed-economy points, weekend boss, cycle settlement  
**Owner:** System E2E / QA  
**Authority:** PWA (IndexedDB + ledger) is source of truth; hub is display + NFC complete  
**Related:** [`QUEST_TEST_PLAN.md`](./QUEST_TEST_PLAN.md) · [`docs/tech-design/pet-companion-gameplay.md`](../../docs/tech-design/pet-companion-gameplay.md) · [`docs/tech-design/game-play-design.md`](../../docs/tech-design/game-play-design.md)

## 1. Principles

1. **Points before pet progression** — Ledger credit happens first; `applyGameplayAfterQuestComplete` advances Pet Companion after award.
2. **Idempotent credits** — Day-stable `complete_{child}_{task}_{day}` + `inbound_{event_id}` prevent double credit.
3. **Hub Collection ≡ Pet Arena pack** — `pet_collection` on `HOUSEHOLD_STATE_SYNC` is authoritative; hub does not invent career/adventure plates.
4. **Active pet drives celebration** — Quest complete glass prefers `active_pet_<species>` over stale quest L1.
5. **Closed economy** — Parent+child = 100000; parent hit 0 → cycle settle (child 0, parent refill, `cycleIndex++`).

## 2. Risk × Priority

| Risk | Why it hurts | Pri |
|---|---|---|
| Double credit NFC+parent | Economy inflation | **P0** |
| Collection shows career “dummy” pets | Arena ≠ hub pack | **P0** |
| Active pet ≠ quest celebration plate | Trust break after pet switch | **P0** |
| Cycle settle not pushed (`current_points:0`) | Hub shows stale wealth | **P0** |
| Boss defeat without dual-assignee fairness | Fairness break (2+ kids) | **P0** |
| Reconcile ignored after revoke | Hub balance drift | **P0** |
| Solo household boss spawn | Should not create combo boss | **P1** |

## 3. Automation map

| Suite id | Layer | Automates |
|---|---|---|
| `hub-collection` | Hub MQTT + glass | Pet Arena pack → Collection plate count; no career ghost plates |
| `gameplay-boss-reconcile` | Hub MQTT | Weekend boss sync/defeat, `AUDIT_RECONCILIATION` |
| `gameplay-pwa-loop` | PWA+MQTT | Outcome → Home points / boss path |
| `dual-quest` | Hub MQTT | Multi-kid shared `quest_id` cohort |

Unit coverage remains SOT for pure domain (`PointLedger`, `GameplayService`, `PetCompanion`, `HeroProgression`).

## 4. Retired Nest Egg cases

Nest Egg / `printable_capsule` / Power hatch suites (`gameplay-nest-sync`, GP-NEST-*) are **retired** with the Nest loop. Historical design: [`docs/tech-design/archive/nest-egg-gameplay-legacy.md`](../../docs/tech-design/archive/nest-egg-gameplay-legacy.md). Do not re-add nest assertions.

## 5. Pet Collection cases (P0)

| Id | Case | Expect |
|---|---|---|
| GP-PET-01 | Sync 3-pet `pet_collection` | Collection bound 3 plates (`pack=3`) |
| GP-PET-02 | Completed career quest + pack | Plate count still equals pack (no dummy) |
| GP-PET-03 | Quest withdraw, pack remains | Collection still mirrors pack |
| GP-PET-04 | Active pet species on wire | Standby/celebration prefer that species |

Automate via `hub-collection` (+ unit `HouseholdQuestSync` / AppState pet parse).
