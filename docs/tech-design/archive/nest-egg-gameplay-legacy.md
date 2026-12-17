# ARCHIVE — Nest Egg / Treasure Box gameplay (retired)

| Field | Value |
| :--- | :--- |
| **Status** | **ARCHIVED** — do not implement |
| **Archived** | 2026-11-11 |
| **Live canon** | [`../pet-companion-gameplay.md`](../pet-companion-gameplay.md) · pointer [`../game-play-design.md`](../game-play-design.md) |

> Historical Nest Egg/Box + Power hatch + 3D-printable capsule design. Kept for archaeology only.  
> Missing links below (`printable-capsules-*.md`) were never checked in / already removed.

---

# Tappy Heroes — Gameplay Design (historical body)

| Field | Value |
| :--- | :--- |
| **Audience** | Founder, product, firmware, companion PWA, art, print partner |
| **Brand** | Tappy Heroes (never Kiddoji / Hero-Forge in parent-facing copy) |

**What this (retired) game was:** first quest drops a **Spark Egg** or **Treasure Box** into the nest; weekend boss can drop more; everyday quests charge **Power** → hatch/open → **3D-printable** collectible.

**What this game is not:** a cosmetics gacha, a second XP grind, or “Dragon evolves from points” as the main fantasy. Those older ideas are **out** of this design (see §9 Legacy).

---

## 0. Product surfaces (constraints)

| Surface | Role in *this* game |
| :--- | :--- |
| Hero Hub (ESP32-S3, 480×320, NFC) | Nest + boss HUD + quest timer; **2.5D** capsule stages with idle motion; never realtime 3D |
| Quest Band | Only completion verb while a quest is **Executing** |
| Companion PWA | Quests, Review, boss setup, capsule collection, **full 3D viewer**, STL / order print (parent-only) |
| Sync | PWA + IndexedDB owns state → `HOUSEHOLD_STATE_SYNC` → hub display-only |

Idle band tap = Standby / Nest look-only. Never completes a quest. Never adds Power.

---

## 1. The idea (locked)

### 1.1 Kid fantasy

> I finished my first quest and a **Spark Egg** (or **Treasure Box**) showed up in my nest! We can also banish the Messy Monster on the weekend for more. Every quest I finish adds **Power**. When it’s full… *crack!* …and Mom can spin it in 3D and print it for my shelf.

### 1.2 Parent fantasy

Same chores and Review. Weekend team win becomes a keepsake. Open the app → beautiful full-3D model → download STL or order a print.

### 1.3 Core loop (only loop that matters)

```text
WEEKEND
  Parent sets big team quest (≥ 5000 pts, 2+ kids)
    → Messy Monster on hub
    → All assignees finish → Banished
    → Each kid gets random Egg OR Box (rarity from boss difficulty)
    → Nest shows sealed capsule (2.5D idle)

WEEKDAYS
  Quest due → kid does chore → Band tap in Executing
    → Celebration
    → Power +1 on active capsule
    → Hub nest updates **big % progress** + fill + idle motion
    → Power full (100%) → hatch/open reveal on hub (2.5D)

AFTER REVEAL
  Parent app: full 3D spin/zoom of the figure
    → Download STL and/or Order print
    → Optional “On my shelf”
  Hub: revealed figurine sits in nest (2.5D) until next capsule
```

### 1.4 Tap table

| Context | Band tap | Result |
| :--- | :--- | :--- |
| Idle / Standby | Open Nest / Standby | Look only |
| Executing quest | Complete quest | +1 **Power** if incubating; maybe reveal |
| Last sibling finishes combo quest | Complete + Banished | Award Egg or Box into nest |
| After reveal, idle | Standby | Show figurine; no Power |

---

## 2. MVP (ship this, nothing else)

### 2.1 MVP one-liner

Beat Messy Monster → random Egg/Box → charge with Power from quests → hatch on hub (2.5D) → parent full-3D + STL.

### 2.2 In MVP

| Piece | Spec |
| :--- | :--- |
| Messy Monster | Combo quest ≥5000 pts, 2+ kids; HP = points; defeat = all assignees done |
| Capsule award | 50/50 Egg \| Box; one per eligible kid per boss |
| Rarity → Power | Common **3** / Rare **5** / Epic **7** from boss points (see §3.3). MVP catalog may be Common-only SKUs but **table ships** |
| Nest on hub | 2.5D stages + **always-on hatch/open %** (fill ring/bar + big number); idle motion scales with % |
| Parent app | **Full 3D** GLB viewer (spin/zoom) + **Download STL** + safety ack + FDM expectation copy |
| Active nest | 1 capsule charging at a time |
| Companion on hub | Keep a simple Dragon (or chosen hero) as bedroom buddy beside the nest — **no stage-evolution game in MVP** |
| Quest points | Still awarded for Review / parent milestones plumbing — **not** used to evolve the hero in this design |

