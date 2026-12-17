// =============================================================================
// Tappy Heroes — HAL Port: IDisplayEngine
// Abstract interface for Display rendering & Touch feedback
// =============================================================================
#pragma once

#include "domain/HeroEntities.h"
#include <cstdint>

namespace tappyheroes::hal {

/// One kid's Executing tile on a split glass (ring + buddy + name + countdown).
struct QuestActivePane {
    char childName[40]{};
    uint32_t remainingSec = 0;
    /// Original window length (deadline − activated). Keeps the ring from refilling
    /// when dual panes collapse to one remaining kid.
    uint32_t totalSec = 0;
    /// Optional buddy art (lv_img_dsc_t*) drawn in the ring center.
    const void* avatarImg = nullptr;
};

/// Live status for one parent seat shown in the Hub top-left HUD.
struct ParentSeatDisplayInfo {
    char name[48]{};
    bool paired = false;
    bool online = false;
    bool editing = false;
};

/// Dual-parent live presence summary for the Hub top-left HUD (max 2 seats).
struct ActiveParentsDisplayState {
    uint8_t pairedCount = 0;
    ParentSeatDisplayInfo seats[2]{};
};

class IDisplayEngine {
public:
    virtual ~IDisplayEngine() = default;

    /// Initializes display panel, backlight PWM, and touch controller
    virtual bool initialize() = 0;

    /// Displays chore completion celebration animation.
    /// Nest Home v2: kid glass shows quest name only — pointsEarned is ignored for copy.
    /// heroStage 1..5 kept for API compat; buddy uses a single mascot frame.
    /// Muse Evolution: when a Geared plate is already bound, celebration shows that art;
    /// optional congratsLine is the AI subtitle under the quest name.
    virtual void showCelebrationScreen(const char* taskName, uint32_t pointsEarned,
                                       uint8_t heroStage = 0,
                                       const char* congratsLine = nullptr) = 0;

    /// Optional celebrate subtitle (e.g. cohort: "Leo done — Mia still going!").
    virtual void setCelebrationDetail(const char* body) { (void)body; }

    /// Displays gentle "time's up" feedback when the Executing window expires
    virtual void showQuestMissedScreen(const char* questName) { (void)questName; }

    /// Displays Hero Avatar status, level, and XP bar
    virtual void showHeroDashboard(const domain::HeroProfile& hero) = 0;

    /// Displays the Standby Character Screen (Black background with interactive hero avatar)
    virtual void showCharacterStandby(const domain::HeroProfile& hero) = 0;

    /// Displays the Hero Loading / Idle Screen (Forge anvil with "Tap your Hero Band to begin")
    virtual void showHeroLoadingScreen() {}

    /// Updates boot/idle loading status copy (e.g. "Waiting for Sync...")
    virtual void setLoadingStatusText(const char* statusText) { (void)statusText; }

    /// Household board (Idle): wall clock base (UTC epoch + tz minutes east of UTC).
    /// When phone_local_clock is active this may be civil-local epoch with tz=0.
    virtual void setLoadingClock(uint32_t utcEpoch, int16_t tzOffsetMinutes) {
        (void)utcEpoch;
        (void)tzOffsetMinutes;
    }

    /// Household board: UTC base for "in N hours" countdown (always true UTC / SNTP).
    /// Kept separate from setLoadingClock so phone-local civil clock cannot skew deltas.
    virtual void setLoadingTimingUtc(uint32_t utcEpoch) { (void)utcEpoch; }

    /// Household board: clear per-kid next-quest rows.
    virtual void clearLoadingKidRows() {}

    /// Household board: bind one kid tile (index 0..3) with a real upcoming quest.
    /// avatarImg optional — null hides avatar (no mystery/stock chibi filler).
    /// childId optional — enables name-tap → Collection when non-empty.
    /// questStartEpoch optional — UTC start; when non-zero the glass recomputes
    /// "in N hours" from setLoadingTimingUtc without waiting for phone sync.
    virtual void bindLoadingKidRow(uint8_t index, const char* kidName, const char* questName,
                                   const char* whenLabel, bool dueNow,
                                   const void* avatarImg = nullptr,
                                   const char* childId = nullptr,
                                   uint32_t questStartEpoch = 0) {
        (void)index;
        (void)kidName;
        (void)questName;
        (void)whenLabel;
        (void)dueNow;
        (void)avatarImg;
        (void)childId;
        (void)questStartEpoch;
    }

