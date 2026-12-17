# Hero-Forge MQTT Protocol vNext (HFMP)

| Field | Value |
| :--- | :--- |
| **Status** | Phase 3 implemented (cmd/evt preferred + legacy alias subscribe) |
| **Date** | 2026-10-24 |
| **Audience** | Firmware, PWA, sim / system-e2e |
| **Supersedes (intent)** | Ad-hoc action strings across `SyncContracts`, `HubPairingContracts`, `HubSetupContracts`, coordinator `strstr` dispatch |
| **Preserves** | PWA SSOT for roster/quests/bands; append-only event stream for completions; exclusive `client_id` ownership |
| **Related** | [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md), [`mqtt_traffic_scale_audit.md`](./mqtt_traffic_scale_audit.md), [`hub-pairing-workflow.md`](./hub-pairing-workflow.md) |

---

## 1. Why redesign

Today’s MQTT surface works, but it is a **federation of mini-protocols** glued by stringly `action` fields and topic-name branching:

| Concern | Today | Pain |
| :--- | :--- | :--- |
| Desired config | `HOUSEHOLD_STATE_SYNC` on `tasks/outbound` + `BAND_REGISTRY_SYNC` on `bands/sync` | Two channels, same `config_version`, race on ACK order |
| Anti-entropy | `SYNC_HANDSHAKE_*` + `SYNC_REQUEST` + outbox | Overlapping roles; revision lag → `stale_version` / empty wipe failures |
| Ownership | `HUB_CLAIM` / `HUB_RELEASE` on `admin` | Separate ACK shape from sync ACKs |
| OTA | `FIRMWARE_UPDATE` on `admin` | Same topic as claim; progress/warnings informal |
| Setup NFC | `new_band_scanned` / `band_assigned` on `setup` | snake_case actions; different timestamp style (ISO vs epoch) |
| Presence | telemetry JSON without `action` | Parsers special-case firmware fields |
| Voice | `audio/prompt` metadata | Off the desired-state plane |
| Points revoke | `AUDIT_RECONCILIATION` on `points/reconcile` | Fourth desired-ish channel vs household SSOT |
| Quest outcomes | Flat JSON on inbound — **no `action`** | Nest Egg `capsule_delta` **retired**; keep flat points outcome ≤512 B |
| Companion PWA↔PWA | `companion/state` + `companion/request` | Parallel SSOT plane (up to ~180 KiB retained) vs hub glass |
| Dispatch | Hub `strstr(payload, "\"ACTION\"")` | Order-sensitive, fragile, no schema version; aliases (`factory_reset`, `firmware_update`) |

Recent production bugs (OTA `this.client`, empty-quest SSOT, dual panes) all hit the same root: **no single envelope, no single revision plane, no explicit session mode**.

**Goal:** one custom protocol — **HFMP** — that is efficient on a 16 KiB ESP32 RX budget, keeps **PWA as source of truth** for configuration, and works seamlessly for exactly these modes: **pair/unpair, sync, ota, normal working**.

| Field | Value |
| :--- | :--- |
| **Implementation** | Phase 1 dual-emit + decoupling; Phase 2 unified `sections` desired + content-hash; Phase 3 preferred `cmd`/`evt` with legacy alias subscribe/dual-publish. Remaining: delta patch ops, drop legacy (fleet floor). |

---

## 2. Design principles

1. **One envelope for every message** — identity, correlation, mode, authority, revision, and body are always in fixed header fields.
2. **PWA is SSOT for desired configuration** — roster, quests, bands, schedules. Hub never invents desired state; it applies or rejects.
3. **Hub is SSOT for device execution events** — NFC completions, glass taps that mint `record_id`, capsule deltas. Append-only; PWA ACK clears NVS outbox.
4. **Mode = message class, not a hub FSM** — four modes only (§5). Do not invent extra modes (no `warn`, `setup`, `companion`, `factory`, `audio`, …). Those are **kinds** under an existing mode (OTA failures stay `ota_ack` reasons).
5. **Efficiency by default** — content-hash short-circuit, delta patches when under budget, full snapshot only on `needs_snapshot` / hash miss.
6. **Fail closed with typed reasons** — every command that expects confirmation gets a typed ACK (`ok` + `reason` enum), never silent drop when avoidable.
7. **Backward-compatible rollout** — dual-parse during migration; `schema: "hfmp/1"` gates new path.

