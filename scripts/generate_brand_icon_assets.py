"""
Generate Tappy Heroes Package A brand assets (1A icon + 1B/1C wordmarks).

1A primary: media/art-masters/brand/icon-mark-1024.png (molten-stone emblem)
1A variant: media/art-masters/brand/icon-mark-variant-trio-1024.png (elemental trio)
1B wordmark: media/art-masters/brand/wordmark-horizontal-1b.png
1C stacked:  media/art-masters/brand/wordmark-stacked-1c.png

1A primary outputs (wired live):
  media/brand/icon-mark.png
  media/brand/softap-160.png / softap-tile-160.png
  app/public/icons/* , apple-touch-icon.png, favicon.ico
  hub/src/assets/brand_icon.c  → img_tappy_heroes_brand_icon

1A variant + 1B/1C outputs (ship masters; not flashed unless wired later):
  media/brand/icon-mark-variant-trio*.png
  media/brand/wordmark-horizontal-1b*.png
  media/brand/wordmark-stacked-1c*.png
"""

from __future__ import annotations

import os

from PIL import Image

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_PATH = os.path.join(PROJECT_ROOT, "media", "art-masters", "brand", "icon-mark-1024.png")
VARIANT_TRIO_PATH = os.path.join(
    PROJECT_ROOT, "media", "art-masters", "brand", "icon-mark-variant-trio-1024.png"
)
WORDMARK_1B_PATH = os.path.join(
    PROJECT_ROOT, "media", "art-masters", "brand", "wordmark-horizontal-1b.png"
)
WORDMARK_1C_PATH = os.path.join(
    PROJECT_ROOT, "media", "art-masters", "brand", "wordmark-stacked-1c.png"
)
BRAND_DIR = os.path.join(PROJECT_ROOT, "media", "brand")
PUBLIC_DIR = os.path.join(PROJECT_ROOT, "app", "public")
ICONS_DIR = os.path.join(PUBLIC_DIR, "icons")
OUT_C = os.path.join(PROJECT_ROOT, "hub", "src", "assets", "brand_icon.c")
OUT_H = os.path.join(PROJECT_ROOT, "hub", "include", "assets", "brand_assets.h")

# SoftAP logo slot is 160×160 with 8 px pad → 144 content fits cleanly
SOFTAP_PX = 144


def resize_cover_square(im: Image.Image, size: int) -> Image.Image:
    im = im.convert("RGBA")
    return im.resize((size, size), Image.Resampling.LANCZOS)


def key_near_white(im: Image.Image, thresh: int = 245) -> Image.Image:
    """Make near-white pixels transparent (for white-BG Midjourney masters)."""
    rgba = im.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r >= thresh and g >= thresh and b >= thresh:
                px[x, y] = (r, g, b, 0)
    return rgba


def key_near_black(im: Image.Image, thresh: int = 12) -> Image.Image:
    """Make near-black pixels transparent (for black-BG Midjourney masters)."""
    rgba = im.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if max(r, g, b) <= thresh:
                px[x, y] = (0, 0, 0, 0)
    return rgba


def content_bbox(im: Image.Image, luma_min: int = 12, pad: int = 16) -> tuple[int, int, int, int]:
    rgba = im.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size
    min_x, min_y, max_x, max_y = w, h, -1, -1
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 8 or max(r, g, b) <= luma_min:
                continue
            if x < min_x:
                min_x = x
            if y < min_y:
                min_y = y
            if x > max_x:
                max_x = x
            if y > max_y:
                max_y = y
    if max_x < 0:
        return (0, 0, w, h)
    return (
        max(0, min_x - pad),
        max(0, min_y - pad),
        min(w, max_x + 1 + pad),
        min(h, max_y + 1 + pad),
    )


def fit_width(im: Image.Image, width: int) -> Image.Image:
    ratio = width / im.width
    nh = max(1, int(round(im.height * ratio)))
    return im.resize((width, nh), Image.Resampling.LANCZOS)


def fit_height(im: Image.Image, height: int) -> Image.Image:
    ratio = height / im.height
    nw = max(1, int(round(im.width * ratio)))
    return im.resize((nw, height), Image.Resampling.LANCZOS)


def maskable(im: Image.Image, size: int = 512, safe: float = 0.80) -> Image.Image:
    """Pad mark into center safe zone for Android maskable icons."""
    canvas = Image.new("RGBA", (size, size), (11, 15, 25, 255))  # hub night #0B0F19
    inner = int(round(size * safe))
    mark = resize_cover_square(im, inner)
    x = (size - inner) // 2
    y = (size - inner) // 2
    canvas.paste(mark, (x, y), mark if mark.mode == "RGBA" else None)
    return canvas


