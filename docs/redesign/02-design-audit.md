# 02 — Design audit: what exists today

**Status:** Snapshot of `master` on 2026-11-13. Code defects are in [01 — Bug register](./01-bug-register.md). This document covers the design: what is strong, and where the experience falls short of what the features promise.
**Read next:** [03 — Optimised design](./03-optimised-design.md)

| Tag | Meaning |
| --- | --- |
| **[C]** | I read the code at the cited lines. |
| **[R]** | I ran it here (simulator, PWA, e2e suites). |
| **[D]** | A repository document says so. |
| **[S]** | From a delegated code audit with a file citation. |
| **[W]** | Public web source, checked 2026-11-13. |

---

## 1. How this was verified

| Check | Result |
| --- | --- |
| Hub simulator build | Built |
| `probe-suite.sh nfc-lifecycle hub-collection dual-quest` | All green on untouched `master` |
| `probe-suite.sh pwa-onboard-pair pwa-smoke` | All green on untouched `master` |
| Screenshots from those runs | In [`evidence/`](./evidence/) |
| Four focused code audits (Pet Arena and pet talk, Hub Collection, Coach and personality, quest sync) | Results in [01](./01-bug-register.md), high-severity items re-read by me |

Not verified: real hardware (frame rate, memory, audio, NFC range), the live cloud, costs, and children using it. The simulator uses generated stand-in pets for Collection, which hides bug COL-01.

---

## 2. What the product is

**Tappy Heroes** is a countertop hub and a parent app. A parent creates quests. At the scheduled time the hub shows the quest with a countdown ring, and the child finishes it by tapping an NFC wristband. Each quest can produce an AI-generated pet. The child trains the pet's skills by doing more quests and plays with it by voice in **Pet Arena**. The hub's **Collection** shows the same pack. **AI Coach** builds quest plans from a **personality profile** that is measured through probe quests (Hero Mirror Week) and parent review.

| Part | What it is |
| --- | --- |
| Hub | WT32-SC01 Plus (ESP32-S3), 480×320 touch screen, LVGL 8, PN532 NFC, I2S speaker. No microphone or camera. |
| App | React + Vite + Tailwind PWA. IndexedDB storage. Pet Arena with a 2.5D skeletal rig, voice chat, skills. Coach, personality radar, Review. |
| Transport | MQTT over TLS to EMQX Cloud. HFMP envelope. Desired/reported sync, handshake, NVS outbox. |
| AI | Image (Gemini, Muse, ClassKit fallback), text-to-speech, LLM chat and planning through Cloudflare Worker gateways. R2 CDN for plates and voice. |
| Simulator | SDL build of the firmware, driven by 22 system suites. |

---

## 3. What is strong

This is the product's identity. The optimised design builds on every item here.

1. **A pet born from the child's real effort.** Each quest can hatch an AI pet with its own art. No routine product on the market makes the reward a unique creature earned by doing chores. Skylight Buddy has one customisable character. Joon has pets, but on the child's own tablet. [W]
2. **A pet the child can talk to.** Pet Arena lets a child speak to their pet and command its skills. This is what makes the pet feel alive, and no competitor in this category does it.
3. **The same pack on the hub.** Collection mirrors Arena, so the pets a child trains on the phone live on the hub in the kitchen.
4. **A Coach that knows the child.** Hero Mirror Week measures traits through ordinary quests, and Coach plans quests that train the right thing for this child. Parents of 4–10 year olds pay for exactly this kind of insight, and competitors offer only fixed chore lists.
5. **The tap.** A physical band on a physical hub ends the quest. Tangible, fast, and each child owns their band.
6. **One hub, several children.** Up to four kids, shared quests, split panes, sibling taps. Invariants I1–I6 and the `dual-quest` suite protect this.
7. **No microphone or camera on the hub.** Voice play happens on the parent's phone with the parent present.
8. **The harness.** Simulator, 22 system suites, and the invariant checks make changes safe.

---

## 4. Where the experience falls short

