# Quilter / enclosure placement (brief §7.6)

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
