# Hardware Design Audit — Tappy Heroes Hub Rev A1

**Role:** Principal Hardware Design Engineer  
**Scope:** Schematic / placement / ship BOM after audit close-out  
**Status:** Rev **A1** implements the Rev A0 audit fixes in the generator.  
**Remaining HOLD:** lock a real LCD FPC datasheet pin table before fab (C4).

---

## Close-out vs Rev A0 audit

| ID | Issue | Status |
|---|---|---|
| C1 | +5V on GPIO14 via R8 | **Fixed** — R8 on `NFC_GATE` (5V domain only) |
| C2 | P-FET cannot turn off at 3.3V gate | **Fixed** — Q2 2N7002 level-shifts; MCU HIGH = NFC ON |
| C3 | Ship NFC rail OFF | **Fixed policy** — R14 pulldown default OFF; R13 0Ω **EVT stuff / MP DNP**; FW must drive GPIO14 HIGH |
| C4 | LCD FPC map unverified | **HOLD** — BL topology fixed (Q3 LEDK); pin table still needs MPN drawing |
| C5 | Antenna KO / copper under ANT | **Fixed** — U1 rot 180°, KO (32,56)–(68,74), pour keepouts all layers |
| C6 | MAX98357 WLP vs 9-pad | **Fixed** — BOM = module LCSC C962157 (not bare WLP C92489) |
| P1 | AP2112K 600mA | **Fixed** — AP7361C-33 1A |
| P2 | No In1 GND | **Fixed** — full In1.Cu GND pour |
| P3 | Decoupling short | **Fixed** — C9/C10/C11/C12/C13/C14/C15 |
| P4 | PTC 1A | **Fixed** — PTC 1.5A (MF-MSMF150 class) |
| P5 | USBLC on post-fuse 5V | **Fixed** — U2.5 → `+5V_RAW` |
| R2 | NFC solid pour | **Fixed** — keepout (82,28)–(98,58) all Cu layers |
| R5 | SD series / pull-ups | **Fixed** — R16–R19 33Ω + R20 MISO pull-up (DNP w/ slot) |
| R6 | SBU floating | **Fixed** — SBU1/2 → GND |
| B2 | USB-C placeholder | **Fixed** — mid-mount style 2-row + SH |
| B3 | ESP no EP | **Fixed** — unnamed 8×8 EP on GND |
| B4 | FH12 no MP | **Fixed** — unnamed mounting pads |
| D1 | No fiducials | **Fixed** — FID1–3 |
| D2 | Orphan SWDIO/SWCLK | **Fixed** — TP6/TP7 = USB_D+/D− pogo aliases |
| D4 | Hole Ø10 keepout | **Fixed** — keepout zones + Cmts circles |
| WS2812 5V DIN | Level risk | **Fixed** — D1 VDD on +3V3 (still DNP) |

---

## Still required before fab

1. **Lock LCD FPC MPN** and replace `LCD_FPC_MAP` / `lcd_fpc_pinout.md` from that drawing.  
2. **FW:** drive `NFC_PWR_EN` (GPIO14) HIGH to enable NFC; remove EVT `R13` for MP.  
3. Quilter route + DRC; verify USB ~90 Ω and antenna clearances on gerbers.  
4. Confirm AP7361C-33 EN/pin map vs LCSC C176312 drawing (SOT-23-5 assumed pin-compatible).

---

## Rev A1 electrical summary (NFC)

```
MCU GPIO14 (NFC_PWR_EN, ≤3V3)
   ├─ R14 100k → GND          (default OFF)
   ├─ R15 220Ω → Q2.G
   └─ J4.7 (expansion)

Q2 2N7002: S=GND, D=NFC_GATE
R8 100k: +5V → NFC_GATE       (Q1 OFF when Q2 off)
Q1 DMG2305UX: S=+5V, D=+5V_NFC, G=NFC_GATE
R13 0Ω: +5V↔+5V_NFC           (EVT stuff / MP DNP)
```

GPIO14 never sees 5V. HIGH enables NFC rail.
