# Pairing & Unpairing v2 Architecture — Effortless, Cryptographic, Self-Healing

| Field | Value |
|---|---|
| **Status** | Approved & Implementing (Supersedes [`hub-pairing-workflow.md`](./hub-pairing-workflow.md)) |
| **Scope** | ESP32-S3 Hub (`hub/`), Hub Simulator (`sim/`), Companion PWA (`app/`), Cloudflare Edge + `HouseholdCoordinatorDO`, EMQX Cloud Serverless Webhook |
| **Cost Profile** | **`$0/month`** (Cloudflare Workers Free SQLite DO + WebSocket Hibernation + EMQX Serverless Rule Webhook) |
| **Key Guarantee** | Zero cross-family leakage on reset/resale, complete phone data wipe on unpair/reset, effortless pairing/unpairing online or offline |

---

## 1. Design Principles ("Prevent by Construction")

1. **Single Authoritative Epoch (`pair_epoch`):** Every pairing lifetime gets a fresh 128-bit CSPRNG `pair_epoch` (`ep_<32hex>`) minted on the Hub on factory boot, Factory Reset, Glass Forget, Reclaim, or Full Unpair. Never reuse resettable integers (`hh_gen = 1`). Any mismatch across Hub, DO, or PWA triggers automatic invalidation and Clean-Room Wipe.
2. **Physical Proof Meets Cloud Attestation:**
   - **Pair Secret (`pair_secret`)** lives strictly in Hub RAM (10-minute TTL) and inside the **URL `#` fragment** (`#h=...&e=...&s=...`) on the Hub glass QR — never on MQTT, never in server query logs, never in `RemoteDiagLog`.
   - **Derived `hub_cmd_key`** = `HMAC-SHA256(pair_secret, "hf-cmd:" + HUB_ID + ":" + pair_epoch)`. Stored only in Hub NVS, DO SQLite, and authenticated parent sessions; **never broadcast on MQTT**.
   - **No plaintext `owner_client_id` on MQTT `/pairing`:** Retained `HUB_STATE` carries `{ state, pair_epoch, claim_verifier, seat0_hash, seat_rev, seat_count, seats }`.
3. **Zero Extra ESP32 TLS Sockets:** Hub stays single-socket MQTTS (`28 KiB` internal DRAM TLS budget). Hub state changes propagate to `HouseholdCoordinatorDO` via **EMQX Cloud Serverless Rule Webhook** (`+/pairing` → `POST /api/internal/hub-event`).
4. **Zero-Leak Reclaim vs Optional Recovery Code:**
   - Reclaim/Forget/Factory Reset without a valid **Household Recovery Code** (`KDJ-XXXX-XXXX-XXXX`) ALWAYS wipes 100% of Hub + DO household data before binding the new owner.
   - Reclaim WITH a valid Recovery Code rotates `pair_epoch` & `hub_cmd_key` while preserving the family's children, pets, quests, bands, and ledgers in the DO.
5. **Effortless Unpair & Atomic Clean-Room Wipe:**
   - Unpair requires a 2-second **Hold-to-Unpair** gesture in the PWA (no 4-digit glass code required for v2 HMAC-authenticated unpair; works identically whether Hub is online or offline via signed retained `/revocation` tombstone).
   - Phone wipe closes sibling tabs via `BroadcastChannel`, closes all IndexedDB handles, wipes all household/pairing `localStorage`, `sessionStorage`, all app + Workbox IndexedDBs, and non-precache CacheStorage, keeping strictly non-PII `locale` and `themeMode`.

---

## 2. Shared Cryptographic Wire Formulas

All three runtimes (`hub/include/app/PairingCrypto.h`, `app/src/domain/entities/PairingCrypto.ts`, `app/workers/householdCoordinatorCore.mjs`) implement identical canonical lowercase hex formulas using SHA-256 / HMAC-SHA256:

