# Companion Web App Test Plan (Staff QA)

**Product:** Tappy Heroes / Hero Forge — Companion PWA (Vite + React)  
**Owner:** System E2E / QA  
**Scope:** Real parent (and kid) **UI interaction** against a live Vite app, local Mosquitto, and hub simulator — the same path a phone uses  
**Related:** [`QUEST_TEST_PLAN.md`](./QUEST_TEST_PLAN.md) · [`GAMEPLAY_TEST_PLAN.md`](./GAMEPLAY_TEST_PLAN.md)  
**Authority:** PWA IndexedDB + ledger are source of truth; hub is display + NFC complete

## 1. Principles (non-negotiable)

1. **Click what parents click** — Primary assertions go through Playwright against visible CTAs/labels (`getByRole`, `getByLabel`, `getByPlaceholder`). Prefer dialog-scoped locators.
2. **No harness-as-parent for happy paths** — Do **not** call `publishHousehold` / seed full IDB to fake a flow that the UI can perform (Add child, Add quest, Pair, Approve). Harness MQTT is allowed only as:
   - **Hub→phone inject** (e.g. `QUEST_OUTCOME`, telemetry that the glass would send), or
   - **Negative / race setup** that UI cannot create alone.
3. **No overlay kill by default** — Do **not** `display:none` on `.fixed.inset-0`. That hides AddChild / ParentalGate / HardwareOnboarding / Install. Dismiss install with its real **Got It!** / close control when it blocks; leave product modals alone.
4. **Presence is part of the product** — Assert hub chip **Online / Connecting… / Offline** and empty-home Hub step before premium or sync-dependent steps. Broker connected ≠ hub online.
5. **Pair identity is sticky** — Suites set `tappyheroes.clientId` **once** per browser context (same as a phone install). Clearing it mid-suite simulates a second phone (`already_paired`).
6. **Desired state from UI** — Collapse quest card / leave editor / Add child submit must produce `HOUSEHOLD_STATE_SYNC` (listen on MQTT) and hub ACK when online.
7. **Persist before ACK** — Still owned by Quest plan; web-app suites must not regress Review-empty-forever.
8. **No Kid Mode** — Companion is parent-only; completion credit is hub NFC (+ parent Review). Do not test phone tap-to-complete.

## 2. Risk × Priority

| Risk | Why it hurts | Pri |
|---|---|---|
| Pair / reclaim broken (`already_paired`, wrong nonce) | Family cannot onboard | **P0** |
| Add child / Add quest never syncs when Online | Glass empty forever | **P0** |
| Empty-children sync wipe from UI | All kids/quests vanish on hub | **P0** |
| Review Approve / Undo / PIN broken | Parent cannot audit NFC taps | **P0** |
| Overlay / gate skipped in automation | Ship untested modals | **P0** |
| ~~Kid Mode + NFC double credit~~ | Removed with Kid Mode | — |
| Premium routes reachable while unpaired/offline | Broken Capsules/Coach/Rewards | **P1** |
| Offline create then reconnect never pushes | Stale phone vs glass | **P1** |
| Remove child / unpair leaves orphans | Ghost assignees / wrong client | **P1** |
| Install / iOS banner forever blocks CTAs | First-run abandonment | **P1** |
| Midnight auto-approve surprise / stuck pending | Trust break | **P1** |
| Band assign / Send bands UX wrong | NFC never wakes | **P1** |
| Voice note checkbox without blob | Fake “* message” on hub | **P2** |
| Theme / PIN / OTA dismiss only | Settings polish | **P2** |

## 3. Layers & anti-patterns

| Layer | What | Use for |
|---|---|---|
| **A. UI→MQTT→Hub** | Playwright + live Vite + Mosquitto + hub sim | Pair, CRUD, Review, bands, presence |
| **B. Hub→UI inject** | Harness publishes inbound wire; UI must show result | `QUEST_OUTCOME`, boss/telemetry edges |
| **C. Hub-only MQTT** | Existing non-PWA suites | Cap, NFC glass, reconcile — keep; do not re-home here |
| **D. Unit / domain** | Vitest | Clamps, ledger math, merge races |

