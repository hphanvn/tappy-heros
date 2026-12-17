"""
Process Messy Monster pose §5A (hurt / mischievous wink with soap props).

Source: media/art-masters/boss/messy-monster/hurt-5a-1024.png
Output: media/boss/messy-monster/poses/hurt-5a*.png

Does NOT replace the live hub/PWA identity (media/boss/messy-monster.png /
hub img_messy_monster) — store as optional hurt pose for weekend boss HUD.
"""

from __future__ import annotations

import os

from PIL import Image

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_PATH = os.path.join(
    PROJECT_ROOT, "media", "art-masters", "boss", "messy-monster", "hurt-5a-1024.png"
)
OUT_DIR = os.path.join(PROJECT_ROOT, "media", "boss", "messy-monster", "poses")
MASTER_512 = os.path.join(
    PROJECT_ROOT, "media", "art-masters", "boss", "messy-monster", "hurt-5a.png"
)


def key_white(im: Image.Image, thresh: int = 245) -> Image.Image:
    out = im.convert("RGBA").copy()
    px = out.load()
    w, h = out.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r >= thresh and g >= thresh and b >= thresh:
                px[x, y] = (255, 255, 255, 0)
    return out


def fit_square(im: Image.Image, size: int, pad_frac: float = 0.06) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return Image.new("RGBA", (size, size), (0, 0, 0, 0))
    content = im.crop(bbox)
    pw = int(content.width * pad_frac)
    ph = int(content.height * pad_frac)
    padded = Image.new("RGBA", (content.width + 2 * pw, content.height + 2 * ph), (0, 0, 0, 0))
    padded.paste(content, (pw, ph), content)
    side = max(padded.size)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(padded, ((side - padded.width) // 2, (side - padded.height) // 2), padded)
    return square.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    src = Image.open(SRC_PATH)
    print(f"Source: {SRC_PATH} ({src.size[0]}×{src.size[1]})")
    keyed = key_white(src)
    src.save(os.path.join(OUT_DIR, "hurt-5a-full.png"))
    keyed.save(os.path.join(OUT_DIR, "hurt-5a.png"))
    m512 = fit_square(keyed, 512)
    m512.save(os.path.join(OUT_DIR, "hurt-5a-512.png"))
    m512.save(MASTER_512)
    fit_square(keyed, 256).save(os.path.join(OUT_DIR, "hurt-5a-256.png"))
    fit_square(keyed, 112).save(os.path.join(OUT_DIR, "hurt-5a-112.png"))

    night = Image.new("RGBA", (320, 320), (11, 15, 25, 255))
    p = fit_square(keyed, 280)
    night.paste(p, ((320 - 280) // 2, (320 - 280) // 2), p)
    night.save(os.path.join(OUT_DIR, "hurt-5a-preview.png"))
    print(f"Wrote 5A hurt pose ships → {OUT_DIR}")


if __name__ == "__main__":
    main()
