# Tappy Heroes Companion PWA — Frontend Design Architecture

| Field | Value |
| :--- | :--- |
| **Status** | Approved & implemented (Phases 1–5); Pet Arena IA updated 2026-11-11 |
| **Date** | 2026-09-09 |
| **Approved** | 2026-09-09 |
| **Product** | Tappy Heroes / Tappy Heroes companion PWA (`app/`) |
| **Audience** | Parents (primary operators). Children play on Hero Hub + Quest Band — **no in-app Kid Mode**. Pet Arena is parent-hosted companion play. |
| **Skills applied** | `.agents/skills/design-taste-frontend`, `redesign-existing-projects`, `high-end-visual-design`, `minimalist-ui` (+ product constraints from existing system architecture) |
| **Out of scope for this doc** | Hub firmware, EMQX provisioning, Stripe/curriculum backend build-out |

---

## 1. Design read

**Reading this as:** redesign of an existing family IoT companion PWA (**parent-only** calm-command), for time-poor parents, with a **calm trust-first** language, leaning toward **soft structuralism** (cool stone canvas, one mint accent, airy mobile layout) — not marketing-landing spectacle, not dark SaaS dashboard, not warm cream/terracotta AI default. Kid delight lives on the Hero Hub Collection / Band; Pet Arena on the phone is parent-hosted companion play (not a Kid Mode complete path).

### Dials (from design-taste-frontend)

| Dial | Value | Why |
| :--- | ---: | :--- |
| `DESIGN_VARIANCE` | 5 | Product UI needs clarity over artsy chaos |
| `MOTION_INTENSITY` | 2 | Parent Mode stays quiet; kid delight is on the hub |
| `VISUAL_DENSITY` | 3 | Fewer chrome elements; one job per screen |

### What this is *not*

- Not a landing page / Awwwards portfolio (high-end-visual-design cinematic rules apply lightly, not as full agency spectacle).
- Not Industrial Brutalist / terminal UI.
- Not purple-glow “AI SaaS”.
- Not the current warm cream + multi-pastel candy dashboard (banned by project frontend rules and redesign audit).

---

## 2. Current-state audit (problems to fix)

### 2.1 Information architecture

| Issue | Evidence | Cost |
| :--- | :--- | :--- |
| **7 bottom tabs** | Home, Quests, Bands, Audit, Voice, Rewards, Learn | Cognitive overload; labels truncated on phones; no clear primary path |
| **Duplicate quest controls** | `CalmCommandView` toggles tasks *and* `QuestsTab` manages tasks | Parents don’t know which screen is canonical |
| **Secondary features promoted to primary nav** | Voice, Rewards, Curriculum | Rare actions compete with daily actions |
| **Factory reset on Home** | Destructive control beside daily routine | Accidental discovery risk; wrong emotional weight |

### 2.2 Visual / craft issues (skill audit)

- Warm cream / butter / peach / lavender multi-accent palette → looks like default “playful AI kids app”.
- Heavy `border-b-4` “toy switch” chrome on almost every control → noise, not hierarchy.
- Dual themes: cream parent screens + dark “mythic wood” secondary tabs → accidental collage.
- Baloo 2 + dense emoji-adjacent energy fights trust-first parent UX.
- Lucide is already in-repo; **do not swap icon libraries mid-redesign** unless approved (skills prefer Phosphor; pragmatism: keep Lucide for v1 redesign to avoid dependency churn).

### 2.3 Broken / fragile logic (product, not just polish)

| Bug / fragility | Behavior today | Correct behavior |
| :--- | :--- | :--- |
| Hub “offline” too aggressive (partially fixed) | Was 60s; now 3 min connecting/online/offline | Keep 3-state presence; UI must distinguish broker vs hub |
| Hub ID hardcoded | `HF-HUB-8856A680ED18` in `App.tsx` | Claim/onboarding must set hub id; empty/mismatch → clear empty state, not silent offline |
| Broker connect vs hub presence conflated in copy | Users think “app connects to hub” | Copy: app connects to **cloud**; hub is **online** only after heartbeat |
| `window.alert` for factory reset / Stripe stubs | Blocks UI; feels broken | Inline toast / confirmation sheet |
| MQTT env bake / deploy mismatch | PWA needs rebuild for `VITE_*`; hub NVS may lag firmware defaults | Onboarding / More → Hub status should surface “listening for hub…” + last hub id |
| QuestsTab “manual complete” vs Hub NFC | Dual paths only | Parent Review is authority for approval; Hub NFC is hardware truth; **no Kid Mode tap path** |
| Empty household | Weak empty states | First-run: Add child → claim hub → assign band (3 steps max) |
| Curriculum / Milestones / Stripe | Mostly aspirational UI | Demote to More; label “coming soon” where not wired |

