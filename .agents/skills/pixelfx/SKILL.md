---
name: pixelfx
description: Pixel-art VFX craft from patch-gg/pixelfx (244 coded effects + offline runtime). Use for Pet Arena canvas juice, skill/hatch/heart bursts, Collection gem particles, celebration polish, or any game-feel particle/light work. Draft→render→look→refine; hard palette ramps + additive light; never emoji particle strings as the final graphic.
license: MIT (skill + runtime vendored from patch-gg/pixelfx)
---

# PixelFX (Hero-Forge)

Adapted from [patch-gg/pixelfx](https://github.com/patch-gg/pixelfx) (MIT).  
Pin: [`UPSTREAM.json`](./UPSTREAM.json) · Full upstream skill: [`UPSTREAM_SKILL.md`](./UPSTREAM_SKILL.md) · Authoring: [`docs/AUTHORING.md`](./docs/AUTHORING.md) · Catalog: [`docs/CATALOG.md`](./docs/CATALOG.md)

**Offline runtime is vendored** under [`runtime/`](./runtime/) (`src/` + `tools/` + `package.json`). No network clone required for list/render.

## When to apply

- Pet Arena stage VFX (`app/src/ui/fx/**`, `PetCompanionArena.tsx`)
- Hub Collection / Standby / celebration juice (LVGL-friendly ports only)
- Skill unlock, hatch, petting, snack, quest-complete sparkle
- Anyone asks for “pixel art effects”, “game juice”, “better particles”, sprite sheets

**Pair with** `ui-ux-pro-max` for overall style/palette/claymorphism.  
**Pair with** `hub-sim-e2e` after hub scene VFX changes.

## Quality bar (non-negotiable)

From Hugo Duprez / PixelFX craft:

| You see | Fix |
| :--- | :--- |
| Mush at 1× | Fewer colors, clear silhouette, one focal point |
| Emoji / soft CSS blobs as “VFX” | Hard palette ramps + additive light (canvas) or LVGL gem discs |
| Floaty / no punch | Fast-in / slow-out, short hero flash, shorter total time |
| Washed-out glow | Less glow; white only at hottest core |
| Flat | Light from one side; darker base step |
| One-shot pops off | Shrink / dither / fall away before end |
| Loop seam | Cycle phases / seamless noise |

**Never** ship emoji floating-note strings as the primary graphic.  
**Never** copy the JS runtime into hub firmware — port patterns only (timing, palette, gem discs).

## Hero-Forge integration map

| Surface | Approach |
| :--- | :--- |
| PWA Pet Arena | Canvas FX (`PetArenaPixelCanvas` or `createFx` from skill runtime). KidTheme twilight bg. `prefers-reduced-motion` → ambient off / static. |
| Hub Collection | Preallocated `lv_obj` gem discs + pedestal wells; opacity/Y/X anims only |
| Hub Standby | Soft pedestal ellipse; tiny idle breathe — no full-screen particles |
| Celebration | Prefer active pet plate; optional short gem/spark burst — no fire VFX packs |

Attribution when shipping new ports: root [`NOTICE.pixelfx.md`](../../../NOTICE.pixelfx.md).

## Offline tools (vendored runtime)

Default root is this skill’s runtime (no clone):

```bash
PIXELFX_ROOT=".agents/skills/pixelfx/runtime"
# or: scripts/agent/ensure-pixelfx.sh   # sets/prints PIXELFX_ROOT (prefers vendored)
node "$PIXELFX_ROOT/tools/list.mjs" sparkle hatch heart coin fireflies confetti
node "$PIXELFX_ROOT/tools/render.mjs" weather/fireflies
node "$PIXELFX_ROOT/tools/render.mjs" pickups/collect-burst --gif
node "$PIXELFX_ROOT/tools/render.mjs" spawn/egg-hatch --sheet
# Open records/<id>/contact.png under PIXELFX_ROOT and judge like a picky pixel artist
```

`scripts/agent/ensure-pixelfx.sh` prefers the vendored runtime; pass `--refresh` to re-sync from GitHub into the skill (or `$PIXELFX_ROOT` override).

### Recommended library effects for Tappy Heroes

| Cue | Catalog id |
| :--- | :--- |
| Ambient stage | `weather/fireflies` |
| Skill / pickup | `pickups/collect-burst`, `holy/heal` |
| Hatch | `spawn/egg-hatch` |
| Heart / pet | `pickups/heart-pickup`, `status/charmed` |
| Celebrate | `ui/confetti`, `ui/level-up` (tone down for kid calm) |

Browse all 244: [`docs/CATALOG.md`](./docs/CATALOG.md) or `list.mjs` with no args.

## Workflow

1. **Search** catalog (`list.mjs` or [`docs/CATALOG.md`](./docs/CATALOG.md)).
2. **Render** candidates; look at contact sheets / GIFs under `runtime/records/` (gitignored locally if created).
3. **Integrate**
   - PWA: prefer extending `app/src/ui/fx/PetArenaPixelCanvas.tsx`, or import patterns from `runtime/src/core` + one effect — keep attribution.
   - Hub: port timing/palette into LVGL gem/pedestal patterns — do not run JS on device.
4. **Refine** ≥3 look→fix rounds before calling graphic work done.
5. **Verify** PWA vitest / visual; hub → `hub-sim-e2e` (`hub-collection` when Collection juice changes).

## Importing from the vendored runtime (PWA experiments)

```js
// From a script cwd that can resolve the skill runtime, or copy core into app/src/ui/fx/pixelfx/
import { createFrame, clearFrame, createFx, composite } from "./runtime/src/core/index.js";
```

Prefer **ports** into `PetArenaPixelCanvas` for production (smaller, KidTheme-locked) over bundling the whole library into the PWA.

## Do / Don't

**Do**

- Hard ramps (KidTheme sunshine / mint / cyan / coral)
- Additive light via `lighter` composite on canvas
- Short punchy bursts + quiet ambient loop
- Respect reduced motion
- Read [`docs/AUTHORING.md`](./docs/AUTHORING.md) before inventing a new effect

**Don't**

- Purple neon AI defaults
- Full-screen LVGL particle canvases
- Nest Egg / printable capsule revival disguised as VFX
- Blocking NFC / quest complete on effect downloads
- Vendoring `docs/readme/` image dumps into the monorepo

## Layout of this skill

| Path | Role |
| :--- | :--- |
| `SKILL.md` | Hero-Forge entrypoint (this file) |
| `UPSTREAM_SKILL.md` | Unmodified upstream Claude skill |
| `UPSTREAM.json` | Pinned commit / version |
| `docs/CATALOG.md` | All effect ids + descriptions |
| `docs/AUTHORING.md` | Draft→render→look→refine craft |
| `runtime/src/` | Core + 244 effect modules |
| `runtime/tools/` | `list.mjs`, `render.mjs`, … |
| `LICENSE` / `runtime/LICENSE` | MIT |
| `NOTICE.upstream.md` | Upstream notice |

## Refresh from upstream

```bash
scripts/agent/sync-pixelfx-skill.sh
# or: scripts/agent/ensure-pixelfx.sh --refresh
```

## Related

- Design override: `design-system/tappy-heroes-pet-arena/pages/pet-arena.md`
- Skill: `ui-ux-pro-max` · `hub-sim-e2e` · `evo-pipeline`
- Upstream: https://github.com/patch-gg/pixelfx