**Anti-patterns (reject in review):**

- Seeding `child_profiles` + quests in IDB then claiming “Add child works”
- Hiding `.fixed.inset-0` before clicking Add / Pair / PIN
- Soft-PASS when click timed out (“quest editor exercised” without assert)
- Using `networkidle` as the only readiness signal (prefer role/text + hub chip)
- One mega-suite that runs 40 minutes — split by journey

## 4. Automation map (proposed)

Existing PWA suites stay; new suites replace harness-heavy gaps with real clicks.

| Suite id | `needsPwa` | Journey | Status |
|---|---|---|---|
| `pwa-smoke` | yes | Empty home Add child + Add quest (hardened helpers) | **AUTO** |
| `quest-complete-review` | yes | Review after outcome inject | **AUTO** — keep inject; add real Remove quest later |
| `gameplay-pwa-loop` | yes | Outcome → nest / points / cycle | **AUTO** — keep inject; add UI navigation asserts |
| `pwa-onboard-pair` | yes | Empty home → Connect → claim → Online → Add child | **AUTO** |
| `pair-unpair-mqtt` | no | HUB_CLAIM / HUB_RELEASE wrong+cancel+confirm / Forget / reclaim | **AUTO** |
| `pwa-pair-unpair-storage` | yes | Pair + IDB persist, Clear phone data, reclaim, Unpair wipe, re-pair | **AUTO** |
| `pwa-cancel-unhappy` | yes | Cancel/abort: add child, Cancel&remove, unlink/remove, assign, quest draft, parental, clear confirm, unpair, pair later | **AUTO** |
| `pwa-quest-crud-ui` | yes | Add / edit / remove / assign / unassign via Quests UI → hub ACK | **GAP** |
| `pwa-kids-bands` | yes | Kids Add/Remove, band link/unlink, Send bands, premium gate | **GAP** |
| ~~`pwa-review-kid`~~ | — | **Dropped** — Kid Mode removed; use `quest-complete-review` for Review | — |
| `pwa-presence-offline` | yes | Offline create, reconnect sync, premium redirects, empty-children guard | **GAP** |
| `pwa-more-settings` | yes | Theme, PIN setup/verify, midnight toggle, unpair / factory reset | **GAP** |
| `pwa-capsules-boss` | yes | Capsules empty/active, weekend boss strip, STL PIN gate | **GAP** |

CI: each suite is one matrix cell (`SYSTEM_E2E_WITH_PWA=1`). Shared helpers go in `app/e2e/system/pwa-helpers.mjs` (open app, dismiss **install only**, wait Online, open dialog).

---

## 5. Test case catalog

Status: **AUTO** · **UNIT** · **MANUAL** · **GAP**  
Legend for steps: **UI** = Playwright click/type; **MQTT\*** = harness inject allowed; **HUB** = assert hub log / glass.

### 5.1 First run & install (WA-INST)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-INST-01 | Empty home composition | Fresh context → `/home` | “Let’s go”; steps Hub / Child / Quest; brand visible | P0 | AUTO `pwa-onboard-pair` |
| WA-INST-02 | Install banner dismiss | Banner visible → **Got It!** / close | Banner gone; CTAs clickable; no CSS overlay kill | P1 | GAP |
| WA-INST-03 | iOS install guide | Force iOS UA → Install | `IosInstallModal` copy; dismiss returns to home | P2 | MANUAL / GAP |
| WA-INST-04 | Standalone no banner | `display-mode: standalone` | Install chrome hidden | P2 | UNIT / GAP |
| WA-INST-05 | Deep link `/setup` | Open `/setup?hub_id=&nonce=` | Lands home with pending claim; onboarding opens | P0 | AUTO `pwa-onboard-pair` |

