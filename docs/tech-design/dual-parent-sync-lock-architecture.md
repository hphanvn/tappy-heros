# Dual-Parent Single-Household Sync, Edit Locking & Live Hub Presence Architecture

| Field | Value |
| :--- | :--- |
| **Status** | Approved Architecture Specification |
| **Date** | 2026-11-18 |
| **Scope** | Companion PWA (`app/`), Cloudflare Edge + Free SQLite Durable Object (`wrangler.jsonc`, `app/workers/`), ESP32-S3 Hub (`hub/`), Hub Simulator (`sim/`) |
| **Cost Profile** | **`\$0/month`** (Cloudflare Workers Free Plan SQLite Durable Object + WebSocket Hibernation API + existing R2 CDN & EMQX MQTT) |
| **Supersedes** | Single-owner `m_ownerClientId` limitation; bare `households/hh-1/companion/state` LWW overwrite |

---

## 1. Design Goals & Hard Invariants

1. **One Household, Strictly Max 2 Parent Seats (`seat 0` Primary + `seat 1` Co-Parent):**
   - Enforced in both **Hub NVS** (physical root of trust) and **`HouseholdCoordinatorDO` SQLite**.
   - Any 3rd distinct parent claim or invite join fails closed with `household_full` (`HTTP 409` / MQTT `HUB_CLAIM_ACK ok:false reason:"household_full"`).
2. **Thread-Safe Single-Writer Edit Locking + End-to-End Fencing:**
   - Only **one parent session** may hold the edit lock at a time (`UNLOCKED → LOCKED → GRACE_DISCONNECT → UNLOCKED`).
   - Seamless auto-lock on edit with `60s` sliding TTL (`120s` max idle) and `10s` disconnect grace via DO Alarm.
   - Peer sees `<Name> is editing...` in read-only mode with an explicit **Take Over** CTA.
   - Every write increments a monotonic `lock_epoch`. Both DO SQLite transactions and Hub firmware (`m_appliedLockEpoch`) reject stale writers (`stale_lock_epoch`), eliminating zombie-tab MQTT overwrites.
3. **100% Lossless Household Sync & Deterministic NFC Outcomes:**
   - All household entities (Children, Quests, Pets & Pet Arena Collection, Quest Bands, Executions, Closed-Economy Ledgers, Milestones, Weekend Boss, Voice CDN refs, AI Coach, Household Settings) sync cleanly through `HouseholdCoordinatorDO`.
   - Heavy media (pet portraits, child avatars, evolution plates, voice WAV) live in **Cloudflare R2** (`cdn.kiddoji.com`); sync payloads carry CDN URLs + SHA-256 only.
   - Device-local preferences (`themeMode`, `locale`, `devMode`, OTA snooze) remain local to each browser/device.
   - NFC `QUEST_OUTCOME` events are deduplicated atomically by `event_id` in DO SQLite, using a deterministic PRNG seeded from `sha256(event_id)` so Mom, Dad, and Hub Collection always converge on the exact same pet hatch and skill progress.
4. **Hub Stays MQTT-Only + Live Active-Parent Top-Left HUD:**
   - ESP32-S3 keeps a single MQTTS socket (respecting the `28 KiB` internal DRAM TLS constraint).
   - Bridge Leader relays instant `parent_presence` over `/cmd`, backed by per-seat MQTT LWT on `households/{hh}/hubs/{hubId}/parents/{0|1}/presence` and a Hub-side `90s` staleness watchdog.
   - Top-left pill on `LoadingScene` (`126×48`) and `StandbyScene` (`16,28`) displays live connected and editing parent(s).

---

## 2. System Topology

