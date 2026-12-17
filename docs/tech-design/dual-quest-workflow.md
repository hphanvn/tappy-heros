# Dual-quest workflow (same start time, multiple kids)

**Product:** Tappy Heroes hub + companion PWA  
**Updated:** 2026-10-17  
**Canon:** [`multi-kid-household-architecture.md`](./multi-kid-household-architecture.md)

---

## Intended behavior (shared Executing window)

| Step | Expected |
|------|----------|
| PWA sync | Task fans out as the **same `quest_id` + same `start_time`** on every living assignee. Empty assignees are **not** synced. Optional Muse art may still gate some evolution rows (I2); Pet Companion progression and Collection sync do **not** wait on Muse Approve. |
| Due time | Scheduler activates **one** shared Executing session for the cohort. Same-cohort siblings are **not** queued as separate pending activations. |
| Glass UI | Executing shows **all incomplete** assignee names (joined). Hero avatar only when ≤1 name remains. |
| Duration | `max(estimate_duration_minutes)` across incomplete assignees (fallback 15). One deadline for everyone. |
| NFC finish | That hero’s name **drops off**. Countdown **does not reset** — same `deadlineEpoch` keeps elapsing. |
| Cohort done | When the last assignee finishes (or the shared window times out), clear Executing and advance (Dashboard / next unrelated pending). |
| Timeout | All still-incomplete cohort members are marked timed out together. |
| Outside bands | Kids **not** on this cohort are ignored for **this** shared window. Unrelated dues for other kids open as **separate split panes** (I5, up to 4). |
| Mid-sync withdraw | If the glass child’s copy vanishes but a sibling still has the quest → **re-anchor** (I4), do not dismiss. |

---

## Playbook

1. Parent assigns one quest to Leo + Mia, same reminder, optional voice.  
2. Band session opens (NFC). When due, glass shows **“Leo & Mia”** with one Power Ring.  
3. Leo taps → celebration for Leo → glass shows **“Mia”** with the **same remaining time**.  
4. Mia taps → celebration → Dashboard (or next unrelated quest).  
5. If the ring hits zero first → both remaining kids time out as undone.

---

## Implementation map

| Piece | Location |
|-------|----------|
| `ActiveQuestRef.cohortStartTime` + deadline | `hub/include/app/AppState.h` |
| Label shrinks (incomplete only) | `buildQuestExecutingLabel` |
| Max estimate | `cohortMaxEstimateMinutes` |
| Activate once / purge cohort pending | `activateQuest`, `QuestScheduler` |
| Any cohort NFC | `childBelongsToActiveCohort` + `completeActiveQuestViaNfc` |
| Timeout all remaining | `timeoutActiveQuest` |

---

## Follow-ups

- Optional: Executing overlay tap to replay voice mid-cohort.  
- Done: celebrate detail **“Leo done — Mia still going!”** when cohort continues (see `quest-system-architecture.md` §6).
