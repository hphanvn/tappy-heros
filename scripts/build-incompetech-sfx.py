#!/usr/bin/env python3
"""
Build Kevin MacLeod (incompetech.com) stinger SFX for PWA + hub.

Downloads CC BY 4.0 royalty-free MP3s, trims cue windows, writes:
  media/sounds/incompetech/sfx/*.ogg
  app/public/sounds/incompetech/*.ogg (+ manifest.json)
  hub/include/assets/incompetech_sfx.h
  hub/src/assets/incompetech_sfx_bank.c

Deps: curl/ffmpeg/python3
"""

from __future__ import annotations

import json
import struct
import subprocess
import urllib.parse
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "media" / "sounds" / "incompetech" / "raw"
SFX = ROOT / "media" / "sounds" / "incompetech" / "sfx"
PUB = ROOT / "app" / "public" / "sounds" / "incompetech"
HUB_H = ROOT / "hub" / "include" / "assets" / "incompetech_sfx.h"
HUB_C = ROOT / "hub" / "src" / "assets" / "incompetech_sfx_bank.c"
MANIFEST = ROOT / "media" / "sounds" / "incompetech" / "manifest.json"

BASE = "https://incompetech.com/music/royalty-free/mp3-royaltyfree"

# cue -> (source_mp3, start_sec, duration_sec)
CUE_MAP: dict[str, tuple[str, float, float]] = {
    "skill_special": ("Discovery Hit.mp3", 0.0, 2.2),
    "skill_basic": ("Light Sting.mp3", 0.0, 1.6),
    "dance_tune": ("Disco Sting.mp3", 0.0, 2.0),
    "sing_melody": ("Flutey Sting.mp3", 0.4, 2.4),
    "stage_applause": ("The Curtain Rises.mp3", 0.0, 2.5),
    "backflip_whoosh": ("Loping Sting.mp3", 0.0, 1.8),
    "clap_rhythm": ("Danse Macabre - Big Hit 2.mp3", 0.0, 1.5),
    "high_five": ("Der Kleber Sting.mp3", 0.0, 1.4),
    "egg_knock": ("Loping Sting.mp3", 0.05, 0.7),
    "snack_chomp": ("Morocco Sting.mp3", 0.0, 1.3),
    "locked_hint": ("Mystery Sting.mp3", 0.0, 1.5),
    "bark_happy": ("There It Is.mp3", 0.15, 1.2),
    "hoot_star": ("Greta Sting.mp3", 0.0, 1.6),
    "bear_drum": ("NewsSting.mp3", 0.0, 1.4),
    "kitty_purr": ("Piano Between.mp3", 0.2, 1.8),
    "dragon_spark": ("Hero Theme.mp3", 0.0, 1.8),
    "pet_purr": ("Cool Intro.mp3", 0.3, 1.8),
    "quest_success": ("Heroic Reception.mp3", 0.0, 2.2),
    "welcome": ("Cool Intro.mp3", 0.0, 2.0),
    "quest_alert": ("Light Sting.mp3", 0.0, 1.5),
    "tap_feedback": ("Danse Macabre - Big Hit 2.mp3", 0.0, 0.45),
    "level_up": ("Discovery Hit.mp3", 0.0, 2.0),
    "hero_tag_scan": ("Der Kleber Sting.mp3", 0.0, 1.0),
    "cooldown_reject": ("Mystery Sting.mp3", 0.2, 1.2),
}

# Hub AudioCue musical beds (spoken cheer/encourage stay TTS).
# Values: source pet/ui cue id + max seconds kept in flash (keeps bank lean).
HUB_CUES: dict[str, tuple[str, float]] = {
    "chore_success": ("quest_success", 0.95),
    "level_up": ("level_up", 0.90),
    "cooldown_reject": ("cooldown_reject", 0.70),
    "hero_tag_scan": ("hero_tag_scan", 0.65),
    "welcome": ("welcome", 0.90),
    "tap_feedback": ("tap_feedback", 0.35),
    "quest_complete": ("quest_success", 0.95),
    "quest_pre_start": ("quest_alert", 0.75),
}

HUB_SAMPLE_RATE = 16000


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True)


def download_sources() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    needed = sorted({src for src, _, _ in CUE_MAP.values()})
    for name in needed:
        dest = RAW / name
        if dest.exists() and dest.stat().st_size > 10_000:
            continue
        url = f"{BASE}/{urllib.parse.quote(name)}"
        print(f"GET {name}")
        run(["curl", "-fsSL", "--retry", "4", "--retry-delay", "1", url, "-o", str(dest)])


def build_ogg(cue: str, src: str, start: float, dur: float) -> dict:
    SFX.mkdir(parents=True, exist_ok=True)
    PUB.mkdir(parents=True, exist_ok=True)
    src_path = RAW / src
    out_name = f"{cue}.ogg"
    out_path = SFX / out_name
    fade_out_start = max(0.05, dur - 0.12)
    run(
        [
            "ffmpeg",
            "-y",
            "-ss",
            str(start),
            "-t",
            str(dur),
            "-i",
            str(src_path),
            "-af",
            f"afade=t=in:st=0:d=0.02,afade=t=out:st={fade_out_start}:d=0.12,"
            "loudnorm=I=-16:TP=-1.5:LRA=11",
            "-ac",
            "1",
            "-ar",
            "44100",
            "-c:a",
            "libvorbis",
            "-q:a",
            "3",
            str(out_path),
        ]
    )
    pub_path = PUB / out_name
    pub_path.write_bytes(out_path.read_bytes())
    return {
        "cue": cue,
        "file": out_name,
        "sourceTitle": src.replace(".mp3", ""),
        "sourceFile": src,
        "startSec": start,
        "durationSec": dur,
        "composer": "Kevin MacLeod",
        "url": "https://incompetech.com/",
        "license": "CC BY 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
        "bytes": out_path.stat().st_size,
    }


