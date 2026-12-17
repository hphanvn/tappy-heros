#!/usr/bin/env python3
"""
Build nest buddy stock art (gender × look × age) for hub LVGL + PWA.

Sources: media/art-masters/nest-buddies/nest-buddy-*.png
Outputs:
  media/characters/<slug>/hero-<slug>-stage1.png
  app/public/heroes/<slug>/stage1.png
  hub/src/assets/nest_buddy_*.c
  hub/include/assets/nest_buddy_assets.h

Env:
  NEST_BUDDY_HUB_LOOKS=all|primary|fair
    all     — every look × age on hub (largest flash)
    primary — fair all ages + other looks at primary age only (default)
    fair    — legacy fair set only (PWA still gets every look)
"""

from __future__ import annotations

import os
from pathlib import Path

from PIL import Image

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent
MASTERS = ROOT / "media" / "art-masters" / "nest-buddies"
CHAR_DIR = ROOT / "media" / "characters"
PUBLIC = ROOT / "app" / "public" / "heroes"
SRC = ROOT / "hub" / "src" / "assets"
INCLUDE = ROOT / "hub" / "include" / "assets"

# Soft sky used in older masters — edge flood-fill only (never punch holes in skin).
KEY_RGB = (232, 244, 252)  # #E8F4FC
KEY_TOLERANCE = 28
# Newer masters (and sticker plates) use solid black behind the white outline.
BLACK_TOLERANCE = 18

LOOKS = (
    "fair",
    "se_asian",
    "east_asian",
    "south_asian",
    "black",
    "latine",
    "mena",
)
AGES = ("early", "primary", "preteen")
GENDERS = ("boy", "girl")

AGE_LABEL = {"early": "3–5", "primary": "6–8", "preteen": "9–12"}
LOOK_LABEL = {
    "fair": "Fair",
    "se_asian": "Southeast Asian",
    "east_asian": "East Asian",
    "south_asian": "South Asian",
    "black": "Black",
    "latine": "Latine",
    "mena": "Middle Eastern",
}

# Stable hub IDs: fair boy 201-203, fair girl 211-213; other looks 220+.
def _buddy_id(gender: str, look: str, age: str) -> int:
    age_i = AGES.index(age)
    if look == "fair":
        return (201 if gender == "boy" else 211) + age_i
    look_i = LOOKS.index(look)  # 1..6
    gender_i = 0 if gender == "boy" else 1
    return 220 + look_i * 10 + gender_i * 3 + age_i


def _slug(gender: str, look: str, age: str) -> str:
    if look == "fair":
        return f"{gender}_{age}"
    return f"{gender}_{look}_{age}"


def _master_name(gender: str, look: str, age: str) -> str:
    if look == "fair":
        return f"nest-buddy-{gender}-{age}.png"
    return f"nest-buddy-{gender}-{look}-{age}.png"


def build_buddies() -> list[dict]:
    buddies: list[dict] = []
    for gender in GENDERS:
        theme_boy = {"early": "0x38BDF8", "primary": "0x0EA5E9", "preteen": "0x0284C7"}
        theme_girl = {"early": "0xFB7185", "primary": "0xF43F5E", "preteen": "0xE11D48"}
        glow = "0x34D399" if gender == "boy" else "0xFBBF24"
        themes = theme_boy if gender == "boy" else theme_girl
        gender_label = "Boy" if gender == "boy" else "Girl"
        tint = (
            ("bg-sky-50 ring-sky-200/80", "bg-sky-100 ring-sky-400")
            if gender == "boy"
            else ("bg-rose-50 ring-rose-200/80", "bg-rose-100 ring-rose-400")
        )
        for look in LOOKS:
            for age in AGES:
                slug = _slug(gender, look, age)
                label = (
                    f"{gender_label} · {AGE_LABEL[age]}"
                    if look == "fair"
                    else f"{gender_label} · {LOOK_LABEL[look]} · {AGE_LABEL[age]}"
                )
                buddies.append(
                    {
                        "slug": slug,
                        "master": _master_name(gender, look, age),
                        "id": _buddy_id(gender, look, age),
                        "name": f"Nest Buddy {gender_label}",
                        "title": "LITTLE HERO",
                        "theme": themes[age],
                        "glow": glow,
                        "label": label,
                        "companion": "Buddy",
                        "tint": tint[0],
                        "tintActive": tint[1],
                        "gender": gender,
                        "look": look,
                        "age": age,
                    }
                )
    return buddies


BUDDIES = build_buddies()