    /// Collection: show archived adventure-art grid for one kid.
    virtual void showCollectionScreen(const char* kidName) { (void)kidName; }
    virtual void clearCollectionPlates() {}
    /// Collection footer treat trail fill 0..100 (graphic only — no numbers on glass).
    virtual void setCollectionTreatProgress(uint8_t percent) { (void)percent; }
    /// Bind THIMG1 into collection slot (0..15). Returns lv_img_dsc_t* or nullptr.
    virtual const void* bindCollectionThimg1Slot(uint8_t slot, const uint8_t* thimg1, size_t len) {
        (void)slot;
        (void)thimg1;
        (void)len;
        return nullptr;
    }
    virtual void bindCollectionPlate(uint8_t index, const void* avatarImg) {
        (void)index;
        (void)avatarImg;
    }
    virtual bool isCollectionScreenActive() const { return false; }
    /// Empty pedestal for a pack pet whose plate is still downloading / retrying.
    virtual void bindCollectionPlaceholder(uint8_t index) { (void)index; }
    /// Resting spotlight (halo + gentle zoom) on the active Pet Arena companion.
    virtual void setCollectionSpotlight(uint8_t index) { (void)index; }

    /// Household name tap pending (consume clears). Out buffer gets childId.
    virtual bool consumeCollectionKidTap(char* outChildId, size_t outLen) {
        (void)outChildId;
        (void)outLen;
        return false;
    }

    /// Grown-up confirmed Forget phone (second long-press on clock). Consume clears.
    virtual bool consumeForgetPhoneConfirm() { return false; }

    /// Shows optional Quest peek (legacy Dashboard). Nest Home v2 demotes this;
    /// points args are ignored on kid glass.
    virtual void showDashboardForChild(const char* childName,
                                       uint32_t currentPoints,
                                       uint32_t pointsToNextReward,
                                       const char* nextRewardName) {
        (void)childName; (void)currentPoints; (void)pointsToNextReward; (void)nextRewardName;
    }

    /// Binds Quest peek chrome for a child WITHOUT loading the screen (NFC → Nest prep).
    virtual void prepareDashboardForChild(const char* childName,
                                          uint32_t currentPoints,
                                          uint32_t pointsToNextReward,
                                          const char* nextRewardName) {
        (void)childName; (void)currentPoints; (void)pointsToNextReward; (void)nextRewardName;
    }

    /// Binds one non-clickable quest row on the Dashboard (index 0..2).
    /// Pass empty questName to hide the row (blank task list).
    virtual void bindDashboardQuestRow(uint8_t index, const char* questName,
                                       const char* timingLabel, uint32_t points,
                                       bool completed) {
        (void)index; (void)questName; (void)timingLabel; (void)points; (void)completed;
    }

    /// Soft-flash the top Dashboard quest card (~2s cycle) when it is the next quest.
    virtual void setDashboardNextQuestPulse(bool enabled) { (void)enabled; }

    /// Hero Character / Standby: "Your next quest" + kid-friendly time-until.
    virtual void bindStandbyNextQuest(const char* questName, uint32_t startTime, uint32_t nowEpoch) {
        (void)questName; (void)startTime; (void)nowEpoch;
    }

    /// Resolve standby art by hero_type slug. Unknown / empty → "Character pending".
    virtual void applyStandbyHeroType(const char* heroType) { (void)heroType; }

    /**
     * Bind a THIMG1 RGB565 or RGB565A8 plate over Standby character art (Hero Evolution).
     * RGB565A8 maps to LV_IMG_CF_TRUE_COLOR_ALPHA so adventure art blends on the hub scene.
     * `thimg1` must remain valid until clearEvolutionPlate / next bind.
     * Returns false if unsupported or invalid container.
     */
    virtual bool bindEvolutionThimg1(const uint8_t* thimg1, size_t len) {
        (void)thimg1;
        (void)len;
        return false;
    }