def write_variant_trio() -> None:
    if not os.path.isfile(VARIANT_TRIO_PATH):
        print(f"Skip variant trio — missing {VARIANT_TRIO_PATH}")
        return
    src = Image.open(VARIANT_TRIO_PATH).convert("RGBA")
    print(f"Variant trio: {VARIANT_TRIO_PATH} ({src.size[0]}×{src.size[1]})")
    keyed = key_near_white(src)
    # Composite on white for full-bleed ship, and on night for SoftAP preview
    white_512 = Image.new("RGBA", (512, 512), (255, 255, 255, 255))
    mark = resize_cover_square(keyed, 512)
    white_512.paste(mark, (0, 0), mark)
    white_512.save(os.path.join(BRAND_DIR, "icon-mark-variant-trio.png"))
    resize_cover_square(keyed, 160).save(os.path.join(BRAND_DIR, "icon-mark-variant-trio-160.png"))
    resize_cover_square(keyed, 192).save(os.path.join(BRAND_DIR, "icon-mark-variant-trio-192.png"))
    resize_cover_square(src, 512).save(os.path.join(BRAND_DIR, "icon-mark-variant-trio-full.png"))

    soft = Image.new("RGBA", (160, 160), (11, 15, 25, 255))
    mark144 = resize_cover_square(keyed, SOFTAP_PX)
    soft.paste(mark144, ((160 - SOFTAP_PX) // 2, (160 - SOFTAP_PX) // 2), mark144)
    soft.save(os.path.join(BRAND_DIR, "icon-mark-variant-trio-softap-preview.png"))
    print("Variant trio ship sizes written (not wired to SoftAP/PWA).")


def write_wordmark_1b() -> None:
    if not os.path.isfile(WORDMARK_1B_PATH):
        print(f"Skip 1B wordmark — missing {WORDMARK_1B_PATH}")
        return
    src = Image.open(WORDMARK_1B_PATH).convert("RGBA")
    print(f"1B wordmark: {WORDMARK_1B_PATH} ({src.size[0]}×{src.size[1]})")
    cropped = src.crop(content_bbox(src))
    keyed = key_near_black(cropped)
    keyed.save(os.path.join(BRAND_DIR, "wordmark-horizontal-1b.png"))
    src.save(os.path.join(BRAND_DIR, "wordmark-horizontal-1b-full.png"))
    fit_width(keyed, 1024).save(os.path.join(BRAND_DIR, "wordmark-horizontal-1b-1024.png"))
    fit_width(keyed, 640).save(os.path.join(BRAND_DIR, "wordmark-horizontal-1b-640.png"))
    fit_width(keyed, 320).save(os.path.join(BRAND_DIR, "wordmark-horizontal-1b-320.png"))

    prev = fit_width(keyed, 360)
    canvas = Image.new("RGBA", (480, 200), (11, 15, 25, 255))
    canvas.paste(prev, ((480 - prev.width) // 2, (200 - prev.height) // 2), prev)
    canvas.save(os.path.join(BRAND_DIR, "wordmark-horizontal-1b-preview.png"))
    print("1B wordmark ship sizes written (brand / marketing; not flashed).")


def write_wordmark_1c() -> None:
    if not os.path.isfile(WORDMARK_1C_PATH):
        print(f"Skip 1C stacked wordmark — missing {WORDMARK_1C_PATH}")
        return
    src = Image.open(WORDMARK_1C_PATH).convert("RGBA")
    print(f"1C stacked: {WORDMARK_1C_PATH} ({src.size[0]}×{src.size[1]})")
    cropped = src.crop(content_bbox(src))
    keyed = key_near_black(cropped)
    keyed.save(os.path.join(BRAND_DIR, "wordmark-stacked-1c.png"))
    src.save(os.path.join(BRAND_DIR, "wordmark-stacked-1c-full.png"))
    fit_height(keyed, 1024).save(os.path.join(BRAND_DIR, "wordmark-stacked-1c-1024h.png"))
    fit_height(keyed, 640).save(os.path.join(BRAND_DIR, "wordmark-stacked-1c-640h.png"))
    fit_height(keyed, 320).save(os.path.join(BRAND_DIR, "wordmark-stacked-1c-320h.png"))
    fit_width(keyed, 480).save(os.path.join(BRAND_DIR, "wordmark-stacked-1c-480w.png"))

    prev = fit_height(keyed, 280)
    canvas = Image.new("RGBA", (320, 360), (11, 15, 25, 255))
    canvas.paste(prev, ((320 - prev.width) // 2, (360 - prev.height) // 2), prev)
    canvas.save(os.path.join(BRAND_DIR, "wordmark-stacked-1c-preview.png"))
    print("1C stacked wordmark ship sizes written (brand / marketing; not flashed).")


def write_lvgl_c(img: Image.Image, path: str, symbol: str, header_include: str) -> None:
    tw, th = img.size
    pixels = list(img.convert("RGBA").getdata())
    with open(path, "w", encoding="utf-8") as f:
        f.write(f'#include "{header_include}"\n\n')
        f.write("#if LV_COLOR_DEPTH == 16 && LV_COLOR_16_SWAP == 0\n\n")
        f.write(
            f"const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST "
            f"uint8_t {symbol}_map[] = {{\n"
        )
        line: list[str] = []
        for r, g, b, a in pixels:
            rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            line.append(f"0x{rgb565 & 0xFF:02x},0x{(rgb565 >> 8) & 0xFF:02x},0x{a:02x}")
            if len(line) >= 8:
                f.write("  " + ",".join(line) + ",\n")
                line = []
        if line:
            f.write("  " + ",".join(line) + ",\n")
        f.write("};\n\n")
        f.write(f"const lv_img_dsc_t {symbol} = {{\n")
        f.write("  .header = {\n")
        f.write("    .cf = LV_IMG_CF_TRUE_COLOR_ALPHA,\n")
        f.write("    .always_zero = 0,\n")
        f.write("    .reserved = 0,\n")
        f.write(f"    .w = {tw},\n")
        f.write(f"    .h = {th},\n")
        f.write("  },\n")
        f.write(f"  .data_size = {tw * th} * LV_IMG_PX_SIZE_ALPHA_BYTE,\n")
        f.write(f"  .data = {symbol}_map,\n")
        f.write("};\n\n")
        f.write("#endif\n")


def write_header(path: str) -> None:
    with open(path, "w", encoding="utf-8") as f:
        f.write(
            "// =============================================================================\n"
            "// Tappy Heroes — Brand icon mark (SoftAP / Package A 1A)\n"
            "// Generated by scripts/generate_brand_icon_assets.py\n"
            "// =============================================================================\n"
            "#pragma once\n\n"
            "#include <lvgl.h>\n\n"
            "#ifdef __cplusplus\n"
            'extern "C" {\n'
            "#endif\n\n"
            f"// SoftAP logo tile ({SOFTAP_PX}×{SOFTAP_PX})\n"
            "LV_IMG_DECLARE(img_tappy_heroes_brand_icon);\n\n"
            "#ifdef __cplusplus\n"
            "}\n"
            "#endif\n"
        )


def main() -> None:
    os.makedirs(BRAND_DIR, exist_ok=True)
    os.makedirs(ICONS_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(OUT_C), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_H), exist_ok=True)

    src = Image.open(SRC_PATH)
    print(f"Source: {SRC_PATH} ({src.size[0]}×{src.size[1]})")

    mark_512 = resize_cover_square(src, 512)
    mark_512.save(os.path.join(BRAND_DIR, "icon-mark.png"))

    softap = resize_cover_square(src, SOFTAP_PX)
    softap_path = os.path.join(BRAND_DIR, "softap-160.png")
    # Keep filename softap-160 for docs; pixel content is 144 to fit padded slot
    softap.save(softap_path)
    resize_cover_square(src, 160).save(os.path.join(BRAND_DIR, "softap-tile-160.png"))

    resize_cover_square(src, 192).save(os.path.join(ICONS_DIR, "icon-192x192.png"))
    mark_512.save(os.path.join(ICONS_DIR, "icon-512x512.png"))
    maskable(src, 512).save(os.path.join(ICONS_DIR, "icon-512x512-maskable.png"))
    resize_cover_square(src, 180).save(os.path.join(PUBLIC_DIR, "apple-touch-icon.png"))

    # favicon.ico — Pillow packs multiple sizes from one square source
    fav = resize_cover_square(src, 48)
    fav.save(
        os.path.join(PUBLIC_DIR, "favicon.ico"),
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48)],
    )

    write_header(OUT_H)
    print(f"Writing C file: {OUT_C}")
    write_lvgl_c(softap, OUT_C, "img_tappy_heroes_brand_icon", "assets/brand_assets.h")
    print(f"Wrote {OUT_C} ({os.path.getsize(OUT_C)} bytes)")

    write_variant_trio()
    write_wordmark_1b()
    write_wordmark_1c()
    print("Brand icon assets ready.")


if __name__ == "__main__":
    main()
