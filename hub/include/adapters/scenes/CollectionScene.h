// =============================================================================
// Tappy Heroes — Collection screen (Pet Arena pack plates)
// Soft Clay Toy Day & Night shelf: icon-only Back, 3-up plush pedestals,
// PixelFX gem bursts, and pure graphic Treat Trail dock (zero text/digits).
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "assets/hub_icons.h"
#include "board/AsciiText.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>
#include <cstdint>

namespace tappyheroes::adapters::scenes {

class CollectionScene {
public:
    static constexpr uint8_t kMaxPlates = 16;
    static constexpr uint8_t kCols = 3;
    static constexpr uint16_t kZoomRest = 96;
    static constexpr uint16_t kZoomDim = 86;
    static constexpr uint16_t kZoomSpotlight = 112;
    static constexpr uint16_t kZoomPress = 200;
    static constexpr uint16_t kZoomBounce = 236;
    static constexpr uint8_t kHeartCount = 6;
    static constexpr lv_coord_t kCellW = 148;
    static constexpr lv_coord_t kCellH = 148;
    static constexpr lv_coord_t kCellGap = 8;
    static constexpr lv_coord_t kCellZoomW = 176;
    static constexpr lv_coord_t kCellZoomH = 206;
    static constexpr lv_coord_t kHeaderH = 50;
    static constexpr lv_coord_t kTreatStripH = 58;
    static constexpr lv_coord_t kTreatTrackX = 56;
    static constexpr lv_coord_t kTreatTrackW = 336;
    static constexpr uint8_t kTreatStoneCount = 4;

    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();
        const kid::ThemePalette& p = kid::palette(mode);

        m_screen = lv_obj_create(NULL);
        lv_obj_clear_flag(m_screen, LV_OBJ_FLAG_SCROLLABLE);

        // 1. Atmospheric Sky Backdrop
        m_sky.create(m_screen);

