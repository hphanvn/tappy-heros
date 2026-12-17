// =============================================================================
// Tappy Heroes - Hardware Pinout Configuration
// Target Board: WT32-SC01 Plus (ESP32-S3-WROOM-1 / WT32-S3-WROVER)
// Reference: Panlee ZX3D50CE02S-USRC-4832 Datasheet
// =============================================================================
#pragma once

#include <cstdint>

namespace tappyheroes::pins {

// ---- Backlight Control ----
constexpr uint8_t LCD_BL_PWM       = 45; // Backlight PWM control (active high)

// ---- I2S Audio Amplifier (Built-in Speaker DAC) ----
constexpr int     I2S_BCLK         = 36; // I2S Bit Clock (BCK)
constexpr int     I2S_LRC          = 35; // I2S Word Select (WS / LRCK)
constexpr int     I2S_DOUT         = 37; // I2S Serial Data Out (DATA / DOUT)

// ---- Extended IO Interface (8-Pin MX1.25 Connector on Rear) ----
// Note: ESP32-S3 has NO GPIO 22. Pins 10 and 11 are EXT_IO1 and EXT_IO2.
// NFC Subsystem - High-Speed UART (HSU) Protocol (DIP SW1=OFF, SW2=OFF)
constexpr uint8_t NFC_HSU_RX       = 10; // Pin 3 (EXT_IO1) -> PN532 SDA/TXD (Green wire)
constexpr uint8_t NFC_HSU_TX       = 11; // Pin 4 (EXT_IO2) -> PN532 SCL/RXD (Yellow wire)
constexpr uint8_t EXT_IO3          = 12; // Pin 5 (EXT_IO3) -> PN532 IRQ (Blue wire)
constexpr uint8_t EXT_IO4          = 13; // Pin 6 (EXT_IO4) -> PN532 RSTPD_N (reset input) (White wire)
constexpr uint8_t EXT_IO5          = 14; // Pin 7 (EXT_IO5) -> Reserved
constexpr uint8_t EXT_IO6          = 21; // Pin 8 (EXT_IO6) -> Reserved

// ---- Capacitive Touch (FT6336U on dedicated I2C0 bus) ----
constexpr int     TOUCH_SDA        = 6;  // TP_SDA
constexpr int     TOUCH_SCL        = 5;  // TP_SCL
constexpr int     TOUCH_INT        = 7;  // TP_INT (active low)
constexpr int     TOUCH_RST        = 4;  // Shared with LCD_RST

// ---- ST7796S Parallel Display (8-bit 8080 MCU Bus) ----
constexpr int     LCD_RS           = 0;  // Command / Data select
constexpr int     LCD_CS           = -1; // Chip select (grounded)
constexpr int     LCD_WR           = 47; // Write clock
constexpr int     LCD_RD           = -1; // Read clock (unconnected)
constexpr int     LCD_RST          = 4;  // Hardware reset
constexpr int     LCD_TE           = 48; // Frame sync
constexpr int     LCD_D0           = 9;
constexpr int     LCD_D1           = 46;
constexpr int     LCD_D2           = 3;
constexpr int     LCD_D3           = 8;
constexpr int     LCD_D4           = 18;
constexpr int     LCD_D5           = 17;
constexpr int     LCD_D6           = 16;
constexpr int     LCD_D7           = 15;

// ---- MicroSD Card (SPI Interface) ----
constexpr int     SD_CS            = 41;
constexpr int     SD_MOSI          = 40;
constexpr int     SD_CLK           = 39;
constexpr int     SD_MISO          = 38;

} // namespace tappyheroes::pins

// Convenience global constants for backwards compatibility with main and hw-test
constexpr uint8_t PIN_NFC_RX   = tappyheroes::pins::NFC_HSU_RX;
constexpr uint8_t PIN_NFC_TX   = tappyheroes::pins::NFC_HSU_TX;
constexpr uint8_t PIN_NFC_SDA  = tappyheroes::pins::NFC_HSU_RX;
constexpr uint8_t PIN_NFC_SCL  = tappyheroes::pins::NFC_HSU_TX;
constexpr uint8_t PIN_NFC_IRQ  = tappyheroes::pins::EXT_IO3; // Pin 5 (GPIO 12) -> PN532 IRQ
constexpr uint8_t PIN_NFC_RST  = tappyheroes::pins::EXT_IO4; // Pin 6 (GPIO 13) -> PN532 RST0
constexpr int     PIN_I2S_BCLK = tappyheroes::pins::I2S_BCLK;
constexpr int     PIN_I2S_LRC  = tappyheroes::pins::I2S_LRC;
constexpr int     PIN_I2S_DOUT = tappyheroes::pins::I2S_DOUT;
constexpr uint8_t PIN_BL_PWM   = tappyheroes::pins::LCD_BL_PWM;
