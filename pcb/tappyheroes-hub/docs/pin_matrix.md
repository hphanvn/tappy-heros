# Pin matrix vs firmware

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
