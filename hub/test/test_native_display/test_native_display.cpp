// =============================================================================
// Tappy Heroes — Native Display / LVGL Tests (run in CI, no hardware)
//
// Tests LVGL widget creation, properties, and layout logic on x86.
// Run with: pio test -e native -f test_native_display
// =============================================================================

#include <unity.h>
#include <lvgl.h>
#include "adapters/scenes/KidTheme.h"
#include "assets/hub_icons.h"

static constexpr uint16_t SCREEN_W = 480;
static constexpr uint16_t SCREEN_H = 320;

static lv_disp_draw_buf_t drawBuf;
static lv_color_t         buf1[SCREEN_W * 10];
static bool               lvgl_ready = false;

// Stub flush callback
static void stub_flush(lv_disp_drv_t* drv, const lv_area_t* area,
                       lv_color_t* color_p) {
    lv_disp_flush_ready(drv);
}

static void init_lvgl() {
    if (lvgl_ready) return;
    lv_init();
    lv_disp_draw_buf_init(&drawBuf, buf1, NULL, SCREEN_W * 10);

    static lv_disp_drv_t drv;
    lv_disp_drv_init(&drv);
    drv.hor_res  = SCREEN_W;
    drv.ver_res  = SCREEN_H;
    drv.flush_cb = stub_flush;
    drv.draw_buf = &drawBuf;
    lv_disp_drv_register(&drv);

    lvgl_ready = true;
}

// =====================================================================
//  1. LVGL Init
// =====================================================================

void test_lvgl_screen_exists() {
    lv_obj_t* scr = lv_scr_act();
    TEST_ASSERT_NOT_NULL(scr);
}

void test_lvgl_display_resolution() {
    lv_disp_t* disp = lv_disp_get_default();
    TEST_ASSERT_NOT_NULL(disp);
    TEST_ASSERT_EQUAL_INT32(SCREEN_W, lv_disp_get_hor_res(disp));
    TEST_ASSERT_EQUAL_INT32(SCREEN_H, lv_disp_get_ver_res(disp));
}

// =====================================================================
//  2. Widget Creation
// =====================================================================

void test_create_label() {
    lv_obj_t* label = lv_label_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(label);
    lv_label_set_text(label, "Hello Tappy Heroes");
    TEST_ASSERT_EQUAL_STRING("Hello Tappy Heroes", lv_label_get_text(label));
    lv_obj_del(label);
}

void test_create_button_with_label() {
    lv_obj_t* btn = lv_btn_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(btn);
    lv_obj_t* lbl = lv_label_create(btn);
    lv_label_set_text(lbl, "Scan");
    TEST_ASSERT_EQUAL_STRING("Scan", lv_label_get_text(lbl));
    lv_obj_del(btn);
}

void test_create_bar() {
    lv_obj_t* bar = lv_bar_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(bar);
    lv_bar_set_range(bar, 0, 100);
    lv_bar_set_value(bar, 42, LV_ANIM_OFF);
    TEST_ASSERT_EQUAL_INT32(42, lv_bar_get_value(bar));
    lv_obj_del(bar);
}

void test_create_arc() {
    lv_obj_t* arc = lv_arc_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(arc);
    lv_arc_set_range(arc, 0, 360);
    lv_arc_set_value(arc, 270);
    TEST_ASSERT_EQUAL_INT32(270, lv_arc_get_value(arc));
    lv_obj_del(arc);
}

void test_create_slider() {
    lv_obj_t* slider = lv_slider_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(slider);
    lv_slider_set_range(slider, -50, 50);
    lv_slider_set_value(slider, 25, LV_ANIM_OFF);
    TEST_ASSERT_EQUAL_INT32(25, lv_slider_get_value(slider));
    lv_obj_del(slider);
}

void test_create_switch() {
    lv_obj_t* sw = lv_switch_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(sw);
    TEST_ASSERT_FALSE(lv_obj_has_state(sw, LV_STATE_CHECKED));
    lv_obj_add_state(sw, LV_STATE_CHECKED);
    TEST_ASSERT_TRUE(lv_obj_has_state(sw, LV_STATE_CHECKED));
    lv_obj_del(sw);
}

void test_create_checkbox() {
    lv_obj_t* cb = lv_checkbox_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(cb);
    lv_checkbox_set_text(cb, "Enable Sound");
    TEST_ASSERT_EQUAL_STRING("Enable Sound", lv_checkbox_get_text(cb));
    lv_obj_del(cb);
}

void test_create_dropdown() {
    lv_obj_t* dd = lv_dropdown_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(dd);
    lv_dropdown_set_options(dd, "Warrior\nMage\nRogue");
    TEST_ASSERT_EQUAL_UINT16(3, lv_dropdown_get_option_cnt(dd));
    lv_dropdown_set_selected(dd, 1);
    TEST_ASSERT_EQUAL_UINT16(1, lv_dropdown_get_selected(dd));
    lv_obj_del(dd);
}

