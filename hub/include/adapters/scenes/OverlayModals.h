// =============================================================================
// Tappy Heroes — Overlay modals (Doing Power Ring, Celebration, Cooldown, OTA)
// Soft Clay Toy Day & Night themes with cute icons & PixelFX confetti bursts.
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "assets/hub_icons.h"
#include "assets/screen_assets.h"
#include "board/AsciiText.h"
#include "domain/HeroDefinition.h"
#include "domain/HeroProgression.h"
#include "domain/QuestInfo.h"
#include "hal/IDisplayEngine.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters::scenes {

class OverlayModals {
public:
    static constexpr uint8_t kConfettiCount = 12;

    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();
        const auto* heroDef = host ? host->activeHeroDef() : nullptr;
        lv_obj_t* topLayer = lv_layer_top();

        // ---- 1. Celebration / Encouragement / Boss Banished Modal ------------
        m_celebrationModal = lv_obj_create(topLayer);
        lv_obj_set_size(m_celebrationModal, 480, 320);
        lv_obj_center(m_celebrationModal);
        lv_obj_set_style_border_width(m_celebrationModal, 0, 0);
        lv_obj_set_style_radius(m_celebrationModal, 0, 0);
        lv_obj_set_style_pad_all(m_celebrationModal, 0, 0);
        lv_obj_clear_flag(m_celebrationModal, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_celebrationModal, modalTapToDismiss, LV_EVENT_CLICKED, this);

        m_celebSky.create(m_celebrationModal);

