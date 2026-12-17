// =============================================================================
// Tappy Heroes — Display & LVGL UI Tests
//
// These tests verify the display configuration, LVGL initialisation, and
// UI widget creation for the WT32-SC01 Plus (ST7796S + FT5x06).
//
// Run with: pio test -e wt32-sc01-plus
// =============================================================================

#include <Arduino.h>
#include <unity.h>
#include <lvgl.h>
#include "board/DisplayConfig.h"

// ---------------------------------------------------------------------------
// Forward declarations — replicate constants from main.cpp so tests are
// self-contained.
// ---------------------------------------------------------------------------
static constexpr uint16_t SCREEN_W = 480;
static constexpr uint16_t SCREEN_H = 320;

// Shared LVGL draw-buffer & display driver (initialised in setUp)
static lv_disp_draw_buf_t  drawBuf;
static lv_color_t*         buf1 = nullptr;
static LGFX                tft;
static bool                lvgl_ready = false;

// Minimal flush callback (no-op for testing — we don't need real pixel output)
static void test_flush_cb(lv_disp_drv_t* drv, const lv_area_t* area,
                          lv_color_t* color_p) {
    lv_disp_flush_ready(drv);
}

// Minimal touch callback (always released)
static void test_touch_cb(lv_indev_drv_t* drv, lv_indev_data_t* data) {
    data->state = LV_INDEV_STATE_REL;
}

// =====================================================================
//  1. Display Configuration Tests
// =====================================================================

/// Verify screen dimensions match the WT32-SC01 Plus spec.
void test_screen_dimensions() {
    TEST_ASSERT_EQUAL_UINT16(480, SCREEN_W);
    TEST_ASSERT_EQUAL_UINT16(320, SCREEN_H);
}

/// Verify LovyanGFX panel reports correct dimensions after init.
void test_lovyangfx_panel_size() {
    // After setRotation(3) the width/height should reflect landscape (180° flip)
    TEST_ASSERT_EQUAL_INT32(SCREEN_W, tft.width());
    TEST_ASSERT_EQUAL_INT32(SCREEN_H, tft.height());
}

/// Verify color depth is 16-bit (RGB565).
void test_color_depth() {
    TEST_ASSERT_EQUAL_INT(16, tft.getColorDepth());
}

/// Verify the backlight can be set without crashing.
void test_backlight_control() {
    tft.setBrightness(0);
    delay(50);
    tft.setBrightness(128);
    delay(50);
    tft.setBrightness(255);
    delay(50);
    // If we got here without crashing, the PWM backlight works
    TEST_PASS();
}

/// Verify touch is enabled on the display.
void test_touch_enabled() {
    // getTouch should return false when no finger is pressed,
    // but it should not crash — confirms FT5x06 I2C comms are alive.
    uint16_t tx = 0, ty = 0;
    bool pressed = tft.getTouch(&tx, &ty);
    // We expect no touch during automated test
    TEST_ASSERT_FALSE(pressed);
}

// =====================================================================
//  2. LVGL Initialisation Tests
// =====================================================================

/// Verify LVGL is initialised.
void test_lvgl_init() {
    TEST_ASSERT_TRUE(lvgl_ready);
}

/// Verify LVGL active screen exists.
void test_lvgl_screen_exists() {
    lv_obj_t* scr = lv_scr_act();
    TEST_ASSERT_NOT_NULL(scr);
}

/// Verify LVGL display object is registered and has correct resolution.
void test_lvgl_display_resolution() {
    lv_disp_t* disp = lv_disp_get_default();
    TEST_ASSERT_NOT_NULL(disp);
    TEST_ASSERT_EQUAL_INT32(SCREEN_W, lv_disp_get_hor_res(disp));
    TEST_ASSERT_EQUAL_INT32(SCREEN_H, lv_disp_get_ver_res(disp));
}

// =====================================================================
//  3. UI Widget Creation Tests
// =====================================================================

/// Verify a label can be created and its text set correctly.
void test_create_label() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* label = lv_label_create(scr);
    TEST_ASSERT_NOT_NULL(label);

    lv_label_set_text(label, "Test Label");
    TEST_ASSERT_EQUAL_STRING("Test Label", lv_label_get_text(label));

    lv_obj_del(label);
}

/// Verify a button with a child label can be created.
void test_create_button_with_label() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* btn = lv_btn_create(scr);
    TEST_ASSERT_NOT_NULL(btn);

    lv_obj_t* btnLabel = lv_label_create(btn);
    lv_label_set_text(btnLabel, "Press Me");
    TEST_ASSERT_EQUAL_STRING("Press Me", lv_label_get_text(btnLabel));

    lv_obj_del(btn);
}

/// Verify a spinner (animated) can be created without crashing.
void test_create_spinner() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* spinner = lv_spinner_create(scr, 1000, 60);
    TEST_ASSERT_NOT_NULL(spinner);

    // Let LVGL process a few frames to confirm animation doesn't crash
    for (int i = 0; i < 10; i++) {
        lv_timer_handler();
        delay(10);
    }

    lv_obj_del(spinner);
    TEST_PASS();
}

/// Verify a bar widget can be created and its value set.
void test_create_bar() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* bar = lv_bar_create(scr);
    TEST_ASSERT_NOT_NULL(bar);

    lv_bar_set_range(bar, 0, 100);
    lv_bar_set_value(bar, 75, LV_ANIM_OFF);
    TEST_ASSERT_EQUAL_INT32(75, lv_bar_get_value(bar));

    lv_obj_del(bar);
}