### 2.3 Out of MVP

| Out | Why |
| :--- | :--- |
| Daily 10% mystery cosmetics / equip hats | Old parallel loot; fights the capsule fantasy |
| Hero stage morph Hatchling→Majestic as gameplay | Old primary loop; replaced by nest/Power/print |
| “Almost Sparks!” stage near-miss | Belongs to old stage game |
| Shared boss cosmetic loot | Replaced by Egg/Box |
| Realtime 3D on hub | Hardware can’t; nest is 2.5D |
| Paid eggs / faster Power / better odds | Pay-to-win |
| Solo-kid boss path | Keep 2+ kids rule for now |
| Full 12-SKU live Rare/Epic art | Post; code table OK |
| Print-partner checkout embedded | Post; MVP = STL (+ optional external order link if free) |
| Unicorn/Kitsune switches, Hero Pass exclusives, NFC-in-figure | Post |

### 2.4 MVP exit criteria

1. Boss Banished → kid sees Egg or Box land in nest at **0%** with idle motion.  
2. Each quest bumps nest **% + fill**; at 100% → hatch/open on hub.  
3. Parent opens full-3D model and downloads STL.  
4. Idle tap never completes or adds Power.  
5. No cosmetics gacha and no hero-evolution overlays in the celebrate stack.  
6. Brand copy: Tappy Heroes.

### 2.5 MVP content (minimum art/SKU)

| catalog_id | Kind | Rarity | Title |
| :--- | :--- | :--- | :--- |
| `creature.ignis_hatchling` | egg | common | Baby Ignis |
| `prop.hero_coin` | box | common | Hero Coin |

Hub: nest cup + egg sealed/charge/ready/reveal + box sealed/charge/ready/reveal + 2 revealed figurine sprites.  
Print: matching STL + GLB per SKU.

---

## 3. Systems

### 3.1 Messy Monster (award gate only)

1. Parent creates weekend **combo quest**: reward points `P ≥ 5000`, assignees = **2+ living kids**.  
2. Spawn boss with `hp = hp_max = P`. No qualifying quest → no boss → no capsule.  
3. Defeat when every living assignee completes that quest.  
4. On defeat: award capsules (this is the **only** boss reward).  
5. Rotating episode title for flavor; same Messy Monster face.

Boss never gates nest Power progress on weekdays. Boss is the weekend drop faucet.

### 3.2 Capsule type (Egg vs Box)

| Param | Value |
| :--- | :--- |
| Roll | **50% Egg / 50% Box** on award |
| Pity | None |
| Stability | Deterministic from `hash(bossId + childId + "type")` |
| Meaning | Egg → creature printable; Box → thing/prop printable |

Kid beat: “Egg or box?!” then result. No “better luck next time.”

### 3.3 Rarity & Power cost

Rarity frozen at award from boss `hpMax` (= combo quest points):

| Rarity | Boss points `P` | Power to hatch/open | MVP SKUs |
| :--- | :--- | ---: | :--- |
| Common | 5,000 – 5,999 | **3** | Yes |
| Rare | 6,000 – 7,999 | **5** | Post art (table live) |
| Epic | 8,000+ | **7** | Post art (table live) |

Parent dial: bigger team quest → rarer capsule → more weekday quests to open. Fair, explainable, not a shop RNG.

If Rare/Epic rolled but no SKU exists yet → fall back to Common pool (log telemetry). Prefer shipping Common-only until catalog grows.

### 3.4 Power

**Power** = number of successful quest completes applied to the active capsule. Not spendable. Not quest points. Not XP.

| Rule | Value |
| :--- | :--- |
| UI (primary) | **Percent to hatch/open** — always visible on nest while charging |
| UI (secondary) | Optional small `2/3` under the % for clarity |
| Formula | `percent = floor(100 * power / power_required)` clamped 0..100 |
| +1 when | Quest Band complete in Executing, or same complete path from parent complete (companion is parent-only — no Kid Mode) |
| Never | Idle tap |
| Idempotent | `capsule_power:{instanceId}:{completionId}` |
| Decay | None |
| Clawback on revoke | None |
| Awarding complete | Boss-defeat tap that **creates** the capsule does **not** add Power (starts at **0%**) |