### 2.4 Redundancy to remove

- Bottom-nav entry for Quests when Home already owns today’s routine toggles.
- Separate “Hub Synced” chip + long hub status blocks repeating the same info on every tab.
- Simulate-hub-tap / debug actions in primary parent surfaces (keep behind More → Developer, or hide in production builds).
- Duplicate onboarding entry points without a single “Hub setup” destination.

---

## 3. Product principles (redesign north star)

1. **One job per screen** — Home = today’s routine; Hub = hardware; Review = approve points; More = everything else; Pet Arena = companion play.
2. **No Kid Mode on phone** — companion is parent-only; kids complete via Quest Band on the hub. Pet Arena is parent-hosted play (not a tap-to-complete path).
3. **Hardware is optional for browsing, required for “synced”** — app usable offline for local ledger edits; hub status never pretends LAN pairing.
4. **Quiet parent** — soft structuralism; playful kid UI is Hub Collection / Band on glass.
5. **No dead ends** — every secondary screen has Back to More (or Home / Kids).
6. **Destructive actions are gated and buried** — parental gate + More → Advanced.

---

## 4. Information architecture (target)

### 4.1 App shell (parent-only)

```text
App launch → Parent Mode only
 ├─ Home (/home)
 ├─ Quests (/quests)
 ├─ Kids (/children) → Pet Arena (/pets)
 ├─ Review (/review)
 └─ More (/more)
      ├─ Hub / Rewards* / Age guide / Coach*
      └─ Advanced (erase hub settings, unpair, debug)
```

### 4.2 Primary navigation

| Tab | Purpose | Primary actions |
| :--- | :--- | :--- |
| **Home** | Today’s routine | Progress, first-run checklist, optional art inbox |
| **Quests** | Edit / save chores | Collapse-to-save sync; assignees |
| **Kids** | Profiles + bands | Entry to **Pet Arena** (`/pets`) — exact Hub Collection source |
| **Review** | Parental audit queue | Approve / revoke / reconcile |
| **More** | Overflow | Hub setup, rewards, curriculum, advanced |

**Pet Arena (`/pets`):** active companion stage, voice/skills, pack shelf. Must stay the SSOT for hub Collection membership ([`pet-companion-gameplay.md`](../tech-design/pet-companion-gameplay.md)).

**Removed from primary nav:** Voice, Rewards, Learn, phone Kid Mode, Capsules inventory.

### 4.3 Tab ID mapping (implementation note — not code yet)

| Current `TabId` | Target |
| :--- | :--- |
| `dashboard` | `home` |
| `bands` | `hub` |
| `audit` | `review` |
| `quests` / `memo` / `milestones` / `curriculum` | reachable from `more` (sub-routes or nested view state) |
| — | new `more` index screen |

### 4.4 First-run flow (empty state)

1. **Add a child** (nickname + age bracket only — zero PII).
2. **Connect hub** (open Hub setup: SoftAP instructions + claim hub id).
3. **Assign a band** (tap-to-assign when hub online; otherwise explain waiting).

Do not show seven empty admin tabs before step 1.

---

## 5. Visual system

### 5.1 Palette (soft structuralism — cool stone + one accent)

| Token | Role | Target direction |
| :--- | :--- | :--- |
| Canvas | App background | Cool light stone (`~#F4F5F7`), subtle mint/sky radial wash at low opacity |
| Surface | Cards / sheets | White |
| Ink | Primary text | Cool near-black (`~#1C2430`) |
| Ink muted | Secondary | Slate gray (`~#6B7280`) |
| Hairline | Borders | `~#E5E7EB` / `ring-black/5` |
| **Accent** | Success / hub online / primary interactive | Teal-mint (`~#0D9488`) — **one accent** |
| Warning | Points / attention | Amber (sparingly) |
| Danger | Revoke / factory reset | Red (sparingly) |

