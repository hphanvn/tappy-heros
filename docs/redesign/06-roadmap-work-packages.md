# 06 — Roadmap and work packages

**Status:** Proposal. Packages that only fix bugs can start now. Packages that change a documented contract wait for the decision named in [07](./07-decisions.md).
**Read first:** [README](./README.md), [01 — Bug register](./01-bug-register.md)

This is the document an orchestrating agent works from. Phases are ordered by dependency, not by date. Each package is sized for one implementing agent.

---

## 1. How to use this document

### 1.1 Orchestrator

1. Start Phase 0 and the security track (Phase 4, WP-4.1 to WP-4.4) in parallel. Neither depends on the other.
2. Hand each agent the brief in §1.3, filled in from the package.
3. Accept a package only with the evidence in §1.4.
4. Record learnings in `docs/agent-experience/` with its template.

### 1.2 Rules every implementing agent follows

- Do not delete, weaken, or comment out assertions in `test/`, `tests/`, `sim/tests/`, or `app/e2e/system/`. If an existing test fails, the change is wrong.
- `hub/include/domain/` and `hub/include/hal/` are additive only.
- Run `node scripts/agent/check-invariants.mjs` before building and before declaring done.
- Hub, coordinator, AppState, scheduling, NFC, or sync changes run `scripts/agent/suites-for-diff.sh` then `scripts/agent/probe-suite.sh`. Multi-child changes include `dual-quest`.
- Assert what is on the glass or in the hub log, not an acknowledgement.
- No secrets in the repository or the client bundle.
- Harness files change only through Propose, Probe, Compose.
- If a regression is not fixed in two targeted attempts, revert and report.
- **Never remove or replace** Pet Arena, Hub Collection, pet talk, AI Coach, Hero Mirror Week, the personality profile, or AI quest art. Fix and extend them.

### 1.3 Brief template

```text
Work package: WP-x.y  <title>
Bugs: <ids from 01>
Goal: <outcome>
Read first: <doc sections>
Depends on: <WP ids, decision ids>
Flag: <name, default> (only for contract changes)
Touch: <paths>
Acceptance: <observable outcomes>
Verify: check-invariants; <unit>; probe-suite <suites>
Evidence: suite reports, screenshots, new test names
```

### 1.4 Definition of done

- Acceptance shown with evidence. Invariants check clean. Unit tests and mapped suites green.
- Each fixed bug has a test that failed before the fix.
- [01](./01-bug-register.md) updated: the bug marked fixed with the commit.

---

## 2. Phases

| Phase | Name | Outcome |
| --- | --- | --- |
| **0** | Never lose a tap | Every band tap reaches the app exactly once |
| **1** | The pet loop works | Pets train as designed, voice commands work, Collection shows the real pets |
| **2** | Personality is real | Mirror Week runs, measurements are correct, Coach learns from its own quests |
| **3** | Features feed each other | Instant skill banners, pets on Home, moving plates, pet memory, pet voice lines, superpowers, routines |
| **4** | Platform | Accounts, AI proxy, per-hub credentials, signed firmware, consent |
| **5** | Commercial readiness | Hardware, compliance, Plus billing, AI cost measured |

```mermaid
flowchart TD
  P0["Phase 0<br/>Never lose a tap"] --> P1["Phase 1<br/>Pet loop works"]
  P0 --> P2["Phase 2<br/>Personality is real"]
  P1 --> P3["Phase 3<br/>Features feed each other"]
  P2 --> P3
  P4["Phase 4<br/>Platform (start now)"] --> P5["Phase 5<br/>Commercial readiness"]
  P3 --> BETA["Private beta"]
  P4 --> BETA
  BETA --> P5
```

---

## 3. Work packages

### Phase 0 — Never lose a tap

#### WP-0.1 Unique outcome identity