        // Pre-allocated PixelFX confetti dots (behind the clay card in outer sky)
        static const uint32_t kConfettiColors[kConfettiCount] = {
            0xFBBF24, 0x34D399, 0xFB7185, 0x38BDF8,
            0xFDE047, 0xA78BFA, 0x2DD4BF, 0xF43F5E,
            0xFB923C, 0x4ADE80, 0x60A5FA, 0xF472B6
        };
        for (uint8_t i = 0; i < kConfettiCount; ++i) {
            m_confettiDots[i] = lv_obj_create(m_celebrationModal);
            lv_obj_set_size(m_confettiDots[i], (i % 2 == 0) ? 10 : 8, (i % 2 == 0) ? 10 : 8);
            lv_obj_set_style_radius(m_confettiDots[i], LV_RADIUS_CIRCLE, 0);
            lv_obj_set_style_bg_color(m_confettiDots[i], lv_color_hex(kConfettiColors[i]), 0);
            lv_obj_set_style_bg_opa(m_confettiDots[i], LV_OPA_COVER, 0);
            lv_obj_set_style_border_width(m_confettiDots[i], 0, 0);
            lv_obj_clear_flag(m_confettiDots[i], LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
            lv_obj_add_flag(m_confettiDots[i], LV_OBJ_FLAG_HIDDEN);
        }

        // Centered plush clay card
        m_celebCard = lv_obj_create(m_celebrationModal);
        lv_obj_set_size(m_celebCard, 436, 256);
        lv_obj_center(m_celebCard);
        lv_obj_set_style_pad_all(m_celebCard, 0, 0);
        lv_obj_clear_flag(m_celebCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_celebPedestal = lv_obj_create(m_celebCard);
        lv_obj_set_size(m_celebPedestal, 152, 24);
        lv_obj_align(m_celebPedestal, LV_ALIGN_BOTTOM_LEFT, 16, -22);
        lv_obj_set_style_radius(m_celebPedestal, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(m_celebPedestal, LV_OPA_COVER, 0);
        lv_obj_set_style_border_width(m_celebPedestal, 2, 0);
        lv_obj_clear_flag(m_celebPedestal, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_celebrationDragonImg = lv_img_create(m_celebCard);
        if (heroDef && heroDef->standbyImg) {
            lv_img_set_src(m_celebrationDragonImg, heroDef->standbyImg);
        } else {
            lv_img_set_src(m_celebrationDragonImg, &img_hero_dragon_static);
        }
        lv_obj_set_pos(m_celebrationDragonImg, 18, 12);
        lv_obj_clear_flag(m_celebrationDragonImg, LV_OBJ_FLAG_CLICKABLE);

        m_celebIcon = lv_img_create(m_celebCard);
        lv_img_set_src(m_celebIcon, &img_icon_trophy);
        lv_img_set_antialias(m_celebIcon, true);
        lv_obj_align(m_celebIcon, LV_ALIGN_TOP_MID, 90, 24);
        lv_obj_clear_flag(m_celebIcon, LV_OBJ_FLAG_CLICKABLE);

        m_celebBadge = lv_obj_create(m_celebCard);
        lv_obj_set_size(m_celebBadge, LV_SIZE_CONTENT, 32);
        lv_obj_set_style_pad_hor(m_celebBadge, 16, 0);
        lv_obj_set_style_pad_ver(m_celebBadge, 4, 0);
        lv_obj_align(m_celebBadge, LV_ALIGN_TOP_MID, 90, 78);
        lv_obj_clear_flag(m_celebBadge, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_celebrationTitle = lv_label_create(m_celebBadge);
        lv_label_set_text(m_celebrationTitle, "Done!");
        lv_obj_set_style_text_font(m_celebrationTitle, &lv_font_montserrat_16, 0);
        lv_obj_center(m_celebrationTitle);
        lv_obj_clear_flag(m_celebrationTitle, LV_OBJ_FLAG_CLICKABLE);

        m_celebrationDetail = lv_label_create(m_celebCard);
        lv_label_set_recolor(m_celebrationDetail, true);
        lv_label_set_long_mode(m_celebrationDetail, LV_LABEL_LONG_WRAP);
        lv_obj_set_width(m_celebrationDetail, 224);
        lv_label_set_text(m_celebrationDetail, "");
        lv_obj_set_style_text_font(m_celebrationDetail, &lv_font_montserrat_20, 0);
        lv_obj_set_style_text_align(m_celebrationDetail, LV_TEXT_ALIGN_CENTER, 0);
        lv_obj_align(m_celebrationDetail, LV_ALIGN_TOP_MID, 90, 126);
        lv_obj_clear_flag(m_celebrationDetail, LV_OBJ_FLAG_CLICKABLE);

        // ---- 2. Quest Executing Modal (Power Ring + Split Panes) -------------
        m_questExecModal = lv_obj_create(topLayer);
        lv_obj_set_size(m_questExecModal, 480, 320);
        lv_obj_center(m_questExecModal);
        lv_obj_set_style_border_width(m_questExecModal, 0, 0);
        lv_obj_set_style_radius(m_questExecModal, 0, 0);
        lv_obj_set_style_pad_all(m_questExecModal, 0, 0);
        lv_obj_clear_flag(m_questExecModal, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN);

        m_execSky.create(m_questExecModal);

        // Left: Plush circular Power Ring well
        m_questExecRingHost = lv_obj_create(m_questExecModal);
        lv_obj_set_size(m_questExecRingHost, 222, 222);
        lv_obj_set_pos(m_questExecRingHost, 18, 26);
        lv_obj_set_style_pad_all(m_questExecRingHost, 0, 0);
        lv_obj_clear_flag(m_questExecRingHost, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_questExecArc = lv_arc_create(m_questExecRingHost);
        lv_obj_set_size(m_questExecArc, 206, 206);
        lv_obj_center(m_questExecArc);
        lv_arc_set_rotation(m_questExecArc, 270);
        lv_arc_set_bg_angles(m_questExecArc, 0, 360);
        lv_arc_set_range(m_questExecArc, 0, 100);
        lv_arc_set_value(m_questExecArc, 100);
        lv_obj_remove_style(m_questExecArc, nullptr, LV_PART_KNOB);
        lv_obj_clear_flag(m_questExecArc, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_style_arc_width(m_questExecArc, 18, LV_PART_MAIN);
        lv_obj_set_style_arc_rounded(m_questExecArc, true, LV_PART_MAIN);
        lv_obj_set_style_arc_width(m_questExecArc, 18, LV_PART_INDICATOR);
        lv_obj_set_style_arc_rounded(m_questExecArc, true, LV_PART_INDICATOR);

        m_questExecDragon = lv_img_create(m_questExecRingHost);
        if (heroDef && heroDef->standbyImg) {
            lv_img_set_src(m_questExecDragon, heroDef->standbyImg);
        } else {
            lv_img_set_src(m_questExecDragon, &img_hero_dragon_static);
        }
        lv_img_set_zoom(m_questExecDragon, 148);
        lv_obj_center(m_questExecDragon);
        lv_obj_clear_flag(m_questExecDragon, LV_OBJ_FLAG_CLICKABLE);

        // Cohort center icon well (shown when showHeroAvatar == false)
        m_questExecCohortWell = lv_obj_create(m_questExecRingHost);
        lv_obj_set_size(m_questExecCohortWell, 98, 98);
        lv_obj_center(m_questExecCohortWell);
        lv_obj_set_style_radius(m_questExecCohortWell, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_border_width(m_questExecCohortWell, 2, 0);
        lv_obj_set_style_pad_all(m_questExecCohortWell, 0, 0);
        lv_obj_clear_flag(m_questExecCohortWell, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_flag(m_questExecCohortWell, LV_OBJ_FLAG_HIDDEN);

        m_questExecRingIcon = lv_img_create(m_questExecCohortWell);
        lv_img_set_src(m_questExecRingIcon, &img_quest_star);
        lv_img_set_zoom(m_questExecRingIcon, 384); // 36px -> 54px
        lv_img_set_antialias(m_questExecRingIcon, true);
        lv_obj_center(m_questExecRingIcon);
        lv_obj_clear_flag(m_questExecRingIcon, LV_OBJ_FLAG_CLICKABLE);

        // Right: Plush clay Quest Info Card (212x222)
        m_questExecInfoCard = lv_obj_create(m_questExecModal);
        lv_obj_set_size(m_questExecInfoCard, 212, 222);
        lv_obj_set_pos(m_questExecInfoCard, 252, 26);
        lv_obj_set_style_pad_all(m_questExecInfoCard, 14, 0);
        lv_obj_clear_flag(m_questExecInfoCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_questExecChildPill = lv_obj_create(m_questExecInfoCard);
        lv_obj_set_size(m_questExecChildPill, LV_SIZE_CONTENT, 28);
        lv_obj_set_style_max_width(m_questExecChildPill, 140, 0);
        lv_obj_set_style_pad_hor(m_questExecChildPill, 10, 0);
        lv_obj_set_style_pad_ver(m_questExecChildPill, 3, 0);
        lv_obj_align(m_questExecChildPill, LV_ALIGN_TOP_LEFT, 0, 0);
        lv_obj_clear_flag(m_questExecChildPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_questExecChildName = lv_label_create(m_questExecChildPill);
        lv_label_set_text(m_questExecChildName, "Hero");
        lv_obj_set_style_text_font(m_questExecChildName, &lv_font_montserrat_14, 0);
        lv_label_set_long_mode(m_questExecChildName, LV_LABEL_LONG_DOT);
        lv_obj_center(m_questExecChildName);

        m_questExecCardIcon = lv_img_create(m_questExecInfoCard);
        lv_img_set_src(m_questExecCardIcon, &img_quest_star);
        lv_img_set_zoom(m_questExecCardIcon, 220); // ~31px
        lv_img_set_antialias(m_questExecCardIcon, true);
        lv_obj_align(m_questExecCardIcon, LV_ALIGN_TOP_RIGHT, 0, -2);
        lv_obj_clear_flag(m_questExecCardIcon, LV_OBJ_FLAG_CLICKABLE);

        m_questExecQuestName = lv_label_create(m_questExecInfoCard);
        lv_label_set_long_mode(m_questExecQuestName, LV_LABEL_LONG_WRAP);
        lv_obj_set_width(m_questExecQuestName, 184);
        lv_label_set_text(m_questExecQuestName, "Quest");
        lv_obj_set_style_text_font(m_questExecQuestName, &lv_font_montserrat_20, 0);
        lv_obj_align(m_questExecQuestName, LV_ALIGN_TOP_LEFT, 0, 48);

        // Bottom row inside info card: Clock Pill + Voice Note Icon Pill
        m_questExecClockPill = lv_obj_create(m_questExecInfoCard);
        lv_obj_set_size(m_questExecClockPill, LV_SIZE_CONTENT, 32);
        lv_obj_set_style_pad_hor(m_questExecClockPill, 10, 0);
        lv_obj_set_style_pad_ver(m_questExecClockPill, 4, 0);
        lv_obj_set_flex_flow(m_questExecClockPill, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_questExecClockPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_questExecClockPill, 6, 0);
        lv_obj_align(m_questExecClockPill, LV_ALIGN_BOTTOM_LEFT, 0, 0);
        lv_obj_clear_flag(m_questExecClockPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* execClockIc = lv_img_create(m_questExecClockPill);
        lv_img_set_src(execClockIc, &img_icon_clock);
        lv_img_set_zoom(execClockIc, 192); // 24 -> 18px

        m_questExecClock = lv_label_create(m_questExecClockPill);
        lv_label_set_text(m_questExecClock, "15:00");
        lv_obj_set_style_text_font(m_questExecClock, &lv_font_montserrat_16, 0);

        m_questExecVoicePill = lv_obj_create(m_questExecInfoCard);
        lv_obj_set_size(m_questExecVoicePill, 38, 32);
        lv_obj_set_style_pad_all(m_questExecVoicePill, 0, 0);
        lv_obj_align(m_questExecVoicePill, LV_ALIGN_BOTTOM_RIGHT, 0, 0);
        lv_obj_add_flag(m_questExecVoicePill, LV_OBJ_FLAG_OVERFLOW_VISIBLE | LV_OBJ_FLAG_HIDDEN);
        lv_obj_clear_flag(m_questExecVoicePill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_questExecVoiceIcon = lv_img_create(m_questExecVoicePill);
        lv_img_set_src(m_questExecVoiceIcon, &img_icon_speaker);
        lv_img_set_antialias(m_questExecVoiceIcon, true);
        lv_obj_center(m_questExecVoiceIcon);

        // Bottom Tactile Sunshine CTA Pill ("Tap Band!")
        m_questExecHintCont = lv_obj_create(m_questExecModal);
        lv_obj_set_size(m_questExecHintCont, 232, 42);
        lv_obj_align(m_questExecHintCont, LV_ALIGN_BOTTOM_MID, 0, -10);
        lv_obj_set_style_pad_hor(m_questExecHintCont, 16, 0);
        lv_obj_set_style_pad_ver(m_questExecHintCont, 4, 0);
        lv_obj_set_flex_flow(m_questExecHintCont, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_questExecHintCont, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_questExecHintCont, 8, 0);
        lv_obj_add_flag(m_questExecHintCont, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_questExecHintCont, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_questExecBandIcon = lv_img_create(m_questExecHintCont);
        lv_img_set_src(m_questExecBandIcon, &img_icon_nfc_band);
        lv_img_set_zoom(m_questExecBandIcon, 192);
        lv_img_set_antialias(m_questExecBandIcon, true);

        m_questExecHint = lv_label_create(m_questExecHintCont);
        lv_label_set_text(m_questExecHint, "Tap Band!");
        lv_obj_set_style_text_font(m_questExecHint, &lv_font_montserrat_16, 0);

        // Multi-pane Executing tiles (2..4 kids)
        for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
            ExecPane& pane = m_execPanes[i];
            pane.host = lv_obj_create(m_questExecModal);
            lv_obj_set_style_pad_all(pane.host, 4, 0);
            lv_obj_clear_flag(pane.host, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
            lv_obj_add_flag(pane.host, LV_OBJ_FLAG_HIDDEN);

            pane.arc = lv_arc_create(pane.host);
            lv_arc_set_rotation(pane.arc, 270);
            lv_arc_set_bg_angles(pane.arc, 0, 360);
            lv_arc_set_range(pane.arc, 0, 100);
            lv_arc_set_value(pane.arc, 100);
            lv_obj_remove_style(pane.arc, nullptr, LV_PART_KNOB);
            lv_obj_clear_flag(pane.arc, LV_OBJ_FLAG_CLICKABLE);
            lv_obj_set_style_arc_width(pane.arc, 12, LV_PART_MAIN);
            lv_obj_set_style_arc_rounded(pane.arc, true, LV_PART_MAIN);
            lv_obj_set_style_arc_width(pane.arc, 12, LV_PART_INDICATOR);
            lv_obj_set_style_arc_rounded(pane.arc, true, LV_PART_INDICATOR);

            pane.avatar = lv_img_create(pane.host);
            lv_img_set_src(pane.avatar, &img_hero_dragon_static);
            lv_img_set_zoom(pane.avatar, 110);
            lv_obj_clear_flag(pane.avatar, LV_OBJ_FLAG_CLICKABLE);

            pane.nameLabel = lv_label_create(pane.host);
            lv_obj_set_style_text_font(pane.nameLabel, &lv_font_montserrat_14, 0);
            lv_label_set_text(pane.nameLabel, "Hero");

            pane.clockPill = lv_obj_create(pane.host);
            lv_obj_set_size(pane.clockPill, LV_SIZE_CONTENT, 26);
            lv_obj_set_style_pad_hor(pane.clockPill, 8, 0);
            lv_obj_set_style_pad_ver(pane.clockPill, 2, 0);
            lv_obj_set_flex_flow(pane.clockPill, LV_FLEX_FLOW_ROW);
            lv_obj_set_flex_align(pane.clockPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                                  LV_FLEX_ALIGN_CENTER);
            lv_obj_set_style_pad_column(pane.clockPill, 4, 0);
            lv_obj_clear_flag(pane.clockPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

            lv_obj_t* pClkIc = lv_img_create(pane.clockPill);
            lv_img_set_src(pClkIc, &img_icon_clock);
            lv_img_set_zoom(pClkIc, 150);

            pane.clockLabel = lv_label_create(pane.clockPill);
            lv_obj_set_style_text_font(pane.clockLabel, &lv_font_montserrat_14, 0);
            lv_label_set_text(pane.clockLabel, "0:00");
        }

        // ---- 3. Cooldown / New Quest Band Modal -----------------------------
        m_cooldownModal = lv_obj_create(topLayer);
        lv_obj_set_size(m_cooldownModal, 480, 320);
        lv_obj_center(m_cooldownModal);
        lv_obj_set_style_border_width(m_cooldownModal, 0, 0);
        lv_obj_set_style_radius(m_cooldownModal, 0, 0);
        lv_obj_clear_flag(m_cooldownModal, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_cooldownModal, modalTapToDismiss, LV_EVENT_CLICKED, this);

        m_cooldownCard = lv_obj_create(m_cooldownModal);
        lv_obj_set_size(m_cooldownCard, 336, 198);
        lv_obj_center(m_cooldownCard);
        lv_obj_set_style_pad_all(m_cooldownCard, 14, 0);
        lv_obj_clear_flag(m_cooldownCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_cooldownIcon = lv_img_create(m_cooldownCard);
        lv_img_set_src(m_cooldownIcon, &img_icon_hourglass);
        lv_img_set_antialias(m_cooldownIcon, true);
        lv_obj_align(m_cooldownIcon, LV_ALIGN_TOP_MID, 0, 6);

        m_cooldownIcon2 = lv_img_create(m_cooldownCard);
        lv_img_set_src(m_cooldownIcon2, &img_icon_qr_phone);
        lv_img_set_antialias(m_cooldownIcon2, true);
        lv_obj_align(m_cooldownIcon2, LV_ALIGN_TOP_MID, 26, 10);
        lv_obj_add_flag(m_cooldownIcon2, LV_OBJ_FLAG_HIDDEN);

        m_cooldownTitle = lv_label_create(m_cooldownCard);
        lv_label_set_text(m_cooldownTitle, "Wait a moment");
        lv_obj_set_style_text_font(m_cooldownTitle, &lv_font_montserrat_20, 0);
        lv_obj_set_width(m_cooldownTitle, 300);
        lv_label_set_long_mode(m_cooldownTitle, LV_LABEL_LONG_DOT);
        lv_obj_set_style_text_align(m_cooldownTitle, LV_TEXT_ALIGN_CENTER, 0);
        lv_obj_align(m_cooldownTitle, LV_ALIGN_TOP_MID, 0, 64);

        m_cooldownPill = lv_obj_create(m_cooldownCard);
        lv_obj_set_size(m_cooldownPill, LV_SIZE_CONTENT, 34);
        lv_obj_set_style_pad_hor(m_cooldownPill, 14, 0);
        lv_obj_set_style_pad_ver(m_cooldownPill, 4, 0);
        lv_obj_set_flex_flow(m_cooldownPill, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_cooldownPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_cooldownPill, 6, 0);
        lv_obj_align(m_cooldownPill, LV_ALIGN_BOTTOM_MID, 0, -14);
        lv_obj_clear_flag(m_cooldownPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_cooldownPillIcon = lv_img_create(m_cooldownPill);
        lv_img_set_src(m_cooldownPillIcon, &img_icon_clock);
        lv_img_set_zoom(m_cooldownPillIcon, 192);

        m_cooldownDetail = lv_label_create(m_cooldownPill);
        lv_label_set_text(m_cooldownDetail, "");
        lv_obj_set_style_text_font(m_cooldownDetail, &lv_font_montserrat_14, 0);

        // ---- 4. OTA System Upgrade Modal -------------------------------------
        m_otaModal = lv_obj_create(topLayer);
        lv_obj_set_size(m_otaModal, 480, 320);
        lv_obj_center(m_otaModal);
        lv_obj_set_style_border_width(m_otaModal, 0, 0);
        lv_obj_set_style_radius(m_otaModal, 0, 0);
        lv_obj_set_style_pad_all(m_otaModal, 0, 0);
        lv_obj_clear_flag(m_otaModal, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN);

        m_otaSky.create(m_otaModal);

        m_otaAnimHost = lv_obj_create(m_otaModal);
        lv_obj_set_size(m_otaAnimHost, 136, 136);
        lv_obj_align(m_otaAnimHost, LV_ALIGN_TOP_MID, 0, 28);
        lv_obj_set_style_bg_opa(m_otaAnimHost, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(m_otaAnimHost, 0, 0);
        lv_obj_set_style_pad_all(m_otaAnimHost, 0, 0);
        lv_obj_clear_flag(m_otaAnimHost, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_otaAura = lv_obj_create(m_otaAnimHost);
        lv_obj_set_size(m_otaAura, 128, 128);
        lv_obj_center(m_otaAura);
        lv_obj_set_style_radius(m_otaAura, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(m_otaAura, LV_OPA_40, 0);
        lv_obj_set_style_border_width(m_otaAura, 2, 0);
        lv_obj_set_style_outline_width(m_otaAura, 3, 0);
        lv_obj_set_style_outline_pad(m_otaAura, 2, 0);
        lv_obj_clear_flag(m_otaAura, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_otaSpinner = lv_spinner_create(m_otaAnimHost, 1400, 60);
        lv_obj_set_size(m_otaSpinner, 108, 108);
        lv_obj_center(m_otaSpinner);
        lv_obj_set_style_arc_width(m_otaSpinner, 6, LV_PART_INDICATOR);
        lv_obj_set_style_arc_width(m_otaSpinner, 5, LV_PART_MAIN);

        m_otaCore = lv_obj_create(m_otaAnimHost);
        lv_obj_set_size(m_otaCore, 72, 72);
        lv_obj_center(m_otaCore);
        lv_obj_set_style_pad_all(m_otaCore, 0, 0);
        lv_obj_clear_flag(m_otaCore, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_otaIcon = lv_img_create(m_otaCore);
        lv_img_set_src(m_otaIcon, &img_icon_rocket);
        lv_img_set_antialias(m_otaIcon, true);
        lv_obj_center(m_otaIcon);

        m_otaBar = lv_bar_create(m_otaModal);
        lv_obj_set_size(m_otaBar, 360, 18);
        lv_obj_align(m_otaBar, LV_ALIGN_TOP_MID, 0, 182);
        lv_obj_set_style_radius(m_otaBar, 9, 0);
        lv_obj_set_style_radius(m_otaBar, 9, LV_PART_INDICATOR);
        lv_bar_set_range(m_otaBar, 0, 100);
        lv_bar_set_value(m_otaBar, 0, LV_ANIM_OFF);

        m_otaPercentLabel = lv_label_create(m_otaModal);
        lv_label_set_text(m_otaPercentLabel, "0%");
        lv_obj_set_style_text_font(m_otaPercentLabel, &lv_font_montserrat_24, 0);
        lv_obj_align(m_otaPercentLabel, LV_ALIGN_TOP_MID, 0, 212);

        m_otaStatusLabel = lv_label_create(m_otaModal);
        lv_obj_set_width(m_otaStatusLabel, 420);
        lv_label_set_long_mode(m_otaStatusLabel, LV_LABEL_LONG_WRAP);
        lv_label_set_text(m_otaStatusLabel, "Updating Hub...");
        lv_obj_set_style_text_font(m_otaStatusLabel, &lv_font_montserrat_14, 0);
        lv_obj_set_style_text_align(m_otaStatusLabel, LV_TEXT_ALIGN_CENTER, 0);
        lv_obj_align(m_otaStatusLabel, LV_ALIGN_TOP_MID, 0, 250);

        // ---- 5. Grown-Up Menu Modal (3s hold top-left badge) -----------------
        m_grownUpModal = lv_obj_create(topLayer);
        lv_obj_set_size(m_grownUpModal, 480, 320);
        lv_obj_center(m_grownUpModal);
        lv_obj_set_style_bg_color(m_grownUpModal, lv_color_hex(0x0B1220), 0);
        lv_obj_set_style_bg_opa(m_grownUpModal, LV_OPA_80, 0);
        lv_obj_set_style_border_width(m_grownUpModal, 0, 0);
        lv_obj_clear_flag(m_grownUpModal, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_grownUpModal, LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_CLICKABLE);

        m_grownUpCard = lv_obj_create(m_grownUpModal);
        lv_obj_set_size(m_grownUpCard, 360, 252);
        lv_obj_center(m_grownUpCard);
        lv_obj_set_style_pad_all(m_grownUpCard, 16, 0);
        lv_obj_clear_flag(m_grownUpCard, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_flex_flow(m_grownUpCard, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_flex_align(m_grownUpCard, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_row(m_grownUpCard, 10, 0);

        m_grownUpTitle = lv_label_create(m_grownUpCard);
        lv_label_set_text(m_grownUpTitle, "Grown-up Controls");
        lv_obj_set_style_text_font(m_grownUpTitle, &lv_font_montserrat_20, 0);

        m_btnChangeWifi = lv_btn_create(m_grownUpCard);
        lv_obj_set_size(m_btnChangeWifi, 300, 38);
        lv_obj_add_event_cb(m_btnChangeWifi, onGrownUpChangeWifi, LV_EVENT_CLICKED, this);
        m_lblChangeWifi = lv_label_create(m_btnChangeWifi);
        lv_label_set_text(m_lblChangeWifi, "Change Wi-Fi (keeps family)");
        lv_obj_center(m_lblChangeWifi);

        m_btnUnpairAll = lv_btn_create(m_grownUpCard);
        lv_obj_set_size(m_btnUnpairAll, 300, 38);
        lv_obj_add_event_cb(m_btnUnpairAll, onGrownUpUnpair, LV_EVENT_CLICKED, this);
        m_lblUnpairAll = lv_label_create(m_btnUnpairAll);
        lv_label_set_text(m_lblUnpairAll, "Unpair Phones");
        lv_obj_center(m_lblUnpairAll);

        m_btnFactoryReset = lv_btn_create(m_grownUpCard);
        lv_obj_set_size(m_btnFactoryReset, 300, 38);
        lv_obj_add_event_cb(m_btnFactoryReset, onResetPressed, LV_EVENT_PRESSED, this);
        lv_obj_add_event_cb(m_btnFactoryReset, onResetPressing, LV_EVENT_PRESSING, this);
        lv_obj_add_event_cb(m_btnFactoryReset, onResetReleased, LV_EVENT_RELEASED, this);
        m_lblFactoryReset = lv_label_create(m_btnFactoryReset);
        lv_label_set_text(m_lblFactoryReset, "Hold 3s: Factory Reset");
        lv_obj_center(m_lblFactoryReset);

        m_btnGrownUpClose = lv_btn_create(m_grownUpCard);
        lv_obj_set_size(m_btnGrownUpClose, 160, 32);
        lv_obj_add_event_cb(m_btnGrownUpClose, onGrownUpClose, LV_EVENT_CLICKED, this);
        m_lblGrownUpClose = lv_label_create(m_btnGrownUpClose);
        lv_label_set_text(m_lblGrownUpClose, "Close");
        lv_obj_center(m_lblGrownUpClose);

        // ---- 6. Non-stranding Wi-Fi Reconnecting Modal -----------------------
        m_wifiReconModal = lv_obj_create(topLayer);
        lv_obj_set_size(m_wifiReconModal, 480, 320);
        lv_obj_center(m_wifiReconModal);
        lv_obj_set_style_bg_color(m_wifiReconModal, lv_color_hex(0x0B1220), 0);
        lv_obj_set_style_bg_opa(m_wifiReconModal, LV_OPA_70, 0);
        lv_obj_set_style_border_width(m_wifiReconModal, 0, 0);
        lv_obj_clear_flag(m_wifiReconModal, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_wifiReconModal, LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_CLICKABLE);

        m_wifiReconCard = lv_obj_create(m_wifiReconModal);
        lv_obj_set_size(m_wifiReconCard, 344, 176);
        lv_obj_center(m_wifiReconCard);
        lv_obj_set_style_pad_all(m_wifiReconCard, 16, 0);
        lv_obj_clear_flag(m_wifiReconCard, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_flex_flow(m_wifiReconCard, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_flex_align(m_wifiReconCard, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_row(m_wifiReconCard, 10, 0);

        m_wifiReconLabel = lv_label_create(m_wifiReconCard);
        lv_obj_set_width(m_wifiReconLabel, 300);
        lv_label_set_long_mode(m_wifiReconLabel, LV_LABEL_LONG_WRAP);
        lv_obj_set_style_text_align(m_wifiReconLabel, LV_TEXT_ALIGN_CENTER, 0);
        lv_label_set_text(m_wifiReconLabel, "Wi-Fi lost - reconnecting...");
        lv_obj_set_style_text_font(m_wifiReconLabel, &lv_font_montserrat_16, 0);

        m_wifiReconChangeBtn = lv_btn_create(m_wifiReconCard);
        lv_obj_set_size(m_wifiReconChangeBtn, 220, 40);
        lv_obj_add_event_cb(m_wifiReconChangeBtn, onGrownUpChangeWifi, LV_EVENT_CLICKED, this);
        m_wifiReconChangeLbl = lv_label_create(m_wifiReconChangeBtn);
        lv_label_set_text(m_wifiReconChangeLbl, "Change Wi-Fi");
        lv_obj_center(m_wifiReconChangeLbl);

        applyTheme(mode);
    }

    void applyTheme(kid::ThemeMode mode) {
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        // Celebration modal
        m_celebSky.applyTheme(p, isNight);
        if (m_celebCard) kid::applyClayCard(m_celebCard, p, 28);
        if (m_celebPedestal) {
            lv_obj_set_style_bg_color(m_celebPedestal, kid::c(p.goldPillBg), 0);
            lv_obj_set_style_border_color(m_celebPedestal, kid::c(p.gold), 0);
            lv_obj_set_style_border_opa(m_celebPedestal, LV_OPA_70, 0);
        }
        if (m_celebrationDetail) lv_obj_set_style_text_color(m_celebrationDetail, kid::c(p.ink), 0);
        applyCelebBadgeTheme(p);

        // Quest Executing modal
        m_execSky.applyTheme(p, isNight);
        if (m_questExecRingHost) kid::applyClayCard(m_questExecRingHost, p, 111);
        if (m_questExecArc) lv_obj_set_style_arc_color(m_questExecArc, kid::c(p.track), LV_PART_MAIN);
        if (m_questExecCohortWell) {
            lv_obj_set_style_bg_color(m_questExecCohortWell, kid::c(p.softWell), 0);
            lv_obj_set_style_border_color(m_questExecCohortWell, kid::c(p.cardBorder), 0);
        }
        if (m_questExecInfoCard) kid::applyClayCard(m_questExecInfoCard, p, 24);
        if (m_questExecQuestName) lv_obj_set_style_text_color(m_questExecQuestName, kid::c(p.ink), 0);
        if (m_questExecVoicePill) kid::applySemanticPill(m_questExecVoicePill, p.skyPillBg, p.sky, 16);
        if (m_questExecHintCont) {
            kid::applyCtaPill(m_questExecHintCont, p, 21);
            lv_obj_set_style_outline_color(m_questExecHintCont, kid::c(p.gold), 0);
            lv_obj_set_style_outline_width(m_questExecHintCont, 3, 0);
            lv_obj_set_style_outline_pad(m_questExecHintCont, 2, 0);
            lv_obj_set_style_outline_opa(m_questExecHintCont, LV_OPA_TRANSP, 0);
        }
        if (m_questExecHint) lv_obj_set_style_text_color(m_questExecHint, kid::c(p.ctaInk), 0);

        // Refresh child pill & clock pill colors based on current state
        applyExecInfoPillTheme(p);

        for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
            ExecPane& pane = m_execPanes[i];
            if (!pane.host) continue;
            kid::applyClayCard(pane.host, p, 22);
            if (pane.arc) lv_obj_set_style_arc_color(pane.arc, kid::c(p.track), LV_PART_MAIN);
            if (pane.nameLabel) lv_obj_set_style_text_color(pane.nameLabel, kid::c(p.ink), 0);
            if (pane.clockPill) kid::applySemanticPill(pane.clockPill, p.goldPillBg, p.gold, 13);
            if (pane.clockLabel) lv_obj_set_style_text_color(pane.clockLabel, kid::c(p.goldPillInk), 0);
        }

        // Cooldown modal
        if (m_cooldownModal) {
            lv_obj_set_style_bg_color(m_cooldownModal, kid::c(p.scrim), 0);
            lv_obj_set_style_bg_opa(m_cooldownModal, p.scrimOpa, 0);
        }
        if (m_cooldownCard) kid::applyClayCard(m_cooldownCard, p, 26);
        if (m_cooldownTitle) lv_obj_set_style_text_color(m_cooldownTitle, kid::c(p.ink), 0);
        applyCooldownPillTheme(p);

        // OTA modal
        m_otaSky.applyTheme(p, isNight);
        if (m_otaAura) {
            lv_obj_set_style_bg_color(m_otaAura, kid::c(p.softWell), 0);
            lv_obj_set_style_border_color(m_otaAura, kid::c(p.sky), 0);
            lv_obj_set_style_outline_color(m_otaAura, kid::c(p.sky), 0);
        }
        if (m_otaSpinner) {
            lv_obj_set_style_arc_color(m_otaSpinner, kid::c(p.sky), LV_PART_INDICATOR);
            lv_obj_set_style_arc_color(m_otaSpinner, kid::c(p.track), LV_PART_MAIN);
        }
        if (m_otaCore) kid::applyClayCard(m_otaCore, p, 36);
        if (m_otaBar) {
            lv_obj_set_style_bg_color(m_otaBar, kid::c(p.track), LV_PART_MAIN);
            lv_obj_set_style_bg_color(m_otaBar, kid::c(p.sky), LV_PART_INDICATOR);
        }
        if (m_otaPercentLabel) lv_obj_set_style_text_color(m_otaPercentLabel, kid::c(p.skyPillInk), 0);
        if (m_otaStatusLabel) lv_obj_set_style_text_color(m_otaStatusLabel, kid::c(p.quiet), 0);
        if (m_grownUpCard) kid::applyClayCard(m_grownUpCard, p, 24);
        if (m_grownUpTitle) lv_obj_set_style_text_color(m_grownUpTitle, kid::c(p.ink), 0);
        if (m_btnChangeWifi) lv_obj_set_style_bg_color(m_btnChangeWifi, kid::c(p.sky), 0);
        if (m_btnUnpairAll) lv_obj_set_style_bg_color(m_btnUnpairAll, kid::c(p.gold), 0);
        if (m_btnFactoryReset) lv_obj_set_style_bg_color(m_btnFactoryReset, kid::c(p.coral), 0);
        if (m_btnGrownUpClose) lv_obj_set_style_bg_color(m_btnGrownUpClose, kid::c(p.cardBorder), 0);
        if (m_wifiReconCard) kid::applyClayCard(m_wifiReconCard, p, 24);
        if (m_wifiReconLabel) lv_obj_set_style_text_color(m_wifiReconLabel, kid::c(p.ink), 0);
        if (m_wifiReconChangeBtn) lv_obj_set_style_bg_color(m_wifiReconChangeBtn, kid::c(p.sky), 0);
    }

    bool isAnyActive() const {
        if (m_celebrationModal && !lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN)) return true;
        if (m_questExecModal && !lv_obj_has_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN)) return true;
        if (m_cooldownModal && !lv_obj_has_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN)) return true;
        if (m_otaModal && !lv_obj_has_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN)) return true;
        if (m_grownUpModal && !lv_obj_has_flag(m_grownUpModal, LV_OBJ_FLAG_HIDDEN)) return true;
        if (m_wifiReconModal && !lv_obj_has_flag(m_wifiReconModal, LV_OBJ_FLAG_HIDDEN)) return true;
        return false;
    }

    void setAwake(bool awake) {
        if (m_awake == awake) return;
        m_awake = awake;
        if (!awake) {
            stopCelebrationAmbient();
            stopQuestExecAmbient();
            stopCooldownAmbient();
            stopOtaAnimations();
            return;
        }
        if (m_celebrationModal && !lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN)) {
            const bool showBuddy =
                m_celebrationDragonImg && !lv_obj_has_flag(m_celebrationDragonImg, LV_OBJ_FLAG_HIDDEN);
            startCelebrationAmbient(m_celebMode == CelebMode::Success, showBuddy, false);
        }
        if (m_questExecModal && !lv_obj_has_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN)) {
            startQuestExecAmbient(false);
        }
        if (m_cooldownModal && !lv_obj_has_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN)) {
            startCooldownAmbient(m_cooldownIsBand, false);
        }
        if (m_otaModal && !lv_obj_has_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN)) {
            startOtaAnimations();
        }
    }

    void applyHeroVisuals(const domain::HeroDefinition* heroDef, uint8_t heroStage = 0) {
        if (!heroDef) return;
        const uint8_t stage =
            (heroStage >= 1 && heroStage <= 5)
                ? heroStage
                : domain::clampHeroStage(m_currentHeroStage);
        m_currentHeroStage = stage;
        bindStageArt(heroDef, stage);
    }

    void showCelebration(const char* taskName, uint32_t pointsEarned, uint8_t heroStage = 0,
                         const void* artSrc = nullptr, const char* congratsLine = nullptr) {
        if (!m_celebrationModal) return;
        const bool wasHidden = lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        stopCelebrationAmbient();
        hideQuestExecuting();
        (void)pointsEarned;

        const auto* heroDef = m_host ? m_host->activeHeroDef() : nullptr;
        if (heroStage >= 1 && heroStage <= 5) {
            m_currentHeroStage = heroStage;
        }

        char taskSafe[48];
        char congratsSafe[64];
        tappyheroes::ascii::copyAscii(taskSafe, sizeof(taskSafe),
                                      taskName ? taskName : "Hero Quest");
        tappyheroes::ascii::copyAscii(congratsSafe, sizeof(congratsSafe),
                                      congratsLine && congratsLine[0] ? congratsLine : "");

        m_celebMode = CelebMode::Success;
        if (m_celebIcon) lv_img_set_src(m_celebIcon, &img_icon_trophy);
        if (m_celebrationTitle) lv_label_set_text(m_celebrationTitle, "Done!");

        char detailBuf[160];
        if (congratsSafe[0]) {
            const kid::ThemePalette& p = kid::palette(m_themeMode);
            char mintHex[8];
            kid::hexStr(mintHex, sizeof(mintHex), p.mintPillInk);
            std::snprintf(detailBuf, sizeof(detailBuf), "%s\n#%s %s#", taskSafe, mintHex, congratsSafe);
        } else {
            std::snprintf(detailBuf, sizeof(detailBuf), "%s", taskSafe);
        }

        restoreCelebrationLayout(/*showBuddy*/ true);
        lv_label_set_text(m_celebrationDetail, detailBuf);
        applyCelebBadgeTheme(kid::palette(m_themeMode));

        if (m_celebrationDragonImg) {
            if (artSrc) {
                lv_img_set_src(m_celebrationDragonImg, artSrc);
            } else if (heroDef) {
                bindBuddyArt(heroDef);
            }
            lv_obj_clear_flag(m_celebrationDragonImg, LV_OBJ_FLAG_HIDDEN);
            lv_img_set_zoom(m_celebrationDragonImg, 256);
            lv_obj_set_style_img_opa(m_celebrationDragonImg, LV_OPA_COVER, 0);
        }

        lv_obj_clear_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_celebrationModal);
        startCelebrationAmbient(/*isSuccess*/ true, /*showBuddy*/ true, wasHidden);
        if (m_awake) spawnConfettiBurst();
        armAutoDismiss(artSrc ? 3500 : 2000);
    }

    void showQuestMissed(const char* questName) {
        if (!m_celebrationModal) return;
        const bool wasHidden = lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        stopCelebrationAmbient();
        hideQuestExecuting();

        char questSafe[48];
        tappyheroes::ascii::copyAscii(questSafe, sizeof(questSafe),
                                      questName && questName[0] ? questName : "Quest");
        m_celebMode = CelebMode::Missed;
        if (m_celebIcon) lv_img_set_src(m_celebIcon, &img_icon_heart_cheer);
        if (m_celebrationTitle) lv_label_set_text(m_celebrationTitle, "Next time!");

        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char quietHex[8];
        kid::hexStr(quietHex, sizeof(quietHex), p.quiet);
        char detailBuf[128];
        std::snprintf(detailBuf, sizeof(detailBuf), "%s\n#%s You've got this!#", questSafe, quietHex);

        restoreCelebrationLayout(/*showBuddy*/ true);
        lv_label_set_text(m_celebrationDetail, detailBuf);
        applyCelebBadgeTheme(p);

        lv_obj_clear_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_celebrationModal);
        startCelebrationAmbient(/*isSuccess*/ false, /*showBuddy*/ false, wasHidden);
        armAutoDismiss(5500);
    }

    /// Translate coordinator recolor tags (#F8FAFC / #38BDF8) to active theme colors.
    void setCelebrationDetail(const char* body) {
        if (!m_celebrationDetail || !body) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char inkHex[8];
        char skyHex[8];
        kid::hexStr(inkHex, sizeof(inkHex), p.ink);
        kid::hexStr(skyHex, sizeof(skyHex), p.skyPillInk);

        char translated[192];
        size_t w = 0;
        for (size_t i = 0; body[i] != '\0' && w + 8 < sizeof(translated);) {
            if (std::strncmp(&body[i], "#F8FAFC", 7) == 0) {
                translated[w++] = '#';
                std::memcpy(&translated[w], inkHex, 6);
                w += 6;
                i += 7;
            } else if (std::strncmp(&body[i], "#38BDF8", 7) == 0) {
                translated[w++] = '#';
                std::memcpy(&translated[w], skyHex, 6);
                w += 6;
                i += 7;
            } else {
                translated[w++] = body[i++];
            }
        }
        translated[w] = '\0';
        lv_label_set_text(m_celebrationDetail, translated);
    }

    void showQuestExecuting(const char* childName, const char* questName,
                            uint32_t points, bool hasVoiceNote, uint32_t remainingSec,
                            bool showHeroAvatar = true,
                            const void* avatarImg = nullptr,
                            uint32_t originalTotalSec = 0) {
        if (!m_questExecModal) return;
        if (isOtaProgressActive()) return;

        const bool celebrationUp =
            m_celebrationModal && !lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        if (!celebrationUp && m_modalTimer) {
            lv_timer_del(m_modalTimer);
            m_modalTimer = nullptr;
        }
        (void)points;

        uint32_t inheritedPaneTotal = 0;
        for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
            if (m_execPanes[i].used && m_execPanes[i].totalSec > inheritedPaneTotal) {
                inheritedPaneTotal = m_execPanes[i].totalSec;
            }
            m_execPanes[i].used = false;
            if (m_execPanes[i].host) {
                lv_obj_add_flag(m_execPanes[i].host, LV_OBJ_FLAG_HIDDEN);
            }
        }
        m_execPaneCount = 0;
        m_execCohortMode = !showHeroAvatar;
        setSingleExecLayoutVisible(true);

        const bool wasHidden = lv_obj_has_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN);
        const uint32_t windowTotal =
            originalTotalSec > 0
                ? originalTotalSec
                : (inheritedPaneTotal > 0
                       ? inheritedPaneTotal
                       : (remainingSec > 0 ? remainingSec : 1));
        if (m_questExecTotalSec == 0 || windowTotal > m_questExecTotalSec) {
            m_questExecTotalSec = windowTotal;
        }
        if (m_questExecTotalSec == 0) m_questExecTotalSec = 1;

        armQuestExecCountdown(remainingSec);

        char questSafe[48];
        tappyheroes::ascii::copyAscii(questSafe, sizeof(questSafe),
                                      questName && questName[0] ? questName : "Quest");
        const lv_img_dsc_t* qIcon = tappyheroes::assets::questIconForTitle(questSafe);

        if (showHeroAvatar) {
            if (m_questExecCohortWell) lv_obj_add_flag(m_questExecCohortWell, LV_OBJ_FLAG_HIDDEN);
            if (m_questExecDragon) {
                if (avatarImg) {
                    lv_img_set_src(m_questExecDragon, avatarImg);
                    lv_img_set_zoom(m_questExecDragon, 148);
                    lv_obj_center(m_questExecDragon);
                }
                lv_obj_clear_flag(m_questExecDragon, LV_OBJ_FLAG_HIDDEN);
            }
            if (m_questExecCardIcon) {
                lv_img_set_src(m_questExecCardIcon, qIcon);
                lv_obj_clear_flag(m_questExecCardIcon, LV_OBJ_FLAG_HIDDEN);
            }
        } else {
            if (m_questExecDragon) lv_obj_add_flag(m_questExecDragon, LV_OBJ_FLAG_HIDDEN);
            if (m_questExecCardIcon) lv_obj_add_flag(m_questExecCardIcon, LV_OBJ_FLAG_HIDDEN);
            if (m_questExecRingIcon) lv_img_set_src(m_questExecRingIcon, qIcon);
            if (m_questExecCohortWell) lv_obj_clear_flag(m_questExecCohortWell, LV_OBJ_FLAG_HIDDEN);
        }

        char childSafe[40];
        tappyheroes::ascii::copyAscii(childSafe, sizeof(childSafe),
                                      childName && childName[0] ? childName : "Hero");
        if (m_questExecChildName) {
            lv_label_set_text(m_questExecChildName, childSafe);
        }
        if (m_questExecQuestName) {
            lv_label_set_text(m_questExecQuestName, questSafe);
        }
        if (m_questExecVoicePill) {
            if (hasVoiceNote) lv_obj_clear_flag(m_questExecVoicePill, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(m_questExecVoicePill, LV_OBJ_FLAG_HIDDEN);
        }

        applyExecInfoPillTheme(kid::palette(m_themeMode));
        updateQuestExecutingRing(remainingSec);

        lv_obj_clear_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN);
        if (!celebrationUp) {
            lv_obj_move_foreground(m_questExecModal);
        }
        startQuestExecAmbient(wasHidden);
        if (wasHidden && m_host) {
            m_host->notifyActivity();
        }
    }

    void hideQuestExecuting() {
        stopQuestExecCountdown();
        stopQuestExecAmbient();
        m_questExecTotalSec = 0;
        m_questExecDurationSec = 0;
        m_questExecArmedAtMs = 0;
        m_questExecUrgency = 0xFF;
        m_execPaneCount = 0;
        for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
            m_execPanes[i].used = false;
            m_execPanes[i].totalSec = 0;
            m_execPanes[i].durationSec = 0;
            m_execPanes[i].armedAtMs = 0;
            if (m_execPanes[i].host) {
                lv_obj_add_flag(m_execPanes[i].host, LV_OBJ_FLAG_HIDDEN);
            }
        }
        if (m_questExecModal) {
            lv_obj_add_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN);
        }
    }

    void showQuestExecutingPanes(const hal::QuestActivePane* panes, size_t count) {
        if (!m_questExecModal || !panes || count < 2) return;
        if (isOtaProgressActive()) return;
        if (count > kMaxExecPanes) count = kMaxExecPanes;

        const bool celebrationUp =
            m_celebrationModal && !lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        if (!celebrationUp && m_modalTimer) {
            lv_timer_del(m_modalTimer);
            m_modalTimer = nullptr;
        }

        const bool wasHidden = lv_obj_has_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN);
        setSingleExecLayoutVisible(false);
        m_execPaneCount = static_cast<uint8_t>(count);
        layoutExecPanes(count);

        const kid::ThemePalette& p = kid::palette(m_themeMode);
        for (size_t i = 0; i < kMaxExecPanes; ++i) {
            if (i >= count) {
                m_execPanes[i].used = false;
                if (m_execPanes[i].host) lv_obj_add_flag(m_execPanes[i].host, LV_OBJ_FLAG_HIDDEN);
                continue;
            }
            m_execPanes[i].used = true;
            const uint32_t rem = panes[i].remainingSec;
            const uint32_t paneTotal =
                panes[i].totalSec > 0 ? panes[i].totalSec : (rem > 0 ? rem : 1);
            if (m_execPanes[i].totalSec == 0 || paneTotal > m_execPanes[i].totalSec) {
                m_execPanes[i].totalSec = paneTotal;
            }
            m_execPanes[i].durationSec = rem;
            m_execPanes[i].armedAtMs = millis();

            char nameSafe[40];
            tappyheroes::ascii::copyAscii(nameSafe, sizeof(nameSafe),
                                          panes[i].childName[0] ? panes[i].childName : "Hero");
            if (m_execPanes[i].nameLabel) {
                lv_label_set_text(m_execPanes[i].nameLabel, nameSafe);
                lv_obj_set_style_text_color(m_execPanes[i].nameLabel, kid::c(p.ink), 0);
            }
            if (m_execPanes[i].avatar) {
                const void* src = panes[i].avatarImg
                    ? panes[i].avatarImg
                    : static_cast<const void*>(&img_hero_dragon_static);
                lv_img_set_src(m_execPanes[i].avatar, src);
                if (m_execPanes[i].arc) {
                    lv_obj_align_to(m_execPanes[i].avatar, m_execPanes[i].arc,
                                    LV_ALIGN_CENTER, 0, 0);
                }
                lv_obj_clear_flag(m_execPanes[i].avatar, LV_OBJ_FLAG_HIDDEN);
            }
            updateExecPaneRing(i, rem);
            if (m_execPanes[i].host) {
                kid::applyClayCard(m_execPanes[i].host, p, 22);
                lv_obj_clear_flag(m_execPanes[i].host, LV_OBJ_FLAG_HIDDEN);
            }
        }

        ensureQuestExecCountdownTimer();
        lv_obj_clear_flag(m_questExecModal, LV_OBJ_FLAG_HIDDEN);
        if (!celebrationUp) {
            lv_obj_move_foreground(m_questExecModal);
        } else if (m_celebrationModal) {
            lv_obj_move_foreground(m_celebrationModal);
        }
        startQuestExecAmbient(wasHidden);
        if (m_host) m_host->notifyActivity();
    }

    void showCooldown(const char* taskName, uint32_t remainingSec) {
        if (!m_cooldownModal) return;
        const bool wasHidden = lv_obj_has_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN);
        stopCooldownAmbient();
        if (m_host && m_host->audioEngine()) {
            m_host->audioEngine()->playCue(hal::AudioCue::COOLDOWN_REJECT);
        }
        m_cooldownIsBand = false;
        const uint32_t mins = (remainingSec + 59) / 60;
        char taskSafe[40];
        tappyheroes::ascii::copyAscii(taskSafe, sizeof(taskSafe),
                                      taskName ? taskName : "Quest");
        if (m_cooldownIcon) {
            lv_img_set_src(m_cooldownIcon, &img_icon_hourglass);
            lv_obj_align(m_cooldownIcon, LV_ALIGN_TOP_MID, 0, 8);
        }
        if (m_cooldownIcon2) lv_obj_add_flag(m_cooldownIcon2, LV_OBJ_FLAG_HIDDEN);
        if (m_cooldownTitle) lv_label_set_text(m_cooldownTitle, taskSafe);
        if (m_cooldownPillIcon) lv_obj_clear_flag(m_cooldownPillIcon, LV_OBJ_FLAG_HIDDEN);
        if (m_cooldownDetail) {
            char detailBuf[40];
            std::snprintf(detailBuf, sizeof(detailBuf), "Rest %um", static_cast<unsigned>(mins));
            lv_label_set_text(m_cooldownDetail, detailBuf);
        }
        applyCooldownPillTheme(kid::palette(m_themeMode));
        lv_obj_clear_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_cooldownModal);
        startCooldownAmbient(/*isBand*/ false, wasHidden);
        armAutoDismiss(2200);
    }

    void showBossBanished(const char* teamCopy) {
        if (!m_celebrationModal) return;
        const bool wasHidden = lv_obj_has_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        stopCelebrationAmbient();
        hideQuestExecuting();

        char teamSafe[64];
        tappyheroes::ascii::copyAscii(teamSafe, sizeof(teamSafe),
                                      teamCopy && teamCopy[0] ? teamCopy : "Team");
        m_celebMode = CelebMode::Success;
        if (m_celebIcon) lv_img_set_src(m_celebIcon, &img_icon_trophy);
        if (m_celebrationTitle) lv_label_set_text(m_celebrationTitle, "Team Win!");

        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char mintHex[8];
        kid::hexStr(mintHex, sizeof(mintHex), p.mintPillInk);
        char detailBuf[128];
        std::snprintf(detailBuf, sizeof(detailBuf), "%s\n#%s Messy Monster gone!#", teamSafe, mintHex);
        presentKidOverlay(nullptr, detailBuf, /*showBuddy*/ false, 4200);
        startCelebrationAmbient(/*isSuccess*/ true, /*showBuddy*/ false, wasHidden);
        if (m_awake) spawnConfettiBurst();
        if (m_host && m_host->audioEngine()) {
            m_host->audioEngine()->playCue(hal::AudioCue::LEVEL_UP);
        }
    }

    void showBandNotice(const char* uid) {
        if (!m_cooldownModal) return;
        const bool wasHidden = lv_obj_has_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN);
        stopCooldownAmbient();
        if (m_host && m_host->audioEngine()) {
            m_host->audioEngine()->playCue(hal::AudioCue::HERO_TAG_SCAN);
        }
        (void)uid;
        m_cooldownIsBand = true;
        if (m_cooldownIcon) {
            lv_img_set_src(m_cooldownIcon, &img_icon_nfc_band);
            lv_obj_align(m_cooldownIcon, LV_ALIGN_TOP_MID, -22, 12);
        }
        if (m_cooldownIcon2) {
            lv_img_set_src(m_cooldownIcon2, &img_icon_qr_phone);
            lv_obj_align(m_cooldownIcon2, LV_ALIGN_TOP_MID, 22, 12);
            lv_obj_clear_flag(m_cooldownIcon2, LV_OBJ_FLAG_HIDDEN);
        }
        if (m_cooldownTitle) lv_label_set_text(m_cooldownTitle, "New Band!");
        if (m_cooldownPillIcon) lv_obj_add_flag(m_cooldownPillIcon, LV_OBJ_FLAG_HIDDEN);
        if (m_cooldownDetail) lv_label_set_text(m_cooldownDetail, "Add in parent app");
        applyCooldownPillTheme(kid::palette(m_themeMode));
        lv_obj_clear_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_cooldownModal);
        startCooldownAmbient(/*isBand*/ true, wasHidden);
        armAutoDismiss(3000);
    }

    bool isOtaProgressActive() const {
        return m_otaModal && !lv_obj_has_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN);
    }

    void showOtaProgress(uint8_t progressPercent, const char* statusMsg) {
        if (!m_otaModal) return;
        hideQuestExecuting();
        stopCelebrationAmbient();
        stopCooldownAmbient();
        if (m_celebrationModal) lv_obj_add_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        if (m_cooldownModal) lv_obj_add_flag(m_cooldownModal, LV_OBJ_FLAG_HIDDEN);
        if (m_modalTimer) {
            lv_timer_del(m_modalTimer);
            m_modalTimer = nullptr;
        }
        const bool wasHidden = lv_obj_has_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_clear_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_otaModal);
        if (wasHidden) startOtaAnimations();
        if (m_otaBar) lv_bar_set_value(m_otaBar, progressPercent, LV_ANIM_OFF);
        if (m_otaPercentLabel) {
            char buf[24];
            std::snprintf(buf, sizeof(buf), "%u%%", progressPercent);
            lv_label_set_text(m_otaPercentLabel, buf);
        }
        if (m_otaStatusLabel && statusMsg) {
            char safe[96];
            tappyheroes::ascii::copyAscii(safe, sizeof(safe), statusMsg);
            lv_label_set_text(m_otaStatusLabel, safe);
        }
    }

    void hideOtaProgress() {
        if (m_otaModal) {
            stopOtaAnimations();
            lv_obj_add_flag(m_otaModal, LV_OBJ_FLAG_HIDDEN);
        }
    }

    void showGrownUpMenu() {
        if (!m_grownUpModal) return;
        m_resetHoldStartMs = 0;
        m_resetHoldFired = false;
        if (m_lblFactoryReset) lv_label_set_text(m_lblFactoryReset, "Hold 3s: Factory Reset");
        lv_obj_clear_flag(m_grownUpModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_grownUpModal);
    }

    void hideGrownUpMenu() {
        m_resetHoldStartMs = 0;
        m_resetHoldFired = false;
        if (m_grownUpModal) lv_obj_add_flag(m_grownUpModal, LV_OBJ_FLAG_HIDDEN);
    }

    void showWifiReconnecting(const char* ssid, bool showChangeBtn) {
        if (!m_wifiReconModal) return;
        if (m_wifiReconLabel) {
            char msg[128];
            if (ssid && ssid[0]) {
                std::snprintf(msg, sizeof(msg), "Reconnecting to Wi-Fi:\n%s...", ssid);
            } else {
                std::snprintf(msg, sizeof(msg), "Wi-Fi lost — reconnecting...");
            }
            lv_label_set_text(m_wifiReconLabel, msg);
        }
        if (m_wifiReconChangeBtn) {
            if (showChangeBtn) lv_obj_clear_flag(m_wifiReconChangeBtn, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(m_wifiReconChangeBtn, LV_OBJ_FLAG_HIDDEN);
        }
        lv_obj_clear_flag(m_wifiReconModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_wifiReconModal);
    }

    void hideWifiReconnecting() {
        if (m_wifiReconModal) lv_obj_add_flag(m_wifiReconModal, LV_OBJ_FLAG_HIDDEN);
    }

private:
    static void onGrownUpChangeWifi(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self) return;
        self->hideGrownUpMenu();
        self->hideWifiReconnecting();
        if (self->m_host) {
            self->m_host->notifyActivity();
            self->m_host->onChangeWifiRequested();
        }
    }

    static void onGrownUpUnpair(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self) return;
        self->hideGrownUpMenu();
        if (self->m_host) {
            self->m_host->notifyActivity();
            self->m_host->onGlassUnpairRequested();
        }
    }

    static void onGrownUpClose(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self) return;
        self->hideGrownUpMenu();
        if (self->m_host) self->m_host->notifyActivity();
    }

    static void onResetPressed(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self) return;
        self->m_resetHoldStartMs = millis();
        self->m_resetHoldFired = false;
        if (self->m_lblFactoryReset) lv_label_set_text(self->m_lblFactoryReset, "Keep holding...");
    }

    static void onResetPressing(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self || self->m_resetHoldFired || self->m_resetHoldStartMs == 0) return;
        if (static_cast<uint32_t>(millis() - self->m_resetHoldStartMs) >= 2600u) {
            self->m_resetHoldFired = true;
            self->m_resetHoldStartMs = 0;
            self->hideGrownUpMenu();
            if (self->m_host) {
                self->m_host->notifyActivity();
                self->m_host->onGlassFactoryResetRequested();
            }
        }
    }

    static void onResetReleased(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self) return;
        self->m_resetHoldStartMs = 0;
        if (!self->m_resetHoldFired && self->m_lblFactoryReset) {
            lv_label_set_text(self->m_lblFactoryReset, "Hold 3s: Factory Reset");
        }
    }
    enum class CelebMode : uint8_t { Success = 0, Missed = 1 };
    enum : uint8_t { kUrgencyLots = 0, kUrgencyHalf = 1, kUrgencyHurry = 2 };

