---
name: evo-pipeline
description: AI Hero Evolution pipeline on hub + PWA (manifest sync, dual-child plates, MQTT budget, prefetch, NFC Geared swap, Approve). Use for evolution schema, META_CACHED, QUEST_L1_READY, or EVOLUTION_PLAYING work.
---

# Evolution pipeline (Muse / L1 → Geared)

## When to apply

- Evolution block on `HOUSEHOLD_STATE_SYNC` (ready / generating / failed / unknown)
- Per-child evolution asset URLs (same `quest_id`, distinct plates)
- MQTT size budget / lean evolution ACK
- Prefetch → `META_CACHED` / `QUEST_L1_READY` / degrade paths
- NFC complete → `EVOLUTION_PLAYING` (Geared) + spam latch
- PWA Approve → hub ready sync

Canon: `docs/tech-design/ai-hero-evolution-architecture.md`,
`scripts/system-e2e/EVOLUTION_TEST_PLAN.md`.

## Suite map

| Concern | Suite |
|---------|-------|
| Manifest schemas + sync≠Standby | `evo-manifest-sync` |
| Dual-child distinct URLs | `evo-dual-child` |
| Nested size / lean ACK | `evo-mqtt-budget` |
| Prefetch metadata (sim) | `evo-prefetch-sim` |
| NFC Geared swap | `evo-nfc-swap` |
| PWA Approve → hub | `evo-pwa-approve` (needs PWA) |

```bash
scripts/agent/probe-suite.sh evo-manifest-sync
SYSTEM_E2E_WITH_PWA=1 scripts/agent/probe-suite.sh evo-pwa-approve
```

## Guardrails

- Evolution sync must **not** open Standby by itself (same contract as other sync).
- Dual-child: never share one plate URL across kids for the same quest.
- Respect MQTT soft budget; prefer lean evolution payloads (see `evo-mqtt-budget`).
- After NFC swap changes, probe `evo-nfc-swap` (spam latch included).

## Product harnessing (later)

Prompt-pack / Muse harness edits belong in a separate Propose→Probe loop using
`evo-*` suites + FakeLlmAdapter goldens — do not conflate with firmware agent
harness files under `.agents/harness/`.
