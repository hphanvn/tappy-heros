# MQTT Traffic Scale Audit — App ↔ Hub

| Field | Value |
| :--- | :--- |
| **Status** | Implemented (v1) |
| **Date** | 2026-09-11 |
| **Scope** | Companion PWA ↔ ESP32 Hero Hub over shared MQTT broker |
| **Related** | [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md) |

---

## 1. Verdict

**Not scalable as previously shipped** for thousands of concurrent hubs on a shared broker. Steady-state traffic was dominated by full `HOUSEHOLD_STATE_SYNC` snapshots and perpetual `SYNC_REQUEST` polls — not by heartbeats or NFC events.

**After the optimizations in this change set**, fleet chatter drops by roughly **1–2 orders of magnitude** in the common “hub already synced, parent idle” case, without changing parent ACK waits, Loading-session gates, NFC completion, or sequential quest outcomes.

---

## 2. Topology

```text
PWA (browser)  ──MQTT──►  Broker (EMQX)  ◄──MQTT──  Hub (ESP32-S3)
                 QoS 1 desired / ACK                 QoS 0 heartbeat + SYNC_REQUEST
                 QoS 1 outcomes / bands              QoS 1 ACK + quest events
```

Per-hub topic namespace:

| Topic | Direction | Role |
| :--- | :--- | :--- |
| `households/{hh}/hubs/{hubId}/tasks/outbound` | App → Hub | Desired state (`HOUSEHOLD_STATE_SYNC`) |
| `households/{hh}/hubs/{hubId}/tasks/inbound` | Hub → App | ACK, `SYNC_REQUEST`, quest outcomes |
| `households/{hh}/hubs/{hubId}/bands/sync` | App → Hub | Band registry replace |
| `households/{hh}/hubs/{hubId}/telemetry` | Hub → App | Presence heartbeat (~60s) |
| `households/{hh}/hubs/{hubId}/audio/prompt` | App → Hub | Metadata only (CDN URL) |
| `households/{hh}/hubs/{hubId}/setup` | Hub → App | Onboarding |

Auth today: shared EMQX credentials. Fine for prototype; **not** a multi-tenant fleet control plane (per-device certs / ACL needed before production scale).

---

## 3. Pre-optimization hotspots

### 3.1 PWA: full sync on every telemetry (~60s)

Telemetry subscription treated heartbeats as “hub online → push desired state”, which:

1. Bumped `config_version`
2. Republished a full household snapshot (children × quests)
3. Expected hub ACK

At **1 000 hubs** with a connected parent tab: ~1 000 full snapshots / minute (plus ACK traffic). Payload size grows with kids/quests (~4–16 KiB typical).

### 3.2 Hub: `SYNC_REQUEST` every 15s forever

After MQTT connect, hubs polled forever even when `applied_config_version` matched the PWA. At **1 000 hubs**: ~4 000 small polls / minute forever.

### 3.3 MQTT RX buffer (6 KiB)

Mid-size households (~4 kids × 8 quests) can exceed 6 KiB → silent apply failures / retries.

### 3.4 What was already fine

| Path | Cadence | Notes |
| :--- | :--- | :--- |
| Heartbeat alone | 60s, ~256 B | Cheap at 10k hubs (~2.5 msg/s fleet-wide) |
| NFC / quest outcomes | Event-driven | Sparse; keep QoS 1 |
| Voice | CDN URL on MQTT | Bytes stay off the broker |
| Parent Sync / Add / Remove Child | Explicit + `expect_ack` | Must stay QoS 1 |

---

## 4. Steady-state math (order of magnitude)

Assume idle household (synced, no edits), 1 connected PWA tab per hub.

| Fleet | Before (approx msgs/min) | After (approx msgs/min) |
| :--- | ---: | ---: |
| Heartbeats @ 60s | N | N |
| SYNC_REQUEST | 4N | ~0.2N (5 min) after first sync |
| Full HOUSEHOLD_STATE_SYNC | ~N (telemetry-driven) | ~0 (edits / version gap only) |
| **1 000 hubs** | **~6 000+/min** + large payloads | **~1 200/min**, mostly tiny heartbeats |
| **10 000 hubs** | Broker + phone battery stress | Heartbeats dominate (~167/s) — still OK on EMQX class brokers |

NFC bursts and parent edits remain event-driven and do not change the idle envelope.

---

## 5. Optimizations shipped (UX-safe)

| Change | Where | UX / feature impact |
| :--- | :--- | :--- |
| Telemetry = presence only; no auto full sync | `app/src/App.tsx` | Presence chip still works; edits + Sync button + SYNC_REQUEST still push |
| No bump+push on every PWA MQTT reconnect | `app/src/App.tsx` | Outbox drain on connect; hub asks when behind |
| SYNC_REQUEST: 15s until first sync, then 5 min | `TappyHeroesCoordinator` | Loading still clears quickly; reconnect edge forces immediate poll |
| Heartbeat + SYNC_REQUEST at QoS 0 | MQTT adapter / coordinator | Desired-state + ACK stay QoS 1 |
| MQTT RX 16 KiB / TX 4 KiB | `Esp32MqttCloudAdapter` | Larger households apply reliably |

### Do not regress

- `expect_ack` for Add/Remove Child, Sync to Hub, band sync
- Loading gate until band tap or due-quest wake
- NFC-only quest completion
- Sequential multi-kid quest outcomes
- Voice = HTTPS CDN URL on MQTT (never base64 audio)

---

## 6. Remaining scale risks (out of this PR)

1. **Shared broker credentials / no per-hub ACL** — any client can publish to any hub topic.
2. **Full snapshot sync** — still O(children × quests) per change; eventual delta/patch sync would help large households.
3. **PWA must be online** for SYNC_REQUEST catch-up — no always-on cloud desired-state service yet.
4. **Fan-in to one household** — multiple parent tabs each drain/publish; consider single-writer or lease later.
5. **Retain flags** — not used today; avoid retained full snapshots on shared topics.

---

## 7. Recommended next steps (optional)

1. Broker: per-device MQTT username + topic ACL scoped to `households/{hh}/hubs/{hubId}/#`.
2. Hub: exponential backoff on unanswered SYNC_REQUEST after first sync (cap still ≤5 min).
3. App: content-hash short-circuit so identical snapshots skip publish even when parent taps Sync.
4. Observability: broker metrics on msgs/s and bytes/s per topic class (telemetry vs desired vs events).