### 3.5 Capsule state machine

```text
[awarded] → [charging] ──(+Power)──► [ready] → [revealing] → [revealed] → collection
                         Power >= power_required (= 100%)
```

### 3.5.1 Always-on progress (anti-boredom — MVP required)

Kids must **see progress every glance**, not only after a quest. Nest is a living progress toy.

| Element | Spec |
| :--- | :--- |
| **Big %** | Centered under/on capsule, e.g. `33%` / `67%` / `100%` — largest nest label |
| **Fill meter** | Ring around egg/box **or** bar in nest cup; fills with Power (0% empty → 100% full) |
| **Remaining tease** | At &lt;100%: short line `2 quests left` (derived: `power_required - power`) |
| **After +Power** | Complete overlay shows `+Power!` then nest pops to new % (count-up 0.4s) |
| **Near done** | At ≥80%: copy `Almost ready!` + stronger wobble + brighter fill |
| **At 100%** | Fill complete + pulse; auto-reveal on that completing tap |

**Example (Common, need 3 Power):**

| Power | Kid sees |
| :---: | :--- |
| 0/3 | Egg idle, fill empty, **`0%`**, `3 quests left` |
| 1/3 | Fill ~⅓, **`33%`**, `2 quests left` |
| 2/3 | Fill ~⅔, **`67%`**, `Almost ready!` + `1 quest left` |
| 3/3 | **`100%`** → hatch/open |

Same pattern for Box (`% to open`). Never hide the meter on Standby while a capsule is charging.

Hub labels by state:

| State | Kid sees |
| :--- | :--- |
| charging | Egg/Box + **fill + big %** + quests-left / Almost ready |
| ready (100%) | Full fill + pulse → reveal on completing tap |
| revealing | Hatch / lid-open 2.5D (~2.5s) |
| revealed | Figurine in nest (meter hidden) |

### 3.6 Nest occupancy

- **One** active charging capsule.  
- If a new weekend award arrives while busy: hold in parent **inbox** (never discard); promote when active moves to collection after reveal.  
- Hub may show `+N` waiting badge (optional MVP).

### 3.7 Award eligibility & idempotency

- Eligible = living combo assignees with non-revoked completion at defeat.  
- Key: `capsule_award:{bossId}:{childId}` — once only.  
- Solo household: no boss / no capsule in MVP.

### 3.8 Drop pick

```text
kind = Egg|Box roll
rarity = from boss P (with Common fallback if pool empty)
pool = catalog.filter(kind, rarity)
prefer unowned → else allow duplicate (Star chrome = post-MVP)
```

### 3.9 Hub presentation (2.5D only)

| State | Motion / chrome |
| :--- | :--- |
| charging 0–79% | Mild wobble/bounce; fill + **big %** always on |
| charging ≥80% | Stronger wobble; brighter fill; `Almost ready!` |
| ready 100% | Outline pulse; full meter |
| revealing | Crack / open frame sequence |
| revealed | Tiny figurine breathe; meter off |

Art: God Mode / AI masters → clean cel layers → LVGL. **No 3D runtime on hub.**  
Meter can be LVGL arc/bar + label (no extra bitmaps required beyond nest/capsule).

Standby composition when capsule active:

```text
           [ Egg / Box  2.5D ]
         (===== fill =====) 67%
            1 quest left
Hero buddy beside — mascot only.
Boss (if alive) corner/footer only.
```

**Law:** percentage + fill are first-class nest UI, not a tiny footnote.

Celebrate stack:

```text
Quest Complete
  → Boss Banished + capsule drop? (if justDefeated)
  → Capsule Revealing? (if Power completed)
  → Standby / Nest
```

No “Look! Evolving!” **buddy stage morph** in this design (points→stage spectacle on glass).  
**AI Quest Evolution** (Muse L1→Geared plates + congrats WAV on quest complete) is a separate system — see [`../ai-hero-evolution-architecture.md`](../ai-hero-evolution-architecture.md). Do not conflate the two.

### 3.10 Parent presentation (full 3D)

On reveal (and from collection):

| Requirement | MVP |
| :--- | :--- |
| Viewer | **Full 3D** GLB — orbit, zoom, auto-rotate toggle |
| Download | STL from CDN |
| Order print | Soft: “Order a print” deep link or “coming soon” if partner not ready — do **not** block MVP on embedded checkout |
| Safety | One household ack: not for under 3; FDM looks chunky/handmade |
| Gate | Parent surfaces only (COPPA) |