    /**
     * Bind a THIMG1 RGB565 or RGB565A8 plate into an avatar slot (0..3) for
     * split Executing rings. Returns lv_img_dsc_t* or nullptr. `thimg1` must stay
     * valid while the avatar is shown (typically EvolutionAssetStore peek data).
     */
    virtual const void* bindAvatarThimg1Slot(uint8_t slot, const uint8_t* thimg1, size_t len) {
        (void)slot;
        (void)thimg1;
        (void)len;
        return nullptr;
    }

    /// Restore stock hero art (clears evolution plate overlay).
    virtual void clearEvolutionPlate() {}

    /// Stage-aware standby (1..5) + optional equipped cosmetic label (no overlay bitmap required).
    virtual void applyStandbyHeroType(const char* heroType, uint8_t heroStage,
                                      const char* activeItem) {
        (void)heroStage;
        (void)activeItem;
        applyStandbyHeroType(heroType);
    }

    /// Weekend boss HUD on Standby / Dashboard (kid voice).
    /// episodeTitle may be null; defeated shows banished copy.
    virtual void setWeekendBossHud(bool active, const char* name, uint32_t hp, uint32_t hpMax,
                                   bool combo, const char* episodeTitle = nullptr,
                                   bool defeated = false) {
        (void)active; (void)name; (void)hp; (void)hpMax; (void)combo;
        (void)episodeTitle; (void)defeated;
    }

    /// Kid Banished party after weekend combo quest is won.
    virtual void showBossBanishedScreen(const char* teamCopy) { (void)teamCopy; }

    /// Full-screen Quest Executing countdown (estimate window). Must NOT show Quest Complete.
    /// Adapter arms a local LVGL 1 Hz ring tick; remainingSec is the arm snapshot.
    /// originalTotalSec is the full window (deadline − activated); pass it so celebration
    /// hide → re-show and dual→solo do not refill the Power Ring.
    /// When showHeroAvatar is false (due-quest alarm from Loading), show the kid name only —
    /// no per-child hero art in the Power Ring.
    virtual void showQuestActiveScreen(const char* childName, const char* questName,
                                       uint32_t points, bool hasVoiceNote,
                                       uint32_t remainingSec = 0,
                                       bool showHeroAvatar = true,
                                       const void* avatarImg = nullptr,
                                       uint32_t originalTotalSec = 0) {
        (void)childName; (void)questName; (void)points; (void)hasVoiceNote;
        (void)remainingSec; (void)showHeroAvatar; (void)avatarImg;
        (void)originalTotalSec;
    }

    /// Split Executing glass for 2..4 unrelated dues — ring + name + MM:SS only.
    virtual void showQuestActivePanes(const QuestActivePane* panes, size_t count) {
        (void)panes;
        (void)count;
    }

    /// Displays cooldown lockout notice screen
    virtual void showCooldownNotice(const char* taskName, uint32_t remainingSec) = 0;

    /// Displays notice when an unregistered Quest Band is tapped
    virtual void showBandScannedNotice(const char* uid) {}

    /// SoftAP Wi-Fi setup screen (SoftAP must already be broadcasting).
    virtual void showWifiSetupQr(const char* pairingCode) = 0;

    /// Shows QR setup modal during SoftAP onboarding, encoding Wi-Fi credentials.
    virtual void showSoftApQr(const char* wifiQr, const char* ssid = nullptr, const char* pin = nullptr) {
        (void)ssid;
        (void)pin;
        showWifiSetupQr(wifiQr);
    }

    /// Displays non-stranding Wi-Fi reconnecting banner with an optional "Change Wi-Fi" button.
    virtual void showWifiReconnecting(const char* ssid = nullptr, bool showChangeWifiBtn = true) {
        (void)ssid;
        (void)showChangeWifiBtn;
    }

