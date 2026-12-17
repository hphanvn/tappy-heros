# Agent experience library

Cross-run **improvement memory** for Cursor / Cloud Agents (Harness²-style).
Each entry is an evidence-backed lesson: situation, contrast from Probe suites,
adopted change, and when to reuse.

## Rules

1. **Evidence required** — link suite ids and/or `artifacts/system-e2e/report-*.json`
   observations. No suite contrast → do not mark `adopted`.
2. **Start from H₀** — next tasks still use base `AGENTS.md` + on-demand skills.
   Reuse lessons selectively in Propose; do not inherit an entire prior harness.
3. **Domains** — `hub/`, `pwa/`, `evo/`, `harness/`, `general/`.
4. **Scaffold** — `scripts/agent/experience-append.sh <domain> <slug> "situation"`.

## Template

See [`_TEMPLATE.md`](./_TEMPLATE.md).

## Seed lessons (canon product knowledge)

These are adopted from existing hard rules / tech design (suite ids are the
Probe targets when the lesson applies).

| Entry | Domain | When it applies |
|-------|--------|-----------------|
| [hub/seed-unit-only-insufficient](./hub/seed-unit-only-insufficient.md) | hub | Any hub glass / sync / NFC change |
| [hub/seed-dual-quest-required](./hub/seed-dual-quest-required.md) | hub | Multi-kid / shared quest_id / cohort |
| [hub/seed-sync-not-standby](./hub/seed-sync-not-standby.md) | hub | HOUSEHOLD_STATE_SYNC must not open Standby |
| [pwa/seed-no-harness-as-parent](./pwa/seed-no-harness-as-parent.md) | pwa | PWA happy-path e2e |
| [harness/seed-propose-probe-compose](./harness/seed-propose-probe-compose.md) | harness | Editing AGENTS.md / skills / harness files |

## Entries from agent runs

<!-- Appended by experience-append.sh — keep newest last. -->

- [harness/20261025-outcome-not-ack-core-probe](./harness/20261025-outcome-not-ack-core-probe.md) — Core features need outcome asserts and a locked Probe set (not ACK theater)