Parents should feel product pride in the 3D viewer. That is part of MVP quality, not a polish phase.

### 3.11 Printable production rules

| Rule | Spec |
| :--- | :--- |
| FDM | 0.4 mm nozzle, ≤45 min @ 0.2 mm, min feature ≥1.5 mm, prefer no supports |
| Files | `sku.stl` + `sku.glb` required for each shipped SKU |
| Safety | Chunky; 3+ labeling |

---

## 4. Platform plumbing (not the game fantasy)

These exist so the household product works. They are **not** competing reward systems in this design.

| Plumbing | Role |
| :--- | :--- |
| Quests + Review + revoke | Real-life verification |
| Quest points ledger | Parent milestones / allowance math if product needs numbers |
| Hero buddy sprite on hub | Identity / comfort mascot next to nest |
| Voice notes, pairing, sync | Existing product |

**Do not ship in this gameplay:** daily random cosmetic drops, hero stage thresholds as kid-facing progression, equippable hat inventory as the collectible.

If legacy code still has cosmetics/stages, leave dormant or hide from kid UX until a future redesign explicitly revives them.

---

## 5. Copy

| Moment | Hub (ASCII) |
| :--- | :--- |
| Award egg | `Spark Egg!` + `0%` |
| Award box | `Treasure Box!` + `0%` |
| Progress (primary) | `33%` (big) |
| Progress (secondary) | `1/3` optional under % |
| Quests left | `2 quests left` |
| Near full (≥80%) | `67%` + `Almost ready!` |
| Power gain beat | `+Power!` → count-up to new % |
| Ready | `100%` then hatch/open |
| Revealing egg | `Look! Hatching!` |
| Revealing box | `Box opening!` |
| Empty nest | `Finish a quest!` |

Parent: “Beat the weekend Messy Monster to earn an Egg or Box. The hub shows % until it hatches. Spin the 3D model, then print it.”

---

## 6. Technical contract

### 6.1 Complete choke point

1. Record quest complete / points (plumbing).  
2. Update Messy Monster progress; maybe defeat.  
3. If justDefeated → award capsule (type + rarity + catalog).  
4. Else if this is the child's **first quest ever** → award starter Egg|Box at 0% Power (idempotent `capsule_award:first-quest:{childId}`).  
5. Else if active charging → Power +1; maybe reveal.  
6. Persist + `HOUSEHOLD_STATE_SYNC`.

No cosmetic roll. No hero_stage recompute for kid fantasy.

### 6.2 Sync sketch

```json
{
  "children": [{
    "child_id": "…",
    "current_points": 4200,
    "hero_type": "dragon",
    "printable_capsule": {
      "active": {
        "instance_id": "cap-uuid",
        "catalog_id": "creature.ignis_hatchling",
        "kind": "egg",
        "rarity": "common",
        "state": "charging",
        "power": 2,
        "power_required": 3,
        "percent": 67,
        "boss_id": "messy-2026-W40"
      },
      "inbox_count": 0,
      "collection": []
    }
  }],
  "weekend_boss": {
    "id": "messy-2026-W40",
    "name": "Messy Monster",
    "episode_title": "vs Laundry Mountain",
    "hp": 5000,
    "hp_max": 5000,
    "combo_quest_id": "quest-abc",
    "active_until": "…",
    "defeated_at": null,
    "capsule_awards_granted": false
  }
}
```

Hub needs: boss HUD + `printable_capsule.active` including `power`, `power_required`, and/or `percent` (+ optional hero buddy slug).  
If `percent` omitted, hub computes `floor(100 * power / power_required)`.  
Hub ignores: STL/GLB URLs, orders, full collection payloads.

### 6.3 Keys

| Event | Key |
| :--- | :--- |
| Starter (first quest) | `capsule_award:first-quest:{childId}` |
| Award (boss) | `capsule_award:{bossId}:{childId}` |
| Power | `capsule_power:{instanceId}:{completionId}` |
| Reveal | `capsule_reveal:{instanceId}` |

### 6.4 Telemetry (no PII)

`capsule_awarded`, `capsule_power`, `capsule_revealed`, `capsule_stl_download`, `capsule_3d_view`.

---

## 7. Phased delivery