    void applyCelebBadgeTheme(const kid::ThemePalette& p) {
        if (!m_celebBadge || !m_celebrationTitle) return;
        if (m_celebMode == CelebMode::Missed) {
            kid::applySemanticPill(m_celebBadge, p.coralPillBg, p.coral, 16);
            lv_obj_set_style_text_color(m_celebrationTitle, kid::c(p.coralPillInk), 0);
        } else {
            kid::applySemanticPill(m_celebBadge, p.mintPillBg, p.mint, 16);
            lv_obj_set_style_text_color(m_celebrationTitle, kid::c(p.mintPillInk), 0);
        }
    }

    void applyExecInfoPillTheme(const kid::ThemePalette& p) {
        if (m_questExecChildPill && m_questExecChildName) {
            if (m_execCohortMode) {
                kid::applySemanticPill(m_questExecChildPill, p.goldPillBg, p.gold, 14);
                lv_obj_set_style_text_color(m_questExecChildName, kid::c(p.goldPillInk), 0);
            } else {
                kid::applySemanticPill(m_questExecChildPill, p.skyPillBg, p.sky, 14);
                lv_obj_set_style_text_color(m_questExecChildName, kid::c(p.skyPillInk), 0);
            }
        }
        if (m_questExecClockPill && m_questExecClock) {
            uint32_t bg = p.mintPillBg, border = p.mint, ink = p.mintPillInk;
            if (m_questExecUrgency == kUrgencyHurry) {
                bg = p.coralPillBg; border = p.coral; ink = p.coralPillInk;
            } else if (m_questExecUrgency == kUrgencyHalf) {
                bg = p.goldPillBg; border = p.gold; ink = p.goldPillInk;
            }
            kid::applySemanticPill(m_questExecClockPill, bg, border, 16);
            lv_obj_set_style_text_color(m_questExecClock, kid::c(ink), 0);
        }
    }

