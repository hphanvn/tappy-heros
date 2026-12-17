# Hub Pairing Workflow — Staff Design

> [!NOTE]
> **Superseded by [`pairing-v2-architecture.md`](./pairing-v2-architecture.md)** — retained for historical context on v1 legacy MQTT contracts (`HUB_CLAIM` / 2-phase `HUB_RELEASE`).


**Status:** Implementing (Phase 1 — QR nonce + auto-claim)  
**Owners:** Hub firmware + Companion PWA  
**Related:** [`app-parent-ux.md`](./app-parent-ux.md), [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md), exclusive `HUB_CLAIM` / `HUB_RELEASE`  
**Goal:** Make day-one setup feel like “scan → done”, while keeping **one phone owns one hub**.

---

## 1. Problem

Today pairing is **two separate products stitched together**:

| Phase | What the parent actually does | Friction |
|---|---|---|
| A. Transport | SoftAP → captive portal → home Wi‑Fi | Leave the PWA, change Wi‑Fi, hope captive portal opens |
| B. Ownership | Open PWA → type Hub ID / code → MQTT `HUB_CLAIM` | Feels like a second setup; easy to do in the wrong order |
| C. Content | Add child → quests | Home used to list child *before* hub |

Parents experience this as: “I set up Wi‑Fi… now why can’t I control the hub?” or “I added a kid but nothing shows on the glass.”

**Invariant we must keep:** only one PWA `client_id` may push desired state until that phone unpairs (or factory reset).

---

## 2. Goals & non-goals

### Goals

1. **One mental model:** “Connect the hub” = Wi‑Fi + exclusive phone claim.
2. **Correct first-run order on Home:** Hub → Child → Quest.
3. **Minimal typing:** Hub ID / claim token come from QR / deep link whenever possible.
4. **Clear ownership UX:** second phone gets a human “already paired” path, not a silent sync failure.
5. **Recoverable:** wrong Wi‑Fi password, lost phone, and second-phone takeover all have explicit exits.

### Non-goals (v1)

- Multi-parent shared control (future: invite / co-owner).
- Bluetooth provisioning (SoftAP + QR is enough for ESP32 + PWA).
- Cloud account / login (household remains local + MQTT tenant).

---

## 3. Design principles

1. **Transport before ownership before content** — glass must be online before claim; claim before sync; sync before “it works for kids.”
2. **Parent voice** — never say SoftAP / NVS / MQTT. Say Wi‑Fi, pair, unpair, erase hub settings.
3. **QR is the handoff** — every time the hub needs the phone, it shows a URL that carries state.
4. **Idempotent claim** — same phone reclaiming is success (`already_owner`); other phone is hard fail (`already_paired`).
5. **Progressive disclosure** — first-run wizard hides Hub ID fields; power users still have More → Hub.

---

## 4. Target architecture (layers)

```text
┌─────────────────────────────────────────────────────────────┐
│  Layer 0 — Install (homescreen / standalone PWA)            │
│  Mobile must Add to Home Screen *before* Pair.              │
│  Avoids browser-tab client_id loss → already_paired traps.  │
└───────────────────────────────┬─────────────────────────────┘
                                │ opened as installed app
┌───────────────────────────────▼─────────────────────────────┐
│  Layer A — Transport                                        │
│  SoftAP / captive portal → home Wi‑Fi → MQTT broker online  │
└───────────────────────────────┬─────────────────────────────┘
                                │ hub online + shows Pair QR
┌───────────────────────────────▼─────────────────────────────┐
│  Layer B — Ownership                                        │
│  PWA deep link → HUB_CLAIM(client_id) → NVS owner_cid       │
│  Desired-state MQTT accepted only from owner                │
└───────────────────────────────┬─────────────────────────────┘
                                │ claim ACK ok
┌───────────────────────────────▼─────────────────────────────┐
│  Layer C — Household content                                │
│  Add child → Add quest → Send to hub → (optional) band      │
└─────────────────────────────────────────────────────────────┘
```

**Key insight:** SoftAP and claim must stay separate *protocols*, but they should feel like **one guided journey** in the app.

### Principal: proximity recoverability (no dead-phone deadlock)

