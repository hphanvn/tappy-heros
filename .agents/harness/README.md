# Agent harness (Hero-Forge)

File-mounted **execution harness** for Cursor / Cloud Agents. Inspired by
[Harness²](https://github.com/google-research/harness2): keep the model fixed;
improve prompts, skills, tools, and memory with evidence from system-e2e.

| File | Role |
|------|------|
| [`systemprompt.md`](./systemprompt.md) | Persona + plan → verify procedure |
| [`guardrails.md`](./guardrails.md) | Hard stops, suite routing, done criteria |
| [`tools.md`](./tools.md) | Commands: pio, sim, stack, suites, probe scripts |

**Always-on entry:** repo-root [`AGENTS.md`](../../AGENTS.md) (short; points here).

**Domain skills:** `.agents/skills/{hub-sim-e2e,dual-quest,mqtt-household-sync,evo-pipeline,pixelfx}/` (global UI/workflow skills load from `hphanvn/gemini-agent-config` / Antigravity Cloud)

**Cross-run memory:** [`docs/agent-experience/`](../../docs/agent-experience/)

**Probe scripts:** [`scripts/agent/`](../../scripts/agent/)

## Propose → Probe → Compose (harness edits)

When an agent run or suite fails because of missing/wrong agent guidance:

1. **Propose** — draft an *invariant* edit (process in this harness) and/or a
   *domain* edit (skill under `.agents/skills/…`).
2. **Probe** — re-run the **same** failing suite(s) via
   `scripts/agent/probe-suite.sh` under each candidate. Keep artifacts.
3. **Compose** — adopt only edits that flip red→green or clearly prevent a
   false “done”. Reject speculative prompt bloat.
4. **Reflect** — if evidence supports a reusable lesson, append via
   `scripts/agent/experience-append.sh` (see experience INDEX).

Never “improve” harness files from model self-judgment alone — **system-e2e is
the Probe oracle**.