    void applyCooldownPillTheme(const kid::ThemePalette& p) {
        if (!m_cooldownPill || !m_cooldownDetail) return;
        if (m_cooldownIsBand) {
            kid::applySemanticPill(m_cooldownPill, p.skyPillBg, p.sky, 17);
            lv_obj_set_style_text_color(m_cooldownDetail, kid::c(p.skyPillInk), 0);
        } else {
            kid::applySemanticPill(m_cooldownPill, p.goldPillBg, p.gold, 17);
            lv_obj_set_style_text_color(m_cooldownDetail, kid::c(p.goldPillInk), 0);
        }
    }

    void startOtaAnimations() {
        if (!m_awake) return;
        m_otaSky.setAmbientActive(true);
        if (m_otaIcon) kid::anim::floatY(m_otaIcon, 4, 550);
        if (!m_otaAura) return;
        lv_anim_del(m_otaAura, otaHaloOpaExec);
        lv_anim_t a;
        lv_anim_init(&a);
        lv_anim_set_var(&a, m_otaAura);
        lv_anim_set_exec_cb(&a, otaHaloOpaExec);
        lv_anim_set_values(&a, 60, 220);
        lv_anim_set_time(&a, 900);
        lv_anim_set_playback_time(&a, 900);
        lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
        lv_anim_set_path_cb(&a, lv_anim_path_ease_in_out);
        lv_anim_start(&a);
    }