Ownership is exclusive, but **recovery must never require the missing phone**.
Every failure mode has a proximity-gated exit the parent can do while standing at the hub.

| Preference | Path | When | What it proves |
|---|---|---|---|
| 1 Seamless | **Install-first** then Pair | Day one | Stable `client_id` in standalone PWA; Pair QR `hub_id`/`nonce` stay in URL + manifest `start_url` so Add to Home Screen does not forget the hub |
| 2 Happy | **Unpair on phone** (glass code) | Old phone still has the app | Owner + can read hub digits |
| 3 Reclaim | **Show Pair QR** → scan with new install | App reinstalled / new phone | Physical access (QR nonce) → transfer `owner_cid` |
| 4 Hub glass | **Forget phone** (hold clock twice) | App deleted, no phone can unpair | Physical access to glass only → clear owner, show Pair QR |
| 5 Nuclear | **Erase hub settings** / factory | Wi‑Fi wrong or full wipe | Clears Wi‑Fi + owner |

**Do not** open remote `factory_reset` to strangers to “fix” deadlocks — that is a wipe attack.
Hub-local **Forget phone** + Pair-QR **reclaim** are the safe break-glass tools.

---

## 5. Happy path — step by step (optimized)

### Journey: first hub in a new household

```text
Parent                    Phone                         Hub
  │                         │                            │
  │  Plug in hub            │                            │ boot, no wifi_ssid
  │                         │                            ├─ SoftAP Kiddoji-Setup-XXXX
  │                         │                            └─ LCD: “Join this Wi‑Fi”
  │  Settings → join SoftAP │───────────────────────────►│
  │  Captive portal opens   │  SSID + password ─────────►│ save NVS, join home Wi‑Fi
  │                         │                            ├─ MQTT connect
  │                         │                            └─ LCD: Pair QR
  │                         │◄── camera scan QR ─────────│
  │                         │  open /setup?hub_id=&nonce= │
  │                         │  MQTT up → auto HUB_CLAIM ─►│ owner_cid = phone
  │                         │◄──────── HUB_CLAIM_ACK ────│
  │  Wizard: “Add a child”  │                            │
  │  Wizard: “Add a quest”  │  HOUSEHOLD_STATE_SYNC ─────►│ (owner only)
  │  Done — Home dashboard  │                            │ Loading / band tap
```

### Step-by-step (parent-facing)

| Step | Parent sees | System does |
|---|---|---|
| **1. Power on** | Hub screen: temporary Wi‑Fi name | SoftAP + captive portal |
| **2. Join hub Wi‑Fi** | Phone Wi‑Fi sheet | Join SoftAP |
| **3. Pick home Wi‑Fi** | Simple form (SSID list + password) | Hub stores creds, reboots network stack, joins home |
| **4. Wait for “Ready to pair”** | Hub shows big QR + short code | Wi‑Fi up → Pair QR; subtitle flips to online when MQTT connects; claim nonce minted |
| **5. Scan QR (or open link)** | PWA opens already knowing `hub_id` | Store hub id; connect broker |
| **6. Pair (usually automatic)** | Brief “Pairing…” then checkmark | `HUB_CLAIM` + ACK; persist `pairedHubId` |
| **7. Add a child** | Nickname + age sheet | IndexedDB; optional band later |
| **8. Add a quest** | One starter quest editor / assign | Desired sync with `client_id` |
| **9. Done** | Home with kid card | Checklist dismissed |

**Typing Hub ID / claim code is fallback only** (QR failed, desktop browser, etc.).

---

## 6. QR / deep-link contract

### SoftAP phase QR (optional, advanced)

Shown while SoftAP is up — primarily instructional (“join this Wi‑Fi”). Prefer **on-screen SoftAP SSID** over a URL parents can’t open while off their home network.

### Pair phase QR (primary)

After MQTT is online:

```text
https://app.tappyheroes.com/setup
  ?hub_id=HF-HUB-XXXXXXXX
  &nonce=<short-lived-claim-nonce>
  &v=1
```

| Param | Required | Purpose |
|---|---|---|
| `hub_id` | yes | Which hub to subscribe / claim |
| `nonce` | yes (v1+) | Proves physical proximity; binds claim |
| `v` | no | Schema version |

