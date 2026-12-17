#!/usr/bin/env python3
"""
Build the household-board mystery hero (silhouette + ?) for LVGL.

Kids see this on the Idle household tiles instead of the last adventure-art
plate — curiosity for who they become after finishing a quest.

Outputs:
  media/art-masters/mystery-hero/mystery-hero.png
  hub/src/assets/mystery_hero.c
  hub/include/assets/mystery_hero_assets.h
"""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parent
MASTER = ROOT / "media" / "art-masters" / "mystery-hero" / "mystery-hero.png"
SRC = ROOT / "hub" / "src" / "assets" / "mystery_hero.c"
INCLUDE = ROOT / "hub" / "include" / "assets" / "mystery_hero_assets.h"

# Match nest buddy plate size so LoadingScene zoom (96/256) frames the same.
W, H = 146, 220
VAR = "img_hero_mystery"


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
        pixels = list(im.getdata()) if hasattr(im, "getdata") else list(im.convert("RGBA").getdata())
        for r, g, b, a in pixels:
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


def draw_mystery() -> Image.Image:
    """Soft kid silhouette with a glowing ? — readable at 72×88 thumbnail zoom."""
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    # Soft slate body (kid-safe mystery, not spooky black).
    body = (71, 85, 105, 235)
    rim = (148, 163, 184, 255)
    glow = (56, 189, 248, 255)

    cx = W // 2

    # Head
    head_r = 30
    head_cy = 52
    d.ellipse(
        (cx - head_r, head_cy - head_r, cx + head_r, head_cy + head_r),
        fill=body,
        outline=rim,
        width=2,
    )

    # Neck
    d.rectangle((cx - 10, head_cy + head_r - 6, cx + 10, head_cy + head_r + 10), fill=body)

    # Torso
    torso_top = head_cy + head_r + 4
    torso_bot = 155
    shoulder_w = 48
    d.rounded_rectangle(
        (cx - shoulder_w, torso_top, cx + shoulder_w, torso_bot),
        radius=26,
        fill=body,
        outline=rim,
        width=2,
    )

    # Hips
    d.rounded_rectangle(
        (cx - 36, torso_bot - 10, cx + 36, 188),
        radius=16,
        fill=body,
        outline=rim,
        width=2,
    )

    # Legs
    d.rounded_rectangle((cx - 32, 180, cx - 10, 214), radius=9, fill=body, outline=rim, width=1)
    d.rounded_rectangle((cx + 10, 180, cx + 32, 214), radius=9, fill=body, outline=rim, width=1)

    # Arms (symmetric)
    arm_y0, arm_y1 = torso_top + 10, 145
    d.rounded_rectangle(
        (cx - shoulder_w - 14, arm_y0, cx - shoulder_w + 6, arm_y1),
        radius=9,
        fill=body,
        outline=rim,
        width=1,
    )
    d.rounded_rectangle(
        (cx + shoulder_w - 6, arm_y0, cx + shoulder_w + 14, arm_y1),
        radius=9,
        fill=body,
        outline=rim,
        width=1,
    )

    # Face plate so ? pops
    face_r = 22
    d.ellipse(
        (cx - face_r, head_cy - face_r + 1, cx + face_r, head_cy + face_r + 1),
        fill=(51, 65, 85, 255),
    )

    font = None
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ):
        if Path(path).exists():
            font = ImageFont.truetype(path, 40)
            break
    if font is None:
        font = ImageFont.load_default()

    q = "?"
    bbox = d.textbbox((0, 0), q, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    d.text((cx - tw / 2, head_cy - th / 2 - 1), q, font=font, fill=glow)

    return im


def write_header() -> None:
    INCLUDE.write_text(
        f"""// =============================================================================
// Tappy Heroes — Household mystery hero (silhouette + ?)
// Generated by scripts/generate_mystery_hero_asset.py
// =============================================================================
#pragma once

#include <lvgl.h>

#ifdef __cplusplus
extern "C" {{
#endif

LV_IMG_DECLARE({VAR});

#ifdef __cplusplus
}}
#endif
""",
        encoding="utf-8",
    )


def main() -> None:
    MASTER.parent.mkdir(parents=True, exist_ok=True)
    im = draw_mystery()
    im.save(MASTER)
    print(f"Wrote {MASTER}")
    write_header()
    print(f"Wrote {INCLUDE}")
    image_to_lvgl_c(im, VAR, SRC, "assets/mystery_hero_assets.h")
    print("Done.")


if __name__ == "__main__":
    main()