| Phase | Ships | Exit |
| :--- | :--- | :--- |
| **MVP** | Boss → Egg/Box → Power → 2.5D nest → reveal → parent full 3D + STL; 2 Common SKUs | Pilot family prints one figure |
| **v1.1** | Expand catalog (~12); Rare/Epic SKUs live | Collection chase |
| **v1.2** | Embedded order-print / kits | Commerce |
| **v1.3** | Seasons / Pass exclusive STLs (never odds); optional NFC figure | Retention merch |

No Phase “cosmetics first” / “dragon evolve first.”

---

## 8. Metrics

| Metric | Target | Kill |
| :--- | :--- | :--- |
| Award → reveal ≤14d | ≥60% | <35% |
| 3D view / reveal | ≥70% | Parents skip viewer → viewer quality fail |
| STL download / reveal | ≥40% | Print value unclear |
| D7 quest completes | ≥ baseline | Capsules distract from chores |
| Confusion tickets (Power/egg) | ~0 by week 2 | Copy/rules too heavy |

---

## 9. Legacy (explicitly superseded)

Do **not** reintroduce into this doc as co-equal systems:

| Old idea | Status |
| :--- | :--- |
| Daily 10% cosmetic loot (shades, hats, equip) | Superseded by Egg/Box collectibles |
| Hero stages Hatchling→Majestic from points as kid game | Superseded; points = plumbing only |
| Shared boss defeat cosmetic | Superseded by capsule award |
| Hero Forge rooms / relics / season gates world layer | Exploratory; not this game |
| Warmth (old capsule unit name) | Renamed **Power** |

Repo keeps `heroStageFromPoints` for **Standby buddy art sync only**. Cosmetics loot, near-miss teasers, evolve morph overlays, HabitCatalog, and `/loot` / `vfx/evolve` art trees are removed.

---

## 10. Risks

- COPPA: 3D/STL/order parent-only.  
- Gambling optics: award is earned boss loot; no paid opens.  
- Print safety: 3+ ack; chunky mesh.  
- Hub flash: one active capsule sprite set resident.  
- Naming clash: quest UI “Power Ring” timer vs capsule **Power** — nest kid UI leads with **`%`**, not the word “Power Ring.” Do not rename the Executing timer in MVP.

---

## 11. Open decisions

| ID | Topic | Recommendation |
| :--- | :--- | :--- |
| D1 | Solo-kid capsules | Defer |
| D2 | Auto-reveal on completing tap vs extra tap | Auto-reveal on the tap that fills Power |
| D3 | Order-print in MVP | Soft link OK; embedded checkout post |
| D4 | Hide legacy cosmetics/stages in app UI now | **Yes** — avoid mixed fantasy |
| D5 | Hero buddy required on Standby | Yes, static mascot OK |

---

## 12. Eng kickoff

**Domain + PWA**

```text
@Codebase Implement Printable Capsules per docs/tech-design/game-play-design.md (canon).
Boss justDefeated → 50/50 egg|box; rarity→power_required; Power +1 on quest complete; reveal; sync printable_capsule.
Parent: full GLB 3D viewer + STL download + safety ack.
Do NOT wire daily cosmetic loot or hero stage morph into the celebrate path.
Idle NFC must not add Power. Tests for award/Power/reveal idempotency.
```

**Hub nest**

```text
@Codebase Standby Nest is the focus: 2.5D capsule + always-visible hatch/open percent.
Parse printable_capsule.active (power, power_required, percent, kind, state).
Show big % + fill meter + "N quests left" / Almost ready; motion scales with %.
On +Power, brief count-up to new %. Sequence: Complete → Banished+drop → Revealing → Nest.
No evolving morph overlay.
```

**Parent 3D**

```text
@Codebase Parent Capsules: full 3D GLB viewer (spin/zoom), STL download, FDM expectation copy, under-3 ack.
Brand Tappy Heroes. No kid checkout.
```

---

## 13. Acceptance checklist

- [ ] Fantasy is nest/Egg/Box/Power/print — not cosmetics or buddy stage-morph “hero evolution” spectacle (AI Quest Evolution plates are out of band for this GDD).  
- [ ] Idle tap = look only.  
- [ ] Boss → random Egg/Box; rarity from difficulty; Power 3/5/7.  
- [ ] Hub always shows hatch/open **% + fill** while charging (anti-boredom).  
- [ ] Hub 2.5D idle nest stages; motion scales with %.  
- [ ] Parent full 3D + STL.  
- [ ] No paid Power/rarity.  
- [ ] Copy: Tappy Heroes.  