### 5.2 Pairing & hub presence (WA-PAIR)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-PAIR-01 | Connect from empty home | **Connect** → HardwareOnboarding | Modal: Pair your Hero Hub | P0 | AUTO `pwa-onboard-pair` |
| WA-PAIR-02 | Auto-claim with nonce | Hub shows QR (`p`) → deep link / pending nonce → MQTT up | Claim ACK; chip → Online; toast/success | P0 | AUTO partial `pwa-onboard-pair` (WA-INST-05) |
| WA-PAIR-03 | Manual Hub ID + code | Enter id + 6-char → **Pair this phone** | Success; pairedHubId set | P0 | AUTO `pwa-onboard-pair` |
| WA-PAIR-04 | Post-pair Add child CTA | Success → **Add a child** | AddChildModal opens (New hero) | P0 | AUTO `pwa-onboard-pair` |
| WA-PAIR-05 | Do this later | Success → **Do this later** | Modal closes; Home Hub ✓ / Online | P1 | AUTO `pwa-cancel-unhappy` (Setup path) |
| WA-PAIR-06 | `already_paired` second client | Pair phone A; new `clientId` tries claim | User-facing reclaim / Factory Reset copy | P0 | AUTO partial `pwa-onboard-pair` |
| WA-PAIR-07 | Invalid / expired nonce | Bad nonce claim | Mapped error string; not silent fail | P1 | GAP |
| WA-PAIR-08 | Chip Connecting → Online | After pair, wait | Header shows Online + last-4; Home Hub “Online” | P0 | AUTO `pwa-onboard-pair` |
| WA-PAIR-09 | Chip Offline after silence | Stop hub MQTT traffic >90s | Chip Offline; premium locked | P1 | GAP `pwa-presence-offline` |
| WA-PAIR-10 | Setup from `/hub` | More/Hub → **Setup** | Same onboarding modal | P1 | GAP |
| WA-PAIR-11 | Show Pair QR on hub | More → PIN → Show Pair QR | Hub glass pair mode (log/shot) | P1 | GAP + HUB |

### 5.3 Children (WA-CHILD)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-CHILD-01 | Add from empty home | Online → Child **Add** → nickname Leo → age → hero → **Add** | Dialog closes; Leo on Home; MQTT sync ACK when online | P0 | AUTO `pwa-smoke` / `pwa-onboard-pair` |
| WA-CHILD-02 | Add from Kids | `/children` empty → **Add** → Mia | Mia listed; WeekendBossStrip rules apply (2+ kids) | P0 | GAP `pwa-kids-bands` |
| WA-CHILD-03 | Nickname validation | Empty submit / 33 chars | Blocked with inline error | P1 | GAP |
| WA-CHILD-04 | Offline add | Paired but Offline → Add Nova | Toast “saved on this phone”; Leo/Nova in list; no crash | P0 | GAP `pwa-presence-offline` |
| WA-CHILD-05 | Offline add then Online | Reconnect hub | Silent/queued sync; hub has child | P0 | GAP `pwa-presence-offline` |
| WA-CHILD-06 | Sync ACK timeout | Stall hub ACK >15s on create | Error in modal; child not silently lost (or clear recovery toast) | P1 | GAP |
| WA-CHILD-07 | Remove child | Kids → Leo → **Remove child** → confirm → PIN | Leo gone; assignees scrubbed; sync pushed | P0 | GAP `pwa-kids-bands` |
| WA-CHILD-08 | Remove last child | Remove only child | Empty Kids / empty home onboarding returns | P1 | GAP |
| WA-CHILD-09 | Add child while Connecting | Chip Connecting… → Add | Local save path or wait; no uncaught exception | P1 | GAP |
| WA-CHILD-10 | Photo change | Home kid → Change photo → file | Avatar updates (local) | P2 | MANUAL |
| WA-CHILD-11 | Add child Close | Open Add → type nickname → **Close** | Dialog gone; no new kid | P0 | AUTO `pwa-cancel-unhappy` |
| WA-CHILD-12 | Cancel & remove → Cancel | Step 2/2 → Cancel & remove → **Cancel** | Sheet stays; kid still listed | P0 | AUTO `pwa-cancel-unhappy` |
| WA-CHILD-13 | Remove child → Cancel | Linked kid → Remove child → **Cancel** | Kid remains | P0 | AUTO `pwa-cancel-unhappy` |
| WA-CHILD-14 | Unassign → Cancel | Linked kid → Unassign → **Cancel** | Band still linked | P0 | AUTO `pwa-cancel-unhappy` |

