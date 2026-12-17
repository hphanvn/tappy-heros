# HOUSEHOLD_STATE_SYNC must not open Standby / Nest by itself

| Field | Value |
|-------|-------|
| **Date (UTC)** | 20261020 |
| **Domain** | hub |
| **Suites (evidence)** | pair-sync, evo-manifest-sync |
| **Status** | adopted |

## Situation

Applying household desired-state (quests, evolution, roster) on the hub.

## Failure mode (what went wrong)

Sync incorrectly transitions the glass into Standby/Nest or quest Executing
without due/NFC wake, surprising parents and breaking Loading/pair flows.

## Contrast / evidence

`pair-sync` and `evo-manifest-sync` assert sync must not open Standby; due/NFC
paths own wake into quest UI.

## Adopted change

When changing sync ingest or scene transitions, Probe `pair-sync` (and evo
suites if evolution payload involved). Preserve “sync ≠ Standby” contract.

## Lesson (reusable)

Config apply is not a wake signal. Wake comes from due scheduler / Quest Band
NFC (product UX).

## Do not inherit blindly

Intentional wake features need explicit product design + dedicated suite cases —
do not overload sync handlers.