---

## 3. Audit inventory (current → vNext mapping)

### 3.1 Topics (keep topology; unify payloads)

```text
households/{hh}/hubs/{hubId}/cmd          # NEW preferred: PWA → Hub (was outbound + admin + bands + audio)
households/{hh}/hubs/{hubId}/evt          # NEW preferred: Hub → PWA (was inbound + setup + telemetry warnings)
households/{hh}/hubs/{hubId}/telemetry    # KEEP: QoS0 presence heartbeat only (tiny, no action required)
```

**Migration alias (Phase 1):** continue publishing on legacy topics but wrap bodies in HFMP; hub accepts both.

| Legacy topic | Direction | Maps to |
| :--- | :--- | :--- |
| `tasks/outbound` | PWA → Hub | `cmd` (`sync`, handshake, outcome ACK) |
| `tasks/inbound` | Hub → PWA | `evt` (`run` outcomes, sync ACK, handshake, pairing/OTA ACK) |
| `bands/sync` | PWA → Hub | `cmd` body kind `bands` (same revision as household) |
| `admin` | PWA → Hub | `cmd` modes `pair` / `ota` |
| `setup` | Hub ↔ PWA | `evt` / `cmd` kind `band_scan` / `band_assign` |
| `audio/prompt` | PWA → Hub | `cmd` kind `audio` (CDN URL only) |
| `points/reconcile` | PWA → Hub | `cmd` kind `points_reconcile` (fold into `desired` long-term) |
| `telemetry` | Hub → PWA | unchanged heartbeat / presence |
| `companion/state` · `companion/request` | PWA ↔ PWA | **Out of hub HFMP** — keep separate plane (§3.3) |

### 3.2 Actions → HFMP kinds

| Legacy `action` | Mode | Kind | Dir |
| :--- | :--- | :--- | :--- |
| `HUB_CLAIM` | `pair` | `claim` | cmd |
| `HUB_CLAIM_ACK` | `pair` | `claim_ack` | evt |
| `HUB_RELEASE` | `pair` | `release` | cmd |
| `HUB_RELEASE_ACK` | `pair` | `release_ack` | evt |
| `SHOW_PAIR_QR` / `show_pair_qr` | `pair` | `show_qr` → `show_qr_ack` | cmd → evt (today: **no ACK**) |
| `factory_reset` (wire) / `FACTORY_RESET_ACK` | `pair` | `factory_reset` | cmd (owner; reject ACK only — success reboots) |
| `HOUSEHOLD_STATE_SYNC` | `sync` | `desired` (section `household`) | cmd |
| `BAND_REGISTRY_SYNC` | `sync` | `desired` (section `bands`) | cmd |
| `HOUSEHOLD_STATE_SYNC_ACK` / `BAND_REGISTRY_SYNC_ACK` / `CHILD_PROFILE_SYNC_ACK` | `sync` | `desired_ack` | evt |
| `SYNC_REQUEST` | `sync` | `want_desired` | evt |
| `SYNC_HANDSHAKE_REQUEST` | `sync` | `handshake` | cmd |
| `SYNC_HANDSHAKE_RESPONSE` | `sync` | `handshake_ack` | evt |
| `QUEST_OUTCOME_ACK` | `normal` | `outcome_ack` | cmd |
| Quest outcome (no `action` today) | `normal` | `outcome` | evt — **must gain `kind`** |
| `FIRMWARE_UPDATE` / `firmware_update` | `ota` | `ota_start` | cmd |
| `FIRMWARE_UPDATE_ACK` | `ota` | `ota_ack` | evt |
| OTA progress / OTA fail | `ota` | `ota_progress` / `ota_ack` (fail reason) | evt |
| `new_band_scanned` | `normal` | `band_scan` | evt |
| `band_assigned` | `normal` | `band_assign` | cmd |
| `AUDIT_RECONCILIATION` | `sync` | `points_reconcile` | cmd |
| `DIAG_LOG_SUBSCRIBE` | `normal` | `diag_subscribe` | cmd — owner; opt-in Serial tee to PWA Log (TTL) |
| `DIAG_LOG` | `normal` | `diag_log` | evt — QoS0 batched lines (`lines: string[]`); not durable |
| `HABIT_CATALOG_SYNC` | — | *(ignored on hub — drop)* | — |
| telemetry heartbeat | — | *(no HFMP; stay raw)* | telemetry |
| `COMPANION_STATE_*` | — | *(not hub HFMP — companion plane)* | companion topics |

