# Tool guidance — commands agents should use

Repo root is `/workspace` (or clone root). Prefer absolute paths in scripts.

## Bootstrap (Cloud Agent / fresh VM)

```bash
./scripts/cloud-agent-install.sh
```

Installs apt deps, `app` npm ci, and builds `sim/build/tappyheroes_hub_sim`.

## Design / graphic skills

```bash
# UI/UX Pro Max — searchable styles / design-system (vendored under .agents/skills)
python3 .agents/skills/ui-ux-pro-max/scripts/search.py "kids pet companion" --design-system \
  -p "Tappy Heroes Pet Arena" --persist --output-dir .
# Refresh from upstream (preserves Hero-Forge SKILL.md wrapper):
# scripts/agent/sync-ui-ux-pro-max-skill.sh

# PixelFX — offline runtime vendored at .agents/skills/pixelfx/runtime
scripts/agent/ensure-pixelfx.sh   # prints PIXELFX_ROOT (prefers vendored)
PIXELFX_ROOT=".agents/skills/pixelfx/runtime"
node "$PIXELFX_ROOT/tools/list.mjs" sparkle hatch
node "$PIXELFX_ROOT/tools/render.mjs" weather/fireflies
# Refresh: scripts/agent/sync-pixelfx-skill.sh
```

Skills: `.agents/skills/ui-ux-pro-max/SKILL.md`, `.agents/skills/pixelfx/SKILL.md`.  
Pins: `UPSTREAM.json` in each skill directory.

## Hub firmware

```bash
pio run -e wt32-sc01-plus          # DEV
pio run -e wt32-sc01-plus-release  # RELEASE (logs compiled out)
pio test -e native                 # native unit/integration
```

## Hub window simulator

```bash
cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_COMPILER=g++ -DCMAKE_C_COMPILER=gcc
cmake --build sim/build -j"$(nproc)"
# binary: sim/build/tappyheroes_hub_sim
```

Docs: `sim/README.md`.

## System E2E stack

```bash
export SYSTEM_E2E_ART="$PWD/artifacts/system-e2e"
export SYSTEM_E2E_DISPLAY=:99
export SYSTEM_E2E_WITH_PWA=0   # 1 for suites with needsPwa

scripts/system-e2e/start-stack.sh
(cd app && node ./e2e/system/run-suite.mjs <suiteId>)
# or: (cd app && npm run test:system -- <suiteId>)
scripts/system-e2e/stop-stack.sh
```

Catalog: `scripts/system-e2e/suites.json` · guide: `scripts/system-e2e/README.md`.

List suites:

```bash
(cd app && node ./e2e/system/run-suite.mjs --list)
```

## Preferred agent wrappers

```bash
# Tier 0: Fast pre-flight check (<100ms) - anti-test-erosion & targeted test plan
node scripts/agent/check-invariants.mjs
node scripts/agent/check-invariants.mjs --staged
node scripts/agent/check-invariants.mjs --base origin/master

# Which suites to run for changed paths (cwd = repo root)
scripts/agent/suites-for-diff.sh
scripts/agent/suites-for-diff.sh --staged
scripts/agent/suites-for-diff.sh hub/src/app/TappyHeroesCoordinator.cpp

# Build (if needed) + start + run + stop + print report paths
scripts/agent/probe-suite.sh dual-quest
scripts/agent/probe-suite.sh nfc-lifecycle dual-quest
scripts/agent/probe-core.sh   # G6 core set from core-suites.txt
SYSTEM_E2E_WITH_PWA=1 scripts/agent/probe-suite.sh pwa-smoke

# Scaffold an experience entry after a contrast-supported lesson
scripts/agent/experience-append.sh hub "short-slug" "One-line situation"
```

Artifacts land in `artifacts/system-e2e/`:

- `hub-sim.log`, `mosquitto.log`
- `report-<suite>.md` / `.json`
- PNG screenshots of the glass (and PWA when enabled)

## Companion PWA

```bash
cd app && npm ci && npm test && npm run build
cd app && npm run build:release
# Playwright for PWA suites: npx playwright install chromium
```

## Workers (Cloudflare)

See `workers/` and `wrangler.jsonc`. Not required for hub sim e2e.

## Docs map (read before inventing contracts)

| Topic | Doc |
|-------|-----|
| Desired / reported sync | `docs/tech-design/sync_desired_reported_architecture.md` |
| Dual-quest cohort | `docs/tech-design/dual-quest-workflow.md` |
| Multi-kid | `docs/tech-design/multi-kid-household-architecture.md` |
| Pet Companion (live reward) | `docs/tech-design/pet-companion-gameplay.md` |
| Evolution (side path) | `docs/tech-design/ai-hero-evolution-architecture.md` |
| Quest system | `docs/tech-design/quest-system-architecture.md` |
| Design system (Pet Arena) | `design-system/tappy-heroes-pet-arena/` |
