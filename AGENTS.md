# Agent rules (Hero-Forge)

**Harness:** [`.agents/harness/`](.agents/harness/) — system prompt, guardrails, tools  
**Skills:** `hub-sim-e2e`, `dual-quest`, `mqtt-household-sync`, `evo-pipeline`, `pixelfx`  
**Global rules & skills:** Inherited from `hphanvn/gemini-agent-config` and Antigravity Cloud (`frontend-craft`, `ui-ux-pro-max`, `review-verify-loop`, etc.).  
**Memory:** [`docs/agent-experience/`](docs/agent-experience/)  
**Probe:** [`scripts/agent/probe-suite.sh`](scripts/agent/probe-suite.sh) · core: [`probe-core.sh`](scripts/agent/probe-core.sh) · map: [`suites-for-diff.sh`](scripts/agent/suites-for-diff.sh) · invariant: [`check-invariants.mjs`](scripts/agent/check-invariants.mjs)

## Invariant Protection: Never Break Legacy Code (hard rule)

**Changes or fixes must NEVER break existing functionality, erode tests, or mutate frozen domain contracts.**

1. **Zero Test Erosion (G7):** Never delete, weaken, or comment out existing assertions in `test/`, `tests/`, `sim/tests/`, or `app/e2e/system/`. If a legacy test fails after your change, your code is broken—not the test. Fix the implementation.
2. **Fast Pre-Flight (<100ms):** Run `node scripts/agent/check-invariants.mjs` before running builds or marking tasks done.
3. **Tiered Verification (Save Dev Time):** Do not run the full 90-minute e2e catalog for localized changes. Run only the targeted unit and e2e suites prescribed by `check-invariants.mjs`.

## Hub changes → hub simulator (hard rule)

**Whenever you change hub firmware, coordinator, AppState, quest scheduling, NFC, Nest/Executing UI, or household sync consumption on the hub, you MUST run the hub window simulator e2e before calling the work done.**

Unit/`pio test -e native` alone is insufficient for multi-kid, due auto-wake, NFC finish, or Executing cohort behavior.

### Minimum bar

1. Map suites: `scripts/agent/suites-for-diff.sh`
2. Probe: `scripts/agent/probe-suite.sh <suites…>` (or `probe-core.sh` for the G6 core set)
3. Multi-kid / cohort → **`dual-quest` is required**
4. Assert **outcomes** (hub log / glass), not MQTT ACK alone — see **G6**
5. Fix failures in the same PR; do not merge on unit-only / mock-ACK green

See [`.agents/harness/guardrails.md`](.agents/harness/guardrails.md), [`scripts/system-e2e/README.md`](scripts/system-e2e/README.md), [`sim/README.md`](sim/README.md).

### Why

The glass is a single-device multi-actor session. Second-child / cohort bugs often pass native tests and fail only when MQTT sync + NFC inject run against the real coordinator path in the simulator. ACK-only or silent-stub greens miss the same class of bug on pair, sync, NFC, and quest.

## Procedure

Follow [`.agents/harness/systemprompt.md`](.agents/harness/systemprompt.md): scope → map → implement → verify → done only with suite evidence. Load domain skills when the task matches. Improve harness files only via Propose→Probe→Compose ([harness README](.agents/harness/README.md)).
