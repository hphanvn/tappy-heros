# Media (source art)

Not compiled into firmware directly. Scripts under `scripts/` convert these into
`hub/src/assets/*.c` LVGL blobs.

| Path | Purpose |
| :--- | :--- |
| `characters/dragon/` | Stock standby buddy (Ignis) for `generate_dragon_assets.py` |
| `art-masters/dragon/` | Uncropped stage1 master (not flashed directly) |
| `art-masters/brand/` | Brand icon mark master |
| `brand/` | SoftAP / PWA icon ship sizes |
| `hub-graphics/` | Splash / loading source images |
| `archive/` | Notes on retired packs (files deleted — see README there) |

**Retired (deleted):** unicorn / kitsune hero packs, dragon stage morph 2–5, fire celebration VFX,
Nest Egg/Box capsule pack + printables, `vfx/3d_gameplay/` backlog, reveal sequences.

**Live kid reward:** Pet Companion ([`docs/tech-design/pet-companion-gameplay.md`](../docs/tech-design/pet-companion-gameplay.md)).
Optional Muse plates are a celebration side path — not Hub Collection.