### 3.3 Planes (do not conflate)

| Plane | Scope | SSOT | Notes |
| :--- | :--- | :--- | :--- |
| **Hub control** | `…/hubs/{hubId}/…` | PWA desired + hub events | HFMP target |
| **Companion cross-surface** | `households/{hh}/companion/…` | Latest paired PWA surface | Browser ↔ Home Screen; retained; **not** glass ownership |
| **Presence** | `…/telemetry` | Hub liveness / FW string | Keep tiny; no desired state |

vNext keeps companion off the hub envelope so “phone SSOT” is never confused with “glass applied rev”.

### 3.4 Size / outbox constraints (audit)

| Limit | Value | Implication for HFMP |
| :--- | ---: | :--- |
| Hub MQTT RX | 16 384 B | Hard refuse before publish |
| Hub MQTT TX | 4 096 B | Cap ACK / outcome size |
| Quest outcome publish buf | 512 B | `outcome` body must stay lean; paginate extras via handshake |
| Hub NVS outcome outbox | **8** records | Handshake pagination + document drop policy |
| Handshake batch | max 8 | `more` + `cursor` (§7.4) |
| Companion ceiling | ~180 KiB | Stay on companion plane only |

---

## 4. Unified envelope

Every HFMP message (except tiny telemetry heartbeats) is JSON:

```json
{
  "schema": "hfmp/1",
  "v": 1,
  "id": "01JABCDEFGH…",
  "corr": "01J…",
  "ts": 1729800000,
  "hh": "hh-1",
  "hub": "HF-HUB-01",
  "cid": "pwa_…",
  "mode": "sync",
  "kind": "desired",
  "rev": 42,
  "hash": "c0ffee…",
  "qos_hint": 1,
  "body": { }
}
```

### 4.1 Header fields

| Field | Type | Required | Meaning |
| :--- | :--- | :--- | :--- |
| `schema` | string | yes | `"hfmp/1"` — reject unknown major |
| `v` | int | yes | Wire minor within schema |
| `id` | string | yes | ULID/UUID of this message (idempotency key) |
| `corr` | string | ACK/response | Correlates to command `id` |
| `ts` | int | yes | Unix seconds (UTC) |
| `hh` | string | yes* | Household id (*omit only on pre-claim pair QR bootstrap) |
| `hub` | string | yes | Hub hardware id |
| `cid` | string | cmds from PWA | Owner `client_id`; hub rejects non-owner for mutating kinds |
| `mode` | enum | yes | Session intent (see §5) |
| `kind` | enum | yes | Message type within mode |
| `rev` | int ≥ 0 | desired + acks | Monotonic **config revision** owned by PWA |
| `hash` | string | desired optional | SHA-256 hex (or truncated 16 hex) of canonical desired body |
| `body` | object | yes | Kind-specific payload (may be `{}`) |

**Rules**

- Commands use `id`. ACKs/events that answer a command set `corr = command.id` and mint their own `id`.
- Hub mutators require `cid` matching NVS `owner_cid` (except `pair.claim` with valid nonce, and `pair.show_qr`).
- `rev` is a **single plane** for household + bands + schedules. Never bump household without intending bands at the same rev (or omit bands section = “unchanged”).

### 4.2 Size budget

| Limit | Value | Behavior |
| :--- | ---: | :--- |
| Hub MQTT RX | 16 384 bytes | PWA must refuse publish above hard budget (already in `SyncOrchestrator`) |
| Soft target | ≤ 8 192 bytes | Prefer delta / section omit |
| Telemetry | ≤ 512 bytes | Heartbeat only |
| Handshake pending_records | batch ≤ N or byte cap | Paginate with `cursor` if needed |

---

## 5. Modes (exactly four — no more)

Product list maps 1:1. **`warn` was dropped** — nothing on the live wire used a warning mode (OTA fails via `ota_ack` reason; offline via telemetry presence).

