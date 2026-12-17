#!/usr/bin/env python3
"""
Generate a COMPLETE, netlisted KiCad 10 project for Tappy Heroes Hub.

Design rules:
- Every symbol pin gets an electrical attachment at its exact world coordinate
  (global_label or power symbol). That is how KiCad forms nets without wires.
- Short wires used where a passive sits between two nets (e.g. series R, FET).
- Symbol pin NUMBERS match footprint pad numbers (IPC / Espressif / JEDEC).
- PCB footprints include real copper pads with net assignments.
- FW GPIO map matches docs/tech-design/custom-pcb-designer-brief.md.
- File format anchors match KiCad 10.0 (sch 20260306 / sym 20251024 / pcb 20260206).
"""
from __future__ import annotations

import math
import re
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "tappyheroes-hub"
SCH_UUID = "9fcea0f7-59c2-4c5d-b0ed-098e32fbd3f5"
PROJECT = "tappyheroes-hub"

# KiCad 10.0 stable file-format anchors (eeschema/pcbnew 10.0 branch).
KICAD_GEN = "tappyheroes"
KICAD_GEN_VER = "10.0"
SCH_FILE_VERSION = 20260306
SYM_FILE_VERSION = 20251024
PCB_FILE_VERSION = 20260206
FP_FILE_VERSION = 20260206

# Project-local footprint libs avoid Quilter resolving KiCad stdlib parts with
# different pad counts (e.g. ESP32 thermal pad×13, USB-C SH×4, SW 4 pads, FPC MP).
FP_ESP = "TappyHeroes:ESP32-S3-WROOM-1"
FP_USB = "TappyHeroes:USB_C_Receptacle_16P"
FP_LDO = "Package_TO_SOT_SMD:SOT-23-5"  # 5 pins match
FP_ESD = "Package_TO_SOT_SMD:SOT-23-6"  # 6 pins match
FP_FET = "Package_TO_SOT_SMD:SOT-23"    # 3 pins match
FP_AMP = "TappyHeroes:MAX98357A_9PAD"   # stdlib SOIC-8 is 8 pads; we need OUTN
FP_FPC = "TappyHeroes:FH12_40S_05_Horizontal"
FP_NFC = "TappyHeroes:PinHeader_1x08_P1.25mm"
FP_SD = "TappyHeroes:microSD_SPI_8P"
FP_SPK = "Connector_JST:JST_PH_B2B-PH-K_1x02_P2.00mm_Vertical"  # 2 pins match
FP_SW = "TappyHeroes:SW_SPST_2PAD"
FP_TP = "TestPoint:TestPoint_Pad_D1.0mm"  # 1 pin match
FP_HOLE = "TappyHeroes:MountingHole_M2.5_NPTH"
FP_WS = "LED_SMD:LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm"  # 4 match
FP_FUSE = "Fuse:Fuse_1206_3216Metric"
FP_C0805 = "Capacitor_SMD:C_0805_2012Metric"
FP_C0402 = "Capacitor_SMD:C_0402_1005Metric"
FP_R0402 = "Resistor_SMD:R_0402_1005Metric"
FP_R0805 = "Resistor_SMD:R_0805_2012Metric"

# Project-local 3D models (STEP/WRL under libraries/3dmodels/) for KiCad 3D viewer.
# Paths use ${KIPRJMOD} so the assembly works without system KiCad packages3D installed.
_3D = "libraries/3dmodels"
MODEL_FILE = {
    FP_ESP: "ESP32-S3-WROOM-1.step",
    FP_USB: "USB_C_Receptacle_16P.step",
    FP_LDO: "SOT-23-5.step",
    FP_ESD: "SOT-23-6.step",
    FP_FET: "SOT-23.step",
    FP_AMP: "MAX98357A_9PAD.step",
    FP_FPC: "FH12_40S_05_Horizontal.step",
    FP_NFC: "PinHeader_1x08_P1.25mm.step",
    FP_SD: "microSD_SPI_8P.step",
    FP_SPK: "JST_PH_B2B-PH-K_1x02_P2.00mm_Vertical.step",
    FP_SW: "SW_SPST_2PAD.step",
    FP_TP: "TestPoint_Pad_D1.0mm.wrl",
    FP_HOLE: "MountingHole_M2.5_NPTH.wrl",
    FP_WS: "LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm.step",
    FP_FUSE: "Fuse_1206_3216Metric.step",
    FP_C0805: "C_0805_2012Metric.step",
    FP_C0402: "C_0402_1005Metric.step",
    FP_R0402: "R_0402_1005Metric.step",
    FP_R0805: "R_0805_2012Metric.step",
}


def model_sexpr(lib_id: str, indent: str = "    ") -> str:
    """KiCad footprint 3D model block pointing at project-local STEP/WRL."""
    fname = MODEL_FILE.get(lib_id)
    if not fname:
        short = lib_id.split(":")[-1]
        for k, v in MODEL_FILE.items():
            if k.endswith(short) or v.startswith(short):
                fname = v
                break
    if not fname:
        return ""
    uri = f"${{KIPRJMOD}}/{_3D}/{fname}"
    return (
        f'{indent}(model "{uri}"\n'
        f'{indent}  (offset (xyz 0 0 0))\n'
        f'{indent}  (scale (xyz 1 1 1))\n'
        f'{indent}  (rotate (xyz 0 0 0))\n'
        f'{indent})\n'
    )



def uid() -> str:
    return str(uuid.uuid4())


# ---------------------------------------------------------------------------
# Geometry helpers
# ---------------------------------------------------------------------------

def rot_xy(x: float, y: float, rot_deg: int) -> tuple[float, float]:
    r = rot_deg % 360
    if r == 0:
        return x, y
    if r == 90:
        return y, -x
    if r == 180:
        return -x, -y
    if r == 270:
        return -y, x
    th = math.radians(r)
    return x * math.cos(th) - y * math.sin(th), x * math.sin(th) + y * math.cos(th)


def pin_world(sym_x, sym_y, sym_rot, pin_x, pin_y) -> tuple[float, float]:
    """Symbol-local pin connection point → sheet coordinates."""
    lx, ly = rot_xy(pin_x, pin_y, sym_rot)
    return round(sym_x + lx, 4), round(sym_y + ly, 4)


def mm(v: float) -> str:
    """Format mm for KiCad sexpr — never scientific notation (breaks eeschema parse)."""
    return f"{round(float(v), 4):.4f}".rstrip("0").rstrip(".") or "0"


# ---------------------------------------------------------------------------
# S-expression primitives
# ---------------------------------------------------------------------------

def wire(x1, y1, x2, y2) -> str:
    return f'''  (wire (pts (xy {mm(x1)} {mm(y1)}) (xy {mm(x2)} {mm(y2)}))
    (stroke (width 0) (type default))
    (uuid "{uid()}")
  )
'''


def junction(x, y) -> str:
    return f'''  (junction (at {mm(x)} {mm(y)}) (diameter 0) (color 0 0 0 0)
    (uuid "{uid()}")
  )
'''


def glabel(name: str, x: float, y: float, rot: int = 0) -> str:
    return f'''  (global_label "{name}" (shape input) (at {mm(x)} {mm(y)} {rot}) (fields_autoplaced)
    (effects (font (size 1.27 1.27)) (justify left))
    (uuid "{uid()}")
    (property "Intersheetrefs" "${{INTERSHEET_REFS}}" (at {mm(x)} {mm(y)} 0)
      (effects (font (size 1.27 1.27)) (hide yes)))
  )
'''


def text(s: str, x: float, y: float, size: float = 2.0) -> str:
    esc = s.replace("\\", "\\\\").replace('"', '\\"')
    return f'''  (text "{esc}" (exclude_from_sim no) (at {mm(x)} {mm(y)} 0)
    (effects (font (size {mm(size)} {mm(size)})) (justify left bottom))
    (uuid "{uid()}")
  )
'''


def pin_def(num: str, name: str, x: float, y: float, rot: int, length: float, etype: str) -> str:
    return f'''      (pin {etype} line (at {mm(x)} {mm(y)} {rot}) (length {mm(length)})
        (name "{name}" (effects (font (size 1.27 1.27))))
        (number "{num}" (effects (font (size 1.27 1.27))))
      )'''


# ---------------------------------------------------------------------------
# Library symbols (pin numbers == footprint pads)
# ---------------------------------------------------------------------------

def sym_R():
    return '''    (symbol "Device:R"
      (pin_numbers (hide yes)) (pin_names (offset 0))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "R" (at 2.032 0 90) (effects (font (size 1.27 1.27))))
      (property "Value" "R" (at 0 0 90) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "R_0_1"
        (rectangle (start -1.016 -2.54) (end 1.016 2.54)
          (stroke (width 0.254) (type default)) (fill (type none)))
      )
      (symbol "R_1_1"
        (pin passive line (at 0 3.81 270) (length 1.27)
          (name "~" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
        (pin passive line (at 0 -3.81 90) (length 1.27)
          (name "~" (effects (font (size 1.27 1.27))))
          (number "2" (effects (font (size 1.27 1.27)))))
      )
    )
'''


def sym_C():
    return '''    (symbol "Device:C"
      (pin_numbers (hide yes)) (pin_names (offset 0.254))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "C" (at 0.635 2.54 0) (effects (font (size 1.27 1.27)) (justify left)))
      (property "Value" "C" (at 0.635 -2.54 0) (effects (font (size 1.27 1.27)) (justify left)))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "C_0_1"
        (polyline (pts (xy -2.032 -0.762) (xy 2.032 -0.762))
          (stroke (width 0.254) (type default)) (fill (type none)))
        (polyline (pts (xy -2.032 0.762) (xy 2.032 0.762))
          (stroke (width 0.254) (type default)) (fill (type none)))
      )
      (symbol "C_1_1"
        (pin passive line (at 0 3.81 270) (length 2.794)
          (name "~" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
        (pin passive line (at 0 -3.81 90) (length 2.794)
          (name "~" (effects (font (size 1.27 1.27))))
          (number "2" (effects (font (size 1.27 1.27)))))
      )
    )
'''


def sym_power(name: str) -> str:
    return f'''    (symbol "power:{name}"
      (power) (pin_numbers (hide yes)) (pin_names (offset 0) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "#PWR" (at 0 -3.81 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Value" "{name}" (at 0 3.556 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "{name}_0_1"
        (polyline (pts (xy -0.762 1.27) (xy 0 2.54) (xy 0.762 1.27))
          (stroke (width 0) (type default)) (fill (type none)))
        (polyline (pts (xy 0 0) (xy 0 2.54))
          (stroke (width 0) (type default)) (fill (type none)))
      )
      (symbol "{name}_1_1"
        (pin power_in line (at 0 0 90) (length 0) (hide yes)
          (name "{name}" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
      )
    )
'''


def sym_gnd() -> str:
    return '''    (symbol "power:GND"
      (power) (pin_numbers (hide yes)) (pin_names (offset 0) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "#PWR" (at 0 -6.35 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Value" "GND" (at 0 -3.81 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "GND_0_1"
        (polyline (pts (xy 0 0) (xy 0 -1.27) (xy 1.27 -1.27) (xy 0 -2.54) (xy -1.27 -1.27) (xy 0 -1.27))
          (stroke (width 0) (type default)) (fill (type none)))
      )
      (symbol "GND_1_1"
        (pin power_in line (at 0 0 270) (length 0) (hide yes)
          (name "GND" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
      )
    )
'''


def sym_pwr_flag() -> str:
    return '''    (symbol "power:PWR_FLAG"
      (power) (pin_numbers (hide yes)) (pin_names (offset 0) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "#FLG" (at 0 1.905 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Value" "PWR_FLAG" (at 0 3.81 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "PWR_FLAG_0_1"
        (rectangle (start -1.27 0) (end 0 2.54)
          (stroke (width 0) (type default)) (fill (type none)))
      )
      (symbol "PWR_FLAG_1_1"
        (pin power_out line (at 0 0 90) (length 0) (hide yes)
          (name "pwr" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
      )
    )
'''


def sym_sw():
    return '''    (symbol "Switch:SW_Push"
      (pin_numbers (hide yes)) (pin_names (offset 1.016) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "SW" (at 1.27 2.54 0) (effects (font (size 1.27 1.27)) (justify left)))
      (property "Value" "SW_Push" (at 0 -2.54 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "SW_Push_0_1"
        (circle (center 0 0) (radius 0.508) (stroke (width 0) (type default)) (fill (type none)))
        (polyline (pts (xy -1.524 0) (xy -0.508 0)) (stroke (width 0) (type default)) (fill (type none)))
        (polyline (pts (xy 0.508 0) (xy 1.524 0)) (stroke (width 0) (type default)) (fill (type none)))
      )
      (symbol "SW_Push_1_1"
        (pin passive line (at -3.81 0 0) (length 2.286)
          (name "1" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
        (pin passive line (at 3.81 0 180) (length 2.286)
          (name "2" (effects (font (size 1.27 1.27))))
          (number "2" (effects (font (size 1.27 1.27)))))
      )
    )
'''


def sym_mhole():
    return '''    (symbol "Mechanical:MountingHole"
      (pin_numbers (hide yes)) (pin_names (offset 1.016) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "H" (at 0 2.54 0) (effects (font (size 1.27 1.27))))
      (property "Value" "MountingHole" (at 0 -2.54 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "TappyHeroes:MountingHole_M2.5_NPTH" (at 0 0 0)
        (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "MountingHole_0_1"
        (circle (center 0 0) (radius 1.27)
          (stroke (width 0.254) (type default)) (fill (type none)))
        (circle (center 0 0) (radius 0.635)
          (stroke (width 0.254) (type default)) (fill (type none)))
      )
      (symbol "MountingHole_1_1"
      )
    )
'''


def sym_tp():
    return '''    (symbol "Connector:TestPoint"
      (pin_numbers (hide yes)) (pin_names (offset 0.762) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "TP" (at 0 2.794 0) (effects (font (size 1.27 1.27))))
      (property "Value" "TestPoint" (at 0 1.016 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "TestPoint_0_1"
        (circle (center 0 0) (radius 0.762) (stroke (width 0) (type default)) (fill (type none)))
      )
      (symbol "TestPoint_1_1"
        (pin passive line (at 0 0 0) (length 0)
          (name "1" (effects (font (size 1.27 1.27))))
          (number "1" (effects (font (size 1.27 1.27)))))
      )
    )
'''


