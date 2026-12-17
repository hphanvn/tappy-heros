# Hub Kid UX Design System (Tappy Heroes)

**Audience:** ages ~5–10, bedside / living-room toy  
**Hardware:** WT32-SC01 Plus — 480×320 landscape TFT, capacitive touch, Quest Band NFC  
**Stack:** LVGL 8 + Montserrat 12/14/16/20/24/32 (no web fonts)

**Design read:** Household board first — kids + next quest; grown-up setup is secondary and shielded from accidental kid actions. The companion PWA is **parent-only** (no phone Kid Mode). Nest Egg/Box printable fantasy is **retired**. Live reward = **Pet Companion** ([`pet-companion-gameplay.md`](./pet-companion-gameplay.md)).

**Canon:** [`quest-system-architecture.md`](./quest-system-architecture.md) (hub↔app quest lifecycle) · [`pet-companion-gameplay.md`](./pet-companion-gameplay.md) (Arena ↔ Collection) · Optional Muse plates: [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) (celebration side path — **not** Collection)

---

## 1. Principles

1. **One job per screen** — Household board (Idle) = clock + every kid’s next quest; Collection = Pet Arena pack; Doing = Power Ring; Complete = celebrate.
2. **Quest Band is the hero button** — Screen taps never complete quests. **One NFC finishes** when a quest is due / Executing. **Tap kid name → Collection** (pet pack).
3. **Kid voice, not engineer voice** — Short sentences, sentence case, no hex UIDs, no “sync/cloud/cooldown/paladin” jargon on kid surfaces.
4. **Honest chrome** — Never show fake streaks, badges, or class names. If data isn’t live, don’t invent it. Collection pets must match the PWA Pet Arena pack exactly.
5. **Warm attention, not alarm** — Gold = next / action; green = plenty of time; amber = halfway; soft coral = almost done (not panic red + “HURRY!”).
6. **Grown-up gates** — Setup bypass requires long-press; Hub ID stays small; pairing is for parents.
7. **Treat-trail / progress graphic only on kid glass** — Quest points stay in the parent app. Never lead celebrate or Doing with `+N points`.

---

## 2. Color tokens — Sunny Play Nest (`KidTheme.h`)

Bright, cute, positive playroom — not night-mode RPG chrome.

| Token | Hex | Use |
|---|---|---|
| Sky wash | `#EAF6FF` | Screen backgrounds |
| Sky band | `#C8E6FF` | Headers / soft strips |
| Cloud | `#FFFFFF` | Panels / Up next / cards |
| Warm panel | `#FFF4E6` | Nest cup / celebration / peek left |
| Ink | `#1A2B3C` | Primary text on light glass |
| Quiet | `#5B6B7C` | Secondary copy |
| Sunshine | `#FFB020` | Up next, CTAs, prompts |
| Mint | `#2DD4A8` / `#12B886` | Treat-trail / success, lots of time |
| Coral | `#FF6B8A` | Almost done (encouraging) |
| Sky accent | `#3BA7FF` | Friendly info |
| Track | `#D0E8F8` | Arc / meter tracks |
| Sunshine soft | `#FFD56A` | Treat-trail / accents |

**FW banner:** `kid-ux-v21-pet-collection`

---

## 3. Screen map (kid journey) — Standby v2

```text
[QR Setup — grown-up] → [Splash] → [Household board / Idle]
        ↑ NFC Quest Band (one tap finishes due / active Doing)
        ↓ quest due (auto-wake or NFC due-bypass)
[Doing — Power Ring]
        ↓ one NFC in window
[Quest Complete] → Household board
```

| Screen | Kid job | Primary copy |
|---|---|---|
| **Household board** (Idle) | See every kid’s next quest + clock | Full-bleed art · compact `HH:MM` · large per-kid tiles **only when that kid has an upcoming quest** (thumbnail = **active Pet Arena companion** CDN plate when synced; **no** mystery/stock chibi filler · name + quest + when) · soft pulse when due · `Tap Quest Band to finish!` only while tiles exist · empty board: `No quests yet` · **tap kid name → Collection** · never invent a “Free time!” dummy quest |
| **Collection** | Browse this kid’s Pet Arena pack | Header `Back` + **Pet Collection** · **3-up scrollable** grid = exact `pet_collection` species list · **press to zoom / release to shrink** (empty: “Finish a quest to hatch your first pet companion!”) · treat-trail footer · exit on Back, **3 min** idle, or active quest / Executing · **never** career/adventure quest plates |
| **Standby** *(legacy / demoted)* | — | Folded into household board; NFC without a due quest stays on the board |
| **Quest peek** (legacy Dashboard) | Optional list — not on primary path | Name + when · speaker affordance · `Finish? Tap your Quest Band!` · no pts |
| **Doing** | Do the quest | Solo: `Go, hero!` + Power Ring + **active pet** (else stock buddy) · Multi unrelated: split by **active count** · `Tap your Quest Band!` |
| **Complete** | Celebrate | Prefer **active pet** plate · quest name only (no points) · short ~1.2s · optional Muse Geared/WAV if ready |
| **Capsule drop / +Power / Reveal** | *(retired)* | Nest Egg/Box fantasy removed — see archive. |
| **Banished** | Weekend win | `Messy Monster banished!` · team win beat (no egg/box drop) |
| **Missed (timeout)** | Soft reset | `Time's up!` · quest name · `Try again next time — you've got this!` · `Your hero is still cheering for you.` |
| **New band** | Hand to grown-up | `New Quest Band! Ask a grown-up to add it in the app` (no UID) |
| **QR Setup** | Don't skip by accident | `Grown-ups: hold to skip` (long-press only) |

