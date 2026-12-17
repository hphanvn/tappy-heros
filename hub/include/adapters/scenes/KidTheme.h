// =============================================================================
// Tappy Heroes — Kid Glass Theme Tokens & Soft Clay Design Helpers
// Day ("Sunny Meadow") & Night ("Cozy Starlight") themes for 480x320 RGB565.
// =============================================================================
#pragma once

#include <lvgl.h>
#include <cstdint>
#include <cstdio>

namespace tappyheroes::adapters::scenes::kid {

enum class ThemeMode : uint8_t {
    Day = 0,
    Night = 1,
};

/// Auto-theme schedule: Day 06:00..18:59, Night 19:00..05:59.
inline bool isNightHour(int hour24) {
    return (hour24 < 6 || hour24 >= 19);
}

struct ThemePalette {
    // Atmospheric sky backdrop
    uint32_t skyTop;
    uint32_t skyBot;
    uint32_t hillBack;
    uint32_t hillFront;
    uint32_t cloudColor;
    uint32_t starColor;
    uint32_t headerBg;

    // Clay card & surface tokens
    uint32_t cardBg;
    uint32_t cardBgBot;
    uint32_t cardBorder;
    uint32_t cardShadow;
    lv_opa_t cardShadowOpa;
    uint32_t softWell;
    uint32_t track;
    uint32_t scrim;
    lv_opa_t scrimOpa;

    // Typography tokens (WCAG AA >= 4.5:1 on cardBg)
    uint32_t ink;
    uint32_t quiet;
    uint32_t clockInk;
    uint32_t onSolid;

    // Solid semantic accents (rings, bars, borders)
    uint32_t gold;
    uint32_t goldSoft;
    uint32_t mint;
    uint32_t mintDeep;
    uint32_t sky;
    uint32_t coral;
    uint32_t lavender;

    // High-contrast paired pill tokens (bg + ink)
    uint32_t goldPillBg;
    uint32_t goldPillInk;
    uint32_t mintPillBg;
    uint32_t mintPillInk;
    uint32_t skyPillBg;
    uint32_t skyPillInk;
    uint32_t coralPillBg;
    uint32_t coralPillInk;
    uint32_t purplePillBg;
    uint32_t purplePillInk;

