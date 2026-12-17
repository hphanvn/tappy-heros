// =============================================================================
// Tappy Heroes — Standby (Muse Home / Legacy Fallback)
// Soft Clay Toy Day & Night themes + cute icons.
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "hal/IDisplayEngine.h"
#include "domain/HeroEntities.h"
#include "domain/HeroDefinition.h"
#include "domain/QuestInfo.h"
#include "assets/screen_assets.h"
#include "assets/boss_assets.h"
#include "assets/hub_icons.h"
#include "board/AsciiText.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters::scenes {

class StandbyScene {
public:
    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();

        m_screen = lv_obj_create(NULL);
        lv_obj_clear_flag(m_screen, LV_OBJ_FLAG_SCROLLABLE);

        m_sky.create(m_screen);

        // Top-Left greeting + parent status clay pill
        m_topPill = lv_obj_create(m_screen);
        lv_obj_set_size(m_topPill, LV_SIZE_CONTENT, 40);
        lv_obj_align(m_topPill, LV_ALIGN_TOP_LEFT, 12, 8);
        lv_obj_set_style_pad_hor(m_topPill, 12, 0);
        lv_obj_set_style_pad_ver(m_topPill, 4, 0);
        lv_obj_set_flex_flow(m_topPill, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_topPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_topPill, 8, 0);
        lv_obj_clear_flag(m_topPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_pairIcon = lv_img_create(m_topPill);
        lv_img_set_src(m_pairIcon, &img_icon_unpaired);

        m_titleLabel = lv_label_create(m_topPill);
        lv_label_set_text(m_titleLabel, "Companion");
        lv_obj_set_style_text_font(m_titleLabel, &lv_font_montserrat_16, 0);

        m_pairStatusLabel = lv_label_create(m_topPill);
        lv_label_set_text(m_pairStatusLabel, "");
        lv_obj_set_style_text_font(m_pairStatusLabel, &lv_font_montserrat_12, 0);
        lv_obj_add_flag(m_pairStatusLabel, LV_OBJ_FLAG_HIDDEN);

        // Top-Right Weekend Boss chip
        m_bossLabel = lv_label_create(m_screen);
        lv_label_set_text(m_bossLabel, "");
        lv_obj_set_style_text_font(m_bossLabel, &lv_font_montserrat_12, 0);
        lv_obj_align(m_bossLabel, LV_ALIGN_TOP_RIGHT, -46, 14);
        lv_obj_add_flag(m_bossLabel, LV_OBJ_FLAG_HIDDEN);

        m_bossImg = lv_img_create(m_screen);
        lv_img_set_src(m_bossImg, &img_messy_monster);
        lv_img_set_zoom(m_bossImg, 84);
        lv_obj_align(m_bossImg, LV_ALIGN_TOP_RIGHT, -10, 6);
        lv_obj_add_flag(m_bossImg, LV_OBJ_FLAG_HIDDEN);

        // Soft pedestal ellipse under companion
        m_pedestal = lv_obj_create(m_screen);
        lv_obj_set_size(m_pedestal, 168, 28);
        lv_obj_align(m_pedestal, LV_ALIGN_CENTER, 0, 74);
        lv_obj_set_style_radius(m_pedestal, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_bg_opa(m_pedestal, LV_OPA_50, 0);
        lv_obj_set_style_border_width(m_pedestal, 2, 0);
        lv_obj_set_style_pad_all(m_pedestal, 0, 0);
        lv_obj_clear_flag(m_pedestal, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        // Center Companion
        m_characterImg = lv_img_create(m_screen);
        lv_img_set_zoom(m_characterImg, 220);
        lv_obj_align(m_characterImg, LV_ALIGN_CENTER, 0, -22);
        lv_obj_add_flag(m_characterImg, LV_OBJ_FLAG_CLICKABLE);

        m_pendingLabel = lv_label_create(m_screen);
        lv_label_set_text(m_pendingLabel, "Resting...");
        lv_obj_set_style_text_font(m_pendingLabel, &lv_font_montserrat_14, 0);
        lv_obj_align(m_pendingLabel, LV_ALIGN_CENTER, 0, -20);
        lv_obj_add_flag(m_pendingLabel, LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_CLICKABLE);

        // Bottom Up Next Clay Pill
        m_nextQuestPanel = lv_obj_create(m_screen);
        lv_obj_set_size(m_nextQuestPanel, 444, 52);
        lv_obj_align(m_nextQuestPanel, LV_ALIGN_BOTTOM_MID, 0, -8);
        lv_obj_set_style_pad_hor(m_nextQuestPanel, 14, 0);
        lv_obj_set_style_pad_ver(m_nextQuestPanel, 0, 0);
        lv_obj_clear_flag(m_nextQuestPanel, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_nextQuestPanel, LV_OBJ_FLAG_HIDDEN | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_nextQuestPanel, onRibbonTapped, LV_EVENT_CLICKED, this);

        m_nextQuestIcon = lv_img_create(m_nextQuestPanel);
        lv_img_set_src(m_nextQuestIcon, &img_quest_star);
        lv_img_set_zoom(m_nextQuestIcon, 220);
        lv_obj_align(m_nextQuestIcon, LV_ALIGN_LEFT_MID, 0, 0);

        m_nextQuestNameLabel = lv_label_create(m_nextQuestPanel);
        lv_label_set_text(m_nextQuestNameLabel, "");
        lv_obj_set_style_text_font(m_nextQuestNameLabel, &lv_font_montserrat_16, 0);
        lv_obj_align(m_nextQuestNameLabel, LV_ALIGN_LEFT_MID, 44, 0);
        lv_label_set_long_mode(m_nextQuestNameLabel, LV_LABEL_LONG_DOT);
        lv_obj_set_width(m_nextQuestNameLabel, 280);

        m_nextQuestWhenPill = lv_obj_create(m_nextQuestPanel);
        lv_obj_set_size(m_nextQuestWhenPill, LV_SIZE_CONTENT, 30);
        lv_obj_set_style_pad_hor(m_nextQuestWhenPill, 10, 0);
        lv_obj_set_style_pad_ver(m_nextQuestWhenPill, 3, 0);
        lv_obj_set_flex_flow(m_nextQuestWhenPill, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_nextQuestWhenPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_nextQuestWhenPill, 5, 0);
        lv_obj_align(m_nextQuestWhenPill, LV_ALIGN_RIGHT_MID, 0, 0);
        lv_obj_clear_flag(m_nextQuestWhenPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_nextQuestWhenIcon = lv_img_create(m_nextQuestWhenPill);
        lv_img_set_src(m_nextQuestWhenIcon, &img_icon_clock);
        lv_img_set_zoom(m_nextQuestWhenIcon, 180);

        m_nextQuestWhenLabel = lv_label_create(m_nextQuestWhenPill);
        lv_label_set_text(m_nextQuestWhenLabel, "");
        lv_obj_set_style_text_font(m_nextQuestWhenLabel, &lv_font_montserrat_14, 0);

        lv_obj_add_flag(m_screen, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_screen, onMascotTapped, LV_EVENT_CLICKED, this);
        lv_obj_add_event_cb(m_characterImg, onMascotTapped, LV_EVENT_CLICKED, this);
        lv_obj_add_event_cb(m_pendingLabel, onMascotTapped, LV_EVENT_CLICKED, this);

        applyCharacterVisual(host ? host->activeHeroDef() : nullptr);
        applyTheme(mode);
    }

    void setAmbientActive(bool active) {
        m_sky.setAmbientActive(active);
        if (active == m_ambientActive) return;
        m_ambientActive = active;
        if (active) {
            kid::anim::floatY(m_characterImg, 5, 1350);
        } else {
            kid::anim::stopFloatY(m_characterImg);
        }
    }

    void applyTheme(kid::ThemeMode mode) {
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        m_sky.applyTheme(p, isNight);
        if (m_topPill) kid::applyClayCard(m_topPill, p, 20);
        if (m_titleLabel) lv_obj_set_style_text_color(m_titleLabel, kid::c(p.ink), 0);
        if (m_pendingLabel) lv_obj_set_style_text_color(m_pendingLabel, kid::c(p.quiet), 0);
        if (m_pedestal) {
            lv_obj_set_style_bg_color(m_pedestal, kid::c(p.goldSoft), 0);
            lv_obj_set_style_border_color(m_pedestal, kid::c(p.gold), 0);
        }
        if (m_nextQuestPanel) kid::applyClayCard(m_nextQuestPanel, p, 24);
        if (m_nextQuestNameLabel) lv_obj_set_style_text_color(m_nextQuestNameLabel, kid::c(p.ink), 0);
        if (m_nextQuestWhenPill) kid::applySemanticPill(m_nextQuestWhenPill, p.skyPillBg, p.sky, 15);
        if (m_nextQuestWhenLabel) lv_obj_set_style_text_color(m_nextQuestWhenLabel, kid::c(p.skyPillInk), 0);
        refreshPairingLabel();
        refreshNextQuestWhenLabel();
    }

    lv_obj_t* screen() const { return m_screen; }
    bool isActive() const { return m_screen && (lv_scr_act() == m_screen); }
    lv_obj_t* characterImg() const { return m_characterImg; }

    void load() {
        if (m_screen && lv_scr_act() != m_screen) {
            lv_scr_load(m_screen);
        }
        applyTheme(m_host ? m_host->currentTheme() : m_themeMode);
    }

    void bindHero(const domain::HeroProfile& hero) {
        if (m_titleLabel) {
            char nameSafe[40];
            tappyheroes::ascii::copyAscii(nameSafe, sizeof(nameSafe), hero.name);
            lv_label_set_text(m_titleLabel, nameSafe);
        }
    }

    void bindNextQuest(const char* questName, uint32_t startTimeEpoch, uint32_t nowEpoch) {
        if (!questName || questName[0] == '\0') {
            clearNextQuest();
            return;
        }
        m_hasNextQuest = true;
        tappyheroes::ascii::copyAscii(m_nextQuestName, sizeof(m_nextQuestName), questName);
        m_nextQuestStartEpoch = startTimeEpoch;
        m_boundAtEpoch = nowEpoch > 0 ? nowEpoch : static_cast<uint32_t>(millis() / 1000U);
        m_boundAtMs = millis();

        if (m_nextQuestNameLabel) lv_label_set_text(m_nextQuestNameLabel, m_nextQuestName);
        if (m_nextQuestIcon) {
            lv_img_set_src(m_nextQuestIcon, tappyheroes::assets::questIconForTitle(m_nextQuestName));
        }
        refreshNextQuestWhenLabel();
        if (m_nextQuestPanel) lv_obj_clear_flag(m_nextQuestPanel, LV_OBJ_FLAG_HIDDEN);
        ensureNextQuestTimers();
        m_nextQuestPulseOn = true;
        applyNextQuestPulseStyle();
    }

    void clearNextQuest() {
        m_hasNextQuest = false;
        m_nextQuestName[0] = '\0';
        m_nextQuestStartEpoch = 0;
        if (m_nextQuestPanel) {
            lv_obj_add_flag(m_nextQuestPanel, LV_OBJ_FLAG_HIDDEN);
            lv_obj_set_style_border_opa(m_nextQuestPanel, LV_OPA_COVER, 0);
        }
        stopNextQuestTimers();
    }

    void applyCharacterVisual(const domain::HeroDefinition* heroDef) {
        const bool hasArt = heroDef && heroDef->standbyImg;
        if (m_characterImg) {
            if (hasArt) {
                lv_img_set_src(m_characterImg, heroDef->standbyImg);
                lv_img_set_zoom(m_characterImg, 220);
                lv_obj_clear_flag(m_characterImg, LV_OBJ_FLAG_HIDDEN);
            } else {
                lv_obj_add_flag(m_characterImg, LV_OBJ_FLAG_HIDDEN);
            }
        }
        if (m_pendingLabel) {
            if (hasArt) lv_obj_add_flag(m_pendingLabel, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_clear_flag(m_pendingLabel, LV_OBJ_FLAG_HIDDEN);
        }
    }

    void setCharacterPending(bool pending) {
        if (pending) applyCharacterVisual(nullptr);
        else applyCharacterVisual(m_host ? m_host->activeHeroDef() : nullptr);
    }

    void setCharacterSrc(const void* src) {
        if (!m_characterImg) return;
        if (!src) {
            applyCharacterVisual(nullptr);
            return;
        }
        lv_img_set_src(m_characterImg, src);
        lv_img_set_zoom(m_characterImg, 220);
        lv_obj_clear_flag(m_characterImg, LV_OBJ_FLAG_HIDDEN);
        if (m_pendingLabel) lv_obj_add_flag(m_pendingLabel, LV_OBJ_FLAG_HIDDEN);
    }

    void setBossHud(bool active, const char* name, uint32_t hp, uint32_t hpMax, bool combo,
                    const char* episodeTitle = nullptr, bool defeated = false) {
        if (!m_bossLabel) return;
        if (!active || !name || name[0] == '\0') {
            lv_obj_add_flag(m_bossLabel, LV_OBJ_FLAG_HIDDEN);
            if (m_bossImg) lv_obj_add_flag(m_bossImg, LV_OBJ_FLAG_HIDDEN);
            return;
        }
        (void)episodeTitle;
        (void)combo;
        (void)hpMax;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char buf[32];
        if (defeated || hp == 0) {
            std::snprintf(buf, sizeof(buf), "Banished!");
            lv_obj_set_style_text_color(m_bossLabel, kid::c(p.mintPillInk), 0);
        } else {
            std::snprintf(buf, sizeof(buf), "Team %u", static_cast<unsigned>(hp));
            lv_obj_set_style_text_color(m_bossLabel, kid::c(p.coralPillInk), 0);
        }
        lv_label_set_text(m_bossLabel, buf);
        lv_obj_clear_flag(m_bossLabel, LV_OBJ_FLAG_HIDDEN);
        if (m_bossImg) {
            lv_obj_set_style_img_opa(m_bossImg, (defeated || hp == 0) ? LV_OPA_50 : LV_OPA_COVER, 0);
            lv_obj_clear_flag(m_bossImg, LV_OBJ_FLAG_HIDDEN);
        }
    }

    void setPairingState(bool paired, const char* phoneName = nullptr) {
        m_isPaired = paired;
        if (phoneName && phoneName[0]) {
            tappyheroes::ascii::copyAscii(m_phoneName, sizeof(m_phoneName), phoneName);
        } else {
            m_phoneName[0] = '\0';
        }
        if (!paired) {
            m_parentsState = hal::ActiveParentsDisplayState{};
        } else {
            if (m_parentsState.pairedCount == 0) m_parentsState.pairedCount = 1;
            m_parentsState.seats[0].paired = true;
            if (m_phoneName[0]) {
                tappyheroes::ascii::copyAscii(m_parentsState.seats[0].name,
                                              sizeof(m_parentsState.seats[0].name), m_phoneName);
            }
        }
        refreshPairingLabel();
    }

    void setActiveParentsState(const hal::ActiveParentsDisplayState& state) {
        m_parentsState = state;
        m_isPaired = (state.pairedCount > 0);
        if (state.seats[0].paired && state.seats[0].name[0]) {
            tappyheroes::ascii::copyAscii(m_phoneName, sizeof(m_phoneName), state.seats[0].name);
        } else if (state.seats[1].paired && state.seats[1].name[0]) {
            tappyheroes::ascii::copyAscii(m_phoneName, sizeof(m_phoneName), state.seats[1].name);
        } else {
            m_phoneName[0] = '\0';
        }
        refreshPairingLabel();
    }

    void refreshPairingLabel() {
        if (!m_pairIcon) return;
        uint8_t pairedCount = m_parentsState.pairedCount;
        if (pairedCount == 0 && m_isPaired) pairedCount = 1;
        if (pairedCount == 0) {
            lv_img_set_src(m_pairIcon, &img_icon_unpaired);
            return;
        }
        bool anyOnline = false;
        bool anyEditing = false;
        for (int i = 0; i < 2; ++i) {
            if (!m_parentsState.seats[i].paired) continue;
            if (m_parentsState.seats[i].online) anyOnline = true;
            if (m_parentsState.seats[i].editing) anyEditing = true;
        }
        if (anyEditing) lv_img_set_src(m_pairIcon, &img_icon_parent_edit);
        else if (anyOnline) lv_img_set_src(m_pairIcon, &img_icon_parent_on);
        else lv_img_set_src(m_pairIcon, &img_icon_parent_off);
    }

private:
    uint32_t estimatedNowEpoch() const {
        if (m_boundAtMs == 0) return m_boundAtEpoch;
        const uint32_t elapsedSec = (millis() - m_boundAtMs) / 1000U;
        return m_boundAtEpoch + elapsedSec;
    }

    void refreshNextQuestWhenLabel() {
        if (!m_nextQuestWhenLabel || !m_hasNextQuest) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        const uint32_t now = estimatedNowEpoch();
        const bool due = (m_nextQuestStartEpoch != 0 && now >= m_nextQuestStartEpoch);
        char when[24];
        kid::formatCompactWhen(when, sizeof(when), now, m_nextQuestStartEpoch);
        lv_label_set_text(m_nextQuestWhenLabel, when);
        if (m_nextQuestWhenPill) {
            kid::applySemanticPill(m_nextQuestWhenPill,
                                   due ? p.goldPillBg : p.skyPillBg,
                                   due ? p.gold : p.sky, 15);
            lv_obj_set_style_text_color(m_nextQuestWhenLabel,
                                        kid::c(due ? p.goldPillInk : p.skyPillInk), 0);
        }
        if (m_nextQuestWhenIcon) {
            lv_img_set_src(m_nextQuestWhenIcon, due ? &img_icon_flame_ready : &img_icon_clock);
        }
    }

    void applyNextQuestPulseStyle() {
        if (!m_nextQuestPanel || !m_hasNextQuest) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        lv_obj_set_style_border_color(m_nextQuestPanel, kid::c(p.gold), 0);
        lv_obj_set_style_border_opa(m_nextQuestPanel, m_nextQuestPulseOn ? LV_OPA_COVER : LV_OPA_50, 0);
    }

    void ensureNextQuestTimers() {
        if (!m_nextQuestCountdownTimer) {
            m_nextQuestCountdownTimer = lv_timer_create(nextQuestCountdownCallback, 1000, this);
        }
        if (!m_nextQuestPulseTimer) {
            m_nextQuestPulseTimer = lv_timer_create(nextQuestPulseCallback, 2000, this);
        }
    }

    void stopNextQuestTimers() {
        if (m_nextQuestCountdownTimer) {
            lv_timer_del(m_nextQuestCountdownTimer);
            m_nextQuestCountdownTimer = nullptr;
        }
        if (m_nextQuestPulseTimer) {
            lv_timer_del(m_nextQuestPulseTimer);
            m_nextQuestPulseTimer = nullptr;
        }
        m_nextQuestPulseOn = false;
    }

    static void nextQuestCountdownCallback(lv_timer_t* timer) {
        auto* self = static_cast<StandbyScene*>(timer->user_data);
        if (!self || !self->m_hasNextQuest || !self->isActive()) return;
        self->refreshNextQuestWhenLabel();
        if (self->m_host && self->m_nextQuestStartEpoch != 0 &&
            self->estimatedNowEpoch() >= self->m_nextQuestStartEpoch) {
            self->m_host->requestActivateReadyQuest();
        }
    }

    static void nextQuestPulseCallback(lv_timer_t* timer) {
        auto* self = static_cast<StandbyScene*>(timer->user_data);
        if (!self || !self->m_hasNextQuest) return;
        self->m_nextQuestPulseOn = !self->m_nextQuestPulseOn;
        self->applyNextQuestPulseStyle();
    }

    static void onMascotTapped(lv_event_t* e) {
        static uint32_t lastTapTime = 0;
        const uint32_t now = millis();
        if (now - lastTapTime < 350) return;
        lastTapTime = now;

        auto* self = static_cast<StandbyScene*>(lv_event_get_user_data(e));
        if (!self || !self->m_host) return;
        ISceneHost* host = self->m_host;
        host->notifyActivity();
        if (host->audioEngine()) host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        if (self->m_hasNextQuest && self->m_nextQuestStartEpoch != 0 &&
            self->estimatedNowEpoch() >= self->m_nextQuestStartEpoch) {
            host->requestActivateReadyQuest();
            return;
        }
        host->onKidNameTapped("");
    }

    static void onRibbonTapped(lv_event_t* e) {
        onMascotTapped(e);
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    kid::SkyBackdrop m_sky{};
    lv_obj_t* m_screen = nullptr;
    lv_obj_t* m_topPill = nullptr;
    lv_obj_t* m_pairIcon = nullptr;
    lv_obj_t* m_pedestal = nullptr;
    lv_obj_t* m_characterImg = nullptr;
    lv_obj_t* m_pendingLabel = nullptr;
    lv_obj_t* m_titleLabel = nullptr;
    lv_obj_t* m_pairStatusLabel = nullptr;
    lv_obj_t* m_bossLabel = nullptr;
    lv_obj_t* m_bossImg = nullptr;
    bool m_isPaired = false;
    char m_phoneName[48]{};
    hal::ActiveParentsDisplayState m_parentsState{};

    lv_obj_t* m_nextQuestPanel = nullptr;
    lv_obj_t* m_nextQuestIcon = nullptr;
    lv_obj_t* m_nextQuestNameLabel = nullptr;
    lv_obj_t* m_nextQuestWhenPill = nullptr;
    lv_obj_t* m_nextQuestWhenIcon = nullptr;
    lv_obj_t* m_nextQuestWhenLabel = nullptr;

    lv_timer_t* m_nextQuestCountdownTimer = nullptr;
    lv_timer_t* m_nextQuestPulseTimer = nullptr;
    char m_nextQuestName[32] = {};
    uint32_t m_nextQuestStartEpoch = 0;
    uint32_t m_boundAtEpoch = 0;
    uint32_t m_boundAtMs = 0;
    bool m_hasNextQuest = false;
    bool m_nextQuestPulseOn = false;
    bool m_ambientActive = false;
};

} // namespace tappyheroes::adapters::scenes