**Hub behavior:** accept `HUB_CLAIM` with matching nonce (or, during migration, allow claim with no nonce if hub unpaired and nonce feature off). Invalidate nonce after successful claim or TTL (~10 min).

**App behavior on `/setup`:**

1. Persist `hub_id`.
2. Open first-run wizard at **Pair** step (skip manual Wi‑Fi if hub already online).
3. When broker connected → auto `HUB_CLAIM`.
4. On success → advance wizard to **Add child** (do not dump to empty Home).

---

## 7. Ownership protocol (MQTT)

Topics (unchanged shape):

```text
households/{hh}/hubs/{hub}/admin          ← claim / release / factory_reset
households/{hh}/hubs/{hub}/tasks/inbound  ← ACKs + SYNC_REQUEST
households/{hh}/hubs/{hub}/tasks/outbound ← desired household state (owner only)
…/bands/sync, …/points/reconcile, …       ← owner only
```

### Claim

```json
{
  "action": "HUB_CLAIM",
  "hub_id": "HF-HUB-…",
  "household_id": "hh-1",
  "client_id": "pwa_…",
  "request_id": "uuid",
  "nonce": "a1b2c3",
  "timestamp": 1710000000
}
```

| Outcome | `ok` | `reason` | UX |
|---|---|---|---|
| First claim | true | `claimed` | Continue wizard |
| Same phone again | true | `already_owner` | Quiet success / resume |
| Other phone (no Pair QR) | false | `already_paired` | “Unpair on the other phone, or Erase hub settings” |
| Other / new client_id + valid Pair QR nonce | true | `reclaimed` | Ownership transferred (reinstall recovery) |
| Bad/missing nonce (unpaired) | false | `invalid_nonce` | Rescan QR |

### Release (unpair) — glass code challenge

Only the owner `client_id` may start or finish unpair. App: **More → Unpair this phone (enter hub code)**.

Unpair is **two-phase** so a remote or stolen session cannot silently clear ownership. The challenge digits are shown **only on the hub glass** — they must never appear in MQTT challenge ACKs or logs that leave the device.

#### Phase 1 — arm challenge

```json
{
  "action": "HUB_RELEASE",
  "hub_id": "HF-HUB-…",
  "household_id": "hh-1",
  "client_id": "pwa_…",
  "request_id": "uuid-phase1",
  "timestamp": 1710000000
}
```

| Outcome | `ok` | `reason` | UX |
|---|---|---|---|
| Owner, hub paired | true | `awaiting_code` | Hub LCD: `Unpair code: NNNN`; app prompts for the digits |
| Already unpaired | true | `already_unpaired` | App treats as success and may wipe local pair state |
| Non-owner / missing client | false | `not_owner` / `mismatch` | “Only the paired phone can unpair” |

Hub behavior on `awaiting_code`: mint a 4-digit code (1000–9999), store it with the phase-1 `request_id`, show kid-safe copy on Loading (`Ask a grown-up: NNNN`), hold the glass (ignore NFC / Pair QR / status overwrites) and keep the backlight awake for ~120s TTL. **Do not put the code in the ACK payload.** Owner may send `cancel:true` to clear the challenge without releasing ownership.

#### Phase 2 — confirm with on-glass digits

Parent types the number from the hub screen. App publishes a **new** `request_id` (ACK must match this id):

```json
{
  "action": "HUB_RELEASE",
  "hub_id": "HF-HUB-…",
  "household_id": "hh-1",
  "client_id": "pwa_…",
  "request_id": "uuid-phase2",
  "confirm_code": "4821",
  "timestamp": 1710000000
}
```

(`code` is accepted as an alias of `confirm_code` for older clients.)

| Outcome | `ok` | `reason` | UX |
|---|---|---|---|
| Code matches | true | `released` | Hub clears `owner_cid`; glass returns to normal Loading copy |
| Wrong digits | false | `wrong_code` | Stay pending; parent may retry until TTL |
| No pending / TTL elapsed | false | `code_expired` / `unpair_timeout` | “Tap Unpair again for a fresh code” |
| Non-owner | false | `not_owner` | Rejected |