    // Tactile Sunshine CTA button tokens
    uint32_t ctaBg;
    uint32_t ctaBorder;
    uint32_t ctaInk;
};

inline const ThemePalette& dayPalette() {
    static constexpr ThemePalette kDay{
        /* skyTop        */ 0xCBEBFF,
        /* skyBot        */ 0xFFF8EB,
        /* hillBack      */ 0xC6F0D8,
        /* hillFront     */ 0xA7E8C3,
        /* cloudColor    */ 0xFFFFFF,
        /* starColor     */ 0xFDE68A,
        /* headerBg      */ 0xE6F4FE,

        /* cardBg        */ 0xFFFFFF,
        /* cardBgBot     */ 0xF4F9FF,
        /* cardBorder    */ 0xDCE8F5,
        /* cardShadow    */ 0x6488B4,
        /* cardShadowOpa */ 65,
        /* softWell      */ 0xEDF5FC,
        /* track         */ 0xD7E9F7,
        /* scrim         */ 0xCBEBFF,
        /* scrimOpa      */ 175,

        /* ink           */ 0x1E293B,
        /* quiet         */ 0x475569,
        /* clockInk      */ 0x1E293B,
        /* onSolid       */ 0xFFFFFF,

        /* gold          */ 0xF59E0B,
        /* goldSoft      */ 0xFDE68A,
        /* mint          */ 0x10B981,
        /* mintDeep      */ 0x059669,
        /* sky           */ 0x0EA5E9,
        /* coral         */ 0xF43F5E,
        /* lavender      */ 0x8B5CF6,

        /* goldPillBg    */ 0xFEF3C7,
        /* goldPillInk   */ 0xB45309,
        /* mintPillBg    */ 0xD1FAE5,
        /* mintPillInk   */ 0x047857,
        /* skyPillBg     */ 0xE0F2FE,
        /* skyPillInk    */ 0x0369A1,
        /* coralPillBg   */ 0xFFE4E6,
        /* coralPillInk  */ 0xBE123C,
        /* purplePillBg  */ 0xEDE9FE,
        /* purplePillInk */ 0x6D28D9,

        /* ctaBg         */ 0xFCD34D,
        /* ctaBorder     */ 0xF59E0B,
        /* ctaInk        */ 0x451A03,
    };
    return kDay;
}

inline const ThemePalette& nightPalette() {
    static constexpr ThemePalette kNight{
        /* skyTop        */ 0x0F172E,
        /* skyBot        */ 0x1E294D,
        /* hillBack      */ 0x182240,
        /* hillFront     */ 0x131B34,
        /* cloudColor    */ 0x2A3960,
        /* starColor     */ 0xFDE68A,
        /* headerBg      */ 0x18223D,

        /* cardBg        */ 0x222E4D,
        /* cardBgBot     */ 0x1A243F,
        /* cardBorder    */ 0x354670,
        /* cardShadow    */ 0x070B17,
        /* cardShadowOpa */ 140,
        /* softWell      */ 0x162038,
        /* track         */ 0x293759,
        /* scrim         */ 0x0A0F1D,
        /* scrimOpa      */ 190,

        /* ink           */ 0xF8FAFC,
        /* quiet         */ 0xCBD5E1,
        /* clockInk      */ 0xFDE68A,
        /* onSolid       */ 0xFFFFFF,

        /* gold          */ 0xFBBF24,
        /* goldSoft      */ 0xFDE68A,
        /* mint          */ 0x34D399,
        /* mintDeep      */ 0x10B981,
        /* sky           */ 0x38BDF8,
        /* coral         */ 0xFB7185,
        /* lavender      */ 0xA78BFA,

        /* goldPillBg    */ 0x3B2E1A,
        /* goldPillInk   */ 0xFDE68A,
        /* mintPillBg    */ 0x12362F,
        /* mintPillInk   */ 0x6EE7B7,
        /* skyPillBg     */ 0x13304A,
        /* skyPillInk    */ 0x7DD3FC,
        /* coralPillBg   */ 0x3F1C2C,
        /* coralPillInk  */ 0xFDA4AF,
        /* purplePillBg  */ 0x2C224F,
        /* purplePillInk */ 0xDDD6FE,

        /* ctaBg         */ 0xFBBF24,
        /* ctaBorder     */ 0xFDE68A,
        /* ctaInk        */ 0x1C1305,
    };
    return kNight;
}

inline const ThemePalette& palette(ThemeMode mode) {
    return (mode == ThemeMode::Night) ? nightPalette() : dayPalette();
}

inline ThemeMode& activeThemeStorage() {
    static ThemeMode s_mode = ThemeMode::Day;
    return s_mode;
}

inline ThemeMode activeTheme() {
    return activeThemeStorage();
}

inline void setActiveTheme(ThemeMode mode) {
    activeThemeStorage() = mode;
}

inline const ThemePalette& currentPalette() {
    return palette(activeTheme());
}

inline lv_color_t c(uint32_t hex) { return lv_color_hex(hex); }

inline void hexStr(char* out, size_t outLen, uint32_t hex) {
    if (!out || outLen < 7) return;
    std::snprintf(out, outLen, "%06X", static_cast<unsigned>(hex & 0xFFFFFFu));
}

// ---- Soft Clay UI Styling Helpers -------------------------------------------
inline void applyClayCard(lv_obj_t* obj, const ThemePalette& p, lv_coord_t radius = 20) {
    if (!obj) return;
    lv_obj_set_style_bg_color(obj, c(p.cardBg), 0);
    lv_obj_set_style_bg_grad_dir(obj, LV_GRAD_DIR_NONE, 0);
    lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, 0);
    lv_obj_set_style_border_color(obj, c(p.cardBorder), 0);
    lv_obj_set_style_border_width(obj, 2, 0);
    lv_obj_set_style_border_opa(obj, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(obj, radius, 0);
    lv_obj_set_style_shadow_color(obj, c(p.cardShadow), 0);
    lv_obj_set_style_shadow_width(obj, 10, 0);
    lv_obj_set_style_shadow_ofs_x(obj, 0, 0);
    lv_obj_set_style_shadow_ofs_y(obj, 4, 0);
    lv_obj_set_style_shadow_spread(obj, 0, 0);
    lv_obj_set_style_shadow_opa(obj, p.cardShadowOpa, 0);
}

inline void applyClayButton(lv_obj_t* obj, const ThemePalette& p, lv_coord_t radius = 20) {
    if (!obj) return;
    applyClayCard(obj, p, radius);
    lv_obj_set_style_translate_y(obj, 2, LV_STATE_PRESSED);
    lv_obj_set_style_shadow_ofs_y(obj, 1, LV_STATE_PRESSED);
    lv_obj_set_style_shadow_width(obj, 4, LV_STATE_PRESSED);
}

inline void applyCtaPill(lv_obj_t* obj, const ThemePalette& p, lv_coord_t radius = 22) {
    if (!obj) return;
    lv_obj_set_style_bg_color(obj, c(p.ctaBg), 0);
    lv_obj_set_style_bg_grad_color(obj, c(p.gold), 0);
    lv_obj_set_style_bg_grad_dir(obj, LV_GRAD_DIR_VER, 0);
    lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, 0);
    lv_obj_set_style_border_color(obj, c(p.ctaBorder), 0);
    lv_obj_set_style_border_width(obj, 2, 0);
    lv_obj_set_style_border_opa(obj, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(obj, radius, 0);
    lv_obj_set_style_shadow_color(obj, c(p.cardShadow), 0);
    lv_obj_set_style_shadow_width(obj, 10, 0);
    lv_obj_set_style_shadow_ofs_x(obj, 0, 0);
    lv_obj_set_style_shadow_ofs_y(obj, 4, 0);
    lv_obj_set_style_shadow_opa(obj, p.cardShadowOpa, 0);
    lv_obj_set_style_translate_y(obj, 2, LV_STATE_PRESSED);
    lv_obj_set_style_shadow_ofs_y(obj, 1, LV_STATE_PRESSED);
}

inline void applySemanticPill(lv_obj_t* obj, uint32_t bgHex, uint32_t borderHex,
                              lv_coord_t radius = 14) {
    if (!obj) return;
    lv_obj_set_style_bg_color(obj, c(bgHex), 0);
    lv_obj_set_style_bg_grad_dir(obj, LV_GRAD_DIR_NONE, 0);
    lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, 0);
    lv_obj_set_style_border_color(obj, c(borderHex), 0);
    lv_obj_set_style_border_width(obj, 1, 0);
    lv_obj_set_style_border_opa(obj, LV_OPA_60, 0);
    lv_obj_set_style_radius(obj, radius, 0);
}

