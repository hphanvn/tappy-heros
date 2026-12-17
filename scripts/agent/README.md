# Agent Probe scripts

Helpers for Cursor / Cloud Agents (Harness²-style Propose→Probe→Compose against
system-e2e).

| Script | Purpose |
|--------|---------|
| [`check-invariants.mjs`](./check-invariants.mjs) | **Tier 0 (<100ms):** Anti-test-erosion, frozen core audit, fast suite mapping |
| [`check-invariants.sh`](./check-invariants.sh) | Shell wrapper for `check-invariants.mjs` |
| [`suites-for-diff.sh`](./suites-for-diff.sh) | Map changed paths → suite ids (`suite-map.json`) |
| [`probe-suite.sh`](./probe-suite.sh) | Build sim (optional) + start stack + run suite(s) + stop |
| [`probe-core.sh`](./probe-core.sh) | Probe G6 core set (`core-suites.txt`) |
| [`core-suites.txt`](./core-suites.txt) | SSOT list for probe-core + PR e2e baseline check |
| [`experience-append.sh`](./experience-append.sh) | Scaffold `docs/agent-experience/<domain>/…` entry |

## Examples

```bash
# What should I run?
scripts/agent/suites-for-diff.sh hub/src/app/TappyHeroesCoordinator.cpp
AGENT_SUITES_JSON=1 scripts/agent/suites-for-diff.sh --staged

# Probe
scripts/agent/probe-suite.sh dual-quest
scripts/agent/probe-suite.sh --from-diff
scripts/agent/probe-core.sh
SKIP_SIM_BUILD=1 scripts/agent/probe-suite.sh pair-sync

# After a contrast-supported lesson
scripts/agent/experience-append.sh hub my-slug "Short situation line"
```

See [`.agents/harness/README.md`](../../.agents/harness/README.md).
