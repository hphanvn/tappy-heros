---
name: hub-sim-e2e
description: Run hub window simulator system-e2e for firmware, coordinator, AppState, quest, NFC, or household sync changes. Use whenever hub/sim glass behavior changes; maps paths to suites and enforces start/probe/stop.
---

# Hub simulator system-e2e

## When to apply

Any change under:

- `hub/` (firmware, coordinator, AppState, quest scheduler, NFC, scenes)
- `sim/` (simulator stubs that affect glass path)
- Household sync **consumption** on the hub
- Nest / Executing / Collection UI on the glass

Also apply when editing agent harness rules that claim e2e coverage.

## Do this

1. **Map suites**

   ```bash
   scripts/agent/suites-for-diff.sh
   # or pass explicit paths / --staged
   ```

2. **Probe** (preferred one-shot)

   ```bash
   scripts/agent/probe-suite.sh <suite> [more suites…]
   # or the G6 core glass/MQTT set:
   scripts/agent/probe-core.sh
   ```

   Or manually: build sim → `start-stack.sh` → `run-suite.mjs` → `stop-stack.sh`.

3. **Hard requirements**

   - At least one NFC/quest path for hub quest work (`nfc-lifecycle` is the default).
   - Multi-kid / shared `quest_id` / cohort → also run **`dual-quest`** (read
     `dual-quest` skill).
   - Keep `artifacts/system-e2e/report-<suite>.json` as proof.
   - **G6:** suites must prove hub outcomes (log/glass), not MQTT ACK alone.
     Do not ship silent no-op sim stubs on paths you claim to cover.

4. **Done**

   - Fix red suites in the same PR.
   - Never call hub work done on `pio test -e native` or ACK-only green alone.

## Related

- Always-on: `AGENTS.md` · harness: `.agents/harness/guardrails.md`
- Catalog: `scripts/system-e2e/suites.json`
- Setup: `scripts/system-e2e/README.md`, `sim/README.md`
