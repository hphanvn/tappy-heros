// =============================================================================
// Tappy Heroes — Adapters: Gamified Kid-Friendly Investor-Grade UI Adapter
// Board: WT32-SC01 Plus (480x320 ST7796S Parallel LCD + FT6336U Touch)
// Thin facade composing scene objects under adapters/scenes/
// =============================================================================
#pragma once

#include "hal/IDisplayEngine.h"
#include "hal/IAudioEngine.h"
#include <Arduino.h>
#include <lvgl.h>
#include "board/DisplayConfig.h"
#include "domain/IHeroRegistry.h"
#include "domain/Thimg1.h"
#include "adapters/StaticHeroRegistry.h"
#include "adapters/scenes/ISceneHost.h"
#include "adapters/scenes/LoadingScene.h"
#include "adapters/scenes/SplashScene.h"
#include "adapters/scenes/QrSetupScene.h"
#include "adapters/scenes/StandbyScene.h"
#include "adapters/scenes/DashboardScene.h"
#include "adapters/scenes/CollectionScene.h"
#include "adapters/scenes/OverlayModals.h"
#include <functional>
#include <cstdio>
#include <cstring>

namespace tappyheroes::adapters {

class LvglDisplayAdapter : public hal::IDisplayEngine,
                           public scenes::ISceneHost {
public:
    using QuestTapCallback = std::function<void(uint8_t questIndex)>;
    static constexpr uint32_t DASHBOARD_TIMEOUT_MS = 180000;
    static constexpr uint32_t HERO_STANDBY_TIMEOUT_MS = 180000;
    /// Collection returns to household after 3 minutes of inactivity.
    static constexpr uint32_t COLLECTION_TIMEOUT_MS = 180000;
    /// Loading normally dims after 30s; unpair challenges need the glass readable longer.
    static constexpr uint32_t LOADING_TIMEOUT_MS = 30000;
    /// While an unpair code is shown, keep refreshing activity so this threshold is not hit.

    LvglDisplayAdapter(LGFX* tft, uint8_t backlightPin = 45,
                       domain::IHeroRegistry* heroRegistry = nullptr,
                       hal::IAudioEngine* audio = nullptr)
        : m_tft(tft),
          m_backlightPin(backlightPin),
          m_heroRegistry(heroRegistry ? heroRegistry : &StaticHeroRegistry::instance()),
          m_audio(audio),
          m_initialized(false),
          m_lastActivityMs(0),
          m_isEnergySaving(false),
          m_savedBrightness(240),
          m_inactivityTimer(nullptr),
          m_questCallback(nullptr),
          m_cachedHero{} {}

    void setHeroRegistry(domain::IHeroRegistry* registry) {
        if (registry) m_heroRegistry = registry;
    }

    const domain::HeroDefinition* getActiveHeroDef() const {
        if (m_heroRegistry) return m_heroRegistry->getActiveHero();
        return StaticHeroRegistry::instance().getActiveHero();
    }

    bool setActiveHero(uint16_t heroId) {
        if (!m_heroRegistry) return false;
        if (!m_heroRegistry->setActiveHero(heroId)) return false;
        const auto* heroDef = m_heroRegistry->getActiveHero();
        if (!heroDef) return false;

        if (heroDef->standbyImg) {
            m_standby.setCharacterSrc(heroDef->standbyImg);
        } else {
            m_standby.setCharacterPending(true);
        }
        m_modals.applyHeroVisuals(heroDef);
        m_dashboard.updateHeroLabels(m_cachedHero, heroDef);
        return true;
    }

    /// Match HOUSEHOLD_STATE_SYNC hero_type (+ optional stage) to a built-in companion.
    void applyStandbyHeroType(const char* heroType) override {
        applyStandbyHeroType(heroType, 1, nullptr);
    }

    bool bindEvolutionThimg1(const uint8_t* thimg1, size_t len) override {
        domain::Thimg1Header hdr{};
        if (!domain::thimg1Validate(thimg1, len, hdr)) return false;
        if (hdr.cf != domain::Thimg1ColorFormat::RGB565 &&
            hdr.cf != domain::Thimg1ColorFormat::RGB565A8) {
            return false;
        }
        const bool withAlpha = hdr.cf == domain::Thimg1ColorFormat::RGB565A8;
        const uint8_t bpp = domain::thimg1BytesPerPixel(hdr.cf);
        m_evoImgDsc.header.always_zero = 0;
        m_evoImgDsc.header.reserved = 0;
        m_evoImgDsc.header.w = hdr.width;
        m_evoImgDsc.header.h = hdr.height;
        m_evoImgDsc.header.cf =
            withAlpha ? LV_IMG_CF_TRUE_COLOR_ALPHA : LV_IMG_CF_TRUE_COLOR;
        m_evoImgDsc.data_size =
            static_cast<uint32_t>(hdr.width) * static_cast<uint32_t>(hdr.height) * bpp;
        m_evoImgDsc.data = thimg1 + domain::kThimg1HeaderSize;
        m_evoPlateBound = true;
        m_standby.setCharacterSrc(&m_evoImgDsc);
        return true;
    }

    const void* bindAvatarThimg1Slot(uint8_t slot, const uint8_t* thimg1, size_t len) override {
        if (slot >= kMaxAvatarSlots) return nullptr;
        domain::Thimg1Header hdr{};
        if (!domain::thimg1Validate(thimg1, len, hdr)) return nullptr;
        if (hdr.cf != domain::Thimg1ColorFormat::RGB565 &&
            hdr.cf != domain::Thimg1ColorFormat::RGB565A8) {
            return nullptr;
        }
        const bool withAlpha = hdr.cf == domain::Thimg1ColorFormat::RGB565A8;
        const uint8_t bpp = domain::thimg1BytesPerPixel(hdr.cf);
        lv_img_dsc_t& dsc = m_avatarDsc[slot];
        dsc.header.always_zero = 0;
        dsc.header.reserved = 0;
        dsc.header.w = hdr.width;
        dsc.header.h = hdr.height;
        dsc.header.cf = withAlpha ? LV_IMG_CF_TRUE_COLOR_ALPHA : LV_IMG_CF_TRUE_COLOR;
        dsc.data_size =
            static_cast<uint32_t>(hdr.width) * static_cast<uint32_t>(hdr.height) * bpp;
        dsc.data = thimg1 + domain::kThimg1HeaderSize;
        m_avatarBound[slot] = true;
        return &dsc;
    }

    void clearEvolutionPlate() override {
        m_evoPlateBound = false;
        m_evoImgDsc.data = nullptr;
        m_evoImgDsc.data_size = 0;
        // Caller should re-apply stock hero_type; leave pending if unknown.
    }

    void applyStandbyHeroType(const char* heroType, uint8_t heroStage,
                              const char* activeItem) override {
        (void)activeItem; // Cosmetic loot chrome retired; nest is the collectible fantasy.
        m_evoPlateBound = false;
        if (!heroType || heroType[0] == '\0') {
            m_standby.setCharacterPending(true);
            return;
        }
        if (!m_heroRegistry) {
            m_standby.setCharacterPending(true);
            return;
        }
        const auto* def = m_heroRegistry->getHeroBySlug(heroType);
        if (def && def->standbyImg) {
            if (!m_heroRegistry->setActiveHero(def->id)) {
                m_standby.setCharacterPending(true);
                return;
            }
            const uint8_t stage = (heroStage >= 1 && heroStage <= 5) ? heroStage : 1;
            const void* src = domain::standbyImgForStage(*def, stage);
            if (src) {
                m_standby.setCharacterSrc(src);
            } else {
                m_standby.setCharacterPending(true);
            }
            m_modals.applyHeroVisuals(def, stage);
            m_dashboard.updateHeroLabels(m_cachedHero, def);
            return;
        }
        TH_LOGF("[UI] No standby art for hero_type='%s' - Character pending\n", heroType);
        m_standby.setCharacterPending(true);
    }

    void setWeekendBossHud(bool active, const char* name, uint32_t hp, uint32_t hpMax,
                           bool combo, const char* episodeTitle = nullptr,
                           bool defeated = false) override {
        m_standby.setBossHud(active, name, hp, hpMax, combo, episodeTitle, defeated);
        m_dashboard.setBossHud(active, name, hp, hpMax, combo, episodeTitle, defeated);
    }

    void showBossBanishedScreen(const char* teamCopy) override {
        wakeUp();
        if (!m_initialized) return;
        m_modals.hideQuestExecuting();
        m_modals.showBossBanished(teamCopy);
        syncActiveAnimations();
        m_lastActivityMs = millis();
    }

    void setQuestTapCallback(QuestTapCallback cb) { m_questCallback = cb; }
    void setAudioEngine(hal::IAudioEngine* audio) { m_audio = audio; }

    void setWifiApSsid(const char* apSsid) { m_qr.setWifiApSsid(apSsid); }

    bool initialize() override {
        TH_LOGLN("[LvglDisplayAdapter] initialize() called");
        if (!m_tft) {
            TH_LOGLN("[LvglDisplayAdapter] ERROR: m_tft is null!");
            return false;
        }

        scenes::kid::setActiveTheme(m_themeMode);

        TH_LOGLN("[LvglDisplayAdapter] Creating Quest Dashboard Screen...");
        m_dashboard.create(this);

        TH_LOGLN("[LvglDisplayAdapter] Creating Character Standby Screen...");
        m_standby.create(this);

        TH_LOGLN("[LvglDisplayAdapter] Creating Hero Loading Screen...");
        m_loading.create(this);

        TH_LOGLN("[LvglDisplayAdapter] Creating Collection Screen...");
        m_collection.create(this);

        TH_LOGLN("[LvglDisplayAdapter] Creating Splash Screen...");
        m_splash.create(this);

        TH_LOGLN("[LvglDisplayAdapter] Creating QR Code Screen...");
        m_qr.create(this);

        m_modals.create(this);
        applyThemeToAllScenes(m_themeMode);

        m_loading.setPairingState(m_isPaired, m_pairedPhoneName);
        m_qr.setPairingState(m_isPaired, m_pairedPhoneName);
        m_standby.setPairingState(m_isPaired, m_pairedPhoneName);
        if (m_activeParentsState.pairedCount > 0) {
            m_loading.setActiveParentsState(m_activeParentsState);
            m_qr.setActiveParentsState(m_activeParentsState);
            m_standby.setActiveParentsState(m_activeParentsState);
        }

        // Never show SoftAP/QR instructions before SoftAP is actually broadcasting —
        // start on Splash; main.cpp switches to SoftAP or Pair QR only after the radio is ready.
        if (m_splash.screen()) {
            TH_LOGLN("[LvglDisplayAdapter] Loading Splash Screen as initial view...");
            lv_scr_load(m_splash.screen());
            m_splash.setStatus("Starting setup...");
        } else if (m_loading.screen()) {
            lv_scr_load(m_loading.screen());
        }

        m_lastActivityMs = millis();
        m_inactivityTimer = lv_timer_create(inactivityTimerCallback, 250, this);

        m_initialized = true;
        syncActiveAnimations(/*force*/ true);
        TH_LOGLN("[LvglDisplayAdapter] Multi-screen initialization complete");
        return true;
    }

    // --- ISceneHost ----------------------------------------------------------
    void notifyActivity() override { m_lastActivityMs = millis(); }

    void requestTransitionToLoading() override { transitionToLoading(); }
    void requestTransitionToStandby() override { transitionToStandby(); }
    void requestTransitionToDashboard() override { transitionToDashboard(); }
    void requestActivateReadyQuest() override {
        notifyActivity();
        m_standbyReadyQuestTap = true;
    }

    hal::IAudioEngine* audioEngine() override { return m_audio; }

    const domain::HeroDefinition* activeHeroDef() const override {
        return getActiveHeroDef();
    }

    void onQuestCardTapped(uint8_t questIndex) override {
        notifyActivity();
        if (m_questCallback) m_questCallback(questIndex);
    }

    void onSetupLongPressSkip() override {
        notifyActivity();
        m_setupSkipPending = true;
        TH_LOGLN("[UI] Setup skip pending for main loop");
    }

    scenes::kid::ThemeMode currentTheme() const override { return m_themeMode; }

    void onThemeToggleTapped() override {
        toggleThemeManual();
    }

    void onLocalHourChanged(int hour24) override {
        const int8_t autoNight = scenes::kid::isNightHour(hour24) ? 1 : 0;
        if (autoNight != m_lastAutoIsNight) {
            m_lastAutoIsNight = autoNight;
            m_manualThemeOverride = false;
            setThemeMode(autoNight ? scenes::kid::ThemeMode::Night : scenes::kid::ThemeMode::Day,
                         /*manual=*/false);
        }
    }

    void setThemeMode(scenes::kid::ThemeMode mode, bool manual = false) {
        if (manual) m_manualThemeOverride = true;
        if (m_themeMode == mode) return;
        m_themeMode = mode;
        applyThemeToAllScenes(mode);
        TH_LOGF("[Display] Theme switched: %s (%s)\n",
                mode == scenes::kid::ThemeMode::Night ? "night" : "day",
                manual ? "manual" : "auto");
    }

    void toggleThemeManual() {
        notifyActivity();
        const auto next = (m_themeMode == scenes::kid::ThemeMode::Day)
                              ? scenes::kid::ThemeMode::Night
                              : scenes::kid::ThemeMode::Day;
        setThemeMode(next, /*manual=*/true);
    }

    scenes::kid::ThemeMode themeMode() const { return m_themeMode; }

    // --- Power ---------------------------------------------------------------
    void setQuietTime(bool active) override {
        if (m_quietTime == active) return;
        m_quietTime = active;
        if (active) {
            TH_LOGLN("[Display] Quiet Time activated — screen sleeping (backlight OFF)");
            if (!m_manualThemeOverride) {
                setThemeMode(scenes::kid::ThemeMode::Night, /*manual=*/false);
            }
            m_isEnergySaving = true;
            if (m_tft) m_tft->setBrightness(0);
            syncActiveAnimations();
        } else {
            TH_LOGF("[Display] Quiet Time deactivated — restoring daytime brightness: %u\n", m_savedBrightness);
            if (!m_manualThemeOverride && m_lastAutoIsNight == 0) {
                setThemeMode(scenes::kid::ThemeMode::Day, /*manual=*/false);
            }
            wakeUp();
        }
    }

    bool isQuietTime() const override { return m_quietTime; }

    void wakeUp() override {
        notifyActivity();
        if (m_isEnergySaving) {
            const uint8_t targetBrightness = m_quietTime ? kNightQuietBrightness : m_savedBrightness;
            TH_LOGF("[Display] Waking up from Energy Saving Mode (Restoring brightness: %u, quietTime=%s)\n",
                    targetBrightness, m_quietTime ? "yes" : "no");
            m_isEnergySaving = false;
            if (m_tft) m_tft->setBrightness(targetBrightness);
            // Hub clock advances while backlight is off — refresh "in N hours" on wake.
            m_wokeFromEnergySaving = true;
            m_loading.refreshWhenLabels();
            syncActiveAnimations();
        }
    }

    bool isEnergySaving() const override { return m_isEnergySaving; }

    bool consumeWokeFromEnergySaving() override {
        const bool v = m_wokeFromEnergySaving;
        m_wokeFromEnergySaving = false;
        return v;
    }

    bool isModalActive() const { return m_modals.isAnyActive(); }

    // --- Screens -------------------------------------------------------------
    void showHeroLoadingScreen() override {
        wakeUp();
        if (!m_initialized) return;
        if (m_splash.hasTimer()) return;
        m_loading.load();
        syncActiveAnimations();
    }

    void setLoadingStatusText(const char* statusText) override {
        m_loading.setStatusText(statusText);
    }

    void setLoadingClock(uint32_t utcEpoch, int16_t tzOffsetMinutes) override {
        m_loading.setClock(utcEpoch, tzOffsetMinutes);
    }

    void setLoadingTimingUtc(uint32_t utcEpoch) override {
        m_loading.setTimingUtc(utcEpoch);
    }

    void clearLoadingKidRows() override { m_loading.clearKidRows(); }

    void bindLoadingKidRow(uint8_t index, const char* kidName, const char* questName,
                           const char* whenLabel, bool dueNow,
                           const void* avatarImg = nullptr,
                           const char* childId = nullptr,
                           uint32_t questStartEpoch = 0) override {
        m_loading.bindKidRow(index, kidName, questName, whenLabel, dueNow, avatarImg, childId,
                             questStartEpoch);
    }

    void showCollectionScreen(const char* kidName) override {
        wakeUp();
        if (!m_initialized) return;
        m_modals.hideQuestExecuting();
        m_collection.setTitle(kidName);
        m_collection.load();
        syncActiveAnimations();
        m_lastActivityMs = millis();
        TH_LOGF("[UI] Collection open for %s\n", kidName && kidName[0] ? kidName : "?");
    }

    void clearCollectionPlates() override {
        m_collection.clearPlates();
        for (uint8_t i = 0; i < kMaxCollectionSlots; ++i) {
            m_collectionBound[i] = false;
            m_collectionDsc[i].data = nullptr;
            m_collectionDsc[i].data_size = 0;
        }
    }

    void setCollectionTreatProgress(uint8_t percent) override {
        m_collection.setTreatProgress(percent);
    }

    const void* bindCollectionThimg1Slot(uint8_t slot, const uint8_t* thimg1, size_t len) override {
        if (slot >= kMaxCollectionSlots) return nullptr;
        domain::Thimg1Header hdr{};
        if (!domain::thimg1Validate(thimg1, len, hdr)) return nullptr;
        if (hdr.cf != domain::Thimg1ColorFormat::RGB565 &&
            hdr.cf != domain::Thimg1ColorFormat::RGB565A8) {
            return nullptr;
        }
        const bool withAlpha = hdr.cf == domain::Thimg1ColorFormat::RGB565A8;
        const uint8_t bpp = domain::thimg1BytesPerPixel(hdr.cf);
        lv_img_dsc_t& dsc = m_collectionDsc[slot];
        dsc.header.always_zero = 0;
        dsc.header.reserved = 0;
        dsc.header.w = hdr.width;
        dsc.header.h = hdr.height;
        dsc.header.cf = withAlpha ? LV_IMG_CF_TRUE_COLOR_ALPHA : LV_IMG_CF_TRUE_COLOR;
        dsc.data_size =
            static_cast<uint32_t>(hdr.width) * static_cast<uint32_t>(hdr.height) * bpp;
        dsc.data = thimg1 + domain::kThimg1HeaderSize;
        m_collectionBound[slot] = true;
        return &dsc;
    }

    void bindCollectionPlate(uint8_t index, const void* avatarImg) override {
        m_collection.bindPlate(index, avatarImg);
    }

    bool isCollectionScreenActive() const override {
        return m_collection.isActive();
    }

    void bindCollectionPlaceholder(uint8_t index) override {
        m_collection.bindPlaceholder(index);
    }

    void setCollectionSpotlight(uint8_t index) override {
        m_collection.setSpotlight(index);
    }

    void onKidNameTapped(const char* childId) override {
        wakeUp();
        if (childId && childId[0]) {
            std::strncpy(m_pendingCollectionChildId, childId, sizeof(m_pendingCollectionChildId) - 1);
            m_pendingCollectionChildId[sizeof(m_pendingCollectionChildId) - 1] = '\0';
        } else {
            m_pendingCollectionChildId[0] = '\0';
        }
        m_collectionKidTapPending = true;
    }

    void onGrownUpForgetPhoneHold() override {
        notifyActivity();
        const uint32_t now = millis();
        if (m_forgetPhoneArmUntilMs != 0 &&
            static_cast<int32_t>(now - m_forgetPhoneArmUntilMs) <= 0) {
            m_forgetPhoneConfirmPending = true;
            m_forgetPhoneArmUntilMs = 0;
            TH_LOGLN("[UI] Forget phone confirmed — coordinator will clear owner");
            return;
        }
        m_forgetPhoneArmUntilMs = now + 12000u;
        m_forgetPhoneConfirmPending = false;
        setLoadingStatusText("Grown-up: hold clock again to forget phone");
        TH_LOGLN("[UI] Forget phone armed — hold clock again within 12s");
    }

    void onOpenGrownUpMenu() override {
        notifyActivity();
        wakeUp();
        if (m_initialized) {
            m_modals.showGrownUpMenu();
            lv_timer_handler();
        }
    }

    void onChangeWifiRequested() override {
        notifyActivity();
        m_changeWifiPending = true;
        TH_LOGLN("[UI] Change Wi-Fi requested from glass");
    }

    void onGlassUnpairRequested() override {
        notifyActivity();
        m_glassUnpairPending = true;
        TH_LOGLN("[UI] Unpair Phones requested from Grown-up Menu");
    }

    void onGlassFactoryResetRequested() override {
        notifyActivity();
        m_glassFactoryResetPending = true;
        TH_LOGLN("[UI] Factory Reset confirmed from Grown-up Menu");
    }

    bool consumeChangeWifiRequest() override {
        if (!m_changeWifiPending) return false;
        m_changeWifiPending = false;
        return true;
    }

    bool consumeGlassUnpairRequest() override {
        if (!m_glassUnpairPending) return false;
        m_glassUnpairPending = false;
        return true;
    }

    bool consumeGlassFactoryResetRequest() override {
        if (!m_glassFactoryResetPending) return false;
        m_glassFactoryResetPending = false;
        return true;
    }

    bool consumeForgetPhoneConfirm() override {
        if (!m_forgetPhoneConfirmPending) return false;
        m_forgetPhoneConfirmPending = false;
        return true;
    }

    bool consumeCollectionKidTap(char* outChildId, size_t outLen) override {
        if (!m_collectionKidTapPending) return false;
        m_collectionKidTapPending = false;
        if (outChildId && outLen > 0) {
            std::strncpy(outChildId, m_pendingCollectionChildId, outLen - 1);
            outChildId[outLen - 1] = '\0';
        }
        m_pendingCollectionChildId[0] = '\0';
        return true;
    }

    /// Nest Home v2: legacy Dashboard API binds chrome then shows Standby (not points board).
    void showDashboardForChild(const char* childName,
                               uint32_t currentPoints,
                               uint32_t pointsToNextReward,
                               const char* nextRewardName) override {
        wakeUp();
        if (!m_initialized) return;
        m_modals.hideQuestExecuting();
        m_dashboard.bindForChild(childName, currentPoints, pointsToNextReward, nextRewardName);
        m_standby.load();
        m_lastActivityMs = millis();
    }

    /// Bind Dashboard for focused child without navigating away from Standby.
    void prepareDashboardForChild(const char* childName,
                                  uint32_t currentPoints,
                                  uint32_t pointsToNextReward,
                                  const char* nextRewardName) override {
        if (!m_initialized) return;
        m_dashboard.bindForChild(childName, currentPoints, pointsToNextReward, nextRewardName);
    }

    void bindDashboardQuestRow(uint8_t index, const char* questName,
                               const char* timingLabel, uint32_t points,
                               bool completed) override {
        m_dashboard.bindQuestRow(index, questName, timingLabel, points, completed);
    }

    void setDashboardNextQuestPulse(bool enabled) override {
        if (!m_initialized) return;
        m_dashboard.setNextQuestPulse(enabled);
    }

    void bindStandbyNextQuest(const char* questName, uint32_t startTime, uint32_t nowEpoch) override {
        if (!m_initialized) return;
        m_standby.bindNextQuest(questName, startTime, nowEpoch);
    }

    void showQuestActiveScreen(const char* childName, const char* questName,
                               uint32_t points, bool hasVoiceNote,
                               uint32_t remainingSec = 0,
                               bool showHeroAvatar = true,
                               const void* avatarImg = nullptr,
                               uint32_t originalTotalSec = 0) override {
        // Never let per-second Executing refresh cover Magic OTA.
        if (m_modals.isOtaProgressActive()) return;
        wakeUp();
        // Dedicated Quest Executing overlay — never reuse Quest Complete.
        m_modals.showQuestExecuting(childName, questName, points, hasVoiceNote,
                                    remainingSec, showHeroAvatar, avatarImg,
                                    originalTotalSec);
        syncActiveAnimations();
        m_lastActivityMs = millis();
    }

    void showQuestActivePanes(const hal::QuestActivePane* panes, size_t count) override {
        if (m_modals.isOtaProgressActive()) return;
        wakeUp();
        m_modals.showQuestExecutingPanes(panes, count);
        syncActiveAnimations();
        m_lastActivityMs = millis();
    }

    void showCharacterStandby(const domain::HeroProfile& hero) override {
        wakeUp();
        m_cachedHero = hero;
        if (!m_initialized) return;

        m_modals.hideQuestExecuting();
        m_standby.bindHero(hero);
        m_dashboard.updateHeroLabels(hero, getActiveHeroDef());

        if (m_splash.hasTimer() || m_qr.isActive()) {
            syncActiveAnimations();
            return;
        }
        m_standby.load();
        syncActiveAnimations();
    }

    void showHeroDashboard(const domain::HeroProfile& hero) override {
        wakeUp();
        m_cachedHero = hero;
        if (!m_initialized) return;

        m_modals.hideQuestExecuting();
        m_dashboard.updateHeroLabels(hero, getActiveHeroDef());

        if (m_splash.hasTimer() || m_qr.isActive()) {
            syncActiveAnimations();
            return;
        }
        m_dashboard.load();
        syncActiveAnimations();
    }

    bool isLoadingScreenActive() const override { return m_loading.isActive() && !m_modals.isAnyActive(); }

    bool isPairQrScreenActive() const override { return m_qr.isPairQrActive(); }

    bool consumeSetupSkipRequest() override {
        if (!m_setupSkipPending) return false;
        m_setupSkipPending = false;
        return true;
    }
    bool isStandbyActive() const { return m_standby.isActive(); }
    bool isDashboardActive() const { return m_dashboard.isActive(); }

    void transitionToLoading() override {
        TH_LOGLN("[UI] Transitioning to Hero Loading Screen...");
        wakeUp();
        m_modals.hideQuestExecuting();
        // Drop any pending name-tap so Back cannot race into re-opening Collection
        // on the same finger release that lands on the household name hit zone.
        m_collectionKidTapPending = false;
        m_pendingCollectionChildId[0] = '\0';
        m_loading.load();
        syncActiveAnimations();
        m_lastActivityMs = millis();
        // Standby/Dashboard inactivity → Loading: tell the coordinator to drop
        // the band session so HOUSEHOLD_STATE_SYNC cannot reopen Standby.
        m_returnedToLoading = true;
    }

    bool consumeReturnedToLoading() override {
        const bool v = m_returnedToLoading;
        m_returnedToLoading = false;
        return v;
    }

    bool consumeStandbyReadyQuestTap() override {
        const bool v = m_standbyReadyQuestTap;
        m_standbyReadyQuestTap = false;
        return v;
    }

    void transitionToDashboard() {
        TH_LOGLN("[UI] Transitioning to Quest Dashboard...");
        wakeUp();
        m_modals.hideQuestExecuting();
        if (m_dashboard.screen()) {
            m_dashboard.updateHeroLabels(m_cachedHero, getActiveHeroDef());
            lv_scr_load(m_dashboard.screen());
        }
        syncActiveAnimations();
        m_lastActivityMs = millis();
    }

    void transitionToStandby() {
        TH_LOGLN("[UI] Transitioning to Character Standby Screen...");
        wakeUp();
        m_modals.hideQuestExecuting();
        if (m_standby.screen()) {
            m_dashboard.updateHeroLabels(m_cachedHero, getActiveHeroDef());
            lv_scr_load(m_standby.screen());
        }
        syncActiveAnimations();
        m_lastActivityMs = millis();
    }

    void showCelebrationScreen(const char* taskName, uint32_t pointsEarned,
                               uint8_t heroStage = 0,
                               const char* congratsLine = nullptr) override {
        wakeUp();
        // Never leave Loading for a celebration overlay — that revealed Standby with
        // the default "Stephen the Brave" before a Quest Band tap.
        if (!m_loading.isActive() && !m_standby.isActive() && !m_dashboard.isActive()) {
            transitionToStandby();
        }
        // Quest Complete only after a successful in-window NFC tap (coordinator path).
        m_modals.hideQuestExecuting();
        // Prefer Muse Geared plate just bound by tryPlayEvolutionOnComplete.
        const void* evoArt = (m_evoImgDsc.data != nullptr) ? &m_evoImgDsc : nullptr;
        m_modals.showCelebration(taskName, pointsEarned, heroStage, evoArt, congratsLine);
        syncActiveAnimations();
    }

    void setCelebrationDetail(const char* body) override {
        m_modals.setCelebrationDetail(body);
    }

    void showQuestMissedScreen(const char* questName) override {
        wakeUp();
        m_modals.hideQuestExecuting();
        m_modals.showQuestMissed(questName);
        syncActiveAnimations();
        m_lastActivityMs = millis();
    }

    void showCooldownNotice(const char* taskName, uint32_t remainingSec) override {
        wakeUp();
        m_modals.showCooldown(taskName, remainingSec);
        syncActiveAnimations();
    }

    void showSoftApQr(const char* wifiQr, const char* ssid = nullptr, const char* pin = nullptr) override {
        wakeUp();
        if (!m_initialized) return;
        m_modals.hideGrownUpMenu();
        m_modals.hideWifiReconnecting();
        m_qr.showSoftApInstructions(ssid && ssid[0] ? ssid : "Kiddoji-Setup", pin, wifiQr);
        m_dashboard.setFooterSetupHint(ssid && ssid[0] ? ssid : wifiQr);
        m_qr.load();
        syncActiveAnimations();
        lv_timer_handler();
    }

    void showWifiReconnecting(const char* ssid = nullptr, bool showChangeWifiBtn = true) override {
        if (!m_initialized) return;
        if (showChangeWifiBtn) {
            wakeUp();
            m_modals.showWifiReconnecting(ssid, true);
        } else {
            m_modals.hideWifiReconnecting();
        }
        lv_timer_handler();
    }

    void showWifiSetupQr(const char* pairingCodeOrUrl) override {
        wakeUp();
        if (!m_initialized) return;
        // SoftAP mode: left panel is a logo slot (no portal QR). Instructions via setWifiApSsid().
        m_dashboard.setFooterSetupHint(pairingCodeOrUrl);
        m_qr.updatePairing(pairingCodeOrUrl);
        m_qr.load();
        syncActiveAnimations();
        lv_timer_handler();
    }

    void showPairQr(const char* pairUrl, const char* homeWifiSsid = nullptr,
                    bool cloudReady = true, bool mqttAuthMissing = false,
                    const char* manualCode = nullptr) override {
        wakeUp();
        if (!m_initialized) return;
        m_modals.hideWifiReconnecting();
        m_qr.showPairInstructions(homeWifiSsid, cloudReady, mqttAuthMissing);
        m_dashboard.setFooterSetupHint(pairUrl);
        m_qr.updatePairing(pairUrl, manualCode);
        m_qr.load();
        syncActiveAnimations();
        lv_timer_handler();
    }

    void setPairCloudStatus(bool cloudReady, bool mqttAuthMissing = false) override {
        wakeUp();
        if (!m_initialized) return;
        m_qr.setPairCloudStatus(cloudReady, mqttAuthMissing);
        lv_timer_handler();
    }

    void setPairingState(bool paired, const char* phoneName = nullptr) override {
        wakeUp();
        m_isPaired = paired;
        if (phoneName && phoneName[0]) {
            tappyheroes::ascii::copyAscii(m_pairedPhoneName, sizeof(m_pairedPhoneName), phoneName);
        } else {
            m_pairedPhoneName[0] = '\0';
        }
        if (!paired) {
            m_activeParentsState = hal::ActiveParentsDisplayState{};
        } else {
            if (m_activeParentsState.pairedCount == 0) m_activeParentsState.pairedCount = 1;
            m_activeParentsState.seats[0].paired = true;
            if (m_pairedPhoneName[0]) {
                tappyheroes::ascii::copyAscii(m_activeParentsState.seats[0].name,
                                              sizeof(m_activeParentsState.seats[0].name), m_pairedPhoneName);
            }
        }
        if (m_initialized) {
            m_loading.setPairingState(m_isPaired, m_pairedPhoneName);
            m_qr.setPairingState(m_isPaired, m_pairedPhoneName);
            m_standby.setPairingState(m_isPaired, m_pairedPhoneName);
            lv_timer_handler();
        }
    }

    void setActiveParentsState(const hal::ActiveParentsDisplayState& state) override {
        m_activeParentsState = state;
        m_isPaired = (state.pairedCount > 0);
        if (state.seats[0].paired && state.seats[0].name[0]) {
            tappyheroes::ascii::copyAscii(m_pairedPhoneName, sizeof(m_pairedPhoneName), state.seats[0].name);
        } else if (state.seats[1].paired && state.seats[1].name[0]) {
            tappyheroes::ascii::copyAscii(m_pairedPhoneName, sizeof(m_pairedPhoneName), state.seats[1].name);
        } else {
            m_pairedPhoneName[0] = '\0';
        }
        if (m_initialized) {
            m_loading.setActiveParentsState(m_activeParentsState);
            m_qr.setActiveParentsState(m_activeParentsState);
            m_standby.setActiveParentsState(m_activeParentsState);
            lv_timer_handler();
        }
    }

    void requestShowPairQr() override {
        wakeUp();
        notifyActivity();
        if (m_initialized) {
            m_qr.load();
            syncActiveAnimations();
            lv_timer_handler();
        }
    }

    void showQrScreen() override {
        wakeUp();
        m_qr.load();
        syncActiveAnimations();
        lv_timer_handler();
    }

    void showSplashScreen() override {
        wakeUp();
        m_splash.load();
        syncActiveAnimations();
        lv_timer_handler();
    }

    void showSplashStatus(const char* statusText) override {
        wakeUp();
        if (!m_initialized || !m_splash.screen()) return;
        m_splash.load();
        m_splash.setStatus(statusText);
        syncActiveAnimations();
        lv_timer_handler();
    }

    void showBandScannedNotice(const char* uid) override {
        wakeUp();
        m_modals.showBandNotice(uid);
        syncActiveAnimations();
    }

    void setBacklightBrightness(uint8_t brightness) override {
        if (brightness > 0) {
            if (m_isEnergySaving) {
                m_wokeFromEnergySaving = true;
                m_loading.refreshWhenLabels();
            }
            m_savedBrightness = brightness;
            m_isEnergySaving = false;
        } else {
            m_isEnergySaving = true;
        }
        if (m_tft) m_tft->setBrightness(brightness);
        syncActiveAnimations();
    }

    void showOtaProgress(uint8_t progressPercent, const char* statusMsg) override {
        // Must wake first — energy-saving leaves brightness at 0; otherwise the
        // Magic upgrade overlay updates on a black glass and looks like "no UI".
        wakeUp();
        m_modals.showOtaProgress(progressPercent, statusMsg);
        syncActiveAnimations();
        lv_timer_handler();
        // Second tick so LovyanGFX flush completes before a long blocking HTTPS read.
        lv_timer_handler();
    }

    void hideOtaProgress() override {
        m_modals.hideOtaProgress();
        syncActiveAnimations();
        lv_timer_handler();
    }

    bool isOtaProgressActive() const override { return m_modals.isOtaProgressActive(); }

    void update() override {
        syncActiveAnimations();
        lv_timer_handler();
    }

private:
    static void inactivityTimerCallback(lv_timer_t* timer) {
        auto* self = static_cast<LvglDisplayAdapter*>(timer->user_data);
        if (!self || !self->m_initialized) return;

        if (self->m_splash.hasTimer() || self->isModalActive() ||
            self->m_qr.isActive() || self->m_splash.isActive()) {
            self->m_lastActivityMs = millis();
            return;
        }

        uint32_t now = millis();
        uint32_t elapsed = now - self->m_lastActivityMs;

        if (self->m_quietTime) {
            // Quiet Time (10 PM - 6 AM): quickly return to Loading & sleep backlight after 10s of inactivity
            if (elapsed >= 10000) {
                if (self->m_dashboard.isActive() || self->m_standby.isActive() || self->m_collection.isActive()) {
                    self->transitionToLoading();
                }
                if (!self->m_isEnergySaving) {
                    TH_LOGLN("[Display] Quiet Time inactivity timeout -> screen sleeping (backlight OFF)");
                    self->m_isEnergySaving = true;
                    if (self->m_tft) self->m_tft->setBrightness(0);
                    self->syncActiveAnimations();
                }
                self->m_lastActivityMs = millis();
            }
            return;
        }

        if (self->m_dashboard.isActive()) {
            if (elapsed >= DASHBOARD_TIMEOUT_MS) {
                TH_LOGLN("[Display] Dashboard inactive for 3m -> Auto-timeout returning to Hero Standby");
                self->transitionToStandby();
                self->m_lastActivityMs = millis();
            }
        } else if (self->m_standby.isActive()) {
            if (elapsed >= HERO_STANDBY_TIMEOUT_MS) {
                TH_LOGLN("[Display] Hero Standby inactive for 3m -> Auto-timeout returning to Hero Loading Screen");
                self->transitionToLoading();
                self->m_lastActivityMs = millis();
            }
        } else if (self->m_collection.isActive()) {
            if (elapsed >= COLLECTION_TIMEOUT_MS) {
                TH_LOGLN("[Display] Collection inactive for 3m -> returning to household board");
                self->transitionToLoading();
                self->m_lastActivityMs = millis();
            }
        } else if (self->m_loading.isActive()) {
            if (!self->m_isEnergySaving && elapsed >= LOADING_TIMEOUT_MS) {
                TH_LOGLN("[Display] Hero Loading Screen inactive for 30s -> Entering Power Saving Mode (Backlight OFF)");
                self->m_isEnergySaving = true;
                if (self->m_tft) self->m_tft->setBrightness(0);
                self->syncActiveAnimations();
            }
        }
    }

    LGFX* m_tft;
    uint8_t m_backlightPin;
    domain::IHeroRegistry* m_heroRegistry;
    hal::IAudioEngine* m_audio;
    bool m_initialized;
    uint32_t m_lastActivityMs;
    bool m_isEnergySaving;
    bool m_wokeFromEnergySaving = false;
    bool m_returnedToLoading = false;
    bool m_standbyReadyQuestTap = false;
    bool m_isPaired = false;
    char m_pairedPhoneName[48]{};
    hal::ActiveParentsDisplayState m_activeParentsState{};
    uint8_t m_savedBrightness;
    static constexpr uint8_t kNightQuietBrightness = 25;
    bool m_quietTime = false;
    lv_timer_t* m_inactivityTimer;
    QuestTapCallback m_questCallback;
    domain::HeroProfile m_cachedHero;

    scenes::LoadingScene m_loading;
    scenes::CollectionScene m_collection;
    scenes::SplashScene m_splash;
    scenes::QrSetupScene m_qr;
    scenes::StandbyScene m_standby;
    scenes::DashboardScene m_dashboard;
    scenes::OverlayModals m_modals;

    /// Evolution plate descriptor — `data` points at coordinator slab payload (not owned).
    lv_img_dsc_t m_evoImgDsc{};
    bool m_evoPlateBound = false;

    /// Per-kid avatar slots (split Executing) — peek store L1 bytes.
    static constexpr uint8_t kMaxAvatarSlots = 4;
    lv_img_dsc_t m_avatarDsc[kMaxAvatarSlots]{};
    bool m_avatarBound[kMaxAvatarSlots]{};

    /// Collection grid plates (archived L1s for one kid).
    static constexpr uint8_t kMaxCollectionSlots = scenes::CollectionScene::kMaxPlates;
    lv_img_dsc_t m_collectionDsc[kMaxCollectionSlots]{};
    bool m_collectionBound[kMaxCollectionSlots]{};
    bool m_collectionKidTapPending = false;
    char m_pendingCollectionChildId[40]{};
    /// Two-step grown-up Forget phone (clock long-press ×2).
    uint32_t m_forgetPhoneArmUntilMs = 0;
    bool m_forgetPhoneConfirmPending = false;
    /// Grown-up Menu / Wi-Fi reconnecting flags consumed on Core 1.
    bool m_changeWifiPending = false;
    bool m_glassUnpairPending = false;
    bool m_glassFactoryResetPending = false;
    /// SoftAP / Pair "hold to skip" — main loop enforces unpaired → Pair QR.
    bool m_setupSkipPending = false;

    scenes::kid::ThemeMode m_themeMode = scenes::kid::ThemeMode::Day;
    bool m_manualThemeOverride = false;
    int8_t m_lastAutoIsNight = -1;
    uint8_t m_lastAnimStateKey = 0xFF;

    void syncActiveAnimations(bool force = false) {
        if (!m_initialized && !force) return;
        lv_obj_t* act = lv_scr_act();
        uint8_t scrIdx = 0;
        if (act && act == m_loading.screen()) scrIdx = 1;
        else if (act && act == m_collection.screen()) scrIdx = 2;
        else if (act && act == m_qr.screen()) scrIdx = 3;
        else if (act && act == m_splash.screen()) scrIdx = 4;
        else if (act && act == m_standby.screen()) scrIdx = 5;
        else if (act && act == m_dashboard.screen()) scrIdx = 6;

        const bool modalActive = m_modals.isAnyActive();
        const bool awake = !m_isEnergySaving;
        const uint8_t key = static_cast<uint8_t>((awake ? 1u : 0u) |
                                                 (modalActive ? 2u : 0u) |
                                                 (scrIdx << 2));
        if (!force && key == m_lastAnimStateKey) return;
        m_lastAnimStateKey = key;

        m_loading.setAmbientActive(awake && !modalActive && scrIdx == 1);
        m_collection.setAmbientActive(awake && !modalActive && scrIdx == 2);
        m_qr.setAmbientActive(awake && !modalActive && scrIdx == 3);
        m_splash.setAmbientActive(awake && !modalActive && scrIdx == 4);
        m_standby.setAmbientActive(awake && !modalActive && scrIdx == 5);
        m_dashboard.setAmbientActive(awake && !modalActive && scrIdx == 6);
        m_modals.setAwake(awake);
    }

    void applyThemeToAllScenes(scenes::kid::ThemeMode mode) {
        scenes::kid::setActiveTheme(mode);
        m_loading.applyTheme(mode);
        m_collection.applyTheme(mode);
        m_modals.applyTheme(mode);
        m_qr.applyTheme(mode);
        m_splash.applyTheme(mode);
        m_standby.applyTheme(mode);
        m_dashboard.applyTheme(mode);
    }
};

} // namespace tappyheroes::adapters
