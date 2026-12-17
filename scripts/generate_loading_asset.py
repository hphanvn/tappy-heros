"""
Generate LVGL v8 C image asset for the hub household board (Idle / Loading).

Source: media/hub-graphics/tappy-heroes-loading-screen.png
  (alias of tappy-heroes-household-board.png — starry twilight + hearth caves)
  Preferred: landscape-native ~3:2 (e.g. 1344×896) matching the 480×320 panel.
  Portrait masters are still supported (auto-crop + letterbox).

UI overlay (clock / kid ribbons / prompt) is drawn by LoadingScene.h on top.
Keep the center sky calm; warm cave glows may sit in the lower corners.

Output: hub/src/assets/loading_screen.c (480×320 TRUE_COLOR_ALPHA RGB565+A)
"""

from __future__ import annotations

import os

from PIL import Image

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_PATH = os.path.join(PROJECT_ROOT, "media", "hub-graphics", "tappy-heroes-loading-screen.png")
OUT_C_PATH = os.path.join(PROJECT_ROOT, "hub", "src", "assets", "loading_screen.c")
PREVIEW_PATH = os.path.join(PROJECT_ROOT, "media", "hub-graphics", "loading_preview_480x320.png")

TW, TH = 480, 320
# LoadingScene prompt pill sits at bottom mid (~36 px + margin)
BOTTOM_CLEAR_PX = 56
SIDE_PAD_PX = 16
TOP_PAD_PX = 8
BLACK_LUMA = 18
# Treat near-3:2 sources as landscape-native panel fills
LANDSCAPE_AR = TW / TH  # 1.5
LANDSCAPE_AR_TOL = 0.08


def content_bbox(im: Image.Image) -> tuple[int, int, int, int]:
    rgba = im.convert("RGBA")
    w, h = rgba.size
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
    pad = 12
    return (
        max(0, min_x - pad),
        max(0, min_y - pad),
        min(w, max_x + 1 + pad),
        min(h, max_y + 1 + pad),
    )


def compose_landscape_native(src: Image.Image) -> Image.Image:
    """Resize landscape master to panel; bias content slightly up for status pill."""
    print(f"Landscape-native path ({src.size[0]}×{src.size[1]} → {TW}×{TH})")
    # Full-bleed resize — art already has dark margins for UI
    base = src.convert("RGBA").resize((TW, TH), Image.Resampling.LANCZOS)
    # Soften lower band: ensure bottom clear stays near-black so status reads
    # (no crop — landscape masters are authored with calm lower third)
    return base


def compose_portrait_letterbox(src: Image.Image) -> Image.Image:
    box = content_bbox(src)
    logo = src.crop(box).convert("RGBA")
    print(f"Portrait letterbox bbox: {box} → {logo.size[0]}×{logo.size[1]}")

    max_w = TW - 2 * SIDE_PAD_PX
    max_h = TH - TOP_PAD_PX - BOTTOM_CLEAR_PX
    scale = min(max_w / logo.width, max_h / logo.height) * 0.92
    nw = max(1, int(round(logo.width * scale)))
    nh = max(1, int(round(logo.height * scale)))
    logo = logo.resize((nw, nh), Image.Resampling.LANCZOS)
    print(f"Scaled loading emblem to: {nw}×{nh}")

    canvas = Image.new("RGBA", (TW, TH), (0, 0, 0, 255))
    usable_h = TH - BOTTOM_CLEAR_PX
    x = (TW - nw) // 2
    y = TOP_PAD_PX + max(0, (usable_h - TOP_PAD_PX - nh) // 2)
    canvas.paste(logo, (x, y), logo)
    return canvas


def compose_loading(src: Image.Image) -> Image.Image:
    ar = src.width / max(1, src.height)
    if abs(ar - LANDSCAPE_AR) <= LANDSCAPE_AR_TOL:
        return compose_landscape_native(src)
    return compose_portrait_letterbox(src)


def write_lvgl_c(img: Image.Image, path: str) -> None:
    tw, th = img.size
    pixels = list(img.convert("RGBA").getdata())
    with open(path, "w", encoding="utf-8") as f:
        f.write('#include "assets/dragon_assets.h"\n\n')
        f.write("#if LV_COLOR_DEPTH == 16 && LV_COLOR_16_SWAP == 0\n\n")
        f.write(
            "const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST "
            "uint8_t img_tappy_heroes_loading_map[] = {\n"
        )
        line_bytes: list[str] = []
        for r, g, b, a in pixels:
            rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            line_bytes.append(f"0x{rgb565 & 0xFF:02x},0x{(rgb565 >> 8) & 0xFF:02x},0x{a:02x}")
            if len(line_bytes) >= 8:
                f.write("  " + ",".join(line_bytes) + ",\n")
                line_bytes = []
        if line_bytes:
            f.write("  " + ",".join(line_bytes) + ",\n")
        f.write("};\n\n")
        f.write("const lv_img_dsc_t img_tappy_heroes_loading = {\n")
        f.write("  .header = {\n")
        f.write("    .cf = LV_IMG_CF_TRUE_COLOR_ALPHA,\n")
        f.write("    .always_zero = 0,\n")
        f.write("    .reserved = 0,\n")
        f.write(f"    .w = {tw},\n")
        f.write(f"    .h = {th},\n")
        f.write("  },\n")
        f.write(f"  .data_size = {tw * th} * LV_IMG_PX_SIZE_ALPHA_BYTE,\n")
        f.write("  .data = img_tappy_heroes_loading_map,\n")
        f.write("};\n\n")
        f.write("#endif\n")


def main() -> None:
    os.makedirs(os.path.dirname(OUT_C_PATH), exist_ok=True)
    src = Image.open(SRC_PATH)
    print(f"Source: {SRC_PATH} ({src.size[0]}×{src.size[1]})")
    loading = compose_loading(src)
    loading.save(PREVIEW_PATH)
    print(f"Preview: {PREVIEW_PATH}")
    print(f"Writing C file: {OUT_C_PATH}")
    write_lvgl_c(loading, OUT_C_PATH)
    print(f"Successfully created {OUT_C_PATH} ({os.path.getsize(OUT_C_PATH)} bytes)")


if __name__ == "__main__":
    main()