---

## 4. Motion

| Moment | Motion |
|---|---|
| Up next ribbon | Soft border breathe ~4s full cycle (2s half) |
| Treat-trail fill | Graphic-only progress on Collection footer (no digits) |
| Power Ring last 15% | Gentle opacity pulse ~700ms (not frantic) |
| Celebration | Active pet plate + audio; auto-dismiss ~1.2s |
| Missed (timeout) | Soft coral title; auto-dismiss ~3.5s |
| Loading / Household board | **No** success tap sound · colon blink on clock · soft gold accent pulse on due-now kid ribbons (~700ms) |
| Collection plate peek | Press → ~200ms overshoot zoom-in · release/slide-off → ~220ms ease-out shrink · antialiased · optional pet “petting” bounce |

---

## 5. Copy rules

- Prefer **Quest Band** (one noun everywhere kids see).
- Prefer **pet / companion / Pet Collection** over career class names on kid glass.
- Prefer **Up next** over “Your next quest” for speed of reading.
- Prefer **Ready now — go!** / **in 5 minutes** (`formatKidFriendlyTimeUntil`) over raw clocks.
- Never put hex UID, Hub ID, broker URLs, or **quest pts** in the kid’s primary read path.

---

## 6. Non-negotiables (do not regress)

- NFC-only quest completion (no on-screen complete).
- Boot gate: sync alone never opens Standby/Nest — only Quest Band NFC (or due auto-wake into Doing).
- Household board taps: **kid name → Collection**; other taps must not complete quests.
- NFC without a due quest stays on the household board (no individual hero screen).
- **Household board stays up after sync** — hibernate backlight OK; NFC finishes when due (due quests may auto-wake Doing — see §8 / M3).
- **One NFC completes** when Executing is already active for that kid’s cohort (no 2s anti-bounce gate).
- Due-quest Doing avatar: prefer **active Pet Arena companion** (else stock buddy) when **one incomplete** assignee remains; show joined kid **names** when **two or more incomplete** kids share the same quest id **and** the same reminder `startTime`. See `dual-quest-workflow.md`.
- Quest Doing ≠ Quest Complete overlays.
- Power Ring remains the kid timer; MM:SS stays secondary.
- After quest complete/timeout (band session, no more pending) → household board / Standby, not Dashboard.
- Quest peek row tap may **replay** a parent voice note; it must never mark the quest complete (NFC-only completion).
- Collection plates ≡ Pet Arena `pet_collection` (no career L1 fillers).

---

## 7. Implementation map

| Area | Files |
|---|---|
| Standby | `hub/include/adapters/scenes/StandbyScene.h` |
| Collection (Pet Arena pack) | `hub/include/adapters/scenes/CollectionScene.h` |
| Quest peek (legacy) | `hub/include/adapters/scenes/DashboardScene.h` |
| Household board (Idle) | `hub/include/adapters/scenes/LoadingScene.h` |
| Overlays | `hub/include/adapters/scenes/OverlayModals.h` |
| QR / Splash | `QrSetupScene.h`, `SplashScene.h` |
| Boot labels / pet pack parse | `hub/include/app/AppState.h` |
| Timing copy | `hub/include/domain/QuestInfo.h` |
| Navigation | `hub/src/app/TappyHeroesCoordinator.cpp` |

**FW banner:** `kid-ux-v21-pet-collection` — confirm on Serial after flash.

---

## 8. Loading / session gate (parent sync vs kid wake)

| Trigger | Allowed UI |
|---|---|
| `HOUSEHOLD_STATE_SYNC` / ACK | Stay on **Loading** / household board (update data only). Never open Standby without band session. |
| Quest Band NFC | Open band session. If that child’s quest is **already due** (or within ~3 min NTP grace), **open Doing** immediately — no second glass tap. |
| Quest `start_time` due while asleep (no band session) | **Auto-wake glass into Doing** (`m_alarmWakeActive`). Kid still taps Quest Band to complete — no phantom completes. |
| Quest due while band session active | Open **Doing** — do not linger on Ready / skip Dashboard. Cohort rules unchanged. |
| Quest complete (band session, cohort remaining) | Celebrate that kid (active pet plate) → refresh Doing. |
| Quest complete (band session, cohort empty) | Celebrate → next unrelated pending, else household board / Standby. |
| Quest timeout (band session) | Show **Time's up!** → mark remaining cohort undone → next pending / board. |
| Name tap | Open **Collection** (Pet Arena pack). |
| Inactivity on Collection | Back to household board after ~3 min. |

`m_bandSessionActive` is set by NFC. Due-quest activation may use `m_alarmWakeActive` (auto-wake) or a band session; NFC still completes.

---

## 9. Success criteria

A kid should be able to:

1. Tap their Quest Band and immediately meet their board / Doing if due.
2. Tap their **name** and see their **Pet Collection** matching Pet Arena.
3. Never think tapping the glass “should complete” a quest.
4. Feel encouraged (not yelled at) when the Power Ring runs low.
5. Celebrate with their **active pet** — not quest points or career class names.

Grown-ups should be able to set up the hub without kids casually tapping past QR setup. Quest points live in the companion app; pet play lives in Pet Arena + Hub Collection.