After `released`, the **performing browser** clears local PWA state (localStorage / sessionStorage / IndexedDB companion + sync DBs) and reloads so the next open is a clean install with a new `client_id`. Other phones/browsers are unaffected.

Cancel / abandon: leave the challenge until TTL; hub restores the normal Loading prompt when cancelled or timed out.

### Factory reset

Allowed without owner (recovery). Clears Wi‑Fi + `owner_cid`. App: **More → Erase hub settings**.

### Desired-state gate

Any non-owner (or unpaired when policy requires claim first) publish on desired topics → ACK `ok:false` + `already_paired` / `not_paired`. App surfaces that as pairing UX, not a generic sync error.

---

## 8. App UX state machine

```text
                  ┌──────────────┐
                  │  Unboxed     │
                  └──────┬───────┘
                         │ open app / scan QR
                         ▼
                  ┌──────────────┐
           ┌─────►│ Need Wi‑Fi   │◄──── wrong password / SoftAP retry
           │      └──────┬───────┘
           │             │ hub telemetry / heartbeat seen
           │             ▼
           │      ┌──────────────┐
           │      │ Need claim   │──── already_paired ──► Blocked (help sheet)
           │      └──────┬───────┘
           │             │ HUB_CLAIM_ACK ok
           │             ▼
           │      ┌──────────────┐
           │      │ Need child   │
           │      └──────┬───────┘
           │             │ ≥1 child
           │             ▼
           │      ┌──────────────┐
           │      │ Need quest   │
           │      └──────┬───────┘
           │             │ ≥1 active quest synced
           │             ▼
           │      ┌──────────────┐
           └──────┤  Ready       │── unpair / factory reset ──► Need Wi‑Fi / Need claim
                  └──────────────┘
```

**Home empty checklist (shipped order):**

1. Connect the hub  
2. Add a child  
3. Add a quest  

Emphasize the **first incomplete** step; completed hub step shows ✓.

---

## 9. Hub UX state machine (glass)

| State | LCD | Exit |
|---|---|---|
| SoftAP setup | SSID + “Join this Wi‑Fi” (+ optional QR) | Credentials submitted |
| Joining Wi‑Fi | “Connecting…” | Success / fail→SoftAP again |
| Pairable | Pair QR + hub id (+ pair code) | **Invariant:** no `owner_cid` ⇒ stay on Pair QR (skip/Loading recover remints claim QR) |
| Ready / Loading | “Tap your Quest Band” | NFC / alarm |
| Forget phone (grown-up) | Hold clock → “hold again…” → clear owner + Pair QR | Second long-press within 12s |
| Unpair challenge | `Ask a grown-up: NNNN` (held; backlight on) | Correct `confirm_code` / TTL / owner `cancel:true` |
| Factory reset | Brief message → reboot → SoftAP | — |

Do **not** require the parent to read MQTT jargon on glass. “Paired” / “Waiting for phone” is enough if we show it at all. The unpair digits are the one intentional exception — proximity proof, not jargon.

---

## 10. Edge cases & recovery

| Situation | Design |
|---|---|
| Wrong Wi‑Fi password | Hub returns to SoftAP automatically (already implemented) |
| Parent leaves SoftAP mid-flow | SoftAP stays up; instructions remain on glass |
| QR scanned before Wi‑Fi done | App shows “Finish Wi‑Fi on the hub, then return” and retries claim |
| Second phone scans QR | Claim fails `already_paired` → sheet with Unpair / Erase paths |
| Lost owner phone / app deleted | **Hub glass → hold clock twice (“Forget phone”)** clears owner + shows Pair QR; or new phone **Show Pair QR** reclaim; or Erase hub settings |
| Same phone reinstalls PWA | New `client_id` → looks like second phone; **More → Show Pair QR on hub** then scan (reclaim), or hub **Forget phone**, or Erase/Unpair |
| Owner wants to unpair | App starts challenge → parent reads code on hub glass → types it in app → local PWA wipe + reload |
| Pair blocked in mobile browser | Install gate: Add to Home Screen, reopen from icon, then Connect hub |
| Unpair code mistyped | `wrong_code`; hub keeps showing the same digits until TTL |
| Unpair abandoned mid-flow | Challenge expires (~90s); parent starts Unpair again |
| Broker online but hub offline | Claim times out; copy: check power / Wi‑Fi LED / reboot hub |
| Desktop browser | Manual Hub ID fallback in wizard step |