    /// Pair-phone ownership QR (hub already on home Wi-Fi; SoftAP is off).
    /// Optional `homeWifiSsid` is shown on the Pair screen so parents can confirm the network.
    /// `cloudReady` / `mqttAuthMissing` control the subtitle (do not remint the QR).
    virtual void showPairQr(const char* pairUrl, const char* homeWifiSsid = nullptr,
                            bool cloudReady = true, bool mqttAuthMissing = false,
                            const char* manualCode = nullptr) {
        (void)homeWifiSsid;
        (void)cloudReady;
        (void)mqttAuthMissing;
        (void)manualCode;
        showWifiSetupQr(pairUrl);
    }

    /// Updates Pair-screen cloud status without reminting the claim QR/nonce.
    virtual void setPairCloudStatus(bool cloudReady, bool mqttAuthMissing = false) {
        (void)cloudReady;
        (void)mqttAuthMissing;
    }

    /// Updates display with current pairing state and friendly phone name.
    virtual void setPairingState(bool paired, const char* phoneName = nullptr) {
        (void)paired;
        (void)phoneName;
    }

    /// Updates display with live dual-parent presence and active editor status.
    virtual void setActiveParentsState(const ActiveParentsDisplayState& state) {
        const char* fallbackName = state.seats[0].paired ? state.seats[0].name : nullptr;
        setPairingState(state.pairedCount > 0, fallbackName);
    }

    /// Shows the QR code onboarding screen
    virtual void showQrScreen() {}

    /// Shows the splash screen
    virtual void showSplashScreen() {}

    /// Displays dynamic connection status text on the splash screen
    virtual void showSplashStatus(const char* statusText) {}

    /// Transitions to the Hero Loading / Idle Screen
    virtual void transitionToLoading() {}

    /// Controls backlight brightness level (0 = off, 255 = max)
    virtual void setBacklightBrightness(uint8_t brightness) = 0;

    /// Displays Over-The-Air firmware upgrade progress screen
    virtual void showOtaProgress(uint8_t progressPercent, const char* statusMsg) {}

    /// Hides the OTA screen upon completion or cancellation
    virtual void hideOtaProgress() {}

    /// True while the Magic OTA overlay owns the glass (Executing must not cover it).
    virtual bool isOtaProgressActive() const { return false; }

    /// Wakes up the display from energy saving mode
    virtual void wakeUp() {}

    /// Notifies the display of user or system activity to reset inactivity timers
    virtual void notifyActivity() {}

    /// Controls quiet time / automatic bedtime sleep mode (10 PM - 6 AM).
    virtual void setQuietTime(bool active) {}
    virtual bool isQuietTime() const { return false; }

    /// Checks if the display is currently in energy saving mode (backlight off)
    virtual bool isEnergySaving() const { return false; }

    /// True once after backlight wake from energy saving (consume clears).
    /// Coordinator rebinds household "in N hours" from hub clock — no phone needed.
    virtual bool consumeWokeFromEnergySaving() { return false; }

    /// Checks if the Hero Loading / Idle screen is currently active
    virtual bool isLoadingScreenActive() const { return false; }

    /// Pair-claim QR panel is showing (unpaired / reclaim). SoftAP logo mode is false.
    virtual bool isPairQrScreenActive() const { return false; }

    /// Grown-up held SoftAP/Pair screen — consume once in the main loop.
    virtual bool consumeSetupSkipRequest() { return false; }

    /// Grown-up requested Wi-Fi change from status menu / reconnecting screen (keeps pairing).
    virtual bool consumeChangeWifiRequest() { return false; }

    /// Grown-up requested phone unpair from Grown-Up Menu (keeps Wi-Fi).
    virtual bool consumeGlassUnpairRequest() { return false; }

    /// Grown-up held Factory Reset from Grown-Up Menu (erases household + Wi-Fi).
    virtual bool consumeGlassFactoryResetRequest() { return false; }

    /// True once after Standby/Dashboard auto-timeout returns to Loading (consume clears).
    /// Coordinator uses this to clear the band session so sync cannot reopen Standby.
    virtual bool consumeReturnedToLoading() { return false; }

    /// Standby glass tap while next quest shows "Ready now" — coordinator should open Executing.
    virtual bool consumeStandbyReadyQuestTap() { return false; }

    /// Periodic tick for UI animations and event processing
    virtual void update() = 0;
};

} // namespace tappyheroes::hal