| Mode | Your words | What it covers | Mutates desired? |
| :--- | :--- | :--- | :--- |
| `pair` | pair / unpair | Claim, reclaim, show QR, release, factory wipe | No (ownership only) |
| `sync` | sync | Desired push, handshake, want_desired, points reconcile | Yes — PWA only |
| `ota` | ota | Firmware start / ACK / progress | No |
| `normal` | normal working | Quest outcomes, band scan/assign, audio URL | No (events / ops) |

**Not modes** (kinds or other planes only):

| Tempting extra | Where it belongs |
| :--- | :--- |
| `unpair` as its own mode | Kinds under `pair` (`release`, `factory_reset`) |
| `warn` / warning channel | Not needed yet — use `ota_ack` reasons + telemetry |
| `run` / `setup` / `audio` | Kinds under `normal` |
| `companion` | Separate MQTT plane — not HFMP hub modes |
| `telemetry` | Raw heartbeat topic — not an HFMP mode |

`mode` classifies the **message**, not an exclusive hub state machine. The glass can be showing Nest while a `sync.desired` arrives; OTA is the one short period where desired apply may return `busy_ota`.

ACL remains: owner `cid` + kind allow-list. Mode is for routing and UX labeling only.

---

## 6. Kind contracts (body schemas)

### 6.1 `pair` (pair + unpair)

**`claim`**
```json
{
  "nonce": "claim-aabbcc",
  "force_reclaim": false
}
```
ACK `claim_ack`: `{ "ok": true, "reason": "ok" | "already_owner" | "already_paired" | "invalid_nonce" | … }`

**`release`**
```json
{
  "confirm_code": "4821",
  "cancel": false
}
```
ACK reasons: `awaiting_code`, `wrong_code`, `released`, `cancelled`, `not_owner`, …

**`show_qr`**: `body: {}` — hub arms Pair QR (proximity reclaim). Today has **no ACK**; vNext emits `show_qr_ack` (`ok` / `busy_unpair`) so the PWA can stop spinning.

**`factory_reset`**: owner-gated. Reject → `factory_reset_ack` with reason; success may reboot without ACK (document as `fire_and_reboot`). Prefer glass-local Forget for dead-phone recovery (see pairing workflow). Wire today uses snake_case `factory_reset` vs shouty ACKs — normalize under HFMP kinds.

### 6.2 `sync` — desired state (PWA SSOT)

**`desired`** — single message replaces dual household+bands publishes:

```json
{
  "sections": {
    "household": {
      "schema_version": 3,
      "children": [ /* same rows as today’s HOUSEHOLD_STATE_SYNC */ ],
      "weekend_boss": { }
    },
    "bands": {
      "bands": [ /* same as BAND_REGISTRY_SYNC */ ]
    }
  },
  "patch": false,
  "base_rev": null,
  "ops": null
}
```

| Field | Meaning |
| :--- | :--- |
| `sections.household` | Present → full replace of roster/quests at `rev` |
| `sections.bands` | Present → full replace of band registry at same `rev` |
| Omitted section | **Unchanged** (hub keeps prior section) |
| `patch: true` | Apply `ops` against `base_rev` (see §7) |
| Empty `children: []` | **Valid SSOT wipe** — glass must clear quests |

**`desired_ack`**
```json
{
  "ok": true,
  "applied_rev": 42,
  "hash": "c0ffee…",
  "reason": "ok"
}
```
Reasons: `ok`, `stale_rev`, `not_owner`, `need_snapshot`, `patch_conflict`, `too_large`, `parse_error`, `busy_ota`.

**`want_desired`** (hub → PWA; replaces `SYNC_REQUEST`)
```json
{
  "applied_rev": 9,
  "need_snapshot": true,
  "hash": "ab12…"
}
```

**`handshake` / `handshake_ack`** — keep today’s anti-entropy semantics:
- Request: `{ "pwa_rev": 40, "last_record_id": 14 }`
- Response: `{ "applied_rev": 42, "latest_record_id": 16, "pending": [ …outcomes… ], "need_snapshot": false }`

**SSOT catch-up rule (canon):** if `pwa_rev < applied_rev` **or** `need_snapshot`, PWA must publish `desired` at `rev = max(local, applied_rev)` with current IndexedDB SSOT — never adopt hub desired. (Fixes empty-quest / reclaim lag.)

### 6.3 `normal` — normal working

