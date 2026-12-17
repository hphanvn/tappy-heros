// =============================================================================
// Tappy Heroes — Splash scene (Soft Clay Day & Night Emblem)
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "assets/brand_assets.h"
#include "assets/hub_icons.h"
#include "board/AsciiText.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters::scenes {

class SplashScene {
public:
    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();

        m_screen = lv_obj_create(NULL);
        lv_obj_clear_flag(m_screen, LV_OBJ_FLAG_SCROLLABLE);

        m_sky.create(m_screen);

        // Plush clipped emblem medallion framing the Tappy Heroes mark
        m_emblemCard = lv_obj_create(m_screen);
        lv_obj_set_size(m_emblemCard, 152, 152);
        lv_obj_align(m_emblemCard, LV_ALIGN_TOP_MID, 0, 28);
        lv_obj_set_style_pad_all(m_emblemCard, 0, 0);
        lv_obj_set_style_clip_corner(m_emblemCard, true, 0);
        lv_obj_clear_flag(m_emblemCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_img = lv_img_create(m_emblemCard);
        lv_img_set_src(m_img, &img_tappy_heroes_brand_icon);
        lv_obj_center(m_img);

        m_brandTitle = lv_label_create(m_screen);
        lv_label_set_text(m_brandTitle, "Tappy Heroes");
        lv_obj_set_style_text_font(m_brandTitle, &lv_font_montserrat_24, 0);
        lv_obj_align(m_brandTitle, LV_ALIGN_TOP_MID, 0, 194);
        lv_obj_clear_flag(m_brandTitle, LV_OBJ_FLAG_CLICKABLE);

        // Bottom clay status pill
        m_statusCont = lv_obj_create(m_screen);
        lv_obj_set_size(m_statusCont, LV_SIZE_CONTENT, 38);
        lv_obj_align(m_statusCont, LV_ALIGN_BOTTOM_MID, 0, -24);
        lv_obj_set_style_pad_hor(m_statusCont, 16, 0);
        lv_obj_set_style_pad_ver(m_statusCont, 4, 0);
        lv_obj_set_flex_flow(m_statusCont, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_statusCont, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_statusCont, 8, 0);
        lv_obj_add_flag(m_statusCont, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_statusCont, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_statusIcon = lv_img_create(m_statusCont);
        lv_img_set_src(m_statusIcon, &img_icon_wifi);
        lv_img_set_zoom(m_statusIcon, 176); // 32px -> ~22px
        lv_img_set_antialias(m_statusIcon, true);

        m_statusLabel = lv_label_create(m_statusCont);
        lv_label_set_text(m_statusLabel, "Connecting...");
        lv_obj_set_style_text_font(m_statusLabel, &lv_font_montserrat_14, 0);

        lv_obj_add_flag(m_screen, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_screen, onTapped, LV_EVENT_CLICKED, this);
        lv_obj_add_flag(m_img, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_img, onTapped, LV_EVENT_CLICKED, this);

        applyTheme(mode);
    }

    void setAmbientActive(bool active) {
        m_sky.setAmbientActive(active);
        if (active == m_ambientActive) return;
        m_ambientActive = active;
        if (active) {
            kid::anim::floatY(m_emblemCard, 6, 1350);
            kid::anim::pulseZoom(m_statusIcon, 160, 196, 700);
        } else {
            kid::anim::stopFloatY(m_emblemCard);
            kid::anim::stopPulseZoom(m_statusIcon, 176);
        }
    }

    void applyTheme(kid::ThemeMode mode) {
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        m_sky.applyTheme(p, isNight);
        if (m_emblemCard) {
            kid::applyClayCard(m_emblemCard, p, 34);
            lv_obj_set_style_border_color(m_emblemCard, kid::c(p.gold), 0);
            lv_obj_set_style_border_width(m_emblemCard, 3, 0);
        }
        if (m_brandTitle) lv_obj_set_style_text_color(m_brandTitle, kid::c(p.ink), 0);
        if (m_statusCont) kid::applyClayCard(m_statusCont, p, 19);
        if (m_statusLabel) lv_obj_set_style_text_color(m_statusLabel, kid::c(p.skyPillInk), 0);
    }

    lv_obj_t* screen() const { return m_screen; }
    bool isActive() const { return m_screen && (lv_scr_act() == m_screen); }
    bool hasTimer() const { return m_timer != nullptr; }

    void clearTimer() {
        if (m_timer) {
            lv_timer_del(m_timer);
            m_timer = nullptr;
        }
    }

    void load() {
        if (m_screen && lv_scr_act() != m_screen) {
            lv_scr_load(m_screen);
        }
        applyTheme(m_host ? m_host->currentTheme() : m_themeMode);
    }

    void setStatus(const char* statusText) {
        if (!m_statusLabel || !statusText) return;
        char safe[64];
        tappyheroes::ascii::copyAscii(safe, sizeof(safe), statusText);
        lv_label_set_text(m_statusLabel, safe);
    }

private:
    void finishSplash() {
        clearTimer();
        if (m_host) {
            m_host->notifyActivity();
            if (m_host->audioEngine()) {
                m_host->audioEngine()->playCue(hal::AudioCue::WELCOME);
            }
            m_host->requestTransitionToLoading();
        }
    }

    static void onTapped(lv_event_t* e) {
        auto* self = static_cast<SplashScene*>(lv_event_get_user_data(e));
        if (self) self->finishSplash();
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    kid::SkyBackdrop m_sky{};
    lv_obj_t* m_screen = nullptr;
    lv_obj_t* m_emblemCard = nullptr;
    lv_obj_t* m_img = nullptr;
    lv_obj_t* m_brandTitle = nullptr;
    lv_obj_t* m_statusCont = nullptr;
    lv_obj_t* m_statusIcon = nullptr;
    lv_obj_t* m_statusLabel = nullptr;
    lv_timer_t* m_timer = nullptr;
    bool m_ambientActive = false;
};

} // namespace tappyheroes::adapters::scenes
