// =============================================================================
// Tappy Heroes — Quest peek (legacy Dashboard scene)
// Soft Clay Toy Day & Night themes + activity icons + voice replay icon.
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "assets/hub_icons.h"
#include "domain/HeroDefinition.h"
#include "domain/HeroEntities.h"
#include "board/AsciiText.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>
#include <cstdint>

namespace tappyheroes::adapters::scenes {

class DashboardScene {
public:
    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();

        m_screen = lv_obj_create(NULL);
        lv_obj_clear_flag(m_screen, LV_OBJ_FLAG_SCROLLABLE);

        m_sky.create(m_screen);

        // Top Header (icon-only Back + Kid Name + Paw badge)
        lv_obj_t* header = lv_obj_create(m_screen);
        lv_obj_set_size(header, 480, 50);
        lv_obj_align(header, LV_ALIGN_TOP_MID, 0, 0);
        lv_obj_set_style_bg_opa(header, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(header, 0, 0);
        lv_obj_set_style_pad_hor(header, 12, 0);
        lv_obj_set_style_pad_ver(header, 5, 0);
        lv_obj_clear_flag(header, LV_OBJ_FLAG_SCROLLABLE);

        m_btnBack = lv_obj_create(header);
        lv_obj_set_size(m_btnBack, 54, 40);
        lv_obj_align(m_btnBack, LV_ALIGN_LEFT_MID, 0, 0);
        lv_obj_set_style_pad_all(m_btnBack, 0, 0);
        lv_obj_set_ext_click_area(m_btnBack, 12);
        lv_obj_clear_flag(m_btnBack, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_btnBack, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_btnBack, onBackToStandby, LV_EVENT_CLICKED, host);

        lv_obj_t* backIcon = lv_img_create(m_btnBack);
        lv_img_set_src(backIcon, &img_icon_back);
        lv_obj_center(backIcon);

        m_titlePill = lv_obj_create(header);
        lv_obj_set_size(m_titlePill, LV_SIZE_CONTENT, 36);
        lv_obj_align(m_titlePill, LV_ALIGN_CENTER, 0, 0);
        lv_obj_set_style_pad_hor(m_titlePill, 14, 0);
        lv_obj_set_style_pad_ver(m_titlePill, 4, 0);
        lv_obj_clear_flag(m_titlePill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_heroNameLabel = lv_label_create(m_titlePill);
        lv_label_set_text(m_heroNameLabel, "Hero");
        lv_obj_set_style_text_font(m_heroNameLabel, &lv_font_montserrat_16, 0);
        lv_obj_center(m_heroNameLabel);

        m_coinLabel = lv_label_create(header);
        lv_label_set_text(m_coinLabel, "Nest");
        lv_obj_set_style_text_font(m_coinLabel, &lv_font_montserrat_14, 0);
        lv_obj_align(m_coinLabel, LV_ALIGN_RIGHT_MID, 0, 0);
        lv_obj_add_flag(m_coinLabel, LV_OBJ_FLAG_HIDDEN);

        // Left Return-to-Nest Card
        m_avatarCard = lv_obj_create(m_screen);
        lv_obj_set_size(m_avatarCard, 138, 212);
        lv_obj_align(m_avatarCard, LV_ALIGN_TOP_LEFT, 12, 54);
        lv_obj_set_style_pad_all(m_avatarCard, 8, 0);
        lv_obj_clear_flag(m_avatarCard, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_avatarCard, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_avatarCard, onBackToStandby, LV_EVENT_CLICKED, host);

        m_avatarCircle = lv_obj_create(m_avatarCard);
        lv_obj_set_size(m_avatarCircle, 68, 68);
        lv_obj_align(m_avatarCircle, LV_ALIGN_TOP_MID, 0, 22);
        lv_obj_set_style_radius(m_avatarCircle, LV_RADIUS_CIRCLE, 0);
        lv_obj_set_style_border_width(m_avatarCircle, 2, 0);
        lv_obj_clear_flag(m_avatarCircle, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* pawIcon = lv_img_create(m_avatarCircle);
        lv_img_set_src(pawIcon, &img_icon_paw);
        lv_obj_center(pawIcon);

        m_nestLabel = lv_label_create(m_avatarCard);
        lv_label_set_text(m_nestLabel, "Nest");
        lv_obj_set_style_text_font(m_nestLabel, &lv_font_montserrat_16, 0);
        lv_obj_align(m_nestLabel, LV_ALIGN_TOP_MID, 0, 108);

        m_tipText = lv_label_create(m_avatarCard);
        lv_label_set_text(m_tipText, "Tap to listen");
        lv_obj_set_style_text_font(m_tipText, &lv_font_montserrat_12, 0);
        lv_obj_set_style_text_align(m_tipText, LV_TEXT_ALIGN_CENTER, 0);
        lv_obj_align(m_tipText, LV_ALIGN_BOTTOM_MID, 0, -14);

        // Right Quest Cards
        createQuestCard(0, 160, 54);
        createQuestCard(1, 160, 126);
        createQuestCard(2, 160, 198);

        for (uint8_t i = 0; i < 3; ++i) {
            if (m_questCards[i]) lv_obj_add_flag(m_questCards[i], LV_OBJ_FLAG_HIDDEN);
        }

        // Bottom NFC Band Footer Pill
        m_footerPill = lv_obj_create(m_screen);
        lv_obj_set_size(m_footerPill, LV_SIZE_CONTENT, 34);
        lv_obj_align(m_footerPill, LV_ALIGN_BOTTOM_MID, 0, -8);
        lv_obj_set_style_pad_hor(m_footerPill, 14, 0);
        lv_obj_set_style_pad_ver(m_footerPill, 4, 0);
        lv_obj_set_flex_flow(m_footerPill, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_footerPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_footerPill, 8, 0);
        lv_obj_clear_flag(m_footerPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* bandIc = lv_img_create(m_footerPill);
        lv_img_set_src(bandIc, &img_icon_nfc_band);
        lv_img_set_zoom(bandIc, 168);

        m_footerLabel = lv_label_create(m_footerPill);
        lv_label_set_text(m_footerLabel, "Tap Quest Band");
        lv_obj_set_style_text_font(m_footerLabel, &lv_font_montserrat_12, 0);

        applyTheme(mode);
    }

    void setAmbientActive(bool active) {
        m_sky.setAmbientActive(active);
    }

    void applyTheme(kid::ThemeMode mode) {
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        m_sky.applyTheme(p, isNight);
        if (m_btnBack) kid::applyClayButton(m_btnBack, p, 20);
        if (m_titlePill) kid::applyClayCard(m_titlePill, p, 18);
        if (m_heroNameLabel) lv_obj_set_style_text_color(m_heroNameLabel, kid::c(p.ink), 0);
        if (m_avatarCard) kid::applyClayButton(m_avatarCard, p, 24);
        if (m_avatarCircle) {
            lv_obj_set_style_bg_color(m_avatarCircle, kid::c(p.softWell), 0);
            lv_obj_set_style_border_color(m_avatarCircle, kid::c(p.cardBorder), 0);
        }
        if (m_nestLabel) lv_obj_set_style_text_color(m_nestLabel, kid::c(p.ink), 0);
        if (m_tipText) lv_obj_set_style_text_color(m_tipText, kid::c(p.quiet), 0);
        if (m_footerPill) kid::applyClayCard(m_footerPill, p, 17);
        if (m_footerLabel) lv_obj_set_style_text_color(m_footerLabel, kid::c(p.ink), 0);

        for (uint8_t i = 0; i < 3; ++i) {
            if (!m_questCards[i]) continue;
            kid::applyClayCard(m_questCards[i], p, 20);
            if (m_questIconWell[i]) {
                lv_obj_set_style_bg_color(m_questIconWell[i], kid::c(p.softWell), 0);
            }
            if (m_questCardTitle[i]) {
                lv_obj_set_style_text_color(m_questCardTitle[i], kid::c(p.ink), 0);
            }
            if (m_questCardSubtitle[i]) {
                lv_obj_set_style_text_color(m_questCardSubtitle[i], kid::c(p.quiet), 0);
            }
            if (m_questVoicePill[i]) {
                kid::applySemanticPill(m_questVoicePill[i], p.skyPillBg, p.sky, 14);
            }
        }
        applyNextQuestPulseStyle(m_nextQuestPulseOn);
    }

    lv_obj_t* screen() const { return m_screen; }
    bool isActive() const { return m_screen && (lv_scr_act() == m_screen); }

    void load() {
        if (m_screen && lv_scr_act() != m_screen) {
            lv_scr_load(m_screen);
        }
        applyTheme(m_host ? m_host->currentTheme() : m_themeMode);
    }

    void bindForChild(const char* childName,
                      uint32_t currentPoints,
                      uint32_t pointsToNextReward,
                      const char* nextRewardName) {
        if (m_heroNameLabel && childName) {
            char nameSafe[40];
            tappyheroes::ascii::copyAscii(nameSafe, sizeof(nameSafe), childName);
            lv_label_set_text(m_heroNameLabel, nameSafe);
        }
        (void)currentPoints;
        (void)pointsToNextReward;
        (void)nextRewardName;
        if (m_footerLabel) lv_label_set_text(m_footerLabel, "Tap Quest Band");
    }

    void showForChild(const char* childName,
                      uint32_t currentPoints,
                      uint32_t pointsToNextReward,
                      const char* nextRewardName) {
        bindForChild(childName, currentPoints, pointsToNextReward, nextRewardName);
        load();
    }

    void bindQuestRow(uint8_t index, const char* questName,
                      const char* timingLabel, uint32_t points,
                      bool completed) {
        if (index >= 3 || !m_questCards[index]) return;
        if (!questName || questName[0] == '\0') {
            lv_obj_add_flag(m_questCards[index], LV_OBJ_FLAG_HIDDEN);
            lv_obj_clear_flag(m_questCards[index], LV_OBJ_FLAG_CLICKABLE);
            if (index == 0) stopNextQuestPulse();
            return;
        }
        lv_obj_clear_flag(m_questCards[index], LV_OBJ_FLAG_HIDDEN);
        lv_obj_add_flag(m_questCards[index], LV_OBJ_FLAG_CLICKABLE);

        char nameSafe[40];
        tappyheroes::ascii::copyAscii(nameSafe, sizeof(nameSafe), questName);
        if (m_questCardTitle[index]) lv_label_set_text(m_questCardTitle[index], nameSafe);
        if (m_questIcon[index]) {
            lv_img_set_src(m_questIcon[index], tappyheroes::assets::questIconForTitle(nameSafe));
        }
        if (timingLabel && m_questCardSubtitle[index]) {
            char whenSafe[48];
            tappyheroes::ascii::copyAscii(whenSafe, sizeof(whenSafe), timingLabel);
            lv_label_set_text(m_questCardSubtitle[index], whenSafe);
        }
        (void)points;
        (void)completed;
    }

    void setNextQuestPulse(bool enabled) {
        if (!enabled) {
            stopNextQuestPulse();
            return;
        }
        if (!m_questCards[0] || lv_obj_has_flag(m_questCards[0], LV_OBJ_FLAG_HIDDEN)) {
            stopNextQuestPulse();
            return;
        }
        if (m_nextQuestPulseTimer) return;
        m_nextQuestPulseOn = true;
        applyNextQuestPulseStyle(true);
        m_nextQuestPulseTimer = lv_timer_create(nextQuestPulseCallback, 1000, this);
    }

    void stopNextQuestPulse() {
        if (m_nextQuestPulseTimer) {
            lv_timer_del(m_nextQuestPulseTimer);
            m_nextQuestPulseTimer = nullptr;
        }
        m_nextQuestPulseOn = false;
        applyNextQuestPulseStyle(false);
    }

    void updateHeroLabels(const domain::HeroProfile& hero, const domain::HeroDefinition* heroDef) {
        (void)heroDef;
        if (m_heroNameLabel) {
            char nameSafe[40];
            tappyheroes::ascii::copyAscii(nameSafe, sizeof(nameSafe), hero.name);
            lv_label_set_text(m_heroNameLabel, nameSafe);
        }
    }

    void setFooterText(const char* text) {
        if (m_footerLabel && text) lv_label_set_text(m_footerLabel, text);
    }

    void setFooterSetupHint(const char* pairingCodeOrUrl) {
        if (m_footerLabel && pairingCodeOrUrl) {
            char buf[64];
            std::snprintf(buf, sizeof(buf), "Setup: %s", pairingCodeOrUrl);
            lv_label_set_text(m_footerLabel, buf);
        }
    }

    void setBossHud(bool active, const char* name, uint32_t hp, uint32_t /*hpMax*/, bool combo,
                    const char* episodeTitle = nullptr, bool defeated = false) {
        if (!m_footerLabel || !active || !name || name[0] == '\0') return;
        (void)episodeTitle;
        (void)combo;
        if (defeated || hp == 0) {
            lv_label_set_text(m_footerLabel, "Banished! Tap Quest Band!");
        } else {
            lv_label_set_text(m_footerLabel, "Team! Tap Quest Band!");
        }
    }

private:
    void createQuestCard(uint8_t index, int x, int y) {
        lv_obj_t* btn = lv_obj_create(m_screen);
        lv_obj_set_size(btn, 308, 64);
        lv_obj_set_pos(btn, x, y);
        lv_obj_set_style_pad_all(btn, 6, 0);
        lv_obj_clear_flag(btn, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(btn, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_set_user_data(btn, reinterpret_cast<void*>(static_cast<uintptr_t>(index)));
        lv_obj_add_event_cb(btn, onQuestCardClicked, LV_EVENT_CLICKED, m_host);

        lv_obj_t* well = lv_obj_create(btn);
        lv_obj_set_size(well, 46, 46);
        lv_obj_align(well, LV_ALIGN_LEFT_MID, 4, 0);
        lv_obj_set_style_radius(well, 14, 0);
        lv_obj_set_style_border_width(well, 0, 0);
        lv_obj_set_style_pad_all(well, 0, 0);
        lv_obj_clear_flag(well, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* qIc = lv_img_create(well);
        lv_img_set_src(qIc, &img_quest_star);
        lv_img_set_zoom(qIc, 220);
        lv_obj_center(qIc);

        lv_obj_t* lblTitle = lv_label_create(btn);
        lv_label_set_text(lblTitle, "");
        lv_obj_set_style_text_font(lblTitle, &lv_font_montserrat_16, 0);
        lv_obj_set_width(lblTitle, 180);
        lv_label_set_long_mode(lblTitle, LV_LABEL_LONG_DOT);
        lv_obj_align(lblTitle, LV_ALIGN_TOP_LEFT, 58, 6);

        lv_obj_t* lblSub = lv_label_create(btn);
        lv_label_set_text(lblSub, "");
        lv_obj_set_style_text_font(lblSub, &lv_font_montserrat_12, 0);
        lv_obj_set_width(lblSub, 180);
        lv_label_set_long_mode(lblSub, LV_LABEL_LONG_DOT);
        lv_obj_align(lblSub, LV_ALIGN_BOTTOM_LEFT, 58, -6);

        lv_obj_t* voicePill = lv_obj_create(btn);
        lv_obj_set_size(voicePill, 34, 30);
        lv_obj_align(voicePill, LV_ALIGN_RIGHT_MID, -4, 0);
        lv_obj_set_style_pad_all(voicePill, 0, 0);
        lv_obj_clear_flag(voicePill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        lv_obj_t* spk = lv_img_create(voicePill);
        lv_img_set_src(spk, &img_icon_speaker);
        lv_obj_center(spk);

        if (index < 3) {
            m_questCards[index] = btn;
            m_questIconWell[index] = well;
            m_questIcon[index] = qIc;
            m_questCardTitle[index] = lblTitle;
            m_questCardSubtitle[index] = lblSub;
            m_questVoicePill[index] = voicePill;
        }
    }

    void applyNextQuestPulseStyle(bool highlight) {
        if (!m_questCards[0]) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        if (highlight) {
            lv_obj_set_style_border_color(m_questCards[0], kid::c(p.gold), 0);
            lv_obj_set_style_border_opa(m_questCards[0],
                                        m_nextQuestPulseOn ? LV_OPA_COVER : LV_OPA_50, 0);
            lv_obj_set_style_border_width(m_questCards[0], 3, 0);
        } else {
            lv_obj_set_style_border_color(m_questCards[0], kid::c(p.cardBorder), 0);
            lv_obj_set_style_border_opa(m_questCards[0], LV_OPA_COVER, 0);
            lv_obj_set_style_border_width(m_questCards[0], 2, 0);
        }
    }

    static void nextQuestPulseCallback(lv_timer_t* timer) {
        auto* self = static_cast<DashboardScene*>(timer->user_data);
        if (!self || !self->m_questCards[0] ||
            lv_obj_has_flag(self->m_questCards[0], LV_OBJ_FLAG_HIDDEN)) {
            return;
        }
        self->m_nextQuestPulseOn = !self->m_nextQuestPulseOn;
        self->applyNextQuestPulseStyle(true);
    }

    static void onQuestCardClicked(lv_event_t* e) {
        static uint32_t lastTapMs = 0;
        const uint32_t now = millis();
        if (now - lastTapMs < 350) return;
        lastTapMs = now;

        auto* host = static_cast<ISceneHost*>(lv_event_get_user_data(e));
        lv_obj_t* target = static_cast<lv_obj_t*>(lv_event_get_target(e));
        if (!host || !target) return;
        const uintptr_t raw = reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target));
        if (raw > 2) return;
        host->onQuestCardTapped(static_cast<uint8_t>(raw));
    }

    static void onBackToStandby(lv_event_t* e) {
        static uint32_t lastNavTime = 0;
        const uint32_t now = millis();
        if (now - lastNavTime < 350) return;
        lastNavTime = now;

        auto* host = static_cast<ISceneHost*>(lv_event_get_user_data(e));
        if (!host) return;
        host->notifyActivity();
        if (host->audioEngine()) host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        host->requestTransitionToStandby();
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    kid::SkyBackdrop m_sky{};
    lv_obj_t* m_screen = nullptr;
    lv_obj_t* m_btnBack = nullptr;
    lv_obj_t* m_titlePill = nullptr;
    lv_obj_t* m_heroNameLabel = nullptr;
    lv_obj_t* m_coinLabel = nullptr;
    lv_obj_t* m_avatarCard = nullptr;
    lv_obj_t* m_avatarCircle = nullptr;
    lv_obj_t* m_nestLabel = nullptr;
    lv_obj_t* m_tipText = nullptr;
    lv_obj_t* m_footerPill = nullptr;
    lv_obj_t* m_footerLabel = nullptr;
    lv_obj_t* m_questCards[3]{};
    lv_obj_t* m_questIconWell[3]{};
    lv_obj_t* m_questIcon[3]{};
    lv_obj_t* m_questCardTitle[3]{};
    lv_obj_t* m_questCardSubtitle[3]{};
    lv_obj_t* m_questVoicePill[3]{};
    lv_timer_t* m_nextQuestPulseTimer = nullptr;
    bool m_nextQuestPulseOn = false;
};

} // namespace tappyheroes::adapters::scenes