// ---- Lifecycle-Gated LVGL 8.4 Motion Primitives (Zero Heap Alloc) ----------
namespace anim {

inline void execTranslateX(void* var, int32_t v) {
    if (var) lv_obj_set_style_translate_x(static_cast<lv_obj_t*>(var), static_cast<lv_coord_t>(v), 0);
}

inline void execTranslateY(void* var, int32_t v) {
    if (var) lv_obj_set_style_translate_y(static_cast<lv_obj_t*>(var), static_cast<lv_coord_t>(v), 0);
}

inline void execSpringTranslateY(void* var, int32_t v) {
    if (var) lv_obj_set_style_translate_y(static_cast<lv_obj_t*>(var), static_cast<lv_coord_t>(v), 0);
}

inline void execBgOpa(void* var, int32_t v) {
    if (var) lv_obj_set_style_bg_opa(static_cast<lv_obj_t*>(var), static_cast<lv_opa_t>(v), 0);
}

inline void execBorderOpa(void* var, int32_t v) {
    if (var) lv_obj_set_style_border_opa(static_cast<lv_obj_t*>(var), static_cast<lv_opa_t>(v), 0);
}

inline void execOutlineOpa(void* var, int32_t v) {
    if (var) lv_obj_set_style_outline_opa(static_cast<lv_obj_t*>(var), static_cast<lv_opa_t>(v), 0);
}

inline void execOpa(void* var, int32_t v) {
    if (var) lv_obj_set_style_opa(static_cast<lv_obj_t*>(var), static_cast<lv_opa_t>(v), 0);
}

inline void execImgAngle(void* var, int32_t v) {
    if (var) lv_img_set_angle(static_cast<lv_obj_t*>(var), static_cast<int16_t>(v));
}

inline void execImgZoom(void* var, int32_t v) {
    if (var) lv_img_set_zoom(static_cast<lv_obj_t*>(var), static_cast<uint16_t>(v));
}

inline void startLoop(void* var, lv_anim_exec_xcb_t execCb, int32_t fromV, int32_t toV,
                      uint32_t halfPeriodMs, uint32_t delayMs = 0) {
    if (!var) return;
    lv_anim_del(var, execCb);
    lv_anim_t a;
    lv_anim_init(&a);
    lv_anim_set_var(&a, var);
    lv_anim_set_exec_cb(&a, execCb);
    lv_anim_set_values(&a, fromV, toV);
    lv_anim_set_time(&a, halfPeriodMs);
    lv_anim_set_playback_time(&a, halfPeriodMs);
    lv_anim_set_delay(&a, delayMs);
    lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
    lv_anim_set_path_cb(&a, lv_anim_path_ease_in_out);
    lv_anim_start(&a);
}

/// Gentle vertical bobbing (`0 -> -ampPx -> 0`). Do not combine with springInY or LV_STATE_PRESSED translate_y.
inline void floatY(lv_obj_t* obj, lv_coord_t ampPx, uint32_t halfPeriodMs, uint32_t delayMs = 0) {
    startLoop(obj, execTranslateY, 0, -ampPx, halfPeriodMs, delayMs);
}

inline void stopFloatY(lv_obj_t* obj) {
    if (!obj) return;
    lv_anim_del(obj, execTranslateY);
    lv_obj_set_style_translate_y(obj, 0, 0);
}

/// Smooth horizontal cloud drift (`0 -> +ampPx -> 0`).
inline void driftX(lv_obj_t* obj, lv_coord_t ampPx, uint32_t halfPeriodMs, uint32_t delayMs = 0) {
    startLoop(obj, execTranslateX, 0, ampPx, halfPeriodMs, delayMs);
}

inline void stopDriftX(lv_obj_t* obj) {
    if (!obj) return;
    lv_anim_del(obj, execTranslateX);
    lv_obj_set_style_translate_x(obj, 0, 0);
}

/// Soft Night star twinkle on background opacity.
inline void twinkleOpa(lv_obj_t* obj, lv_opa_t minOpa, lv_opa_t maxOpa,
                       uint32_t halfPeriodMs, uint32_t delayMs = 0) {
    startLoop(obj, execBgOpa, static_cast<int32_t>(minOpa), static_cast<int32_t>(maxOpa),
              halfPeriodMs, delayMs);
}

inline void stopTwinkleOpa(lv_obj_t* obj, lv_opa_t restOpa = LV_OPA_COVER) {
    if (!obj) return;
    lv_anim_del(obj, execBgOpa);
    lv_obj_set_style_bg_opa(obj, restOpa, 0);
}

inline void pulseBorderOpa(lv_obj_t* obj, lv_opa_t minOpa, lv_opa_t maxOpa, uint32_t halfPeriodMs) {
    startLoop(obj, execBorderOpa, static_cast<int32_t>(minOpa), static_cast<int32_t>(maxOpa),
              halfPeriodMs, 0);
}

inline void stopPulseBorderOpa(lv_obj_t* obj, lv_opa_t restOpa = LV_OPA_COVER) {
    if (!obj) return;
    lv_anim_del(obj, execBorderOpa);
    lv_obj_set_style_border_opa(obj, restOpa, 0);
}

inline void pulseOutlineOpa(lv_obj_t* obj, lv_opa_t minOpa, lv_opa_t maxOpa, uint32_t halfPeriodMs) {
    startLoop(obj, execOutlineOpa, static_cast<int32_t>(minOpa), static_cast<int32_t>(maxOpa),
              halfPeriodMs, 0);
}

inline void stopPulseOutlineOpa(lv_obj_t* obj, lv_opa_t restOpa = LV_OPA_TRANSP) {
    if (!obj) return;
    lv_anim_del(obj, execOutlineOpa);
    lv_obj_set_style_outline_opa(obj, restOpa, 0);
}

inline void pulseOpa(lv_obj_t* obj, lv_opa_t minOpa, lv_opa_t maxOpa, uint32_t halfPeriodMs) {
    startLoop(obj, execOpa, static_cast<int32_t>(minOpa), static_cast<int32_t>(maxOpa),
              halfPeriodMs, 0);
}

inline void stopPulseOpa(lv_obj_t* obj, lv_opa_t restOpa = LV_OPA_COVER) {
    if (!obj) return;
    lv_anim_del(obj, execOpa);
    lv_obj_set_style_opa(obj, restOpa, 0);
}

inline void wiggleAngle(lv_obj_t* img, int16_t ampTenthsDeg, uint32_t halfPeriodMs,
                        uint32_t delayMs = 0) {
    if (!img) return;
    lv_img_set_antialias(img, true);
    startLoop(img, execImgAngle, -ampTenthsDeg, ampTenthsDeg, halfPeriodMs, delayMs);
}

inline void stopWiggleAngle(lv_obj_t* img) {
    if (!img) return;
    lv_anim_del(img, execImgAngle);
    lv_img_set_angle(img, 0);
}

inline void pulseZoom(lv_obj_t* img, uint16_t minZoom, uint16_t maxZoom, uint32_t halfPeriodMs,
                      uint32_t delayMs = 0) {
    if (!img) return;
    lv_img_set_antialias(img, true);
    startLoop(img, execImgZoom, static_cast<int32_t>(minZoom), static_cast<int32_t>(maxZoom),
              halfPeriodMs, delayMs);
}

inline void stopPulseZoom(lv_obj_t* img, uint16_t restZoom = 256) {
    if (!img) return;
    lv_anim_del(img, execImgZoom);
    lv_img_set_zoom(img, restZoom);
}

/// Snappy card entrance (`fromOffsetY -> 0` with playful overshoot).
inline void springInY(lv_obj_t* obj, lv_coord_t fromOffsetY, uint32_t durationMs = 240,
                      uint32_t delayMs = 0) {
    if (!obj) return;
    lv_anim_del(obj, execSpringTranslateY);
    lv_obj_set_style_translate_y(obj, fromOffsetY, 0);
    lv_anim_t a;
    lv_anim_init(&a);
    lv_anim_set_var(&a, obj);
    lv_anim_set_exec_cb(&a, execSpringTranslateY);
    lv_anim_set_values(&a, fromOffsetY, 0);
    lv_anim_set_time(&a, durationMs);
    lv_anim_set_delay(&a, delayMs);
    lv_anim_set_path_cb(&a, lv_anim_path_overshoot);
    lv_anim_start(&a);
}

inline void stopSpringInY(lv_obj_t* obj) {
    if (!obj) return;
    lv_anim_del(obj, execSpringTranslateY);
    lv_obj_set_style_translate_y(obj, 0, 0);
}

/// One-shot zoom (+ optional spin) pop for Sun/Moon swap & celebration icons.
inline void popSpin(lv_obj_t* img, int16_t fromAngleTenths, uint16_t fromZoom,
                    uint16_t toZoom, uint32_t durationMs = 340) {
    if (!img) return;
    lv_img_set_antialias(img, true);
    lv_anim_del(img, execImgZoom);
    lv_anim_t az;
    lv_anim_init(&az);
    lv_anim_set_var(&az, img);
    lv_anim_set_exec_cb(&az, execImgZoom);
    lv_anim_set_values(&az, static_cast<int32_t>(fromZoom), static_cast<int32_t>(toZoom));
    lv_anim_set_time(&az, durationMs);
    lv_anim_set_path_cb(&az, lv_anim_path_overshoot);
    lv_anim_start(&az);

    if (fromAngleTenths != 0) {
        lv_anim_del(img, execImgAngle);
        lv_anim_t aa;
        lv_anim_init(&aa);
        lv_anim_set_var(&aa, img);
        lv_anim_set_exec_cb(&aa, execImgAngle);
        lv_anim_set_values(&aa, fromAngleTenths, 0);
        lv_anim_set_time(&aa, durationMs);
        lv_anim_set_path_cb(&aa, lv_anim_path_overshoot);
        lv_anim_start(&aa);
    }
}

} // namespace anim

