# Legacy hero assets retirement

| Field | Value |
| :--- | :--- |
| **Status** | Done (2026-10-13); gameplay canon updated 2026-11-11 |
| **Canon** | [`pet-companion-gameplay.md`](./pet-companion-gameplay.md) · optional plates [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) |

## Decision

Stock standby buddy = **Ignis / dragon stage1 only** when no pet synced. Parents never pick a creature pack at Add Child. **Pet Companion** owns the kid reward + Hub Collection. Optional Muse adventure art is a celebration side path only. Nest Egg/Box printable fantasy is **retired**.

## Removed

- Unicorn (Lumen) + Kitsune (Ember) LVGL packs, source PNGs, PWA `/heroes/*`, art-masters
- Dragon stage2–5 morph (hub LVGL + media + PWA)
- Fire celebration archives (`quest-complete-fire`, `dragon-fire-legacy`)
- Unused buddy idle/sleep VFX backlog frames
- `generate_unicorn_assets.py` / `generate_kitsune_assets.py`
- Nest Egg/Box LVGL pack (`capsule_assets`, `media/capsules/`, art-masters)
- Printable STL/GLB (`media/printables/`, `app/public/printables/`)
- Reveal / `vfx/3d_gameplay` backlog + capsule converters

## Kept

| Asset | Why |
| :--- | :--- |
| `img_hero_dragon_stage1` + static | Standby buddy + overlay fallback |
| Splash / loading / brand / Messy Monster | Non-creature UI |

## Legacy slug migration

PWA + hub map `unicorn` / `kitsune` / `phoenix` / `griffin` → `dragon` so old household snapshots still show a buddy.
