# Improve agent harness only with suite-backed Compose

| Field | Value |
|-------|-------|
| **Date (UTC)** | 20261020 |
| **Domain** | harness |
| **Suites (evidence)** | pair-sync, nfc-lifecycle (infra smoke); plus the suite that motivated the edit |
| **Status** | adopted |

## Situation

Editing `AGENTS.md`, `.agents/harness/*`, or domain skills after an agent
failure or flaky “done”.

## Failure mode (what went wrong)

Prompt bloat from self-judgment: longer rules without Probe, or rules that do
not change suite outcomes.

## Contrast / evidence

Harness² Propose→Probe→Compose: adopt only edits supported by behavioral
contrast. Here Probe = system-e2e (stronger than open-world rubric judges).

## Adopted change

1. Propose invariant (harness) and/or domain (skill) candidate edits.
2. `scripts/agent/probe-suite.sh` on the **same** failing suites.
3. Compose only red→green / false-done fixes.
4. `scripts/agent/experience-append.sh` when the lesson is reusable.

## Lesson (reusable)

No evidence → no adopt. Keep always-on `AGENTS.md` short; put depth in skills.

## Do not inherit blindly

Do not vendor google-research/harness2 JobBench/LAB into this repo’s CI.