### 5.4 Quests UI (WA-QUEST)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-QUEST-01 | Add quest | `/quests` → **Add** → name Brush teeth → collapse | Card visible; `HOUSEHOLD_STATE_SYNC` with quest; hub ACK | P0 | AUTO thin → **GAP harden** `pwa-quest-crud-ui` |
| WA-QUEST-02 | Default fields | Add, no edits, collapse | Defaults (title/pts/estimate/weekdays); assignees = living kids | P1 | GAP |
| WA-QUEST-03 | Edit title + points | Expand → change → collapse | Wire + hub show new values | P0 | GAP `pwa-quest-crud-ui` (UI path of Q-EDIT-04) |
| WA-QUEST-04 | Reminder / weekdays / estimate | Edit each → collapse | Fields on next sync snapshot | P1 | GAP |
| WA-QUEST-05 | Assign single | Assignees Leo only → collapse | Mia has no quest on wire | P0 | GAP `pwa-quest-crud-ui` |
| WA-QUEST-06 | Assign dual | Leo+Mia → collapse | Shared `quest_id` both children | P0 | GAP |
| WA-QUEST-07 | Unassign all | Clear assignees → collapse | Quest omitted / wipe contract; **must not** fan out | P0 | GAP |
| WA-QUEST-08 | Remove quest | **Remove quest** → confirm | Gone from list + hub | P0 | GAP (Q-DEL-02) |
| WA-QUEST-09 | Points at pool empty | Drain parent pool → edit points | Input disabled / clamp copy | P1 | GAP |
| WA-QUEST-10 | Voice note nav | Check Voice note | Routes `/voice-record?taskId=`; save sets `has_voice_note` | P2 | GAP / MANUAL |
| WA-QUEST-11 | Suggest points (premium) | Online paired → Suggest | Fills suggestion; cancel safe | P2 | GAP |
| WA-QUEST-11b | Add quest Cancel | Add → type title → **Cancel** | Typed draft discarded; default row may remain | P0 | AUTO `pwa-cancel-unhappy` |
| WA-QUEST-12 | No children → no wipe sync | Delete all kids; edit quests | Publish skipped (anti-wipe); toast/guard | P0 | GAP `pwa-presence-offline` |
| WA-QUEST-13 | 13th quest in UI | Create 13th | UI may allow; hub keeps ≤12 — assert no PWA crash + user-visible truth | P1 | GAP + HUB |

### 5.5 Review & audit UI (WA-REV)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-REV-01 | Pending from NFC/outcome | **MQTT\*** completed → open Review | Waiting for you (N); title match | P0 | AUTO `quest-complete-review` |
| WA-REV-02 | Approve | **Approve** | Moves to Approved; count 0 | P0 | AUTO |
| WA-REV-03 | Approve all | 2 pending → **Approve all** | Both settled | P0 | AUTO |
| WA-REV-04 | Undo + PIN setup | **Undo** → reason → **Confirm undo** → Save PIN | Undone; PIN stored | P0 | AUTO |
| WA-REV-05 | Undo + PIN verify | Second undo with existing PIN | Verify Parent path | P1 | GAP |
| WA-REV-06 | Send undos to hub | After revoke → **Send undos to hub** | `AUDIT_RECONCILIATION` on wire; hub balance | P0 | AUTO `quest-complete-review` |
| WA-REV-07 | Empty reason blocked | Undo with blank reason | Confirm disabled / error | P1 | UNIT / GAP |
| WA-REV-08 | Midnight toggle | Uncheck Auto-approve at midnight | `localStorage=0`; copy explains | P1 | AUTO |
| WA-REV-09 | Home deep link Review | Home kid chevron → `/review/:id` | Filtered Review; Back to Home | P1 | GAP |
| WA-REV-10 | More banner CTA | Pending >0 → More banner | Navigates Review | P1 | GAP |
| WA-REV-11 | Checklist approve | Premium + assessment quest | Check & approve modal | P2 | MANUAL |
| WA-REV-12 | Timeout not pending | **MQTT\*** timeout/UNDONE | No Waiting row | P0 | AUTO |

