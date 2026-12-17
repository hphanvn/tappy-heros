// =============================================================================
// Tappy Heroes — LVGL configuration (v8.x)
//
// This file is picked up automatically by LVGL when LV_CONF_INCLUDE_SIMPLE
// is defined (set in platformio.ini build_flags).
//
// Only non-default settings are listed; everything else uses LVGL defaults.
// Full template: https://github.com/lvgl/lvgl/blob/release/v8.4/lv_conf_template.h
// =============================================================================

#ifndef LV_CONF_H
#define LV_CONF_H

#include <stdint.h>

// =========================
//  COLOR
// =========================
#define LV_COLOR_DEPTH          16      // RGB565 for ST7796S
#define LV_COLOR_16_SWAP        0       // 0 for LovyanGFX native RGB565

// =========================
//  MEMORY
// =========================
#ifndef LV_MEM_CUSTOM
#define LV_MEM_CUSTOM           1
#endif
#ifndef LV_MEM_CUSTOM_INCLUDE
#define LV_MEM_CUSTOM_INCLUDE   "board/LvglMem.h"
#endif
#ifndef LV_MEM_CUSTOM_ALLOC
#define LV_MEM_CUSTOM_ALLOC     th_lv_malloc
#endif
#ifndef LV_MEM_CUSTOM_FREE
#define LV_MEM_CUSTOM_FREE      th_lv_free
#endif
#ifndef LV_MEM_CUSTOM_REALLOC
#define LV_MEM_CUSTOM_REALLOC   th_lv_realloc
#endif


// =========================
//  DISPLAY
// =========================
#define LV_HOR_RES_MAX          480
#define LV_VER_RES_MAX          320

#define LV_DPI_DEF              130     // Reasonable for a 3.5″ 480×320 panel

// =========================
//  TICK
// =========================
// Use Arduino millis() on ESP32; manual lv_tick_inc() on native
#ifdef ARDUINO
#define LV_TICK_CUSTOM           1
#define LV_TICK_CUSTOM_INCLUDE   <Arduino.h>
#define LV_TICK_CUSTOM_SYS_TIME_EXPR  (millis())
#else
#define LV_TICK_CUSTOM           0
#endif

// =========================
//  DRAWING / RENDERING
// =========================
#define LV_DRAW_COMPLEX         1       // Enable gradient, shadow, etc.
#define LV_SHADOW_CACHE_SIZE    0
#define LV_IMG_CACHE_DEF_SIZE   1       // Cache last decoded image

// =========================
//  GPU — none (software rendering)
// =========================

// =========================
//  LOGGING (enable during development)
// =========================
#define LV_USE_LOG              1
#define LV_LOG_LEVEL            LV_LOG_LEVEL_WARN
#define LV_LOG_PRINTF           1       // Use printf() for log output

// =========================
//  FONT
// =========================
// Built-in fonts — enable the sizes you need
#define LV_FONT_MONTSERRAT_8    0
#define LV_FONT_MONTSERRAT_10   0
#define LV_FONT_MONTSERRAT_12   1
#define LV_FONT_MONTSERRAT_14   1       // Default font
#define LV_FONT_MONTSERRAT_16   1
#define LV_FONT_MONTSERRAT_18   0
#define LV_FONT_MONTSERRAT_20   1
#define LV_FONT_MONTSERRAT_22   0
#define LV_FONT_MONTSERRAT_24   1
#define LV_FONT_MONTSERRAT_26   0
#define LV_FONT_MONTSERRAT_28   0
#define LV_FONT_MONTSERRAT_30   0
#define LV_FONT_MONTSERRAT_32   1
#define LV_FONT_MONTSERRAT_34   0
#define LV_FONT_MONTSERRAT_36   0
#define LV_FONT_MONTSERRAT_38   0
#define LV_FONT_MONTSERRAT_40   0
#define LV_FONT_MONTSERRAT_42   0
#define LV_FONT_MONTSERRAT_44   0
#define LV_FONT_MONTSERRAT_46   0
#define LV_FONT_MONTSERRAT_48   0

#define LV_FONT_DEFAULT         &lv_font_montserrat_14

// =========================
//  THEME
// =========================
#define LV_USE_THEME_DEFAULT    1
#define LV_THEME_DEFAULT_DARK   1       // Dark theme by default
#define LV_USE_THEME_BASIC      1

// =========================
//  WIDGETS (core)
// =========================
#define LV_USE_ARC              1
#define LV_USE_BAR              1
#define LV_USE_BTN              1
#define LV_USE_BTNMATRIX        1
#define LV_USE_CANVAS           1
#define LV_USE_CHECKBOX         1
#define LV_USE_DROPDOWN         1
#define LV_USE_IMG              1
#define LV_USE_LABEL            1
#define LV_USE_LINE             1
#define LV_USE_ROLLER           1
#define LV_USE_SLIDER           1
#define LV_USE_SWITCH           1
#define LV_USE_TEXTAREA         1
#define LV_USE_TABLE            1

// =========================
//  WIDGETS (extra / rich)
// =========================
#define LV_USE_ANIMIMG          1
#define LV_USE_CALENDAR         1
#define LV_USE_CHART            1
#define LV_USE_COLORWHEEL       1
#define LV_USE_IMGBTN           1
#define LV_USE_KEYBOARD         1
#define LV_USE_LED              1
#define LV_USE_LIST             1
#define LV_USE_MENU             1
#define LV_USE_METER            1
#define LV_USE_MSGBOX           1
#define LV_USE_SPAN             1
#define LV_USE_SPINBOX          1
#define LV_USE_SPINNER          1
#define LV_USE_TABVIEW          1
#define LV_USE_TILEVIEW         1
#define LV_USE_WIN              1
#define LV_USE_QRCODE           1

// =========================
//  LAYOUTS
// =========================
#define LV_USE_FLEX             1
#define LV_USE_GRID             1

// =========================
//  IMAGE DECODERS
// =========================
#define LV_USE_PNG              0       // Keep off — Evolution ships THIMG1 RGB565, not lodepng
#define LV_USE_BMP              0
#define LV_USE_SJPG             0
#define LV_USE_GIF              0

// =========================
//  ANIMATIONS
// =========================
#define LV_USE_ANIM             1

// =========================
//  DEV TOOLS (off on glass — Pair/Collection must stay clean)
// =========================
// Left on historically; field glass showed bogus values (e.g. "2026% CPU") during
// Pair MQTT stalls. Re-enable with -DLV_USE_PERF_MONITOR=1 for local LVGL tuning.
#ifndef LV_USE_PERF_MONITOR
#define LV_USE_PERF_MONITOR     0
#endif
#define LV_USE_MEM_MONITOR      0

#endif // LV_CONF_H