// =====================================================================
//  3. Layout
// =====================================================================

void test_flex_layout_children() {
    lv_obj_t* cont = lv_obj_create(lv_scr_act());
    lv_obj_set_size(cont, 480, 80);
    lv_obj_set_flex_flow(cont, LV_FLEX_FLOW_ROW);

    for (int i = 0; i < 4; i++) {
        lv_obj_t* child = lv_btn_create(cont);
        lv_obj_set_size(child, 80, 40);
    }

    lv_tick_inc(16);
    lv_timer_handler();

    TEST_ASSERT_EQUAL_UINT32(4, lv_obj_get_child_cnt(cont));
    lv_obj_del(cont);
}

void test_screen_child_management() {
    lv_obj_t* scr = lv_scr_act();
    uint32_t before = lv_obj_get_child_cnt(scr);

    lv_obj_t* a = lv_label_create(scr);
    lv_obj_t* b = lv_label_create(scr);
    TEST_ASSERT_EQUAL_UINT32(before + 2, lv_obj_get_child_cnt(scr));

    lv_obj_del(a);
    lv_obj_del(b);
    TEST_ASSERT_EQUAL_UINT32(before, lv_obj_get_child_cnt(scr));
}

// =====================================================================
//  4. Render Stress
// =====================================================================

void test_render_stress_50_frames() {
    for (int i = 0; i < 50; i++) {
        lv_obj_t* lbl = lv_label_create(lv_scr_act());
        lv_label_set_text_fmt(lbl, "Frame %d", i);
        lv_tick_inc(16);
        lv_timer_handler();
        lv_obj_del(lbl);
    }
    TEST_PASS();
}

// =====================================================================
//  5. Day / Night Theme & Quest Activity Icon Matching
// =====================================================================

void test_kid_theme_auto_day_night_hours() {
    using tappyheroes::adapters::scenes::kid::isNightHour;
    TEST_ASSERT_TRUE(isNightHour(0));
    TEST_ASSERT_TRUE(isNightHour(5));
    TEST_ASSERT_FALSE(isNightHour(6));
    TEST_ASSERT_FALSE(isNightHour(12));
    TEST_ASSERT_FALSE(isNightHour(18));
    TEST_ASSERT_TRUE(isNightHour(19));
    TEST_ASSERT_TRUE(isNightHour(23));
}

void test_kid_theme_palettes_distinct_and_high_contrast() {
    using namespace tappyheroes::adapters::scenes::kid;
    const ThemePalette& day = palette(ThemeMode::Day);
    const ThemePalette& night = palette(ThemeMode::Night);

    TEST_ASSERT_NOT_EQUAL(day.skyTop, night.skyTop);
    TEST_ASSERT_NOT_EQUAL(day.cardBg, night.cardBg);
    TEST_ASSERT_NOT_EQUAL(day.ink, night.ink);

    // Day ink must be dark; Night ink must be light.
    const uint32_t dayR = (day.ink >> 16) & 0xFF;
    const uint32_t dayG = (day.ink >> 8) & 0xFF;
    const uint32_t dayB = day.ink & 0xFF;
    const uint32_t nightR = (night.ink >> 16) & 0xFF;
    const uint32_t nightG = (night.ink >> 8) & 0xFF;
    const uint32_t nightB = night.ink & 0xFF;
    TEST_ASSERT_TRUE((dayR + dayG + dayB) < 200);
    TEST_ASSERT_TRUE((nightR + nightG + nightB) > 650);

    // Default activeTheme toggle roundtrip
    setActiveTheme(ThemeMode::Night);
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(ThemeMode::Night),
                            static_cast<uint8_t>(activeTheme()));
    setActiveTheme(ThemeMode::Day);
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(ThemeMode::Day),
                            static_cast<uint8_t>(activeTheme()));
}

void test_quest_icon_keyword_matching() {
    using tappyheroes::assets::QuestIconId;
    using tappyheroes::assets::questIconIdForTitle;

    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Toothbrush),
                            static_cast<uint8_t>(questIconIdForTitle("Brush teeth")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Bed),
                            static_cast<uint8_t>(questIconIdForTitle("Make bed")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Book),
                            static_cast<uint8_t>(questIconIdForTitle("Read book")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Shoes),
                            static_cast<uint8_t>(questIconIdForTitle("Put on shoes")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Clean),
                            static_cast<uint8_t>(questIconIdForTitle("Clean room")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Meal),
                            static_cast<uint8_t>(questIconIdForTitle("Eat dinner")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Bath),
                            static_cast<uint8_t>(questIconIdForTitle("Take bath")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Study),
                            static_cast<uint8_t>(questIconIdForTitle("Math homework")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Star),
                            static_cast<uint8_t>(questIconIdForTitle("Walk dog")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Star),
                            static_cast<uint8_t>(questIconIdForTitle("")));
    TEST_ASSERT_EQUAL_UINT8(static_cast<uint8_t>(QuestIconId::Star),
                            static_cast<uint8_t>(questIconIdForTitle(nullptr)));
}