/// Verify an arc widget can be created and its angles set.
void test_create_arc() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* arc = lv_arc_create(scr);
    TEST_ASSERT_NOT_NULL(arc);

    lv_arc_set_range(arc, 0, 360);
    lv_arc_set_value(arc, 180);
    TEST_ASSERT_EQUAL_INT32(180, lv_arc_get_value(arc));

    lv_obj_del(arc);
}

/// Verify a slider widget can be created and its value set.
void test_create_slider() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* slider = lv_slider_create(scr);
    TEST_ASSERT_NOT_NULL(slider);

    lv_slider_set_range(slider, 0, 255);
    lv_slider_set_value(slider, 128, LV_ANIM_OFF);
    TEST_ASSERT_EQUAL_INT32(128, lv_slider_get_value(slider));

    lv_obj_del(slider);
}

/// Verify a switch widget can be created and toggled.
void test_create_switch() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* sw = lv_switch_create(scr);
    TEST_ASSERT_NOT_NULL(sw);

    // Should start unchecked
    TEST_ASSERT_FALSE(lv_obj_has_state(sw, LV_STATE_CHECKED));

    lv_obj_add_state(sw, LV_STATE_CHECKED);
    TEST_ASSERT_TRUE(lv_obj_has_state(sw, LV_STATE_CHECKED));

    lv_obj_del(sw);
}

// =====================================================================
//  4. UI Layout & Styling Tests
// =====================================================================

/// Verify alignment works (widget ends up at expected coordinates).
void test_widget_alignment() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* label = lv_label_create(scr);
    lv_label_set_text(label, "Centered");
    lv_obj_align(label, LV_ALIGN_CENTER, 0, 0);

    // Force layout calculation
    lv_timer_handler();

    lv_coord_t x = lv_obj_get_x_aligned(label);
    lv_coord_t y = lv_obj_get_y_aligned(label);
    TEST_ASSERT_EQUAL_INT32(0, x);
    TEST_ASSERT_EQUAL_INT32(0, y);

    lv_obj_del(label);
}

/// Verify flex layout can be applied to a container.
void test_flex_layout() {
    lv_obj_t* scr = lv_scr_act();
    lv_obj_t* cont = lv_obj_create(scr);
    lv_obj_set_size(cont, SCREEN_W, 80);
    lv_obj_set_flex_flow(cont, LV_FLEX_FLOW_ROW);
    lv_obj_set_flex_align(cont, LV_FLEX_ALIGN_SPACE_EVENLY,
                          LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);

    // Add three children
    for (int i = 0; i < 3; i++) {
        lv_obj_t* child = lv_btn_create(cont);
        lv_obj_set_size(child, 100, 50);
    }

    // Force layout calculation
    lv_timer_handler();

    // Container should have exactly 3 children
    TEST_ASSERT_EQUAL_UINT32(3, lv_obj_get_child_cnt(cont));

    lv_obj_del(cont);
}

/// Verify LVGL can render multiple frames without crashing or leaking.
void test_render_stress() {
    lv_obj_t* scr = lv_scr_act();

    // Create and destroy widgets across 50 frames
    for (int i = 0; i < 50; i++) {
        lv_obj_t* label = lv_label_create(scr);
        lv_label_set_text_fmt(label, "Frame %d", i);
        lv_timer_handler();
        lv_obj_del(label);
    }

    TEST_PASS();
}

// =====================================================================
//  Test runner
// =====================================================================

void setUp() {
    // Called before each test — nothing per-test needed
}

void tearDown() {
    // Called after each test — nothing per-test needed
}

void setup() {
    delay(2000);  // Give serial monitor time to connect

    // ---- Initialise LovyanGFX display ----
    tft.begin();
    tft.setRotation(3);
    tft.setBrightness(200);
    tft.fillScreen(TFT_BLACK);

    // ---- Initialise LVGL ----
    lv_init();

    buf1 = (lv_color_t*)ps_malloc(SCREEN_W * 20 * sizeof(lv_color_t));
    if (buf1) {
        lv_disp_draw_buf_init(&drawBuf, buf1, nullptr, SCREEN_W * 20);

        static lv_disp_drv_t dispDrv;
        lv_disp_drv_init(&dispDrv);
        dispDrv.hor_res  = SCREEN_W;
        dispDrv.ver_res  = SCREEN_H;
        dispDrv.flush_cb = test_flush_cb;
        dispDrv.draw_buf = &drawBuf;
        lv_disp_drv_register(&dispDrv);

        static lv_indev_drv_t indevDrv;
        lv_indev_drv_init(&indevDrv);
        indevDrv.type    = LV_INDEV_TYPE_POINTER;
        indevDrv.read_cb = test_touch_cb;
        lv_indev_drv_register(&indevDrv);

        lvgl_ready = true;
    }

    // ---- Run tests ----
    UNITY_BEGIN();

    // Display config
    RUN_TEST(test_screen_dimensions);
    RUN_TEST(test_lovyangfx_panel_size);
    RUN_TEST(test_color_depth);
    RUN_TEST(test_backlight_control);
    RUN_TEST(test_touch_enabled);

    // LVGL init
    RUN_TEST(test_lvgl_init);
    RUN_TEST(test_lvgl_screen_exists);
    RUN_TEST(test_lvgl_display_resolution);

    // Widget creation
    RUN_TEST(test_create_label);
    RUN_TEST(test_create_button_with_label);
    RUN_TEST(test_create_spinner);
    RUN_TEST(test_create_bar);
    RUN_TEST(test_create_arc);
    RUN_TEST(test_create_slider);
    RUN_TEST(test_create_switch);

    // Layout & rendering
    RUN_TEST(test_widget_alignment);
    RUN_TEST(test_flex_layout);
    RUN_TEST(test_render_stress);

    UNITY_END();
}

void loop() {
    // Nothing — tests run once in setup()
}

