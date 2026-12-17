---
name: mqtt-household-sync
description: Desired/reported household MQTT sync between PWA and hub. Use for HOUSEHOLD_STATE_SYNC, handshake, quest CRUD fan-out, empty assignee, pair/claim, or anti-entropy work.
---

# MQTT household sync (desired / reported)

## When to apply

- `HOUSEHOLD_STATE_SYNC`, config version, ACK
- Pair / claim / unpair (`HUB_CLAIM`, admin topics)
- Quest create/edit/delete/assign fan-out
- Empty assignee clearing the glass (`quests: []`)
- Handshake / outbox drain / `QUEST_OUTCOME` + ACK
- Preventing sync from incorrectly opening Standby / Nest

Canon: `docs/tech-design/sync_desired_reported_architecture.md`.  
Wire: `docs/tech-design/mqtt_protocol_vnext.md` — HFMP Phase 3: preferred `/cmd` + `/evt` (legacy topics still aliased); Phase 2 unified desired + content-hash.

## Authority rules (do not violate)

| Domain | Authority |
|--------|-----------|
| Roster, quests, bands, schedules, **pet pack** | **PWA** (full snapshot replace + `config_version`) |
| Completions, NFC taps, points | **Event stream** (append-only; hub & PWA) |
| Hub Collection plates | **Desired** `pet_collection` only (exact Pet Arena shelf) |
| Reconnect | Handshake request/response + outbox |

- Add-wins on completion: PWA snapshot must not regress hub `isCompleted`.
- Points high-water mark on hub.
- Nest Egg / `capsule_delta` / `printable_capsule` are **retired** — do not reintroduce.
- Collection must never invent career/adventure L1 plates.

## Topics (household-scoped)

```text
…/tasks/outbound   # PWA → Hub: desired config, handshake, ACKs
…/tasks/inbound    # Hub → PWA: events, handshake response
…/bands/sync       # PWA → Hub: band bindings
…/admin            # claim / unpair / OTA
…/telemetry        # hub liveness
```

## Probe map

| Change | Suites |
|--------|--------|
| Claim + assigned quest sync | `pair-sync` |
| Claim / unpair / Forget / reclaim (MQTT) | `pair-unpair-mqtt` |
| PWA pair + Clear phone data + Unpair wipe | `pwa-pair-unpair-storage` |
| Empty fan-out | `empty-fanout` |
| Quest CRUD assign | `quest-crud-sync` |
| Hub edges (cap, due, completed) | `quest-hub-edges` |
| Outcome → Review | `quest-complete-review` |
| Boss / reconcile | `gameplay-boss-reconcile` |
| Pet Arena → Hub Collection | `hub-collection` |

```bash
scripts/agent/suites-for-diff.sh
scripts/agent/probe-suite.sh pair-sync   # example
```

## PWA UI rule

For parent happy paths (Add child, Pair, Approve), prefer real Playwright UI
(`pwa-onboard-pair`, etc.). Do not harness-publish a full household to fake a
flow the UI can perform — see `scripts/system-e2e/PWA_TEST_PLAN.md`.