**`outcome`** (hub → PWA): first-class `kind` (today’s live publish has **no `action`**). Required: `record_id`, `child_id`, `task_id`, `points_awarded`, `ts`. Optional: `nfc_uid`, `current_points_after`. Do **not** carry Nest Egg `capsule_delta` (retired). Stay ≤ TX/outcome buffer (~512 B).

**`outcome_ack`**: `{ "record_id": 15, "ok": true }`

**`band_scan` / `band_assign`**: migrate setup topic payloads into HFMP; timestamps → unix `ts` in header.

**`audio`**: `{ "note_id": "…", "wav_cdn_url": "https://…", "auto_play": false }` — never raw WAV on MQTT.

### 6.4 `ota`

**`ota_start`**: `{ "url": "https://cdn…/manifest.json" }`  
**`ota_ack`**: accept/reject/done (`ota_busy`, `ota_unavailable`, `manifest_*`, success version, …)  
**`ota_progress`**: `{ "phase": "download"|"flash"|"reboot", "percent": 0–100 }`

OTA failures stay in `ota` (`ota_ack` with reason). Offline / health stay on telemetry presence (no dedicated warn mode).

During `ota`, hub may ACK `desired` with `busy_ota` (optional: queue one outbox desired).

---

## 7. Efficiency

### 7.1 Content-hash short-circuit

Before bumping `rev`, PWA computes `hash = H(canonical_json(sections))`.

- If hub’s last `desired_ack.hash == hash` and `applied_rev` matches → **skip publish**.
- Parent “Sync to Hub” with identical SSOT becomes a no-op ACK path (`kind: ping` optional) or local toast “Already in sync”.

### 7.2 Section omit (cheap win, Phase 1)

Today: always two MQTT publishes (household + bands) for one logical edit.

vNext: one `desired` with only changed sections. Quest edit → `sections.household` only; band bind → `sections.bands` only; Add Child often both.

Same `rev` advances once per logical parent action.

### 7.3 Delta patches (Phase 2)

When `utf8(full) > soft target` and prior `base_rev` is known on hub:

```json
{
  "patch": true,
  "base_rev": 41,
  "ops": [
    { "op": "upsert_quest", "child_id": "c1", "quest": { "quest_id": "q1", … } },
    { "op": "remove_quest", "child_id": "c1", "quest_id": "q2" },
    { "op": "set_children", "children": [ … ] }
  ]
}
```

Hub applies if `applied_rev == base_rev`; else `patch_conflict` → PWA falls back to full snapshot.

### 7.4 Handshake pagination

`pending` capped (e.g. 8 records or 6 KiB). Response includes `more: true` + `cursor`; PWA sends `handshake` again with `last_record_id` advanced.

### 7.5 QoS policy (unchanged intent)

| Class | QoS | Notes |
| :--- | ---: | :--- |
| desired / claim / release / ota_start / outcome | 1 | Must not lose |
| desired_ack / claim_ack / … | 1 | |
| want_desired / telemetry heartbeat | 0 | Cheap polls |
| ota_ack fail | 1 | Actionable firmware errors |

---

## 8. Authority & merge (unchanged canon, clearer wire)

| Domain | Authority | Wire |
| :--- | :--- | :--- |
| Children, quests, bands, schedules, voice URLs, **pet pack** | **PWA** | `desired` replace / patch (`pet_companion` + `pet_collection`) |
| Completions, `record_id`, NFC uid, points | **Event stream** | `outcome` + ACK |
| Ownership | **Hub NVS** + PWA claim | `claim` / `release` |
| Firmware binary | **CDN** | MQTT carries URL only |

Hub apply rules (keep):

- Add-wins on `is_completed` for same quest day semantics.
- Points high-water mark.
- Hub Collection ≡ desired `pet_collection` (never invent career L1 plates).
- **Empty `quests: []` from PWA is authoritative** for pending glass quests (do not resurrect from RAM after ACK).

---

## 9. Hub dispatch (replace `strstr`)

Pseudo:

```text
onMessage(topic, bytes):
  msg = parseJson(bytes)
  if msg.schema == "hfmp/1":
    route(msg.mode, msg.kind, msg)
  else:
    legacyStrstrDispatch(topic, bytes)  // Phase 1 only
```

Routing table is a static `(mode, kind) → handler`. Ownership check is one gate before mutating handlers.

---

## 10. Layering (Phase 1 — landed)

