---
name: ui-ux-pro-max
description: UI/UX design intelligence vendored from nextlevelbuilder/ui-ux-pro-max-skill. Use for PWA/parent chrome, Pet Arena, landing, typography, color, motion, accessibility, icons, charts, stack guidance, and design-system generation. Searchable local data: 80 styles, 192 product palettes, 74 font pairings, 120 UX guidelines, icons, GSAP presets, charts, 22 stacks. Prefer this over inventing a new look when improving graphic quality.
license: MIT (vendored from nextlevelbuilder/ui-ux-pro-max-skill)
---

# UI/UX Pro Max (Hero-Forge)

Vendored from [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) (MIT).  
Pin: [`UPSTREAM.json`](./UPSTREAM.json) · Full upstream body: [`UPSTREAM_SKILL.md`](./UPSTREAM_SKILL.md)

**This wrapper is the entrypoint.** Paths below are relative to this skill directory (not Claude plugin roots).

## When to apply

- Designing / redesigning PWA screens (`app/src/ui/**`), Pet Arena, More/Home chrome
- Choosing style, palette, type, motion, icons, charts, or accessibility for any **visual** change
- Creating or updating `design-system/**` MASTER / page overrides
- Graphic-quality passes on hub **copy/chrome tokens** that must stay brand-aligned with the phone

**Pair with** `pixelfx` when the work is VFX / particles / stage juice (Pet Arena canvas, Collection bursts).  
**Pair with** `hub-sim-e2e` when hub LVGL scenes change.

Skip for pure MQTT/domain/firmware logic with no glass or PWA UI change.

## Hero-Forge product constraints (always)

| Surface | Direction |
| :--- | :--- |
| Parent PWA chrome | Cream / forge calm-command — not kid spectacle |
| Pet Arena + Hub Collection | **KidTheme twilight** (`#0D1322` / `#FBBF24` / `#34D399` / `#38BDF8`) + claymorphic chrome |
| Hub LVGL | RGB565, few objects, opacity/zoom anims — no WebGL |
| Anti-patterns | Emoji-as-icons, purple AI gradients, warm-cream+terracotta default, Nest Egg revival |

Existing override: `design-system/tappy-heroes-pet-arena/` (read `pages/pet-arena.md` first).

## Rule categories by priority

Follow 1→10; use `--domain` for detail. Full text: [`references/quick-reference.md`](./references/quick-reference.md). Pre-delivery: [`references/pro-rules.md`](./references/pro-rules.md).

| Priority | Category | Domain | Must have | Avoid |
| :--- | :--- | :--- | :--- | :--- |
| 1 | Accessibility | `ux` | Contrast 4.5:1, alt, keyboard, aria | Removing focus rings |
| 2 | Touch & Interaction | `ux` | 44×44px targets, 8px+ gap, loading feedback | Hover-only, 0ms state changes |
| 3 | Performance | `ux` | Modern images, lazy load, reserve space | Layout thrash / CLS |
| 4 | Style Selection | `style`, `product` | Match product, SVG icons | Emoji icons, mixed metaphors |
| 5 | Layout & Responsive | `ux` | Mobile-first, viewport meta | Horizontal scroll |
| 6 | Typography & Color | `typography`, `color` | 16px base, 1.5 lh, semantic tokens | Body &lt;12px, gray-on-gray |
| 7 | Animation | `ux`, `gsap` | Meaningful motion, reduced-motion | Animate width/height blindly |
| 8 | Forms & Feedback | `ux` | Visible labels, inline errors | Placeholder-only labels |
| 9 | Navigation | `ux` | Predictable back, ≤5 bottom tabs | Broken deep links |
| 10 | Charts & Data | `chart` | Legends, tooltips, non-color-only | Color-only meaning |

## Search tool (required)

All scripts and CSV/JSON data live **in this skill directory**. Always use skill-local paths:

```bash
SKILL_ROOT=".agents/skills/ui-ux-pro-max"
python3 "$SKILL_ROOT/scripts/search.py" "<query>" --domain <domain>
# Design system (persist into repo root design-system/):
python3 "$SKILL_ROOT/scripts/search.py" "<product keywords>" --design-system \
  -p "Tappy Heroes …" --persist --output-dir .
# Optional dials:
python3 "$SKILL_ROOT/scripts/search.py" "…" --design-system --variance 5 --motion 7 --density 4 \
  -p "Tappy Heroes Pet Arena" --persist --output-dir .
# Validate catalog integrity:
python3 "$SKILL_ROOT/scripts/validate_data.py"
```

**Domains:** `product` · `style` · `color` · `typography` · `ux` · `gsap` · `stack` · `icons` · `chart` · …

**Stacks for this monorepo:** prefer `--stack react` or `html-tailwind` for the PWA.

### Query contract

1. **New page / system-wide direction** → `--design-system`.
2. **Targeted concern** → one explicit `--domain`.
3. **Known stack** → `--stack`; add a separate domain search only for a distinct concern.

Build each query around **one dominant intent**, 2–5 meaningful terms, and one constraint (product / platform / interaction). Retry once narrower if empty/off-topic. Do not persist unverified output. Never overwrite an existing MASTER without explicit `--force` + user ask.

## Workflow

1. Analyze surface (parent vs kid Arena vs hub glass).
2. Run `--design-system` **or** targeted `--domain` / `--stack` searches.
3. Apply to code; keep KidTheme twilight for Arena/Collection.
4. Pre-delivery: contrast 4.5:1, 44px targets, `prefers-reduced-motion`, no emoji icons, visible focus.
5. If Pet Arena / Collection VFX needed → load **`pixelfx`** next.

## Layout of this skill

| Path | Role |
| :--- | :--- |
| `SKILL.md` | Hero-Forge entrypoint (this file) |
| `UPSTREAM_SKILL.md` | Unmodified upstream skill body |
| `UPSTREAM.json` | Pinned commit + vendor manifest |
| `scripts/search.py` | Search + design-system generator |
| `scripts/*.py` | Core / contracts / validate |
| `data/*.csv` + `data/*.json` | Full searchable catalog (incl. fonts + phosphor upstream) |
| `data/stacks/` | Per-stack implementation tips |
| `templates/` | Upstream skill/platform templates |
| `references/` | Quick-reference + pro-rules |
| `LICENSE` | Upstream MIT |

## Refresh from upstream

```bash
scripts/agent/sync-ui-ux-pro-max-skill.sh
# optional: SYNC_UI_UX_REF=<git-sha-or-tag> scripts/agent/sync-ui-ux-pro-max-skill.sh
```

Preserves this Hero-Forge `SKILL.md` wrapper; refreshes data/scripts/templates/references/`UPSTREAM_*`.

## Related

- Skill: `pixelfx` · `hub-sim-e2e` · `design-taste-frontend`
- Design override: `design-system/tappy-heroes-pet-arena/`
- Upstream: https://github.com/nextlevelbuilder/ui-ux-pro-max-skill