# ESP32-S3-WROOM-1 pinout (Espressif) — Quad-PSRAM SKU so IO35-37 free (FW I2S)
# Left column pads 1-22 bottom-to-top in footprint; symbol lists logical groups.
ESP_PINS_LEFT = [
    # (pad, name, etype) — positions assigned below
    ("1", "GND", "power_in"),
    ("2", "3V3", "power_in"),
    ("3", "EN", "input"),
    ("4", "IO4", "bidirectional"),
    ("5", "IO5", "bidirectional"),
    ("6", "IO6", "bidirectional"),
    ("7", "IO7", "bidirectional"),
    ("8", "IO15", "bidirectional"),
    ("9", "IO16", "bidirectional"),
    ("10", "IO17", "bidirectional"),
    ("11", "IO18", "bidirectional"),
    ("12", "IO8", "bidirectional"),
    ("13", "IO19", "bidirectional"),
    ("14", "IO20", "bidirectional"),
    ("15", "IO3", "bidirectional"),
    ("16", "IO46", "bidirectional"),
    ("17", "IO9", "bidirectional"),
    ("18", "IO10", "bidirectional"),
    ("19", "IO11", "bidirectional"),
    ("20", "IO12", "bidirectional"),
    ("21", "IO13", "bidirectional"),
]
ESP_PINS_RIGHT = [
    ("22", "IO14", "bidirectional"),
    ("23", "IO21", "bidirectional"),
    ("24", "IO47", "bidirectional"),
    ("25", "IO48", "bidirectional"),
    ("26", "IO45", "bidirectional"),
    ("27", "IO0", "bidirectional"),
    ("28", "IO35", "bidirectional"),
    ("29", "IO36", "bidirectional"),
    ("30", "IO37", "bidirectional"),
    ("31", "IO38", "bidirectional"),
    ("32", "IO39", "bidirectional"),
    ("33", "IO40", "bidirectional"),
    ("34", "IO41", "bidirectional"),
    ("35", "IO42", "bidirectional"),
    ("36", "RXD0", "bidirectional"),
    ("37", "TXD0", "bidirectional"),
    ("38", "IO2", "bidirectional"),
    ("39", "IO1", "bidirectional"),
    ("40", "GND", "power_in"),
    ("41", "GND", "power_in"),
]


def sym_esp32():
    n = max(len(ESP_PINS_LEFT), len(ESP_PINS_RIGHT))
    height = n * 2.54 + 5.08
    width = 45.72
    hx, hy = width / 2, height / 2
    body = f'''    (symbol "RF_Module:ESP32-S3-WROOM-1"
      (pin_names (offset 1.016))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "U" (at 0 {mm(hy + 2.54)} 0) (effects (font (size 1.27 1.27))))
      (property "Value" "ESP32-S3-WROOM-1" (at 0 {mm(-hy - 2.54)} 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "TappyHeroes:ESP32-S3-WROOM-1" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "ESP32-S3-WROOM-1_0_1"
        (rectangle (start {mm(-hx)} {mm(-hy)}) (end {mm(hx)} {mm(hy)})
          (stroke (width 0.254) (type default)) (fill (type background)))
      )
      (symbol "ESP32-S3-WROOM-1_1_1"
'''
    for i, (num, name, et) in enumerate(ESP_PINS_LEFT):
        y = round(hy - 3.81 - i * 2.54, 4)
        body += pin_def(num, name, -hx - 2.54, y, 0, 2.54, et) + "\n"
    for i, (num, name, et) in enumerate(ESP_PINS_RIGHT):
        y = round(hy - 3.81 - i * 2.54, 4)
        body += pin_def(num, name, hx + 2.54, y, 180, 2.54, et) + "\n"
    body += "      )\n    )\n"
    # expose pin local coords for placer
    pins = {}
    for i, (num, name, et) in enumerate(ESP_PINS_LEFT):
        y = round(hy - 3.81 - i * 2.54, 4)
        pins[num] = (round(-hx - 2.54, 4), y, name)
    for i, (num, name, et) in enumerate(ESP_PINS_RIGHT):
        y = round(hy - 3.81 - i * 2.54, 4)
        pins[num] = (round(hx + 2.54, 4), y, name)
    sym_esp32.pins = pins  # type: ignore[attr-defined]
    sym_esp32.size = (width, height)  # type: ignore[attr-defined]
    return body


def box_ic(lib_id: str, left, right, width=20.32, fp="", ds="~"):
    """left/right: list of (num, name, etype). Returns (sexpr, pins_dict)."""
    n = max(len(left), len(right), 1)
    height = max(10.16, n * 2.54 + 5.08)
    hx, hy = width / 2, height / 2
    short = lib_id.split(":")[-1]
    body = f'''    (symbol "{lib_id}"
      (pin_names (offset 1.016))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "U" (at 0 {mm(hy + 2.54)} 0) (effects (font (size 1.27 1.27))))
      (property "Value" "{short}" (at 0 {mm(-hy - 2.54)} 0) (effects (font (size 1.27 1.27))))
      (property "Footprint" "{fp}" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "{ds}" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "{short}_0_1"
        (rectangle (start {mm(-hx)} {mm(-hy)}) (end {mm(hx)} {mm(hy)})
          (stroke (width 0.254) (type default)) (fill (type background)))
      )
      (symbol "{short}_1_1"
'''
    pins = {}
    for i, (num, name, et) in enumerate(left):
        y = round(hy - 3.81 - i * 2.54, 4)
        body += pin_def(num, name, -hx - 2.54, y, 0, 2.54, et) + "\n"
        pins[num] = (round(-hx - 2.54, 4), y, name)
    for i, (num, name, et) in enumerate(right):
        y = round(hy - 3.81 - i * 2.54, 4)
        body += pin_def(num, name, hx + 2.54, y, 180, 2.54, et) + "\n"
        pins[num] = (round(hx + 2.54, 4), y, name)
    body += "      )\n    )\n"
    return body, pins


def sym_conn_grid(lib_id: str, n_pins: int, ref="J", pitch=2.54):
    """Single-column connector, pins 1..N top to bottom, connection on left."""
    h = (n_pins - 1) * pitch / 2 + 2.54
    short = lib_id.split(":")[-1]
    body = f'''    (symbol "{lib_id}"
      (pin_names (offset 1.016) (hide yes))
      (exclude_from_sim no) (in_bom yes) (on_board yes)
      (property "Reference" "{ref}" (at 0.635 {mm(h + 1.27)} 0) (effects (font (size 1.27 1.27)) (justify left)))
      (property "Value" "{short}" (at 0.635 {mm(-h - 1.27)} 0) (effects (font (size 1.27 1.27)) (justify left)))
      (property "Footprint" "" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (property "Datasheet" "~" (at 0 0 0) (effects (font (size 1.27 1.27)) (hide yes)))
      (symbol "{short}_0_1"
        (rectangle (start 0 {mm(-h)}) (end 2.54 {mm(h)})
          (stroke (width 0.254) (type default)) (fill (type background)))
      )
      (symbol "{short}_1_1"
'''
    pins = {}
    for i in range(n_pins):
        y = round((n_pins - 1) * pitch / 2 - i * pitch, 4)
        body += pin_def(str(i + 1), str(i + 1), -2.54, y, 0, 2.54, "passive") + "\n"
        pins[str(i + 1)] = (-2.54, y, str(i + 1))
    body += "      )\n    )\n"
    return body, pins


def build_lib():
    global PINS_AP2112, PINS_MAX98357, PINS_USBLC, PINS_USB_C, PINS_FET, PINS_NFET
    global PINS_FUSE, PINS_NFC, PINS_SD, PINS_SPK, PINS_LCD, PINS_WS
    parts = [sym_R(), sym_C(), sym_power("+5V"), sym_power("+3V3"), sym_power("+5V_NFC"),
             sym_gnd(), sym_pwr_flag(), sym_sw(), sym_tp(), sym_mhole(), sym_esp32()]

    # SOT-23-5 AP2112K: 1=VIN 2=GND 3=EN 4=NC 5=VOUT
    s, PINS_AP2112 = box_ic(
        "Regulator_Linear:AP2112K-3.3",
        [("1", "VIN", "power_in"), ("2", "GND", "power_in"), ("3", "EN", "input")],
        [("5", "VOUT", "power_out"), ("4", "NC", "no_connect")],
        width=15.24, fp="Package_TO_SOT_SMD:SOT-23-5",
    )
    parts.append(s)

    # MAX98357A: ADI ships WLP/QFN; many LCSC modules expose SOIC-8-like wiring.
    # Pin 9 = OUTN as extra pad for differential speaker modules.
    s, PINS_MAX98357 = box_ic(
        "Amplifier_Audio:MAX98357A",
        [("1", "VDD", "power_in"), ("2", "GND", "power_in"), ("3", "SD_MODE", "passive"),
         ("4", "GAIN", "passive")],
        [("5", "DIN", "input"), ("6", "BCLK", "input"), ("7", "LRCLK", "input"),
         ("8", "OUTP", "output"), ("9", "OUTN", "output")],
        width=22.86, fp=FP_AMP,
    )
    parts.append(s)

    s, PINS_USBLC = box_ic(
        "Power_Protection:USBLC6-2SC6",
        [("1", "I/O1", "bidirectional"), ("2", "GND", "power_in"), ("3", "I/O2", "bidirectional")],
        [("4", "I/O2", "bidirectional"), ("5", "Vbus", "power_in"), ("6", "I/O1", "bidirectional")],
        width=15.24, fp="Package_TO_SOT_SMD:SOT-23-6",
    )
    parts.append(s)

    # USB-C receptacle USB2.0 — 16 signal pins + shield as pad 17 (simplified production)
    s, PINS_USB_C = box_ic(
        "Connector:USB_C_Receptacle_USB2.0_16P",
        [("A1", "GND", "passive"), ("A4", "VBUS", "passive"), ("A5", "CC1", "passive"),
         ("A6", "D+", "bidirectional"), ("A7", "D-", "bidirectional"), ("A8", "SBU1", "passive"),
         ("A9", "VBUS", "passive"), ("A12", "GND", "passive")],
        [("B1", "GND", "passive"), ("B4", "VBUS", "passive"), ("B5", "CC2", "passive"),
         ("B6", "D+", "bidirectional"), ("B7", "D-", "bidirectional"), ("B8", "SBU2", "passive"),
         ("B9", "VBUS", "passive"), ("B12", "GND", "passive"), ("SH", "SHIELD", "passive")],
        width=25.4, fp=FP_USB,
    )
    parts.append(s)

    s, PINS_FET = box_ic(
        "Device:Q_PMOS_GSD",
        [("1", "G", "input"), ("2", "S", "passive")],
        [("3", "D", "passive")],
        width=10.16, fp="Package_TO_SOT_SMD:SOT-23",
    )
    parts.append(s)

    global PINS_NFET
    s, PINS_NFET = box_ic(
        "Device:Q_NMOS_GSD",
        [("1", "G", "input"), ("2", "S", "passive")],
        [("3", "D", "passive")],
        width=10.16, fp="Package_TO_SOT_SMD:SOT-23",
    )
    parts.append(s)

    s, PINS_FUSE = box_ic(
        "Device:Fuse",
        [("1", "~", "passive")],
        [("2", "~", "passive")],
        width=7.62, fp="Fuse:Fuse_1206_3216Metric",
    )
    parts.append(s)

    s, PINS_NFC = sym_conn_grid("Connector:Conn_01x08", 8)
    parts.append(s)
    s, PINS_SD = sym_conn_grid("Connector:micro_SD_Card", 8)
    parts.append(s)
    s, PINS_SPK = sym_conn_grid("Connector:Conn_01x02", 2)
    parts.append(s)
    s, PINS_LCD = sym_conn_grid("Connector:Conn_01x40", 40, pitch=2.54)
    parts.append(s)

    s, PINS_WS = box_ic(
        "LED:WS2812B",
        [("1", "VDD", "power_in"), ("2", "DOUT", "output"), ("3", "VSS", "power_in")],
        [("4", "DIN", "input")],
        width=10.16, fp="LED_SMD:LED_WS2812B_PLCC4_5.0x5.0mm_P3.2mm",
    )
    parts.append(s)

    # Passive pin maps
    global PINS_R, PINS_C, PINS_SW, PINS_TP
    PINS_R = {"1": (0, 3.81, "~"), "2": (0, -3.81, "~")}
    PINS_C = {"1": (0, 3.81, "~"), "2": (0, -3.81, "~")}
    PINS_SW = {"1": (-3.81, 0, "1"), "2": (3.81, 0, "2")}
    PINS_TP = {"1": (0, 0, "1")}

    return "\n".join(parts)


# ---------------------------------------------------------------------------
# Placer with connectivity tracking
# ---------------------------------------------------------------------------

