---
name: dual-quest
description: Multi-kid shared quest / cohort Executing session on the hub glass. Use for dual assignee, shared quest_id, sibling NFC, re-anchor (I4), or cohort timeout work; requires dual-quest system-e2e.
---

# Dual-quest (multi-kid cohort)

## When to apply

- Shared `quest_id` on two+ kids (Leo + Mia pattern)
- Cohort Executing label / deadline / NFC finish for one sibling
- Glass re-anchor when one child’s copy vanishes mid-sync (I4)
- Asymmetric adventure art / empty assignee skip (I2)
- Sibling ignore / split panes for unrelated dues (I5)

Canon: `docs/tech-design/dual-quest-workflow.md`,
`docs/tech-design/multi-kid-household-architecture.md`.

## Intended behavior (checklist)

1. Sync fans out **same `quest_id` + same `start_time`** to living assignees with
   parent-approved ready art; empty assignees are not synced.
2. Due time opens **one** shared Executing session (not N pending activations).
3. Glass shows all incomplete names; avatar only when ≤1 name remains.
4. Duration = `max(estimate)` across incomplete; one `deadlineEpoch`.
5. NFC finish drops that hero’s name; countdown **does not reset**.
6. Last finish or shared timeout clears Executing.
7. Kids outside the cohort are ignored for this window.

## Implementation map (hub)

| Piece | Look here |
|-------|-----------|
| Cohort start / deadline | `hub/include/app/AppState.h` (`ActiveQuestRef`) |
| Label / max estimate | `buildQuestExecutingLabel`, `cohortMaxEstimateMinutes` |
| Activate once | `activateQuest`, `QuestScheduler` |
| NFC | `childBelongsToActiveCohort`, `completeActiveQuestViaNfc` |
| Timeout all remaining | `timeoutActiveQuest` |
| Coordinator | `hub/src/app/TappyHeroesCoordinator.cpp` |

## Probe (required)

```bash
scripts/agent/probe-suite.sh dual-quest
# Prefer also covering NFC single-kid baseline:
scripts/agent/probe-suite.sh nfc-lifecycle dual-quest
```

Do **not** ship cohort changes on native tests alone.

## Experience

Past cohort failures belong under `docs/agent-experience/hub/` — read INDEX
before reinventing.
