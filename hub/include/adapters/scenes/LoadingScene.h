// =============================================================================
// Tappy Heroes — Household board (Idle / Loading)
// Soft Clay Toy Day & Night home: compact top pills, adaptive 1–4 kid bento
// quest stage with auto-matched activity icons, and NFC Quest Band dock.
// NFC-only finish — glass taps never open Nest / never complete quests.
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "assets/hub_icons.h"
#include "hal/IDisplayEngine.h"
#include "board/AsciiText.h"
#include "domain/ChildProfile.h"
#include "domain/QuestInfo.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters::scenes {

class LoadingScene {
public:
    static constexpr uint8_t kMaxKidRows = 4;

    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();
        const kid::ThemePalette& p = kid::palette(mode);

        m_screen = lv_obj_create(NULL);
        lv_obj_clear_flag(m_screen, LV_OBJ_FLAG_SCROLLABLE);

        // 1. Procedural Day/Night sky & meadow backdrop
        m_sky.create(m_screen);

        // 2. Top-Left Parent Presence Pill (136x40)
        m_pairStatusCont = lv_obj_create(m_screen);
        lv_obj_set_size(m_pairStatusCont, 136, 40);
        lv_obj_align(m_pairStatusCont, LV_ALIGN_TOP_LEFT, 12, 8);
        lv_obj_set_style_pad_all(m_pairStatusCont, 0, 0);
        lv_obj_set_ext_click_area(m_pairStatusCont, 6);
        lv_obj_clear_flag(m_pairStatusCont, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_pairStatusCont, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_pairStatusCont, onPairStatusTapped, LV_EVENT_CLICKED, this);
        lv_obj_add_event_cb(m_pairStatusCont, onPairStatusPressed, LV_EVENT_PRESSED, this);
        lv_obj_add_event_cb(m_pairStatusCont, onPairStatusPressing, LV_EVENT_PRESSING, this);
        lv_obj_add_event_cb(m_pairStatusCont, onPairStatusReleased, LV_EVENT_RELEASED, this);

        m_pairIcon = lv_img_create(m_pairStatusCont);
        lv_img_set_src(m_pairIcon, &img_icon_unpaired);
        lv_obj_align(m_pairIcon, LV_ALIGN_LEFT_MID, 8, 0);
        lv_obj_clear_flag(m_pairIcon, LV_OBJ_FLAG_CLICKABLE);

        m_pairLabel = lv_label_create(m_pairStatusCont);
        lv_label_set_text(m_pairLabel, "Pair");
        lv_obj_set_style_text_font(m_pairLabel, &lv_font_montserrat_12, 0);
        lv_obj_set_width(m_pairLabel, 90);
        lv_label_set_long_mode(m_pairLabel, LV_LABEL_LONG_DOT);
        lv_obj_align(m_pairLabel, LV_ALIGN_LEFT_MID, 36, 0);
        lv_obj_clear_flag(m_pairLabel, LV_OBJ_FLAG_CLICKABLE);