**Banned for this redesign:** warm paper cream stack, terracotta/brass accents, multi-pastel section rainbow, purple AI glow, sudden dark “wood” panels mid-app.

### 5.2 Typography

| Role | Direction |
| :--- | :--- |
| UI / parent | Geometric sans with character — **Outfit** (or Geist if self-hosted later) |
| Meta / hub ids | **JetBrains Mono** / Geist Mono, tabular nums for points |

Avoid: Inter-as-default, Baloo as global UI font, random serif inserts.

### 5.3 Components & chrome

- Prefer **surface + hairline ring** over thick `border-b-4` toy bezels in Parent Mode.
- Cards only when they group an interaction (status, list row, approval item).
- Bottom nav: floating or flush bar with **4** icons; active state = mint tint, not a different pastel per tab.
- Hub presence chip (header): compact — Connecting / Online / Offline (3 min rule).
- Toasts replace `alert()` for non-blocking feedback; confirm sheets for destructive actions.

### 5.4 Motion

- Parent: 200–350ms opacity/transform, soft cubic-bezier; no scroll hijacking.
- Kid: keep mascot bob / confetti / card tap — same accent colors, not a second theme.
- Respect `prefers-reduced-motion` for celebration effects.

### 5.5 Iconography

- **v1 redesign:** keep `lucide-react` (already depended).
- Optional later: migrate to Phosphor Light in one pass (skills preference).

---

## 6. Hub connection UX (logic + copy)

### 6.1 States

| State | When | UI copy |
| :--- | :--- | :--- |
| `connecting` | App start, or after factory reset, until first hub message or timeout | “Connecting to Hub…” |
| `online` | Heartbeat / inbound / setup message from hub | “Hub online” |
| `offline` | No hub message for **3 minutes** | “Hub offline” |

### 6.2 Clarifications users must see (somewhere once, not everywhere)

- The phone talks to the **MQTT broker**, not the hub’s LAN IP.
- Hub online means telemetry on `households/{hh}/hubs/{hubId}/telemetry`.
- Wrong hub id ⇒ forever connecting/offline even if another hub is healthy.

### 6.3 Hub screen content (canonical)

1. Presence + hub id (copyable).
2. Primary CTA: Set up / fix Wi-Fi (onboarding modal).
3. Bands list + assign flow.
4. Sync bands (enabled when broker connected; explain if hub offline).

---

## 7. Screen-by-screen blueprint

### 7.1 Home (Parent)

- Child switcher + points.
- Hub presence one-liner (link to Hub tab if not online).
- “Today’s quests” toggle list (canonical enable/disable).
- If pending approvals > 0 → teaser row → Review.
- Empty: Add child CTA only.

**Remove from Home:** factory reset, deep quest editor, band management.

### 7.2 Hub

- Status block (connecting / online / offline).
- Setup CTA.
- Bands management (current `QuestBandsTab` content, restyled).
- Hide or gate “simulate tap” behind Advanced.

### 7.3 Review

- Pending list first.
- Approve / revoke.
- Auto-approve all (secondary).
- Reconcile to hub when online.

### 7.4 More

- Link list to Manage quests, Voice, Rewards, Age guide.
- Add child.
- Advanced: claim hub, factory reset (gated), optional debug.

### 7.5 Kid Mode — **removed**

Companion PWA is parent-only. Kid play = Hero Hub Collection / Band NFC. Pet Arena on the phone is parent-hosted companion play (not a Kid Mode complete path). Do not reintroduce an in-app Kid Mode without an explicit product decision.

### 7.6 Modals (keep, simplify)

| Modal | Keep? | Change |
| :--- | :--- | :--- |
| Parental gate | Yes | Visual restyle; no logic change |
| Hardware onboarding | Yes | Single hub destination; clearer SoftAP steps |
| Add child | Yes | Shorter copy |
| Assign band | Yes | Trigger after add-child; also from Hub |
| Install banner / iOS install | Yes | Quieter; don’t compete with first-run |

