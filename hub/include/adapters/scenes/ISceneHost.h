// =============================================================================
// Tappy Heroes — Scene host interface (activity, navigation, audio, theme)
// =============================================================================
#pragma once

#include "adapters/scenes/KidTheme.h"
#include "hal/IAudioEngine.h"
#include "domain/IHeroRegistry.h"
#include <cstdint>

namespace tappyheroes::adapters::scenes {

/// Thin host surface scenes use for cross-cutting concerns.
/// Implemented by LvglDisplayAdapter (not a separate screen manager).
class ISceneHost {
public:
    virtual ~ISceneHost() = default;

    virtual void notifyActivity() = 0;
    virtual void requestTransitionToLoading() = 0;
    virtual void requestTransitionToStandby() = 0;
    virtual void requestTransitionToDashboard() = 0;
    /// Standby: next quest is due ("Ready now") — open Executing instead of Dashboard.
    virtual void requestActivateReadyQuest() { }

    virtual hal::IAudioEngine* audioEngine() = 0;
    virtual const domain::HeroDefinition* activeHeroDef() const = 0;

    /// Optional dashboard quest-card tap (hub quests are NFC-only; may be unused).
    virtual void onQuestCardTapped(uint8_t questIndex) = 0;

    /// Household board: kid tapped their name → open Collection for this childId.
    virtual void onKidNameTapped(const char* childId) { (void)childId; }

    /// Grown-up long-press on household clock — arm / confirm Forget phone (no MQTT).
    virtual void onGrownUpForgetPhoneHold() {}

    /// SoftAP / Pair QR "hold to skip" — main loop decides (unpaired must stay on Pair).
    virtual void onSetupLongPressSkip() { requestTransitionToLoading(); }

    /// Open Pair QR on glass (e.g. parent tapped Unpaired badge on household board).
    virtual void requestShowPairQr() {}

    /// Grown-up 3s long-press on status pill opens Grown-Up Menu overlay.
    virtual void onOpenGrownUpMenu() {}
    /// Grown-up selected "Change Wi-Fi" from menu / reconnecting screen (keeps pairing).
    virtual void onChangeWifiRequested() {}
    /// Grown-up selected "Unpair Phones" from menu (keeps Wi-Fi).
    virtual void onGlassUnpairRequested() {}
    /// Grown-up held "Factory Reset" from menu (erases household + Wi-Fi).
    virtual void onGlassFactoryResetRequested() {}

    /// Day / Night theme coordination across all scenes.
    virtual kid::ThemeMode currentTheme() const { return kid::activeTheme(); }
    virtual void onThemeToggleTapped() {}
    virtual void onLocalHourChanged(int hour24) { (void)hour24; }
};

} // namespace tappyheroes::adapters::scenes