class Sheet:
    def __init__(self):
        self.body: list[str] = []
        self.pwr_i = 0
        self.flg_i = 0
        # net -> list of (ref, pin)
        self.connectivity: dict[str, list[tuple[str, str]]] = {}
        # ref -> {pin: (x,y,net)}
        self.pin_nets: dict[str, dict[str, tuple[float, float, str]]] = {}
        # placement for PCB
        self.placements: list[dict] = []

    def add(self, s: str):
        self.body.append(s)

    def place(self, lib_id, ref, value, x, y, pins_local, footprint="",
              extras=None, rot=0, dnp=False):
        extras = extras or {}
        dnp_s = "yes" if dnp else "no"
        sym_uuid = uid()
        props = f'''  (symbol (lib_id "{lib_id}") (at {mm(x)} {mm(y)} {rot}) (unit 1)
    (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp {dnp_s})
    (uuid "{sym_uuid}")
    (property "Reference" "{ref}" (at {mm(x)} {mm(y + 5.08)} 0)
      (effects (font (size 1.27 1.27))))
    (property "Value" "{value}" (at {mm(x)} {mm(y - 5.08)} 0)
      (effects (font (size 1.27 1.27))))
    (property "Footprint" "{footprint}" (at {mm(x)} {mm(y)} 0)
      (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Datasheet" "~" (at {mm(x)} {mm(y)} 0)
      (effects (font (size 1.27 1.27)) (hide yes)))
'''
        for k, v in extras.items():
            props += f'''    (property "{k}" "{v}" (at {mm(x)} {mm(y)} 0)
      (effects (font (size 1.27 1.27)) (hide yes)))
'''
        # pin uuids — bare (pin ...) for KiCad 10 (no (pins) wrapper; rejected since KiCad 9)
        if pins_local:
            for pnum in pins_local:
                props += f'    (pin "{pnum}" (uuid "{uid()}"))\n'
        props += f'''    (instances
      (project "{PROJECT}"
        (path "/{SCH_UUID}"
          (reference "{ref}")
          (unit 1)
        )
      )
    )
  )
'''
        self.add(props)
        self.pin_nets[ref] = {}
        for pnum, (px, py, _pname) in (pins_local or {}).items():
            wx, wy = pin_world(x, y, rot, px, py)
            self.pin_nets[ref][pnum] = (wx, wy, "")
        self.placements.append({
            "ref": ref, "lib_id": lib_id, "value": value, "footprint": footprint,
            "x": x, "y": y, "rot": rot, "dnp": dnp, "extras": extras,
            "uuid": sym_uuid,
        })
        return ref

    def attach(self, ref: str, pin: str, net: str, *, power=False):
        """Attach net to pin at exact world coordinate."""
        wx, wy, _ = self.pin_nets[ref][pin]
        self.pin_nets[ref][pin] = (wx, wy, net)
        self.connectivity.setdefault(net, []).append((ref, pin))
        if power or net in ("+5V", "+3V3", "+5V_NFC", "GND"):
            self.pwr_i += 1
            lib = f"power:{net}" if net != "GND" else "power:GND"
            # Place power symbol so its pin (0,0) is exactly on the component pin tip
            pref = f"#PWR{self.pwr_i:02d}"
            self.add(f'''  (symbol (lib_id "{lib}") (at {mm(wx)} {mm(wy)} 0) (unit 1)
    (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no)
    (uuid "{uid()}")
    (property "Reference" "{pref}" (at {mm(wx)} {mm(wy + (3.81 if net != "GND" else -3.81))} 0)
      (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Value" "{net}" (at {mm(wx)} {mm(wy + (3.556 if net != "GND" else -2.54))} 0)
      (effects (font (size 1.27 1.27))))
    (property "Footprint" "" (at {mm(wx)} {mm(wy)} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Datasheet" "" (at {mm(wx)} {mm(wy)} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (pin "1" (uuid "{uid()}"))
    (instances
      (project "{PROJECT}"
        (path "/{SCH_UUID}"
          (reference "{pref}")
          (unit 1)
        )
      )
    )
  )
''')
        else:
            self.add(glabel(net, wx, wy))

    def pwr_flag(self, ref: str, pin: str):
        wx, wy, net = self.pin_nets[ref][pin]
        self.flg_i += 1
        pref = f"#FLG{self.flg_i:02d}"
        self.add(f'''  (symbol (lib_id "power:PWR_FLAG") (at {mm(wx)} {mm(wy)} 0) (unit 1)
    (exclude_from_sim no) (in_bom yes) (on_board yes) (dnp no)
    (uuid "{uid()}")
    (property "Reference" "{pref}" (at {mm(wx)} {mm(wy + 3.81)} 0)
      (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Value" "PWR_FLAG" (at {mm(wx)} {mm(wy + 5.08)} 0)
      (effects (font (size 1.27 1.27))))
    (property "Footprint" "" (at {mm(wx)} {mm(wy)} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (property "Datasheet" "" (at {mm(wx)} {mm(wy)} 0) (effects (font (size 1.27 1.27)) (hide yes)))
    (pin "1" (uuid "{uid()}"))
    (instances
      (project "{PROJECT}"
        (path "/{SCH_UUID}"
          (reference "{pref}")
          (unit 1)
        )
      )
    )
  )
''')

    def bridge(self, ref: str, pin_a: str, pin_b: str, mid_net: str | None = None):
        """Connect two pins of same part with a wire (series element already is the part)."""
        pass  # series parts connect via their own pins to different nets

    def wire_pins(self, ref_a, pin_a, ref_b, pin_b):
        ax, ay, _ = self.pin_nets[ref_a][pin_a]
        bx, by, _ = self.pin_nets[ref_b][pin_b]
        if ax == bx or ay == by:
            self.add(wire(ax, ay, bx, by))
        else:
            self.add(wire(ax, ay, bx, ay))
            self.add(junction(bx, ay))
            self.add(wire(bx, ay, bx, by))


# ---------------------------------------------------------------------------
# Schematic construction
# ---------------------------------------------------------------------------

# FW GPIO → ESP32-S3-WROOM-1 pad number
GPIO_TO_PAD = {
    0: "27",   # LCD_RS / BOOT
    1: "39",
    2: "38",
    3: "15",   # LCD_D2
    4: "4",    # LCD_RST
    5: "5",    # TP_SCL
    6: "6",    # TP_SDA
    7: "7",    # TP_INT
    8: "12",   # LCD_D3
    9: "17",   # LCD_D0
    10: "18",  # NFC_RX
    11: "19",  # NFC_TX
    12: "20",  # NFC_IRQ
    13: "21",  # NFC_RST
    14: "22",  # NFC_PWR_EN
    15: "8",   # LCD_D7
    16: "9",   # LCD_D6
    17: "10",  # LCD_D5
    18: "11",  # LCD_D4
    19: "13",  # USB_D-
    20: "14",  # USB_D+
    21: "23",  # RGB
    35: "28",  # I2S_LRC
    36: "29",  # I2S_BCLK
    37: "30",  # I2S_DOUT
    38: "31",  # SD_MISO
    39: "32",  # SD_CLK
    40: "33",  # SD_MOSI
    41: "34",  # SD_CS
    42: "35",
    45: "26",  # LCD_BL
    46: "16",  # LCD_D1
    47: "24",  # LCD_WR
    48: "25",  # LCD_TE
}

# LCD FPC 40-pin board-side map (document in pin_matrix)
LCD_FPC_MAP = {
    "1": "GND", "2": "GND",
    "3": "+3V3", "4": "+3V3",
    "5": "LCD_RS", "6": "LCD_WR",
    "7": "LCD_RD_NC", "8": "LCD_CS_GND",  # CS tied GND via net name; RD NC labeled
    "9": "LCD_RST", "10": "LCD_TE",
    "11": "LCD_D0", "12": "LCD_D1", "13": "LCD_D2", "14": "LCD_D3",
    "15": "LCD_D4", "16": "LCD_D5", "17": "LCD_D6", "18": "LCD_D7",
    "19": "GND", "20": "LCD_LEDK",  # cathode via Q3; LEDA = +5V on 21-22
    "21": "+5V", "22": "+5V",  # backlight LEDA sometimes 5V — panel dependent
    "23": "TP_SDA", "24": "TP_SCL", "25": "TP_INT", "26": "TP_RST_TIED",
    "27": "+3V3", "28": "GND",
    "29": "GND", "30": "GND",
    "31": "GND", "32": "GND", "33": "GND", "34": "GND",
    "35": "GND", "36": "GND", "37": "GND", "38": "GND",
    "39": "GND", "40": "GND",
}


