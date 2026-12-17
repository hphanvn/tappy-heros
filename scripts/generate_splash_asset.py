"""
Generate LVGL v8 C image asset for the hub splash screen.

Source: media/hub-graphics/tappy-heroes-splash-screen.png
Output: hub/src/assets/splash_screen.c (480×320 TRUE_COLOR_ALPHA RGB565+A)
Also writes preview PNGs under media/splash/ and media/hub-graphics/.
"""

from __future__ import annotations

import os

from PIL import Image

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_PATH = os.path.join(PROJECT_ROOT, "media", "hub-graphics", "tappy-heroes-splash-screen.png")
OUT_C_PATH = os.path.join(PROJECT_ROOT, "hub", "src", "assets", "splash_screen.c")
REC_PATH = os.path.join(PROJECT_ROOT, "media", "splash")

# WT32-SC01 Plus landscape panel
TW, TH = 480, 320
# Leave room for SplashScene status pill at bottom
BOTTOM_CLEAR_PX = 44
SIDE_PAD_PX = 12
TOP_PAD_PX = 8
# Near-black threshold for auto-cropping the portrait source
BLACK_LUMA = 18


def content_bbox(im: Image.Image) -> tuple[int, int, int, int]:
    """Return (left, top, right, bottom) exclusive box of non-black content."""
    rgba = im.convert("RGBA")
    w, h = rgba.size
    # Row/column scan — O(w*h) but no nested Python pixel loop
    pixels = rgba.getdata()
    min_x, min_y = w, h
    max_x, max_y = -1, -1
    for i, (r, g, b, a) in enumerate(pixels):
        if a < 8 or max(r, g, b) <= BLACK_LUMA:
            continue
        x = i % w
        y = i // w
        if x < min_x:
            min_x = x
        if y < min_y:
            min_y = y
        if x > max_x:
            max_x = x
        if y > max_y:
            max_y = y
    if max_x < 0:
        raise RuntimeError(f"No non-black content found in {SRC_PATH}")
    # Small padding so lava glow isn't clipped
    pad = 8
    return (
        max(0, min_x - pad),
        max(0, min_y - pad),
        min(w, max_x + 1 + pad),
        min(h, max_y + 1 + pad),
    )


def compose_splash(src: Image.Image) -> Image.Image:
    box = content_bbox(src)
    logo = src.crop(box).convert("RGBA")
    print(f"Cropped logo bbox: {box} → {logo.size[0]}×{logo.size[1]}")

    max_w = TW - 2 * SIDE_PAD_PX
    max_h = TH - TOP_PAD_PX - BOTTOM_CLEAR_PX
    scale = min(max_w / logo.width, max_h / logo.height)
    nw = max(1, int(round(logo.width * scale)))
    nh = max(1, int(round(logo.height * scale)))
    logo = logo.resize((nw, nh), Image.Resampling.LANCZOS)
    print(f"Scaled logo to: {nw}×{nh}")

    canvas = Image.new("RGBA", (TW, TH), (0, 0, 0, 255))
    # Bias slightly above geometric center so status pill doesn't crowd the banner
    usable_h = TH - BOTTOM_CLEAR_PX
    x = (TW - nw) // 2
    y = TOP_PAD_PX + max(0, (usable_h - TOP_PAD_PX - nh) // 2)
    canvas.paste(logo, (x, y), logo)
    return canvas


def write_lvgl_c(img: Image.Image, path: str) -> None:
    tw, th = img.size
    pixels = list(img.convert("RGBA").getdata())
    with open(path, "w", encoding="utf-8") as f:
        f.write('#include "assets/dragon_assets.h"\n\n')
        f.write("#if LV_COLOR_DEPTH == 16 && LV_COLOR_16_SWAP == 0\n\n")
        f.write(
            "const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST "
            "uint8_t img_tappy_heroes_splash_map[] = {\n"
        )
        line_bytes: list[str] = []
        for r, g, b, a in pixels:
            rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            b0 = rgb565 & 0xFF
            b1 = (rgb565 >> 8) & 0xFF
            line_bytes.append(f"0x{b0:02x},0x{b1:02x},0x{a:02x}")
            if len(line_bytes) >= 8:
                f.write("  " + ",".join(line_bytes) + ",\n")
                line_bytes = []
        if line_bytes:
            f.write("  " + ",".join(line_bytes) + ",\n")
        f.write("};\n\n")
        f.write("const lv_img_dsc_t img_tappy_heroes_splash = {\n")
        f.write("  .header = {\n")
        f.write("    .cf = LV_IMG_CF_TRUE_COLOR_ALPHA,\n")
        f.write("    .always_zero = 0,\n")
        f.write("    .reserved = 0,\n")
        f.write(f"    .w = {tw},\n")
        f.write(f"    .h = {th},\n")
        f.write("  },\n")
        f.write(f"  .data_size = {tw * th} * LV_IMG_PX_SIZE_ALPHA_BYTE,\n")
        f.write("  .data = img_tappy_heroes_splash_map,\n")
        f.write("};\n\n")
        f.write("#endif\n")


def main() -> None:
    os.makedirs(REC_PATH, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_C_PATH), exist_ok=True)

    src = Image.open(SRC_PATH)
    print(f"Source: {SRC_PATH} ({src.size[0]}×{src.size[1]})")
    splash = compose_splash(src)
    print(f"Splash canvas: {TW}×{TH}")

    splash.save(os.path.join(REC_PATH, "tappy-heroes-splash.png"))
    splash.save(os.path.join(PROJECT_ROOT, "media", "hub-graphics", "splash_480x320.png"))
    # Keep legacy filename used by older docs/scripts
    splash.save(os.path.join(PROJECT_ROOT, "media", "hub-graphics", "splash_440x273.png"))
    splash.save(os.path.join(PROJECT_ROOT, "media", "hub-graphics", "splash_preview_480x320.png"))

    print(f"Writing C file: {OUT_C_PATH}")
    write_lvgl_c(splash, OUT_C_PATH)
    print(f"Successfully created {OUT_C_PATH} ({os.path.getsize(OUT_C_PATH)} bytes)")


if __name__ == "__main__":
    main()