void test_kid_anim_helpers_start_and_stop_cleanly() {
    using namespace tappyheroes::adapters::scenes::kid;

    lv_obj_t* box = lv_obj_create(lv_scr_act());
    lv_obj_t* icon = lv_img_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(box);
    TEST_ASSERT_NOT_NULL(icon);

    anim::floatY(box, 5, 600);
    anim::driftX(box, 10, 600);
    anim::twinkleOpa(box, LV_OPA_30, LV_OPA_COVER, 500);
    anim::pulseBorderOpa(box, LV_OPA_40, LV_OPA_COVER, 500);
    anim::pulseOutlineOpa(box, LV_OPA_TRANSP, LV_OPA_COVER, 500);
    anim::wiggleAngle(icon, 90, 500);
    anim::pulseZoom(icon, 200, 260, 500);

    lv_obj_t* springBox = lv_obj_create(lv_scr_act());
    anim::springInY(springBox, 16, 180);

    lv_tick_inc(250);
    lv_timer_handler();
    TEST_ASSERT_GREATER_THAN_UINT16(0, lv_anim_count_running());

    anim::stopFloatY(box);
    anim::stopDriftX(box);
    anim::stopTwinkleOpa(box, LV_OPA_COVER);
    anim::stopPulseBorderOpa(box, LV_OPA_COVER);
    anim::stopPulseOutlineOpa(box, LV_OPA_TRANSP);
    anim::stopWiggleAngle(icon);
    anim::stopPulseZoom(icon, 256);
    anim::stopSpringInY(springBox);

    TEST_ASSERT_EQUAL_INT32(0, lv_obj_get_style_translate_y(box, 0));
    TEST_ASSERT_EQUAL_INT32(0, lv_obj_get_style_translate_x(box, 0));
    TEST_ASSERT_EQUAL_INT32(0, lv_img_get_angle(icon));
    TEST_ASSERT_EQUAL_INT32(0, lv_obj_get_style_translate_y(springBox, 0));

    lv_obj_del(springBox);
    lv_obj_del(icon);
    lv_obj_del(box);
}

void test_sky_backdrop_ambient_day_and_night_lifecycle() {
    using namespace tappyheroes::adapters::scenes::kid;

    lv_obj_t* host = lv_obj_create(lv_scr_act());
    TEST_ASSERT_NOT_NULL(host);
    lv_obj_set_size(host, 480, 320);

    SkyBackdrop sky;
    sky.create(host);
    sky.applyTheme(palette(ThemeMode::Day), false);
    TEST_ASSERT_EQUAL_UINT16(0, lv_anim_count_running());

    sky.setAmbientActive(true);
    lv_tick_inc(100);
    lv_timer_handler();
    TEST_ASSERT_GREATER_THAN_UINT16(0, lv_anim_count_running());

    sky.applyTheme(palette(ThemeMode::Night), true);
    lv_tick_inc(100);
    lv_timer_handler();
    TEST_ASSERT_GREATER_THAN_UINT16(0, lv_anim_count_running());

    sky.setAmbientActive(false);
    lv_tick_inc(50);
    lv_timer_handler();
    TEST_ASSERT_EQUAL_UINT16(0, lv_anim_count_running());

    lv_obj_del(host);
}

// =====================================================================
//  Test runner
// =====================================================================

void setUp() {}
void tearDown() {}

int main(int argc, char** argv) {
    init_lvgl();

    UNITY_BEGIN();

    // Init
    RUN_TEST(test_lvgl_screen_exists);
    RUN_TEST(test_lvgl_display_resolution);

    // Widgets
    RUN_TEST(test_create_label);
    RUN_TEST(test_create_button_with_label);
    RUN_TEST(test_create_bar);
    RUN_TEST(test_create_arc);
    RUN_TEST(test_create_slider);
    RUN_TEST(test_create_switch);
    RUN_TEST(test_create_checkbox);
    RUN_TEST(test_create_dropdown);

    // Layout
    RUN_TEST(test_flex_layout_children);
    RUN_TEST(test_screen_child_management);

    // Stress
    RUN_TEST(test_render_stress_50_frames);

    // Theme & Icons
    RUN_TEST(test_kid_theme_auto_day_night_hours);
    RUN_TEST(test_kid_theme_palettes_distinct_and_high_contrast);
    RUN_TEST(test_quest_icon_keyword_matching);
    RUN_TEST(test_kid_anim_helpers_start_and_stop_cleanly);
    RUN_TEST(test_sky_backdrop_ambient_day_and_night_lifecycle);

    return UNITY_END();
}
