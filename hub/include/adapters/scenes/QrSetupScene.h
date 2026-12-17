// =============================================================================
// Tappy Heroes — QR setup / onboarding scene (Grown-up surface)
// Soft Clay Toy Day & Night themes. QR card stays pure white for crisp scan.
// =============================================================================
#pragma once

#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/KidTheme.h"
#include "hal/IDisplayEngine.h"
#include "assets/brand_assets.h"
#include "assets/hub_icons.h"
#include "board/AsciiText.h"
#include <lvgl.h>
#include <Arduino.h>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters::scenes {

class QrSetupScene {
public:
    static constexpr lv_coord_t kRightColX = 228;
    static constexpr lv_coord_t kRightColW = 234;

    void create(ISceneHost* host) {
        m_host = host;
        const kid::ThemeMode mode = host ? host->currentTheme() : kid::activeTheme();

        m_screen = lv_obj_create(NULL);
        lv_obj_clear_flag(m_screen, LV_OBJ_FLAG_SCROLLABLE);

        m_sky.create(m_screen);

        // Left panel clay card (196x236)
        m_card = lv_obj_create(m_screen);
        lv_obj_set_size(m_card, 196, 236);
        lv_obj_align(m_card, LV_ALIGN_TOP_LEFT, 18, 22);
        lv_obj_set_style_pad_all(m_card, 0, 0);
        lv_obj_clear_flag(m_card, LV_OBJ_FLAG_SCROLLABLE);

        // SoftAP brand emblem medallion
        m_logoSlot = lv_obj_create(m_card);
        lv_obj_set_size(m_logoSlot, 154, 154);
        lv_obj_align(m_logoSlot, LV_ALIGN_TOP_MID, 0, 14);
        lv_obj_set_style_clip_corner(m_logoSlot, true, 0);
        lv_obj_set_style_pad_all(m_logoSlot, 0, 0);
        lv_obj_clear_flag(m_logoSlot, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_logoImg = lv_img_create(m_logoSlot);
        lv_img_set_src(m_logoImg, &img_tappy_heroes_brand_icon);
        lv_obj_center(m_logoImg);

        // Pair QR high-contrast white plate (always crisp white background)
        m_qrWrap = lv_obj_create(m_card);
        lv_obj_set_size(m_qrWrap, 168, 168);
        lv_obj_align(m_qrWrap, LV_ALIGN_TOP_MID, 0, 12);
        lv_obj_set_style_bg_color(m_qrWrap, lv_color_white(), 0);
        lv_obj_set_style_bg_opa(m_qrWrap, LV_OPA_COVER, 0);
        lv_obj_set_style_border_width(m_qrWrap, 0, 0);
        lv_obj_set_style_radius(m_qrWrap, 16, 0);
        lv_obj_set_style_pad_all(m_qrWrap, 6, 0);
        lv_obj_clear_flag(m_qrWrap, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_flag(m_qrWrap, LV_OBJ_FLAG_HIDDEN);

        m_qrCode = lv_qrcode_create(m_qrWrap, 154, lv_color_hex(0x0F172A), lv_color_white());
        const char* defaultUrl = "https://app.kiddoji.com/setup?hub_id=HF-HUB-SETUP&nonce=000000";
        lv_qrcode_update(m_qrCode, defaultUrl, strlen(defaultUrl));
        lv_obj_center(m_qrCode);

        // Bottom caption inside left card
        m_leftCaption = lv_obj_create(m_card);
        lv_obj_set_size(m_leftCaption, LV_SIZE_CONTENT, 32);
        lv_obj_align(m_leftCaption, LV_ALIGN_BOTTOM_MID, 0, -12);
        lv_obj_set_style_bg_opa(m_leftCaption, LV_OPA_TRANSP, 0);
        lv_obj_set_style_border_width(m_leftCaption, 0, 0);
        lv_obj_set_style_pad_all(m_leftCaption, 0, 0);
        lv_obj_set_flex_flow(m_leftCaption, LV_FLEX_FLOW_ROW);
        lv_obj_set_flex_align(m_leftCaption, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_CENTER,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_column(m_leftCaption, 6, 0);
        lv_obj_clear_flag(m_leftCaption, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_leftCaptionIcon = lv_img_create(m_leftCaption);
        lv_img_set_src(m_leftCaptionIcon, &img_icon_wifi);
        lv_img_set_zoom(m_leftCaptionIcon, 176);
        lv_img_set_antialias(m_leftCaptionIcon, true);
        lv_obj_add_flag(m_leftCaption, LV_OBJ_FLAG_OVERFLOW_VISIBLE);

        m_scanHint = lv_label_create(m_leftCaption);
        lv_label_set_text(m_scanHint, "Wi-Fi Setup");
        lv_obj_set_style_text_font(m_scanHint, &lv_font_montserrat_12, 0);

        // Right column: Title + Cloud Status Pill + Steps Card + Hub ID Card
        m_titleLabel = lv_label_create(m_screen);
        lv_label_set_text(m_titleLabel, "Set up Hero Hub");
        lv_obj_set_style_text_font(m_titleLabel, &lv_font_montserrat_20, 0);
        lv_obj_set_width(m_titleLabel, kRightColW);
        lv_label_set_long_mode(m_titleLabel, LV_LABEL_LONG_DOT);
        lv_obj_align(m_titleLabel, LV_ALIGN_TOP_LEFT, kRightColX, 20);

        m_cloudBadge = lv_obj_create(m_screen);
        lv_obj_set_size(m_cloudBadge, LV_SIZE_CONTENT, 28);
        lv_obj_set_style_max_width(m_cloudBadge, kRightColW, 0);
        lv_obj_set_style_pad_hor(m_cloudBadge, 10, 0);
        lv_obj_set_style_pad_ver(m_cloudBadge, 3, 0);
        lv_obj_align(m_cloudBadge, LV_ALIGN_TOP_LEFT, kRightColX, 48);
        lv_obj_clear_flag(m_cloudBadge, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_subtitleLabel = lv_label_create(m_cloudBadge);
        lv_label_set_text(m_subtitleLabel, "Grown-ups: quick setup");
        lv_obj_set_style_text_font(m_subtitleLabel, &lv_font_montserrat_12, 0);
        lv_label_set_long_mode(m_subtitleLabel, LV_LABEL_LONG_DOT);
        lv_obj_center(m_subtitleLabel);

        // Steps card
        m_stepsCard = lv_obj_create(m_screen);
        lv_obj_set_size(m_stepsCard, kRightColW, 92);
        lv_obj_align(m_stepsCard, LV_ALIGN_TOP_LEFT, kRightColX, 84);
        lv_obj_set_style_pad_hor(m_stepsCard, 10, 0);
        lv_obj_set_style_pad_ver(m_stepsCard, 8, 0);
        lv_obj_clear_flag(m_stepsCard, LV_OBJ_FLAG_SCROLLABLE | LV_OBJ_FLAG_CLICKABLE);

        m_instructLabel = lv_label_create(m_stepsCard);
        lv_label_set_recolor(m_instructLabel, true);
        lv_obj_set_style_text_font(m_instructLabel, &lv_font_montserrat_12, 0);
        lv_obj_set_width(m_instructLabel, kRightColW - 22);
        lv_label_set_long_mode(m_instructLabel, LV_LABEL_LONG_WRAP);
        lv_obj_set_style_text_line_space(m_instructLabel, 3, 0);
        lv_obj_align(m_instructLabel, LV_ALIGN_TOP_LEFT, 0, 0);

        // Hub ID + Pair Code card
        m_hubIdCont = lv_obj_create(m_screen);
        lv_obj_set_size(m_hubIdCont, kRightColW, 74);
        lv_obj_align(m_hubIdCont, LV_ALIGN_TOP_LEFT, kRightColX, 184);
        lv_obj_set_style_pad_hor(m_hubIdCont, 10, 0);
        lv_obj_set_style_pad_ver(m_hubIdCont, 6, 0);
        lv_obj_set_style_clip_corner(m_hubIdCont, true, 0);
        lv_obj_clear_flag(m_hubIdCont, LV_OBJ_FLAG_SCROLLABLE);
        lv_obj_set_flex_flow(m_hubIdCont, LV_FLEX_FLOW_COLUMN);
        lv_obj_set_flex_align(m_hubIdCont, LV_FLEX_ALIGN_CENTER, LV_FLEX_ALIGN_START,
                              LV_FLEX_ALIGN_CENTER);
        lv_obj_set_style_pad_row(m_hubIdCont, 3, 0);

        m_pairStatusLabel = lv_label_create(m_hubIdCont);
        lv_label_set_recolor(m_pairStatusLabel, true);
        lv_obj_set_style_text_font(m_pairStatusLabel, &lv_font_montserrat_12, 0);
        lv_obj_set_width(m_pairStatusLabel, kRightColW - 22);
        lv_label_set_long_mode(m_pairStatusLabel, LV_LABEL_LONG_DOT);

        m_hubIdLabel = lv_label_create(m_hubIdCont);
        lv_label_set_recolor(m_hubIdLabel, true);
        lv_obj_set_style_text_font(m_hubIdLabel, &lv_font_montserrat_12, 0);
        lv_obj_set_width(m_hubIdLabel, kRightColW - 22);
        lv_label_set_long_mode(m_hubIdLabel, LV_LABEL_LONG_DOT);

        m_pairCodeLabel = lv_label_create(m_hubIdCont);
        lv_label_set_recolor(m_pairCodeLabel, true);
        lv_obj_set_style_text_font(m_pairCodeLabel, &lv_font_montserrat_12, 0);
        lv_obj_set_width(m_pairCodeLabel, kRightColW - 22);
        lv_label_set_long_mode(m_pairCodeLabel, LV_LABEL_LONG_DOT);

        // Bottom grown-up hint + firmware version (off kid home)
        m_bypassHint = lv_label_create(m_screen);
        lv_label_set_text(m_bypassHint, "Grown-ups: hold to skip");
        lv_obj_set_style_text_font(m_bypassHint, &lv_font_montserrat_12, 0);
        lv_obj_align(m_bypassHint, LV_ALIGN_BOTTOM_LEFT, 18, -12);

#ifndef TH_FIRMWARE_VERSION
#define TH_FIRMWARE_VERSION "20260101.0000.1"
#endif
        m_devVersionLabel = lv_label_create(m_screen);
        lv_label_set_text(m_devVersionLabel, TH_FIRMWARE_VERSION);
        lv_obj_set_style_text_font(m_devVersionLabel, &lv_font_montserrat_12, 0);
        lv_obj_align(m_devVersionLabel, LV_ALIGN_BOTTOM_RIGHT, -16, -12);
        lv_obj_clear_flag(m_devVersionLabel, LV_OBJ_FLAG_CLICKABLE);

        lv_obj_add_flag(m_screen, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_screen, onLongPressBypass, LV_EVENT_LONG_PRESSED, host);
        lv_obj_add_flag(m_card, LV_OBJ_FLAG_CLICKABLE);
        lv_obj_add_event_cb(m_card, onLongPressBypass, LV_EVENT_LONG_PRESSED, host);

        setLeftPanelMode(LeftPanelMode::SoftApLogo);
        applyTheme(mode);
    }

    void setAmbientActive(bool active) {
        m_sky.setAmbientActive(active);
        if (active == m_ambientActive) return;
        m_ambientActive = active;
        refreshAmbientAnimations();
    }

    void applyTheme(kid::ThemeMode mode) {
        m_themeMode = mode;
        const bool isNight = (mode == kid::ThemeMode::Night);
        const kid::ThemePalette& p = kid::palette(mode);

        m_sky.applyTheme(p, isNight);
        if (m_card) kid::applyClayCard(m_card, p, 24);
        if (m_logoSlot) {
            kid::applyClayCard(m_logoSlot, p, 32);
            lv_obj_set_style_border_color(m_logoSlot, kid::c(p.gold), 0);
        }
        if (m_scanHint) lv_obj_set_style_text_color(m_scanHint, kid::c(p.ink), 0);
        if (m_titleLabel) lv_obj_set_style_text_color(m_titleLabel, kid::c(p.ink), 0);
        if (m_stepsCard) kid::applyClayCard(m_stepsCard, p, 18);
        if (m_hubIdCont) kid::applyClayCard(m_hubIdCont, p, 18);
        if (m_bypassHint) lv_obj_set_style_text_color(m_bypassHint, kid::c(p.quiet), 0);
        if (m_devVersionLabel) lv_obj_set_style_text_color(m_devVersionLabel, kid::c(p.quiet), 0);

        refreshInstructions();
        refreshCloudSubtitle();
        refreshStatusLabel();
        refreshHubIdLabels();
    }

    lv_obj_t* screen() const { return m_screen; }
    bool isActive() const { return m_screen && (lv_scr_act() == m_screen); }
    bool isPairQrActive() const {
        return isActive() && m_leftPanelMode == LeftPanelMode::PairQr;
    }

    void load() {
        if (m_screen && lv_scr_act() != m_screen) {
            lv_scr_load(m_screen);
        }
        applyTheme(m_host ? m_host->currentTheme() : m_themeMode);
    }

    void showSoftApInstructions(const char* apSsid, const char* apPin = nullptr,
                                const char* wifiQr = nullptr) {
        if (!apSsid) return;
        tappyheroes::ascii::copyAscii(m_ssidBuf, sizeof(m_ssidBuf), apSsid);
        if (apPin && apPin[0]) {
            tappyheroes::ascii::copyAscii(m_apPinBuf, sizeof(m_apPinBuf), apPin);
        } else {
            m_apPinBuf[0] = '\0';
        }
        m_hasSoftApQr = (wifiQr && wifiQr[0] != '\0');
        m_coparentMode = false;
        setLeftPanelMode(LeftPanelMode::SoftApLogo);
        if (m_hasSoftApQr && m_qrCode) {
            lv_qrcode_update(m_qrCode, wifiQr, std::strlen(wifiQr));
        }
        if (m_titleLabel) lv_label_set_text(m_titleLabel, "Set up Hero Hub");
        refreshCloudSubtitle();
        refreshInstructions();
        refreshHubIdLabels();
    }

    void showPairInstructions(const char* homeWifiSsid = nullptr, bool cloudReady = true,
                              bool mqttAuthMissing = false) {
        m_coparentMode = false;
        m_cloudReady = cloudReady;
        m_mqttAuthMissing = mqttAuthMissing;
        if (homeWifiSsid && homeWifiSsid[0]) {
            tappyheroes::ascii::copyAscii(m_ssidBuf, sizeof(m_ssidBuf), homeWifiSsid);
        } else {
            m_ssidBuf[0] = '\0';
        }
        setLeftPanelMode(LeftPanelMode::PairQr);
        if (m_titleLabel) lv_label_set_text(m_titleLabel, "Pair this phone");
        refreshCloudSubtitle();
        refreshInstructions();
    }

    void setPairCloudStatus(bool cloudReady, bool mqttAuthMissing = false) {
        m_cloudReady = cloudReady;
        m_mqttAuthMissing = mqttAuthMissing;
        if (m_leftPanelMode != LeftPanelMode::PairQr) return;
        refreshCloudSubtitle();
    }

    void setPairingState(bool paired, const char* phoneName = nullptr) {
        m_isPaired = paired;
        if (phoneName && phoneName[0]) {
            tappyheroes::ascii::copyAscii(m_phoneName, sizeof(m_phoneName), phoneName);
        } else {
            m_phoneName[0] = '\0';
        }
        refreshStatusLabel();
        if (m_bypassHint) {
            if (m_leftPanelMode == LeftPanelMode::PairQr && m_isPaired) {
                lv_obj_clear_flag(m_bypassHint, LV_OBJ_FLAG_HIDDEN);
            } else {
                lv_obj_add_flag(m_bypassHint, LV_OBJ_FLAG_HIDDEN);
            }
        }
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
        refreshStatusLabel();
        if (m_bypassHint) {
            if (m_leftPanelMode == LeftPanelMode::PairQr && m_isPaired) {
                lv_obj_clear_flag(m_bypassHint, LV_OBJ_FLAG_HIDDEN);
            } else {
                lv_obj_add_flag(m_bypassHint, LV_OBJ_FLAG_HIDDEN);
            }
        }
    }

    void setWifiApSsid(const char* apSsid) { showSoftApInstructions(apSsid); }

    void updatePairing(const char* pairingCodeOrUrl, const char* manualCode = nullptr) {
        if (m_leftPanelMode == LeftPanelMode::PairQr && m_qrCode && pairingCodeOrUrl &&
            strlen(pairingCodeOrUrl) > 0) {
            lv_qrcode_update(m_qrCode, pairingCodeOrUrl, strlen(pairingCodeOrUrl));
        }
        if (manualCode && manualCode[0]) {
            tappyheroes::ascii::copyAscii(m_nonceBuf, sizeof(m_nonceBuf), manualCode);
        }
        if (!pairingCodeOrUrl) {
            refreshHubIdLabels();
            return;
        }
        m_coparentMode =
            (strstr(pairingCodeOrUrl, "mode=coparent") != nullptr) ||
            (strstr(pairingCodeOrUrl, "/join#") != nullptr) ||
            (strstr(pairingCodeOrUrl, "&i=") != nullptr);
        if (m_coparentMode && m_leftPanelMode == LeftPanelMode::PairQr) {
            if (m_titleLabel) lv_label_set_text(m_titleLabel, "Add Co-Parent");
            refreshCloudSubtitle();
        }
        const char* hubIdPos = strstr(pairingCodeOrUrl, "hub_id=");
        size_t hubKeyLen = 7;
        if (!hubIdPos) {
            hubIdPos = strstr(pairingCodeOrUrl, "#h=");
            if (hubIdPos) hubKeyLen = 3;
        }
        if (!hubIdPos) {
            hubIdPos = strstr(pairingCodeOrUrl, "&h=");
            if (hubIdPos) hubKeyLen = 3;
        }
        if (hubIdPos) {
            const char* idStart = hubIdPos + hubKeyLen;
            const char* idEnd = strchr(idStart, '&');
            size_t len = idEnd ? (size_t)(idEnd - idStart) : strlen(idStart);
            if (len >= sizeof(m_hubIdBuf)) len = sizeof(m_hubIdBuf) - 1;
            strncpy(m_hubIdBuf, idStart, len);
            m_hubIdBuf[len] = '\0';
        }
        if (!manualCode || !manualCode[0]) {
            const char* noncePos = strstr(pairingCodeOrUrl, "nonce=");
            size_t nonceKeyLen = 6;
            if (!noncePos) {
                noncePos = strstr(pairingCodeOrUrl, "&i=");
                if (noncePos) nonceKeyLen = 3;
            }
            if (noncePos) {
                const char* nStart = noncePos + nonceKeyLen;
                const char* nEnd = strchr(nStart, '&');
                size_t nLen = nEnd ? (size_t)(nEnd - nStart) : strlen(nStart);
                if (nLen >= sizeof(m_nonceBuf)) nLen = sizeof(m_nonceBuf) - 1;
                strncpy(m_nonceBuf, nStart, nLen);
                m_nonceBuf[nLen] = '\0';
            } else {
                std::snprintf(m_nonceBuf, sizeof(m_nonceBuf), "------");
            }
        }
        refreshHubIdLabels();
    }

private:
    enum class LeftPanelMode : uint8_t { SoftApLogo, PairQr };

    void refreshCloudSubtitle() {
        if (!m_cloudBadge || !m_subtitleLabel) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        if (m_leftPanelMode == LeftPanelMode::SoftApLogo) {
            kid::applySemanticPill(m_cloudBadge, p.skyPillBg, p.sky, 14);
            lv_obj_set_style_text_color(m_subtitleLabel, kid::c(p.skyPillInk), 0);
            lv_label_set_text(m_subtitleLabel, "Grown-ups: connect Wi-Fi");
            return;
        }
        if (m_coparentMode) {
            char sub[80];
            std::snprintf(sub, sizeof(sub), "Seat 2 of 2 (%s)",
                          m_phoneName[0] ? m_phoneName : "Paired");
            kid::applySemanticPill(m_cloudBadge, p.skyPillBg, p.sky, 14);
            lv_obj_set_style_text_color(m_subtitleLabel, kid::c(p.skyPillInk), 0);
            lv_label_set_text(m_subtitleLabel, sub);
            return;
        }
        if (m_mqttAuthMissing) {
            kid::applySemanticPill(m_cloudBadge, p.coralPillBg, p.coral, 14);
            lv_obj_set_style_text_color(m_subtitleLabel, kid::c(p.coralPillInk), 0);
            lv_label_set_text(m_subtitleLabel, "Cloud login missing");
        } else if (!m_cloudReady) {
            kid::applySemanticPill(m_cloudBadge, p.goldPillBg, p.gold, 14);
            lv_obj_set_style_text_color(m_subtitleLabel, kid::c(p.goldPillInk), 0);
            lv_label_set_text(m_subtitleLabel, "Wi-Fi OK - connecting...");
        } else {
            kid::applySemanticPill(m_cloudBadge, p.mintPillBg, p.mint, 14);
            lv_obj_set_style_text_color(m_subtitleLabel, kid::c(p.mintPillInk), 0);
            lv_label_set_text(m_subtitleLabel, "Online - scan to claim");
        }
    }

    void refreshInstructions() {
        if (!m_instructLabel) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char inkHex[8], quietHex[8], skyHex[8];
        kid::hexStr(inkHex, sizeof(inkHex), p.ink);
        kid::hexStr(quietHex, sizeof(quietHex), p.quiet);
        kid::hexStr(skyHex, sizeof(skyHex), p.skyPillInk);

        char buf[260];
        if (m_leftPanelMode == LeftPanelMode::SoftApLogo) {
            const char* ssid = m_ssidBuf[0] ? m_ssidBuf : "Kiddoji-Setup";
            if (m_hasSoftApQr) {
                std::snprintf(buf, sizeof(buf),
                              "#%s 1.# #%s Scan QR -> Join Wi-Fi#\n"
                              "#%s 2.# #%s Pick your home Wi-Fi#\n"
                              "#%s 3.# #%s Open Hero Forge app#",
                              skyHex, inkHex,
                              skyHex, quietHex,
                              skyHex, quietHex);
            } else {
                std::snprintf(buf, sizeof(buf),
                              "#%s 1.# #%s Join Wi-Fi:# #%s %s#\n"
                              "#%s 2.# #%s Open setup page#\n"
                              "#%s 3.# #%s Pick home Wi-Fi#",
                              skyHex, quietHex, inkHex, ssid,
                              skyHex, quietHex,
                              skyHex, quietHex);
            }
        } else if (m_ssidBuf[0]) {
            std::snprintf(buf, sizeof(buf),
                          "#%s Wi-Fi:# #%s %s#\n"
                          "#%s 1.# #%s Stay on home Wi-Fi#\n"
                          "#%s 2.# #%s Scan QR -> add child#",
                          skyHex, inkHex, m_ssidBuf,
                          skyHex, quietHex,
                          skyHex, quietHex);
        } else {
            std::snprintf(buf, sizeof(buf),
                          "#%s 1.# #%s Stay on home Wi-Fi#\n"
                          "#%s 2.# #%s Scan this QR#\n"
                          "#%s 3.# #%s App pairs -> add child#",
                          skyHex, quietHex,
                          skyHex, quietHex,
                          skyHex, quietHex);
        }
        lv_label_set_text(m_instructLabel, buf);
    }

    void refreshStatusLabel() {
        if (!m_pairStatusLabel) return;
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char qHex[8], mHex[8], sHex[8], cHex[8];
        kid::hexStr(qHex, sizeof(qHex), p.quiet);
        kid::hexStr(mHex, sizeof(mHex), p.mintPillInk);
        kid::hexStr(sHex, sizeof(sHex), p.skyPillInk);
        kid::hexStr(cHex, sizeof(cHex), p.coralPillInk);

        if (m_leftPanelMode == LeftPanelMode::SoftApLogo) {
            char buf[64];
            std::snprintf(buf, sizeof(buf), "#%s Status:# #%s Wi-Fi Setup#", qHex, sHex);
            lv_label_set_text(m_pairStatusLabel, buf);
            return;
        }
        if (m_parentsState.pairedCount >= 2 &&
            m_parentsState.seats[0].paired && m_parentsState.seats[1].paired) {
            const char* n0 = m_parentsState.seats[0].name[0] ? m_parentsState.seats[0].name : "Parent 1";
            const char* n1 = m_parentsState.seats[1].name[0] ? m_parentsState.seats[1].name : "Parent 2";
            char buf[128];
            std::snprintf(buf, sizeof(buf), "#%s Parents:# #%s %s & %s (2/2)#", qHex, mHex, n0, n1);
            lv_label_set_text(m_pairStatusLabel, buf);
        } else if (m_isPaired) {
            char buf[96];
            std::snprintf(buf, sizeof(buf), "#%s Paired:# #%s %s (1/2)#",
                          qHex, mHex, m_phoneName[0] ? m_phoneName : "Phone");
            lv_label_set_text(m_pairStatusLabel, buf);
        } else {
            char buf[64];
            std::snprintf(buf, sizeof(buf), "#%s Status:# #%s Unpaired#", qHex, cHex);
            lv_label_set_text(m_pairStatusLabel, buf);
        }
    }

    void refreshHubIdLabels() {
        const kid::ThemePalette& p = kid::palette(m_themeMode);
        char qHex[8], gHex[8];
        kid::hexStr(qHex, sizeof(qHex), p.quiet);
        kid::hexStr(gHex, sizeof(gHex), p.goldPillInk);

        if (m_leftPanelMode == LeftPanelMode::SoftApLogo) {
            // Never leak placeholder Hub ID / dashes during SoftAP Wi-Fi provisioning.
            if (m_apPinBuf[0] && m_hubIdCont) {
                lv_obj_clear_flag(m_hubIdCont, LV_OBJ_FLAG_HIDDEN);
                if (m_hubIdLabel) {
                    char buf[72];
                    std::snprintf(buf, sizeof(buf), "#%s Wi-Fi:# #%s %s#", qHex, gHex,
                                  m_ssidBuf[0] ? m_ssidBuf : "Kiddoji-Setup");
                    lv_label_set_text(m_hubIdLabel, buf);
                }
                if (m_pairCodeLabel) {
                    char buf[56];
                    std::snprintf(buf, sizeof(buf), "#%s Pass:# #%s %s#", qHex, gHex, m_apPinBuf);
                    lv_label_set_text(m_pairCodeLabel, buf);
                }
            } else if (m_hubIdCont) {
                lv_obj_add_flag(m_hubIdCont, LV_OBJ_FLAG_HIDDEN);
            }
            return;
        }

        if (m_hubIdCont) lv_obj_clear_flag(m_hubIdCont, LV_OBJ_FLAG_HIDDEN);
        if (m_hubIdLabel) {
            char buf[72];
            std::snprintf(buf, sizeof(buf), "#%s Hub:# #%s %s#", qHex, gHex, m_hubIdBuf);
            lv_label_set_text(m_hubIdLabel, buf);
        }
        if (m_pairCodeLabel) {
            char buf[56];
            std::snprintf(buf, sizeof(buf), "#%s Code:# #%s %s#", qHex, gHex, m_nonceBuf);
            lv_label_set_text(m_pairCodeLabel, buf);
        }
    }

    void setLeftPanelMode(LeftPanelMode mode) {
        m_leftPanelMode = mode;
        const bool pair = (mode == LeftPanelMode::PairQr);
        const bool showQrWidget = pair || m_hasSoftApQr;
        if (m_logoSlot) {
            if (showQrWidget) lv_obj_add_flag(m_logoSlot, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_clear_flag(m_logoSlot, LV_OBJ_FLAG_HIDDEN);
        }
        if (m_qrWrap) {
            if (showQrWidget) lv_obj_clear_flag(m_qrWrap, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(m_qrWrap, LV_OBJ_FLAG_HIDDEN);
        }
        if (m_bypassHint) {
            // Only paired hubs (Reclaim QR) may skip back to Home; SoftAP / unpaired cannot bypass.
            if (pair && m_isPaired) lv_obj_clear_flag(m_bypassHint, LV_OBJ_FLAG_HIDDEN);
            else lv_obj_add_flag(m_bypassHint, LV_OBJ_FLAG_HIDDEN);
        }
        if (m_leftCaptionIcon && m_scanHint) {
            lv_img_set_src(m_leftCaptionIcon, pair ? &img_icon_qr_phone : &img_icon_wifi);
            lv_label_set_text(m_scanHint, pair ? "Scan QR" : (m_hasSoftApQr ? "Scan Wi-Fi QR" : "Wi-Fi Setup"));
        }
        refreshStatusLabel();
        refreshHubIdLabels();
        refreshAmbientAnimations();
    }

    void refreshAmbientAnimations() {
        if (!m_ambientActive) {
            m_sky.setAmbientActive(false);
            kid::anim::stopFloatY(m_leftCaptionIcon);
            kid::anim::stopPulseBorderOpa(m_cloudBadge, LV_OPA_60);
            kid::anim::stopFloatY(m_logoSlot);
            return;
        }
        m_sky.setAmbientActive(true);
        kid::anim::floatY(m_leftCaptionIcon, 3, 950);
        kid::anim::pulseBorderOpa(m_cloudBadge, LV_OPA_30, LV_OPA_COVER, 1000);
        if (m_leftPanelMode == LeftPanelMode::SoftApLogo) {
            kid::anim::floatY(m_logoSlot, 5, 1350);
        } else {
            // Keep Pair QR block strictly motionless so phone cameras focus cleanly.
            kid::anim::stopFloatY(m_logoSlot);
        }
    }

    static void onLongPressBypass(lv_event_t* e) {
        static uint32_t lastNavTime = 0;
        const uint32_t now = millis();
        if (now - lastNavTime < 500) return;
        lastNavTime = now;

        auto* host = static_cast<ISceneHost*>(lv_event_get_user_data(e));
        if (!host) return;
        host->notifyActivity();
        if (host->audioEngine()) {
            host->audioEngine()->playCue(hal::AudioCue::TAP_FEEDBACK);
        }
        TH_LOGLN("[UI] Setup long-press skip requested");
        host->onSetupLongPressSkip();
    }

    ISceneHost* m_host = nullptr;
    kid::ThemeMode m_themeMode = kid::ThemeMode::Day;
    kid::SkyBackdrop m_sky{};
    lv_obj_t* m_screen = nullptr;
    lv_obj_t* m_card = nullptr;
    lv_obj_t* m_logoSlot = nullptr;
    lv_obj_t* m_logoImg = nullptr;
    lv_obj_t* m_qrWrap = nullptr;
    lv_obj_t* m_qrCode = nullptr;
    lv_obj_t* m_leftCaption = nullptr;
    lv_obj_t* m_leftCaptionIcon = nullptr;
    lv_obj_t* m_scanHint = nullptr;
    lv_obj_t* m_titleLabel = nullptr;
    lv_obj_t* m_cloudBadge = nullptr;
    lv_obj_t* m_subtitleLabel = nullptr;
    lv_obj_t* m_stepsCard = nullptr;
    lv_obj_t* m_instructLabel = nullptr;
    lv_obj_t* m_hubIdCont = nullptr;
    lv_obj_t* m_pairStatusLabel = nullptr;
    lv_obj_t* m_hubIdLabel = nullptr;
    lv_obj_t* m_pairCodeLabel = nullptr;
    lv_obj_t* m_bypassHint = nullptr;
    lv_obj_t* m_devVersionLabel = nullptr;
    bool m_isPaired = false;
    bool m_coparentMode = false;
    bool m_cloudReady = true;
    bool m_mqttAuthMissing = false;
    char m_ssidBuf[36]{};
    char m_apPinBuf[24]{};
    bool m_hasSoftApQr = false;
    char m_hubIdBuf[36] = "HF-HUB-SETUP";
    char m_nonceBuf[16] = "------";
    char m_phoneName[48]{};
    hal::ActiveParentsDisplayState m_parentsState{};
    LeftPanelMode m_leftPanelMode = LeftPanelMode::SoftApLogo;
    bool m_ambientActive = false;
};

} // namespace tappyheroes::adapters::scenes