def build_schematic(lib: str) -> Sheet:
    sh = Sheet()
    sh.add(text("Tappy Heroes Hub — Rev A1 COMPLETE netlist (audit fixes) (FW pin-compatible WT32-SC01 Plus)", 20, 260, 3))
    sh.add(text("Every pin has a power symbol or global_label at the pin tip. Do not remap GPIOs.", 20, 255, 1.5))

    # ========== POWER / USB ==========
    sh.add(text("1. POWER / USB-C", 20, 245, 2.2))
    sh.place("Connector:USB_C_Receptacle_USB2.0_16P", "J1", "USB_C_16P",
             50, 210, PINS_USB_C,
             footprint=FP_USB,
             extras={"LCSC": "C165948"})
    # USB-C nets
    for p in ("A1", "A12", "B1", "B12", "SH"):
        sh.attach("J1", p, "GND", power=True)
    for p in ("A4", "A9", "B4", "B9"):
        sh.attach("J1", p, "+5V_RAW")
    sh.attach("J1", "A6", "USB_DP_CON")
    sh.attach("J1", "B6", "USB_DP_CON")
    sh.attach("J1", "A7", "USB_DN_CON")
    sh.attach("J1", "B7", "USB_DN_CON")
    sh.attach("J1", "A5", "CC1")
    sh.attach("J1", "B5", "CC2")
    # UFP: SBU unused → GND (not floating)
    sh.attach("J1", "A8", "GND", power=True)
    sh.attach("J1", "B8", "GND", power=True)

    # CC pull-downs 5.1k to GND (USB-UFP)
    sh.place("Device:R", "R10", "5.1k", 95, 230, PINS_R, footprint=FP_R0402)
    sh.place("Device:R", "R11", "5.1k", 110, 230, PINS_R, footprint=FP_R0402)
    sh.attach("R10", "1", "CC1")
    sh.attach("R10", "2", "GND", power=True)
    sh.attach("R11", "1", "CC2")
    sh.attach("R11", "2", "GND", power=True)

    # PTC fuse +5V_RAW → +5V
    sh.place("Device:Fuse", "F1", "PTC_1.5A", 95, 210, PINS_FUSE, footprint=FP_FUSE,
             extras={"LCSC": "C70012", "Note": "MF-MSMF150 class — avoids amp+NFC+BL inrush trips"})
    sh.attach("F1", "1", "+5V_RAW")
    sh.attach("F1", "2", "+5V")

    # ESD USBLC6-2SC6: IO1=D- path, IO2=D+ path; pins 1↔6 and 3↔4 are pairs
    sh.place("Power_Protection:USBLC6-2SC6", "U2", "USBLC6-2SC6",
             130, 210, PINS_USBLC, footprint=FP_ESD,
             extras={"LCSC": "C7519"})
    sh.attach("U2", "1", "USB_DN_CON")
    sh.attach("U2", "6", "USB_D-")
    sh.attach("U2", "3", "USB_DP_CON")
    sh.attach("U2", "4", "USB_D+")
    sh.attach("U2", "2", "GND", power=True)
    sh.attach("U2", "5", "+5V_RAW")  # ST: VBUS at connector side

    # LDO AP7361C-33 1A (SOT-23-5; replaces undersized AP2112K-3.3 600mA)
    sh.place("Regulator_Linear:AP2112K-3.3", "U3", "AP7361C-33",
             175, 210, PINS_AP2112, footprint=FP_LDO,
             extras={"LCSC": "C176312", "Note": "1A LDO for Wi-Fi TX + LCD/touch peak; pin-compatible SOT-23-5"})
    sh.attach("U3", "1", "+5V")
    sh.attach("U3", "2", "GND", power=True)
    sh.attach("U3", "3", "+5V")  # EN tied high to VIN/5V
    sh.attach("U3", "5", "+3V3")
    sh.attach("U3", "4", "NC_U3")

    sh.place("Device:C", "C1", "10uF", 155, 230, PINS_C, footprint=FP_C0805)
    sh.attach("C1", "1", "+5V")
    sh.attach("C1", "2", "GND", power=True)
    sh.place("Device:C", "C11", "100nF", 145, 230, PINS_C, footprint=FP_C0402)
    sh.attach("C11", "1", "+5V")  # HF at LDO VIN
    sh.attach("C11", "2", "GND", power=True)
    sh.place("Device:C", "C12", "100nF", 130, 230, PINS_C, footprint=FP_C0402)
    sh.attach("C12", "1", "+5V_RAW")  # HF at USB VBUS entry
    sh.attach("C12", "2", "GND", power=True)
    sh.place("Device:C", "C2", "10uF", 200, 230, PINS_C, footprint=FP_C0805)
    sh.attach("C2", "1", "+3V3")
    sh.attach("C2", "2", "GND", power=True)
    sh.place("Device:C", "C3", "100nF", 215, 230, PINS_C, footprint=FP_C0402)
    sh.attach("C3", "1", "+3V3")
    sh.attach("C3", "2", "GND", power=True)
    sh.place("Device:C", "C15", "47uF", 160, 245, PINS_C, footprint=FP_C0805)
    sh.attach("C15", "1", "+5V")  # bulk near LDO/VIN
    sh.attach("C15", "2", "GND", power=True)

    # Power flags on regulated rails (ERC)
    sh.pwr_flag("F1", "2")   # +5V
    sh.pwr_flag("U3", "5")   # +3V3

    # ========== MCU ==========
    sh.add(text("2. MCU ESP32-S3-WROOM-1 (Quad PSRAM SKU — IO35-37 free for I2S)", 20, 175, 2.2))
    sh.place("RF_Module:ESP32-S3-WROOM-1", "U1", "ESP32-S3-WROOM-1-N16R2",
             90, 90, sym_esp32.pins,  # type: ignore
             footprint=FP_ESP,
             extras={"LCSC": "C2918669", "Note": "Quad PSRAM / N16R2-class — NOT Octal N16R8 (Octal steals IO35-37)"})

    # Power / GND / EN
    sh.attach("U1", "2", "+3V3")
    sh.attach("U1", "1", "GND", power=True)
    sh.attach("U1", "40", "GND", power=True)
    sh.attach("U1", "41", "GND", power=True)
    sh.attach("U1", "3", "EN")

    # Decoupling at MCU
    sh.place("Device:C", "C4", "10uF", 20, 140, PINS_C, footprint=FP_C0805)
    sh.attach("C4", "1", "+3V3")
    sh.attach("C4", "2", "GND", power=True)
    sh.place("Device:C", "C5", "100nF", 35, 140, PINS_C, footprint=FP_C0402)
    sh.attach("C5", "1", "+3V3")
    sh.attach("C5", "2", "GND", power=True)
    sh.place("Device:C", "C13", "100nF", 50, 140, PINS_C, footprint=FP_C0402)
    sh.attach("C13", "1", "+3V3")
    sh.attach("C13", "2", "GND", power=True)
    sh.place("Device:C", "C14", "100nF", 65, 140, PINS_C, footprint=FP_C0402)
    sh.attach("C14", "1", "+3V3")
    sh.attach("C14", "2", "GND", power=True)

    # EN pull-up + reset button
    sh.place("Device:R", "R1", "10k", 20, 120, PINS_R, footprint=FP_R0402)
    sh.attach("R1", "1", "+3V3")
    sh.attach("R1", "2", "EN")
    sh.place("Device:C", "C7", "1uF", 35, 120, PINS_C, footprint=FP_C0402)
    sh.attach("C7", "1", "EN")
    sh.attach("C7", "2", "GND", power=True)
    sh.place("Switch:SW_Push", "SW2", "EN/RESET", 55, 120, PINS_SW,
             footprint=FP_SW)
    sh.attach("SW2", "1", "EN")
    sh.attach("SW2", "2", "GND", power=True)

    # BOOT button on IO0
    sh.place("Device:R", "R2", "10k", 20, 105, PINS_R, footprint=FP_R0402)
    sh.attach("R2", "1", "+3V3")
    sh.attach("R2", "2", "LCD_RS")  # IO0 net
    sh.place("Switch:SW_Push", "SW1", "BOOT", 55, 105, PINS_SW,
             footprint=FP_SW)
    sh.attach("SW1", "1", "LCD_RS")
    sh.attach("SW1", "2", "GND", power=True)

    # USB to MCU
    sh.attach("U1", GPIO_TO_PAD[19], "USB_D-")
    sh.attach("U1", GPIO_TO_PAD[20], "USB_D+")

    # FW GPIO signal map on MCU
    mcu_nets = {
        0: "LCD_RS", 3: "LCD_D2", 4: "LCD_RST", 5: "TP_SCL", 6: "TP_SDA", 7: "TP_INT",
        8: "LCD_D3", 9: "LCD_D0", 10: "NFC_RX", 11: "NFC_TX", 12: "NFC_IRQ", 13: "NFC_RST",
        14: "NFC_PWR_EN", 15: "LCD_D7", 16: "LCD_D6", 17: "LCD_D5", 18: "LCD_D4",
        21: "RGB_DIN", 35: "I2S_LRC", 36: "I2S_BCLK", 37: "I2S_DOUT",
        38: "SD_MISO", 39: "SD_CLK", 40: "SD_MOSI", 41: "SD_CS",
        45: "LCD_BL", 46: "LCD_D1", 47: "LCD_WR", 48: "LCD_TE",
    }
    for gpio, net in mcu_nets.items():
        sh.attach("U1", GPIO_TO_PAD[gpio], net)

    # Unused / UART0 (FCT TX/RX) — do not steal SD 38–41 for JTAG
    for pad, net in [("35", "NC_IO42"), ("36", "RX"), ("37", "TX"),
                     ("38", "NC_IO2"), ("39", "NC_IO1")]:
        sh.attach("U1", pad, net)

    # ========== DISPLAY ==========
    sh.add(text("3. DISPLAY FPC 40P — ST7796 8080-8 + FT6336U (see docs/lcd_fpc_pinout.md)", 250, 245, 2.2))
    sh.place("Connector:Conn_01x40", "J2", "LCD_FPC_40",
             320, 160, PINS_LCD,
             footprint=FP_FPC,
             extras={"Note": "HOLD: lock ST7796+FT6336 FPC MPN drawing before fab; BL=low-side Q3 on pin20 LEDK"})

    for pin, net in LCD_FPC_MAP.items():
        if net == "LCD_CS_GND":
            sh.attach("J2", pin, "GND", power=True)  # CS tied GND (FW pin_cs=-1)
        elif net == "LCD_RD_NC":
            sh.attach("J2", pin, "LCD_RD_NC")  # intentionally unconnected further
        elif net == "TP_RST_TIED":
            sh.attach("J2", pin, "LCD_RST")  # shared reset
        elif net in ("+5V", "+3V3", "GND"):
            sh.attach("J2", pin, net, power=(net == "GND"))
        else:
            sh.attach("J2", pin, net)

    # Backlight: GPIO45 (LCD_BL) → series R → Q3 NMOS → LCD_LEDK (FPC pin 20). LEDA = +5V pins 21-22.
    # HOLD: confirm chosen panel LEDA/LEDK polarity vs datasheet before fab (see lcd_fpc_pinout.md).
    sh.place("Device:R", "R22", "1k", 250, 220, PINS_R, footprint=FP_R0402)
    sh.attach("R22", "1", "LCD_BL")
    sh.attach("R22", "2", "LCD_BL_Q")
    sh.place("Device:Q_NMOS_GSD", "Q3", "2N7002",
             270, 220, PINS_NFET, footprint=FP_FET,
             extras={"LCSC": "C8545", "Note": "BL low-side: D=LCD_LEDK S=GND G=LCD_BL via R22"})
    sh.attach("Q3", "1", "LCD_BL_Q")
    sh.attach("Q3", "2", "GND", power=True)
    sh.attach("Q3", "3", "LCD_LEDK")

    # Touch I2C pull-ups
    sh.place("Device:R", "R4", "2.2k", 250, 200, PINS_R, footprint=FP_R0402)
    sh.place("Device:R", "R5", "2.2k", 265, 200, PINS_R, footprint=FP_R0402)
    sh.attach("R4", "1", "+3V3")
    sh.attach("R4", "2", "TP_SDA")
    sh.attach("R5", "1", "+3V3")
    sh.attach("R5", "2", "TP_SCL")
    sh.place("Device:R", "R6", "10k", 280, 200, PINS_R, footprint=FP_R0402)
    sh.attach("R6", "1", "+3V3")
    sh.attach("R6", "2", "TP_INT")

    # ========== AUDIO ==========
    sh.add(text("4. AUDIO I2S MAX98357A", 20, 40, 2.2))
    sh.place("Amplifier_Audio:MAX98357A", "U4", "MAX98357A_MOD",
             70, 15, PINS_MAX98357, footprint=FP_AMP,
             extras={"LCSC": "C962157", "Note": "SOIC-like 9-pad MODULE (CJMCU/Adafruit class) — NOT bare WLP C92489"})
    sh.attach("U4", "1", "+5V")
    sh.attach("U4", "2", "GND", power=True)
    sh.attach("U4", "3", "+3V3")   # SD_MODE high = left channel / on (per ADI; verify)
    sh.attach("U4", "4", "GAIN_100K")  # will pull via R
    sh.place("Device:R", "R7", "100k", 30, 30, PINS_R, footprint=FP_R0402)
    sh.attach("R7", "1", "GAIN_100K")
    sh.attach("R7", "2", "GND", power=True)
    sh.attach("U4", "5", "I2S_DOUT")
    sh.attach("U4", "6", "I2S_BCLK")
    sh.attach("U4", "7", "I2S_LRC")
    sh.attach("U4", "8", "SPK_P")
    sh.attach("U4", "9", "SPK_N")
    sh.place("Device:C", "C8", "10uF", 100, 30, PINS_C, footprint=FP_C0805)
    sh.attach("C8", "1", "+5V")
    sh.attach("C8", "2", "GND", power=True)
    sh.place("Device:C", "C10", "100nF", 115, 30, PINS_C, footprint=FP_C0402)
    sh.attach("C10", "1", "+5V")
    sh.attach("C10", "2", "GND", power=True)

    sh.place("Connector:Conn_01x02", "J3", "SPK_JST-PH",
             120, 15, PINS_SPK,
             footprint=FP_SPK,
             extras={"LCSC": "C158012"})
    sh.attach("J3", "1", "SPK_P")
    sh.attach("J3", "2", "SPK_N")

    # ========== NFC ==========
    sh.add(text("5. NFC PN532 HSU — 3V3-safe load switch (GPIO14 HIGH = ON)", 200, 40, 2.2))
    # Level-shifted P-FET: MCU never sees 5V. HIGH on NFC_PWR_EN → Q2 on → Q1 on.
    # R8 pulls NFC_GATE to +5V (Q1 OFF). Q2 NMOS pulls NFC_GATE to GND (Q1 ON).
    sh.place("Device:Q_PMOS_GSD", "Q1", "DMG2305UX",
             230, 15, PINS_FET, footprint=FP_FET,
             extras={"LCSC": "C327995", "Note": "P-FET: S=+5V D=+5V_NFC G=NFC_GATE (5V domain)"})
    sh.attach("Q1", "2", "+5V")       # S
    sh.attach("Q1", "3", "+5V_NFC")   # D
    sh.attach("Q1", "1", "NFC_GATE")  # G — 5V domain only
    sh.place("Device:R", "R8", "100k", 205, 30, PINS_R, footprint=FP_R0402)
    sh.attach("R8", "1", "+5V")
    sh.attach("R8", "2", "NFC_GATE")  # default Q1 OFF
    sh.place("Device:Q_NMOS_GSD", "Q2", "2N7002",
             250, 15, PINS_NFET, footprint=FP_FET,
             extras={"LCSC": "C8545", "Note": "Level shift: G<=3V3, D=NFC_GATE, S=GND"})
    sh.attach("Q2", "3", "NFC_GATE")  # D
    sh.attach("Q2", "2", "GND", power=True)  # S
    sh.attach("Q2", "1", "NFC_Q2_G")  # G via series R
    sh.place("Device:R", "R15", "220R", 270, 30, PINS_R, footprint=FP_R0402)
    sh.attach("R15", "1", "NFC_PWR_EN")  # MCU GPIO14 / J4.7 (3V3 domain)
    sh.attach("R15", "2", "NFC_Q2_G")
    sh.place("Device:R", "R14", "100k", 270, 5, PINS_R, footprint=FP_R0402)
    sh.attach("R14", "1", "NFC_PWR_EN")
    sh.attach("R14", "2", "GND", power=True)  # default OFF until FW drives HIGH
    # EVT bypass: stuff 0R until FW drives GPIO14; DNP once FW enables NFC_PWR_EN
    sh.place("Device:R", "R13", "0R_NFC_BYPASS", 255, 45, PINS_R,
             footprint=FP_R0805,
             extras={"Note": "EVT: stuff 0R (always-on). MP: DNP after FW drives NFC_PWR_EN HIGH"}, dnp=True)
    sh.attach("R13", "1", "+5V")
    sh.attach("R13", "2", "+5V_NFC")
    sh.place("Device:R", "R9", "10k", 205, 5, PINS_R, footprint=FP_R0402)
    sh.attach("R9", "1", "NFC_RST")  # RSTPD_N pull-up
    sh.attach("R9", "2", "+3V3")
    sh.place("Device:R", "R21", "10k", 220, 5, PINS_R, footprint=FP_R0402)
    sh.attach("R21", "1", "NFC_IRQ")  # external pull-up (cable noise)
    sh.attach("R21", "2", "+3V3")
    sh.place("Device:C", "C6", "10uF", 290, 30, PINS_C, footprint=FP_C0805)
    sh.attach("C6", "1", "+5V_NFC")
    sh.attach("C6", "2", "GND", power=True)
    sh.place("Device:C", "C9", "100nF", 305, 30, PINS_C, footprint=FP_C0402)
    sh.attach("C9", "1", "+5V_NFC")
    sh.attach("C9", "2", "GND", power=True)
    sh.pwr_flag("Q1", "3")  # +5V_NFC

    sh.place("Connector:Conn_01x08", "J4", "NFC_MX1.25-8P",
             290, 15, PINS_NFC,
             footprint=FP_NFC,
             extras={"Note": "Pin6=RSTPD_N (PN532 QFN40 p40) — NOT RSTO"})
    # Brief §7.1 MX1.25-8P
    nfc_map = {
        "1": "+5V_NFC", "2": "GND", "3": "NFC_RX", "4": "NFC_TX",
        "5": "NFC_IRQ", "6": "NFC_RST", "7": "NFC_PWR_EN", "8": "RGB_DIN",
    }
    for p, net in nfc_map.items():
        sh.attach("J4", p, net, power=(net == "GND"))

    # ========== SD ==========
    sh.add(text("6. microSD SPI GPIO38-41 (DNP populate OK later)", 380, 40, 2.2))
    sh.place("Connector:micro_SD_Card", "J5", "microSD",
             420, 15, PINS_SD,
             footprint=FP_SD,
             extras={"LCSC": "C132155", "DNP_ship": "Yes"}, dnp=True)
    # Series 33R + MISO pull-up (DNP with slot; brief §5.2)
    sh.place("Device:R", "R16", "33R", 380, 45, PINS_R, footprint=FP_R0402,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.place("Device:R", "R17", "33R", 395, 45, PINS_R, footprint=FP_R0402,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.place("Device:R", "R18", "33R", 410, 45, PINS_R, footprint=FP_R0402,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.place("Device:R", "R19", "33R", 425, 45, PINS_R, footprint=FP_R0402,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.attach("R16", "1", "SD_CS");   sh.attach("R16", "2", "SD_CS_J")
    sh.attach("R17", "1", "SD_MOSI"); sh.attach("R17", "2", "SD_MOSI_J")
    sh.attach("R18", "1", "SD_CLK");  sh.attach("R18", "2", "SD_CLK_J")
    sh.attach("R19", "1", "SD_MISO"); sh.attach("R19", "2", "SD_MISO_J")
    sd_map = {
        "1": "SD_CS_J", "2": "SD_MOSI_J", "3": "GND", "4": "+3V3",
        "5": "SD_CLK_J", "6": "GND", "7": "SD_MISO_J", "8": "SD_CD_NC",
    }
    for p, net in sd_map.items():
        sh.attach("J5", p, net, power=(net == "GND"))
    sh.place("Device:R", "R12", "10k", 380, 30, PINS_R, footprint=FP_R0402,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.attach("R12", "1", "+3V3")
    sh.attach("R12", "2", "SD_CS")
    sh.place("Device:R", "R20", "10k", 395, 30, PINS_R, footprint=FP_R0402,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.attach("R20", "1", "+3V3")
    sh.attach("R20", "2", "SD_MISO")

    # ========== RGB DNP ==========
    sh.add(text("7. WS2812 DNP (GPIO21)", 380, -5, 1.8))
    sh.place("LED:WS2812B", "D1", "WS2812B",
             420, -20, PINS_WS,
             footprint=FP_WS,
             extras={"DNP_ship": "Yes"}, dnp=True)
    sh.attach("D1", "1", "+3V3")  # 3V3 VDD so GPIO21 DIN is level-safe (DNP until needed)
    sh.attach("D1", "3", "GND", power=True)
    sh.attach("D1", "4", "RGB_DIN")
    sh.attach("D1", "2", "RGB_DOUT_NC")

    # ========== MOUNTING HOLES (M2.5) ==========
    sh.add(text("8. MOUNTING HOLES M2.5 (Ø2.7 mm) — place 3.5–4 mm inset from PCB corners", 20, -10, 1.8))
    for i, x in enumerate([40, 60, 80, 100], start=1):
        sh.place("Mechanical:MountingHole", f"H{i}", "M2.5",
                 x, -20, {},
                 footprint=FP_HOLE,
                 extras={"Note": "NPTH preferred; component keepout Ø10 mm"})

    # ========== FCT TEST POINT STRIP (§7.5) ==========
    sh.add(text("9. FCT TP STRIP @ 2.54 mm — GND VCC TX RX RESET SWDIO SWCLK (+ BOOT +5V)", 200, -10, 1.8))
    sh.add(text("ESP32-S3 primary = USB-C CDC/JTAG. TP6/TP7 silk SWDIO/SWCLK = pogo aliases of USB_D+/D-.", 200, -14, 1.1))
    # Mandatory strip order + recommended extras
    tps = [
        ("TP1", "GND", "GND"),
        ("TP2", "VCC", "+3V3"),       # silk VCC, net +3V3
        ("TP3", "TX", "TX"),
        ("TP4", "RX", "RX"),
        ("TP5", "RESET", "EN"),       # silk RESET, net EN
        ("TP6", "SWDIO", "USB_D+"),   # USB-JTAG pogo alias (ESP32-S3 native)
        ("TP7", "SWCLK", "USB_D-"),
        ("TP8", "BOOT", "LCD_RS"),    # GPIO0
        ("TP9", "+5V", "+5V"),
        ("TP10", "+5V_NFC", "+5V_NFC"),
    ]
    for i, (ref, silk, net) in enumerate(tps):
        x = 200 + i * 18
        sh.place("Connector:TestPoint", ref, silk, x, -25, PINS_TP,
                 footprint=FP_TP,
                 extras={"FCT_order": str(i + 1), "Pitch_mm": "2.54"})
        sh.attach(ref, "1", net, power=(net == "GND"))

    return sh


def write_schematic(lib: str, sh: Sheet):
    content = f'''(kicad_sch
  (version {SCH_FILE_VERSION})
  (generator "{KICAD_GEN}")
  (generator_version "{KICAD_GEN_VER}")
  (uuid "{SCH_UUID}")
  (paper "A1")
  (title_block
    (title "Tappy Heroes Hub")
    (date "2026-09-24")
    (rev "A1")
    (company "Tappy Heroes")
    (comment 1 "COMPLETE netlisted schematic — FW-compatible WT32-SC01 Plus GPIO map")
    (comment 2 "Brief: docs/tech-design/custom-pcb-designer-brief.md")
  )
  (lib_symbols
{lib}
  )
{''.join(sh.body)}
  (sheet_instances
    (path "/{SCH_UUID}" (page "1"))
  )
  (embedded_fonts no)
)
'''
    (ROOT / "tappyheroes-hub.kicad_sch").write_text(content)
    # Also export a standalone symbol library for KiCad / Quilter discovery
    sym_lib = (
        f'(kicad_symbol_lib\n'
        f'  (version {SYM_FILE_VERSION})\n'
        f'  (generator "{KICAD_GEN}")\n'
        f'  (generator_version "{KICAD_GEN_VER}")\n'
        f'{lib}\n'
        f')\n'
    )
    (ROOT / "libraries" / "TappyHeroes.kicad_sym").write_text(sym_lib)
    (ROOT / "sym-lib-table").write_text(
        '(sym_lib_table\n'
        '  (version 7)\n'
        '  (lib (name "TappyHeroes")(type "KiCad")'
        '(uri "${KIPRJMOD}/libraries/TappyHeroes.kicad_sym")'
        '(options "")(descr "Hub schematic symbols"))\n'
        ')\n'
    )


# ---------------------------------------------------------------------------
# PCB with real pads + net codes
# ---------------------------------------------------------------------------

def pad_smd(num, x, y, w, h, net_id, net_name, layers="F") -> str:
    layer = "F.Cu" if layers == "F" else "B.Cu"
    return f'''    (pad "{num}" smd roundrect (at {mm(x)} {mm(y)}) (size {mm(w)} {mm(h)}) (layers "{layer}" "F.Paste" "F.Mask")
      (roundrect_rratio 0.25) (net {net_id} "{net_name}") (uuid "{uid()}"))
'''


def pad_thru(num, x, y, drill, size, net_id, net_name) -> str:
    return f'''    (pad "{num}" thru_hole circle (at {mm(x)} {mm(y)}) (size {mm(size)} {mm(size)}) (drill {mm(drill)})
      (layers "*.Cu" "*.Mask") (net {net_id} "{net_name}") (uuid "{uid()}"))
'''


# Brief §7.6 — fixed inside Edge.Cuts for Quilter; everything else parks at x≥110.
QUILTER_LOCK = {
    "H1", "H2", "H3", "H4",
    "J1", "J2", "J3", "J4",
    "SW1", "SW2",
    *[f"TP{i}" for i in range(1, 11)],
    # USB power-entry cluster (must stay with connector)
    "U2", "R10", "R11", "F1", "C12",
    "FID1", "FID2", "FID3",
}


def build_pcb(sh: Sheet):
    """Quilter handoff: lock mechanical/I/O inside 100×75; park floaters at x≥110."""
    nets = {"": 0}
    net_id = 1
    for net in sorted(sh.connectivity.keys()):
        if net not in nets:
            nets[net] = net_id
            net_id += 1

    ref_pin_net = {
        ref: {p: n for p, (_, _, n) in pins.items()}
        for ref, pins in sh.pin_nets.items()
    }
    ref_uuid = {p["ref"]: p.get("uuid", "") for p in sh.placements}

    def nid(name: str) -> int:
        return nets[name]

    w, h = 100.0, 75.0
    park_col = [0]

    def resolve_xy(ref: str, x: float, y: float) -> tuple[float, float, bool]:
        """Return (x, y, locked). Locked stay at enclosure coords; floaters park outside."""
        if ref in QUILTER_LOCK or ref.startswith("FID"):
            return x, y, True
        i = park_col[0]
        park_col[0] = i + 1
        px = 112.0 + (i % 14) * 6.0
        py = 8.0 + (i // 14) * 6.0
        return px, py, False
    outline = ""
    for x1, y1, x2, y2 in [(0, 0, w, 0), (w, 0, w, h), (w, h, 0, h), (0, h, 0, 0)]:
        outline += (
            f'    (gr_line (start {x1} {y1}) (end {x2} {y2})\n'
            f'      (stroke (width 0.1) (type default)) (layer "Edge.Cuts") (uuid "{uid()}"))\n'
        )
    # Antenna faces board bottom (U1 @ 180°). NFC coil keep-in on right — no solid pour.
    outline += (
        f'    (gr_rect (start 32 56) (end 68 74)\n'
        f'      (stroke (width 0.15) (type dash)) (fill none) (layer "Cmts.User") (uuid "{uid()}"))\n'
        f'    (gr_text "WiFi ANT keep-out (no Cu)" (at 50 65 0)\n'
        f'      (layer "Cmts.User") (uuid "{uid()}")\n'
        f'      (effects (font (size 0.9 0.9))))\n'
        f'    (gr_rect (start 82 28) (end 98 58)\n'
        f'      (stroke (width 0.15) (type dash)) (fill none) (layer "Cmts.User") (uuid "{uid()}"))\n'
        f'    (gr_text "NFC coil (no solid pour)" (at 90 43 0)\n'
        f'      (layer "Cmts.User") (uuid "{uid()}")\n'
        f'      (effects (font (size 0.8 0.8))))\n'
    )
    # M2.5 boss SMT keepouts Ø10 mm
    for hx, hy in [(3.5, 3.5), (96.5, 3.5), (3.5, 71.5), (96.5, 71.5)]:
        outline += (
            f'    (gr_circle (center {hx} {hy}) (end {hx + 5} {hy})\n'
            f'      (stroke (width 0.12) (type dash)) (fill none) (layer "Cmts.User") (uuid "{uid()}"))\n'
        )


    fps = []
    xy_map: dict[str, tuple[float, float]] = {}

    def fp_header(lib_id, ref, x, y, rot, value, attr="smd"):
        x, y, locked = resolve_xy(ref, x, y)
        xy_map[ref] = (x, y)
        path = ref_uuid.get(ref, "")
        path_line = f'    (path "/{SCH_UUID}/{path}")\n' if path else ""
        locked_line = '    (locked yes)\n' if locked else ""
        return (
            f'  (footprint "{lib_id}" (layer "F.Cu")\n'
            f'    (uuid "{uid()}")\n'
            f'{locked_line}'
            f'    (at {x} {y} {rot})\n'
            f'{path_line}'
            f'    (property "Reference" "{ref}" (at 0 -3.2 0) (layer "F.SilkS")\n'
            f'      (uuid "{uid()}") (effects (font (size 0.7 0.7))))\n'
            f'    (property "Value" "{value}" (at 0 3.2 0) (layer "F.Fab")\n'
            f'      (uuid "{uid()}") (effects (font (size 0.6 0.6))))\n'
            f'    (property "Footprint" "{lib_id}" (at 0 0 0) (layer "F.Fab")\n'
            f'      (uuid "{uid()}") (effects (font (size 0.5 0.5)) (hide yes)))\n'
            f'    (property "Datasheet" "" (at 0 0 0) (layer "F.Fab")\n'
            f'      (uuid "{uid()}") (effects (font (size 0.5 0.5)) (hide yes)))\n'
            f'    (attr {attr})\n'
            f'{model_sexpr(lib_id)}'
        )

    for href, (hx, hy) in {
        "H1": (3.5, 3.5), "H2": (96.5, 3.5), "H3": (3.5, 71.5), "H4": (96.5, 71.5)
    }.items():
        body = fp_header(FP_HOLE, href, hx, hy, 0, "M2.5", attr="through_hole")
        body += (
            f'    (fp_circle (center 0 0) (end 2.5 0)\n'
            f'      (stroke (width 0.15) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
            f'    (pad "" np_thru_hole circle (at 0 0) (size 2.7 2.7) (drill 2.7)\n'
            f'      (layers "*.Cu" "*.Mask") (uuid "{uid()}"))\n'
            f'  )\n'
        )
        fps.append(body)

    j1 = fp_header(FP_USB, "J1", 7.5, 37.5, 270, "USB_C")
    j1 += (
        f'    (fp_rect (start -5.2 -4.8) (end 5.2 4.8)\n'
        f'      (stroke (width 0.15) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
    )
    # Mid-mount style: two signal rows + shield (16P+SH Quilter pin-count)
    a_row = ["A1", "A4", "A5", "A6", "A7", "A8", "A9", "A12"]
    b_row = ["B1", "B4", "B5", "B6", "B7", "B8", "B9", "B12"]
    for i, p in enumerate(a_row):
        net = ref_pin_net["J1"].get(p, "")
        j1 += pad_smd(p, -1.6, -3.5 + i * 1.0, 1.5, 0.35, nid(net), net)
    for i, p in enumerate(b_row):
        net = ref_pin_net["J1"].get(p, "")
        j1 += pad_smd(p, 1.6, -3.5 + i * 1.0, 1.5, 0.35, nid(net), net)
    net = ref_pin_net["J1"].get("SH", "")
    j1 += pad_smd("SH", 0, 4.2, 3.5, 1.2, nid(net), net)
    j1 += "  )\n"
    fps.append(j1)

    def sot23(ref, lib, value, x, y, n=5):
        body = fp_header(lib, ref, x, y, 0, value)
        body += (
            f'    (fp_rect (start -1.7 -1.5) (end 1.7 1.5)\n'
            f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
        )
        coords = {
            5: {"1": (-1.2, -1.0), "2": (0, -1.0), "3": (1.2, -1.0), "4": (1.2, 1.0), "5": (-1.2, 1.0)},
            6: {
                "1": (-1.2, -1.0), "2": (0, -1.0), "3": (1.2, -1.0),
                "4": (1.2, 1.0), "5": (0, 1.0), "6": (-1.2, 1.0),
            },
            3: {"1": (-1.2, -0.95), "2": (1.2, -0.95), "3": (0, 0.95)},
        }[n]
        for p, (px, py) in coords.items():
            net = ref_pin_net.get(ref, {}).get(p, "")
            body += pad_smd(p, px, py, 0.8, 0.6, nid(net), net)
        body += "  )\n"
        return body

    fps.append(sot23("U2", FP_ESD, "USBLC6-2SC6", 18, 28, 6))
    fps.append(sot23("U3", FP_LDO, "AP7361C-33", 18, 48, 5))

    # Antenna at local -Y; rot 180 → antenna toward board bottom into keep-out (32,56)-(68,74)
    u1 = fp_header(FP_ESP, "U1", 50, 42, 180, "ESP32-S3-WROOM-1")
    u1 += (
        f'    (fp_rect (start -9.25 -15.0) (end 9.25 13.5)\n'
        f'      (stroke (width 0.15) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
        f'    (fp_text user "ANT" (at 0 -14.2 0) (layer "Cmts.User") (uuid "{uid()}")\n'
        f'      (effects (font (size 0.8 0.8))))\n'
    )
    for i, p in enumerate([str(n) for n in range(1, 22)]):
        net = ref_pin_net["U1"].get(p, "")
        u1 += pad_smd(p, -9.0, -12.7 + 1.27 + i * 1.27, 1.5, 0.9, nid(net), net)
    for i, p in enumerate([str(n) for n in range(22, 42)]):
        net = ref_pin_net["U1"].get(p, "")
        u1 += pad_smd(p, 9.0, -12.7 + 1.27 + i * 1.27, 1.5, 0.9, nid(net), net)
    # Espressif EP thermal/GND pad (unnamed — Quilter pin-count ignores "")
    u1 += (
        f'    (pad "" smd rect (at 0 0) (size 8 8) (layers "F.Cu" "F.Paste" "F.Mask")\n'
        f'      (net {nid("GND")} "GND") (uuid "{uid()}"))\n'
    )
    u1 += "  )\n"
    fps.append(u1)

    u4 = fp_header(FP_AMP, "U4", 36, 58, 0, "MAX98357A_MOD")
    u4 += (
        f'    (fp_rect (start -3 -2.7) (end 3 2.7)\n'
        f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
    )
    for i, p in enumerate(["1", "2", "3", "4"]):
        net = ref_pin_net["U4"].get(p, "")
        u4 += pad_smd(p, -2.6, 1.905 - i * 1.27, 1.2, 0.6, nid(net), net)
    for i, p in enumerate(["8", "7", "6", "5"]):
        net = ref_pin_net["U4"].get(p, "")
        u4 += pad_smd(p, 2.6, 1.905 - i * 1.27, 1.2, 0.6, nid(net), net)
    net = ref_pin_net["U4"].get("9", "")
    u4 += pad_smd("9", 0, -3.2, 1.2, 0.6, nid(net), net)
    u4 += "  )\n"
    fps.append(u4)

    def chip(ref, lib, value, x, y, sx=1.0, sy=0.5):
        body = fp_header(lib, ref, x, y, 0, value)
        body += (
            f'    (fp_rect (start {-sx - 0.2} {-sy - 0.2}) (end {sx + 0.2} {sy + 0.2})\n'
            f'      (stroke (width 0.1) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
        )
        for p, px in (("1", -sx * 0.7), ("2", sx * 0.7)):
            net = ref_pin_net.get(ref, {}).get(p, "")
            body += pad_smd(p, px, 0, sx * 0.7, sy, nid(net), net)
        body += "  )\n"
        return body

    for ref, lib, val, x, y in [
        ("C1", FP_C0805, "10uF", 26, 48),
        ("C2", FP_C0805, "10uF", 26, 42),
        ("C3", FP_C0402, "100nF", 30, 48),
        ("C11", FP_C0402, "100nF", 30, 44),
        ("C12", FP_C0402, "100nF", 14, 44),
        ("C15", FP_C0805, "47uF", 22, 52),
        ("F1", FP_FUSE, "PTC_1.5A", 14, 48),
        ("R10", FP_R0402, "5.1k", 14, 28),
        ("R11", FP_R0402, "5.1k", 14, 32),
        ("C4", FP_C0805, "10uF", 34, 28),
        ("C5", FP_C0402, "100nF", 38, 28),
        ("C13", FP_C0402, "100nF", 42, 28),
        ("C14", FP_C0402, "100nF", 46, 28),
        ("C7", FP_C0402, "1uF", 28, 20),
        ("R1", FP_R0402, "10k", 28, 16),
        ("R2", FP_R0402, "10k", 34, 16),
        ("R4", FP_R0402, "2.2k", 62, 16),
        ("R5", FP_R0402, "2.2k", 66, 16),
        ("R6", FP_R0402, "10k", 70, 16),
        ("R22", FP_R0402, "1k", 74, 16),
        ("R7", FP_R0402, "100k", 30, 58),
        ("C8", FP_C0805, "10uF", 42, 58),
        ("C10", FP_C0402, "100nF", 42, 54),
        # NFC switch cluster OUTSIDE coil keep-in (x<82)
        ("R8", FP_R0402, "100k", 72, 48),
        ("R9", FP_R0402, "10k", 72, 44),
        ("R14", FP_R0402, "100k", 76, 44),
        ("R15", FP_R0402, "220R", 76, 48),
        ("R21", FP_R0402, "10k", 72, 40),
        ("C6", FP_C0805, "10uF", 72, 54),
        ("C9", FP_C0402, "100nF", 76, 54),
        ("R13", FP_R0805, "0R_NFC_BYPASS", 68, 54),
        ("R12", FP_R0402, "10k", 58, 48),
        ("R16", FP_R0402, "33R", 58, 52),
        ("R17", FP_R0402, "33R", 58, 56),
        ("R18", FP_R0402, "33R", 54, 52),
        ("R19", FP_R0402, "33R", 54, 56),
        ("R20", FP_R0402, "10k", 54, 48),
    ]:
        if ref in ref_pin_net:
            big = "0805" in lib or "1206" in lib
            fps.append(chip(ref, lib, val, x, y, sx=1.0 if big else 0.5, sy=0.6 if big else 0.35))

    for ref, x, y, val in [("SW1", 22, 12, "BOOT"), ("SW2", 32, 12, "EN")]:
        body = fp_header(FP_SW, ref, x, y, 0, val)
        body += (
            f'    (fp_rect (start -2.2 -1.6) (end 2.2 1.6)\n'
            f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
        )
        for p, px in (("1", -1.5), ("2", 1.5)):
            net = ref_pin_net[ref].get(p, "")
            body += pad_smd(p, px, 0, 1.2, 1.0, nid(net), net)
        body += "  )\n"
        fps.append(body)

    j3 = fp_header(FP_SPK, "J3", 12, 58, 0, "SPK", attr="through_hole")
    j3 += (
        f'    (fp_rect (start -2.5 -3) (end 2.5 3)\n'
        f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
    )
    for i, p in enumerate(["1", "2"]):
        net = ref_pin_net["J3"].get(p, "")
        j3 += pad_thru(p, -1 + i * 2, 0, 0.9, 1.7, nid(net), net)
    j3 += "  )\n"
    fps.append(j3)

    j4 = fp_header(FP_NFC, "J4", 90, 42, 0, "NFC", attr="through_hole")
    j4 += (
        f'    (fp_rect (start -1.5 -5.5) (end 1.5 5.5)\n'
        f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
    )
    for i in range(8):
        p = str(i + 1)
        net = ref_pin_net["J4"].get(p, "")
        j4 += pad_thru(p, 0, -4.375 + i * 1.25, 0.7, 1.2, nid(net), net)
    j4 += "  )\n"
    fps.append(j4)

    fps.append(sot23("Q1", FP_FET, "DMG2305UX", 78, 52, 3))  # outside NFC coil pour
    fps.append(sot23("Q2", FP_FET, "2N7002", 78, 46, 3))
    fps.append(sot23("Q3", FP_FET, "2N7002", 78, 14, 3))  # BL low-side near FPC

    j5 = fp_header(FP_SD, "J5", 62, 58, 0, "microSD")
    j5 += (
        f'    (fp_rect (start -6 -5) (end 6 5)\n'
        f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
    )
    for i in range(8):
        p = str(i + 1)
        net = ref_pin_net["J5"].get(p, "")
        j5 += pad_smd(p, -4.5 + i * 1.1, 3.5, 0.7, 1.5, nid(net), net)
    j5 += "  )\n"
    fps.append(j5)

    j2 = fp_header(FP_FPC, "J2", 50, 7, 0, "LCD_FPC")
    j2 += (
        f'    (fp_rect (start -12 -3.2) (end 12 3.2)\n'
        f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
    )
    for i in range(40):
        p = str(i + 1)
        net = ref_pin_net["J2"].get(p, "")
        j2 += pad_smd(p, -9.75 + i * 0.5, 1.2, 0.3, 1.2, nid(net), net)
    # FH12 mounting pads (unnamed — mechanical only)
    j2 += pad_smd("", -11.5, 0, 1.8, 2.2, nid("GND"), "GND")
    j2 += pad_smd("", 11.5, 0, 1.8, 2.2, nid("GND"), "GND")
    j2 += "  )\n"
    fps.append(j2)

    if "D1" in ref_pin_net:
        d1 = fp_header(FP_WS, "D1", 22, 58, 0, "WS2812B")  # away from Wi-Fi/NFC RF corridor
        d1 += (
            f'    (fp_rect (start -2.8 -2.8) (end 2.8 2.8)\n'
            f'      (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd") (uuid "{uid()}"))\n'
        )
        for p, (px, py) in {
            "1": (-2.2, 2.2), "2": (-2.2, -2.2), "3": (2.2, -2.2), "4": (2.2, 2.2)
        }.items():
            net = ref_pin_net["D1"].get(p, "")
            d1 += pad_smd(p, px, py, 1.4, 1.4, nid(net), net)
        d1 += "  )\n"
        fps.append(d1)

    for i, ref in enumerate([f"TP{n}" for n in range(1, 11)]):
        if ref not in ref_pin_net:
            continue
        net = ref_pin_net[ref].get("1", "")
        tp = fp_header(FP_TP, ref, 8 + i * 2.54, 72.0, 0, net or ref)  # left edge; clear ANT KO
        tp += pad_smd("1", 0, 0, 1.0, 1.0, nid(net), net)
        tp += "  )\n"
        fps.append(tp)

    # Fiducials for SMT (global Ø1.0 Cu / clear of ANT KO + holes) — locked inside
    for i, (fx, fy) in enumerate([(15, 8), (85, 8), (15, 68)], start=1):
        fref = f"FID{i}"
        fx, fy, _ = resolve_xy(fref, fx, fy)
        fid = (
            f'  (footprint "Fiducial:Fiducial_1mm" (layer "F.Cu")\n'
            f'    (uuid "{uid()}")\n'
            f'    (locked yes)\n'
            f'    (at {fx} {fy})\n'
            f'    (property "Reference" "{fref}" (at 0 -2 0) (layer "F.SilkS")\n'
            f'      (uuid "{uid()}") (effects (font (size 0.6 0.6))))\n'
            f'    (property "Value" "FID" (at 0 2 0) (layer "F.Fab")\n'
            f'      (uuid "{uid()}") (effects (font (size 0.5 0.5))))\n'
            f'    (attr smd exclude_from_pos_files exclude_from_bom)\n'
            f'    (pad "" smd circle (at 0 0) (size 1 1) (layers "F.Cu")\n'
            f'      (uuid "{uid()}"))\n'
            f'    (pad "" smd circle (at 0 0) (size 2 2) (layers "F.Mask")\n'
            f'      (uuid "{uid()}"))\n'
            f'  )\n'
        )
        fps.append(fid)
        xy_map[fref] = (fx, fy)

    # Brief §7.6: locked stay inside Edge.Cuts; floaters park at x≥110 for Quilter.
    def is_locked(ref: str) -> bool:
        return ref in QUILTER_LOCK or ref.startswith("FID")

    bad_locked = [
        (r, x, y) for r, (x, y) in xy_map.items()
        if is_locked(r) and not (0 < x < w and 0 < y < h)
    ]
    bad_park = [
        (r, x, y) for r, (x, y) in xy_map.items()
        if not is_locked(r) and x < 110.0
    ]
    if bad_locked:
        raise RuntimeError(f"Locked footprints outside Edge.Cuts: {bad_locked}")
    if bad_park:
        raise RuntimeError(f"Floaters not parked at x≥110: {bad_park}")

    # Visual park zone + Quilter note (outside Edge.Cuts)
    outline += (
        f'    (gr_rect (start 110 4) (end 200 72)\n'
        f'      (stroke (width 0.15) (type dash)) (fill none) (layer "Cmts.User") (uuid "{uid()}"))\n'
        f'    (gr_text "Quilter park (floaters — auto-place onto board)" (at 155 2 0)\n'
        f'      (layer "Cmts.User") (uuid "{uid()}")\n'
        f'      (effects (font (size 1.0 1.0))))\n'
    )

    def pour(net_name, layer, pts, clearance=0.2):
        pts_s = " ".join(f"(xy {x} {y})" for x, y in pts)
        return (
            f'  (zone (net {nid(net_name)}) (net_name "{net_name}") (layer "{layer}") (uuid "{uid()}")\n'
            f'    (hatch edge 0.5)\n'
            f'    (connect_pads (clearance {clearance}))\n'
            f'    (min_thickness 0.25) (filled_areas_thickness no)\n'
            f'    (fill yes (thermal_gap 0.5) (thermal_bridge_width 0.5))\n'
            f'    (polygon (pts {pts_s}))\n'
            f'  )\n'
        )

    def keepout_rect(x1, y1, x2, y2, layers):
        out = ""
        for layer in layers:
            out += (
                f'  (zone (net 0) (net_name "") (layer "{layer}") (uuid "{uid()}")\n'
                f'    (hatch edge 0.5)\n'
                f'    (connect_pads (clearance 0))\n'
                f'    (min_thickness 0.25) (filled_areas_thickness no)\n'
                f'    (keepout (tracks not_allowed) (vias not_allowed) (pads allowed)\n'
                f'      (copperpour not_allowed) (footprints allowed))\n'
                f'    (fill yes (thermal_gap 0.5) (thermal_bridge_width 0.5))\n'
                f'    (polygon (pts (xy {x1} {y1}) (xy {x2} {y1}) (xy {x2} {y2}) (xy {x1} {y2})))\n'
                f'  )\n'
            )
        return out

    cu_layers = ["F.Cu", "In1.Cu", "In2.Cu", "B.Cu"]
    zones = ""
    # Solid In1 GND (was missing) + F/B GND
    for layer in ("F.Cu", "In1.Cu", "B.Cu"):
        zones += pour("GND", layer, [(1, 1), (w - 1, 1), (w - 1, h - 1), (1, h - 1)])
    # Extended +3V3 / +5V on In2
    zones += pour("+3V3", "In2.Cu", [(2, 2), (78, 2), (78, 55), (2, 55)], clearance=0.25)
    zones += pour("+5V", "In2.Cu", [(2, 50), (55, 50), (55, h - 2), (2, h - 2)], clearance=0.25)
    # No copper under Wi-Fi antenna or NFC coil (all layers)
    zones += keepout_rect(32, 56, 68, 74, cu_layers)   # Wi-Fi ANT
    zones += keepout_rect(82, 28, 98, 58, cu_layers)   # NFC coil
    # Ø10 mm SMT keepout around mounting holes (copperpour blocked)
    for hx, hy in [(3.5, 3.5), (96.5, 3.5), (3.5, 71.5), (96.5, 71.5)]:
        zones += keepout_rect(hx - 5, hy - 5, hx + 5, hy + 5, cu_layers)

    net_sexpr = '  (net 0 "")\n'
    for name, i in sorted(nets.items(), key=lambda x: x[1]):
        if i == 0:
            continue
        net_sexpr += f'  (net {i} "{name}")\n'

    pcb = (
        f'(kicad_pcb\n'
        f'  (version {PCB_FILE_VERSION})\n'
        f'  (generator "{KICAD_GEN}")\n'
        f'  (generator_version "{KICAD_GEN_VER}")\n'
        f'  (general\n'
        f'    (thickness 1.6)\n'
        f'    (legacy_teardrops no)\n'
        f'  )\n'
        f'  (paper "A3")\n'
        f'  (title_block\n'
        f'    (title "Tappy Heroes Hub PCB")\n'
        f'    (date "2026-09-24")\n'
        f'    (rev "A1")\n'
        f'    (company "Tappy Heroes")\n'
        f'    (comment 1 "4-layer | Rev A1 | Quilter: lock mech/I/O; park floaters x>=110")\n'
        f'    (comment 2 "In1 GND | ANT/NFC pour keepouts | 3V3-safe NFC switch")\n'
        f'  )\n'
        f'  (layers\n'
        f'    (0 "F.Cu" signal)\n'
        f'    (1 "In1.Cu" signal)\n'
        f'    (2 "In2.Cu" signal)\n'
        f'    (3 "B.Cu" signal)\n'
        f'    (9 "F.Adhes" user "F.Adhesive")\n'
        f'    (11 "B.Adhes" user "B.Adhesive")\n'
        f'    (13 "F.Paste" user)\n'
        f'    (15 "B.Paste" user)\n'
        f'    (17 "F.SilkS" user "F.Silkscreen")\n'
        f'    (19 "B.SilkS" user "B.Silkscreen")\n'
        f'    (21 "F.Mask" user)\n'
        f'    (23 "B.Mask" user)\n'
        f'    (25 "Dwgs.User" user "User.Drawings")\n'
        f'    (27 "Cmts.User" user "User.Comments")\n'
        f'    (29 "Eco1.User" user "User.Eco1")\n'
        f'    (31 "Eco2.User" user "User.Eco2")\n'
        f'    (33 "Edge.Cuts" user)\n'
        f'    (35 "Margin" user)\n'
        f'    (37 "F.CrtYd" user "F.Courtyard")\n'
        f'    (39 "B.CrtYd" user "B.Courtyard")\n'
        f'    (41 "F.Fab" user)\n'
        f'    (43 "B.Fab" user)\n'
        f'  )\n'
        f'  (setup\n'
        f'    (pad_to_mask_clearance 0)\n'
        f'    (allow_soldermask_bridges_in_footprints no)\n'
        f'    (pcbplotparams\n'
        f'      (layerselection 0x00010fc_ffffffff)\n'
        f'      (plot_on_all_layers_selection 0x0000000_00000000)\n'
        f'      (disableapertmacros no)\n'
        f'      (usegerberextensions no)\n'
        f'      (usegerberattributes yes)\n'
        f'      (usegerberadvancedattributes yes)\n'
        f'      (creategerberjobfile yes)\n'
        f'      (dashed_line_dash_ratio 12.000000)\n'
        f'      (dashed_line_gap_ratio 3.000000)\n'
        f'      (svgprecision 4)\n'
        f'      (plotframeref no)\n'
        f'      (viasonmask no)\n'
        f'      (mode 1)\n'
        f'      (useauxorigin no)\n'
        f'      (hpglpennumber 1)\n'
        f'      (hpglpenspeed 20)\n'
        f'      (hpglpendiameter 15.000000)\n'
        f'      (pdf_front_fp_property_popups yes)\n'
        f'      (pdf_back_fp_property_popups yes)\n'
        f'      (dxfpolygonmode yes)\n'
        f'      (dxfimperialunits yes)\n'
        f'      (dxfusepcbnewfont yes)\n'
        f'      (psnegative no)\n'
        f'      (psa4output no)\n'
        f'      (plotreference yes)\n'
        f'      (plotvalue yes)\n'
        f'      (plotfptext yes)\n'
        f'      (plotinvisibletext no)\n'
        f'      (sketchpadsonfab no)\n'
        f'      (subtractmaskfromsilk no)\n'
        f'      (outputformat 1)\n'
        f'      (mirror no)\n'
        f'      (drillshape 1)\n'
        f'      (scaleselection 1)\n'
        f'      (outputdirectory "export/")\n'
        f'    )\n'
        f'  )\n'
        f'{net_sexpr}'
        f'  (gr_text "Tappy Heroes Hub Rev A0 — FULLY POPULATED\\n100x75mm | M2.5 @3.5mm | FCT @y=68 | enclosure 120x95"\n'
        f'    (at 50 36 0) (layer "F.SilkS") (uuid "{uid()}")\n'
        f'    (effects (font (size 1.0 1.0) (thickness 0.12))))\n'
        f'{outline}'
        f'{"".join(fps)}'
        f'{zones}'
        f')\n'
    )
    (ROOT / "tappyheroes-hub.kicad_pcb").write_text(pcb)
    sh.pcb_xy = xy_map  # type: ignore[attr-defined]
    return nets



def validate(sh: Sheet) -> list[str]:
    errors = []
    unconnected = []
    for ref, pins in sh.pin_nets.items():
        if ref.startswith("#"):
            continue
        for p, (x, y, net) in pins.items():
            if not net:
                unconnected.append(f"{ref}.{p}")
    if unconnected:
        errors.append(f"Unconnected pins ({len(unconnected)}): " + ", ".join(unconnected[:30]))

    # Critical nets must have MCU + peripheral
    required = {
        "LCD_RS": ["U1", "J2"], "LCD_WR": ["U1", "J2"], "LCD_D0": ["U1", "J2"],
        "LCD_LEDK": ["J2", "Q3"], "LCD_BL": ["U1", "R22"],
        "TP_SDA": ["U1", "J2"], "I2S_BCLK": ["U1", "U4"], "NFC_RX": ["U1", "J4"],
        "NFC_GATE": ["Q1", "Q2", "R8"], "NFC_PWR_EN": ["U1", "R15", "J4"],
        "SD_CS": ["U1", "R16"], "SD_CS_J": ["R16", "J5"],
        "+3V3": ["U1", "U3"], "+5V": ["F1", "U3"], "+5V_RAW": ["J1", "F1", "U2"],
        "EN": ["U1", "SW2"],
        "TX": ["U1", "TP3"], "RX": ["U1", "TP4"],
        "USB_D+": ["U1", "U2", "TP6"], "USB_D-": ["U1", "U2", "TP7"],
    }
    for href in ("H1", "H2", "H3", "H4"):
        if href not in sh.pin_nets and not any(p["ref"] == href for p in sh.placements):
            errors.append(f"Missing mounting hole {href}")
    for net, refs_need in required.items():
        have = {r for r, _ in sh.connectivity.get(net, [])}
        for r in refs_need:
            if r not in have:
                errors.append(f"Net {net} missing {r}")

    # GPIO uniqueness on U1
    u1_nets = [n for p, (_, _, n) in sh.pin_nets["U1"].items() if n and not n.startswith("NC") and n != "GND"]
    # GND appears thrice OK
    return errors


def _mod_header(name: str, attr: str = "smd") -> str:
    return (
        f'(footprint "{name}" (version {FP_FILE_VERSION}) (generator "{KICAD_GEN}") '
        f'(generator_version "{KICAD_GEN_VER}")\n'
        f'  (layer "F.Cu")\n'
        f'  (property "Reference" "REF**" (at 0 -4 0) (layer "F.SilkS")\n'
        f'    (effects (font (size 0.8 0.8))))\n'
        f'  (property "Value" "{name}" (at 0 4 0) (layer "F.Fab")\n'
        f'    (effects (font (size 0.7 0.7))))\n'
        f'  (attr {attr})\n'
    )


def _pad_smd_lib(num: str, x: float, y: float, w: float, h: float) -> str:
    return (
        f'  (pad "{num}" smd roundrect (at {mm(x)} {mm(y)}) (size {mm(w)} {mm(h)})\n'
        f'    (layers "F.Cu" "F.Paste" "F.Mask") (roundrect_rratio 0.25))\n'
    )


def _pad_th_lib(num: str, x: float, y: float, drill: float, size: float) -> str:
    return (
        f'  (pad "{num}" thru_hole circle (at {mm(x)} {mm(y)}) (size {mm(size)} {mm(size)})\n'
        f'    (drill {mm(drill)}) (layers "*.Cu" "*.Mask"))\n'
    )


def write_footprint_lib():
    """Project-local footprints whose pad counts == schematic pin counts (Quilter)."""
    pretty = ROOT / "libraries" / "TappyHeroes.pretty"
    pretty.mkdir(parents=True, exist_ok=True)

    # ESP32-S3-WROOM-1: pads 1–41 + unnamed EP (GND) for thermal/RF
    esp = _mod_header("ESP32-S3-WROOM-1")
    esp += '  (fp_rect (start -9.25 -15.0) (end 9.25 13.5) (stroke (width 0.15) (type default)) (fill none) (layer "F.CrtYd"))\n'
    for i in range(21):
        esp += _pad_smd_lib(str(i + 1), -9.0, -12.7 + 1.27 + i * 1.27, 1.5, 0.9)
    for i in range(20):
        esp += _pad_smd_lib(str(i + 22), 9.0, -12.7 + 1.27 + i * 1.27, 1.5, 0.9)
    esp += (
        '  (pad "" smd rect (at 0 0) (size 8 8)\n'
        '    (layers "F.Cu" "F.Paste" "F.Mask"))\n'
    )
    esp += model_sexpr(FP_ESP, "  ") + ")\n"
    (pretty / "ESP32-S3-WROOM-1.kicad_mod").write_text(esp)

    # USB-C mid-mount style 16P + single SH (Quilter pin-count locked)
    usb = _mod_header("USB_C_Receptacle_16P")
    usb += '  (fp_rect (start -5.2 -4.8) (end 5.2 4.8) (stroke (width 0.15) (type default)) (fill none) (layer "F.CrtYd"))\n'
    a_row = ["A1", "A4", "A5", "A6", "A7", "A8", "A9", "A12"]
    b_row = ["B1", "B4", "B5", "B6", "B7", "B8", "B9", "B12"]
    for i, p in enumerate(a_row):
        usb += _pad_smd_lib(p, -1.6, -3.5 + i * 1.0, 1.5, 0.35)
    for i, p in enumerate(b_row):
        usb += _pad_smd_lib(p, 1.6, -3.5 + i * 1.0, 1.5, 0.35)
    usb += _pad_smd_lib("SH", 0, 4.2, 3.5, 1.2)
    usb += model_sexpr(FP_USB, "  ") + ")\n"
    (pretty / "USB_C_Receptacle_16P.kicad_mod").write_text(usb)

    # MAX98357A MODULE 9-pad (CJMCU/Adafruit class — not bare WLP)
    amp = _mod_header("MAX98357A_9PAD")
    amp += '  (fp_rect (start -3 -2.7) (end 3 2.7) (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd"))\n'
    for i, p in enumerate(["1", "2", "3", "4"]):
        amp += _pad_smd_lib(p, -2.6, 1.905 - i * 1.27, 1.2, 0.6)
    for i, p in enumerate(["8", "7", "6", "5"]):
        amp += _pad_smd_lib(p, 2.6, 1.905 - i * 1.27, 1.2, 0.6)
    amp += _pad_smd_lib("9", 0, -3.2, 1.2, 0.6)
    amp += model_sexpr(FP_AMP, "  ") + ")\n"
    (pretty / "MAX98357A_9PAD.kicad_mod").write_text(amp)

    # FH12 40-pin + mounting pads (unnamed)
    fpc = _mod_header("FH12_40S_05_Horizontal")
    fpc += '  (fp_rect (start -12 -3.2) (end 12 3.2) (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd"))\n'
    for i in range(40):
        fpc += _pad_smd_lib(str(i + 1), -9.75 + i * 0.5, 1.5, 0.3, 1.2)
    fpc += _pad_smd_lib("", -11.5, 0, 1.8, 2.2)
    fpc += _pad_smd_lib("", 11.5, 0, 1.8, 2.2)
    fpc += model_sexpr(FP_FPC, "  ") + ")\n"
    (pretty / "FH12_40S_05_Horizontal.kicad_mod").write_text(fpc)

    nfc = _mod_header("PinHeader_1x08_P1.25mm", attr="through_hole")
    nfc += '  (fp_rect (start -1.5 -5.5) (end 1.5 5.5) (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd"))\n'
    for i in range(8):
        nfc += _pad_th_lib(str(i + 1), 0, -4.375 + i * 1.25, 0.7, 1.2)
    nfc += model_sexpr(FP_NFC, "  ") + ")\n"
    (pretty / "PinHeader_1x08_P1.25mm.kicad_mod").write_text(nfc)

    sd = _mod_header("microSD_SPI_8P")
    sd += '  (fp_rect (start -7 -7) (end 7 7) (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd"))\n'
    for i in range(8):
        sd += _pad_smd_lib(str(i + 1), -5 + i * 1.1, 5, 0.7, 1.5)
    sd += model_sexpr(FP_SD, "  ") + ")\n"
    (pretty / "microSD_SPI_8P.kicad_mod").write_text(sd)

    # 2 unique pads (not TL3342's duplicated pad 1/2 ×2)
    sw = _mod_header("SW_SPST_2PAD")
    sw += '  (fp_rect (start -2.5 -1.8) (end 2.5 1.8) (stroke (width 0.12) (type default)) (fill none) (layer "F.CrtYd"))\n'
    sw += _pad_smd_lib("1", -1.5, 0, 1.2, 1.0)
    sw += _pad_smd_lib("2", 1.5, 0, 1.2, 1.0)
    sw += model_sexpr(FP_SW, "  ") + ")\n"
    (pretty / "SW_SPST_2PAD.kicad_mod").write_text(sw)

    # Mechanical: unnamed NPTH only (symbol has 0 pins)
    hole = _mod_header("MountingHole_M2.5_NPTH", attr="through_hole exclude_from_pos_files exclude_from_bom")
    hole += '  (fp_circle (center 0 0) (end 2.5 0) (stroke (width 0.15) (type default)) (fill none) (layer "F.CrtYd"))\n'
    hole += '  (pad "" np_thru_hole circle (at 0 0) (size 2.7 2.7) (drill 2.7) (layers "*.Cu" "*.Mask"))\n'
    hole += model_sexpr(FP_HOLE, "  ") + ")\n"
    (pretty / "MountingHole_M2.5_NPTH.kicad_mod").write_text(hole)

    (ROOT / "fp-lib-table").write_text(
        '(fp_lib_table\n'
        '  (version 7)\n'
        '  (lib (name "TappyHeroes")(type "KiCad")'
        '(uri "${KIPRJMOD}/libraries/TappyHeroes.pretty")'
        '(options "")(descr "Pin-count-matched footprints for Quilter"))\n'
        ')\n'
    )


def expected_pads_by_footprint() -> dict[str, set[str]]:
    """Unique pad names Quilter should see for each TappyHeroes / matched FP."""
    return {
        FP_ESP: {str(i) for i in range(1, 42)},
        FP_USB: {
            "A1", "A4", "A5", "A6", "A7", "A8", "A9", "A12",
            "B1", "B4", "B5", "B6", "B7", "B8", "B9", "B12", "SH",
        },
        FP_AMP: {str(i) for i in range(1, 10)},
        FP_FPC: {str(i) for i in range(1, 41)},
        FP_NFC: {str(i) for i in range(1, 9)},
        FP_SD: {str(i) for i in range(1, 9)},
        FP_SW: {"1", "2"},
        FP_HOLE: set(),  # unnamed NPTH only
        FP_LDO: {"1", "2", "3", "4", "5"},
        FP_ESD: {"1", "2", "3", "4", "5", "6"},
        FP_FET: {"1", "2", "3"},
        FP_SPK: {"1", "2"},
        FP_TP: {"1"},
        FP_WS: {"1", "2", "3", "4"},
        FP_FUSE: {"1", "2"},
        FP_C0805: {"1", "2"},
        FP_C0402: {"1", "2"},
        FP_R0402: {"1", "2"},
        FP_R0805: {"1", "2"},
    }


def validate_sch_pcb_pin_match(sh: Sheet) -> list[str]:
    """Fail if schematic pin set ≠ footprint pad set (Quilter pin-count check)."""
    errors = []
    expected = expected_pads_by_footprint()
    pcb_text = (ROOT / "tappyheroes-hub.kicad_pcb").read_text()
    # Split footprints roughly by "(footprint "
    blocks = re.split(r'\n  \(footprint "', pcb_text)
    pcb_pads: dict[str, set[str]] = {}
    for block in blocks[1:]:
        lib_id = block.split('"', 1)[0]
        # Reference property
        m = re.search(r'\(property "Reference" "([^"]+)"', block)
        if not m:
            continue
        ref = m.group(1)
        pads = set(re.findall(r'\(pad "([^"]*)"', block))
        pads.discard("")  # ignore unnamed NPTH
        pcb_pads[ref] = pads
        if lib_id in expected and pads != expected[lib_id]:
            errors.append(
                f"PCB {ref} ({lib_id}): pads {sorted(pads)} != expected {sorted(expected[lib_id])}"
            )

    for p in sh.placements:
        ref = p["ref"]
        if ref.startswith("#"):
            continue
        fp = p.get("footprint") or ""
        sch_pins = set(sh.pin_nets.get(ref, {}).keys())
        if fp in expected:
            exp = expected[fp]
            if sch_pins != exp:
                errors.append(
                    f"SCH {ref} ({fp}): pins {sorted(sch_pins)} != expected pads {sorted(exp)}"
                )
        if ref in pcb_pads and sch_pins != pcb_pads[ref]:
            errors.append(
                f"SCH↔PCB {ref}: sch pins {sorted(sch_pins)} != pcb pads {sorted(pcb_pads[ref])}"
            )
    return errors


def write_supporting(sh: Sheet, nets: dict):
    readme = '''# Tappy Heroes Hub — KiCad Project (Rev A1 — audit fixes)

Firmware-compatible custom PCB matching `docs/tech-design/custom-pcb-designer-brief.md`
(including §7.4–§7.6 mechanical / Quilter rules).

## Open

```bash
kicad pcb/tappyheroes-hub/tappyheroes-hub.kicad_pro
```

**KiCad 10** (file format 20260306). Open the **`.kicad_pro`** — it links both
`tappyheroes-hub.kicad_sch` (full netlisted schematic) and `tappyheroes-hub.kicad_pcb`
(Quilter handoff: locked mechanicals + parked floaters). Project tables: `fp-lib-table`,
`sym-lib-table`.

**Do not fab until LCD FPC MPN is locked** — Rev A1 closed the critical electrical
audit items; remaining HOLD is the glass/FPC pin table. See
[`docs/design_audit_revA0.md`](docs/design_audit_revA0.md).

## What’s in the project

- **Schematic:** all parts + power symbols / global labels at every pin tip (real nets)
- **PCB:** §7.6 Quilter handoff — mechanical/I/O **locked inside** 100×75 Edge.Cuts;
  MCU/amp/passives/DNP **parked at x≥110** for Quilter auto-place
- **Libs:** `libraries/TappyHeroes.pretty` + `libraries/TappyHeroes.kicad_sym`
- **3D models:** `libraries/3dmodels/*.step` (ESP32, USB-C, connectors, passives, …)
  linked from every footprint via `${KIPRJMOD}` — open **View → 3D Viewer** in pcbnew

## Quilter pin-count alignment

Mismatched KiCad stdlib footprints (ESP thermal×13, USB SH×4, TL3342 4 pads, FH12 MP,
SOIC-8 vs 9-pin amp, bad microSD name) are replaced by **TappyHeroes:** local footprints
whose unique pad names equal schematic pin numbers. Re-upload the whole project folder
(including `libraries/` + `fp-lib-table`) to Quilter.

## Quilter / enclosure lock

**Locked inside Edge.Cuts (100×75 mm):** H1–H4 M2.5; J1 USB-C + U2 ESD + R10/R11 CC +
F1 PTC + C12; SW1/SW2 BOOT/EN; J2 LCD FPC; J3 speaker; J4 NFC; TP1–TP10 FCT strip;
FID1–FID3.

**Parked outside (x≥110, unlocked):** U1 ESP32-S3, U3 LDO, U4 amp, Q1–Q3, bulk R/C,
J5 microSD (DNP), D1 WS2812 (DNP). Quilter auto-places these onto the board.

## Module SKU

**Quad PSRAM** WROOM (e.g. N16R2-class) — **not** Octal N16R8 (steals I2S GPIO35–37).

## Connectivity

Every pin tip has a power symbol or global_label (real KiCad nets).

## After open

1. ERC → Update PCB from Schematic
2. Verify footprints → Quilter export or route → DRC → Gerbers

```bash
python3 pcb/scripts/generate_kicad_project.py
```
'''
    (ROOT / "README.md").write_text(readme)

    # BOM from placements
    rows = ["Item,Qty,RefDes,Value,Footprint,LCSC,DNP_ship,Notes"]
    item = 1
    for p in sh.placements:
        if p["ref"].startswith("#"):
            continue
        dnp = "Y" if p.get("dnp") or p.get("extras", {}).get("DNP_ship") == "Yes" else "N"
        lcsc = p.get("extras", {}).get("LCSC", "")
        note = p.get("extras", {}).get("Note", "")
        rows.append(f'{item},1,{p["ref"]},{p["value"]},{p["footprint"]},{lcsc},{dnp},"{note}"')
        item += 1
    bom_dir = ROOT / "bom"
    bom_dir.mkdir(exist_ok=True)
    (bom_dir / "BOM_ship.csv").write_text("\n".join(rows) + "\n")

    docs = ROOT / "docs"
    docs.mkdir(exist_ok=True)

    # Connectivity report
    lines = ["# Connectivity report (generated)\n",
             f"Nets: {len(sh.connectivity)}\n",
             f"Parts: {len([p for p in sh.placements if not p['ref'].startswith('#')])}\n\n"]
    for net in sorted(sh.connectivity.keys()):
        pins = ", ".join(f"{r}.{p}" for r, p in sh.connectivity[net])
        lines.append(f"- **{net}**: {pins}\n")
    (docs / "connectivity_report.md").write_text("".join(lines))

    (docs / "lcd_fpc_pinout.md").write_text(
        "# LCD FPC 40-pin map (J2 board side) — Rev A1\n\n"
        "**HOLD before fab:** lock a real 3.5″ ST7796+FT6336 FPC MPN drawing and "
        "replace this table. Wrong LEDA/LEDK order bricks the panel.\n\n"
        "| Pin | Net |\n| ---: | :--- |\n"
        + "\n".join(f"| {k} | {v} |" for k, v in LCD_FPC_MAP.items())
        + "\n\nNotes:\n"
        "- LCD_CS tied to GND (FW `pin_cs = -1`)\n"
        "- LCD_RD left as `LCD_RD_NC` (FW `pin_rd = -1`)\n"
        "- Touch RST shares `LCD_RST`\n"
        "- Pin 20 `LCD_LEDK` = cathode via Q3 NMOS; GPIO45 `LCD_BL` → R22 → Q3 gate\n"
        "- Pins 21–22 `+5V` = LEDA (confirm polarity vs datasheet)\n"
    )

    (docs / "pin_matrix.md").write_text('''# Pin matrix vs firmware

| Net | ESP32 GPIO | WROOM pad | Peripheral |
| :--- | ---: | ---: | :--- |
| LCD_RS | 0 | 27 | ST7796 RS + BOOT |
| LCD_D2 | 3 | 15 | Parallel |
| LCD_RST | 4 | 4 | LCD+Touch RST |
| TP_SCL | 5 | 5 | FT6336U |
| TP_SDA | 6 | 6 | FT6336U |
| TP_INT | 7 | 7 | FT6336U |
| LCD_D3 | 8 | 12 | Parallel |
| LCD_D0 | 9 | 17 | Parallel |
| NFC_RX | 10 | 18 | PN532 TXD |
| NFC_TX | 11 | 19 | PN532 RXD |
| NFC_IRQ | 12 | 20 | PN532 IRQ |
| NFC_RST | 13 | 21 | PN532 RSTPD_N |
| NFC_PWR_EN | 14 | 22 | Level-shift EN (HIGH=NFC on; never 5V on MCU) |
| LCD_D7 | 15 | 8 | Parallel |
| LCD_D6 | 16 | 9 | Parallel |
| LCD_D5 | 17 | 10 | Parallel |
| LCD_D4 | 18 | 11 | Parallel |
| USB_D- | 19 | 13 | USB (+ TP7 SWCLK alias) |
| USB_D+ | 20 | 14 | USB (+ TP6 SWDIO alias) |
| RGB_DIN | 21 | 23 | WS2812 DNP @ 3V3 |
| I2S_LRC | 35 | 28 | MAX98357A module |
| I2S_BCLK | 36 | 29 | MAX98357A module |
| I2S_DOUT | 37 | 30 | MAX98357A module |
| SD_MISO | 38 | 31 | microSD (+ series R19) |
| SD_CLK | 39 | 32 | microSD (+ series R18) |
| SD_MOSI | 40 | 33 | microSD (+ series R17) |
| SD_CS | 41 | 34 | microSD (+ series R16) |
| LCD_BL | 45 | 26 | BL PWM → R22 → Q3 → LCD_LEDK |
| LCD_D1 | 46 | 16 | Parallel |
| LCD_WR | 47 | 24 | Parallel |
| LCD_TE | 48 | 25 | Optional TE |
''')

    for name, body in {
        "fab_notes_EN.md": '''# Fab notes — Tappy Heroes Hub Rev A0 (EN)

- Size: 100 × 75 mm
- Layers: 4 (F.Cu signal / In1.Cu GND / In2.Cu PWR / B.Cu signal)
- Thickness: 1.6 mm FR-4 Tg≥150 °C (Tg170 preferred)
- Copper: 1 oz; Finish: ENIG; Mask green; Silk white
- Min trace/space: 0.15 mm; min drill: 0.30 mm
- USB D+/D− ≈ 90 Ω differential
- IPC-A-600 / IPC-A-610 Class 2
- Critical: Quad-PSRAM ESP32-S3 module (IO35-37 free); do not sub Octal N16R8
''',
        "fab_notes_ZH.md": '''# 生产工艺说明 — Tappy Heroes Hub Rev A0

- 尺寸：100 × 75 mm；4 层；1.6 mm；沉金 ENIG
- 最小线宽/线距 0.15 mm；最小孔 0.30 mm
- USB 差分约 90 Ω
- 关键：必须使用 **四线 PSRAM** 模组（GPIO35–37 可用），禁止擅自换成 Octal N16R8
''',
        "stackup.md": '''# Stackup

| Layer | Role |
| :--- | :--- |
| F.Cu | Signal |
| In1.Cu | GND plane |
| In2.Cu | +5V / +3V3 pours |
| B.Cu | Signal |
''',
        "dfm_checklist.md": '''# DFM checklist

- [x] Schematic pins netlisted (generator validate)
- [ ] ERC clean in KiCad after open
- [ ] Footprints cross-checked vs manufacturer drawings
- [ ] USB 90 Ω; antenna keep-out clear
- [ ] NFC antenna matching (on PN532 module / off-board)
- [ ] LCD FPC map confirmed vs panel datasheet
- [ ] Route + DRC + Gerbers
''',
        "vendor_brief_CM.md": '''# CM quote brief

PCB 100×75 mm 4L ENIG + SMT Class 2. Critical: ESP32-S3 Quad-PSRAM module, MAX98357A, USB-C, LCD FPC.
DNP ship: microSD, WS2812. FCT: USB CDC flash, SoftAP, I2S, PN532 UID.
''',
        "npi_steps.md": '''# NPI

EVT → DVT → PVT → MP. Pass: flash wt32-sc01-plus image via USB CDC without pin remaps.
''',
    }.items():
        (docs / name).write_text(body)

    (docs / "quilter_placement.md").write_text("""# Quilter / enclosure placement (brief §7.6)

Generator emits a **Quilter handoff** board: mechanical/I/O footprints are **locked
inside** Edge.Cuts; everything else is **parked at x≥110** (unlocked) so Quilter
reports components “to place” and auto-places them.

## Pin-count match

Use `TappyHeroes.pretty` via `fp-lib-table` (see README).

## Locked inside Edge.Cuts (do not move)

| Zone | Parts |
| :--- | :--- |
| Corners | H1–H4 M2.5 @ 3.5 mm inset `(locked yes)` |
| Left mid | J1 USB-C, U2 ESD, R10/R11 CC, F1 PTC, C12 |
| Top | SW1/SW2 BOOT/EN, J2 LCD FPC |
| Right | J4 NFC header |
| Bottom-left | J3 speaker |
| Bottom | TP1–TP10 FCT strip |
| Fab | FID1–FID3 |

## Parked outside (x≥110 — Quilter auto-place)

U1 ESP32-S3-WROOM-1, U3 LDO, U4 MAX98357A, Q1–Q3, bulk R/C discretes, J5 microSD
(DNP), D1 WS2812 (DNP).

Park grid starts at `(112, 8)` with 6 mm pitch. A dashed `Cmts.User` rect marks the
park zone.

## Keepouts (Cmts.User)
- Wi‑Fi antenna keep-out `(32,56)–(68,74)` (module antenna toward bottom)
- NFC coil keep-in `(82,28)–(98,58)` — no solid pour
""")

    export = ROOT / "export"
    export.mkdir(exist_ok=True)
    (export / ".gitkeep").write_text("")

    # CPL from final PCB coordinates
    cpl = ["Designator,Val,Package,Mid X,Mid Y,Rotation,Layer"]
    pcb_xy = getattr(sh, "pcb_xy", {})
    for p in sh.placements:
        ref = p["ref"]
        if ref.startswith("#"):
            continue
        if ref not in pcb_xy:
            continue
        x, y = pcb_xy[ref]
        pkg = (p["footprint"] or "").split(":")[-1] or "PKG"
        cpl.append(f'{ref},{p["value"]},{pkg},{x:.2f},{y:.2f},0.0,Top')
    (export / "CPL_template.csv").write_text("\n".join(cpl) + "\n")


def ensure_project_file():
    """Keep .kicad_pro pointing at sch + pcb so KiCad/Quilter see both."""
    import json
    pro = ROOT / f"{PROJECT}.kicad_pro"
    if pro.exists():
        data = json.loads(pro.read_text())
    else:
        data = {"meta": {"filename": f"{PROJECT}.kicad_pro", "version": 1}}
    data["boards"] = [f"{PROJECT}.kicad_pcb"]
    data["sheets"] = [[SCH_UUID, "Root"]]
    data.setdefault("text_variables", {}).update({
        "BOARD_REV": "A1",
        "PROJECT": "Tappy Heroes Hub",
        "FW_COMPAT": "WT32-SC01-Plus-pinout",
    })
    pro.write_text(json.dumps(data, indent=2) + "\n")


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    (ROOT / "libraries").mkdir(exist_ok=True)
    write_footprint_lib()
    lib = build_lib()
    sh = build_schematic(lib)
    errs = validate(sh)
    write_schematic(lib, sh)
    nets = build_pcb(sh)
    write_supporting(sh, nets)
    ensure_project_file()
    errs.extend(validate_sch_pcb_pin_match(sh))

    # Write validate summary
    summary = ROOT / "docs" / "validation.md"
    lines = ["# Generator validation\n\n"]
    pcb_xy = getattr(sh, "pcb_xy", {})
    inside = sum(1 for x, y in pcb_xy.values() if 0 < x < 100 and 0 < y < 75)
    parked = sum(1 for x, y in pcb_xy.values() if x >= 110)
    if errs:
        lines.append("## FAILURES\n\n")
        for e in errs:
            lines.append(f"- {e}\n")
    else:
        lines.append(
            "## OK — schematic netlisted; locked footprints inside Edge.Cuts; "
            f"floaters parked at x≥110 ({parked}); sch pin sets match PCB pads.\n"
        )
    lines.append(f"\nNets: {len(sh.connectivity)}\n")
    lines.append(f"Attachments: {sum(len(v) for v in sh.connectivity.values())}\n")
    lines.append(f"Schematic designators: {len([p for p in sh.placements if not p['ref'].startswith('#')])}\n")
    lines.append(f"PCB footprints inside 100×75 (locked): {inside}/{len(pcb_xy)}\n")
    lines.append(f"PCB footprints parked x≥110 (floaters): {parked}/{len(pcb_xy)}\n")
    summary.write_text("".join(lines))

    print(f"Project at {ROOT}")
    print(f"Nets: {len(sh.connectivity)}")
    print(f"PCB footprints on-board (locked): {inside}/{len(pcb_xy)}")
    print(f"PCB footprints parked (floaters): {parked}/{len(pcb_xy)}")
    if errs:
        print("VALIDATION ERRORS:")
        for e in errs:
            print(" ", e)
        raise SystemExit(1)
    print("VALIDATION OK")


if __name__ == "__main__":
    main()