### 5.6 Kid Mode (WA-KID) — **removed**

Phone Kid Mode pruned. Hub NFC + parent Review cover completion. Idempotency remains for NFC duplicate events only.

### 5.7 Hub & Quest Bands UI (WA-BAND)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-BAND-01 | Hub page presence | `/hub` paired online | Presence + Setup + Add band | P0 | GAP `pwa-kids-bands` |
| WA-BAND-02 | Add / assign band | **Add band** → assign to Leo | Band listed on Kids “Link a band” cleared | P0 | GAP + HUB sim keys |
| WA-BAND-02b | Assign band Cancel | **Add band** → fill/partial → **Cancel** | Modal closes; no new assignment | P0 | AUTO `pwa-cancel-unhappy` |
| WA-BAND-03 | Send bands | **Send bands** | Sending… → success toast; hub receives | P1 | GAP |
| WA-BAND-04 | Unassign / unlink | Kids detail → Unassign | Band free; PIN if required | P1 | GAP |
| WA-BAND-05 | Unpaired premium redirect | Clear pair → `/coach` | Redirect `/hub` | P0 | GAP `pwa-presence-offline` |
| WA-BAND-06 | Offline premium lock | Paired Offline → Coach/Rewards | Redirect or locked; nav hidden as designed | P1 | GAP |
| WA-BAND-07 | Home Link a band banner | Child without band | Banner → hub/bands flow | P1 | GAP |

### 5.8 Nest (Kids), boss, rewards, coach (WA-PLAY)

Capsules parent screen retired — nest % lives on Kids; 3D print inventory is hub-side.

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-PLAY-01 | No pet yet | Online + child, no pet | Arena empty / hatch copy | P2 | GAP |
| WA-PLAY-02 | Pet after first complete | Kid/NFC complete → `/pets` | Active pet companion shown | P0 | AUTO partial `gameplay-pwa-loop` |
| WA-PLAY-03 | Skill unlock visible | Second complete | Arena skill / toast | P0 | AUTO partial |
| WA-PLAY-04 | `/capsules` redirect | Visit old Capsules URL | Redirect `/more` | P2 | — |
| WA-PLAY-06 | Weekend boss strip | 2 kids + weekend → Kids | Team up / HP strip | P1 | GAP |
| WA-PLAY-07 | Boss banished UI | **MQTT\*** defeated boss | Banished state on strip | P1 | GAP |
| WA-PLAY-08 | Rewards roadmap | `/rewards` with child | Milestone list; Mark reached gated | P2 | GAP |
| WA-PLAY-09 | Coach premium gate | Unpaired → `/coach` | Redirect hub | P1 | GAP |
| WA-PLAY-10 | Home points after credit | Complete chore | Kid row pts / pool update | P0 | AUTO partial |

