# App Parent UX Design System (Tappy Heroes Companion PWA)

**Audience:** busy parents on a phone  
**Surface:** React PWA (`app/`) — cream parent chrome, not the hub’s dark kid UI  
**Paired docs:** [`quest-system-architecture.md`](./quest-system-architecture.md) · [`hub-kid-ux.md`](./hub-kid-ux.md) · **Kid reward SSOT:** [`pet-companion-gameplay.md`](./pet-companion-gameplay.md) · Optional Muse plates: [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md)

**Design read:** Parents abandon tools that feel jargon-heavy or like a second RPG inventory. One clear path: kids → quests → hub (kids play immediately) → **Pet Arena** for companion play. Nest Egg/Box and creature pickers are retired. Muse adventure art is an **optional** celebration side path — Hub Collection is the Pet Arena pack only. See [`multi-kid-household-architecture.md`](./multi-kid-household-architecture.md).

---

## 1. Principles

1. **Daily path is short** — Today · Quests · Kids · More. Age tips and hub setup are not primary tabs.
2. **Pet Arena is first-class kid delight on phone** — Pack / voice / hatch live under Kids → Pet Arena (`/pets`). Hub Collection must mirror that pack.
3. **No creature picker on Add Child** — Nickname + age only. Stock hub buddy slug is silent (`dragon` default). Quest pets come from gameplay hatch / Arena adopt.
4. **Empty assignees = off the hub** — Unassigned stays phone-only. New quests default to all living kids so first-run needs no checkbox gymnastics.
5. **Band can wait** — Nickname first; Quest Band optional at create; link later on Kids / Hub.
6. **One brand: Tappy Heroes** — Header brand is hero-level (not a tiny eyebrow under “Parent”). Install prompt, HTML title, and PWA manifest agree.
7. **Parent voice** — Quests save by tapping the card again; “Send bands”, “Review”, “Undo”, “Age tips”. No SoftAP / NVS jargon on parent surfaces.
8. **One cream system** — Cards use `cream-card` + soft rings. Do not mix leftover dark `mythic-*` panels into the parent shell.
9. **Face photo stays parent-local** — Never land face bytes in durable quest rows / hub (COPPA). Optional Muse jobs may use face ephemerally only.
10. **No dead doors** — Do not ship unused modals/tabs. Band assign lives on Kids + Hub only. Capsules route stays redirected.

---

## 2. Information architecture

```text
Today (/home)     Kids’ today progress + first-run checklist (+ optional art inbox if Muse jobs exist)
Quests (/quests)  Tap to edit → tap again to save → sync chores to hub
Kids (/children)  Profiles + bands · entry to Pet Arena
Pet Arena (/pets) Active companion · voice/skills · pack shelf (exact hub Collection source)
More (/more)      Hub · Rewards* · Age tips · Coach* · Review · Erase hub settings
                  (* = only when hub is paired and online)
```

| Route | Job | Notes |
|---|---|---|
| `/home` | See today progress | Empty → 3-step get-started (hub → kid → quest) |
| `/quests` | Edit quests; sync on collapse | Pet progression advances on complete |
| `/children` | Manage profiles / bands | Primary tab; link into Pet Arena |
| `/pets` | Pet Arena pack + voice stage | SSOT for hub Collection membership |
| `/hub` | Wi‑Fi setup + band inventory | “Send bands” (not a second mystery Sync) |
| `/review` | Approve / undo hub taps | Quest completion review (points) |
| `/age-guide` | Optional tips | Linked from More only |
| `/voice-record` | Attach voice to a quest | Reach from Quests → Voice (needs `taskId`) |

**Removed / never linked:** Capsules parent screen (`/capsules` redirects to More), standalone `AssignBandModal`, orphan `QuestsTab`, hero-type picker on Add Child, Nest Egg/Box inventory, precreated fire celebration framing.

---

## 3. Pet Companion (parent-visible loop)

Matches [`pet-companion-gameplay.md`](./pet-companion-gameplay.md):