None of these is a reason to remove a feature. Each is a place where the feature does not yet deliver its promise.

### 4.1 Pet Arena

- **The training loop does not happen.** Because of PET-01, the active pet is replaced on most completions, so children rarely see a pet learn its second and third skill or charge its special.
- **Voice commands do not trigger skills** (TALK-01), and the safety filter refuses ordinary sentences (TALK-02). The two most magical parts of Arena feel broken.
- **Unlocks happen off-stage.** A skill unlocks during outcome ingest and shows as a toast. The pet does not perform the new skill for the child.
- **The pet does not know about the child's day.** Chat has the child's nickname but not what quests they just finished, so the pet cannot say "You brushed your teeth! Want to see my new trick?"

### 4.2 Hub Collection

- **The pets are not the Arena pets** on real hardware (COL-01). This is the largest gap between design and reality in the product.
- **Plates are still images.** `LV_USE_GIF 0` and no animation. [C] `hub/include/lv_conf.h:168`. The Arena pet moves with a skeletal rig. The hub pet does not move at all.
- **The active pet is not marked** (COL-06), and same-species pets collapse (COL-04).
- **Collection is a menu away.** The home screen is a text board with no pet on it. [R]

![Hub household board](./evidence/hub-01-household-board.png)

![Hub collection](./evidence/hub-04-collection.png)

### 4.3 The celebration

The hub shows a static figure, "Quest complete!", and the quest name for 2.0 s, or 3.5 s with art. [R] [C] `OverlayModals.h:403`. The Geared plate and congratulation voice line exist in the evolution pipeline, and the skill just unlocked is known on the app side, but none of that reaches the child in the moment.

![Hub quest complete](./evidence/hub-03-quest-complete.png)

### 4.4 AI Coach and personality

- **The personality loop has no input.** Mirror Week is never offered (COACH-01). Coach quests lose their training goal (COACH-02). Review pre-ticks every checklist item (COACH-03). Latency and timeouts are mis-measured (COACH-04, COACH-05). The radar a parent sees is mostly noise.
- **Coach disappears when the hub is offline** (COACH-07), which is when a parent is most likely to be planning (on a commute, at work).
- **The child never feels the personality work.** Coach writes a `heroLine` per quest ("today we train starting strong"), but it is dropped before it reaches the hub or the pet.

### 4.5 Quests and sync

- **A new quest waits for its art** (SYNC-08). If art generation is slow, the quest does not exist for the child.
- **Progress can be lost or duplicated** between hub and app (SYNC-01 to SYNC-05).
- **Single quests, not routines.** Parents think in "morning" and "bedtime". The quest model already supports a list per child, but there is no grouping or ordering.
- **Text-first for pre-readers.** The four quick templates all use the same star icon. [C]

![Hub doing ring](./evidence/hub-02-doing-power-ring.png)

### 4.6 Parent app

- About seven setup steps, and quests stay locked until a band is linked. [R]
- The household lives in one browser: no account, backup, or second parent. [S] The household id is the constant `hh-1`. [C]
- Rewards are Amazon affiliate tiers. [C] `RewardAffiliate.ts:6`
- Dark-only theme. Band UID shown in the Kids list. Toasts stack. [R]

![App first run](./evidence/app-01-first-run.jpg)

---

## 5. Platform and security

These do not change any feature. They are what stands between the features and a product that can be sold.