---

## 8. State & logic architecture (frontend)

### 8.1 Keep

- Hexagonal domain entities / services under `app/src/domain`.
- `MqttWebSocketAdapter` + IndexedDB offline cache.
- Hub presence machine (`connecting` \| `online` \| `offline`) with 3-minute timeout.

### 8.2 Fix / clarify in implementation phase

1. **Toast service** — replace alerts for reset / sync errors / success.
2. **Hub id source of truth** — persist claimed hub id in IndexedDB; seed from URL `?hub_id=`; never silently ignore mismatch.
3. **Completion ownership**
   - Hub NFC → inbound event → Review pending (authoritative hardware path).
   - ~~Kid Mode tap~~ — **removed**; do not reintroduce.
   - Parent manual complete in Manage quests → same Review queue.
4. **Sync affordances** — disable or explain Sync when MQTT broker disconnected (separate from hub presence).
5. **Production debug** — `import.meta.env.DEV` gates for simulate-tap / fake Stripe alerts.

### 8.3 Explicit non-goals (this redesign)

- No new backend.
- No BLE provisioning UI beyond current SoftAP instructions.
- No full curriculum/Stripe build — demote and label.
- No icon library migration unless requested after visual pass.

---

## 9. Implementation phases (only after this doc is approved)

| Phase | Deliverable | Risk |
| :--- | :--- | :--- |
| **0 — Approve this doc** | Sign-off on IA + visual direction | — |
| **1 — Tokens & shell** | Palette, type, `AppLayout` 4-tab nav, toast | Low |
| **2 — Home / Hub / Review** | Merge/split screens; move factory reset; hub presence copy | Medium |
| **3 — More + demote secondaries** | Restyle Quests/Voice/Rewards/Curriculum as overflow | Medium |
| **4 — ~~Kid Mode~~** | Removed — parent-only PWA | — |
| **5 — Logic hardening** | Hub id persistence, completion ownership, DEV gates | Medium |
| **6 — QA** | Empty states, offline broker, offline hub, factory reset path | — |

**Do not start Phase 1 until this document is accepted** (or amended).

---

## 10. Open decisions (need your call)

1. **Default mode on launch:** Parent Mode only (Kid Mode removed).
2. ~~Kid Mode quest taps~~ — N/A (removed).
3. **Brand name in chrome:** “Tappy Heroes” vs “Kidoji” vs “Tappy Heroes”?
4. **Icon migration:** stay on Lucide for this redesign, or budget a Phosphor pass?
5. **Dispose of premature edits:** small experimental token/font changes may already exist in `app/tailwind.config.js`, `app/src/index.css`, `app/index.html`, and `ToastStack.tsx` from an earlier start — **revert vs keep as Phase 1 seed** after you approve?

---

## 11. Success criteria

- Parent can enable today’s quests, check hub status, and approve completions in **≤ 3 taps** from launch (after first-run).
- Bottom nav has **exactly 4** primary destinations.
- No warm cream/terracotta multi-pastel primary chrome.
- Hub status never says “offline” until 3 minutes without heartbeat; shows “Connecting…” before that.
- No `window.alert` for routine hub operations.
- Secondary features reachable, but not competing with daily path.

---

## 12. Appendix — skills checklist (how this doc used them)

| Skill | Applied as |
| :--- | :--- |
| `design-taste-frontend` | Design read, dials, anti-default palette, one accent, sans discipline |
| `redesign-existing-projects` | Audit-first, upgrade in place, fix empty/error/loading, no greenfield rewrite |
| `high-end-visual-design` | Soft structuralism vibe, restrained motion, hairline surfaces (not full Awwwards landing) |
| `minimalist-ui` | Flat hierarchy, scarce color, demote chrome, editorial quiet for Parent Mode |
| Image-gen / brandkit / industrial / gpt-taste | **Not primary** for this product shell; revisit only if marketing site or brand board is requested |

---

*End of draft. Reply with approvals or answers to §10 and implementation can begin from Phase 1.*