def pcm_from_ogg(cue: str, max_sec: float) -> tuple[list[int], Path]:
    ogg = SFX / f"{cue}.ogg"
    wav = SFX / f"{cue}.hub.wav"
    run(
        [
            "ffmpeg",
            "-y",
            "-t",
            str(max_sec),
            "-i",
            str(ogg),
            "-af",
            f"afade=t=out:st={max(0.05, max_sec - 0.08)}:d=0.08",
            "-ac",
            "1",
            "-ar",
            str(HUB_SAMPLE_RATE),
            "-c:a",
            "pcm_s16le",
            str(wav),
        ]
    )
    with wave.open(str(wav), "rb") as w:
        assert w.getnchannels() == 1
        assert w.getsampwidth() == 2
        frames = w.readframes(w.getnframes())
    samples = list(struct.unpack("<" + "h" * (len(frames) // 2), frames))
    return samples, wav


def emit_hub_bank(pcm_by_hub_cue: dict[str, list[int]]) -> None:
    HUB_H.parent.mkdir(parents=True, exist_ok=True)
    HUB_C.parent.mkdir(parents=True, exist_ok=True)

    h_lines = [
        "// =============================================================================",
        "// Tappy Heroes — Incompetech (Kevin MacLeod) UI stinger PCM bank",
        "// Auto-generated by scripts/build-incompetech-sfx.py — do not edit by hand.",
        "// License: CC BY 4.0 — see docs/licenses/INCOMPETECH.md",
        "// =============================================================================",
        "#pragma once",
        "",
        "#include <stddef.h>",
        "#include <stdint.h>",
        "",
        "#ifdef __cplusplus",
        'extern "C" {',
        "#endif",
        "",
        "typedef struct {",
        "    const int16_t* pcm;",
        "    size_t sampleCount;",
        "    const char* cueId;",
        "    const char* sourceTitle;",
        "} IncompetechSfx;",
        "",
        f"#define kIncompetechSfxSampleRate {HUB_SAMPLE_RATE}",
        f"#define kIncompetechSfxCount {len(pcm_by_hub_cue)}",
        "",
    ]
    for cue in pcm_by_hub_cue:
        safe = cue
        h_lines.append(f"extern const int16_t incompetech_{safe}_pcm[];")
        h_lines.append(f"extern const size_t incompetech_{safe}_pcm_len;")
    h_lines += [
        "",
        "extern const IncompetechSfx kIncompetechSfx[kIncompetechSfxCount];",
        "",
        "static inline const IncompetechSfx* incompetechSfxFind(const char* cueId) {",
        "    if (!cueId) return 0;",
        "    for (size_t i = 0; i < kIncompetechSfxCount; ++i) {",
        "        const char* a = kIncompetechSfx[i].cueId;",
        "        const char* b = cueId;",
        "        while (*a && *b && *a == *b) { ++a; ++b; }",
        "        if (*a == 0 && *b == 0) return &kIncompetechSfx[i];",
        "    }",
        "    return 0;",
        "}",
        "",
        "#ifdef __cplusplus",
        "}",
        "#endif",
        "",
    ]
    HUB_H.write_text("\n".join(h_lines))

    c_lines = [
        "// Auto-generated by scripts/build-incompetech-sfx.py — do not edit by hand.",
        '#include "assets/incompetech_sfx.h"',
        "",
    ]
    for cue, samples in pcm_by_hub_cue.items():
        c_lines.append(f"const size_t incompetech_{cue}_pcm_len = {len(samples)};")
        c_lines.append(f"const int16_t incompetech_{cue}_pcm[] = {{")
        row: list[str] = []
        for i, s in enumerate(samples):
            row.append(str(s))
            if len(row) >= 16:
                c_lines.append("  " + ", ".join(row) + ",")
                row = []
        if row:
            c_lines.append("  " + ", ".join(row) + ",")
        c_lines.append("};")
        c_lines.append("")

    c_lines.append("const IncompetechSfx kIncompetechSfx[kIncompetechSfxCount] = {")
    for hub_cue, (pet_cue, _max_sec) in HUB_CUES.items():
        title = CUE_MAP[pet_cue][0].replace(".mp3", "")
        c_lines.append(
            f'    {{ incompetech_{hub_cue}_pcm, incompetech_{hub_cue}_pcm_len, '
            f'"{hub_cue}", "{title}" }},'
        )
    c_lines.append("};")
    c_lines.append("")
    HUB_C.write_text("\n".join(c_lines))


def main() -> None:
    download_sources()
    manifest = []
    for cue, (src, start, dur) in CUE_MAP.items():
        print(f"OGG {cue}")
        manifest.append(build_ogg(cue, src, start, dur))

    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n")
    (PUB / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

    pcm_by_hub: dict[str, list[int]] = {}
    for hub_cue, (pet_cue, max_sec) in HUB_CUES.items():
        print(f"HUB PCM {hub_cue} <- {pet_cue} ({max_sec}s)")
        samples, _ = pcm_from_ogg(pet_cue, max_sec)
        pcm_by_hub[hub_cue] = samples
    emit_hub_bank(pcm_by_hub)

    total_ogg = sum(p.stat().st_size for p in PUB.glob("*.ogg"))
    print(f"Done. PWA OGG total={total_ogg} bytes; hub bank={HUB_C}")


if __name__ == "__main__":
    main()
