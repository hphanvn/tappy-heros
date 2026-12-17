# Brand system (Package A)

## 1A Primary (live) — molten-stone emblem

Wired to SoftAP logo slot, PWA install icons, and favicon.

| Path | Role |
| :--- | :--- |
| `media/art-masters/brand/icon-mark-1024.png` | Midjourney master (1024²) |
| `media/brand/icon-mark.png` | 512² ship master |
| `media/brand/softap-160.png` | Hub SoftAP LVGL source (144² content) |
| `media/brand/softap-tile-160.png` | Full 160² tile preview |
| `app/public/icons/icon-192x192.png` | PWA |
| `app/public/icons/icon-512x512.png` | PWA |
| `app/public/icons/icon-512x512-maskable.png` | Maskable (80% safe) |
| `app/public/apple-touch-icon.png` | 180² |
| `app/public/favicon.ico` | 16 / 32 / 48 |
| `hub/src/assets/brand_icon.c` | `img_tappy_heroes_brand_icon` |

## 1A Variant — elemental trio (alt mark)

Fire / magma golems + ice golem. **Stored; not wired** to SoftAP/PWA yet.

| Path | Role |
| :--- | :--- |
| `media/art-masters/brand/icon-mark-variant-trio-1024.png` | Midjourney master (1024²) |
| `media/brand/icon-mark-variant-trio.png` | 512² keyed ship |
| `media/brand/icon-mark-variant-trio-full.png` | 512² full frame |
| `media/brand/icon-mark-variant-trio-160.png` | 160² |
| `media/brand/icon-mark-variant-trio-192.png` | 192² |
| `media/brand/icon-mark-variant-trio-softap-preview.png` | Night SoftAP mock |

## 1B — Horizontal wordmark

Stacked “TAPPY / HEROES” in cracked stone (wide lockup). Brand / marketing — **not flashed**.

| Path | Role |
| :--- | :--- |
| `media/art-masters/brand/wordmark-horizontal-1b.png` | Midjourney master (1456×816) |
| `media/brand/wordmark-horizontal-1b.png` | Cropped + black keyed |
| `media/brand/wordmark-horizontal-1b-full.png` | Full frame on black |
| `media/brand/wordmark-horizontal-1b-1024.png` | Width 1024 |
| `media/brand/wordmark-horizontal-1b-640.png` | Width 640 |
| `media/brand/wordmark-horizontal-1b-320.png` | Width 320 |
| `media/brand/wordmark-horizontal-1b-preview.png` | Night 480×200 mock |

## 1C — Stacked logo (crest + wordmark)

Crest/gem over “TAPPY / HEROES” on stone base (portrait lockup). Brand / marketing / packaging — **not flashed**.

| Path | Role |
| :--- | :--- |
| `media/art-masters/brand/wordmark-stacked-1c.png` | Midjourney master (928×1232) |
| `media/brand/wordmark-stacked-1c.png` | Cropped + black keyed |
| `media/brand/wordmark-stacked-1c-full.png` | Full frame on black |
| `media/brand/wordmark-stacked-1c-1024h.png` | Height 1024 |
| `media/brand/wordmark-stacked-1c-640h.png` | Height 640 |
| `media/brand/wordmark-stacked-1c-320h.png` | Height 320 |
| `media/brand/wordmark-stacked-1c-480w.png` | Width 480 (hub-friendly) |
| `media/brand/wordmark-stacked-1c-preview.png` | Night 320×360 mock |

## 2 — Household board (hub idle / Loading)

**Live:** starry twilight landscape with hearth caves (3:2 → 480×320). Calm center sky for the floating clock + kid ribbons; warm cave glows in the lower corners. UI chrome is drawn by `LoadingScene.h`.

| Path | Role |
| :--- | :--- |
| `media/hub-graphics/tappy-heroes-household-board.png` | Household-board master (1344×896) — **live** |
| `media/hub-graphics/tappy-heroes-loading-screen.png` | Generator source (same art; keeps legacy path) |
| `media/hub-graphics/loading_preview_480x320.png` | Hub panel preview |
| `media/hub-graphics/household_board_preview_480x320.png` | Preview with soft UI scrim zones |
| `hub/src/assets/loading_screen.c` | `img_tappy_heroes_loading` (live) |
| `media/art-masters/brand/loading-molten-core-landscape.png` | Retired molten emblem master |
| `media/art-masters/brand/loading-molten-core-portrait.png` | Earlier portrait variant |

```bash
python3 scripts/generate_loading_asset.py
```

## 5A / 5B — Messy Monster poses

Stored under `media/boss/messy-monster/poses/` (does not replace live hub/PWA identity).

- **5A** — hurt / mischief wink  
- **5B** — defeated celebration (thumbs-up + confetti)

```bash
python3 scripts/process_messy_monster_pose_5a.py
python3 scripts/process_messy_monster_pose_5b.py
```

## Regenerate brand icons / wordmarks

```bash
python3 scripts/generate_brand_icon_assets.py
```
