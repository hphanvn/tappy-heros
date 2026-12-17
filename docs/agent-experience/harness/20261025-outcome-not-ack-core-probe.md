# Core features need outcome asserts and a locked Probe set (not ACK theater)

| Field | Value |
|-------|-------|
| **Date (UTC)** | 20261025 |
| **Domain** | harness |
| **Suites (evidence)** | pair-sync, nfc-lifecycle, empty-fanout, dual-quest, pair-unpair-mqtt, quest-crud-sync (`probe-core.sh`) |
| **Status** | adopted |

## Situation

OTA shipped false greens (queued ACK / silent SimOta no-op). Same failure class
threatens pair, household sync, NFC, and quest — agents marking “done” on unit
or mock-ACK green.

## Failure mode (what went wrong)

Green path that never proves the hub seam: wire `ok:true` before apply, or a
sim stub that no-ops while the suite/agent treats the ACK as success.

## Contrast / evidence

- `scripts/agent/probe-core.sh` → all six core suites green with hubTail /
  waitForHubLog outcome checks (not ACK alone). Artifacts:
  `artifacts/system-e2e/report-<suite>.json`.
- Gold patterns already in-tree: `pair-sync` S2+S3 (`ack.ok && /quests=1/`),
  `ota-mqtt` OTA-MQTT-03 (`SimOta] SUCCESS applied…`).

## Adopted change

1. Guardrail **G6** — outcome-not-ACK, no silent stubs, keep PR core set.
2. `scripts/agent/core-suites.txt` + `probe-core.sh`.
3. AGENTS / systemprompt / hub-sim-e2e / tools point at G6 + probe-core.
4. PR `system-e2e.yml` validates the PR suite list still contains every core id.

## Lesson (reusable)

For any path you claim works end-to-end: Map → Probe, assert hub outcome, ban
silent stubs. Use `probe-core.sh` when the change touches pair/sync/NFC/quest
glass broadly; never shrink PR core suites without a G6-aligned replacement.

## Do not inherit blindly

Do not add a blanket CI “grep for silent stubs” check. Domain-specific suite
outcome asserts are the oracle. Docs-only / pure HAL with empty suite-map may
skip probe-core — say so explicitly.