```text
  Parent 1 PWA (Seat 0) ──┐                      ┌── WSS (Hibernated) ──► Cloudflare Edge Worker (/api/household/:hubId/*)
                          ├──► Browser / A2HS ───┤                                 │
  Parent 2 PWA (Seat 1) ──┘                      │                                 ▼
                                                 │                        HouseholdCoordinatorDO (SQLite Free Tier)
                                                 │                        • Single-threaded Edit Mutex + lock_epoch
                                                 │                        • 2-Seat Membership & Bearer Auth
                                                 │                        • Normalized Household Entities & rev_log
                                                 │                        • Deterministic NFC Outcome Ingest
                                                 │                        • Bridge Leader Election
                                                 │
                                                 └── MQTT WSS + LWT ───► EMQX Cloud Broker
                                                                                   │
                                                                                   ▼ MQTTS (Single TLS Socket)
                                                                           ESP32-S3 Hero Hub
                                                                           • NVS: seats[0..1], hh_gen, lock_epoch
                                                                           • Fencing Gate & 2-Seat Auth
                                                                           • LVGL Top-Left Live Parent Badge
```

---

## 3. Identity Hierarchy & Hub NVS Schema

| Primitive | Scope | Purpose |
|---|---|---|
| `hub_id` | Hardware (`HF-HUB-<MAC>`) | Permanent device identity and DO shard key (`idFromName(hub_id)`) |
| `household_gen` | Monotonic `uint32_t` | Incremented on Unpair-All / Glass Forget / Factory Reset; invalidates prior DO tokens |
| `seat` + `parent_id` | `0` (`primary`) or `1` (`coparent`), `par_<uuid>` + `display_name` | Identifies the person; same person's Safari and A2HS share one `seat` + `parent_id` |
| `session_id` | `ses_<uuid>` per open tab/window | Scopes WebSocket connection and edit lock (prevents same-parent two-tab clobber) |

**Hub NVS Keys (`tappyheroes` namespace, ESP-IDF `<=15` char key limit):**
- `owner_cid` (Seat 0 `parent_id`), `phone_name` (Seat 0 `display_name`) — preserved for OTA backward compatibility.
- `owner2_cid` (Seat 1 `parent_id`), `phone2_name` (Seat 1 `display_name`).
- `hh_gen` (`uint32_t`), `lock_epoch` (`uint32_t`).

---

## 4. Dual Co-Parent Pairing Flows

1. **Path A — Primary Invite QR / Share Link (Remote-Friendly):**
   - Primary (Seat 0) calls `POST /api/household/:hubId/invites` → DO mints single-use 6-hex `invite_nonce` (`10m` TTL) and sends `arm_coparent_invite` to Hub.
   - Co-Parent opens `/setup?hub_id=<HUB>&invite=<NONCE>&mode=coparent&hh_gen=<GEN>`, enters display name, joins DO (`POST /join` → Seat 1 bearer token), and sends `HUB_CLAIM { join_mode: "coparent", nonce }` to Hub.
   - **Hub-offline fallback:** If Hub is offline during remote invite, DO enrolls Seat 1 immediately (`hub_synced = 0`) so both parents sync live; when Hub reconnects, Primary's Bridge Leader sends `register_coparent` (`cid: Seat0`) automatically.
2. **Path B — Physical Hub "Add Co-Parent" QR:**
   - Primary sends `SHOW_PAIR_QR { qr_mode: "coparent" }`. Hub mints `m_coparentNonce`, shows `"Add Co-Parent (Seat 2 of 2)"` QR on `QrSetupScene`.
   - Person 2 scans QR, sends `HUB_CLAIM { join_mode: "coparent", nonce }` → Hub persists Seat 1 and returns `HUB_CLAIM_ACK` with a signed/verifiable claim proof so DO enrolls Seat 1 and streams the full snapshot.
3. **Seat Management & Recovery:**
   - **Co-Parent Leaves / Primary Removes Co-Parent (`target_seat: 1`):** Clears Seat 1 only; Seat 0 and all household entities remain intact.
   - **Primary Transfers & Leaves (`transfer_primary: true`):** Glass 4-digit code challenge; atomically promotes Seat 1 → Seat 0 without wiping data.
   - **Full Unpair / Glass Forget (`HUB_RELEASE` / double-hold clock) / Factory Reset:** Clears both seats, resets `lock_epoch = 0`, bumps `household_gen++`, invalidates DO generation.

