// =============================================================================
// Tappy Heroes — MQTT inbound queue (copy off mqtt_task; process on Core 1 loop)
// Prevents mqtt_task stack overflow from large HOUSEHOLD_STATE_SYNC parsing.
// =============================================================================
#pragma once

#include <cstdint>
#include <cstdlib>
#include <cstring>

#if defined(ARDUINO) || defined(ESP_PLATFORM)
#include <freertos/FreeRTOS.h>
#include <freertos/queue.h>
#else
#include <mutex>
#endif

namespace tappyheroes::app {

struct MqttInboundMessage {
    char topic[160]{};
    char* payload = nullptr; // heap-owned; freed by consumer
    size_t length = 0;
};

class MqttInboundQueue {
public:
    // Depth 6 absorbs bursts while saving internal RAM on non-PSRAM modules.
    static constexpr size_t kDepth = 6;

    bool begin() {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) {
            m_queue = xQueueCreate(kDepth, sizeof(MqttInboundMessage));
        }
        return m_queue != nullptr;
#else
        return true;
#endif
    }

    /// Copies topic + payload. Returns false if queue full or OOM (caller keeps ownership of src).
    bool enqueueCopy(const char* topic, const char* payload, size_t length) {
        if (!topic || !payload) return false;

        MqttInboundMessage msg{};
        std::strncpy(msg.topic, topic, sizeof(msg.topic) - 1);
        msg.topic[sizeof(msg.topic) - 1] = '\0';
#if defined(ESP_PLATFORM) || defined(ARDUINO_ARCH_ESP32)
        if (psramFound()) {
            msg.payload = static_cast<char*>(ps_malloc(length + 1));
        }
#endif
        if (!msg.payload) {
            msg.payload = static_cast<char*>(std::malloc(length + 1));
        }
        if (!msg.payload) return false;
        std::memcpy(msg.payload, payload, length);
        msg.payload[length] = '\0';
        msg.length = length;

#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) {
            std::free(msg.payload);
            return false;
        }
        if (xQueueSend(m_queue, &msg, 0) != pdTRUE) {
            std::free(msg.payload);
            return false;
        }
        return true;
#else
        // Desktop MQTT callbacks may run on a Paho worker thread.
        std::lock_guard<std::mutex> lock(m_mu);
        if (m_count >= kDepth) {
            std::free(msg.payload);
            return false;
        }
        m_ring[m_count++] = msg;
        return true;
#endif
    }

    /// Caller must free(out.payload) when done.
    bool dequeue(MqttInboundMessage& out) {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
        if (!m_queue) return false;
        return xQueueReceive(m_queue, &out, 0) == pdTRUE;
#else
        std::lock_guard<std::mutex> lock(m_mu);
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
    std::mutex m_mu;
    MqttInboundMessage m_ring[kDepth]{};
    size_t m_count = 0;
#endif
};

} // namespace tappyheroes::app