        // 2. Top Header (always foreground so zoomed cells never cover Back)
        m_header = lv_obj_create(m_screen);
        lv_obj_set_size(m_header, 480, kHeaderH);
        lv_obj_align(m_header, LV_ALIGN_TOP_MID, 0, 0);
        lv_obj_set_style_bg_opa(m_header, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(m_header, 0, 0);
        lv_obj_set_style_radius(m_header, 0, 0);
        lv_obj_set_style_pad_hor(m_header, 10, 0);
        lv_obj_set_style_pad_ver(m_header, 5, 0);
        lv_obj_clear_flag(m_header, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        // Icon-only clay Back pill (56x40, generous click area)
        m_btnBack = lv_obj_create(m_header);
        lv_obj_set_size(m_btnBack, 56, 40);
        lv_obj_align(m_btnBack, LV_ALIGN_LEFT_MID, 0, 0);
        lv_obj_set_style_pad_all(m_btnBack, 0, 0);
        lv_obj_set_ext_click_area(m_btnBack, 16);
        lv_obj_clear_flag(m_btnBack, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_btnBack, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_btnBack, onBack, LV_EVENT_CLICKED, host);

        lv_obj_t* imgBack = lv_img_create(m_btnBack);
        lv_img_set_src(imgBack, &img_icon_back);
        lv_obj_center(imgBack);
        lv_obj_clear_flag(imgBack, LV_OBJ_FLAG_CLICKABLE);

        // Center Title Pill (paw icon + Kid Name)
        m_titleCont = lv_obj_create(m_header);
        lv_obj_set_size(m_titleCont, LV_SIZE_CONTENT, 38);
        lv_obj_align(m_titleCont, LV_ALIGN_CENTER, 0, 0);
        lv_obj_set_style_pad_hor(m_titleCont, 14, 0);
        lv_obj_set_style_pad_ver(m_titleCont, 4, 0);
        lv_obj_set_flex_flow(m_titleCont, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_titleCont, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_titleCont, 8, 0);
        lv_obj_clear_flag(m_titleCont, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* pawImg = lv_img_create(m_titleCont);
        lv_img_set_src(pawImg, &img_icon_paw);
        lv_img_set_zoom(pawImg, 200); // 28px -> ~22px
        lv_obj_clear_flag(pawImg, LV_OBJ_FLAG_CLICKABLE);

        m_titleLabel = lv_label_create(m_titleCont);
        lv_label_set_text(m_titleLabel, "Hero");
        lv_obj_set_style_text_font(m_titleLabel, &lv_font_montserrat_20, 0);
        lv_obj_clear_flag(m_titleLabel, LV_OBJ_FLAG_CLICKABLE);

        // Right Pet Count Pill
        m_countPill = lv_obj_create(m_header);
        lv_obj_set_size(m_countPill, LV_SIZE_CONTENT, 32);
        lv_obj_align(m_countPill, LV_ALIGN_RIGHT_MID, 0, 0);
        lv_obj_set_style_pad_hor(m_countPill, 12, 0);
        lv_obj_set_style_pad_ver(m_countPill, 4, 0);
        lv_obj_clear_flag(m_countPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_countLabel = lv_label_create(m_countPill);
        lv_label_set_text(m_countLabel, "0");
        lv_obj_set_style_text_font(m_countLabel, &lv_font_montserrat_14, 0);
        lv_obj_center(m_countLabel);
        lv_obj_clear_flag(m_countLabel, LV_OBJ_FLAG_CLICKABLE);

        // 3. Pure Graphic Treat Trail Dock (bottom, 456x50, zero text/digits)
        m_treatStrip = lv_obj_create(m_screen);
        lv_obj_set_size(m_treatStrip, 456, 50);
        lv_obj_align(m_treatStrip, LV_ALIGN_BOTTOM_MID, 0, -6);
        lv_obj_set_style_pad_all(m_treatStrip, 0, 0);
        lv_obj_add_flag(m_treatStrip, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_treatStrip, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        // Left Start Medallion (cute star icon)
        m_treatStartIcon = lv_img_create(m_treatStrip);
        lv_img_set_src(m_treatStartIcon, &img_quest_star);
        lv_img_set_zoom(m_treatStartIcon, 210); // 36px -> ~30px
        lv_img_set_antialias(m_treatStartIcon, true);
        lv_obj_align(m_treatStartIcon, LV_ALIGN_LEFT_MID, 12, 0);
        lv_obj_clear_flag(m_treatStartIcon, LV_OBJ_FLAG_CLICKABLE);

        // Candy-capsule progress track
        m_treatBar = lv_bar_create(m_treatStrip);
        lv_obj_set_size(m_treatBar, kTreatTrackW, 20);
        lv_obj_align(m_treatBar, LV_ALIGN_LEFT_MID, kTreatTrackX, 0);
        lv_bar_set_range(m_treatBar, 0, 100);
        lv_bar_set_value(m_treatBar, 0, LV_ANIM_OFF);
        lv_obj_set_style_bg_opa(m_treatBar, LV_OPA_COVER, LV_PART_MAIN);
        lv_obj_set_style_radius(m_treatBar, 10, LV_PART_MAIN);
        lv_obj_set_style_border_width(m_treatBar, 1, LV_PART_MAIN);
        lv_obj_set_style_bg_opa(m_treatBar, LV_OPA_COVER, LV_PART_INDICATOR);
        lv_obj_set_style_radius(m_treatBar, 10, LV_PART_INDICATOR);
        lv_obj_clear_flag(m_treatBar, LV_OBJ_FLAG_CLICKABLE);

        // 4 stepping-stone star gems along the trail (25%, 50%, 75%, 100%)
        for (uint8_t i = 0; i < kTreatStoneCount; ++i) {
            const uint8_t milestonePct = static_cast<uint8_t>((i + 1) * 25);
            const lv_coord_t stoneX =
                kTreatTrackX +
                static_cast<lv_coord_t>((static_cast<int32_t>(kTreatTrackW) * milestonePct) / 100) - 9;
            m_treatStones[i] = lv_obj_create(m_treatStrip);
            lv_obj_set_size(m_treatStones[i], 18, 18);
            lv_obj_align(m_treatStones[i], LV_ALIGN_LEFT_MID, stoneX, 0);
            lv_obj_set_style_radius(m_treatStones[i], LV_RADIUS_CIRCLE, 0);
            lv_obj_set_style_bg_opa(m_treatStones[i], LV_OPA_COVER, 0);
            lv_obj_set_style_border_width(m_treatStones[i], 2, 0);
            lv_obj_set_style_pad_all(m_treatStones[i], 0, 0);
            lv_obj_clear_flag(m_treatStones[i], LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

            m_treatStoneCores[i] = lv_obj_create(m_treatStones[i]);
            lv_obj_set_size(m_treatStoneCores[i], 6, 6);
            lv_obj_center(m_treatStoneCores[i]);
            lv_obj_set_style_radius(m_treatStoneCores[i], LV_RADIUS_CIRCLE, 0);
            lv_obj_set_style_bg_opa(m_treatStoneCores[i], LV_OPA_COVER, 0);
            lv_obj_set_style_border_width(m_treatStoneCores[i], 0, 0);
            lv_obj_clear_flag(m_treatStoneCores[i], LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        }

        // Leading magic orb riding the fill tip
        m_treatSpark = lv_obj_create(m_treatStrip);
        lv_obj_set_size(m_treatSpark, 24, 24);
        lv_obj_set_style_radius(m_treatSpark, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(m_treatSpark, LV_OPA_COVER, 0);
        lv_obj_set_style_border_width(m_treatSpark, 3, 0);
        lv_obj_set_style_outline_width(m_treatSpark, 3, 0);
        lv_obj_set_style_outline_pad(m_treatSpark, 2, 0);
        lv_obj_set_style_outline_opa(m_treatSpark, 180, 0);
        lv_obj_set_style_shadow_width(m_treatSpark, 10, 0);
        lv_obj_set_style_shadow_opa(m_treatSpark, LV_OPA_60, 0);
        lv_obj_set_style_pad_all(m_treatSpark, 0, 0);
        lv_obj_clear_flag(m_treatSpark, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* sparkShine = lv_obj_create(m_treatSpark);
        lv_obj_set_size(sparkShine, 7, 7);
        lv_obj_align(sparkShine, LV_ALIGN_CENTER, -2, -2);
        lv_obj_set_style_radius(sparkShine, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_color(sparkShine, lv_color_white(), 0);
        lv_obj_set_style_bg_opa(sparkShine, LV_OPA_COVER, 0);
        lv_obj_set_style_border_width(sparkShine, 0, 0);
        lv_obj_clear_flag(sparkShine, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        // Right Goal: Gift Halo + Custom Kawaii Gift Box Icon (36x36)
        m_treatGoalGlow = lv_obj_create(m_treatStrip);
        lv_obj_set_size(m_treatGoalGlow, 42, 42);
        lv_obj_align(m_treatGoalGlow, LV_ALIGN_LEFT_MID, kTreatTrackX + kTreatTrackW + 14, 0);
        lv_obj_set_style_radius(m_treatGoalGlow, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_border_width(m_treatGoalGlow, 0, 0);
        lv_obj_set_style_bg_opa(m_treatGoalGlow, LV_OPA_TRANSP, 0);
        lv_obj_set_style_pad_all(m_treatGoalGlow, 0, 0);
        lv_obj_add_flag(m_treatGoalGlow, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_treatGoalGlow, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_treatGoalIcon = lv_img_create(m_treatGoalGlow);
        lv_img_set_src(m_treatGoalIcon, &img_icon_gift);
        lv_img_set_antialias(m_treatGoalIcon, true);
        lv_obj_center(m_treatGoalIcon);
        lv_obj_clear_flag(m_treatGoalIcon, LV_OBJ_FLAG_CLICKABLE);

        // 4. Scrollable 3-column Pet Pedestal Grid (transparent so sky shows gently)
        m_scroll = lv_obj_create(m_screen);
        lv_obj_set_size(m_scroll, 480, 320 - kHeaderH - kTreatStripH);
        lv_obj_align(m_scroll, LV_ALIGN_TOP_MID, 0, kHeaderH);
        lv_obj_set_style_bg_opa(m_scroll, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(m_scroll, 0, 0);
        lv_obj_set_style_radius(m_scroll, 0, 0);
        lv_obj_set_style_pad_all(m_scroll, 10, 0);
        lv_obj_set_scroll_dir(m_scroll, LV_DIR_VER);
        lv_obj_add_flag(m_scroll, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_scroll, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_scroll, onScrollActivity, LV_EVENT_SCROLL, this);

        for (uint8_t i = 0; i < kMaxPlates; ++i) {
            m_cells[i].scene = this;
            m_cells[i].index = i;
            const lv_coord_t col = static_cast<lv_coord_t>(i % kCols);
            const lv_coord_t row = static_cast<lv_coord_t>(i / kCols);
            m_cells[i].host = lv_obj_create(m_scroll);
            lv_obj_set_size(m_cells[i].host, kCellW, kCellH);
            lv_obj_set_pos(m_cells[i].host,
                           col * (kCellW + kCellGap),
                           row * (kCellH + kCellGap));
            lv_obj_set_style_pad_all(m_cells[i].host, 2, 0);
            lv_obj_clear_flag(m_cells[i].host, LV_OBJ_FLAG_SCROLLABLE);
            lv_obj_add_flag(m_cells[i].host,
                            LV_OBJ_FLAG_CLICKABLE | LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_OVERFLOW_VISIBLE);
            lv_obj_set_user_data(m_cells[i].host,
                                 reinterpret_cast<void*>(static_cast<uintptr_t>(i)));
            lv_obj_add_event_cb(m_cells[i].host, onPlateClicked, LV_EVENT_CLICKED, this);

            m_cells[i].img = lv_img_create(m_cells[i].host);
            lv_obj_center(m_cells[i].img);
            lv_obj_clear_flag(m_cells[i].img, LV_OBJ_FLAG_CLICKABLE);
            lv_img_set_zoom(m_cells[i].img, kZoomRest);
            lv_img_set_antialias(m_cells[i].img, true);

            // Corner star indicator for the active spotlight companion
            m_cells[i].starBadge = lv_img_create(m_cells[i].host);
            lv_img_set_src(m_cells[i].starBadge, &img_quest_star);
            lv_img_set_zoom(m_cells[i].starBadge, 142); // ~20px
            lv_obj_align(m_cells[i].starBadge, LV_ALIGN_TOP_RIGHT, -6, 6);
            lv_obj_clear_flag(m_cells[i].starBadge, LV_OBJ_FLAG_CLICKABLE);
            lv_obj_add_flag(m_cells[i].starBadge, LV_OBJ_FLAG_HIDDEN);
        }

        // Atmospheric fog veil during plate peek
        m_fogVeil = lv_obj_create(m_scroll);
        const lv_coord_t maxRows = (kMaxPlates + kCols - 1) / kCols;
        lv_obj_set_size(m_fogVeil, 480, maxRows * (kCellH + kCellGap) + 64);
        lv_obj_set_pos(m_fogVeil, -10, -10);
        lv_obj_set_style_bg_opa(m_fogVeil, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(m_fogVeil, 0, 0);
        lv_obj_set_style_radius(m_fogVeil, 0, 0);
        lv_obj_clear_flag(m_fogVeil, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_flag(m_fogVeil, LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_event_cb(m_fogVeil, onFogClicked, LV_EVENT_CLICKED, this);

        // Pet Arena Speech Bubble
        m_arenaBubble = lv_obj_create(m_scroll);
        lv_obj_set_size(m_arenaBubble, 336, 38);
        lv_obj_set_style_pad_hor(m_arenaBubble, 12, 0);
        lv_obj_set_style_pad_ver(m_arenaBubble, 4, 0);
        lv_obj_clear_flag(m_arenaBubble, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_flag(m_arenaBubble, LV_OBJ_FLAG_HIDDEN);

        m_arenaBubbleText = lv_label_create(m_arenaBubble);
        lv_label_set_text(m_arenaBubbleText, "Hello, Hero!");
        lv_obj_set_style_text_font(m_arenaBubbleText, &lv_font_montserrat_14, 0);
        lv_obj_center(m_arenaBubbleText);
        lv_obj_clear_flag(m_arenaBubbleText, LV_OBJ_FLAG_CLICKABLE);

        // Pre-allocated PixelFX gem burst particles
        static const uint32_t kGemColors[kHeartCount] = {
            0xF43F5E, 0xFBBF24, 0x38BDF8, 0x34D399, 0xFDE68A, 0xA78BFA
        };
        for (uint8_t i = 0; i < kHeartCount; ++i) {
            m_heartParticles[i] = lv_obj_create(m_scroll);
            lv_obj_set_size(m_heartParticles[i], 10, 10);
            lv_obj_set_style_radius(m_heartParticles[i], LV_RADIUS_CIRCLE, 0);
            lv_obj_set_style_bg_color(m_heartParticles[i], lv_color_hex(kGemColors[i]), 0);
            lv_obj_set_style_bg_opa(m_heartParticles[i], LV_OPA_COVER, 0);
            lv_obj_set_style_border_width(m_heartParticles[i], 0, 0);
            lv_obj_set_style_pad_all(m_heartParticles[i], 0, 0);
            lv_obj_clear_flag(m_heartParticles[i], LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
            lv_obj_add_flag(m_heartParticles[i], LV_OBJ_FLAG_HIDDEN);
        }

        // Empty Pack Clay Card
        m_emptyCard = lv_obj_create(m_scroll);
        lv_obj_set_size(m_emptyCard, 272, 124);
        lv_obj_align(m_emptyCard, LV_ALIGN_CENTER, 0, -4);
        lv_obj_set_style_pad_all(m_emptyCard, 0, 0);
        lv_obj_clear_flag(m_emptyCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_flag(m_emptyCard, LV_OBJ_FLAG_HIDDEN);

        m_emptyPaw = lv_img_create(m_emptyCard);
        lv_img_set_src(m_emptyPaw, &img_icon_paw);
        lv_img_set_antialias(m_emptyPaw, true);
        lv_obj_align(m_emptyPaw, LV_ALIGN_TOP_MID, 0, 18);
        lv_obj_clear_flag(m_emptyPaw, LV_OBJ_FLAG_CLICKABLE);

        m_emptyLabel = lv_label_create(m_emptyCard);
        lv_label_set_text(m_emptyLabel, "Finish a quest!");
        lv_obj_set_style_text_font(m_emptyLabel, &lv_font_montserrat_16, 0);
        lv_obj_align(m_emptyLabel, LV_ALIGN_TOP_MID, 0, 56);
        lv_obj_clear_flag(m_emptyLabel, LV_OBJ_FLAG_CLICKABLE);

        m_emptySubLabel = lv_label_create(m_emptyCard);
        lv_label_set_text(m_emptySubLabel, "Hatch your first pet");
        lv_obj_set_style_text_font(m_emptySubLabel, &lv_font_montserrat_12, 0);
        lv_obj_align(m_emptySubLabel, LV_ALIGN_BOTTOM_MID, 0, -16);
        lv_obj_clear_flag(m_emptySubLabel, LV_OBJ_FLAG_CLICKABLE);

        applyTheme(mode);
        layoutTreatSpark(0);
        if (m_header) lv_obj_move_foreground(m_header);
        if (m_treatStrip) lv_obj_move_foreground(m_treatStrip);
        (void)p;
    }

    void setAmbientActive(bool active) {
        m_sky.setAmbientActive(active);
        if (active == m_ambientActive) return;
        m_ambientActive = active;
        refreshAmbientAnimations();
    }

    lv_obj_t* screen() const { return m_screen; }
    bool isActive() const { return m_screen && lv_scr_act() == m_screen; }

    void applyTheme(kid::ThemeMode mode) {
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        m_sky.applyTheme(p, isNight);

        if (m_btnBack) kid::applyClayButton(m_btnBack, p, 20);
        if (m_titleCont) kid::applyClayCard(m_titleCont, p, 19);
        if (m_titleLabel) lv_obj_set_style_text_color(m_titleLabel, kid::c(p.ink), 0);
        if (m_countPill) kid::applySemanticPill(m_countPill, p.skyPillBg, p.sky, 15);
        if (m_countLabel) lv_obj_set_style_text_color(m_countLabel, kid::c(p.skyPillInk), 0);

        if (m_treatStrip) kid::applyClayCard(m_treatStrip, p, 25);
        if (m_treatBar) {
            lv_obj_set_style_bg_color(m_treatBar, kid::c(p.track), LV_PART_MAIN);
            lv_obj_set_style_border_color(m_treatBar, kid::c(p.cardBorder), LV_PART_MAIN);
        }
        if (m_treatSpark) {
            lv_obj_set_style_bg_color(m_treatSpark, kid::c(p.gold), 0);
            lv_obj_set_style_border_color(m_treatSpark, kid::c(p.goldSoft), 0);
            lv_obj_set_style_outline_color(m_treatSpark, kid::c(p.goldSoft), 0);
            lv_obj_set_style_shadow_color(m_treatSpark, kid::c(p.gold), 0);
        }

        if (m_fogVeil) lv_obj_set_style_bg_color(m_fogVeil, kid::c(p.scrim), 0);
        if (m_arenaBubble) {
            kid::applyClayCard(m_arenaBubble, p, 18);
            lv_obj_set_style_border_color(m_arenaBubble, kid::c(p.gold), 0);
        }
        if (m_arenaBubbleText) lv_obj_set_style_text_color(m_arenaBubbleText, kid::c(p.ink), 0);

        if (m_emptyCard) kid::applyClayCard(m_emptyCard, p, 24);
        if (m_emptyLabel) lv_obj_set_style_text_color(m_emptyLabel, kid::c(p.ink), 0);
        if (m_emptySubLabel) lv_obj_set_style_text_color(m_emptySubLabel, kid::c(p.quiet), 0);

        for (uint8_t i = 0; i < kMaxPlates; ++i) {
            if (!m_cells[i].host || lv_obj_has_flag(m_cells[i].host, LV_OBJ_FLAG_HIDDEN)) continue;
            if (m_pressedIndex == i || (m_pressedIndex == 0xFF && m_spotlightIndex == i)) {
                applySpotlightCellChrome(i);
            } else {
                restoreCellChrome(i);
            }
        }
        setTreatProgress(m_treatPercent);
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void load() {
        resetPressZoom();
        const bool entering = (m_screen && lv_scr_act() != m_screen);
        if (entering) {
            lv_scr_load(m_screen);
        }
        applyTheme(m_host ? m_host->currentTheme() : m_themeMode);
        if (m_header) lv_obj_move_foreground(m_header);
        if (m_treatStrip) lv_obj_move_foreground(m_treatStrip);
        if (entering && m_treatStrip) {
            kid::anim::springInY(m_treatStrip, 14, 220, 0);
        }
    }

    void setTitle(const char* kidName) {
        if (!m_titleLabel) return;
        char safe[32];
        tappyheroes::ascii::copyAscii(safe, sizeof(safe),
                                      kidName && kidName[0] ? kidName : "Hero");
        std::strncpy(m_kidName, safe, sizeof(m_kidName) - 1);
        m_kidName[sizeof(m_kidName) - 1] = '\0';
        lv_label_set_text(m_titleLabel, safe);
    }

    /// Milestone-window fill 0..100. Pure graphic progress dock (no digits).
    void setTreatProgress(uint8_t percent) {
        if (percent > 100) percent = 100;
        m_treatPercent = percent;
        const bool full = percent >= 100;
        const kid::ThemePalette& p = kid::palette(m_themeMode);

        if (m_treatBar) {
            lv_bar_set_value(m_treatBar, percent, LV_ANIM_ON);
            lv_obj_set_style_bg_color(
                m_treatBar, kid::c(full ? p.mint : p.gold), LV_PART_INDICATOR);
        }
        if (m_treatStrip) {
            lv_obj_set_style_border_color(
                m_treatStrip, kid::c(full ? p.mint : p.cardBorder), 0);
        }
        for (uint8_t i = 0; i < kTreatStoneCount; ++i) {
            if (!m_treatStones[i] || !m_treatStoneCores[i]) continue;
            const uint8_t threshold = static_cast<uint8_t>((i + 1) * 25);
            const bool lit = percent >= threshold;
            lv_obj_set_style_bg_color(
                m_treatStones[i], kid::c(lit ? p.gold : p.cardBg), 0);
            lv_obj_set_style_border_color(
                m_treatStones[i], kid::c(lit ? p.goldSoft : p.cardBorder), 0);
            lv_obj_set_style_bg_color(
                m_treatStoneCores[i], kid::c(lit ? p.onSolid : p.cardBorder), 0);
        }
        layoutTreatSpark(percent);
        if (m_treatGoalGlow) {
            lv_obj_set_style_bg_color(m_treatGoalGlow, kid::c(full ? p.mintPillBg : p.goldPillBg), 0);
            lv_obj_set_style_bg_opa(m_treatGoalGlow, full ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
            lv_obj_set_style_shadow_color(m_treatGoalGlow, kid::c(p.mint), 0);
            lv_obj_set_style_shadow_width(m_treatGoalGlow, full ? 12 : 0, 0);
            lv_obj_set_style_shadow_opa(m_treatGoalGlow, full ? LV_OPA_70 : LV_OPA_TRANSP, 0);
        }
        if (m_treatGoalIcon) {
            lv_img_set_zoom(m_treatGoalIcon, full ? 280 : 256);
        }
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void clearPlates() {
        hideArenaBubble();
        hideHearts();
        if (m_fogVeil) {
            lv_obj_clear_flag(m_fogVeil, LV_OBJ_FLAG_CLICKABLE);
        }
        for (uint8_t i = 0; i < kMaxPlates; ++i) {
            lv_anim_del(&m_cells[i], cellZoomAnimExec);
            if (m_cells[i].host) {
                lv_anim_del(m_cells[i].host, cellHaloOpaExec);
            }
            kid::anim::stopFloatY(m_cells[i].starBadge);
            kid::anim::stopFloatY(m_cells[i].img);
            if (m_cells[i].starBadge) {
                lv_obj_add_flag(m_cells[i].starBadge, LV_OBJ_FLAG_HIDDEN);
            }
        }
        if (m_fogVeil) {
            lv_anim_del(m_fogVeil, fogVeilOpaExec);
            lv_obj_set_style_bg_opa(m_fogVeil, LV_OPA_TRANSP, 0);
            lv_obj_add_flag(m_fogVeil, LV_OBJ_FLAG_HIDDEN);
        }
        m_pressedIndex = 0xFF;
        m_spotlightIndex = 0xFF;
        for (uint8_t i = 0; i < kMaxPlates; ++i) {
            m_placeholder[i] = false;
            if (m_cells[i].host) {
                lv_obj_add_flag(m_cells[i].host, LV_OBJ_FLAG_HIDDEN);
                restoreCellChrome(i);
                applyCellZoom(i, kZoomRest);
            }
        }
        m_plateCount = 0;
        if (m_emptyCard) lv_obj_clear_flag(m_emptyCard, LV_OBJ_FLAG_HIDDEN);
        if (m_countLabel) lv_label_set_text(m_countLabel, "0");
        if (m_scroll) lv_obj_scroll_to_y(m_scroll, 0, LV_ANIM_OFF);
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void bindPlate(uint8_t index, const void* avatarImg) {
        if (index >= kMaxPlates || !m_cells[index].host || !m_cells[index].img) return;
        if (!avatarImg) {
            lv_obj_add_flag(m_cells[index].host, LV_OBJ_FLAG_HIDDEN);
            return;
        }
        applyCellZoom(index, kZoomRest);
        m_placeholder[index] = false;
        lv_img_set_src(m_cells[index].img, avatarImg);
        restoreCellChrome(index);
        lv_obj_clear_flag(m_cells[index].host, LV_OBJ_FLAG_HIDDEN);
        if (index + 1 > m_plateCount) m_plateCount = static_cast<uint8_t>(index + 1);
        if (m_emptyCard) lv_obj_add_flag(m_emptyCard, LV_OBJ_FLAG_HIDDEN);
        if (m_countLabel) {
            char buf[16];
            std::snprintf(buf, sizeof(buf), "%u", static_cast<unsigned>(m_plateCount));
            lv_label_set_text(m_countLabel, buf);
        }
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void bindPlaceholder(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host || !m_cells[index].img) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        applyCellZoom(index, kZoomRest);
        m_placeholder[index] = true;
        lv_img_set_src(m_cells[index].img, LV_SYMBOL_DOWNLOAD);
        lv_obj_set_style_text_font(m_cells[index].img, &lv_font_montserrat_20, 0);
        lv_obj_set_style_text_color(m_cells[index].img, kid::c(p.quiet), 0);
        restoreCellChrome(index);
        lv_obj_set_style_bg_color(m_cells[index].host, kid::c(p.softWell), 0);
        lv_obj_set_style_border_color(m_cells[index].host, kid::c(p.cardBorder), 0);
        lv_obj_set_style_border_opa(m_cells[index].host, LV_OPA_60, 0);
        lv_obj_clear_flag(m_cells[index].host, LV_OBJ_FLAG_HIDDEN);
        lv_obj_center(m_cells[index].img);
        if (index + 1 > m_plateCount) m_plateCount = static_cast<uint8_t>(index + 1);
        if (m_emptyCard) lv_obj_add_flag(m_emptyCard, LV_OBJ_FLAG_HIDDEN);
    }

    void setSpotlight(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host || m_placeholder[index]) return;
        m_spotlightIndex = index;
        applyRestingSpotlight();
        if (m_ambientActive) refreshAmbientAnimations();
    }

private:
    void applyRestingSpotlight() {
        for (uint8_t k = 0; k < kMaxPlates; ++k) {
            if (m_cells[k].starBadge && k != m_spotlightIndex) {
                lv_obj_add_flag(m_cells[k].starBadge, LV_OBJ_FLAG_HIDDEN);
            }
        }
        const uint8_t i = m_spotlightIndex;
        if (i >= kMaxPlates || !m_cells[i].host || !m_cells[i].img || m_placeholder[i]) return;
        lv_obj_move_foreground(m_cells[i].host);
        applySpotlightCellChrome(i);
        if (m_cells[i].starBadge) {
            lv_obj_clear_flag(m_cells[i].starBadge, LV_OBJ_FLAG_HIDDEN);
            lv_obj_align(m_cells[i].starBadge, LV_ALIGN_TOP_RIGHT, -6, 6);
        }
        animateCell(i, kZoomSpotlight, 220, lv_anim_path_overshoot);
    }

    struct PlateCell {
        lv_obj_t* host = nullptr;
        lv_obj_t* img = nullptr;
        lv_obj_t* starBadge = nullptr;
        CollectionScene* scene = nullptr;
        uint8_t index = 0;
    };

    void animateCell(uint8_t index, uint16_t toZoom, uint32_t durationMs,
                     lv_anim_path_cb_t pathCb) {
        if (index >= kMaxPlates || !m_cells[index].host || !m_cells[index].img) return;
        lv_anim_del(&m_cells[index], cellZoomAnimExec);
        lv_anim_t a;
        lv_anim_init(&a);
        lv_anim_set_var(&a, &m_cells[index]);
        lv_anim_set_exec_cb(&a, cellZoomAnimExec);
        lv_anim_set_values(&a, static_cast<int32_t>(lv_img_get_zoom(m_cells[index].img)),
                           static_cast<int32_t>(toZoom));
        lv_anim_set_time(&a, durationMs);
        lv_anim_set_path_cb(&a, pathCb ? pathCb : lv_anim_path_ease_out);
        lv_anim_start(&a);
    }

    static void cellZoomAnimExec(void* var, int32_t value) {
        auto* cell = static_cast<PlateCell*>(var);
        if (!cell || !cell->scene) return;
        cell->scene->applyCellZoom(cell->index, static_cast<uint16_t>(value));
    }

    void applyCellZoom(uint8_t index, uint16_t zoom) {
        if (index >= kMaxPlates || !m_cells[index].host || !m_cells[index].img) return;

        lv_img_set_zoom(m_cells[index].img, zoom);

        float t = 0.0f;
        if (kZoomPress > kZoomRest) {
            t = static_cast<float>(static_cast<int32_t>(zoom) - static_cast<int32_t>(kZoomRest)) /
                static_cast<float>(kZoomPress - kZoomRest);
        }
        if (t < 0.0f) t = 0.0f;

        const lv_coord_t curW = static_cast<lv_coord_t>(kCellW + (kCellZoomW - kCellW) * t);
        const lv_coord_t curH = static_cast<lv_coord_t>(kCellH + (kCellZoomH - kCellH) * t);

        const lv_coord_t col = static_cast<lv_coord_t>(index % kCols);
        const lv_coord_t row = static_cast<lv_coord_t>(index / kCols);
        const lv_coord_t restX = col * (kCellW + kCellGap);
        const lv_coord_t restY = row * (kCellH + kCellGap);
        const lv_coord_t cx = restX + kCellW / 2;
        const lv_coord_t cy = restY + kCellH / 2;

        lv_coord_t curX = cx - curW / 2;
        lv_coord_t curY = cy - curH / 2;

        constexpr lv_coord_t kContentW = 480 - 20;
        if (curX < 0) curX = 0;
        if (curX + curW > kContentW) curX = kContentW - curW;
        if (curY < 0) curY = 0;

        lv_obj_set_size(m_cells[index].host, curW, curH);
        lv_obj_set_pos(m_cells[index].host, curX, curY);
        lv_obj_center(m_cells[index].img);
        if (m_cells[index].starBadge) {
            lv_obj_align(m_cells[index].starBadge, LV_ALIGN_TOP_RIGHT, -6, 6);
        }
    }

    void restoreCellChrome(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        lv_anim_del(m_cells[index].host, cellHaloOpaExec);
        kid::applyClayCard(m_cells[index].host, p, 22);
        lv_obj_set_style_outline_width(m_cells[index].host, 0, 0);
        lv_obj_set_style_outline_opa(m_cells[index].host, LV_OPA_TRANSP, 0);
        if (m_cells[index].img) {
            lv_obj_set_style_img_recolor_opa(m_cells[index].img, LV_OPA_TRANSP, 0);
            lv_obj_set_style_img_opa(m_cells[index].img, LV_OPA_COVER, 0);
        }
    }

    void dimUnselectedCellChrome(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        lv_anim_del(m_cells[index].host, cellHaloOpaExec);
        lv_obj_set_style_bg_color(m_cells[index].host, kid::c(p.softWell), 0);
        lv_obj_set_style_bg_grad_dir(m_cells[index].host, LV_GRAD_DIR_NONE, 0);
        lv_obj_set_style_border_color(m_cells[index].host, kid::c(p.track), 0);
        lv_obj_set_style_border_width(m_cells[index].host, 1, 0);
        lv_obj_set_style_border_opa(m_cells[index].host, LV_OPA_50, 0);
        lv_obj_set_style_outline_width(m_cells[index].host, 0, 0);
        lv_obj_set_style_shadow_width(m_cells[index].host, 0, 0);
        if (m_cells[index].img) {
            lv_obj_set_style_img_recolor(m_cells[index].img, kid::c(p.scrim), 0);
            lv_obj_set_style_img_recolor_opa(m_cells[index].img, LV_OPA_50, 0);
            lv_img_set_zoom(m_cells[index].img, kZoomDim);
            lv_obj_center(m_cells[index].img);
        }
    }

    void applySpotlightCellChrome(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        lv_obj_t* host = m_cells[index].host;
        kid::applyClayCard(host, p, 22);
        lv_obj_set_style_border_color(host, kid::c(p.gold), 0);
        lv_obj_set_style_border_width(host, 3, 0);
        lv_obj_set_style_border_opa(host, LV_OPA_COVER, 0);
        lv_obj_set_style_outline_color(host, kid::c(p.goldSoft), 0);
        lv_obj_set_style_outline_width(host, 4, 0);
        lv_obj_set_style_outline_pad(host, 3, 0);
        lv_obj_set_style_outline_opa(host, 180, 0);
        lv_obj_set_style_shadow_color(host, kid::c(p.gold), 0);
        lv_obj_set_style_shadow_width(host, 18, 0);
        lv_obj_set_style_shadow_opa(host, LV_OPA_50, 0);
        if (m_cells[index].img) {
            lv_obj_set_style_img_recolor_opa(m_cells[index].img, LV_OPA_TRANSP, 0);
            lv_obj_set_style_img_opa(m_cells[index].img, LV_OPA_COVER, 0);
        }

        lv_anim_del(host, cellHaloOpaExec);
        if (m_ambientActive) {
            lv_anim_t a;
            lv_anim_init(&a);
            lv_anim_set_var(&a, host);
            lv_anim_set_exec_cb(&a, cellHaloOpaExec);
            lv_anim_set_values(&a, 80, 220);
            lv_anim_set_time(&a, 750);
            lv_anim_set_playback_time(&a, 750);
            lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
            lv_anim_set_path_cb(&a, lv_anim_path_ease_in_out);
            lv_anim_start(&a);
        }
    }

    static void cellHaloOpaExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (!obj) return;
        lv_obj_set_style_outline_opa(obj, static_cast<lv_opa_t>(value), 0);
    }

    void animateFogVeil(lv_opa_t toOpa, uint32_t durationMs) {
        if (!m_fogVeil) return;
        lv_anim_del(m_fogVeil, fogVeilOpaExec);
        if (toOpa > 0) {
            lv_obj_clear_flag(m_fogVeil, LV_OBJ_FLAG_HIDDEN);
        }
        const lv_opa_t curOpa = lv_obj_get_style_bg_opa(m_fogVeil, 0);
        lv_anim_t a;
        lv_anim_init(&a);
        lv_anim_set_var(&a, m_fogVeil);
        lv_anim_set_exec_cb(&a, fogVeilOpaExec);
        lv_anim_set_values(&a, static_cast<int32_t>(curOpa), static_cast<int32_t>(toOpa));
        lv_anim_set_time(&a, durationMs);
        lv_anim_set_path_cb(&a, lv_anim_path_ease_out);
        if (toOpa == 0) {
            lv_anim_set_ready_cb(&a, fogVeilHideReadyCb);
        }
        lv_anim_start(&a);
    }

    static void fogVeilOpaExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (!obj) return;
        lv_obj_set_style_bg_opa(obj, static_cast<lv_opa_t>(value), 0);
    }

    static void fogVeilHideReadyCb(lv_anim_t* a) {
        auto* obj = static_cast<lv_obj_t*>(a ? a->var : nullptr);
        if (!obj) return;
        lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
    }

    void layoutTreatSpark(uint8_t percent) {
        if (!m_treatSpark || !m_treatBar) return;
        const lv_coord_t tipX =
            kTreatTrackX +
            static_cast<lv_coord_t>((static_cast<int32_t>(kTreatTrackW) * percent) / 100) - 12;
        lv_obj_align(m_treatSpark, LV_ALIGN_LEFT_MID, tipX, 0);
        lv_obj_move_foreground(m_treatSpark);
        if (percent == 0) {
            lv_obj_set_style_bg_opa(m_treatSpark, LV_OPA_80, 0);
            lv_obj_set_style_outline_opa(m_treatSpark, LV_OPA_40, 0);
        } else {
            lv_obj_set_style_bg_opa(m_treatSpark, LV_OPA_COVER, 0);
            lv_obj_set_style_outline_opa(m_treatSpark, 190, 0);
        }
    }

    void ensureTreatSparkPulse() {
        if (!m_treatSpark) return;
        lv_anim_del(m_treatSpark, treatSparkOpaExec);
        if (!m_ambientActive) return;
        lv_anim_t a;
        lv_anim_init(&a);
        lv_anim_set_var(&a, m_treatSpark);
        lv_anim_set_exec_cb(&a, treatSparkOpaExec);
        lv_anim_set_values(&a, 80, 240);
        lv_anim_set_time(&a, 850);
        lv_anim_set_playback_time(&a, 850);
        lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
        lv_anim_set_path_cb(&a, lv_anim_path_ease_in_out);
        lv_anim_start(&a);
    }

    void refreshAmbientAnimations() {
        if (!m_ambientActive) {
            stopAllAmbientAnimations();
            return;
        }
        m_sky.setAmbientActive(true);
        ensureTreatSparkPulse();
        kid::anim::pulseZoom(m_treatStartIcon, 198, 224, 1200);
        if (m_treatGoalIcon) {
            if (m_treatPercent >= 100) {
                kid::anim::wiggleAngle(m_treatGoalIcon, 100, 420);
                kid::anim::floatY(m_treatGoalIcon, 3, 420);
            } else if (m_treatPercent >= 75) {
                kid::anim::stopFloatY(m_treatGoalIcon);
                kid::anim::wiggleAngle(m_treatGoalIcon, 80, 650);
            } else {
                kid::anim::stopFloatY(m_treatGoalIcon);
                kid::anim::stopWiggleAngle(m_treatGoalIcon);
            }
        }
        if (m_emptyPaw) {
            if (m_plateCount == 0) kid::anim::floatY(m_emptyPaw, 5, 1350);
            else kid::anim::stopFloatY(m_emptyPaw);
        }
        for (uint8_t k = 0; k < kMaxPlates; ++k) {
            const bool isRestSpotlight =
                (m_pressedIndex == 0xFF) &&
                (k == m_spotlightIndex) &&
                m_cells[k].host &&
                !lv_obj_has_flag(m_cells[k].host, LV_OBJ_FLAG_HIDDEN) &&
                !m_placeholder[k];
            if (isRestSpotlight) {
                applySpotlightCellChrome(k);
                kid::anim::floatY(m_cells[k].starBadge, 3, 850);
                kid::anim::floatY(m_cells[k].img, 3, 1200);
            } else {
                kid::anim::stopFloatY(m_cells[k].starBadge);
                kid::anim::stopFloatY(m_cells[k].img);
            }
        }
    }

    void stopAllAmbientAnimations() {
        m_sky.setAmbientActive(false);
        if (m_treatSpark) lv_anim_del(m_treatSpark, treatSparkOpaExec);
        kid::anim::stopPulseZoom(m_treatStartIcon, 210);
        kid::anim::stopWiggleAngle(m_treatGoalIcon);
        kid::anim::stopFloatY(m_treatGoalIcon);
        kid::anim::stopFloatY(m_emptyPaw);
        for (uint8_t k = 0; k < kMaxPlates; ++k) {
            if (m_cells[k].host) {
                lv_anim_del(m_cells[k].host, cellHaloOpaExec);
            }
            kid::anim::stopFloatY(m_cells[k].starBadge);
            kid::anim::stopFloatY(m_cells[k].img);
        }
    }

    static void treatSparkOpaExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (!obj) return;
        lv_obj_set_style_outline_opa(obj, static_cast<lv_opa_t>(value), 0);
    }

    static void heartAnimYExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (obj) lv_obj_set_y(obj, static_cast<lv_coord_t>(value));
    }

    static void heartAnimXExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (obj) lv_obj_set_x(obj, static_cast<lv_coord_t>(value));
    }

    static void heartAnimOpaExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (obj) lv_obj_set_style_bg_opa(obj, static_cast<lv_opa_t>(value), 0);
    }

    static void heartAnimReadyCb(lv_anim_t* a) {
        auto* obj = static_cast<lv_obj_t*>(a ? a->var : nullptr);
        if (obj) lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
    }

    static void bounceReturnAnimCb(lv_anim_t* a) {
        auto* cell = static_cast<PlateCell*>(a ? a->var : nullptr);
        if (!cell || !cell->scene) return;
        cell->scene->animateCell(cell->index, kZoomPress, 180, lv_anim_path_overshoot);
    }

    void hideHearts() {
        for (uint8_t i = 0; i < kHeartCount; ++i) {
            if (m_heartParticles[i]) {
                lv_anim_del(m_heartParticles[i], heartAnimYExec);
                lv_anim_del(m_heartParticles[i], heartAnimXExec);
                lv_anim_del(m_heartParticles[i], heartAnimOpaExec);
                lv_obj_add_flag(m_heartParticles[i], LV_OBJ_FLAG_HIDDEN);
            }
        }
    }

    void hideArenaBubble() {
        if (m_arenaBubble) lv_obj_add_flag(m_arenaBubble, LV_OBJ_FLAG_HIDDEN);
    }

    void updatePetPhrase(uint8_t index) {
        (void)index;
        if (!m_arenaBubbleText) return;
        static const char* const kPhrases[] = {
            "%s, you are my hero!",
            "Ready for an adventure, %s!",
            "You make me so happy, %s!",
            "You are awesome today, %s!",
            "Best friends forever, %s!",
            "Super job on quests, %s!"
        };
        constexpr size_t kPhraseCount = sizeof(kPhrases) / sizeof(kPhrases[0]);
        const char* fmt = kPhrases[m_petPhraseIndex % kPhraseCount];
        m_petPhraseIndex++;

        char buf[112];
        std::snprintf(buf, sizeof(buf), fmt, m_kidName[0] ? m_kidName : "Hero");
        lv_label_set_text(m_arenaBubbleText, buf);
        lv_obj_center(m_arenaBubbleText);
    }

    void spawnHeartBurst(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host) return;
        static const lv_coord_t kOffsetsX[kHeartCount] = {-30, 30, -18, 18, -8, 8};
        static const lv_coord_t kOffsetsY[kHeartCount] = {-12, -12, -36, -36, -52, -52};
        static const lv_coord_t kDriftX[kHeartCount] = {-10, 10, -14, 14, -6, 6};

        const lv_coord_t cardX = lv_obj_get_x(m_cells[index].host);
        const lv_coord_t cardY = lv_obj_get_y(m_cells[index].host);
        const lv_coord_t centerX = cardX + (lv_obj_get_width(m_cells[index].host) / 2);
        const lv_coord_t centerY = cardY + (lv_obj_get_height(m_cells[index].host) / 2);

        for (uint8_t i = 0; i < kHeartCount; ++i) {
            lv_obj_t* p = m_heartParticles[i];
            if (!p) continue;
            lv_anim_del(p, heartAnimYExec);
            lv_anim_del(p, heartAnimOpaExec);
            lv_anim_del(p, heartAnimXExec);

            const lv_coord_t startX = centerX + kOffsetsX[i];
            const lv_coord_t startY = centerY + kOffsetsY[i];
            lv_obj_set_pos(p, startX, startY);
            lv_obj_set_style_bg_opa(p, LV_OPA_COVER, 0);
            lv_obj_clear_flag(p, LV_OBJ_FLAG_HIDDEN);
            lv_obj_move_foreground(p);

            lv_anim_t aY;
            lv_anim_init(&aY);
            lv_anim_set_var(&aY, p);
            lv_anim_set_exec_cb(&aY, heartAnimYExec);
            lv_anim_set_values(&aY, startY, startY - 48);
            lv_anim_set_time(&aY, 620);
            lv_anim_set_path_cb(&aY, lv_anim_path_ease_out);
            lv_anim_start(&aY);

            lv_anim_t aX;
            lv_anim_init(&aX);
            lv_anim_set_var(&aX, p);
            lv_anim_set_exec_cb(&aX, heartAnimXExec);
            lv_anim_set_values(&aX, startX, startX + kDriftX[i]);
            lv_anim_set_time(&aX, 620);
            lv_anim_set_path_cb(&aX, lv_anim_path_ease_out);
            lv_anim_start(&aX);

            lv_anim_t aOpa;
            lv_anim_init(&aOpa);
            lv_anim_set_var(&aOpa, p);
            lv_anim_set_exec_cb(&aOpa, heartAnimOpaExec);
            lv_anim_set_values(&aOpa, LV_OPA_COVER, LV_OPA_TRANSP);
            lv_anim_set_time(&aOpa, 620);
            lv_anim_set_path_cb(&aOpa, lv_anim_path_ease_in);
            lv_anim_set_ready_cb(&aOpa, heartAnimReadyCb);
            lv_anim_start(&aOpa);
        }
    }

    void bouncePet(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].host || !m_cells[index].img) return;
        lv_anim_del(&m_cells[index], cellZoomAnimExec);
        lv_anim_t a;
        lv_anim_init(&a);
        lv_anim_set_var(&a, &m_cells[index]);
        lv_anim_set_exec_cb(&a, cellZoomAnimExec);
        lv_anim_set_values(&a, static_cast<int32_t>(lv_img_get_zoom(m_cells[index].img)),
                           static_cast<int32_t>(kZoomBounce));
        lv_anim_set_time(&a, 100);
        lv_anim_set_path_cb(&a, lv_anim_path_ease_out);
        lv_anim_set_ready_cb(&a, bounceReturnAnimCb);
        lv_anim_start(&a);

        spawnHeartBurst(index);
        updatePetPhrase(index);

        if (m_host) {
            m_host->notifyActivity();
            if (m_host->audioEngine()) {
                if ((m_petPhraseIndex % 2) == 0) {
                    m_host->audioEngine()->playCue(hal::AudioCue::STOCK_CHEER);
                } else {
                    m_host->audioEngine()->playCue(hal::AudioCue::LEVEL_UP);
                }
            }
        }
    }

    void resetPressZoom() {
        hideArenaBubble();
        hideHearts();
        if (m_fogVeil) {
            lv_obj_clear_flag(m_fogVeil, LV_OBJ_FLAG_CLICKABLE);
        }
        if (m_pressedIndex < kMaxPlates && m_cells[m_pressedIndex].img) {
            animateCell(m_pressedIndex, kZoomRest, 200, lv_anim_path_ease_out);
            restoreCellChrome(m_pressedIndex);
        }
        for (uint8_t i = 0; i < m_plateCount && i < kMaxPlates; ++i) {
            if (i == m_pressedIndex) continue;
            restoreCellChrome(i);
            if (m_cells[i].img) {
                lv_img_set_zoom(m_cells[i].img, kZoomRest);
                lv_obj_center(m_cells[i].img);
            }
        }
        animateFogVeil(LV_OPA_TRANSP, 180);
        m_pressedIndex = 0xFF;
        applyRestingSpotlight();
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void pressPlate(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].img || !m_cells[index].host) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        for (uint8_t k = 0; k < kMaxPlates; ++k) {
            kid::anim::stopFloatY(m_cells[k].img);
            kid::anim::stopFloatY(m_cells[k].starBadge);
        }
        if (m_pressedIndex != 0xFF && m_pressedIndex != index) {
            animateCell(m_pressedIndex, kZoomRest, 180, lv_anim_path_ease_out);
            restoreCellChrome(m_pressedIndex);
        }
        m_pressedIndex = index;

        for (uint8_t i = 0; i < m_plateCount && i < kMaxPlates; ++i) {
            if (i == index) continue;
            dimUnselectedCellChrome(i);
        }
        if (m_fogVeil) {
            lv_obj_move_foreground(m_fogVeil);
            lv_obj_add_flag(m_fogVeil, LV_OBJ_FLAG_CLICKABLE);
            animateFogVeil(p.scrimOpa, 200);
        }

        lv_obj_move_foreground(m_cells[index].host);
        applySpotlightCellChrome(index);
        animateCell(index, kZoomPress, 220, lv_anim_path_overshoot);

        if (m_arenaBubble && m_cells[index].host) {
            const lv_coord_t cardY = lv_obj_get_y(m_cells[index].host);
            const lv_coord_t bubbleY = (cardY >= 44) ? (cardY - 42) : (cardY + lv_obj_get_height(m_cells[index].host) + 6);
            lv_obj_set_pos(m_arenaBubble, (460 - 336) / 2, bubbleY);
            updatePetPhrase(index);
            lv_obj_clear_flag(m_arenaBubble, LV_OBJ_FLAG_HIDDEN);
            lv_obj_move_foreground(m_arenaBubble);
        }

        if (m_host) {
            m_host->notifyActivity();
            if (m_host->audioEngine()) {
                m_host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
            }
        }
    }

    void togglePlate(uint8_t index) {
        if (index >= kMaxPlates || !m_cells[index].img || !m_cells[index].host) return;
        if (m_pressedIndex == index) {
            bouncePet(index);
            return;
        }
        pressPlate(index);
    }

    static void onFogClicked(lv_event_t* e) {
        auto* self = static_cast<CollectionScene*>(lv_event_get_user_data(e));
        if (!self) return;
        self->resetPressZoom();
        if (self->m_host) {
            self->m_host->notifyActivity();
            if (self->m_host->audioEngine()) {
                self->m_host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
            }
        }
    }

    static void onBack(lv_event_t* e) {
        static uint32_t lastNavTime = 0;
        const uint32_t now = millis();
        if (now - lastNavTime < 350) return;
        lastNavTime = now;
        auto* host = static_cast<ISceneHost*>(lv_event_get_user_data(e));
        if (!host) return;
        TH_LOGLN("[UI] Collection Back → household");
        host->notifyActivity();
        if (host->audioEngine()) {
            host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        }
        host->requestTransitionToLoading();
    }

    static void onScrollActivity(lv_event_t* e) {
        auto* self = static_cast<CollectionScene*>(lv_event_get_user_data(e));
        if (!self) return;
        self->resetPressZoom();
        if (self->m_host) self->m_host->notifyActivity();
    }

    static void onPlateClicked(lv_event_t* e) {
        auto* self = static_cast<CollectionScene*>(lv_event_get_user_data(e));
        lv_obj_t* target = static_cast<lv_obj_t*>(lv_event_get_target(e));
        if (!self || !target) return;
        const uintptr_t raw = reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target));
        if (raw >= kMaxPlates) return;
        self->togglePlate(static_cast<uint8_t>(raw));
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    kid::SkyBackdrop m_sky{};
    lv_obj_t* m_screen = nullptr;
    lv_obj_t* m_header = nullptr;
    lv_obj_t* m_btnBack = nullptr;
    lv_obj_t* m_titleCont = nullptr;
    lv_obj_t* m_titleLabel = nullptr;
    lv_obj_t* m_countPill = nullptr;
    lv_obj_t* m_countLabel = nullptr;
    lv_obj_t* m_scroll = nullptr;
    lv_obj_t* m_fogVeil = nullptr;
    lv_obj_t* m_arenaBubble = nullptr;
    lv_obj_t* m_arenaBubbleText = nullptr;
    lv_obj_t* m_heartParticles[kHeartCount]{};
    lv_obj_t* m_emptyCard = nullptr;
    lv_obj_t* m_emptyPaw = nullptr;
    lv_obj_t* m_emptyLabel = nullptr;
    lv_obj_t* m_emptySubLabel = nullptr;
    lv_obj_t* m_treatStrip = nullptr;
    lv_obj_t* m_treatStartIcon = nullptr;
    lv_obj_t* m_treatBar = nullptr;
    lv_obj_t* m_treatSpark = nullptr;
    lv_obj_t* m_treatGoalGlow = nullptr;
    lv_obj_t* m_treatGoalIcon = nullptr;
    lv_obj_t* m_treatStones[kTreatStoneCount]{};
    lv_obj_t* m_treatStoneCores[kTreatStoneCount]{};
    PlateCell m_cells[kMaxPlates]{};
    uint8_t m_plateCount = 0;
    uint8_t m_pressedIndex = 0xFF;
    uint8_t m_spotlightIndex = 0xFF;
    bool m_placeholder[kMaxPlates]{};
    uint8_t m_treatPercent = 0;
    uint8_t m_petPhraseIndex = 0;
    bool m_ambientActive = false;
    char m_kidName[32] = "Hero";
};

} // namespace tappyheroes::adapters::scenes