| Symbol | Formula | Output |
|---|---|---|
| `pair_epoch` | `"ep_" + randomHex(16)` | 35 chars (`ep_` + 32 hex) |
| `pair_secret` | `randomHex(16)` (QR) or 6-hex manual code (glass fallback) | 32 hex (or 6 hex) |
| `hub_cmd_key` | `HMAC-SHA256(key=pair_secret, msg="hf-cmd:" + HUB_ID + ":" + pair_epoch)` | 64 hex |
| `claim_proof` | `HMAC-SHA256(key=pair_secret, msg="hf-claim:" + HUB_ID + ":" + pair_epoch + ":" + client_id)` | 64 hex |
| `claim_verifier` | `SHA-256("verify:" + hub_cmd_key)` | 64 hex |
| `seat0_hash` | `SHA-256(seat0_parent_id).slice(0, 16)` | 16 hex |
| `hub_attestation` | `HMAC-SHA256(key=hub_cmd_key, msg="hf-ack:" + HUB_ID + ":" + pair_epoch + ":" + client_id + ":" + request_id).slice(0, 32)` | 32 hex |
| `cmd_sig` | `HMAC-SHA256(key=hub_cmd_key, msg="hf-sig:" + HUB_ID + ":" + pair_epoch + ":" + action_upper + ":" + request_id + ":" + client_id).slice(0, 32)` | 32 hex |
| `revocation_sig` | `HMAC-SHA256(key=hub_cmd_key, msg="hf-revoke:" + HUB_ID + ":" + revoked_pair_epoch).slice(0, 32)` | 32 hex |
| `recovery_hash` | `SHA-256("hf-rec:" + HUB_ID + ":" + normalizedCode)` (`KDJ-...` stripped to uppercase alnum) | 64 hex |

> **Legacy v1 Coexistence:** Hubs without `hub_cmd_key` set (or tests calling legacy v1 `HUB_CLAIM { nonce }` / 2-phase `HUB_RELEASE`) continue to work during migration and for system-e2e backward compatibility (`G7`). Once a hub is claimed via v2 (`claim_proof` present), `hub_cmd_key` is persisted and all mutating commands MUST present a matching `pair_epoch` and valid `cmd_sig`.

---

## 3. URL & QR Contracts (Fragment-Only Secrets)

| Surface | Format | Notes |
|---|---|---|
| **SoftAP Wi-Fi QR** | `WIFI:T:WPA;S:Kiddoji-Setup-XXXX;P:<8-char-pin>;;` | WPA2-PSK secured SoftAP; one-tap OS Wi-Fi join on iOS & Android |
| **Primary Pair QR** | `https://app.kiddoji.com/pair#h=<HUB_ID>&e=<PAIR_EPOCH>&s=<PAIR_SECRET>` | Fragment `#` never leaves browser to CDN/proxy logs; glass also displays `Hub: <HUB_ID>` & `Code: <6hex>` |
| **Co-Parent Invite** | `https://app.kiddoji.com/join#h=<HUB_ID>&e=<PAIR_EPOCH>&i=<INVITE_TOKEN>` | Identical whether sent via share link OR scanned off Hub glass via `SHOW_COPARENT_QR` |

Static PWA manifest ALWAYS uses `start_url: "/home"` and `scope: "/"` — dynamic `blob:` manifest `start_url` rewriting with baked `client_id` / `paired=1` is retired. Same-parent secondary surfaces (Safari ↔ Home Screen PWA) use DO **Multi-Surface Link** (`POST /tokens/link` → 60s code → `POST /tokens/redeem`), issuing up to 3 independent bearer tokens per seat in `parent_tokens`.

---

## 4. EMQX Cloud Serverless Webhook Setup (5-Minute Ops Guide)

Configure one Rule + Webhook Connector in **EMQX Cloud Serverless** so `HouseholdCoordinatorDO` immediately learns whenever a Hub boots unpaired, resets, or transitions pairing state (without adding any extra TLS socket on the ESP32-S3):

