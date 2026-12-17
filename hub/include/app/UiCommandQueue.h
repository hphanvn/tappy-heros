// =============================================================================
// Tappy Heroes — UI command queue (marshal LVGL updates onto the Core 1 loop)
// MQTT / NFC / quest-scheduler tasks must NEVER call LVGL directly.
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>

#if defined(ARDUINO) || defined(ESP_PLATFORM)
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#endif

namespace tappyheroes::app {

enum class UiCommandType : uint8_t {
    None = 0,
    SetLoadingText,
    ShowLoading,
    BootGateOpened,   // loading screen + "Tap your Quest Band"
    RefreshBootStatus, // pull label from AppState on the UI thread
    ShowDashboard,     // focused child — render from AppState on UI thread
    ShowQuestActive,
    ShowCelebration,
    ShowQuestMissed,
    ShowCooldown,
    ShowBandNotice,
    ShowHeroDashboard,
    ShowStandby,
    ShowCollection, // textA = childId
    RefreshActiveParents,
};

struct UiCommand {
    UiCommandType type = UiCommandType::None;
    char textA[64]{};
    char textB[64]{};
    uint32_t u0 = 0;
    uint32_t u1 = 0;
    bool flag = false;

    static UiCommand make(UiCommandType t) {
        UiCommand c{};
        c.type = t;
        return c;
    }

    static UiCommand loadingText(const char* text) {
        UiCommand c = make(UiCommandType::SetLoadingText);
        if (text) {
            std::strncpy(c.textA, text, sizeof(c.textA) - 1);
        }
        return c;
    }

    /// flag = hasVoice. u1 bit31 = hide hero avatar (multi-kid same-reminder cohort).
    /// u0 = points (full uint32 — parent pool allows up to 100k per quest).
    static UiCommand questActive(const char* childName, const char* questName,
                                 uint32_t points, bool hasVoice,
                                 uint32_t remainingSec = 0,
                                 bool showHeroAvatar = true) {
        UiCommand c = make(UiCommandType::ShowQuestActive);
        if (childName) std::strncpy(c.textA, childName, sizeof(c.textA) - 1);
        if (questName) std::strncpy(c.textB, questName, sizeof(c.textB) - 1);
        c.u0 = points;
        c.u1 = (remainingSec & 0x7FFFFFFFu) | (showHeroAvatar ? 0u : (1u << 31));
        c.flag = hasVoice;
        return c;
    }

    static UiCommand celebration(const char* name, uint32_t points, uint8_t heroStage = 0,
                                 const char* congratsLine = nullptr) {
        UiCommand c = make(UiCommandType::ShowCelebration);
        if (name) std::strncpy(c.textA, name, sizeof(c.textA) - 1);
        if (congratsLine && congratsLine[0]) {
            std::strncpy(c.textB, congratsLine, sizeof(c.textB) - 1);
        }
        c.u0 = points;
        c.u1 = heroStage; // 0 → display uses last applied stage cache
        return c;
    }

    static UiCommand questMissed(const char* questName) {
        UiCommand c = make(UiCommandType::ShowQuestMissed);
        if (questName) std::strncpy(c.textA, questName, sizeof(c.textA) - 1);
        return c;
    }

    static UiCommand cooldown(const char* name, uint32_t remainingSec) {
        UiCommand c = make(UiCommandType::ShowCooldown);
        if (name) std::strncpy(c.textA, name, sizeof(c.textA) - 1);
        c.u0 = remainingSec;
        return c;
    }

    static UiCommand bandNotice(const char* uid) {
        UiCommand c = make(UiCommandType::ShowBandNotice);
        if (uid) std::strncpy(c.textA, uid, sizeof(c.textA) - 1);
        return c;
    }

    /// Open Collection for one child (archived adventure-art L1 plates).
    static UiCommand collection(const char* childId) {
        UiCommand c = make(UiCommandType::ShowCollection);
        if (childId) std::strncpy(c.textA, childId, sizeof(c.textA) - 1);
        return c;
    }
};

class UiCommandQueue {
public:
    static constexpr size_t kDepth = 16;

    bool begin() {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) {
            m_queue = xQueueCreate(kDepth, sizeof(UiCommand));
        }
        return m_queue != nullptr;
#else
        return true;
#endif
    }

    bool enqueue(const UiCommand& cmd) {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) return false;
        // Non-blocking: drop if full rather than stall MQTT/NFC.
        return xQueueSend(m_queue, &cmd, 0) == pdTRUE;
#else
        if (m_count < kDepth) {
            m_ring[m_count++] = cmd;
            return true;
        }
        return false;
#endif
    }

    bool dequeue(UiCommand& out) {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) return false;
        return xQueueReceive(m_queue, &out, 0) == pdTRUE;
#else
        if (m_count == 0) return false;
        out = m_ring[0];
        for (size_t i = 1; i < m_count; ++i) m_ring[i - 1] = m_ring[i];
        --m_count;
        return true;
#endif
    }

private:
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    QueueHandle_t m_queue = nullptr;
#else
    UiCommand m_ring[kDepth]{};
    size_t m_count = 0;
#endif
};

} // namespace tappyheroes::app
