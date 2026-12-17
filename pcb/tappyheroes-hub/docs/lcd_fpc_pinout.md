# LCD FPC 40-pin map (J2 board side) — Rev A1

**HOLD before fab:** lock a real 3.5″ ST7796+FT6336 FPC MPN drawing and replace this table. Wrong LEDA/LEDK order bricks the panel.

| Pin | Net |
| ---: | :--- |
| 1 | GND |
| 2 | GND |
| 3 | +3V3 |
| 4 | +3V3 |
| 5 | LCD_RS |
| 6 | LCD_WR |
| 7 | LCD_RD_NC |
| 8 | LCD_CS_GND |
| 9 | LCD_RST |
| 10 | LCD_TE |
| 11 | LCD_D0 |
| 12 | LCD_D1 |
| 13 | LCD_D2 |
| 14 | LCD_D3 |
| 15 | LCD_D4 |
| 16 | LCD_D5 |
| 17 | LCD_D6 |
| 18 | LCD_D7 |
| 19 | GND |
| 20 | LCD_LEDK |
| 21 | +5V |
| 22 | +5V |
| 23 | TP_SDA |
| 24 | TP_SCL |
| 25 | TP_INT |
| 26 | TP_RST_TIED |
| 27 | +3V3 |
| 28 | GND |
| 29 | GND |
| 30 | GND |
| 31 | GND |
| 32 | GND |
| 33 | GND |
| 34 | GND |
| 35 | GND |
| 36 | GND |
| 37 | GND |
| 38 | GND |
| 39 | GND |
| 40 | GND |

Notes:
- LCD_CS tied to GND (FW `pin_cs = -1`)
- LCD_RD left as `LCD_RD_NC` (FW `pin_rd = -1`)
- Touch RST shares `LCD_RST`
- Pin 20 `LCD_LEDK` = cathode via Q3 NMOS; GPIO45 `LCD_BL` → R22 → Q3 gate
- Pins 21–22 `+5V` = LEDA (confirm polarity vs datasheet)