def _near_key(rgb: tuple[int, int, int]) -> bool:
    r, g, b = rgb
    kr, kg, kb = KEY_RGB
    return (
        abs(r - kr) <= KEY_TOLERANCE
        and abs(g - kg) <= KEY_TOLERANCE
        and abs(b - kb) <= KEY_TOLERANCE
    )


def _near_black(rgb: tuple[int, int, int]) -> bool:
    r, g, b = rgb
    return r <= BLACK_TOLERANCE and g <= BLACK_TOLERANCE and b <= BLACK_TOLERANCE


def _is_backdrop(rgb: tuple[int, int, int]) -> bool:
    return _near_key(rgb) or _near_black(rgb)


def key_to_alpha(im: Image.Image) -> Image.Image:
    """Prefer rembg cutout; fall back to edge flood-fill on solid sky/black."""
    try:
        from rembg import remove  # type: ignore

        return remove(im.convert("RGBA")).convert("RGBA")
    except Exception:
        pass

    from collections import deque

    im = im.convert("RGBA")
    pixels = im.load()
    w, h = im.size
    visited = [[False] * w for _ in range(h)]
    q: deque[tuple[int, int]] = deque()

    def try_seed(x: int, y: int) -> None:
        if visited[y][x]:
            return
        r, g, b, _a = pixels[x, y]
        if _is_backdrop((r, g, b)):
            visited[y][x] = True
            q.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while q:
        x, y = q.popleft()
        r, g, b, _a = pixels[x, y]
        pixels[x, y] = (r, g, b, 0)
        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                rr, gg, bb, _ = pixels[nx, ny]
                if _is_backdrop((rr, gg, bb)):
                    visited[ny][nx] = True
                    q.append((nx, ny))
    return im