### 5.9 More / settings / destructive (WA-MORE)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-MORE-01 | Theme Day/Night/Auto | More → Appearance | `themeMode` persisted; UI class updates | P2 | GAP `pwa-more-settings` |
| WA-MORE-02 | First PIN setup | Any gated action | Save PIN; stored | P0 | Covered via Undo AUTO; extend |
| WA-MORE-03 | Wrong PIN | Verify with wrong code | Error; action blocked | P1 | GAP |
| WA-MORE-04 | Unpair this phone | PIN → Unpair → code modal if required | Wipe local state; reload unpaired | P0 | AUTO `pwa-pair-unpair-storage` |
| WA-MORE-04b | Clear phone data | More → Clear this phone’s app data → PIN → confirm → status | IndexedDB + pairing cleared; hub empty roster force-sync ACKed (Wi‑Fi kept); status sheet shows phone + hub counts | P0 | AUTO `pwa-pair-unpair-storage` |
| WA-MORE-04c | Clear / Unpair cancel | Parental **Cancel**; clear **confirm dismiss**; unpair code **Cancel**; pair **Do this later** | No wipe; pairing + kids kept; modals dismiss | P0 | AUTO `pwa-cancel-unhappy` |
| WA-MORE-05 | Factory Reset | Confirm + PIN | Full wipe; hub reset contract | P0 | GAP + HUB |
| WA-MORE-06 | OTA prompt | Telemetry older than CDN | Confirm / dismiss; dismiss key set | P2 | MANUAL / GAP |
| WA-MORE-07 | Age tips reachable | More → Age tips | Page renders without premium | P2 | GAP |
| WA-MORE-08 | Firmware Update CTA | Paired online → Update hub firmware | Starts OTA flow or clear error | P2 | MANUAL |

### 5.10 Resilience & edges (WA-EDGE)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| WA-EDGE-01 | Reload mid-edit | Edit quest → reload | IDB restores; no blank wipe to hub | P0 | GAP |
| WA-EDGE-02 | Reload after pair | Pair → reload | Still paired; chip recovers Online | P0 | AUTO `pwa-onboard-pair` |
| WA-EDGE-03 | Strict Mode double mount | Dev Vite | No MQTT disconnect storm; chip stable | P1 | AUTO infra (prior fix) |
| WA-EDGE-04 | Second tab same client | Two contexts same clientId | Last writer wins; no crash | P2 | MANUAL |
| WA-EDGE-05 | SW cache stale shell | Update deploy mid-session | App usable or update prompt; no white screen | P2 | MANUAL |
| WA-EDGE-06 | Toast stack flood | Rapid sync errors | Toasts dismiss; UI usable | P2 | GAP |
| WA-EDGE-07 | Dialog a11y | Add child / PIN | `role=dialog`, labelled, focus trap / Esc | P2 | GAP |
| WA-EDGE-08 | Mobile viewport | 390×844 | Nav + sheets usable; no clipped primary CTA | P1 | GAP (project viewport matrix) |

---

## 6. Suite designs (implementation contracts)

### 6.1 Shared `pwa-helpers.mjs`

```text
openFreshPwa(page, { owner, hubId })     // goto, set clientId/hub once, reload
dismissInstallOnly(page)                 // Got It! / close — NEVER blanket .fixed.inset-0
waitHubChip(page, /Online|Offline|Connecting/)
waitDialog(page, nameRe)
pairViaHubQr(page, h)                    // pressSimKey('p') + UI Connect/claim
assertHouseholdSync(h, predicate)        // MQTT spy for HOUSEHOLD_STATE_SYNC from PWA client_id
```

### 6.2 `pwa-onboard-pair` (P0 — build first)

Covers: WA-INST-01/05, WA-PAIR-01/02/04/08, WA-CHILD-01, WA-EDGE-02  

Flow: fresh context → assert empty home → dismiss install via UI → hub `p` → Connect/auto-claim → wait Online → Add child Leo via dialog → assert Leo + sync ACK → reload → still paired.

### 6.3 `pwa-quest-crud-ui` (P0)

Covers: WA-QUEST-01..08, WA-QUEST-12  

Flow: paired+Leo+Mia (from UI or prior suite seed **via UI only**) → Add quest → edit → dual assign → unassign Mia → Remove quest → MQTT/hub asserts each step. **No** `publishHousehold` for the quest bodies under test.

### 6.4 ~~`pwa-review-kid`~~ — dropped

Kid Mode removed. Review coverage stays in `quest-complete-review`.

### 6.5 `pwa-presence-offline` (P0/P1)

Covers: WA-PAIR-09, WA-CHILD-04/05, WA-QUEST-12, WA-BAND-05/06  

Flow: pair Online → stop hub / block MQTT → Offline chip → Add child offline → restart hub → sync catch-up; visit `/capsules` while unpaired/offline → redirect.