1. **Generate & store shared secret in Cloudflare Workers:**
   ```bash
   npx wrangler secret put EMQX_WEBHOOK_SECRET
   # Paste a 32+ byte random secret
   ```
2. **Create EMQX Cloud Webhook Connector / Action:**
   - **URL:** `https://app.kiddoji.com/api/internal/hub-event`
   - **Method:** `POST`
   - **Headers:**
     - `Content-Type: application/json`
     - `X-Webhook-Secret: <same EMQX_WEBHOOK_SECRET>`
3. **Create EMQX Rule (`hub_pairing_to_do`):**
   - **SQL:**
     ```sql
     SELECT
       topic,
       payload.hub_id as hub_id,
       payload.state as state,
       payload.paired as paired,
       payload.pair_epoch as pair_epoch,
       payload.claim_verifier as claim_verifier,
       payload.seat0_hash as seat0_hash,
       payload.seat_count as seat_count,
       payload.seat_rev as seat_rev
     FROM
       "households/+/hubs/+/pairing"
     ```
   - **Action:** Invoke the Webhook Connector above with JSON body `${payload}` (or the projected JSON fields).
4. **Local Dev / CI Parity:** `scripts/system-e2e/local-household-do.mjs` automatically connects to local Mosquitto (`mqtt://127.0.0.1:1883`) and subscribes to `households/+/hubs/+/pairing`, invoking the exact same `core.applyHubStateEvent(...)` + `revokeParents(...)` handler.

---

## 5. Failure-Mode & Self-Healing Matrix

| Scenario | Recovery Behavior |
|---|---|
| **Hub Factory Reset while Phone A & B still paired** | Hub mints `ep_NEW` → publishes retained `HUB_STATE(unpaired, ep_NEW)` → EMQX Webhook resets DO (`lastRevocationReason="hub_reset"`) → Online phones receive `SEAT_REVOKED` & execute Clean-Room Wipe immediately; offline phones get `HTTP 401 hub_reset` on `GET /session-status` and wipe on next open. |
| **Reset Hub stays offline; Phone A scans its new Pair QR** | Phone detects `qr.pairEpoch !== local.pairEpoch`, triggers Clean-Room Wipe carrying `#h=&e=&s=` forward, and auto-claims cleanly in one uninterrupted flow. |
| **Hub broken/offline during Unpair** | Phone A calls `POST /unpair-all` (resets DO + revokes Phone B) → publishes HMAC-signed retained `/revocation` tombstone → runs Clean-Room Wipe. When Hub later powers on, it verifies the tombstone, wipes itself, clears `/revocation`, mints `ep_NEW`, and opens Pair QR. |
| **Resold / Gifted Hub** | Any reclaim without a valid `recoveryCode` executes `wipeHouseholdState()` on Hub (NVS + LittleFS + SD `/evo/*`) and wipes all entities/revLogs/outcomes in DO before seating the new owner. Zero prior-family data leakage. |
| **Solo Parent loses/reinstalls phone** | Scan Hub Pair QR (proves physical proximity) + enter saved Household Recovery Code (`KDJ-XXXX-XXXX-XXXX`) → rotates `pair_epoch` & `hub_cmd_key` while keeping children, pets, quests, bands, and ledgers. |
| **Home router changed or temporary outage** | Temporary outage (>25s) enters non-stranding Reconnecting backoff (15s→60s) with on-glass **"Change Wi-Fi"** button. Deliberate router change via on-glass **Grown-Up Menu** (3s long-press top-left status pill) → **Change Wi-Fi** keeps pairing & kids intact. |
| **Co-Parent removed while Hub offline** | DO bumps `seat_rev` and marks `hub_seats_synced = 0`. Seat 0's Bridge Leader reconciles signed `SYNC_SEATS` when Hub reconnects. |