        // 3. Top-Center Clock Pill (152x44) — long-press arms Forget phone
        m_clockCont = lv_obj_create(m_screen);
        lv_obj_set_size(m_clockCont, 152, 44);
        lv_obj_align(m_clockCont, LV_ALIGN_TOP_MID, 0, 6);
        lv_obj_set_style_pad_all(m_clockCont, 0, 0);
        lv_obj_clear_flag(m_clockCont, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_flag(m_clockCont, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_clockCont, onClockLongPress, LV_EVENT_LONG_PRESSED, this);

        m_clockIcon = lv_img_create(m_clockCont);
        lv_img_set_src(m_clockIcon, mode == kid::ThemeMode::Night ? &img_icon_moon : &img_icon_sun);
        lv_img_set_zoom(m_clockIcon, 192); // 32px -> 24px
        lv_img_set_antialias(m_clockIcon, true);
        lv_obj_align(m_clockIcon, LV_ALIGN_LEFT_MID, 14, 0);
        lv_obj_clear_flag(m_clockIcon, LV_OBJ_FLAG_CLICKABLE);

        m_clockLabel = lv_label_create(m_clockCont);
        lv_label_set_text(m_clockLabel, "--:--");
        lv_obj_set_style_text_font(m_clockLabel, &lv_font_montserrat_24, 0);
        lv_obj_align(m_clockLabel, LV_ALIGN_LEFT_MID, 50, 0);
        lv_obj_clear_flag(m_clockLabel, LV_OBJ_FLAG_CLICKABLE);

        // 4. Top-Right Day/Night Theme Toggle Pill (44x44)
        m_themeBtn = lv_obj_create(m_screen);
        lv_obj_set_size(m_themeBtn, 44, 44);
        lv_obj_align(m_themeBtn, LV_ALIGN_TOP_RIGHT, -12, 6);
        lv_obj_set_style_pad_all(m_themeBtn, 0, 0);
        lv_obj_set_ext_click_area(m_themeBtn, 8);
        lv_obj_add_flag(m_themeBtn, LV_OBJ_FLAG_OVERFLOW_VISIBLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_clear_flag(m_themeBtn, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_add_event_cb(m_themeBtn, onThemeToggleTapped, LV_EVENT_CLICKED, this);

        m_themeIcon = lv_img_create(m_themeBtn);
        lv_img_set_src(m_themeIcon, mode == kid::ThemeMode::Night ? &img_icon_moon : &img_icon_sun);
        lv_img_set_pivot(m_themeIcon, 16, 16);
        lv_img_set_antialias(m_themeIcon, true);
        lv_obj_center(m_themeIcon);
        lv_obj_clear_flag(m_themeIcon, LV_OBJ_FLAG_CLICKABLE);

        // 5. Kid Quest Stage (456x204, explicit adaptive positioning)
        m_listCont = lv_obj_create(m_screen);
        lv_obj_set_size(m_listCont, 456, 204);
        lv_obj_align(m_listCont, LV_ALIGN_TOP_MID, 0, 58);
        lv_obj_set_style_bg_opa(m_listCont, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(m_listCont, 0, 0);
        lv_obj_set_style_pad_all(m_listCont, 0, 0);
        lv_obj_add_flag(m_listCont, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_listCont, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        for (uint8_t i = 0; i < kMaxKidRows; ++i) {
            KidRow& r = m_rows[i];
            r.card = lv_obj_create(m_listCont);
            lv_obj_set_size(r.card, 444, 94);
            lv_obj_set_style_pad_all(r.card, 0, 0);
            lv_obj_clear_flag(r.card, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
            lv_obj_add_flag(r.card, LV_OBJ_FLAG_HIDDEN);

            // Soft pastel medallion holding AI pet plate OR cute activity icon
            r.avatarHost = lv_obj_create(r.card);
            lv_obj_set_size(r.avatarHost, 64, 64);
            lv_obj_set_style_border_width(r.avatarHost, 2, 0);
            lv_obj_set_style_pad_all(r.avatarHost, 0, 0);
            lv_obj_set_style_clip_corner(r.avatarHost, true, 0);
            lv_obj_set_style_radius(r.avatarHost, 20, 0);
            lv_obj_clear_flag(r.avatarHost, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

            r.avatar = lv_img_create(r.avatarHost);
            lv_img_set_antialias(r.avatar, true);
            lv_obj_center(r.avatar);
            lv_obj_clear_flag(r.avatar, LV_OBJ_FLAG_CLICKABLE);
            lv_obj_add_flag(r.avatar, LV_OBJ_FLAG_HIDDEN);

            // Activity icon (inside medallion when no pet plate, or badge beside quest)
            r.questIcon = lv_img_create(r.card);
            lv_img_set_src(r.questIcon, &img_quest_star);
            lv_img_set_antialias(r.questIcon, true);
            lv_obj_clear_flag(r.questIcon, LV_OBJ_FLAG_CLICKABLE);

            // Kid name + quest title
            r.nameLabel = lv_label_create(r.card);
            lv_obj_set_style_text_font(r.nameLabel, &lv_font_montserrat_20, 0);
            lv_label_set_long_mode(r.nameLabel, LV_LABEL_LONG_DOT);
            lv_obj_clear_flag(r.nameLabel, LV_OBJ_FLAG_CLICKABLE);

            r.questLabel = lv_label_create(r.card);
            lv_obj_set_style_text_font(r.questLabel, &lv_font_montserrat_16, 0);
            lv_label_set_long_mode(r.questLabel, LV_LABEL_LONG_DOT);
            lv_obj_clear_flag(r.questLabel, LV_OBJ_FLAG_CLICKABLE);

            // Cute paw hint (roomy cards)
            r.pawIcon = lv_img_create(r.card);
            lv_img_set_src(r.pawIcon, &img_icon_paw);
            lv_img_set_zoom(r.pawIcon, 160);
            lv_obj_clear_flag(r.pawIcon, LV_OBJ_FLAG_CLICKABLE);

            // Semantic Time Pill
            r.whenPill = lv_obj_create(r.card);
            lv_obj_set_size(r.whenPill, LV_SIZE_CONTENT, 30);
            lv_obj_set_style_pad_hor(r.whenPill, 10, 0);
            lv_obj_set_style_pad_ver(r.whenPill, 3, 0);
            lv_obj_set_flex_flow(r.whenPill, LV_FLEX_FLOW_ROW);
            lv_obj_set_flex_align(r.whenPill, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                                  LV_FLEX_ALIGN_CENTER);
            lv_obj_set_style_pad_column(r.whenPill, 5, 0);
            lv_obj_clear_flag(r.whenPill, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

            r.whenIcon = lv_img_create(r.whenPill);
            lv_img_set_src(r.whenIcon, &img_icon_clock);
            lv_img_set_zoom(r.whenIcon, 192); // 24px -> 18px
            lv_obj_clear_flag(r.whenIcon, LV_OBJ_FLAG_CLICKABLE);

            r.whenLabel = lv_label_create(r.whenPill);
            lv_label_set_text(r.whenLabel, "Soon");
            lv_obj_set_style_text_font(r.whenLabel, &lv_font_montserrat_14, 0);
            lv_obj_clear_flag(r.whenLabel, LV_OBJ_FLAG_CLICKABLE);

            // Full-card hit zone → Pet Collection (keeps finger roll from dropping click)
            r.nameHit = lv_obj_create(r.card);
            lv_obj_set_size(r.nameHit, 444, 94);
            lv_obj_align(r.nameHit, LV_ALIGN_TOP_LEFT, 0, 0);
            lv_obj_set_style_bg_opa(r.nameHit, LV_OPA_TRANSP, 0);
            lv_obj_set_style_border_width(r.nameHit, 0, 0);
            lv_obj_set_style_pad_all(r.nameHit, 0, 0);
            lv_obj_set_ext_click_area(r.nameHit, 4);
            lv_obj_clear_flag(r.nameHit, LV_OBJ_FLAG_SCROLLABLE);
            lv_obj_add_flag(r.nameHit, LV_OBJ_FLAG_CLICKABLE);
            lv_obj_set_user_data(r.nameHit, reinterpret_cast<void*>(static_cast<uintptr_t>(i)));
            lv_obj_add_event_cb(r.nameHit, onNameTapped, LV_EVENT_CLICKED, this);
            lv_obj_add_flag(r.nameHit, LV_OBJ_FLAG_HIDDEN);
        }

        // Empty-board plush clay card
        m_emptyCard = lv_obj_create(m_listCont);
        lv_obj_set_size(m_emptyCard, 276, 118);
        lv_obj_align(m_emptyCard, LV_ALIGN_CENTER, 0, 0);
        lv_obj_set_style_pad_all(m_emptyCard, 0, 0);
        lv_obj_clear_flag(m_emptyCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_emptyIcon = lv_img_create(m_emptyCard);
        lv_img_set_src(m_emptyIcon, &img_quest_star);
        lv_img_set_antialias(m_emptyIcon, true);
        lv_obj_align(m_emptyIcon, LV_ALIGN_TOP_MID, 0, 14);
        lv_obj_clear_flag(m_emptyIcon, LV_OBJ_FLAG_CLICKABLE);

        m_emptyLabel = lv_label_create(m_emptyCard);
        lv_label_set_text(m_emptyLabel, "All clear!");
        lv_obj_set_style_text_font(m_emptyLabel, &lv_font_montserrat_20, 0);
        lv_obj_align(m_emptyLabel, LV_ALIGN_TOP_MID, 0, 56);
        lv_obj_clear_flag(m_emptyLabel, LV_OBJ_FLAG_CLICKABLE);

        m_emptySubLabel = lv_label_create(m_emptyCard);
        lv_label_set_text(m_emptySubLabel, "Add quests in app");
        lv_obj_set_style_text_font(m_emptySubLabel, &lv_font_montserrat_12, 0);
        lv_obj_align(m_emptySubLabel, LV_ALIGN_BOTTOM_MID, 0, -14);
        lv_obj_clear_flag(m_emptySubLabel, LV_OBJ_FLAG_CLICKABLE);

        // 6. Bottom NFC Action Dock
        m_promptCont = lv_obj_create(m_screen);
        lv_obj_set_size(m_promptCont, LV_SIZE_CONTENT, 38);
        lv_obj_align(m_promptCont, LV_ALIGN_BOTTOM_MID, 0, -8);
        lv_obj_set_style_pad_hor(m_promptCont, 16, 0);
        lv_obj_set_style_pad_ver(m_promptCont, 4, 0);
        lv_obj_set_flex_flow(m_promptCont, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_promptCont, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_promptCont, 8, 0);
        lv_obj_add_flag(m_promptCont, LV_OBJ_FLAG_OVERFLOW_VISIBLE);
        lv_obj_clear_flag(m_promptCont, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_promptIcon = lv_img_create(m_promptCont);
        lv_img_set_src(m_promptIcon, &img_icon_nfc_band);
        lv_img_set_zoom(m_promptIcon, 192); // 32px -> 24px
        lv_img_set_antialias(m_promptIcon, true);
        lv_obj_clear_flag(m_promptIcon, LV_OBJ_FLAG_CLICKABLE);

        m_promptLabel = lv_label_create(m_promptCont);
        lv_label_set_text(m_promptLabel, "Tap Quest Band");
        lv_obj_set_style_text_font(m_promptLabel, &lv_font_montserrat_14, 0);
        lv_obj_clear_flag(m_promptLabel, LV_OBJ_FLAG_CLICKABLE);

        // Glass tap only wakes backlight / resets inactivity — never opens Nest.
        lv_obj_add_flag(m_screen, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_screen, onTapped, LV_EVENT_CLICKED, host);

        applyTheme(mode);
        (void)p;
        ensureClockTimer();
    }

    lv_obj_t* screen() const { return m_screen; }
    bool isActive() const { return m_screen && (lv_scr_act() == m_screen); }

    void setAmbientActive(bool active) {
        m_sky.setAmbientActive(active);
        if (active == m_ambientActive) return;
        m_ambientActive = active;
        if (active) {
            refreshAmbientAnimations();
        } else {
            stopAllAmbientAnimations();
        }
    }

    void applyTheme(kid::ThemeMode mode) {
        const bool modeChanged = (mode != m_themeMode);
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        m_sky.applyTheme(p, isNight);

        if (m_pairStatusCont) kid::applyClayButton(m_pairStatusCont, p, 20);
        if (m_clockCont) kid::applyClayCard(m_clockCont, p, 22);
        if (m_clockIcon) {
            lv_img_set_src(m_clockIcon, isNight ? &img_icon_moon : &img_icon_sun);
        }
        if (m_clockLabel) lv_obj_set_style_text_color(m_clockLabel, kid::c(p.clockInk), 0);

        if (m_themeBtn) kid::applyClayButton(m_themeBtn, p, 22);
        if (m_themeIcon) {
            lv_img_set_src(m_themeIcon, isNight ? &img_icon_moon : &img_icon_sun);
        }

        if (m_emptyCard) kid::applyClayCard(m_emptyCard, p, 24);
        if (m_emptyIcon) {
            lv_img_set_src(m_emptyIcon, isNight ? &img_icon_moon : &img_quest_star);
        }
        if (m_emptyLabel) lv_obj_set_style_text_color(m_emptyLabel, kid::c(p.ink), 0);
        if (m_emptySubLabel) lv_obj_set_style_text_color(m_emptySubLabel, kid::c(p.quiet), 0);

        if (m_promptCont) kid::applyClayCard(m_promptCont, p, 19);
        if (m_promptLabel) lv_obj_set_style_text_color(m_promptLabel, kid::c(p.ink), 0);

        for (uint8_t i = 0; i < kMaxKidRows; ++i) {
            KidRow& r = m_rows[i];
            if (!r.card) continue;
            kid::applyClayCard(r.card, p, m_rowCount >= 3 ? 20 : 24);
            if (r.avatarHost) {
                lv_obj_set_style_bg_color(r.avatarHost, kid::c(p.softWell), 0);
                lv_obj_set_style_border_color(r.avatarHost, kid::c(p.cardBorder), 0);
            }
            if (r.nameLabel) lv_obj_set_style_text_color(r.nameLabel, kid::c(p.ink), 0);
            if (r.questLabel) lv_obj_set_style_text_color(r.questLabel, kid::c(p.quiet), 0);
            styleRowDueChrome(i, p);
        }

        refreshPairStatusBadge();
        refreshClockLabel();
        refreshWhenLabels();

        if (modeChanged && m_ambientActive) {
            if (m_themeIcon) {
                kid::anim::popSpin(m_themeIcon, isNight ? -280 : 280, 148, 256, 360);
            }
            if (m_clockIcon) {
                kid::anim::popSpin(m_clockIcon, 0, 128, 192, 260);
            }
        }
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void setStatusText(const char* statusText) {
        if (!m_promptLabel || !statusText) return;
        char safe[64];
        tappyheroes::ascii::copyAscii(safe, sizeof(safe), statusText);
        if (m_lastStatus[0] != '\0' && std::strcmp(m_lastStatus, safe) == 0) return;
        std::strncpy(m_lastStatus, safe, sizeof(m_lastStatus) - 1);
        m_lastStatus[sizeof(m_lastStatus) - 1] = '\0';

        // Keep default status short & icon-paired
        if (std::strcmp(safe, "Tap Quest Band to finish!") == 0) {
            lv_label_set_text(m_promptLabel, "Tap Quest Band");
        } else {
            lv_label_set_text(m_promptLabel, safe);
        }
    }

    void setPairingState(bool paired, const char* phoneName) {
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
        refreshPairStatusBadge();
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
        refreshPairStatusBadge();
    }

    void setClock(uint32_t utcEpoch, int16_t tzOffsetMinutes) {
        m_boundAtEpoch = utcEpoch;
        m_boundAtMs = millis();
        m_tzOffsetMinutes = tzOffsetMinutes;
        refreshClockLabel();
        ensureClockTimer();
    }

    void setTimingUtc(uint32_t utcEpoch) {
        m_timingBoundAtEpoch = utcEpoch;
        m_timingBoundAtMs = millis();
        refreshWhenLabels();
        ensureClockTimer();
    }

    void clearKidRows() {
        for (uint8_t i = 0; i < kMaxKidRows; ++i) {
            if (m_rows[i].card) lv_obj_add_flag(m_rows[i].card, LV_OBJ_FLAG_HIDDEN);
            if (m_rows[i].nameHit) lv_obj_add_flag(m_rows[i].nameHit, LV_OBJ_FLAG_HIDDEN);
            m_rows[i].dueNow = false;
            m_rows[i].hasTiming = false;
            m_rows[i].hasAvatar = false;
            m_rows[i].questStartEpoch = 0;
            m_rows[i].questTitle[0] = '\0';
        }
        m_rowCount = 0;
        if (m_emptyCard) lv_obj_clear_flag(m_emptyCard, LV_OBJ_FLAG_HIDDEN);
        if (m_promptCont) lv_obj_add_flag(m_promptCont, LV_OBJ_FLAG_HIDDEN);
        stopDuePulse();
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void bindKidRow(uint8_t index, const char* kidName, const char* questName,
                    const char* whenLabel, bool dueNow, const void* avatarImg = nullptr,
                    const char* childId = nullptr, uint32_t questStartEpoch = 0) {
        if (index >= kMaxKidRows || !m_rows[index].card) return;
        if (!questName || !questName[0]) return;

        KidRow& r = m_rows[index];
        r.childId[0] = '\0';
        if (childId && childId[0]) {
            std::strncpy(r.childId, childId, sizeof(r.childId) - 1);
            r.childId[sizeof(r.childId) - 1] = '\0';
        }

        char nameSafe[32];
        char questSafe[40];
        tappyheroes::ascii::copyAscii(nameSafe, sizeof(nameSafe), kidName ? kidName : "Hero");
        tappyheroes::ascii::copyAscii(questSafe, sizeof(questSafe), questName);
        std::strncpy(r.questTitle, questSafe, sizeof(r.questTitle) - 1);
        r.questTitle[sizeof(r.questTitle) - 1] = '\0';

        lv_label_set_text(r.nameLabel, nameSafe);
        lv_label_set_text(r.questLabel, questSafe);

        if (r.questIcon) {
            lv_img_set_src(r.questIcon, tappyheroes::assets::questIconForTitle(questSafe));
        }

        r.hasAvatar = (avatarImg != nullptr);
        if (r.avatar) {
            if (avatarImg) {
                lv_img_set_src(r.avatar, avatarImg);
                lv_obj_clear_flag(r.avatar, LV_OBJ_FLAG_HIDDEN);
            } else {
                lv_obj_add_flag(r.avatar, LV_OBJ_FLAG_HIDDEN);
            }
        }

        r.questStartEpoch = questStartEpoch;
        r.hasTiming = (questStartEpoch != 0) || (whenLabel && whenLabel[0] != '\0');
        if (questStartEpoch != 0 && m_timingBoundAtEpoch != 0) {
            applyWhenLabel(index, false);
        } else {
            applyWhenLabelText(index, whenLabel, dueNow);
        }

        if (r.nameHit) {
            if (r.childId[0]) {
                lv_obj_clear_flag(r.nameHit, LV_OBJ_FLAG_HIDDEN);
                lv_obj_add_flag(r.nameHit, LV_OBJ_FLAG_CLICKABLE);
            } else {
                lv_obj_add_flag(r.nameHit, LV_OBJ_FLAG_HIDDEN);
                lv_obj_clear_flag(r.nameHit, LV_OBJ_FLAG_CLICKABLE);
            }
        }

        lv_obj_clear_flag(r.card, LV_OBJ_FLAG_HIDDEN);
        if (index + 1 > m_rowCount) m_rowCount = static_cast<uint8_t>(index + 1);
        if (m_emptyCard) lv_obj_add_flag(m_emptyCard, LV_OBJ_FLAG_HIDDEN);
        if (m_promptCont) lv_obj_clear_flag(m_promptCont, LV_OBJ_FLAG_HIDDEN);
        relayoutKidTiles();
        ensureDuePulse();
        if (m_ambientActive) refreshAmbientAnimations();
    }

    void load() {
        const bool entering = (m_screen && lv_scr_act() != m_screen);
        if (entering) {
            lv_scr_load(m_screen);
        }
        applyTheme(m_host ? m_host->currentTheme() : m_themeMode);
        ensureClockTimer();
        ensureDuePulse();
        if (entering) {
            if (m_rowCount == 0 && m_emptyCard) {
                kid::anim::springInY(m_emptyCard, 14, 240, 0);
            } else {
                for (uint8_t i = 0; i < m_rowCount && i < kMaxKidRows; ++i) {
                    if (m_rows[i].card && !lv_obj_has_flag(m_rows[i].card, LV_OBJ_FLAG_HIDDEN)) {
                        kid::anim::springInY(m_rows[i].card, 14, 240, static_cast<uint32_t>(i) * 45u);
                    }
                }
            }
        }
    }

    void refreshWhenLabels() {
        if (m_timingBoundAtEpoch == 0) return;
        bool anyDueChanged = false;
        for (uint8_t i = 0; i < m_rowCount; ++i) {
            if (!m_rows[i].hasTiming || m_rows[i].questStartEpoch == 0) continue;
            const bool wasDue = m_rows[i].dueNow;
            applyWhenLabel(i, false);
            if (m_rows[i].dueNow != wasDue) anyDueChanged = true;
        }
        if (anyDueChanged) ensureDuePulse();
    }

private:
    struct KidRow {
        lv_obj_t* card = nullptr;
        lv_obj_t* avatarHost = nullptr;
        lv_obj_t* avatar = nullptr;
        lv_obj_t* questIcon = nullptr;
        lv_obj_t* nameLabel = nullptr;
        lv_obj_t* nameHit = nullptr;
        lv_obj_t* questLabel = nullptr;
        lv_obj_t* pawIcon = nullptr;
        lv_obj_t* whenPill = nullptr;
        lv_obj_t* whenIcon = nullptr;
        lv_obj_t* whenLabel = nullptr;
        char childId[domain::kMaxChildIdLen]{};
        char questTitle[40]{};
        uint32_t questStartEpoch = 0;
        bool hasTiming = false;
        bool hasAvatar = false;
        bool dueNow = false;
    };

    void styleRowDueChrome(uint8_t index, const kid::ThemePalette& p) {
        if (index >= kMaxKidRows) return;
        KidRow& r = m_rows[index];
        if (!r.card || !r.whenPill || !r.whenLabel || !r.whenIcon) return;

        if (r.dueNow) {
            lv_obj_set_style_border_color(r.card, kid::c(p.gold), 0);
            lv_obj_set_style_border_width(r.card, 3, 0);
            kid::applySemanticPill(r.whenPill, p.goldPillBg, p.gold, 14);
            lv_obj_set_style_text_color(r.whenLabel, kid::c(p.goldPillInk), 0);
            lv_img_set_src(r.whenIcon, &img_icon_flame_ready);
        } else {
            lv_obj_set_style_border_color(r.card, kid::c(p.cardBorder), 0);
            lv_obj_set_style_border_width(r.card, 2, 0);
            lv_obj_set_style_border_opa(r.card, LV_OPA_COVER, 0);
            kid::applySemanticPill(r.whenPill, p.skyPillBg, p.sky, 14);
            lv_obj_set_style_text_color(r.whenLabel, kid::c(p.skyPillInk), 0);
            lv_img_set_src(r.whenIcon, &img_icon_clock);
        }
    }

    void relayoutKidTiles() {
        if (m_rowCount == 0) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);

        for (uint8_t i = 0; i < m_rowCount; ++i) {
            KidRow& r = m_rows[i];
            if (!r.card) continue;

            if (m_rowCount == 1) {
                // Single Spotlight Clay Card (444x136 centered vertically)
                kid::applyClayCard(r.card, p, 26);
                lv_obj_set_size(r.card, 444, 136);
                lv_obj_set_pos(r.card, 6, 32);

                if (r.avatarHost) {
                    lv_obj_set_size(r.avatarHost, 88, 88);
                    lv_obj_set_style_radius(r.avatarHost, 24, 0);
                    lv_obj_align(r.avatarHost, LV_ALIGN_LEFT_MID, 18, 0);
                }
                if (r.avatar) {
                    lv_img_set_zoom(r.avatar, 108);
                    lv_obj_center(r.avatar);
                }
                if (r.nameLabel) {
                    lv_obj_set_style_text_font(r.nameLabel, &lv_font_montserrat_24, 0);
                    lv_obj_set_width(r.nameLabel, 250);
                    lv_obj_align(r.nameLabel, LV_ALIGN_TOP_LEFT, 122, 24);
                }
                if (r.questIcon) {
                    if (r.hasAvatar) {
                        lv_img_set_zoom(r.questIcon, 200); // ~28px badge next to quest
                        lv_obj_align(r.questIcon, LV_ALIGN_TOP_LEFT, 120, 60);
                    } else {
                        lv_img_set_zoom(r.questIcon, 340); // ~48px inside medallion
                        lv_obj_align(r.questIcon, LV_ALIGN_LEFT_MID, 44, 0);
                        lv_obj_move_foreground(r.questIcon);
                    }
                    lv_obj_clear_flag(r.questIcon, LV_OBJ_FLAG_HIDDEN);
                }
                if (r.questLabel) {
                    lv_obj_set_style_text_font(r.questLabel, &lv_font_montserrat_16, 0);
                    lv_obj_set_width(r.questLabel, r.hasAvatar ? 190 : 210);
                    lv_obj_align(r.questLabel, LV_ALIGN_TOP_LEFT, r.hasAvatar ? 160 : 122, 69);
                }
                if (r.pawIcon) {
                    lv_obj_clear_flag(r.pawIcon, LV_OBJ_FLAG_HIDDEN);
                    lv_obj_align(r.pawIcon, LV_ALIGN_TOP_RIGHT, -14, 14);
                }
                if (r.whenPill) {
                    lv_obj_set_height(r.whenPill, 32);
                    lv_obj_align(r.whenPill, LV_ALIGN_BOTTOM_RIGHT, -16, -16);
                }
                if (r.nameHit) {
                    lv_obj_set_size(r.nameHit, 444, 136);
                    lv_obj_align(r.nameHit, LV_ALIGN_TOP_LEFT, 0, 0);
                    lv_obj_move_foreground(r.nameHit);
                }
            } else if (m_rowCount == 2) {
                // Two Stacked Plush Clay Cards (444x94)
                kid::applyClayCard(r.card, p, 22);
                lv_obj_set_size(r.card, 444, 94);
                lv_obj_set_pos(r.card, 6, 4 + static_cast<lv_coord_t>(i) * 104);

                if (r.avatarHost) {
                    lv_obj_set_size(r.avatarHost, 64, 64);
                    lv_obj_set_style_radius(r.avatarHost, 18, 0);
                    lv_obj_align(r.avatarHost, LV_ALIGN_LEFT_MID, 14, 0);
                }
                if (r.avatar) {
                    lv_img_set_zoom(r.avatar, 82);
                    lv_obj_center(r.avatar);
                }
                if (r.nameLabel) {
                    lv_obj_set_style_text_font(r.nameLabel, &lv_font_montserrat_20, 0);
                    lv_obj_set_width(r.nameLabel, 240);
                    lv_obj_align(r.nameLabel, LV_ALIGN_TOP_LEFT, 92, 16);
                }
                if (r.questIcon) {
                    if (r.hasAvatar) {
                        lv_img_set_zoom(r.questIcon, 172); // ~24px
                        lv_obj_align(r.questIcon, LV_ALIGN_TOP_LEFT, 88, 44);
                    } else {
                        lv_img_set_zoom(r.questIcon, 270); // ~38px inside 64x64 medallion
                        lv_obj_align(r.questIcon, LV_ALIGN_LEFT_MID, 28, 0);
                        lv_obj_move_foreground(r.questIcon);
                    }
                    lv_obj_clear_flag(r.questIcon, LV_OBJ_FLAG_HIDDEN);
                }
                if (r.questLabel) {
                    lv_obj_set_style_text_font(r.questLabel, &lv_font_montserrat_16, 0);
                    lv_obj_set_width(r.questLabel, r.hasAvatar ? 200 : 228);
                    lv_obj_align(r.questLabel, LV_ALIGN_TOP_LEFT, r.hasAvatar ? 124 : 92, 50);
                }
                if (r.pawIcon) {
                    lv_obj_clear_flag(r.pawIcon, LV_OBJ_FLAG_HIDDEN);
                    lv_obj_align(r.pawIcon, LV_ALIGN_TOP_RIGHT, -14, 12);
                }
                if (r.whenPill) {
                    lv_obj_set_height(r.whenPill, 30);
                    lv_obj_align(r.whenPill, LV_ALIGN_BOTTOM_RIGHT, -14, -12);
                }
                if (r.nameHit) {
                    lv_obj_set_size(r.nameHit, 444, 94);
                    lv_obj_align(r.nameHit, LV_ALIGN_TOP_LEFT, 0, 0);
                    lv_obj_move_foreground(r.nameHit);
                }
            } else {
                // 3 or 4 Kids — 2x2 Bento Clay Grid (222x94 each)
                const lv_coord_t col = static_cast<lv_coord_t>(i % 2);
                const lv_coord_t row = static_cast<lv_coord_t>(i / 2);
                kid::applyClayCard(r.card, p, 20);
                lv_obj_set_size(r.card, 222, 94);
                lv_obj_set_pos(r.card, col * 234, 4 + row * 104);

                if (r.avatarHost) {
                    lv_obj_set_size(r.avatarHost, 44, 44);
                    lv_obj_set_style_radius(r.avatarHost, 14, 0);
                    lv_obj_align(r.avatarHost, LV_ALIGN_TOP_LEFT, 10, 10);
                }
                if (r.avatar) {
                    lv_img_set_zoom(r.avatar, 58);
                    lv_obj_center(r.avatar);
                }
                if (r.nameLabel) {
                    lv_obj_set_style_text_font(r.nameLabel, &lv_font_montserrat_16, 0);
                    lv_obj_set_width(r.nameLabel, 82);
                    lv_obj_align(r.nameLabel, LV_ALIGN_TOP_LEFT, 62, 14);
                }
                if (r.pawIcon) {
                    lv_obj_add_flag(r.pawIcon, LV_OBJ_FLAG_HIDDEN);
                }
                if (r.whenPill) {
                    lv_obj_set_height(r.whenPill, 26);
                    lv_obj_align(r.whenPill, LV_ALIGN_TOP_RIGHT, -8, 10);
                }
                if (r.questIcon) {
                    if (r.hasAvatar) {
                        lv_img_set_zoom(r.questIcon, 160); // ~22px inline next to quest
                        lv_obj_align(r.questIcon, LV_ALIGN_BOTTOM_LEFT, 8, -4);
                    } else {
                        lv_img_set_zoom(r.questIcon, 210); // ~30px inside 44x44 medallion
                        lv_obj_align(r.questIcon, LV_ALIGN_TOP_LEFT, 14, 14);
                        lv_obj_move_foreground(r.questIcon);
                    }
                    lv_obj_clear_flag(r.questIcon, LV_OBJ_FLAG_HIDDEN);
                }
                if (r.questLabel) {
                    lv_obj_set_style_text_font(r.questLabel, &lv_font_montserrat_14, 0);
                    lv_obj_set_width(r.questLabel, r.hasAvatar ? 168 : 196);
                    lv_obj_align(r.questLabel, LV_ALIGN_BOTTOM_LEFT, r.hasAvatar ? 42 : 12, -12);
                }
                if (r.nameHit) {
                    lv_obj_set_size(r.nameHit, 222, 94);
                    lv_obj_align(r.nameHit, LV_ALIGN_TOP_LEFT, 0, 0);
                    lv_obj_move_foreground(r.nameHit);
                }
            }
            styleRowDueChrome(i, p);
        }
    }

    static void onTapped(lv_event_t* e) {
        static uint32_t lastNavTime = 0;
        const uint32_t now = millis();
        if (now - lastNavTime < 350) return;
        lastNavTime = now;
        auto* host = static_cast<ISceneHost*>(lv_event_get_user_data(e));
        if (!host) return;
        host->notifyActivity();
        TH_LOGLN("[UI] Household board tapped - use Quest Band NFC");
    }

    static void onThemeToggleTapped(lv_event_t* e) {
        static uint32_t lastTapMs = 0;
        const uint32_t now = millis();
        if (now - lastTapMs < 250) return;
        lastTapMs = now;
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        if (!self || !self->m_host) return;
        self->m_host->notifyActivity();
        if (self->m_host->audioEngine()) {
            self->m_host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        }
        self->m_host->onThemeToggleTapped();
    }

    static void onNameTapped(lv_event_t* e) {
        static uint32_t lastNavTime = 0;
        const uint32_t now = millis();
        if (now - lastNavTime < 250) return;
        lastNavTime = now;
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        lv_obj_t* target = static_cast<lv_obj_t*>(lv_event_get_target(e));
        if (!self || !self->m_host || !target) return;
        const uintptr_t raw = reinterpret_cast<uintptr_t>(lv_obj_get_user_data(target));
        if (raw >= kMaxKidRows) return;
        const char* childId = self->m_rows[raw].childId;
        if (!childId[0]) return;
        self->m_host->notifyActivity();
        if (self->m_host->audioEngine()) {
            self->m_host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        }
        TH_LOGF("[UI] Household name tapped → Collection child=%s\n", childId);
        self->m_host->onKidNameTapped(childId);
    }

    static void onClockLongPress(lv_event_t* e) {
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        if (!self || !self->m_host) return;
        self->m_host->notifyActivity();
        TH_LOGLN("[UI] Household clock long-press → Forget phone arm/confirm");
        self->m_host->onGrownUpForgetPhoneHold();
    }

    static void onPairStatusPressed(lv_event_t* e) {
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        if (!self) return;
        self->m_badgePressStartMs = millis();
        self->m_badgeHoldFired = false;
    }

    static void onPairStatusPressing(lv_event_t* e) {
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        if (!self || !self->m_host || self->m_badgeHoldFired || self->m_badgePressStartMs == 0) return;
        if (static_cast<uint32_t>(millis() - self->m_badgePressStartMs) >= 2800u) {
            self->m_badgeHoldFired = true;
            self->m_badgePressStartMs = 0;
            self->m_host->notifyActivity();
            if (self->m_host->audioEngine()) {
                self->m_host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
            }
            TH_LOGLN("[UI] Status badge 3s hold → Grown-up Menu");
            self->m_host->onOpenGrownUpMenu();
        }
    }

    static void onPairStatusReleased(lv_event_t* e) {
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        if (!self) return;
        self->m_badgePressStartMs = 0;
    }

    static void onPairStatusTapped(lv_event_t* e) {
        auto* self = static_cast<LoadingScene*>(lv_event_get_user_data(e));
        if (!self || !self->m_host) return;
        if (self->m_badgeHoldFired) {
            self->m_badgeHoldFired = false;
            return;
        }
        self->m_host->notifyActivity();
        if (self->m_host->audioEngine()) {
            self->m_host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        }
        if (!self->m_isPaired) {
            TH_LOGLN("[UI] Unpaired badge tapped → opening Pair QR");
            self->m_host->requestShowPairQr();
        } else {
            TH_LOGF("[UI] Paired badge tapped — phone=%s\n",
                    self->m_phoneName[0] ? self->m_phoneName : "(unknown)");
            char hint[64];
            if (self->m_parentsState.pairedCount >= 2 &&
                self->m_parentsState.seats[0].paired && self->m_parentsState.seats[1].paired) {
                std::snprintf(hint, sizeof(hint), "Parents: %s & %s",
                              self->seatDisplayName(0), self->seatDisplayName(1));
            } else if (self->m_phoneName[0] != '\0') {
                std::snprintf(hint, sizeof(hint), "Paired: %s (hold clock)", self->m_phoneName);
            } else {
                std::snprintf(hint, sizeof(hint), "Paired (hold clock to unpair)");
            }
            self->setStatusText(hint);
        }
    }

    const char* seatDisplayName(int seatIdx) const {
        if (seatIdx < 0 || seatIdx > 1) return "Parent";
        const auto& s = m_parentsState.seats[seatIdx];
        if (s.name[0] != '\0') return s.name;
        if (seatIdx == 0 && m_phoneName[0] != '\0') return m_phoneName;
        return seatIdx == 0 ? "Parent 1" : "Parent 2";
    }

    void refreshPairStatusBadge() {
        if (!m_pairStatusCont || !m_pairLabel || !m_pairIcon) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);

        uint8_t pairedCount = m_parentsState.pairedCount;
        if (pairedCount == 0 && m_isPaired) pairedCount = 1;

        int onlineCount = 0;
        int firstOnlineSeat = -1;
        int editingSeat = -1;
        for (int i = 0; i < 2; ++i) {
            if (!m_parentsState.seats[i].paired) continue;
            if (m_parentsState.seats[i].online) {
                if (firstOnlineSeat < 0) firstOnlineSeat = i;
                ++onlineCount;
            }
            if (m_parentsState.seats[i].editing && editingSeat < 0) {
                editingSeat = i;
            }
        }

        char summary[96]{};
        char pillText[48]{};
        if (pairedCount == 0) {
            lv_img_set_src(m_pairIcon, &img_icon_unpaired);
            lv_obj_set_style_border_color(m_pairStatusCont, kid::c(p.coral), 0);
            lv_obj_set_style_text_color(m_pairLabel, kid::c(p.coralPillInk), 0);
            std::snprintf(pillText, sizeof(pillText), "Pair");
            std::snprintf(summary, sizeof(summary), "unpaired");
        } else if (editingSeat >= 0) {
            const char* edName = seatDisplayName(editingSeat);
            lv_img_set_src(m_pairIcon, &img_icon_parent_edit);
            lv_obj_set_style_border_color(m_pairStatusCont, kid::c(p.gold), 0);
            lv_obj_set_style_text_color(m_pairLabel, kid::c(p.goldPillInk), 0);
            std::snprintf(pillText, sizeof(pillText), "%s", edName);
            if (onlineCount >= 2) {
                std::snprintf(summary, sizeof(summary), "2_online_editing:%s", edName);
            } else {
                std::snprintf(summary, sizeof(summary), "1_editing:%s", edName);
            }
        } else if (onlineCount >= 2) {
            const char* n0 = seatDisplayName(0);
            const char* n1 = seatDisplayName(1);
            lv_img_set_src(m_pairIcon, &img_icon_parent_on);
            lv_obj_set_style_border_color(m_pairStatusCont, kid::c(p.mint), 0);
            lv_obj_set_style_text_color(m_pairLabel, kid::c(p.mintPillInk), 0);
            std::snprintf(pillText, sizeof(pillText), "%s & %s", n0, n1);
            std::snprintf(summary, sizeof(summary), "2_online:%s+%s", n0, n1);
        } else if (onlineCount == 1) {
            const char* onName = seatDisplayName(firstOnlineSeat);
            lv_img_set_src(m_pairIcon, &img_icon_parent_on);
            lv_obj_set_style_border_color(m_pairStatusCont, kid::c(p.mint), 0);
            lv_obj_set_style_text_color(m_pairLabel, kid::c(p.mintPillInk), 0);
            std::snprintf(pillText, sizeof(pillText), "%s", onName);
            std::snprintf(summary, sizeof(summary), "1_online:%s", onName);
        } else {
            lv_img_set_src(m_pairIcon, &img_icon_parent_off);
            lv_obj_set_style_border_color(m_pairStatusCont, kid::c(p.cardBorder), 0);
            lv_obj_set_style_text_color(m_pairLabel, kid::c(p.quiet), 0);
            if (pairedCount >= 2) {
                std::snprintf(pillText, sizeof(pillText), "%s & %s",
                              seatDisplayName(0), seatDisplayName(1));
                std::snprintf(summary, sizeof(summary), "paired_offline_2:%s+%s",
                              seatDisplayName(0), seatDisplayName(1));
            } else {
                const char* pName = m_parentsState.seats[0].paired
                                        ? seatDisplayName(0)
                                        : (m_parentsState.seats[1].paired ? seatDisplayName(1)
                                           : (m_phoneName[0] ? m_phoneName : "Paired"));
                std::snprintf(pillText, sizeof(pillText), "%s", pName);
                std::snprintf(summary, sizeof(summary), "paired_offline_1:%s", pName);
            }
        }
        lv_label_set_text(m_pairLabel, pillText);
        m_parentEditingActive = (pairedCount > 0 && editingSeat >= 0);
        if (m_pairStatusCont) {
            if (m_ambientActive && m_parentEditingActive) {
                kid::anim::pulseBorderOpa(m_pairStatusCont, LV_OPA_40, LV_OPA_COVER, 700);
            } else {
                kid::anim::stopPulseBorderOpa(m_pairStatusCont, LV_OPA_COVER);
            }
        }

        if (std::strcmp(m_lastBadgeLog, summary) != 0) {
            std::snprintf(m_lastBadgeLog, sizeof(m_lastBadgeLog), "%s", summary);
            TH_LOGF("[Display] Top-left parent badge: %s\n", summary);
        }
    }

    static void clockTimerCb(lv_timer_t* t) {
        auto* self = static_cast<LoadingScene*>(t->user_data);
        if (!self) return;
        self->refreshClockLabel();
        self->refreshWhenLabels();
    }

    void ensureClockTimer() {
        if (!m_clockTimer) {
            m_clockTimer = lv_timer_create(clockTimerCb, 1000, this);
        }
    }

    void ensureDuePulse() {
        refreshAmbientAnimations();
    }

    void stopDuePulse() {
        for (uint8_t i = 0; i < kMaxKidRows; ++i) {
            if (m_rows[i].card) {
                kid::anim::stopPulseBorderOpa(m_rows[i].card, LV_OPA_COVER);
            }
            if (m_rows[i].whenPill) {
                kid::anim::stopFloatY(m_rows[i].whenPill);
            }
        }
    }

    void refreshAmbientAnimations() {
        if (!m_ambientActive) {
            stopAllAmbientAnimations();
            return;
        }
        m_sky.setAmbientActive(true);
        for (uint8_t i = 0; i < kMaxKidRows; ++i) {
            KidRow& r = m_rows[i];
            const bool visible = (i < m_rowCount) && r.card && !lv_obj_has_flag(r.card, LV_OBJ_FLAG_HIDDEN);
            if (!visible) {
                kid::anim::stopFloatY(r.avatar);
                kid::anim::stopFloatY(r.questIcon);
                kid::anim::stopFloatY(r.whenPill);
                kid::anim::stopPulseBorderOpa(r.card, LV_OPA_COVER);
                continue;
            }
            lv_obj_t* focal = r.hasAvatar ? r.avatar : r.questIcon;
            lv_obj_t* nonFocal = r.hasAvatar ? r.questIcon : r.avatar;
            if (nonFocal) kid::anim::stopFloatY(nonFocal);
            if (focal) {
                kid::anim::floatY(focal, 4, 1250u + static_cast<uint32_t>(i) * 160u,
                                  static_cast<uint32_t>(i) * 280u);
            }
            if (r.dueNow) {
                kid::anim::pulseBorderOpa(r.card, LV_OPA_40, LV_OPA_COVER, 620);
                kid::anim::floatY(r.whenPill, 3, 520);
            } else {
                kid::anim::stopPulseBorderOpa(r.card, LV_OPA_COVER);
                kid::anim::stopFloatY(r.whenPill);
            }
        }
        if (m_emptyIcon) {
            if (m_rowCount == 0) kid::anim::floatY(m_emptyIcon, 5, 1400);
            else kid::anim::stopFloatY(m_emptyIcon);
        }
        if (m_promptIcon) {
            const bool promptVis = m_promptCont && !lv_obj_has_flag(m_promptCont, LV_OBJ_FLAG_HIDDEN);
            if (promptVis) kid::anim::wiggleAngle(m_promptIcon, 90, 950);
            else kid::anim::stopWiggleAngle(m_promptIcon);
        }
        if (m_pairStatusCont) {
            if (m_parentEditingActive) kid::anim::pulseBorderOpa(m_pairStatusCont, LV_OPA_40, LV_OPA_COVER, 700);
            else kid::anim::stopPulseBorderOpa(m_pairStatusCont, LV_OPA_COVER);
        }
    }

    void stopAllAmbientAnimations() {
        m_sky.setAmbientActive(false);
        for (uint8_t i = 0; i < kMaxKidRows; ++i) {
            kid::anim::stopFloatY(m_rows[i].avatar);
            kid::anim::stopFloatY(m_rows[i].questIcon);
            kid::anim::stopFloatY(m_rows[i].whenPill);
            kid::anim::stopPulseBorderOpa(m_rows[i].card, LV_OPA_COVER);
        }
        kid::anim::stopFloatY(m_emptyIcon);
        kid::anim::stopWiggleAngle(m_promptIcon);
        kid::anim::stopPulseBorderOpa(m_pairStatusCont, LV_OPA_COVER);
    }

    uint32_t estimatedUtcEpoch() const {
        if (m_boundAtMs == 0 || m_boundAtEpoch == 0) return m_boundAtEpoch;
        return m_boundAtEpoch + (millis() - m_boundAtMs) / 1000U;
    }

    uint32_t estimatedTimingUtc() const {
        if (m_timingBoundAtMs == 0 || m_timingBoundAtEpoch == 0) return m_timingBoundAtEpoch;
        return m_timingBoundAtEpoch + (millis() - m_timingBoundAtMs) / 1000U;
    }

    void applyWhenLabelText(uint8_t index, const char* whenLabel, bool dueNow) {
        if (index >= kMaxKidRows || !m_rows[index].whenLabel || !m_rows[index].card) return;
        char whenSafe[24];
        if (dueNow) {
            std::snprintf(whenSafe, sizeof(whenSafe), "GO!");
        } else if (whenLabel && whenLabel[0] && std::strlen(whenLabel) <= 10) {
            tappyheroes::ascii::copyAscii(whenSafe, sizeof(whenSafe), whenLabel);
        } else {
            std::snprintf(whenSafe, sizeof(whenSafe), "Soon");
        }
        lv_label_set_text(m_rows[index].whenLabel, whenSafe);
        m_rows[index].dueNow = dueNow;
        styleRowDueChrome(index, kid::palette(m_themeMode));
    }

    void applyWhenLabel(uint8_t index, bool /*forceDue*/) {
        if (index >= kMaxKidRows || !m_rows[index].hasTiming) return;
        if (m_rows[index].questStartEpoch == 0) return;
        const uint32_t nowUtc = estimatedTimingUtc();
        if (nowUtc == 0) return;
        char when[24]{};
        kid::formatCompactWhen(when, sizeof(when), nowUtc, m_rows[index].questStartEpoch);
        const bool dueNow = nowUtc >= m_rows[index].questStartEpoch;
        applyWhenLabelText(index, when, dueNow);
    }

    void refreshClockLabel() {
        if (!m_clockLabel) return;
        const uint32_t utc = estimatedUtcEpoch();
        if (utc == 0) {
            lv_label_set_text(m_clockLabel, "--:--");
            return;
        }
        const int64_t local = static_cast<int64_t>(utc) +
                              static_cast<int64_t>(m_tzOffsetMinutes) * 60;
        const int64_t daySec = ((local % 86400) + 86400) % 86400;
        const int hour = static_cast<int>(daySec / 3600);
        const int minute = static_cast<int>((daySec % 3600) / 60);
        const bool blink = ((millis() / 500) % 2) == 0;
        char buf[16];
        std::snprintf(buf, sizeof(buf), blink ? "%02d:%02d" : "%02d %02d", hour, minute);
        lv_label_set_text(m_clockLabel, buf);

        if (m_host && hour != m_lastLocalHour) {
            m_lastLocalHour = hour;
            m_host->onLocalHourChanged(hour);
        }
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    kid::SkyBackdrop m_sky{};
    lv_obj_t* m_screen = nullptr;
    lv_obj_t* m_clockCont = nullptr;
    lv_obj_t* m_clockIcon = nullptr;
    lv_obj_t* m_clockLabel = nullptr;
    lv_obj_t* m_themeBtn = nullptr;
    lv_obj_t* m_themeIcon = nullptr;
    lv_obj_t* m_pairStatusCont = nullptr;
    lv_obj_t* m_pairIcon = nullptr;
    lv_obj_t* m_pairLabel = nullptr;
    bool m_isPaired = false;
    char m_phoneName[48]{};
    hal::ActiveParentsDisplayState m_parentsState{};
    char m_lastBadgeLog[96]{};
    lv_obj_t* m_listCont = nullptr;
    lv_obj_t* m_emptyCard = nullptr;
    lv_obj_t* m_emptyIcon = nullptr;
    lv_obj_t* m_emptyLabel = nullptr;
    lv_obj_t* m_emptySubLabel = nullptr;
    lv_obj_t* m_promptCont = nullptr;
    lv_obj_t* m_promptIcon = nullptr;
    lv_obj_t* m_promptLabel = nullptr;
    KidRow m_rows[kMaxKidRows]{};
    uint8_t m_rowCount = 0;
    char m_lastStatus[64]{};
    uint32_t m_boundAtEpoch = 0;
    uint32_t m_boundAtMs = 0;
    uint32_t m_timingBoundAtEpoch = 0;
    uint32_t m_timingBoundAtMs = 0;
    int16_t m_tzOffsetMinutes = 0;
    int m_lastLocalHour = -1;
    lv_timer_t* m_clockTimer = nullptr;
    bool m_ambientActive = false;
    bool m_parentEditingActive = false;
    uint32_t m_badgePressStartMs = 0;
    bool m_badgeHoldFired = false;
};

} // namespace tappyheroes::adapters::scenes
