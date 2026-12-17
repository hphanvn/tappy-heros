# Pet Companion Gameplay

| Field | Value |
| :--- | :--- |
| **Status** | Active — replaces career / adventure-art character as the kid quest reward |
| **Updated** | 2026-11-11 |
| **Audience** | Founder, product, firmware, companion PWA |
| **Surfaces** | PWA Pet Arena · Hub Standby / Collection · `HOUSEHOLD_STATE_SYNC` |

Supersedes the Nest Egg/Box loop (historical: [`archive/nest-egg-gameplay-legacy.md`](./archive/nest-egg-gameplay-legacy.md); pointer: [`game-play-design.md`](./game-play-design.md)). Career “adventure art” plates remain optional celebration assets on a quest row, but **must not** populate Hub Collection.

---

## 1. Kid fantasy (locked)

> I finish my first quest and hatch a cute pet! I teach it skills by doing more quests, talk to it in the Pet Arena, and see the same pets on the Hero Hub Collection shelf. When my pet masters everything, the next quest hatches a new friend into my pack.

Parent fantasy: companion PWA stays parent-only. Pet Arena is the play / voice / pack surface. Hub glass shows the living pack for the kid.

---

## 2. Core loop

```text
1st completed quest
  → adopt random cute pet (questsCompletedWithPet = 1, first basic skill unlocked)
  → Pet Arena shows active companion + pack shelf
  → HOUSEHOLD_STATE_SYNC carries pet_companion + pet_collection → Hub Collection

Next quests with same pet
  → unlock remaining basic skills (1 quest each)
  → then charge unique special skill (3 quests)
  → voice commands in Pet Arena perform unlocked skills

Pet fully mastered
  → next quest adopts a NEW pet into petCollection
  → previous pets stay on the pack shelf
  → parent/kid can switch active companion in Pet Arena
```

### Progression schedule (per pet)

| Milestone | Cost | Result |
| :--- | :--- | :--- |
| Hatch / adopt | 1st mission (or pack hatch) | Random species + first basic skill |
| Basic skill | 1 quest each (×3) | Voice-command unlocked |
| Special skill | 3 quests after all basics | Unique ultimate skill |
| Rollover | Next quest after fully mastered | New pet joins pack; old pets kept |

Catalog: `app/src/domain/pets/PetSpeciesCatalog.ts` (~125 species). Domain rules: `PetCompanion.ts` (`advancePetOnQuestComplete`).

---

## 3. Surfaces

| Surface | Role |
| :--- | :--- |
| **PWA Pet Arena** (`/pets`) | Active companion stage, voice/skills, pack gallery, hatch / switch active |
| **PWA Quests** | Completing a quest advances pet progression; quest look aligns to **active** pet |
| **Hub Standby** | Shows active `pet_companion.species_id` plate (`active_pet_<species>`) |
| **Hub Collection** | **Exact** mirror of PWA Pet Arena pack (`pet_collection` species list, same order) |
| **Hub Executing / complete** | Quest celebration art must use active pet species (not a stale career class) |

Empty Collection copy: “Finish a quest to hatch your first pet companion!”

---

## 4. Sync contract (exact arena match)

PWA owns state → MQTT `HOUSEHOLD_STATE_SYNC` → hub display-only.

### Child wire fields

| Field | Meaning |
| :--- | :--- |
| `active_pet_id` | Instance id of the arena’s active companion |
| `pet_companion` | Active pet (species, nickname, skills, quests_completed, …) |
| `pet_collection` | **Full** Pet Arena pack shelf — same pets the PWA shows |

Builder: `getPetArenaPackForSync()` in `HouseholdQuestSync.ts`  
(dedupe rules match `PetArenaPage` / `PetCompanionArena`).

### Exact-match rules (hard)

1. Hub Collection plate count **==** `pet_collection.length` (or 1 from `pet_companion` alone).
2. Hub Collection species list **==** PWA arena pack species list (order preserved; hub dedupes duplicate species).
3. **No** completed career / adventure-art quest plates on Collection — ever.
4. Quest `evolution.in_collection` stays **false**; Collection is pet-pack-only.
5. When a child has an active pet, quest `evolution` asset URLs / `class_label` are aligned to that pet’s `species_id` so quest glass cannot show a mismatched career character.
6. Do not invent default `cyber_pup` plates when species is unknown / missing.
7. Quest **celebration** binding prefers `active_pet_<species>` over a cached quest L1 (avoids stale career art after Arena pet switch).
8. Hub identity today is **species_id** (not `pet_id`). Two Arena instances of the same species collapse to one Collection plate until hub stores instance ids.
9. **AI-only Arena / Collection:** `pet_collection` entries must carry a real CDN `l1_url` (never `hub.local`). Hub fetches that URL into `active_pet_<species>` and **never** synthesizes procedural chibi fillers. Empty pack → empty Collection. Pixel-parity with Arena AI portraits is the same CDN THIMG1 (see `PetImageSyncMatch` test).

### Hub parse

`AppState` reads `pet_companion.species_id` → `ChildProfile.petSpecies` and `pet_collection[].species_id` + `l1_url` → `petCollection[]` / `petCollectionL1Url[]`.  
`ShowCollection` binds **only** that AI pack via `ensurePetSpeciesPlateStored(child, species, l1Url)`.

---

## 5. Known failure modes (fixed / avoid)

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| Extra “dummy” pets on Hub Collection | Completed quest L1s / synth chibi / SVG hatch | Collection binds AI `pet_collection` + CDN `l1_url` only; empty if none |
| Arena pet ≠ quest pet | Quest evolution still carried career `class_label` / CDN path | Align evolution wire to active pet species on sync + on complete/switch |
| Wrong pet silhouette on sim glass | `detectPetSpeciesFromUrl` matched bare `pup`/`cat` substrings | Exact `species_id` token match first |
| Invalid e2e species (`mochi_cat`, `shiba_pup`) | Suite seeded non-catalog ids | Seed real catalog ids (`cyber_pup`, `cloud_kitty`, …) |

---

## 6. Code map

| Area | Path |
| :--- | :--- |
| Domain / progression | `app/src/domain/pets/PetCompanion.ts` |
| Types / catalog | `PetTypes.ts`, `PetSpeciesCatalog.ts` |
| Post-complete mutation | `app/src/domain/services/GameplayService.ts` |
| MQTT builder | `app/src/domain/services/HouseholdQuestSync.ts` |
| Arena UI | `app/src/ui/components/PetArenaPage.tsx`, `PetCompanionArena.tsx` |
| Hub Collection bind | `hub/src/app/TappyHeroesCoordinator.cpp` (`ShowCollection`) |
| Hub pack state | `hub/include/app/AppState.h`, `hub/include/domain/ChildProfile.h` |
| Synth plates (sim) | `hub/include/adapters/SyntheticEvolutionFetcher.h` |
| E2E | `app/e2e/system/suites/hub-collection.mjs` |

---

## 7. Verify

```bash
# Unit
cd app && npm test -- HouseholdQuestSync PetManagementAndSyncMatch
pio test -e native -f test_native_app_state

# Hub glass (required when Collection / AppState / coordinator change)
scripts/agent/suites-for-diff.sh
scripts/agent/probe-suite.sh hub-collection
```

Assert **outcomes**: `Collection bound N plate(s) (pack=N)` with `N` equal to the seeded arena pack — not MQTT ACK alone (G6).