| | |
| --- | --- |
| Bugs | SYNC-02, SYNC-04 |
| Track | HUB, APP |
| Touch | `hub/include/app/HfmpWire.h`, `TappyHeroesCoordinator.cpp` (record id, reset), `NvsStorageAdapter.h`, app ingest in `App.tsx` |
| Read | [04 §3.1](./04-architecture-and-contracts.md#31-quest-outcome), [§4.4](./04-architecture-and-contracts.md#44-ingest) |

**Acceptance:** `event_id` includes a boot generation that increases on factory reset. Live and handshake ingest use one key. After a factory reset, a new completion appears in Review. **Verify:** native tests, `pair-unpair-mqtt`, `quest-complete-review`, `nfc-lifecycle`.

#### WP-0.2 Outbox that never drops an unsent completion

| | |
| --- | --- |
| Bugs | SYNC-01, SYNC-05, and the append-failure case |
| Track | HUB, APP |
| Touch | `NvsStorageAdapter.h`, handshake builder in the coordinator, app handshake |

**Acceptance:** with the broker stopped, 100 taps across two children all reach the app after reconnect. A full outbox never deletes an unacknowledged record (native test). Handshake pages with `more` and `cursor`. **Verify:** `pair-sync`, `empty-fanout`, `dual-quest`, new `offline-burst` suite (harness procedure).

#### WP-0.3 Ingest once

| | |
| --- | --- |
| Bugs | SYNC-03, PET-02, PET-05 |
| Track | APP |
| Touch | MQTT adapter (dedupe by `event_id`), `GameplayService.ts`, ingest paths in `App.tsx` |

**Acceptance:** the same outcome on both topics and again via handshake advances the pet once (unit). Pet progress and ledger are written in one awaited transaction before the ACK. **Verify:** `npm test`, `quest-complete-review`, `gameplay-pwa-loop`.

#### WP-0.4 Quiet hours report the running quest

| | |
| --- | --- |
| Bugs | SYNC-06, SYNC-07 |
| Track | HUB |

**Acceptance:** a quest running at quiet-hours start produces a timeout outcome for incomplete children and none for completed ones. Recurring roll keeps local wall-clock time across a DST change (native test). **Verify:** `quest-hub-edges`, `dual-quest`, `nfc-lifecycle`.

---

### Phase 1 — The pet loop works

#### WP-1.1 Train one pet, as canon says

| | |
| --- | --- |
| Bugs | PET-01, PET-03, PET-04, PET-06 |
| Track | APP |
| Touch | `GameplayService.ts` (`mintAiQuestPetFromEvolution`), `PetCompanion.ts` (`upsertAiQuestPet`, `deduplicatePetCollection`, `advancePetOnQuestComplete`), `App.tsx` gameplay call |
| Read | [03 §3](./03-optimised-design.md#3-pets-born-from-quests-trained-over-time) |
| Depends on | D-05 for the Geared-look attach, D-06 for pack cap policy |

**Acceptance:** six quests with ready art give one active pet with three basic skills and special progress, and the quests' art attached as Geared looks. After mastery, the next ready quest adopts a new pet. Same-species pets keep separate progress. The active pet is always in the synced pack. **Verify:** unit tests reproducing each bug, `gameplay-pwa-loop`, `evo-pwa-approve`, `evo-nfc-swap`, `hub-collection`.

#### WP-1.2 Voice commands and a kind filter

| | |
| --- | --- |
| Bugs | TALK-01, TALK-02, TALK-03, TALK-05 |
| Track | APP |
| Touch | `PetCompanionArena.tsx`, `PetCompanion.ts` (`matchPetVoiceCommand`), `PetAiConversationService.ts`, `PetSpeciesCatalog.ts` (keywords, by script) |

**Acceptance:** a transcript naming an unlocked skill performs it. A locked skill gets "do a quest to teach me". A test table of at least 40 ordinary and 40 risky sentences per locale passes. No stopword keywords in the catalog (test). No mic echo. **Verify:** `npm test`, `pwa-smoke`.

#### WP-1.3 Arena in Vietnamese

| | |
| --- | --- |
| Bugs | TALK-04 |
| Track | APP |

**Acceptance:** recognition language and every Arena string follow the app locale. **Verify:** `npm test`, i18n key-parity test.

#### WP-1.4 Hub Collection shows the real pets

| | |
| --- | --- |
| Bugs | COL-01, COL-02, COL-03, COL-05, COL-07 |
| Track | HUB |
| Touch | `TappyHeroesCoordinator.cpp` (`ensurePetSpeciesPlateStored`, Collection open), `EvolutionAssetStore.h`, `EvolutionHttpsFetcher.h` |
| Read | [04 §5](./04-architecture-and-contracts.md#5-hub-collection-pipeline) |

**Acceptance:** on a device, Collection plates match Arena images. In the simulator, the log shows a real fetch from the e2e file server and the hash check. A changed URL replaces the cached plate. A failed fetch shows a pedestal and retries. Buffers come from PSRAM. **Verify:** `hub-collection`, `evo-prefetch-sim`, `evo-mqtt-budget`, `nfc-lifecycle`, plus a device check. The suite assertion for a real fetch follows the harness procedure.

#### WP-1.5 Pack identity, active spotlight, size budget

| | |
| --- | --- |
| Bugs | COL-04, COL-06, COL-08 |
| Track | HUB, APP |
| Touch | `AppState.h` pack parser, `ChildProfile.h` (additive fields), `CollectionScene.h`, `HouseholdQuestSync.ts` (`petWireFields`) |
| Read | [04 §3.3](./04-architecture-and-contracts.md#33-pet_collection-the-pack) |

**Acceptance:** two pets of one species show as two plates. The active pet is spotlighted on open. A test builds the largest household and asserts the sync fits with 20% headroom. **Verify:** `hub-collection`, `evo-dual-child`, `evo-mqtt-budget`, `dual-quest`.

---

### Phase 2 — Personality is real

#### WP-2.1 Correct measurements

| | |
| --- | --- |
| Bugs | COACH-03, COACH-04, COACH-05, COACH-06, COACH-09 |
| Track | APP, HUB (outcome fields) |
| Touch | `AuditTab.tsx`, `CoachOutcomeService.ts`, `PersonalityEngine.ts`, `ProgressAnalytics.ts`, outcome serialiser on hub (`window_start`) |
| Read | `docs/tech-design/ai-hero-coach-architecture.md` §3.3 |

**Acceptance:** checklist starts unanswered with Yes, Partly, Not yet. Latency uses `window_start` and tap time, or is null. Timeouts reach the engine. Scores follow the documented weights and decay (unit tests from the design examples). Weekly buckets correct across DST (unit test in a DST time zone). **Verify:** `npm test`, `quest-complete-review`.

#### WP-2.2 Start Hero Mirror Week

| | |
| --- | --- |
| Bugs | COACH-01, COACH-08 |
| Track | APP |
| Touch | `CoachTab.tsx`, `probeToTask.ts` |
| Read | `docs/tech-design/ai-hero-coach-personality-quest-battery.md`, [03 §6.2](./03-optimised-design.md#62-hero-mirror-week-as-the-pets-adventure) |

**Acceptance:** one action creates the week's probes, two per day on their own days, synced to the hub. Progress shows through the week. On day 7 the radar has data for every trait with confidence. **Verify:** `npm test`, `quest-crud-sync`, `dual-quest` (siblings starting together).

#### WP-2.3 Coach learns from its own quests

| | |
| --- | --- |
| Bugs | COACH-02, COACH-07, COACH-10, COACH-11, COACH-12 |
| Track | APP |
| Touch | `handleApplyCoachPack` in `App.tsx`, `CoachTab.tsx`, `LlmCurriculumPlanner.ts`, `CharacterInsightService.ts`, `LocalBillingGate.ts`, Coach route gate |

**Acceptance:** an applied Coach quest keeps its assessment and hero line, and completing it moves the profile. Coach opens with the hub offline. "Plan for all" skips children without a topic. Vietnamese prompts use localised labels. Expired entitlement locks. **Verify:** `npm test`, `pwa-smoke`.

---

### Phase 3 — Features feed each other

| WP | Title | Track | Goal | Acceptance highlights | Suites |
| --- | --- | --- | --- | --- | --- |
| **3.1** | Quests sync before art | APP | SYNC-08. Quest reaches hub at once. Art attaches later. A completion before art mints when the art lands. | Flag off: `Q-ASN-06d` unchanged. Flag on: new quest on glass within seconds. Needs D-02 to default on. | `quest-crud-sync`, `evo-manifest-sync`, `dual-quest` |
| **3.2** | Instant skill banner | APP, HUB | `next_unlock` on `pet_companion`. Hub shows the skill and command at the tap. [03 §3.2](./03-optimised-design.md#32-skill-moments) | Banner within 1 s of tap with the network down. App state matches after ingest. | `nfc-lifecycle`, `dual-quest`, `evo-nfc-swap` |
| **3.3** | New celebration | HUB | [03 §5.3](./03-optimised-design.md#53-celebration): bounce, eat, Geared swap, voice line, banner | Sibling tap during celebration handled in the same timing. | `nfc-lifecycle`, `dual-quest`, `evo-nfc-swap` |
| **3.4** | Plates that move | HUB | Breathing, bounce, wiggle with `lv_anim`. Device spike first: frame time and memory with MQTT active. | Spike report. No frame drops below 20 fps on Home with four children. | `hub-collection`, `nfc-lifecycle` |
| **3.5** | Pets on Home | HUB | Household board shows each child's active pet with next-quest bubble and skill dots. System text to diagnostics. | Screenshots for 1 to 4 children. Existing board data unchanged. | `nfc-lifecycle`, `hub-collection`, `dual-quest` |
| **3.6** | Pet memory | APP | [04 §6](./04-architecture-and-contracts.md#6-pet-memory-for-chat) | The pet mentions a quest done today. No growth areas in the prompt (test). Parent can clear memory. | `pwa-smoke` |
| **3.7** | Pet voice lines | APP, HUB | Coach `hero_line` turned into TTS in the pet's voice and sent as `voice_cdn_url` when no parent note exists | The hub plays the line at due time. A parent voice note still wins. | `quest-crud-sync`, `nfc-lifecycle` |
| **3.8** | Superpower reveal | APP, HUB | [03 §6.2](./03-optimised-design.md#62-hero-mirror-week-as-the-pets-adventure): badge, new Geared look, Arena moment | Shown only after Mirror Week. Only strengths. Badge on Collection plate. | `hub-collection`, `evo-nfc-swap` |
| **3.9** | Routines and icons | APP, HUB | `routine_id`, `step_index`, `icon`. Step strip on the glass. About 80 pictograms. | Steps advance per tap. Two children progress independently. Stand-alone quests unchanged. | `dual-quest`, `quest-hub-edges`, new `routine-basic` |
| **3.10** | Gentle mode and quiet-hours setting | APP, HUB | No countdown, kind wording. Quiet hours from settings. | Outcome unchanged in gentle mode. | `quest-hub-edges` |
| **3.11** | Offline start | HUB | Needs D-09. Cached household, taps accepted without network. | Broker down at boot: tap completes, outcome delivered later. | `nfc-lifecycle`, `pair-sync`, new `offline-tap` |
| **3.12** | Sibling cooperation quest | APP | Coach proposes one shared quest a week for two or more children | Both pets in the shared pane. No comparison shown. | `dual-quest` |

---

### Phase 4 — Platform

Start WP-4.1 to WP-4.4 now, in parallel with Phase 0.

| WP | Title | Track | Goal | Acceptance |
| --- | --- | --- | --- | --- |
| **4.1** | TLS and signed firmware | HUB, CI | Remove `setInsecure()`. Check manifest signature and image hash before switching boot slot. Version floor. | Tampered image refused. Device test. `ota-mqtt` green. |
| **4.2** | Upload endpoints always authenticated | CLOUD | No open-when-unset mode | Unauthenticated PUT returns 401 in every configuration |
| **4.3** | Bundle secret guard | CI | Fail on credential-like `VITE_*` values in the built bundle | Planted test credential fails the build. Inventory of shipped secrets. |
| **4.4** | Protected setup Wi-Fi | HUB, APP | Per-device password on glass and in the QR | Two simulated hubs have different passwords. `pwa-onboard-pair` green. |
| **4.5** | Broker capability spike | CLOUD | Per-device auth, ACL, webhooks, server publish on the current plan | Report plus a two-device ACL proof |
| **4.6** | Accounts and household store | CLOUD, APP | [04 §2.2](./04-architecture-and-contracts.md#22-stage-a-accounts-backup-ai-proxy) | Two browsers on one account see the same household. Lost-phone restore. Import of an existing IndexedDB household. |
| **4.7** | AI proxy | CLOUD, APP | All AI calls through the service. Keys server-side. Per-household budgets. | No model key in the bundle. Budget exhaustion gives the "pet is resting" behaviour. |
| **4.8** | Per-hub credentials and claim | CLOUD, HUB, APP | Unique broker identity per hub. `hh-1` removed. | Hub A refused on hub B's topics. `pair-sync`, `pair-unpair-mqtt`, `pwa-pair-unpair-storage`. |
| **4.9** | Consent and privacy centre | APP, CLOUD | Separate consents for pet talk and photo art. Export, delete child, delete household. Retention jobs. | Deleted child absent from database, hub, and content storage (automated test) |
| **4.10** | Private content URLs | CLOUD, APP | Unguessable or signed URLs for plates and voice | No household or child id in public paths |
| **4.11** | Split `App.tsx` | APP | Move ingest, gameplay, Coach apply, and each route into modules, one per change, no behaviour change | `npm test`, `pwa-smoke`, `pwa-onboard-pair` green after each move |
| **4.12** | Split the coordinator | HUB | Controllers for OTA, Pairing, Content (Collection), Power, Sync, Session, QuestRun, one per change | Mapped suites green after each move. `dual-quest` for QuestRun. |
| **4.13** | Stage B counterparty | CLOUD | Needs D-10. Same TS domain modules run in the service. | Pet unlocks with the phone closed. All sync suites green against the service. |

---

### Phase 5 — Commercial readiness

| WP | Title | Starts when |
| --- | --- | --- |
| **5.1** | Costed BOM and kit decision ([05 §3.4](./05-commercial-plan.md#34-costing-tasks)) | Now |
| **5.2** | Rev B board ([05 §3.2](./05-commercial-plan.md#32-proposed-changes-for-the-retail-revision-rev-b)) | After WP-3.4 spike |
| **5.3** | Enclosure, bands, packaging | Now |
| **5.4** | Factory provisioning: Secure Boot, flash encryption, per-device identity | After WP-4.1, WP-4.8 |
| **5.5** | Compliance programme with counsel and a lab ([05 §7](./05-commercial-plan.md#7-compliance-matrix)) | Now |
| **5.6** | AI cost measurement and Plus pricing ([05 §2.2](./05-commercial-plan.md#22-ai-cost-per-household)) | Private beta |
| **5.7** | Plus billing and entitlements (replace `LocalBillingGate`) | After WP-4.6 |
| **5.8** | Hero Tags | After launch |

---

## 4. Parallel groups

| Group | Packages | Note |
| --- | --- | --- |
| A | WP-0.1 → WP-0.2 | Same hub files, in order |
| B | WP-0.3, WP-1.2, WP-1.3 | App, different files. WP-0.3 and WP-1.1 both touch the gameplay call in `App.tsx`: serialise them. |
| C | WP-1.4, WP-1.5 | Hub Collection. Serialise with any other coordinator change. |
| D | WP-2.1, WP-2.2, WP-2.3 | App Coach files. WP-2.3 touches `App.tsx`. |
| E | WP-4.1 to WP-4.5 | Security and cloud, independent of product code |
| F | WP-5.1, WP-5.3, WP-5.5 | No code |

`App.tsx` and `TappyHeroesCoordinator.cpp` are the contention points. One agent at a time on each until WP-4.11 and WP-4.12 have split them.

---

## 5. First ten moves

1. WP-0.1: unique outcome identity.
2. WP-0.3: ingest once, pet progress idempotent.
3. WP-1.1: one pet trained through its skills.
4. WP-1.4: Collection shows the real pets.
5. WP-1.2: voice commands perform skills, kind filter.
6. WP-0.2: outbox that never drops.
7. WP-2.1 and WP-2.2: correct measurement, then start Mirror Week.
8. WP-4.1 to WP-4.4 in parallel throughout: firmware signing, uploads, bundle guard, setup Wi-Fi.
9. WP-3.2 and WP-3.3: instant skill banner and the new celebration.
10. WP-3.5 and WP-3.4: pets on Home, then make them move.

After move 5, put the product in front of children: a child taps, the hub shows their real pet, they open Arena and say the command, and the pet performs the skill it just learned. That is the loop the product was designed around, working end to end for the first time.