---

## 5. Free-Tier Cloudflare SQLite Durable Object Rules

To operate within Cloudflare Workers **Free Plan** limits (`100k req/day`, `13k GB-s/day`, `5M rows read/day`, `100k rows written/day`, `5 GB storage`):
1. **SQLite backend migration:** Declare `migrations: [{ tag: "v1", new_sqlite_classes: ["HouseholdCoordinatorDO"] }]` in `wrangler.jsonc` and `app/wrangler.jsonc`.
   > **Deploy note:** `npx wrangler versions upload` cannot provision a brand-new Durable Object SQLite class migration — run **`npx wrangler deploy`** once initially (or after migration tag updates), after which regular `versions upload` deploys continue normally.
2. **WebSocket Hibernation API only:** `ctx.acceptWebSocket(server, tags)`, `ws.serializeAttachment(...)`, `ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))` — **zero** `setInterval` timers inside the DO, so idle sockets accrue `0 GB-s` and edge pings consume `0` requests.
3. **Zero idle heartbeats & PK-only tables:** Lock heartbeats (`30s`) fire only while actively editing. SQLite tables use primary keys only (no secondary indexes multiplying write counts).

---

## 6. Top-Left Hub Glass Live Presence Spec (`480×320` LVGL)

Uses compiled `lv_font_montserrat_12` + LVGL built-in symbols (`LV_SYMBOL_OK`, `LV_SYMBOL_EDIT`, `LV_SYMBOL_WARNING`) + `tappyheroes::ascii::copyAscii()`:

| State | `LoadingScene` Badge Border | Line 1 (Top) | Line 2 (Bottom, `w=118`) | `StandbyScene` `(16,28)` |
|---|---|---|---|---|
| Unpaired (`0` seats) | Coral `#FB7185` | `#EF4444 <WARN> Unpaired#` | `#94A3B8 Tap to pair#` | `#EF4444 <WARN> Unpaired#` |
| Paired, `0` online | Slate `#475569` | `#94A3B8 Paired#` | `#64748B Offline#` | `#64748B Paired (offline)#` |
| `1` online (viewing) | Mint `#34D399` | `#34D399 <OK> Online#` | `#F8FAFC <Name>#` | `#34D399 <OK># #F8FAFC <Name>#` |
| `1` online & editing | Sunshine `#FBBF24` | `#FBBF24 <EDIT> Editing#` | `#F8FAFC <Name>#` | `#FBBF24 <EDIT># #F8FAFC <Name>#` |
| `2` online (viewing) | Mint `#34D399` | `#34D399 <OK> 2 Online#` | `#F8FAFC <N1> & <N2>#` | `#34D399 <OK># #F8FAFC <N1> & <N2>#` |
| `2` online, `1` editing | Sunshine `#FBBF24` | `#FBBF24 <EDIT> <Editor>#` | `#94A3B8 + <Peer> online#` | `#FBBF24 <EDIT># #F8FAFC <Editor># #94A3B8 + <Peer>#` |

Tapping the badge while unpaired opens Pair QR; tapping while paired prints the full active/offline status hint on the bottom prompt for 5 seconds.

---

## 7. Local Dev & CI E2E Parity

`HouseholdCoordinatorCore` (`app/workers/householdCoordinatorCore.mjs`) is pure ESM JavaScript shared 1:1 between `HouseholdCoordinatorDO` (Cloudflare) and `scripts/system-e2e/local-household-do.mjs` (zero-dependency Node HTTP + RFC 6455 WS server on `127.0.0.1:8788`, started by `scripts/system-e2e/start-stack.sh` and proxied via Vite `/api/household`).