// ---- Lightweight Procedural Day/Night Sky Backdrop -------------------------
struct SkyBackdrop {
    static constexpr uint8_t kCloudPuffs = 6;
    static constexpr uint8_t kStarCount = 8;
    static constexpr lv_opa_t kStarRestOpa[kStarCount] = {
        LV_OPA_80, LV_OPA_60, LV_OPA_90, LV_OPA_70,
        LV_OPA_80, LV_OPA_80, LV_OPA_70, LV_OPA_60,
    };

    lv_obj_t* host = nullptr;
    lv_obj_t* hillBack = nullptr;
    lv_obj_t* hillFront = nullptr;
    lv_obj_t* clouds[kCloudPuffs]{};
    lv_obj_t* stars[kStarCount]{};
    bool ambientActive = false;
    bool isNightMode = false;

    static void makeDecor(lv_obj_t* obj) {
        lv_obj_clear_flag(obj, LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_style_border_width(obj, 0, 0);
        lv_obj_set_style_pad_all(obj, 0, 0);
    }

    void create(lv_obj_t* parent) {
        host = parent;
        if (!parent) return;

        // Rolling meadow / twilight hills
        hillBack = lv_obj_create(parent);
        makeDecor(hillBack);
        lv_obj_set_size(hillBack, 360, 118);
        lv_obj_align(hillBack, LV_ALIGN_BOTTOM_RIGHT, 70, 56);
        lv_obj_set_style_radius(hillBack, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(hillBack, LV_OPA_COVER, 0);

        hillFront = lv_obj_create(parent);
        makeDecor(hillFront);
        lv_obj_set_size(hillFront, 340, 114);
        lv_obj_align(hillFront, LV_ALIGN_BOTTOM_LEFT, -60, 52);
        lv_obj_set_style_radius(hillFront, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(hillFront, LV_OPA_COVER, 0);

        // Two fluffy Day cloud clusters (3 puffs each)
        struct CloudSpec { lv_coord_t x, y, w, h; };
        static constexpr CloudSpec kClouds[kCloudPuffs] = {
            { 18, 42, 42, 22}, { 32, 32, 30, 26}, { 48, 42, 34, 20},
            {372, 46, 38, 20}, {388, 36, 28, 24}, {402, 46, 34, 18},
        };
        for (uint8_t i = 0; i < kCloudPuffs; ++i) {
            clouds[i] = lv_obj_create(parent);
            makeDecor(clouds[i]);
            lv_obj_set_pos(clouds[i], kClouds[i].x, kClouds[i].y);
            lv_obj_set_size(clouds[i], kClouds[i].w, kClouds[i].h);
            lv_obj_set_style_radius(clouds[i], LV_RADIUS_CIRCLE, 0);
            lv_obj_set_style_bg_opa(clouds[i], LV_OPA_70, 0);
        }

        // Eight soft Night stars scattered in upper sky
        struct StarSpec { lv_coord_t x, y, sz; };
        static constexpr StarSpec kStars[kStarCount] = {
            { 28,  26, 4}, { 96,  62, 3},
            {158,  20, 5}, {244,  48, 3},
            {314,  18, 4}, {386,  66, 5},
            {444,  28, 3}, {458,  92, 4},
        };
        for (uint8_t i = 0; i < kStarCount; ++i) {
            stars[i] = lv_obj_create(parent);
            makeDecor(stars[i]);
            lv_obj_set_pos(stars[i], kStars[i].x, kStars[i].y);
            lv_obj_set_size(stars[i], kStars[i].sz, kStars[i].sz);
            lv_obj_set_style_radius(stars[i], LV_RADIUS_CIRCLE, 0);
            lv_obj_set_style_bg_opa(stars[i], kStarRestOpa[i], 0);
        }

        const ThemeMode mode = activeTheme();
        applyTheme(palette(mode), mode == ThemeMode::Night);
    }

    void setAmbientActive(bool active) {
        if (!active) {
            stopAmbient();
            return;
        }
        if (ambientActive) return;
        ambientActive = true;
        startAmbientForCurrentMode();
    }

    void stopAmbient() {
        ambientActive = false;
        for (uint8_t i = 0; i < kCloudPuffs; ++i) {
            if (clouds[i]) anim::stopDriftX(clouds[i]);
        }
        for (uint8_t i = 0; i < kStarCount; ++i) {
            if (stars[i]) anim::stopTwinkleOpa(stars[i], kStarRestOpa[i]);
        }
    }

    void applyTheme(const ThemePalette& p, bool isNight) {
        isNightMode = isNight;
        if (host) {
            lv_obj_set_style_bg_color(host, c(p.skyTop), 0);
            lv_obj_set_style_bg_grad_color(host, c(p.skyBot), 0);
            lv_obj_set_style_bg_grad_dir(host, LV_GRAD_DIR_VER, 0);
            lv_obj_set_style_bg_opa(host, LV_OPA_COVER, 0);
        }
        if (hillBack) lv_obj_set_style_bg_color(hillBack, c(p.hillBack), 0);
        if (hillFront) lv_obj_set_style_bg_color(hillFront, c(p.hillFront), 0);

        for (uint8_t i = 0; i < kCloudPuffs; ++i) {
            if (!clouds[i]) continue;
            lv_obj_set_style_bg_color(clouds[i], c(p.cloudColor), 0);
            if (isNight) {
                anim::stopDriftX(clouds[i]);
                lv_obj_add_flag(clouds[i], LV_OBJ_FLAG_HIDDEN);
            } else {
                lv_obj_clear_flag(clouds[i], LV_OBJ_FLAG_HIDDEN);
            }
        }
        for (uint8_t i = 0; i < kStarCount; ++i) {
            if (!stars[i]) continue;
            lv_obj_set_style_bg_color(stars[i], c((i % 3 == 0) ? 0xBAE6FD : p.starColor), 0);
            if (isNight) {
                lv_obj_clear_flag(stars[i], LV_OBJ_FLAG_HIDDEN);
            } else {
                anim::stopTwinkleOpa(stars[i], kStarRestOpa[i]);
                lv_obj_add_flag(stars[i], LV_OBJ_FLAG_HIDDEN);
            }
        }
        if (ambientActive) {
            startAmbientForCurrentMode();
        }
    }

private:
    void startAmbientForCurrentMode() {
        if (isNightMode) {
            static constexpr uint16_t kPeriods[kStarCount] = {1100, 1600, 950, 1900, 1300, 1500, 1050, 1750};
            static constexpr uint16_t kDelays[kStarCount] = {0, 400, 200, 750, 300, 600, 150, 500};
            for (uint8_t i = 0; i < kCloudPuffs; ++i) {
                if (clouds[i]) anim::stopDriftX(clouds[i]);
            }
            for (uint8_t i = 0; i < kStarCount; ++i) {
                if (stars[i]) anim::twinkleOpa(stars[i], 40, 245, kPeriods[i], kDelays[i]);
            }
        } else {
            for (uint8_t i = 0; i < kStarCount; ++i) {
                if (stars[i]) anim::stopTwinkleOpa(stars[i], kStarRestOpa[i]);
            }
            for (uint8_t i = 0; i < kCloudPuffs; ++i) {
                if (!clouds[i]) continue;
                const bool leftCluster = (i < 3);
                anim::driftX(clouds[i], leftCluster ? 14 : 12,
                             leftCluster ? 6500u : 7600u,
                             leftCluster ? 0u : 1200u);
            }
        }
    }
};

/// Compact icon-paired timing string ("GO!", "<1m", "15m", "1h", "Soon").
inline void formatCompactWhen(char* out, size_t outLen, uint32_t nowEpoch, uint32_t startTime) {
    if (!out || outLen == 0) return;
    if (startTime == 0) {
        std::snprintf(out, outLen, "Soon");
        return;
    }
    if (nowEpoch >= startTime) {
        std::snprintf(out, outLen, "GO!");
        return;
    }
    const uint32_t delta = startTime - nowEpoch;
    if (delta < 60) {
        std::snprintf(out, outLen, "<1m");
    } else if (delta < 3600) {
        std::snprintf(out, outLen, "%um", static_cast<unsigned>((delta + 59) / 60));
    } else if (delta < 86400) {
        std::snprintf(out, outLen, "%uh", static_cast<unsigned>((delta + 1800) / 3600));
    } else {
        std::snprintf(out, outLen, "%ud", static_cast<unsigned>(delta / 86400));
    }
}

// ---- Legacy compatibility constants (kept so external code compiles) --------
constexpr uint32_t kSky = 0x0D1322;
constexpr uint32_t kSkyBand = 0x162035;
constexpr uint32_t kCloud = 0x1E293B;
constexpr uint32_t kWarmPanel = 0x162035;
constexpr uint32_t kInk = 0xF8FAFC;
constexpr uint32_t kQuiet = 0x94A3B8;
constexpr uint32_t kSunshine = 0xFBBF24;
constexpr uint32_t kSunshineSoft = 0xFDE68A;
constexpr uint32_t kMint = 0x34D399;
constexpr uint32_t kMintDeep = 0x10B981;
constexpr uint32_t kCoral = 0xFB7185;
constexpr uint32_t kSkyAccent = 0x38BDF8;
constexpr uint32_t kTrack = 0x1E293B;
constexpr uint32_t kEgg = 0xFBBF24;
constexpr uint32_t kEggRim = 0xFDE68A;
constexpr uint32_t kBox = 0x818CF8;
constexpr uint32_t kBoxRim = 0xA5B4FC;
constexpr uint32_t kAmber = 0xF59E0B;
constexpr uint32_t kScrim = 0x0A0F1D;

constexpr const char* rcInk = "F8FAFC";
constexpr const char* rcQuiet = "94A3B8";
constexpr const char* rcSunshine = "FBBF24";
constexpr const char* rcMint = "34D399";
constexpr const char* rcMintBright = "6EE7B7";
constexpr const char* rcCoral = "FB7185";
constexpr const char* rcSky = "38BDF8";
constexpr const char* rcAmber = "F59E0B";
constexpr const char* rcWhite = "FFFFFF";

} // namespace tappyheroes::adapters::scenes::kid
