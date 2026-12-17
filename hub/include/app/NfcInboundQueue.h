// =============================================================================
// Tappy Heroes — NFC inbound queue (copy UID off t_nfc_scan; process on Core 1 loop)
// Prevents t_nfc_scan stack canary from ChildProfile / chore / MQTT publish work.
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>

#if defined(ARDUINO) || defined(ESP_PLATFORM)
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#endif

namespace tappyheroes::app {

struct NfcInboundEvent {
    uint8_t uid[7]{};
    uint8_t uidLength = 0;
    uint32_t epoch = 0;
};

class NfcInboundQueue {
public:
    static constexpr size_t kDepth = 4;

    bool begin() {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) {
            m_queue = xQueueCreate(kDepth, sizeof(NfcInboundEvent));
        }
        return m_queue != nullptr;
#else
        return true;
#endif
    }

    bool enqueue(const uint8_t* uid, uint8_t uidLength, uint32_t epoch) {
        if (!uid || uidLength == 0 || uidLength > sizeof(NfcInboundEvent::uid)) return false;

        NfcInboundEvent ev{};
        std::memcpy(ev.uid, uid, uidLength);
        ev.uidLength = uidLength;
        ev.epoch = epoch;

#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) return false;
        return xQueueSend(m_queue, &ev, 0) == pdTRUE;
#else
        if (m_count >= kDepth) return false;
        m_ring[m_count++] = ev;
        return true;
#endif
    }

    bool dequeue(NfcInboundEvent& out) {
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

    bool hasPending() const {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        return m_queue && uxQueueMessagesWaiting(m_queue) > 0;
#else
        return m_count > 0;
#endif
    }

private:
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    QueueHandle_t m_queue = nullptr;
#else
    NfcInboundEvent m_ring[kDepth]{};
    size_t m_count = 0;
#endif
};

} // namespace tappyheroes::app