1. Parent assigns kids on a quest → collapses card → chore syncs to hub  
2. Kid completes via Quest Band → pet hatch / skill unlock on PWA  
3. Pet Arena shows active companion + pack shelf  
4. Silent `HOUSEHOLD_STATE_SYNC` carries `pet_companion` + `pet_collection` → Hub Collection  
5. Parent/kid can switch active pet or hatch in Arena — hub must stay exact  

Optional Muse adventure-art Approve remains a **side path** (see [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md)) and must **not** add Collection plates.

Copy tokens: prefer **Pet Arena** / **companion** / **pack** over “capsule” / “nest Power” / “printable”.

---

## 4. Assignment rule (phone ↔ hub)

| `assignedChildIds` | Parent UI | Hub sync |
|---|---|---|
| `[]` | Unassigned — stays off hub | Not synced |
| `[id, …]` | Only listed kids | Same |

Pick at least one kid on each quest. Collapsing the quest card pushes the chore to those kids immediately; kids must not wait on optional art jobs to tap-finish on the hub.

---

## 5. Copy tokens

| Avoid | Prefer |
|---|---|
| Pick a companion / Dragon · Unicorn · Kitsune | Nickname + age; pets hatch from quests / Pet Arena |
| Sync to Hub (ambiguous) | Tap quest again to save / **Send bands** |
| Nocturnal Audit | **Review** |
| Dispatch Silent Reconcile | **Send undos to hub** |
| Silicone Colorway | **Band color** |
| Zero-Friction / SoftAP / NVS | **Set up your Hero Hub** / **Wi‑Fi** |
| Factory reset hub | **Erase hub settings** |
| Unpair / release hub | **Unpair this phone (enter hub code)** |
| Life-Skills Curriculum | **Age tips** |
| Nest Egg / capsule / printable | **Pet Arena** / **pet pack** |
| Fire celebration / VFX | Quest complete + active pet plate |

---

## 6. First-run checklist (Today empty state)

Order matches physical setup — hub before household content. Full design: [`hub-pairing-workflow.md`](./hub-pairing-workflow.md).

1. **Connect the hub** — Wi‑Fi + exclusive phone pair  
2. **Add a kid** — nickname + age (no creature); band optional  
3. **Add a quest** — tap to edit, tap again to save · first complete hatches a pet  

When kids exist without a band, Today shows a soft nudge to Kids.  
Open **Pet Arena** from Kids to play with / switch companions.

---

## 7. Visual tokens (parent)

Reuse existing cream tokens (`bg-cream`, `cream-card`, `cream-ink`, `vibrant-mint`, `vibrant-coral`). Prefer mint for primary actions / Approve, coral for destructive / Reject, soft peach for attention banners. Motion: short `active:scale-[0.98]` presses + subtle inbox entrance — no glow stacks, no purple AI defaults.

### Type & copy (iOS-inspired)

- **Floor:** never ship UI below footnote (~13px / `text-xs` / `.ui-footnote`). Body ≈ 17px (`.ui-body`).
- **Roles:** `.ui-large-title` · `.ui-title` · `.ui-headline` · `.ui-body` · `.ui-subhead` · `.ui-footnote`.
- **Less text:** one short label per row; put explanations in `ExpandableDetail`, not the first viewport.
- **Words:** prefer Hub / Kid / Quests / Pair / Add over long instructional sentences.

---

## 8. Do not regress

- Hub NFC-only quest completion stays on firmware (see hub kid UX doc).  
- Desired/reported household sync + ACK after Add Child still required.  
- Auto-sync after MQTT connect remains; manual Send buttons are explicit parent control.  
- Face bytes never in durable quest rows / MQTT / CDN listings after job terminal (Evolution §0 / §1.3).  
- Nest Egg/Box capsules **retired** — Pet Companion owns the kid reward; Hub Collection ≡ Pet Arena pack.  
- Optional Muse plates must never appear as extra Collection pets.