| # | Finding | Evidence | What it blocks |
| --- | --- | --- | --- |
| P-1 | Shared MQTT credentials and CDN upload tokens are compiled into the public web bundle. No per-household ACL. | [C] `MqttWebSocketAdapter.ts:80-81`, `uploadVoiceNote.ts:20`, `HttpCdnObjectStore.ts:25-26` | Household isolation. Anyone can read or write any household. |
| P-2 | AI gateway bearer key is read in the client and posted with kid audio and chat. No rate limit on the gateways. | [S] `PetAiConversationService.ts`, worker sources | Cost control, and the key is public. |
| P-3 | Firmware hash is parsed but never checked. Hub downloads skip certificate validation. | [C] `Esp32OtaAdapter.cpp:35, 252, 446-457` | A trustworthy update channel. |
| P-4 | Upload workers accept writes when no token is set. | [S] `scripts/cdn/*.js` | Content integrity. |
| P-5 | Setup Wi-Fi is an open network that collects the home Wi-Fi password. | [C] `WifiProvisioningPortal.h:4` | UK, EU, California connected-device rules. |
| P-6 | Child content is at guessable public URLs containing household and child ids. | [S] `EvolutionOrchestrator.ts` | Privacy of children's pets and voice. |
| P-7 | No accounts, consent records, export, or deletion. | [S] | Required for COPPA and GDPR when children talk to an AI and when face references are used for art. |

Pet talk and face-based art are allowed under COPPA and GDPR with verifiable parental consent, server-held keys, a retention policy, and no disclosure of the child's data for purposes other than the feature. Points P-2, P-6, and P-7 are what make those features shippable. See [05 §7](./05-commercial-plan.md#7-compliance-matrix).

---

## 6. Engineering health

| Finding | Evidence | Consequence |
| --- | --- | --- |
| `App.tsx` is 6,263 lines | [C] | Every change collides. Pet ingest, Coach apply, and sync all live there, which is where most bugs in [01](./01-bug-register.md) are. |
| `TappyHeroesCoordinator.cpp` is 5,704 lines with 19 boolean members | [C] | Hard to change Collection and celebration without touching multi-kid logic. |
| Two outcome topics live at once | [C] `TappyHeroesCoordinator.cpp:4823-4825` | Duplicate ingest (SYNC-03). |
| About 17 MB of image sources in `hub/src/assets`, about 8.6 MB of them `nest_buddy_*`, plus retired Dashboard, mystery hero, and hero-stage code | [C] `du`, [S] | Flash that could hold animated Collection pets. |
| Stripe dependency unused, `LocalBillingGate` stub | [S] | Coach has no real billing path. |

### Documentation and code disagree

| Topic | Document | Code |
| --- | --- | --- |
| When a new pet is adopted | `pet-companion-gameplay.md`: after mastery | `App.tsx`: on every ready-art quest (PET-01) |
| Collection fetches CDN art, never synthesises | `pet-companion-gameplay.md` | Always synthesises (COL-01) |
| Quests wait on art | `app-parent-ux.md`: never | `HouseholdQuestSync.ts:228`: yes |
| Personality weights and lookback | `ai-hero-coach-architecture.md` §3.3 | Flat average, priors unused (COACH-06) |
| Coach works offline | `ai-hero-coach-architecture.md` §1.1 | Gated on hub online (COACH-07) |
| Kid theme | `hub-kid-ux.md`: light | `KidTheme.h`: dark |
| PSRAM | `platformio.ini:3`: 8 MB | `platformio.ini:60`: N8R2, 2 MB |

---

## 7. Commercial position

### 7.1 Market, as checked on 2026-11-13 [W]

| Product | Price | Notes |
| --- | --- | --- |
| Skylight Buddy | $139.99, Plus $39/yr | One device per child. Routines, emoji chore cards, OK-to-wake. Rewards and timers behind the subscription. One customisable character. |
| Goally | about $189–249 + about $15–20/mo | Therapeutic positioning |
| Joon | $12.99/mo or about $80–90/yr | Pet game, on the child's own device |
| Yoto, Tonies | players about $100–150, cards $5–25 | Physical collectibles sell to this age |
| Hatch Rest | $79.99 + $5.99/mo | Sound and OK-to-wake |

### 7.2 Where Tappy Heroes is different

Nobody else combines **a unique AI pet earned by real effort, a pet the child can talk to, a coach that understands the child's personality, and one hub for every child in the house.** That combination is the product. The work is to make each part work as designed and to make the four parts feed each other.

### 7.3 What is missing to sell

Custom PCB not fabricated, no enclosure for children, no costed BOM, no compliance work, and the platform items in §5. See [05](./05-commercial-plan.md).
