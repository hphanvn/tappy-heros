# System E2E — hub simulator ↔ MQTT ↔ companion PWA

> **Hard rule for agents:** any hub (firmware / coordinator / AppState / quest / NFC) change must pass the relevant suites here before the PR is done. See repo-root [`AGENTS.md`](../../AGENTS.md) and [`.agents/harness/guardrails.md`](../../.agents/harness/guardrails.md). Multi-kid work must run `dual-quest`.

Automated scenario suites that exercise the same path parents use: pair the hub, sync kids/quests, NFC wake, complete quests, and catch empty-assignee fan-out wiping the glass.

### Agent Probe (preferred)

```bash
scripts/agent/suites-for-diff.sh              # which suites for your diff
scripts/agent/probe-suite.sh nfc-lifecycle    # build + start + run + stop
scripts/agent/probe-suite.sh --from-diff      # map then probe
```

Suite map SSOT: [`scripts/agent/suite-map.json`](../agent/suite-map.json). Skills: `hub-sim-e2e`, `dual-quest`, `mqtt-household-sync`, `evo-pipeline`.

GitHub Actions runs these as a **matrix on every push/PR** (see `.github/workflows/system-e2e.yml`). No EMQX Cloud secrets are required — CI and Cloud Agents use a **local Mosquitto** broker.

## Suites (source of truth)

Catalog: [`suites.json`](./suites.json)

| Suite | What it covers |
|---|---|
| `pair-sync` | `HUB_CLAIM`, household sync with assigned quest, sync must not open Standby, sync while Loading |
| `nfc-lifecycle` | Quest Band wake → Standby, glass tap, NFC complete, completed-today hide/roll |
| `empty-fanout` | `quests: []` clears hub pending list (quest-disappear contract) |
| `dual-quest` | Shared quest id on Leo + Mia |
| `pwa-smoke` | Companion UI Add child / Add quest (starts Vite) |
| `pwa-onboard-pair` | Empty home → Connect → pair → Add child → reload (real UI) |
| `quest-crud-sync` | Create / edit / delete / assign / unassign desired-state (staff Quest plan) |
| `quest-hub-edges` | 12-quest cap, long name, zero points, due-without-band (M3), `is_completed` |
| `quest-complete-review` | `QUEST_OUTCOME` → Review approve / undo / approve-all / timeout / midnight toggle |
| `gameplay-boss-reconcile` | Weekend boss active/defeated, `AUDIT_RECONCILIATION` balance |
| `gameplay-pwa-loop` | Outcome → starter nest / Home points / +Power tick |
| `evo-manifest-sync` | Evolution block on sync (ready/generating/failed/unknown schema); META_CACHED logs |
| `evo-dual-child` | Same quest_id, distinct per-child evolution URLs |
| `evo-mqtt-budget` | Nested size budget + lean evolution sync ACK |
| `evo-prefetch-sim` | Ready → PENDING_ASSETS + QUEST_L1_READY (synthetic plates); degrade paths |
| `evo-nfc-swap` | Prefetch → NFC complete → EVOLUTION_PLAYING (Geared); spam latch |

Case catalogs: [`QUEST_TEST_PLAN.md`](./QUEST_TEST_PLAN.md) · [`GAMEPLAY_TEST_PLAN.md`](./GAMEPLAY_TEST_PLAN.md) · [`PWA_TEST_PLAN.md`](./PWA_TEST_PLAN.md) (real web-app UI clicks) · [`EVOLUTION_TEST_PLAN.md`](./EVOLUTION_TEST_PLAN.md) (AI Hero Evolution / Muse — firmware + software).

List from CLI:

```bash
cd app && npm run test:system -- --list
```

## Adding a new suite (extendable)

Yes — suites are plugins. Three small edits:

1. **Implement** — copy the template and write cases:

   ```bash
   cp app/e2e/system/suites/_template.mjs app/e2e/system/suites/my-suite.mjs
   # edit my-suite.mjs — export default async function (h) { ... }
   ```

   Harness helpers (`h`): `ensurePairedAndSynced`, `publishHousehold`, `mqttClaim`,
   `pressSimKey`, `clickSimGlass`, `shotSim`, `record`, `hubTail`, …

2. **Register** in [`suites.json`](./suites.json):

   ```json
   {
     "id": "my-suite",
     "title": "Short title",
     "description": "What it asserts",
     "needsPwa": false,
     "module": "./suites/my-suite.mjs"
   }
   ```

3. **CI suite list** — add the same `id` to the `SUITES=` string in
   [`.github/workflows/system-e2e.yml`](../../.github/workflows/system-e2e.yml)
   (PR core list and/or full master list). CI starts the stack once with
   `SYSTEM_E2E_WITH_PWA=1` and runs suites sequentially in one job.

Local check:

```bash
scripts/system-e2e/start-stack.sh
cd app && npm run test:system -- my-suite
scripts/system-e2e/stop-stack.sh
```

## Local run

```bash
# 1) Build the hub simulator once
sudo apt-get install -y cmake g++ libsdl2-dev libpaho-mqtt-dev libssl-dev \
  xvfb xdotool mosquitto python3-xlib python3-pil
cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_COMPILER=g++ -DCMAKE_C_COMPILER=gcc
cmake --build sim/build -j"$(nproc)"

# 2) App deps (+ Playwright only if you run pwa-smoke)
cd app && npm ci && npx playwright install chromium && cd ..

# 3) Start stack + run one suite
export SYSTEM_E2E_ART="$PWD/artifacts/system-e2e"
export SYSTEM_E2E_DISPLAY=:99
export SYSTEM_E2E_WITH_PWA=0   # set 1 for pwa-smoke
scripts/system-e2e/start-stack.sh
(cd app && node ./e2e/system/run-suite.mjs pair-sync)
scripts/system-e2e/stop-stack.sh
```

Or via npm from `app/`:

```bash
npm run test:system -- pair-sync
```

Cloud Agents can bootstrap the same deps with:

```bash
./scripts/cloud-agent-install.sh
```

## Artifacts

Each suite writes under `artifacts/system-e2e/`:

- `hub-sim.log`, `mosquitto.log`
- `report-<suite>.md` / `.json`
- PNG screenshots of the hub glass (and PWA for `pwa-smoke`)

CI uploads these as `system-e2e-<suite>` artifacts.
