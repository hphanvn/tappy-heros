# Tappy Heroes Hub — KiCad Project (Rev A1 — audit fixes)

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
