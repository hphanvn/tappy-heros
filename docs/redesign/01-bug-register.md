# 01 — Bug register

**Status:** Findings from `master` on 2026-11-13. Fix these before any redesign work. Most of them are why Pet Arena, Hub Collection, pet talk, AI Coach, and personality feel weaker than their design.
**Read next:** [03 — Optimised design](./03-optimised-design.md)

Every bug has an id, evidence, the effect a child or parent sees, a fix, and the test that should prove the fix. Implementing agents take bugs from here as work packages (see [06](./06-roadmap-work-packages.md)).

| Tag | Meaning |
| --- | --- |
| **[C]** | I read the code at the cited lines myself. |
| **[S]** | Found by a delegated code audit that read the full call path, and in several cases reproduced it with a script. Not re-read line by line by me. |

Severity: **S1** loses or corrupts a child's progress, or breaks a core feature. **S2** makes a core feature visibly wrong. **S3** degrades it.

Line numbers drift. Re-grep before editing.

---

## Summary

| ID | Area | Bug | Sev | Tag |
| --- | --- | --- | --- | --- |
| [PET-01](#pet-01--every-quest-with-ready-art-replaces-the-active-pet) | Pet Arena | Every quest with ready art replaces the active pet. **Intended (owner, D-05)**, not a bug | — | [C] |
| [PET-02](#pet-02--pet-progress-is-not-idempotent) | Pet Arena | The same completion can advance the pet twice | S1 | [C] |
| [PET-03](#pet-03--completing-a-quest-with-a-non-ai-active-pet-clears-the-active-pet) | Pet Arena | A non-AI active pet is cleared on quest complete | S2 | [S] |
| [PET-04](#pet-04--same-species-pets-merge-their-progress) | Pet Arena | Two pets of the same species merge their skills | S2 | [S] |
| [PET-05](#pet-05--pet-progress-is-written-without-waiting) | Pet Arena | Pet progress saved fire-and-forget, can be lost on reload | S2 | [C] |
| [PET-06](#pet-06--the-pack-has-no-cap-on-the-app-side) | Pet Arena, Collection | App pack grows past 16, hub keeps only the first 16 | S2 | [S] |
| [TALK-01](#talk-01--speaking-to-the-pet-never-triggers-a-skill) | Pet talk | Speaking a skill command into the mic goes to chat, not to the skill | S1 | [C] |
| [TALK-02](#talk-02--the-safety-filter-blocks-ordinary-kid-sentences) | Pet talk | Safety filter blocks "fire truck", "scissors for craft", "my fish died" | S2 | [C] |
| [TALK-03](#talk-03--skill-keywords-include-common-words) | Pet talk | Skill keywords include "and", "skill", "trick" | S2 | [S] |
| [TALK-04](#talk-04--speech-recognition-is-fixed-to-english) | Pet talk | Speech recognition fixed to `en-US`, Arena text English only | S2 | [C] |
| [TALK-05](#talk-05--the-microphone-is-played-back-through-the-speaker) | Pet talk | Fallback recorder routes the mic to the speaker | S3 | [C] |
| [COL-01](#col-01--hub-collection-never-downloads-the-real-pet-images) | Hub Collection | Hub never downloads the real Arena images. It draws generated stand-ins. | S1 | [C] |
| [COL-02](#col-02--collection-images-are-cached-forever) | Hub Collection | Cached plate never refreshes when the image URL changes | S2 | [S] |
| [COL-03](#col-03--collection-buffer-is-allocated-in-internal-ram) | Hub Collection | 115 KiB buffer from internal RAM instead of PSRAM | S2 | [C] |
| [COL-04](#col-04--the-hub-collapses-the-pack-by-species) | Hub Collection | Two pets of one species show as one plate | S2 | [C] |
| [COL-05](#col-05--collection-images-are-never-integrity-checked) | Hub Collection | No hash check on Collection images | S3 | [C] |
| [COL-06](#col-06--the-active-pet-is-not-shown-as-active) | Hub Collection | `active_pet_id` ignored, active pet not highlighted | S3 | [C] |
| [COL-07](#col-07--a-failed-image-leaves-a-permanent-gap) | Hub Collection | A failed download leaves an empty slot with no retry | S3 | [S] |
| [COL-08](#col-08--a-full-household-pack-exceeds-the-sync-size-budget) | Hub Collection | Four children with full packs exceed the 16 KiB sync budget | S2 | [S] |
| [SYNC-01](#sync-01--a-full-outbox-drops-the-oldest-unsent-completion) | Sync | Full outbox deletes the oldest unsent completion | S1 | [C] |
| [SYNC-02](#sync-02--completion-ids-restart-at-1-after-a-reset) | Sync | Completion ids restart at 1 after reset, so new completions are discarded as duplicates | S1 | [C] |
| [SYNC-03](#sync-03--every-outcome-is-published-twice) | Sync | Every outcome is published on two topics, and both copies can run pet progress | S1 | [C] |
| [SYNC-04](#sync-04--handshake-and-live-paths-use-different-dedupe-keys) | Sync | Handshake replay and live ingest use different dedupe keys | S1 | [S] |
| [SYNC-05](#sync-05--handshake-silently-drops-records-that-do-not-fit) | Sync | Handshake reply silently omits records past 1,536 bytes | S2 | [C] |
| [SYNC-06](#sync-06--quiet-hours-close-a-quest-without-an-outcome) | Sync | Entering quiet hours closes a running quest without reporting it | S2 | [C] |
| [SYNC-07](#sync-07--hub-repeats-quests-with-a-fixed-24-hours) | Sync | Hub rolls recurring quests by 86,400 s, wrong across daylight saving | S3 | [S] |
| [SYNC-08](#sync-08--a-new-quest-waits-for-ai-art-before-it-reaches-the-hub) | Sync | A new quest waits for AI art before it reaches the hub | S1 | [C] |
| [COACH-01](#coach-01--hero-mirror-week-is-never-offered) | Personality | Hero Mirror Week is built and tested but never offered in the app | S1 | [C] |
| [COACH-02](#coach-02--coach-quests-lose-their-training-goal) | Coach | Applying a Coach pack drops the training goal and hero line | S1 | [S] |
| [COACH-03](#coach-03--review-checklist-defaults-every-item-to-yes) | Personality | Review checklist pre-ticks every item | S1 | [C] |
| [COACH-04](#coach-04--start-latency-is-measured-at-completion) | Personality | "Start latency" measured at completion, so Initiative looks low | S2 | [C] |
| [COACH-05](#coach-05--timeouts-never-reach-the-personality-engine) | Personality | `timedOut` is always false | S2 | [C] |
| [COACH-06](#coach-06--parent-priors-and-recency-do-not-affect-scores) | Personality | Parent priors and lookback are stored but never used in scoring | S2 | [S] |
| [COACH-07](#coach-07--coach-is-locked-when-the-hub-is-offline) | Coach | Coach hidden whenever the hub is offline | S2 | [C] |
| [COACH-08](#coach-08--mirror-week-would-schedule-all-probes-on-one-day) | Personality | Mirror Week tasks are one-shots, so all would land on one day | S2 | [C] |
| [COACH-09](#coach-09--weekly-progress-loses-completions-around-daylight-saving) | Coach | Weekly buckets built with fixed 7×24 h, miss completions at DST | S3 | [C] |
| [COACH-10](#coach-10--plan-for-all-kids-skips-the-topic-check) | Coach | "Plan for all kids" skips the focus-topic requirement | S3 | [S] |
| [COACH-11](#coach-11--prompts-use-english-trait-labels-for-vietnamese-households) | Coach | Prompts use English trait labels for Vietnamese households | S3 | [S] |
| [COACH-12](#coach-12--coach-entitlement-never-expires) | Coach | `renewsAt` stored but never checked | S3 | [C] |
| [SEC-01](#sec-01--security-bugs-that-also-block-launch) | Platform | Shared secrets in the web bundle, unverified firmware, open setup Wi-Fi | S1 | [C] |

---

## Pet Arena

### PET-01 — Every quest with ready art replaces the active pet

**Evidence [C].** After each completion, `App.tsx` advances the active pet and then, if the quest's art is ready, mints a pet for that quest and makes it active.

```ts
// app/src/App.tsx:3157-3189
let result = applyGameplayAfterQuestComplete({ ... });   // advances current active pet
if (evo?.status === 'ready' && l1Url) {
  const minted = mintAiQuestPetFromEvolution({ ... });   // always sets activePetId
```

```ts
// app/src/domain/services/GameplayService.ts:74-79
return new ChildProfile({ ...raw, petCompanion: minted.activePet,
  petCollection: minted.petCollection, activePetId: minted.activePet.id });
```

**Owner decision (2026-11-13):** this is intended. Every finished quest hatches its own pet, and the pet shows in Hub Collection only after the child finishes that quest (D-05). The canon text in `pet-companion-gameplay.md` that says a new pet waits for mastery is out of date. The rest of this entry is kept for the record.

**Canon** (`pet-companion-gameplay.md`, superseded by D-05): the first quest hatches a pet, later quests unlock its skills, and only after the pet is fully mastered does the next quest adopt a new one.

**Effect.** A child with several quests that each have art gets a different active pet after almost every quest. The pet they are playing with in Arena keeps one skill. The pack fills up with untrained pets. The skill loop that is the heart of Pet Arena never plays out. [S] reproduced this with a script: after six quests the active pet had one skill and the pack had six pets.

**Fix.** In `mintAiQuestPetFromEvolution`, mint a new pet only when the child has no AI pet or the active pet `isPetFullyMastered`. Otherwise attach the quest's art to the existing pack entry for that quest without changing `activePetId`, and keep advancing the active pet.

**Test.** Unit: six completions on six quests with ready art leave one active pet with three basic skills and progress on its special skill. System: `gameplay-pwa-loop`, `evo-pwa-approve`, `hub-collection`.

### PET-02 — Pet progress is not idempotent

**Evidence [C].** `applyGameplayAfterQuestComplete` receives `completionId` and discards it (`void opts.completionId;`, `GameplayService.ts:96`). The ingest paths in `App.tsx` (about lines 2399 and 2612) still run gameplay when the ledger shows the completion was already credited. Combined with SYNC-03 and SYNC-04, one band tap can be processed more than once.

**Effect.** The pet learns a skill nobody earned, and the child sees repeated "new skill" toasts.

**Fix.** Store the last applied completion keys on the pet (a small bounded set, for example the last 64). Skip advance when the key is present. Do not call gameplay from the "already credited" branches.

**Test.** Unit: applying the same completion twice gives the same pet as applying it once. System: a new case in `quest-complete-review` that replays the outcome through the handshake.

### PET-03 — Completing a quest with a non-AI active pet clears the active pet

**Evidence [S].** `advancePetOnQuestComplete` returns no `activePet` when the current pet is not an AI pet (`PetCompanion.ts` about line 968). `GameplayService` then writes `activePetId: undefined`.

**Effect.** Arena shows an empty stage even though the child owns AI pets.

**Fix.** Keep the existing active pet, or promote the first AI pet in the pack. Never overwrite a usable pet with nothing.

### PET-04 — Same-species pets merge their progress

**Evidence [S].** `deduplicatePetCollection` merges entries of the same species by taking the maximum of progress and the union of skills (`PetCompanion.ts` about line 1085).

**Effect.** A new pup of the same species as a trained one arrives fully trained.

**Fix.** Deduplicate by `id`, then by `sourceQuestId`. Never merge progress across instances.

### PET-05 — Pet progress is written without waiting

**Evidence [C].** `for (const c of result.children) { void db.saveChildProfile(c.toJSON()); }` (`App.tsx` about line 3192).

**Effect.** Closing the app right after a celebration can lose the new skill.

**Fix.** Await the writes, in one IndexedDB transaction, before sending sync and before acknowledging the outcome.

### PET-06 — The pack has no cap on the app side

**Evidence [S].** The app never limits the pack. The hub stores the first 16 entries it parses (`AppState.h` about line 1698, `kMaxPetCollectionPerChild = 16`). If the active pet is seventeenth, it does not appear on the hub.

**Fix.** Decide the policy with the owner (cap at 16 with a retirement shelf, or raise the hub cap). Until then, the sync builder must always include the active pet and the newest 15.

---

## Talking to the pet

### TALK-01 — Speaking to the pet never triggers a skill

**Evidence [C].** The microphone path sends every transcript to the AI chat:

```ts
// app/src/ui/components/PetCompanionArena.tsx:735-741
const dispatchTranscriptOnce = (text: string) => { ...
  void handleTalkWithPetAiRef.current(cleanText);
};
```

`matchPetVoiceCommand` is only called from the skill chip path (line 472).

**Effect.** The canon promise is "voice commands perform unlocked skills". A child who says "dance party" gets a chat reply, not the dance.

**Fix.** Run `matchPetVoiceCommand` on the transcript first. If it matches an unlocked skill, perform it and let the pet say a short line. If it matches a locked skill, the pet says what quest unlocks it. Otherwise go to chat.

**Test.** Component test with a mocked transcript for an unlocked skill, a locked skill, and a free sentence.

### TALK-02 — The safety filter blocks ordinary kid sentences

**Evidence [C].** `UNSAFE_KID_TOPIC_PATTERNS` (`PetAiConversationService.ts:75-87`) match single words: `fire`, `scissors`, `medicine`, `die`, `stove`.

**Effect.** "There was a fire truck at school", "I used scissors for my craft", "My fish died and I feel sad" all get the safety redirect. The last one is exactly when a child most needs a kind answer.

**Fix.** Match risky intent (action plus object, or first-person self-harm phrases), not lone nouns. Add a "feelings" path for sadness and loss that answers warmly and suggests telling a grown-up. Keep a test table of at least 40 ordinary sentences that must pass and 40 risky ones that must redirect, in both locales.

### TALK-03 — Skill keywords include common words

**Evidence [S].** About 139 catalog skills have keywords such as `and`, `skill`, `trick`. "I love you and my friend" matched a sprite trick.

**Fix.** Strip stopwords from `voiceKeywords` at load, require at least one species-specific word, prefer the longest match. Add a catalog test that fails on stopword keywords.

### TALK-04 — Speech recognition is fixed to English

**Evidence [C].** `rec.lang = 'en-US';` (`PetCompanionArena.tsx:761`). Arena prompts and placeholders are hard-coded English.

**Fix.** Set the language from the app locale. Move Arena strings into `en.ts` and `vi.ts`.

### TALK-05 — The microphone is played back through the speaker

**Evidence [C].** In the fallback recorder, `processor.connect(ctx.destination)` (`PetCompanionArena.tsx:693`).

**Effect.** Echo while the child speaks, on devices that use this path.

**Fix.** Connect the processor to a gain node set to zero.

---

## Hub Collection

### COL-01 — Hub Collection never downloads the real pet images

**Evidence [C].** `ensurePetSpeciesPlateStored` passes `adapters::evolutionFetchIoFromLegacy` to the asset store (`TappyHeroesCoordinator.cpp:2338-2340`). That adapter calls `syntheticEvolutionFetch`, which draws a procedural image and never makes a network request (`EvolutionHttpsFetcher.h:108-111`, `SyntheticEvolutionFetcher.h:595`). The log line then says "Collection plate CDN". The quest prefetch path uses the real `httpsEvolutionFetch` (line 1999).

**Effect.** The core promise of Hub Collection, the same pets as Pet Arena, is not delivered on real hardware. The child sees generated silhouettes, often of the wrong animal (the stand-in guesses species from the URL, which does not contain it). The `hub-collection` suite passes because the stand-in always succeeds.

**Fix.** Use `httpsEvolutionFetch` with the same broker pause the prefetch path uses, and keep the stand-in only as an explicit offline fallback with its own log line. Pass the known species id to the stand-in.

**Test.** Simulator: the Collection suite should assert the log line for a real fetch against the local stack's file server, not only that a plate is bound. This changes what the suite checks and follows the harness procedure. Device: open Collection and compare against Arena.

### COL-02 — Collection images are cached forever

**Evidence [S].** Plates are stored at a path keyed by species, with no expected hash, and an existing file is always accepted (`EvolutionAssetStore.h` about line 347).

**Effect.** Once a plate is stored (including a stand-in from COL-01), new art from Arena never shows.

**Fix.** Key the cache by pet id and URL, or delete the file when the synced URL differs from the stored one.

### COL-03 — Collection buffer is allocated in internal RAM

**Evidence [C].** `std::malloc(domain::kEvoSlabCap)` (`TappyHeroesCoordinator.cpp:2335`), about 115 KiB. The prefetch path uses `evoAlloc`, which takes PSRAM.

**Effect.** On the device, internal RAM is the scarce pool. Allocation failure leaves an empty plate.

**Fix.** Use `domain::evoAlloc` and `evoFree`.

### COL-04 — The hub collapses the pack by species

**Evidence [C].** The parser skips a pack entry if one with the same `species_id` is already stored (`AppState.h:1711-1726`). The app sends a `pet_id` per pet, which the hub does not store.

**Effect.** Arena shows two pets, Collection shows one.

**Fix.** Store `pet_id` per entry and use it as the plate identity.

### COL-05 — Collection images are never integrity-checked

**Evidence [C].** The Collection fetch passes an empty expected hash, and an empty hash skips verification. The app does not send a hash for pack entries (`HouseholdQuestSync.ts:102-119`).

**Fix.** Send `l1_sha256` and `l1_bytes` per pack entry and pass them to the store, as the quest path does.

### COL-06 — The active pet is not shown as active

**Evidence [C].** `active_pet_id` does not appear anywhere under `hub/`. Collection has no highlight for the active pet.

**Fix.** Parse `active_pet_id`. On opening Collection, spotlight that plate with the existing press-zoom style and a halo.

### COL-07 — A failed image leaves a permanent gap

**Evidence [S].** A failed bind is only logged. There is no retry.

**Fix.** Show a "waking up" pedestal and retry in the background, then pop the plate in.

### COL-08 — A full household pack exceeds the sync size budget

**Evidence [S].** Each pack entry carries `l1_url` and `geared_url` (`HouseholdQuestSync.ts:114-115`). Four children with 16 pets each is about 15 KiB before quests, against the app's own 14 KiB soft and 16 KiB hard budget (`mqttBudget.ts`).

**Fix.** Drop `geared_url` and skill lists from pack entries (Collection uses neither). Keep them on `pet_companion` only. Add a test that builds the largest household and asserts the size.

---

## Sync

These are in the path that carries a band tap to Pet Arena. Each one loses or duplicates a child's progress.

### SYNC-01 — A full outbox drops the oldest unsent completion

**Evidence [C].** When the eight-slot outbox is full, the hub looks for an already-sent row to drop. If none exists, `dropIdx` stays 0 and the oldest unsent completion is deleted (`NvsStorageAdapter.h:39-53`).

**Effect.** The hub celebrated, but the app never learns of it: no review, no points, no pet progress.

**Fix.** Never drop an unsent row. Grow the outbox (move it out of NVS into a file) and, at the limit, stop accepting new rows only after warning the parent.

### SYNC-02 — Completion ids restart at 1 after a reset

**Evidence [C].** `m_nextRecordId = 1;` on state clear (`TappyHeroesCoordinator.cpp:3664`). Event ids are `evt-qout-<record_id>` (`HfmpWire.h:205-209`), and the app dedupes on them.

**Effect.** After a factory reset, the first completions reuse old ids. The app discards them as duplicates and acknowledges them, so the hub deletes them.

**Fix.** Make `event_id` globally unique: hub id plus a boot generation stored in NVS plus the counter, or a random id.

### SYNC-03 — Every outcome is published twice

**Evidence [C].** `publishTelemetry(evtTopic, ...)` and then `publishTelemetry(inboundTopic, ...)` for every outcome (`TappyHeroesCoordinator.cpp:4823-4825`). The app subscribes to both.

**Effect.** Two ingests per tap. Points are mostly protected by the ledger key. Pet progress is not (PET-02).

**Fix.** Dedupe in the app by `event_id` at the transport layer before ingest. Then retire the legacy topic once no supported client needs it.

### SYNC-04 — Handshake and live paths use different dedupe keys

**Evidence [S].** Handshake replay uses `inbound_rec_<id>` and live ingest uses `inbound_<event_id>` (`App.tsx` about lines 2314 and 2537). After approval, the same-day guard no longer matches either.

**Fix.** One key everywhere, derived from the unique `event_id` in SYNC-02.

### SYNC-05 — Handshake silently drops records that do not fit

**Evidence [C].** Records are appended to a 1,536-byte reply only while they fit. The rest are skipped with no flag (`TappyHeroesCoordinator.cpp:4116-4119`).

**Fix.** Return `more: true` and a cursor, and have the app request the next page.

### SYNC-06 — Quiet hours close a quest without an outcome

**Evidence [C].** Entering the sleep session calls `clearActiveQuest()` with no timeout outcome (`TappyHeroesCoordinator.cpp:2941-2943`).

**Fix.** Run the normal timeout path for incomplete children before sleeping.

### SYNC-07 — Hub repeats quests with a fixed 24 hours

**Evidence [S].** `nextRepeatStartEpoch` adds 86,400 s (`QuestInfo.h:210-217`). The app uses local wall-clock time.

**Fix.** Roll by local date and time using the synced offset, or wait for the app's next `start_time`.

### SYNC-08 — A new quest waits for AI art before it reaches the hub

**Evidence [C].** `if (!evolution && !doneToday && !hasCompleted) return [];` (`HouseholdQuestSync.ts:228`). Asserted by e2e `Q-ASN-06d` and invariant I2.

**Effect.** If image generation is slow or fails, the parent's new quest never reaches the hub, so the child cannot earn the pet that the art would have created.

**Fix (keeps AI art).** Send the quest immediately. When art becomes ready, the next sync attaches it, and the celebration and Arena mint use it from then on. A quest completed before its art is ready mints the pet as soon as the art lands. This changes I2 and needs owner approval (D-02).

---

## AI Coach and personality

### COACH-01 — Hero Mirror Week is never offered

**Evidence [C].** `buildMirrorWeekATasks` is referenced only in tests. No screen starts it. The Progress and Coach copy tells parents to run it.

**Effect.** Without probe quests the personality engine has almost no data. The radar stays neutral, strengths never appear, and Coach plans cannot personalise. The personality feature looks broken.

**Fix.** Add a "Start Hero Mirror Week" action in Coach that creates the probe tasks, syncs them, and shows progress through the week.

### COACH-02 — Coach quests lose their training goal

**Evidence [S].** `handleApplyCoachPack` (`App.tsx` about line 3521) builds plain tasks and drops `trainingGoal` and `heroLine` from the drafts.

**Effect.** Completing Coach quests never moves the personality profile. Coach cannot learn from its own plans.

**Fix.** Store an `assessment` derived from the training goal and store `heroLine` as the quest's voice script.

### COACH-03 — Review checklist defaults every item to Yes

**Evidence [C].** `for (const item of assessment.checklist) initial[item.id] = true;` (`AuditTab.tsx:179-180`).

**Effect.** A quick approve scores every checklist item as done. Care and quality traits inflate, and the measurement is meaningless.

**Fix.** Start unanswered. Treat unanswered as neutral, not as yes.

### COACH-04 — Start latency is measured at completion

**Evidence [C].** `estimateStartLatencySeconds` subtracts the reminder time from the completion time (`CoachOutcomeService.ts:40-57`). The design defines start latency as the start tap minus the start time.

**Effect.** A child who starts at once and finishes a ten-minute task looks slow to start. Initiative scores low and Coach recommends work on the wrong trait.

**Fix.** Record the time the quest window opened and the time of the tap separately. Until then, return null for latency so it does not score.

### COACH-05 — Timeouts never reach the personality engine

**Evidence [C].** `timedOut: false` is a constant (`CoachOutcomeService.ts:80`).

**Fix.** Map the hub's `timeout` outcome to `timedOut: true`.

### COACH-06 — Parent priors and recency do not affect scores

**Evidence [S].** `PersonalityEngine.ts` averages all outcomes equally and only echoes `parentPriors` into the result. The architecture document specifies a weighted mix with priors and a lookback.

**Fix.** Implement the documented weights and an exponential decay by age of the outcome.

### COACH-07 — Coach is locked when the hub is offline

**Evidence [C].** The Coach tab is wrapped in `PremiumHubGate` with `hubReadyForPremium` (`App.tsx:5821-5835`). The architecture document says Coach is its own product and should degrade gracefully offline.

**Fix.** Gate Coach on its entitlement. Require the hub only for the "send to hub" step.

### COACH-08 — Mirror Week would schedule all probes on one day

**Evidence [C].** Probe tasks are created with `repeatWeekdays: []` (`probeToTask.ts:39-41`), which means one-shot at the next occurrence of the time.

**Fix.** Give each probe its day in the week. Must land with COACH-01.

### COACH-09 — Weekly progress loses completions around daylight saving

**Evidence [C].** Week starts are computed as `thisWeekStart - i * 7 * 24 * 60 * 60 * 1000` (`ProgressAnalytics.ts:127`) and compared with calendar week starts.

**Fix.** Step back by calendar weeks with `setDate`.

### COACH-10 — Plan for all kids skips the topic check

**Evidence [S].** Single-child planning requires a focus topic. The all-children path does not (`CoachTab.tsx` about lines 347 and 385).

**Fix.** Skip or prompt for children without a topic.

### COACH-11 — Prompts use English trait labels for Vietnamese households

**Evidence [S].** `TRAIT_LABELS` and raw prior codes are used in prompts regardless of locale.

**Fix.** Use the localised label function and expand prior codes into sentences.

### COACH-12 — Coach entitlement never expires

**Evidence [C].** `LocalBillingGate.getStatus` returns `active` without comparing `renewsAt` with the current time.

**Fix.** `active && (!renewsAt || renewsAt > Date.now())`.

---

## Platform

### SEC-01 — Security bugs that also block launch

These are covered in [02 §5](./02-design-audit.md#5-platform-and-security). Listed here so the register is complete.

- Shared broker credentials and CDN upload tokens are read from `VITE_*` variables and so are inlined into the public bundle (`MqttWebSocketAdapter.ts:80-81`, `uploadVoiceNote.ts:20`).
- The OTA manifest `sha256` is parsed but never compared, and hub downloads use `setInsecure()` (`Esp32OtaAdapter.cpp:35, 252, 446-457`).
- Upload workers accept writes when no token is configured.
- The setup Wi-Fi network is open (`WifiProvisioningPortal.h:4`).
- The household id is the constant `hh-1` in app and hub.

---

## How the bugs relate

```mermaid
flowchart LR
  TAP["Band tap on hub"] --> OB["Outbox<br/>SYNC-01, SYNC-02"]
  OB --> PUB["Publish twice<br/>SYNC-03"]
  PUB --> ING["App ingest<br/>SYNC-04, SYNC-05"]
  ING --> GP["Pet progress<br/>PET-01, PET-02, PET-05"]
  GP --> ARENA["Pet Arena"]
  GP --> SYNCOUT["Sync to hub<br/>COL-08, PET-06"]
  SYNCOUT --> COL["Hub Collection<br/>COL-01 to COL-07"]
  ING --> PERS["Personality<br/>COACH-03 to COACH-06"]
  PERS --> COACH["Coach plans<br/>COACH-01, COACH-02"]
```

A single tap passes through all of these. Fixing the chain in order (sync identity, then pet progress, then Collection, then personality) gives the biggest improvement for the least change.
