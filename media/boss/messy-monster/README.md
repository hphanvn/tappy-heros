# Messy Monster — art + Midjourney prompts

One returning weekend villain. Same face every week; **episode title** in code keeps it fresh.

## Shipped assets

| Path | Role |
| --- | --- |
| `media/art-masters/boss/messy-monster/full.png` | 512² transparent master |
| `media/boss/messy-monster.png` | 256² PWA ship |
| `app/public/boss/messy-monster.png` | Served to companion (`/boss/messy-monster.png`) |
| `media/boss/messy-monster/hub-112.png` | Hub source for LVGL |
| `hub/src/assets/messy_monster.c` | LVGL `img_messy_monster` (112²) |
| `hub/include/assets/boss_assets.h` | Header |

PWA Kids strip shows the portrait + HP. Hub Standby shows a small sprite beside the boss HUD when `weekend_boss` is active.

---

## Midjourney — hero sheet (shipped)

```text
/imagine prompt: Cute chibi Messy Monster villain for a kids chore game, chubby slime-blob creature made of colorful laundry socks and crayon scribbles, big friendly goofy smile not scary, round body, tiny arms holding a messy sock, soft slime drips, playful mischief energy, 2D game character asset style, flat colors, clean crisp vector-like outlines, cel-shaded, clear silhouette, solid pure white background, UI boss design, high quality, kid-friendly ages 6-8 --niji 6 --style cute --ar 1:1 --stylize 150
```

## Optional follow-ups (`--cref` this sheet)

**Hurt (§5A) — shipped masters (not wired to live hub/PWA yet)**

| Path | Role |
| --- | --- |
| `media/art-masters/boss/messy-monster/hurt-5a-1024.png` | Midjourney master |
| `media/art-masters/boss/messy-monster/hurt-5a.png` | 512² transparent |
| `media/boss/messy-monster/poses/hurt-5a-512.png` | 512² ship |
| `media/boss/messy-monster/poses/hurt-5a-256.png` | 256² PWA-ready |
| `media/boss/messy-monster/poses/hurt-5a-112.png` | 112² hub-ready |
| `media/boss/messy-monster/poses/hurt-5a-preview.png` | Night preview |

```bash
python3 scripts/process_messy_monster_pose_5a.py
```

```text
/imagine prompt: Same cute chibi Messy Monster slime-blob as reference, wincing with comic stars and a tiny soap bubble pop, still friendly not scary, 2D game character asset, flat colors, clean crisp vector-like outlines, cel-shaded, solid white background, kid-friendly --niji 6 --style cute --ar 1:1 --stylize 120 --cref [URL]
```

**Defeated (§5B) — shipped masters (not wired to live hub/PWA yet)**

| Path | Role |
| --- | --- |
| `media/art-masters/boss/messy-monster/defeated-5b-1024.png` | Midjourney master |
| `media/art-masters/boss/messy-monster/defeated-5b.png` | 512² transparent |
| `media/boss/messy-monster/poses/defeated-5b-512.png` | 512² ship |
| `media/boss/messy-monster/poses/defeated-5b-256.png` | 256² PWA-ready |
| `media/boss/messy-monster/poses/defeated-5b-112.png` | 112² hub-ready |
| `media/boss/messy-monster/poses/defeated-5b-preview.png` | Night preview |

```bash
python3 scripts/process_messy_monster_pose_5b.py
```

```text
/imagine prompt: Cute chibi Messy Monster defeated celebration, slime-blob melting into sparkly soap bubbles and confetti, silly thumbs-up or sleepy smile, 2D game asset, flat colors, clean crisp vector outlines, cel-shaded, solid white background, kid-friendly --niji 6 --style cute --ar 1:1 --stylize 120 --cref [URL]
```

Do **not** invent a brand-new boss species every week for MVP — use episode titles + optional prop variants.