def fit_on_canvas(im: Image.Image, tw: int, th: int) -> Image.Image:
    im = im.convert("RGBA")
    # Trim near-transparent margins so the buddy fills the nest frame.
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    scale = min(tw / im.width, th / im.height) * 0.92
    nw = max(1, int(im.width * scale))
    nh = max(1, int(im.height * scale))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    canvas.paste(resized, ((tw - nw) // 2, (th - nh) // 2), resized)
    return canvas


def image_to_lvgl_c(im: Image.Image, var_name: str, out_c: Path, header_include: str) -> None:
    w, h = im.size
    print(f"  LVGL {var_name} ({w}x{h}) -> {out_c.name}")
    with out_c.open("w", encoding="utf-8") as f:
        f.write(f'#include "{header_include}"\n\n')
        f.write("#if LV_COLOR_DEPTH == 16 && LV_COLOR_16_SWAP == 0\n\n")
        f.write(
            f"const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST uint8_t {var_name}_map[] = {{\n"
        )
        line_bytes: list[str] = []
        for r, g, b, a in im.getdata():
            rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            line_bytes.append(f"0x{rgb565 & 0xFF:02x},0x{(rgb565 >> 8) & 0xFF:02x},0x{a:02x}")
            if len(line_bytes) >= 8:
                f.write("  " + ",".join(line_bytes) + ",\n")
                line_bytes = []
        if line_bytes:
            f.write("  " + ",".join(line_bytes) + ",\n")
        f.write("};\n\n")
        f.write(f"const lv_img_dsc_t {var_name} = {{\n")
        f.write("  .header = {\n")
        f.write("    .cf = LV_IMG_CF_TRUE_COLOR_ALPHA,\n")
        f.write("    .always_zero = 0,\n")
        f.write("    .reserved = 0,\n")
        f.write(f"    .w = {w},\n")
        f.write(f"    .h = {h},\n")
        f.write("  },\n")
        f.write(f"  .data_size = {w * h} * LV_IMG_PX_SIZE_ALPHA_BYTE,\n")
        f.write(f"  .data = {var_name}_map,\n")
        f.write("};\n\n")
        f.write("#endif\n")


def write_header(var_names: list[str]) -> None:
    path = INCLUDE / "nest_buddy_assets.h"
    decls = "\n".join(f"LV_IMG_DECLARE({n});" for n in var_names)
    path.write_text(
        f"""// =============================================================================
// Tappy Heroes — Nest buddy stock art (gender × look × age)
// Generated by scripts/generate_nest_buddy_assets.py
// =============================================================================
#pragma once

#include <lvgl.h>

#ifdef __cplusplus
extern "C" {{
#endif

{decls}

#ifdef __cplusplus
}}
#endif
""",
        encoding="utf-8",
    )
    print(f"Wrote {path}")


def write_compat_dragon_header() -> None:
    """Keep splash/loading declares; map legacy dragon symbols to boy_primary."""
    path = INCLUDE / "dragon_assets.h"
    path.write_text(
        """// =============================================================================
// Tappy Heroes — Hub graphics (splash/loading + legacy dragon aliases)
// Nest buddies live in nest_buddy_assets.h; dragon stage art retired.
// =============================================================================
#pragma once

#include <lvgl.h>
#include "assets/nest_buddy_assets.h"

#ifdef __cplusplus
extern "C" {
#endif

// Legacy aliases — overlays / old snapshots still reference dragon symbols.
#define img_hero_dragon_static img_hero_boy_primary
#define img_hero_dragon_stage1 img_hero_boy_primary

// Splash Screen Logo (480 x 320 px)
LV_IMG_DECLARE(img_tappy_heroes_splash);

// Loading / Idle Screen Background (480 x 320 px)
LV_IMG_DECLARE(img_tappy_heroes_loading);

#ifdef __cplusplus
}
#endif
""",
        encoding="utf-8",
    )
    print(f"Wrote {path}")


def hub_should_embed(buddy: dict, mode: str) -> bool:
    if mode == "all":
        return True
    if mode == "fair":
        return buddy["look"] == "fair"
    # primary (default): fair all ages + every other look at primary only
    if buddy["look"] == "fair":
        return True
    return buddy["age"] == "primary"


def main() -> None:
    hub_mode = os.environ.get("NEST_BUDDY_HUB_LOOKS", "primary").strip().lower()
    if hub_mode not in ("all", "primary", "fair"):
        raise SystemExit(f"Invalid NEST_BUDDY_HUB_LOOKS={hub_mode!r}")

    SRC.mkdir(parents=True, exist_ok=True)
    INCLUDE.mkdir(parents=True, exist_ok=True)
    var_names: list[str] = []
    hub_slugs: list[str] = []

    for buddy in BUDDIES:
        slug = buddy["slug"]
        master = MASTERS / buddy["master"]
        if not master.exists():
            raise FileNotFoundError(master)

        raw = key_to_alpha(Image.open(master))
        nest = fit_on_canvas(raw, 146, 220)
        public = fit_on_canvas(raw, 512, 512)

        char_path = CHAR_DIR / slug
        char_path.mkdir(parents=True, exist_ok=True)
        stage_name = f"hero-{slug}-stage1.png"
        nest.save(char_path / stage_name)
        nest.save(char_path / f"hero-{slug}-static.png")

        pub_dir = PUBLIC / slug
        pub_dir.mkdir(parents=True, exist_ok=True)
        public.save(pub_dir / "stage1.png")

        (char_path / "hero.json").write_text(
            f"""{{
  "id": {buddy["id"]},
  "slug": "{slug}",
  "name": "{buddy["name"]}",
  "defaultTitle": "{buddy["title"]}",
  "themeColorHex": "{buddy["theme"]}",
  "badgeGlowHex": "{buddy["glow"]}",
  "standbyImage": "{stage_name}",
  "stages": ["{stage_name}"]
}}
""",
            encoding="utf-8",
        )
        (char_path / "README.md").write_text(
            f"# {buddy['label']}\n\nStock Nest buddy. Quest looks still come from Adventure Art.\n",
            encoding="utf-8",
        )

        if hub_should_embed(buddy, hub_mode):
            var = f"img_hero_{slug}"
            var_names.append(var)
            hub_slugs.append(slug)
            image_to_lvgl_c(nest, var, SRC / f"nest_buddy_{slug}.c", "assets/nest_buddy_assets.h")

    write_header(var_names)
    write_compat_dragon_header()
    write_hub_catalog(hub_slugs)

    # Drop retired dragon pixel blobs (aliases cover symbols).
    for stale in ("dragon_stage1.c", "dragon_static.c", "dragon_assets.c"):
        p = SRC / stale
        if p.exists():
            p.unlink()
            print(f"Removed {p}")

    # Remove hub .c files for buddies no longer embedded.
    keep = {f"nest_buddy_{s}.c" for s in hub_slugs}
    for p in SRC.glob("nest_buddy_*.c"):
        if p.name not in keep:
            p.unlink()
            print(f"Removed stale {p.name}")

    print(f"\nNest buddy asset generation complete (hub mode={hub_mode}, hub frames={len(hub_slugs)}).")


def write_hub_catalog(hub_slugs: list[str]) -> None:
    """Emit a tiny include list the C++ registry can stay in sync with via comments."""
    path = INCLUDE / "nest_buddy_catalog.inc"
    lines = [f'    "{s}",' for s in hub_slugs]
    path.write_text(
        "// Generated by scripts/generate_nest_buddy_assets.py — hub-embedded slugs\n"
        + "\n".join(lines)
        + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {path}")


if __name__ == "__main__":
    main()