**PWA reinstall gap:** stable `client_id` in localStorage is wiped on storage clear / reinstall / private mode. That looks like a second phone (`already_paired`). Recovery: (1) Unpair from the old install if still available, (2) **Erase hub settings** / `FACTORYRESET` from any phone, or (3) **More → Show Pair QR on hub** (MQTT `SHOW_PAIR_QR`) / `PAIR` CLI — scan the QR so a matching claim nonce **transfers ownership** to the new `client_id` (proximity reclaim).

---

## 11. Security notes

- SoftAP is a **local trust** window; keep it open only when unpaired / no Wi‑Fi.
- Claim nonce limits remote claim by hub_id guessing once the hub is on the internet.
- `client_id` is not a secret; exclusivity is “first paired phone,” not cryptographic auth.
- **Unpair glass code** proves the parent can see the hub. Never publish the challenge digits on MQTT (challenge ACK is `awaiting_code` only). TTL bounds shoulder-surfing / abandoned prompts.
- Factory reset remains the break-glass for lost devices.
- Do not put Wi‑Fi passwords in QR or MQTT.

---

## 12. Rollout plan

### Phase 0 — Now (partially done)

- [x] Exclusive `HUB_CLAIM` / `HUB_RELEASE` + desired-state gate  
- [x] Home checklist order: hub → child → quest  
- [x] Pair / unpair entry points in onboarding modal + More  
- [x] Unpair glass-code challenge (`awaiting_code` → `confirm_code` → `released`) + PWA local wipe on success  
- [x] Layer 0 install gate (mobile must be standalone before Pair)  
- [x] Hub glass **Forget phone** (hold clock twice) when the PWA is gone  
- [ ] Parent copy audit (no SoftAP on Home)

### Phase 1 — Seamless claim (highest leverage)

1. Hub Pair QR includes `hub_id` + rotating `nonce`.  
2. App `/setup` auto-claims when MQTT connects.  
3. On claim success, wizard continues to Add child (don’t close to empty Home).  
4. Hide Hub ID / code fields behind “Enter manually.”

### Phase 2 — Single wizard polish

1. Home “Connect hub” opens one wizard: Wi‑Fi instructions → waiting-for-online → pairing.  
2. Detect hub online via telemetry/heartbeat; show progress.  
3. After first quest sync ACK, mark Ready and celebrate once.

### Phase 3 — Hardening

1. Nonce-based reclaim after PWA reinstall.  
2. Optional second-parent invite (explicit co-owner list) — only if product asks.  
3. Metrics: time-to-first-claim, claim fail reasons, SoftAP retry rate.

---

## 13. Success metrics

| Metric | Target (directional) |
|---|---|
| SoftAP → MQTT online | &lt; 3 minutes median |
| MQTT online → claim ACK | &lt; 15 seconds median |
| Claim success on first QR scan | &gt; 90% |
| Support contacts: “second phone can’t connect” | Resolved by Unpair copy (no firmware flash) |
| Day-1: hub paired + ≥1 child + ≥1 quest | Checklist completion |

---

## 14. Step summary (canonical)

**For docs, support, and QA — this is the pairing story:**

1. **Hub powers on** without Wi‑Fi → SoftAP.  
2. **Parent joins SoftAP** → enters home Wi‑Fi.  
3. **Hub joins home network** → MQTT online → shows **Pair QR**.  
4. **Parent scans QR** → PWA opens with `hub_id` (+ nonce).  
5. **App claims hub** (`HUB_CLAIM`) → exclusive owner stored.  
6. **Parent adds a child.**  
7. **Parent adds a quest** and sends to hub.  
8. **Kids tap Quest Band** on hub; parents review on phone.  
9. **To move to another phone:** Unpair on the first phone — read the code on the hub glass, type it in the app (or Erase hub settings) — then claim on the second.

Anything that asks parents to add kids *before* the hub is online is a product bug, not a preference.
