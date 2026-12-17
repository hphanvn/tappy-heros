# PCB — Tappy Heroes Hub

KiCad project for the custom hub PCB
([designer brief](../docs/tech-design/custom-pcb-designer-brief.md) §7.4–§7.6).

## Open (KiCad 10)

```bash
kicad pcb/tappyheroes-hub/tappyheroes-hub.kicad_pro
```

Fully **netlisted** schematic (KiCad 10 sexpr: bare `(pin …)`, no sci floats).
PCB has real pads, **4× M2.5 holes** (3.5 mm inset), **FCT TP strip**
(GND/VCC/TX/RX/RESET/SWDIO/SWCLK/…), and **Quilter** layout
(all BOM footprints inside 100×75 Edge.Cuts).

```bash
python3 pcb/scripts/generate_kicad_project.py
```

Do not remap GPIOs. Use Quad-PSRAM ESP32-S3 (not Octal N16R8).
