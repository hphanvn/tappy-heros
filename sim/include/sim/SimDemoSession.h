// =============================================================================
// Demo household session for the desktop hub simulator.
// Keyboard "N" simulates an NFC Quest Band tap (glass taps never wake the hero).
// =============================================================================
#pragma once

#include "adapters/LvglDisplayAdapter.h"
#include "adapters/StaticHeroRegistry.h"
#include "domain/HeroEntities.h"
#include "hal/IAudioEngine.h"
#include "board/Log.h"
#include <cstring>

namespace tappyheroes::sim {

class SimDemoSession {
public:
    SimDemoSession(adapters::LvglDisplayAdapter& display,
                   adapters::StaticHeroRegistry& heroes,
                   hal::IAudioEngine& audio)
        : m_display(display), m_heroes(heroes), m_audio(audio) {}

    /// Simulate a physical Quest Band NFC tap → Standby + nest + Dashboard binds.
    void simulateBandTap() {
        TH_LOGLN("[Sim] NFC Quest Band tap (simulated)");
        m_audio.playCue(hal::AudioCue::HERO_TAG_SCAN);
        m_display.notifyActivity();
        if (m_display.isEnergySaving()) {
            m_display.wakeUp();
        }

        m_heroes.initialize();
        m_heroes.setActiveHero(101);
        // Companion buddy art only — no cosmetic loot / near-miss / evolve fantasy.
        m_display.applyStandbyHeroType("dragon", 1, nullptr);

        domain::HeroProfile hero =
            domain::HeroProfile::createDefault(101, "Ignis the Baby Dragon");
        hero.level = 1;
        hero.currentXp = 120;

        m_display.prepareDashboardForChild("Leo", 120, 80, "Movie Night");
        m_display.bindDashboardQuestRow(0, "Brush teeth", "Now", 15, false);
        m_display.bindDashboardQuestRow(1, "Make bed", "In 20 min", 10, false);
        m_display.bindDashboardQuestRow(2, "Feed the cat", "Done", 10, true);
        m_display.setDashboardNextQuestPulse(true);

        const uint32_t nowEpoch = 1'700'000'000u;
        m_display.bindStandbyNextQuest("Brush teeth", nowEpoch + 60, nowEpoch);

        m_display.showCharacterStandby(hero);
    }

    void showCelebration() {
        m_display.showCelebrationScreen("Brush teeth", 15, 1);
        m_audio.playCue(hal::AudioCue::QUEST_COMPLETE);
    }

    void showQuestExecuting() {
        m_display.showQuestActiveScreen("Leo", "Brush teeth", 15, true, 90, true);
    }

    void showPairQr() {
        m_display.showPairQr("https://tappyheroes.app/pair?hub=SIM-HUB-1", "HomeWiFi");
    }

    void showWifiSetup() {
        m_display.setWifiApSsid("Kiddoji-Setup-AB");
        m_display.showWifiSetupQr("http://192.168.4.1");
    }

    void showLoading() { m_display.transitionToLoading(); }
    void showCooldown() { m_display.showCooldownNotice("Brush teeth", 3600); }
    void showMissed() { m_display.showQuestMissedScreen("Brush teeth"); }

    void cycleHero() {
        // Stock buddy only (dragon / Ignis). Creature picker retired.
        m_heroIdx = 0;
        m_display.applyStandbyHeroType("dragon", 1, nullptr);
        domain::HeroProfile hero = domain::HeroProfile::createDefault(101, "dragon");
        m_display.showCharacterStandby(hero);
    }

private:
    adapters::LvglDisplayAdapter& m_display;
    adapters::StaticHeroRegistry& m_heroes;
    hal::IAudioEngine& m_audio;
    int m_heroIdx = 0;
};

} // namespace tappyheroes::sim