### 6.6 `pwa-kids-bands` / `pwa-more-settings` / `pwa-capsules-boss` (P1)

See catalogs 5.7–5.9. Implement after P0 suites are green.

### 6.7 Harden existing suites (same PR wave as helpers)

| Suite | Change |
|---|---|
| `pwa-smoke` | Remove overlay kill; use `pwa-helpers`; assert Leo + sync; fail hard on missing CTA |
| `quest-complete-review` | Stop hiding all `fixed` overlays; dismiss install only; keep outcome inject |
| `gameplay-pwa-loop` | Same overlay rule; assert Capsules via role/text not only MQTT |

---

## 7. Traceability (suite → cases)

| Suite | Case IDs |
|---|---|
| `pwa-smoke` | WA-CHILD-01, WA-QUEST-01 (smoke) |
| `quest-complete-review` | WA-REV-01..04/08/12 (+ Quest plan Q-OUT/Q-REV) |
| `gameplay-pwa-loop` | WA-PLAY-02/03/10 (+ Gameplay plan GP-*) |
| `pwa-onboard-pair` | WA-INST-01/05, WA-PAIR-01/02/03/04/06/08, WA-CHILD-01, WA-EDGE-02 |
| `pair-unpair-mqtt` | Hub claim/release/forget (MQTT; complements WA-PAIR / WA-MORE-04) |
| `pwa-pair-unpair-storage` | WA-EDGE-02 (IDB), WA-MORE-04, WA-MORE-04b, reclaim + re-pair |
| `pwa-cancel-unhappy` | WA-CHILD-11..14, WA-QUEST-11b, WA-BAND-02b, WA-MORE-04c, WA-PAIR-05, adventure-art Close |
| `pwa-quest-crud-ui` | WA-QUEST-01..08/12 |
| `pwa-presence-offline` | WA-PAIR-09, WA-CHILD-04/05, WA-QUEST-12, WA-BAND-05/06 |
| `pwa-kids-bands` | WA-CHILD-02/07/08, WA-BAND-01..04/07 |
| `pwa-more-settings` | WA-MORE-01..03/05, WA-PAIR-11 |
| `pwa-capsules-boss` | WA-PLAY-01..07 |

Hub-only Quest/Gameplay suites remain SOT for glass NFC cap/reconcile — this plan does not duplicate them.

## 8. Entry / exit criteria

**Entry**

- Hub sim binary + Mosquitto (1883 + 9001/ws) + Vite + Playwright Chromium  
- `SYSTEM_E2E_WITH_PWA=1`  
- Stable `clientId` / hub id env (harness defaults)

**PR exit (web-app quality bar)**

- All **AUTO** PWA suites green  
- No new P0 **GAP** without a dated follow-up row  
- New UI suites must not introduce overlay-kill helpers

**Milestone / release exit**

- P0 GAP suites: `pwa-onboard-pair`, `pwa-quest-crud-ui`, `pwa-presence-offline` (no Kid Mode suite)  
- P0 MANUAL: dual-cohort NFC (Quest plan) + one real-device install pass (WA-INST-03) signed off

## 9. How to extend

1. Add a case row in §5 with ID + Pri + Status.  
2. Prefer extending the suite in §6 that owns the journey; avoid new matrix cells under ~5 related cases.  
3. Implement `app/e2e/system/suites/<id>.mjs` using `pwa-helpers` (real clicks).  
4. Register in `suites.json` + `.github/workflows/system-e2e.yml` with `needs_pwa: '1'`.  
5. Flip GAP → AUTO; update §7.

## 10. Suggested implementation order

1. **Helpers + harden `pwa-smoke`** (stops lying about coverage)  
2. **`pwa-onboard-pair`** (unlocks every later UI suite)  
3. **`pwa-quest-crud-ui`** (parent daily driver)  
4. ~~`pwa-review-kid`~~ dropped with Kid Mode  
5. **`pwa-presence-offline`** (trust on flaky Wi‑Fi)  
6. P1: kids/bands, more/settings, capsules/boss
