# Native unit green is not enough for hub glass changes

| Field | Value |
|-------|-------|
| **Date (UTC)** | 20261020 |
| **Domain** | hub |
| **Suites (evidence)** | nfc-lifecycle, dual-quest, pair-sync (any glass path) |
| **Status** | adopted |

## Situation

Hub firmware / coordinator / AppState / quest / NFC / Nest / sync-ingest changes
that only run `pio test -e native`.

## Failure mode (what went wrong)

Second-child and cohort bugs pass native tests and fail when MQTT sync + NFC
inject hit the real coordinator in the hub window simulator.

## Contrast / evidence

Product hard rule in `AGENTS.md` / `.agents/harness/guardrails.md` G1: unit-only
green has repeatedly missed multi-actor glass failures that system-e2e catches.

## Adopted change

Always Probe with `scripts/agent/probe-suite.sh` (or start/run/stop stack) for
hub glass paths. Keep `artifacts/system-e2e/report-<suite>.json`.

## Lesson (reusable)

Treat system-e2e as the Probe oracle for hub behavior. Native tests are
necessary but not sufficient.

## Do not inherit blindly

Docs-only or pure HAL unit refactors with no coordinator/UI/sync surface may
skip e2e — say so explicitly and map with `suites-for-diff.sh` (expect empty or
infra-only).