    void stopOtaAnimations() {
        m_otaSky.setAmbientActive(false);
        if (m_otaIcon) kid::anim::stopFloatY(m_otaIcon);
        if (m_otaAura) lv_anim_del(m_otaAura, otaHaloOpaExec);
    }

    static void otaHaloOpaExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (!obj) return;
        lv_obj_set_style_border_opa(obj, static_cast<lv_opa_t>(value), 0);
        lv_obj_set_style_outline_opa(obj, static_cast<lv_opa_t>(value / 3), 0);
    }

    static void celebBounceYExec(void* var, int32_t value) {
        auto* obj = static_cast<lv_obj_t*>(var);
        if (obj) lv_obj_set_y(obj, static_cast<lv_coord_t>(value));
    }

    void bounceCelebBuddy() {
        if (!m_celebrationDragonImg || !m_awake) return;
        lv_anim_del(m_celebrationDragonImg, celebBounceYExec);
        lv_anim_t a;
        lv_anim_init(&a);
        lv_anim_set_var(&a, m_celebrationDragonImg);
        lv_anim_set_exec_cb(&a, celebBounceYExec);
        lv_anim_set_values(&a, 14, 2);
        lv_anim_set_time(&a, 360);
        lv_anim_set_playback_time(&a, 360);
        lv_anim_set_repeat_count(&a, LV_ANIM_REPEAT_INFINITE);
        lv_anim_set_path_cb(&a, lv_anim_path_ease_in_out);
        lv_anim_start(&a);
    }

    void startCelebrationAmbient(bool isSuccess, bool showBuddy, bool wasHidden) {
        if (!m_awake) return;
        m_celebSky.setAmbientActive(true);
        if (wasHidden && m_celebCard) {
            kid::anim::springInY(m_celebCard, 22, 280, 0);
        }
        if (showBuddy) bounceCelebBuddy();
        if (m_celebIcon) {
            kid::anim::stopPulseZoom(m_celebIcon, 256);
            kid::anim::stopWiggleAngle(m_celebIcon);
            if (isSuccess) {
                kid::anim::popSpin(m_celebIcon, 0, 130, 256, 340);
                kid::anim::wiggleAngle(m_celebIcon, 90, 480, 0);
            } else {
                kid::anim::pulseZoom(m_celebIcon, 240, 274, 850);
            }
        }
    }

    void stopCelebrationAmbient() {
        m_celebSky.setAmbientActive(false);
        kid::anim::stopSpringInY(m_celebCard);
        if (m_celebrationDragonImg) {
            lv_anim_del(m_celebrationDragonImg, celebBounceYExec);
            lv_obj_set_y(m_celebrationDragonImg, 12);
        }
        if (m_celebIcon) {
            kid::anim::stopPulseZoom(m_celebIcon, 256);
            kid::anim::stopWiggleAngle(m_celebIcon);
        }
        for (uint8_t i = 0; i < kConfettiCount; ++i) {
            lv_obj_t* dot = m_confettiDots[i];
            if (!dot) continue;
            lv_anim_del(dot, confettiXExec);
            lv_anim_del(dot, confettiYExec);
            lv_anim_del(dot, confettiOpaExec);
            lv_obj_add_flag(dot, LV_OBJ_FLAG_HIDDEN);
        }
    }

    void startCooldownAmbient(bool isBand, bool wasHidden) {
        if (!m_awake) return;
        if (wasHidden && m_cooldownCard) {
            kid::anim::springInY(m_cooldownCard, 18, 240, 0);
        }
        if (isBand) {
            kid::anim::stopWiggleAngle(m_cooldownIcon);
            kid::anim::floatY(m_cooldownIcon, 4, 700, 0);
            kid::anim::floatY(m_cooldownIcon2, 4, 700, 350);
        } else {
            kid::anim::stopFloatY(m_cooldownIcon);
            kid::anim::stopFloatY(m_cooldownIcon2);
            kid::anim::wiggleAngle(m_cooldownIcon, 120, 850);
        }
    }

    void stopCooldownAmbient() {
        kid::anim::stopSpringInY(m_cooldownCard);
        kid::anim::stopWiggleAngle(m_cooldownIcon);
        kid::anim::stopFloatY(m_cooldownIcon);
        kid::anim::stopFloatY(m_cooldownIcon2);
    }

    void startQuestExecAmbient(bool wasHidden) {
        if (!m_awake) return;
        m_execSky.setAmbientActive(true);
        if (wasHidden) {
            if (m_execPaneCount >= 2) {
                for (uint8_t i = 0; i < m_execPaneCount && i < kMaxExecPanes; ++i) {
                    if (m_execPanes[i].used && m_execPanes[i].host) {
                        kid::anim::springInY(m_execPanes[i].host, 16, 260,
                                             static_cast<uint32_t>(i) * 45u);
                    }
                }
            } else {
                kid::anim::springInY(m_questExecRingHost, 16, 260, 0);
                kid::anim::springInY(m_questExecInfoCard, 16, 260, 50);
            }
            kid::anim::springInY(m_questExecHintCont, 22, 300, 90);
        }

        const bool voiceVis =
            m_questExecVoicePill && !lv_obj_has_flag(m_questExecVoicePill, LV_OBJ_FLAG_HIDDEN);
        const uint8_t sig = static_cast<uint8_t>(
            (m_execPaneCount << 2) | (m_execCohortMode ? 2u : 0u) | (voiceVis ? 1u : 0u));
        const bool needLoopStart = !m_execAmbientRunning || wasHidden || (sig != m_execAmbientSig);
        if (needLoopStart) {
            m_execAmbientRunning = true;
            m_execAmbientSig = sig;
            if (m_execPaneCount >= 2) {
                kid::anim::stopFloatY(m_questExecDragon);
                kid::anim::stopFloatY(m_questExecRingIcon);
                kid::anim::stopPulseZoom(m_questExecCardIcon, 220);
                kid::anim::stopPulseZoom(m_questExecVoiceIcon, 256);
                for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
                    if (i < m_execPaneCount && m_execPanes[i].used && m_execPanes[i].avatar) {
                        kid::anim::floatY(m_execPanes[i].avatar, 4,
                                          900u + static_cast<uint32_t>(i) * 120u,
                                          static_cast<uint32_t>(i) * 220u);
                    } else {
                        kid::anim::stopFloatY(m_execPanes[i].avatar);
                    }
                }
            } else {
                for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
                    kid::anim::stopFloatY(m_execPanes[i].avatar);
                }
                if (!m_execCohortMode) {
                    kid::anim::stopFloatY(m_questExecRingIcon);
                    kid::anim::floatY(m_questExecDragon, 6, 900);
                    kid::anim::pulseZoom(m_questExecCardIcon, 206, 234, 1100);
                } else {
                    kid::anim::stopFloatY(m_questExecDragon);
                    kid::anim::stopPulseZoom(m_questExecCardIcon, 220);
                    kid::anim::floatY(m_questExecRingIcon, 5, 950);
                }
                if (voiceVis && m_questExecVoiceIcon) {
                    kid::anim::pulseZoom(m_questExecVoiceIcon, 232, 276, 700);
                } else {
                    kid::anim::stopPulseZoom(m_questExecVoiceIcon, 256);
                }
            }

            kid::anim::pulseOutlineOpa(m_questExecHintCont, 0, 185, 950);
            kid::anim::wiggleAngle(m_questExecBandIcon, 100, 720);
        }

        if (m_questExecUrgency == kUrgencyHurry) {
            startQuestExecPulse();
        }
    }

    void stopQuestExecAmbient() {
        m_execAmbientRunning = false;
        m_execAmbientSig = 0xFF;
        m_execSky.setAmbientActive(false);
        stopQuestExecPulse();
        kid::anim::stopSpringInY(m_questExecRingHost);
        kid::anim::stopSpringInY(m_questExecInfoCard);
        kid::anim::stopSpringInY(m_questExecHintCont);
        kid::anim::stopFloatY(m_questExecDragon);
        kid::anim::stopFloatY(m_questExecRingIcon);
        kid::anim::stopPulseZoom(m_questExecCardIcon, 220);
        kid::anim::stopPulseZoom(m_questExecVoiceIcon, 256);
        kid::anim::stopWiggleAngle(m_questExecBandIcon);
        kid::anim::stopPulseOutlineOpa(m_questExecHintCont, LV_OPA_TRANSP);
        for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
            kid::anim::stopSpringInY(m_execPanes[i].host);
            kid::anim::stopFloatY(m_execPanes[i].avatar);
        }
    }

    static void confettiXExec(void* var, int32_t v) {
        if (var) lv_obj_set_x(static_cast<lv_obj_t*>(var), static_cast<lv_coord_t>(v));
    }
    static void confettiYExec(void* var, int32_t v) {
        if (var) lv_obj_set_y(static_cast<lv_obj_t*>(var), static_cast<lv_coord_t>(v));
    }
    static void confettiOpaExec(void* var, int32_t v) {
        if (var) lv_obj_set_style_bg_opa(static_cast<lv_obj_t*>(var), static_cast<lv_opa_t>(v), 0);
    }
    static void confettiReadyCb(lv_anim_t* a) {
        auto* obj = static_cast<lv_obj_t*>(a ? a->var : nullptr);
        if (obj) lv_obj_add_flag(obj, LV_OBJ_FLAG_HIDDEN);
    }

    void spawnConfettiBurst() {
        static constexpr lv_coord_t kStartX[kConfettiCount] = {
            110, 360, 70, 400, 170, 300, 55, 415, 215, 255, 30, 440
        };
        static constexpr lv_coord_t kStartY[kConfettiCount] = {
            32, 32, 70, 70, 32, 32, 272, 272, 32, 276, 150, 150
        };
        static constexpr lv_coord_t kEndX[kConfettiCount] = {
            36, 434, 8, 462, 130, 342, 16, 452, 210, 260, 6, 466
        };
        static constexpr lv_coord_t kEndY[kConfettiCount] = {
            6, 8, 128, 124, 6, 6, 302, 300, 4, 304, 215, 215
        };

        for (uint8_t i = 0; i < kConfettiCount; ++i) {
            lv_obj_t* dot = m_confettiDots[i];
            if (!dot) continue;
            lv_anim_del(dot, confettiXExec);
            lv_anim_del(dot, confettiYExec);
            lv_anim_del(dot, confettiOpaExec);
            lv_obj_set_pos(dot, kStartX[i], kStartY[i]);
            lv_obj_set_style_bg_opa(dot, LV_OPA_COVER, 0);
            lv_obj_clear_flag(dot, LV_OBJ_FLAG_HIDDEN);

            const uint32_t delayMs = static_cast<uint32_t>(i % 4) * 70u;

            lv_anim_t ax;
            lv_anim_init(&ax);
            lv_anim_set_var(&ax, dot);
            lv_anim_set_exec_cb(&ax, confettiXExec);
            lv_anim_set_values(&ax, kStartX[i], kEndX[i]);
            lv_anim_set_time(&ax, 950);
            lv_anim_set_delay(&ax, delayMs);
            lv_anim_set_repeat_count(&ax, 1);
            lv_anim_set_repeat_delay(&ax, 250);
            lv_anim_set_path_cb(&ax, lv_anim_path_ease_out);
            lv_anim_start(&ax);

            lv_anim_t ay;
            lv_anim_init(&ay);
            lv_anim_set_var(&ay, dot);
            lv_anim_set_exec_cb(&ay, confettiYExec);
            lv_anim_set_values(&ay, kStartY[i], kEndY[i]);
            lv_anim_set_time(&ay, 950);
            lv_anim_set_delay(&ay, delayMs);
            lv_anim_set_repeat_count(&ay, 1);
            lv_anim_set_repeat_delay(&ay, 250);
            lv_anim_set_path_cb(&ay, lv_anim_path_ease_out);
            lv_anim_start(&ay);

            lv_anim_t ao;
            lv_anim_init(&ao);
            lv_anim_set_var(&ao, dot);
            lv_anim_set_exec_cb(&ao, confettiOpaExec);
            lv_anim_set_values(&ao, LV_OPA_COVER, LV_OPA_TRANSP);
            lv_anim_set_time(&ao, 950);
            lv_anim_set_delay(&ao, delayMs);
            lv_anim_set_repeat_count(&ao, 1);
            lv_anim_set_repeat_delay(&ao, 250);
            lv_anim_set_path_cb(&ao, lv_anim_path_ease_in);
            lv_anim_set_ready_cb(&ao, confettiReadyCb);
            lv_anim_start(&ao);
        }
    }

    void presentKidOverlay(const char* titleText, const char* detailRecolor,
                           bool showBuddy, uint32_t dismissMs) {
        if (!m_celebrationModal) return;
        restoreCelebrationLayout(showBuddy);
        if (m_celebrationTitle && titleText) {
            lv_label_set_text(m_celebrationTitle, titleText);
        }
        if (m_celebrationDetail && detailRecolor) {
            lv_label_set_text(m_celebrationDetail, detailRecolor);
        }
        applyCelebBadgeTheme(kid::palette(m_themeMode));
        lv_obj_clear_flag(m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
        lv_obj_move_foreground(m_celebrationModal);
        armAutoDismiss(dismissMs);
    }

    void restoreCelebrationLayout(bool showBuddy) {
        if (m_celebPedestal) {
            if (showBuddy) lv_obj_clear_flag(m_celebPedestal, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(m_celebPedestal, LV_OBJ_FLAG_HIDDEN);
        }
        if (m_celebrationDragonImg) {
            if (showBuddy) lv_obj_clear_flag(m_celebrationDragonImg, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(m_celebrationDragonImg, LV_OBJ_FLAG_HIDDEN);
        }
        if (m_celebIcon) {
            lv_obj_align(m_celebIcon, LV_ALIGN_TOP_MID, showBuddy ? 90 : 0, showBuddy ? 24 : 26);
        }
        if (m_celebBadge) {
            lv_obj_align(m_celebBadge, LV_ALIGN_TOP_MID, showBuddy ? 90 : 0, showBuddy ? 78 : 80);
        }
        if (m_celebrationDetail) {
            lv_obj_set_width(m_celebrationDetail, showBuddy ? 224 : 360);
            lv_obj_set_style_text_font(m_celebrationDetail, &lv_font_montserrat_20, 0);
            lv_obj_align(m_celebrationDetail, LV_ALIGN_TOP_MID, showBuddy ? 90 : 0, showBuddy ? 126 : 128);
        }
    }

    void bindBuddyArt(const domain::HeroDefinition* heroDef) {
        if (!heroDef || !heroDef->standbyImg) return;
        const void* src = heroDef->standbyImg;
        if (m_celebrationDragonImg) lv_img_set_src(m_celebrationDragonImg, src);
        if (m_questExecDragon) {
            lv_img_set_src(m_questExecDragon, src);
            lv_img_set_zoom(m_questExecDragon, 148);
            lv_obj_center(m_questExecDragon);
        }
    }

    void bindStageArt(const domain::HeroDefinition* heroDef, uint8_t stage) {
        (void)stage;
        bindBuddyArt(heroDef);
    }

    void updateQuestExecutingRing(uint32_t remainingSec) {
        if (!m_questExecArc || m_questExecTotalSec == 0) return;

        uint32_t pct = (remainingSec * 100U) / m_questExecTotalSec;
        if (pct > 100U) pct = 100U;
        lv_arc_set_value(m_questExecArc, static_cast<int32_t>(pct));

        const kid::ThemePalette& p = kid::palette(m_themeMode);
        uint8_t urgency = kUrgencyLots;
        uint32_t ringColor = p.mint;
        if (pct <= 15U) {
            urgency = kUrgencyHurry;
            ringColor = p.coral;
        } else if (pct <= 40U) {
            urgency = kUrgencyHalf;
            ringColor = p.gold;
        }

        lv_obj_set_style_arc_color(m_questExecArc, kid::c(ringColor), LV_PART_INDICATOR);
        const lv_coord_t width = (urgency == kUrgencyHurry) ? 12 : (urgency == kUrgencyHalf ? 15 : 18);
        lv_obj_set_style_arc_width(m_questExecArc, width, LV_PART_INDICATOR);
        lv_obj_set_style_arc_width(m_questExecArc, width, LV_PART_MAIN);

        if (urgency != m_questExecUrgency) {
            m_questExecUrgency = urgency;
            applyExecInfoPillTheme(p);
        }

        if (m_questExecClock) {
            const uint32_t mins = remainingSec / 60U;
            const uint32_t secs = remainingSec % 60U;
            char clockBuf[24];
            std::snprintf(clockBuf, sizeof(clockBuf), "%u:%02u",
                          static_cast<unsigned>(mins), static_cast<unsigned>(secs));
            lv_label_set_text(m_questExecClock, clockBuf);
        }

        if (urgency == kUrgencyHurry) {
            startQuestExecPulse();
        } else {
            stopQuestExecPulse();
            if (m_questExecArc) {
                lv_obj_set_style_opa(m_questExecArc, LV_OPA_COVER, 0);
            }
        }
    }

    void armQuestExecCountdown(uint32_t remainingSec) {
        m_questExecArmedAtMs = millis();
        m_questExecDurationSec = remainingSec;
        ensureQuestExecCountdownTimer();
    }

    void ensureQuestExecCountdownTimer() {
        if (m_questExecCountdownTimer) return;
        m_questExecCountdownTimer = lv_timer_create(questExecCountdownCallback, 1000, this);
    }

    void stopQuestExecCountdown() {
        if (m_questExecCountdownTimer) {
            lv_timer_del(m_questExecCountdownTimer);
            m_questExecCountdownTimer = nullptr;
        }
    }

    uint32_t questExecRemainingSec() const {
        return domain::remainingSecondsFromArm(
            m_questExecArmedAtMs, m_questExecDurationSec, millis());
    }

    static void questExecCountdownCallback(lv_timer_t* timer) {
        auto* self = static_cast<OverlayModals*>(timer->user_data);
        if (!self || !self->m_questExecModal) return;
        if (lv_obj_has_flag(self->m_questExecModal, LV_OBJ_FLAG_HIDDEN)) return;
        if (self->m_execPaneCount >= 2) {
            for (uint8_t i = 0; i < kMaxExecPanes; ++i) {
                if (!self->m_execPanes[i].used) continue;
                const uint32_t rem = domain::remainingSecondsFromArm(
                    self->m_execPanes[i].armedAtMs,
                    self->m_execPanes[i].durationSec,
                    millis());
                self->updateExecPaneRing(i, rem);
            }
            return;
        }
        self->updateQuestExecutingRing(self->questExecRemainingSec());
    }

    void setSingleExecLayoutVisible(bool visible) {
        auto setHidden = [visible](lv_obj_t* o) {
            if (!o) return;
            if (visible) lv_obj_clear_flag(o, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(o, LV_OBJ_FLAG_HIDDEN);
        };
        setHidden(m_questExecRingHost);
        setHidden(m_questExecInfoCard);
    }

    void layoutExecPanes(size_t count) {
        constexpr lv_coord_t kTop = 14;
        constexpr lv_coord_t kBottom = 60;
        constexpr lv_coord_t kGap = 10;
        constexpr lv_coord_t kScreenW = 480;
        const lv_coord_t areaH = 320 - kTop - kBottom;
        if (count < 2) return;
        if (count > kMaxExecPanes) count = kMaxExecPanes;

        if (count == 2) {
            const lv_coord_t w = (kScreenW - 3 * kGap) / 2;
            for (uint8_t i = 0; i < 2; ++i) {
                ExecPane& pane = m_execPanes[i];
                lv_obj_set_size(pane.host, w, areaH);
                lv_obj_set_pos(pane.host, kGap + i * (w + kGap), kTop);
                lv_obj_set_size(pane.arc, 146, 146);
                lv_obj_align(pane.arc, LV_ALIGN_TOP_MID, 0, 8);
                lv_img_set_zoom(pane.avatar, 108);
                lv_obj_align_to(pane.avatar, pane.arc, LV_ALIGN_CENTER, 0, 0);
                lv_obj_set_style_text_font(pane.nameLabel, &lv_font_montserrat_16, 0);
                lv_obj_align(pane.nameLabel, LV_ALIGN_BOTTOM_MID, 0, -38);
                lv_obj_align(pane.clockPill, LV_ALIGN_BOTTOM_MID, 0, -6);
            }
            return;
        }

        if (count == 3) {
            const lv_coord_t w = (kScreenW - 4 * kGap) / 3;
            for (uint8_t i = 0; i < 3; ++i) {
                ExecPane& pane = m_execPanes[i];
                lv_obj_set_size(pane.host, w, areaH);
                lv_obj_set_pos(pane.host, kGap + i * (w + kGap), kTop);
                lv_obj_set_size(pane.arc, 112, 112);
                lv_obj_align(pane.arc, LV_ALIGN_TOP_MID, 0, 12);
                lv_img_set_zoom(pane.avatar, 84);
                lv_obj_align_to(pane.avatar, pane.arc, LV_ALIGN_CENTER, 0, 0);
                lv_obj_set_style_text_font(pane.nameLabel, &lv_font_montserrat_14, 0);
                lv_obj_align(pane.nameLabel, LV_ALIGN_BOTTOM_MID, 0, -40);
                lv_obj_align(pane.clockPill, LV_ALIGN_BOTTOM_MID, 0, -8);
            }
            return;
        }

        // 4 -> 2x2 horizontal plush tiles (ring left, name + clock pill right)
        const lv_coord_t w = (kScreenW - 3 * kGap) / 2;
        const lv_coord_t h = (areaH - kGap) / 2;
        for (uint8_t i = 0; i < 4; ++i) {
            const uint8_t col = i % 2;
            const uint8_t row = i / 2;
            ExecPane& pane = m_execPanes[i];
            lv_obj_set_size(pane.host, w, h);
            lv_obj_set_pos(pane.host, kGap + col * (w + kGap), kTop + row * (h + kGap));
            lv_obj_set_size(pane.arc, 84, 84);
            lv_obj_align(pane.arc, LV_ALIGN_LEFT_MID, 8, 0);
            lv_img_set_zoom(pane.avatar, 64);
            lv_obj_align_to(pane.avatar, pane.arc, LV_ALIGN_CENTER, 0, 0);
            lv_obj_set_style_text_font(pane.nameLabel, &lv_font_montserrat_14, 0);
            lv_obj_align(pane.nameLabel, LV_ALIGN_TOP_LEFT, 104, 22);
            lv_obj_align(pane.clockPill, LV_ALIGN_BOTTOM_LEFT, 104, -18);
        }
    }

    void updateExecPaneRing(uint8_t index, uint32_t remainingSec) {
        if (index >= kMaxExecPanes || !m_execPanes[index].arc) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        const uint32_t total = m_execPanes[index].totalSec > 0 ? m_execPanes[index].totalSec : 1;
        uint32_t pct = (remainingSec * 100U) / total;
        if (pct > 100U) pct = 100U;
        lv_arc_set_value(m_execPanes[index].arc, static_cast<int32_t>(pct));

        uint32_t ringColor = p.mint;
        uint32_t pillBg = p.mintPillBg, pillBorder = p.mint, pillInk = p.mintPillInk;
        if (pct <= 15U) {
            ringColor = p.coral;
            pillBg = p.coralPillBg; pillBorder = p.coral; pillInk = p.coralPillInk;
        } else if (pct <= 40U) {
            ringColor = p.gold;
            pillBg = p.goldPillBg; pillBorder = p.gold; pillInk = p.goldPillInk;
        }
        lv_obj_set_style_arc_color(m_execPanes[index].arc, kid::c(ringColor), LV_PART_INDICATOR);
        if (m_execPanes[index].clockPill) {
            kid::applySemanticPill(m_execPanes[index].clockPill, pillBg, pillBorder, 13);
        }
        if (m_execPanes[index].clockLabel) {
            const uint32_t mins = remainingSec / 60U;
            const uint32_t secs = remainingSec % 60U;
            char clockBuf[24];
            std::snprintf(clockBuf, sizeof(clockBuf), "%u:%02u",
                          static_cast<unsigned>(mins), static_cast<unsigned>(secs));
            lv_label_set_text(m_execPanes[index].clockLabel, clockBuf);
            lv_obj_set_style_text_color(m_execPanes[index].clockLabel, kid::c(pillInk), 0);
        }
    }

    void startQuestExecPulse() {
        if (!m_awake || !m_questExecArc) return;
        kid::anim::pulseOpa(m_questExecArc, LV_OPA_50, LV_OPA_COVER, 420);
    }

    void stopQuestExecPulse() {
        kid::anim::stopPulseOpa(m_questExecArc, LV_OPA_COVER);
    }

    void armAutoDismiss(uint32_t ms) {
        if (m_modalTimer) lv_timer_del(m_modalTimer);
        m_modalTimer = lv_timer_create(modalTimerCallback, ms, this);
    }

    static void modalTimerCallback(lv_timer_t* timer) {
        auto* self = static_cast<OverlayModals*>(timer->user_data);
        if (self) {
            self->m_modalTimer = nullptr;
            self->stopCelebrationAmbient();
            self->stopCooldownAmbient();
            if (self->m_celebrationModal) lv_obj_add_flag(self->m_celebrationModal, LV_OBJ_FLAG_HIDDEN);
            if (self->m_cooldownModal) lv_obj_add_flag(self->m_cooldownModal, LV_OBJ_FLAG_HIDDEN);
            if (self->m_host) self->m_host->notifyActivity();
        }
        lv_timer_del(timer);
    }

    static void modalTapToDismiss(lv_event_t* e) {
        auto* self = static_cast<OverlayModals*>(lv_event_get_user_data(e));
        if (!self) return;
        if (self->m_modalTimer) {
            lv_timer_del(self->m_modalTimer);
            self->m_modalTimer = nullptr;
        }
        auto* modal = lv_event_get_target(e);
        if (modal == self->m_celebrationModal) {
            self->stopCelebrationAmbient();
        } else if (modal == self->m_cooldownModal) {
            self->stopCooldownAmbient();
        } else {
            self->stopCelebrationAmbient();
            self->stopCooldownAmbient();
        }
        lv_obj_add_flag(modal, LV_OBJ_FLAG_HIDDEN);
        if (self->m_host) self->m_host->notifyActivity();
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    bool m_awake = true;

    // Celebration
    kid::SkyBackdrop m_celebSky{};
    lv_obj_t* m_celebrationModal = nullptr;
    lv_obj_t* m_celebCard = nullptr;
    lv_obj_t* m_celebPedestal = nullptr;
    lv_obj_t* m_celebrationDragonImg = nullptr;
    lv_obj_t* m_celebIcon = nullptr;
    lv_obj_t* m_celebBadge = nullptr;
    lv_obj_t* m_celebrationTitle = nullptr;
    lv_obj_t* m_celebrationDetail = nullptr;
    lv_obj_t* m_confettiDots[kConfettiCount]{};
    CelebMode m_celebMode = CelebMode::Success;
    uint8_t m_currentHeroStage = 1;

    // Quest Executing
    kid::SkyBackdrop m_execSky{};
    lv_obj_t* m_questExecModal = nullptr;
    lv_obj_t* m_questExecRingHost = nullptr;
    lv_obj_t* m_questExecArc = nullptr;
    lv_obj_t* m_questExecDragon = nullptr;
    lv_obj_t* m_questExecCohortWell = nullptr;
    lv_obj_t* m_questExecRingIcon = nullptr;
    lv_obj_t* m_questExecInfoCard = nullptr;
    lv_obj_t* m_questExecChildPill = nullptr;
    lv_obj_t* m_questExecChildName = nullptr;
    lv_obj_t* m_questExecCardIcon = nullptr;
    lv_obj_t* m_questExecQuestName = nullptr;
    lv_obj_t* m_questExecClockPill = nullptr;
    lv_obj_t* m_questExecClock = nullptr;
    lv_obj_t* m_questExecVoicePill = nullptr;
    lv_obj_t* m_questExecVoiceIcon = nullptr;
    lv_obj_t* m_questExecHintCont = nullptr;
    lv_obj_t* m_questExecBandIcon = nullptr;
    lv_obj_t* m_questExecHint = nullptr;
    uint32_t m_questExecTotalSec = 0;
    uint32_t m_questExecDurationSec = 0;
    uint32_t m_questExecArmedAtMs = 0;
    uint8_t m_questExecUrgency = 0xFF;
    bool m_execCohortMode = false;
    bool m_execAmbientRunning = false;
    uint8_t m_execAmbientSig = 0xFF;
    lv_timer_t* m_questExecCountdownTimer = nullptr;

    static constexpr uint8_t kMaxExecPanes = 4;
    struct ExecPane {
        lv_obj_t* host = nullptr;
        lv_obj_t* arc = nullptr;
        lv_obj_t* avatar = nullptr;
        lv_obj_t* nameLabel = nullptr;
        lv_obj_t* clockPill = nullptr;
        lv_obj_t* clockLabel = nullptr;
        uint32_t totalSec = 0;
        uint32_t durationSec = 0;
        uint32_t armedAtMs = 0;
        bool used = false;
    };
    ExecPane m_execPanes[kMaxExecPanes]{};
    uint8_t m_execPaneCount = 0;

    // Cooldown / Band Notice
    lv_obj_t* m_cooldownModal = nullptr;
    lv_obj_t* m_cooldownCard = nullptr;
    lv_obj_t* m_cooldownIcon = nullptr;
    lv_obj_t* m_cooldownIcon2 = nullptr;
    lv_obj_t* m_cooldownTitle = nullptr;
    lv_obj_t* m_cooldownPill = nullptr;
    lv_obj_t* m_cooldownPillIcon = nullptr;
    lv_obj_t* m_cooldownDetail = nullptr;
    bool m_cooldownIsBand = false;

    // OTA
    kid::SkyBackdrop m_otaSky{};
    lv_obj_t* m_otaModal = nullptr;
    lv_obj_t* m_otaAnimHost = nullptr;
    lv_obj_t* m_otaAura = nullptr;
    lv_obj_t* m_otaSpinner = nullptr;
    lv_obj_t* m_otaCore = nullptr;
    lv_obj_t* m_otaIcon = nullptr;
    lv_obj_t* m_otaBar = nullptr;
    lv_obj_t* m_otaPercentLabel = nullptr;
    lv_obj_t* m_otaStatusLabel = nullptr;
    lv_timer_t* m_modalTimer = nullptr;

    // Grown-Up Menu & Wi-Fi Reconnecting banner
    lv_obj_t* m_grownUpModal = nullptr;
    lv_obj_t* m_grownUpCard = nullptr;
    lv_obj_t* m_grownUpTitle = nullptr;
    lv_obj_t* m_btnChangeWifi = nullptr;
    lv_obj_t* m_lblChangeWifi = nullptr;
    lv_obj_t* m_btnUnpairAll = nullptr;
    lv_obj_t* m_lblUnpairAll = nullptr;
    lv_obj_t* m_btnFactoryReset = nullptr;
    lv_obj_t* m_lblFactoryReset = nullptr;
    lv_obj_t* m_btnGrownUpClose = nullptr;
    lv_obj_t* m_lblGrownUpClose = nullptr;
    uint32_t m_resetHoldStartMs = 0;
    bool m_resetHoldFired = false;

    lv_obj_t* m_wifiReconModal = nullptr;
    lv_obj_t* m_wifiReconCard = nullptr;
    lv_obj_t* m_wifiReconLabel = nullptr;
    lv_obj_t* m_wifiReconChangeBtn = nullptr;
    lv_obj_t* m_wifiReconChangeLbl = nullptr;
};

} // namespace tappyheroes::adapters::scenes