```text
PWA
  SyncOrchestrator / HubPairingContracts / SyncContracts
       │  (no mode/kind stringly wiring)
       ▼
  HfmpContracts intent builders (buildDesiredEnvelope, buildPairCommandEnvelope, …)
       │
       ▼
  stampHfmpEnvelope (dual-emit header + legacy aliases)

Hub
  TappyHeroesCoordinator (routing + domain)
       │
       ▼
  HfmpWire.h (formatDesiredAck / formatPairingAck / extractRev / hasKind)
```

1. Call sites use **intent builders**, not raw `mode`/`kind` constants.
2. **`SyncOrchestrator`** owns revision/outbox/ACK wait — not envelope shape.
3. Hub coordinator owns claim/sync policy — **not** JSON snprintf for HFMP headers.
4. Phase 2: `publishUnifiedDesired` + hub `sections.bands` apply (landed).
5. Phase 3: PWA publishes `/cmd`, hub dual-subscribes; hub dual-publishes `/evt` + legacy inbound (landed).
6. Later: delta ops, drop legacy aliases (Phase 5 — fleet firmware floor).

---

## 11. Migration plan

| Phase | Work | Risk |
| :--- | :--- | :--- |
| **0 — Design** | This doc + canvas; no wire change | None |
| **1 — Dual parse** | Hub + PWA emit `schema: hfmp/1` **and** legacy `action` mirror fields inside `body` / top-level for old peers | Low |
| **2 — Section merge** | Collapse household+bands into one `desired`; keep legacy topics | Medium — update e2e `quest-crud-sync`, `empty-fanout`, `pair-sync` |
| **3 — Topics `cmd`/`evt`** | New topics; ACL update; alias subscribe | Medium |
| **4 — Delta + hash** | Soft budget path | Low if fallback to full |
| **5 — Drop legacy** | Remove `strstr` and old action constants | After fleet firmware floor |

**Compatibility shim (Phase 1 body example):**

```json
{
  "schema": "hfmp/1",
  "mode": "sync",
  "kind": "desired",
  "rev": 12,
  "action": "HOUSEHOLD_STATE_SYNC",
  "config_version": 12,
  "body": { "sections": { "household": { "children": [] } } },
  "children": []
}
```

Legacy hub reads `action` + `children`; new hub reads `schema` + `body.sections`.

---

## 12. Verification matrix

| Mode / kind | Probe / test |
| :--- | :--- |
| pair claim / reclaim | `pair-sync`, `pair-unpair-mqtt`, `pwa-pair-unpair-storage` |
| unpair + empty SSOT | `empty-fanout` + unpair suites |
| desired wipe `quests:[]` | `empty-fanout` |
| quest CRUD | `quest-crud-sync` |
| handshake drain | unit + reconnect e2e |
| OTA start/ack | native domain OTA tests + PWA HubFirmwareUpdate |
| HFMP dual-emit | `HfmpContracts.test.ts` + SyncContracts / HubPairingContracts |
| dual-kid | `dual-quest` (required if glass/cohort touched) |

Implementers must run `scripts/agent/suites-for-diff.sh` + `probe-suite.sh` per AGENTS.md when firmware/coordinator changes land.

---

## 13. Non-goals (this design)

- Multi-parent co-owners (future lease / invite).
- Cloud always-on desired-state store (PWA still publishes; optional later).
- Binary MQTT payloads / CBOR (JSON remains debuggable; revisit if RX pressure returns).
- Retained full snapshots on shared **hub** topics.
- Redesigning companion Browser ↔ Home Screen sync in the same cutover (keep `companion/*` as a separate plane).

---

## 14. Decision summary

| Decision | Choice |
| :--- | :--- |
| Envelope | Unified HFMP JSON header + `body` |
| SSOT | PWA for desired; events for execution |
| Revision | Single `rev` for household+bands |
| Modes | **Only** `pair` \| `sync` \| `ota` \| `normal` |
| Efficiency | Hash short-circuit → section omit → delta patch |
| Topics | Converge to `cmd`/`evt` (+ keep `telemetry`) |
| Companion | Separate plane — not hub HFMP |
| Outcomes | First-class `kind: outcome` (fix no-action drift) |
| Rollout | Dual-parse, then drop legacy |

This is the protocol architecture. Implementation should land as sequenced PRs following §11, each with suite evidence — not a big-bang cutover.
