// =============================================================================
// Tappy Heroes — WT32-SC01 Plus display & touch configuration (LovyanGFX)
// Verified official manufacturer configuration for ST7796UI (8-bit Parallel) + FT6336U
// Reference: Qiming Zhixian / SmartPanle ZX3D50CE02S / SC01 PLUS Official BSP
// =============================================================================

#pragma once

#define LGFX_USE_V1
#include <LovyanGFX.hpp>

// Custom ST7796 panel specialization with official manufacturer init sequence
class Panel_SC01PLUS_Spec : public lgfx::Panel_ST7796 {
protected:
    const uint8_t* getInitCommands(uint8_t listno) const override {
        static constexpr uint8_t list0[] = {
            0x11, 0 + CMD_INIT_DELAY, 120,    // Exit sleep mode

            0x36, 1, 0x48,
            0x3A, 1, 0x55,
            0xF0, 1, 0xC3,
            0xF0, 1, 0x96,
            0xB4, 1, 0x01,
            0xB5, 1, 0x1E,
            0xB6, 3, 0x80, 0x22, 0x3B,
            0xB7, 1, 0xC6,
            0xB9, 2, 0x02, 0xE0,
            0xC0, 2, 0x80, 0x16,
            0xC1, 1, 0x19,
            0xC2, 1, 0xA7,
            0xC5, 1, 0x16,
            0xE8, 8, 0x40, 0x8A, 0x00, 0x00, 0x29, 0x19, 0xA5, 0x33,   
            0xE0, 14, 0xF0, 0x07, 0x0D, 0x04, 0x05, 0x14, 0x36, 0x54, 0x4C, 0x38, 0x13, 0x14, 0x2E, 0x34,   
            0xE1, 14, 0xF0, 0x10, 0x14, 0x0E, 0x0C, 0x08, 0x35, 0x44, 0x4C, 0x26, 0x10, 0x12, 0x2C, 0x32, 
            0xF0, 1, 0x3C,
            0xF0, 1 + CMD_INIT_DELAY, 0x69, 120,

            0x29, 0,                          // Display ON
            0x21, 0,                          // Color Inversion ON (required for IPS)
            0xFF, 0xFF,                       // End of commands
        };

        switch (listno) {
            case 0: return list0;
            default: return nullptr;
        }
    }
};

class LGFX : public lgfx::LGFX_Device {
    Panel_SC01PLUS_Spec _panel_instance;
    lgfx::Bus_Parallel8 _bus_instance;
    lgfx::Light_PWM     _light_instance;
    lgfx::Touch_FT5x06  _touch_instance;

public:
    LGFX(void) {
        // ---- 8-bit Parallel Bus (MCU8080 8-bit) ----
        {
            auto cfg = _bus_instance.config();
            cfg.port       = 0;
            cfg.freq_write = 20000000;      // 20 MHz clean & stable clock
            cfg.pin_wr     = 47;            // LCD_WR
            cfg.pin_rd     = -1;            // LCD_RD (not connected)
            cfg.pin_rs     = 0;             // LCD_RS (Command / Data)
            cfg.pin_d0     = 9;             // LCD_DB0
            cfg.pin_d1     = 46;            // LCD_DB1
            cfg.pin_d2     = 3;             // LCD_DB2
            cfg.pin_d3     = 8;             // LCD_DB3
            cfg.pin_d4     = 18;            // LCD_DB4
            cfg.pin_d5     = 17;            // LCD_DB5
            cfg.pin_d6     = 16;            // LCD_DB6
            cfg.pin_d7     = 15;            // LCD_DB7
            _bus_instance.config(cfg);
            _panel_instance.setBus(&_bus_instance);
        }

        // ---- ST7796UI Panel Configuration ----
        {
            auto cfg = _panel_instance.config();
            cfg.pin_cs          = -1;       // CS tied to GND
            cfg.pin_rst         = 4;        // LCD_RESET (shared with Touch reset)
            cfg.pin_busy        = -1;
            cfg.memory_width    = 320;
            cfg.memory_height   = 480;
            cfg.panel_width     = 320;
            cfg.panel_height    = 480;
            cfg.offset_x        = 0;
            cfg.offset_y        = 0;
            cfg.offset_rotation = 2;        // Matches official manufacturer configuration
            cfg.dummy_read_pixel = 8;
            cfg.dummy_read_bits  = 1;
            cfg.readable        = false;
            cfg.invert          = true;     // Required for IPS panel
            cfg.rgb_order       = false;    // BGR color order for ST7796UI
            cfg.dlen_16bit      = false;
            cfg.bus_shared      = false;
            _panel_instance.config(cfg);
        }

        // ---- Backlight PWM ----
        {
            auto cfg = _light_instance.config();
            cfg.pin_bl      = 45;           // BL_PWM
            cfg.invert      = false;
            cfg.freq        = 21111;        // 21.111 kHz (official silent PWM frequency)
            cfg.pwm_channel = 7;
            _light_instance.config(cfg);
            _panel_instance.setLight(&_light_instance);
        }

        // ---- Capacitive Touch (FT6336U / FT5x06) ----
        {
            auto cfg = _touch_instance.config();
            cfg.x_min           = 0;
            cfg.x_max           = 320;
            cfg.y_min           = 0;
            cfg.y_max           = 480;
            cfg.pin_int         = 7;        // TP_INT
            cfg.pin_sda         = 6;        // TP_SDA
            cfg.pin_scl         = 5;        // TP_SCL
            cfg.pin_rst         = -1;       // TP_RST (reset handled via LCD pin 4)
            cfg.bus_shared      = false;
            cfg.offset_rotation = 0;
            cfg.i2c_port        = 1;        // I2C_NUM_1 (keeps I2C_NUM_0 free for external NFC)
            cfg.i2c_addr        = 0x38;     // Default FT6336U address
            cfg.freq            = 400000;
            _touch_instance.config(cfg);
            _panel_instance.setTouch(&_touch_instance);
        }

        setPanel(&_panel_instance);
    }
};
