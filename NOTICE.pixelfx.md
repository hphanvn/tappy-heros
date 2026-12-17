# Third-party design inspiration — PixelFX + UI/UX Pro Max

## PixelFX

Pet Arena canvas VFX (`app/src/ui/fx/PetArenaPixelCanvas.tsx`) and Hub Collection gem bursts follow craft guidance from **[patch-gg/pixelfx](https://github.com/patch-gg/pixelfx)** (MIT): hard palette ramps, additive light, short punchy bursts, secondary particle motion.

- **Agent skill (reusable):** [`.agents/skills/pixelfx/`](.agents/skills/pixelfx/) — upstream skill text, catalog, authoring docs, and an offline `runtime/` (`src/` + `tools/`) for `list.mjs` / `render.mjs`.
- **Product code:** PWA/hub effects remain lightweight original ports. Do **not** ship the JS runtime into hub firmware.
- Refresh: `scripts/agent/sync-pixelfx-skill.sh` (or `ensure-pixelfx.sh --refresh`).

## UI/UX Pro Max

UI/UX direction for claymorphic chrome and kids-product reasoning: **[nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill)** (MIT).

- **Agent skill (reusable):** [`.agents/skills/ui-ux-pro-max/`](.agents/skills/ui-ux-pro-max/) — full searchable catalog (`data/`), search scripts, templates, references.
- Refresh: `scripts/agent/sync-ui-ux-pro-max-skill.sh`.
