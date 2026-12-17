# Multi-kid / cohort work requires dual-quest Probe

| Field | Value |
|-------|-------|
| **Date (UTC)** | 20261020 |
| **Domain** | hub |
| **Suites (evidence)** | dual-quest (+ nfc-lifecycle baseline) |
| **Status** | adopted |

## Situation

Shared `quest_id`, cohort Executing, sibling NFC finish, glass re-anchor (I4),
or asymmetric art (I2).

## Failure mode (what went wrong)

Single-kid `nfc-lifecycle` passes while cohort label, deadline, or re-anchor
regress. Agents mark done after one NFC suite.

## Contrast / evidence

`docs/tech-design/dual-quest-workflow.md` + AGENTS.md: dual-quest is required for
multi-kid. Suite covers shared cohort NFC, asymmetric art, re-anchor, sibling
ignore.

## Adopted change

Load `.agents/skills/dual-quest/SKILL.md`. Run:

```bash
scripts/agent/probe-suite.sh nfc-lifecycle dual-quest
```

## Lesson (reusable)

If more than one living assignee shares a quest window, Probe `dual-quest`.
Never ship cohort logic on single-kid e2e alone.

## Do not inherit blindly

Unrelated single-kid NFC tweaks still need `nfc-lifecycle` but not necessarily
`dual-quest` unless the diff touches cohort helpers.
