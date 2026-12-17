// =============================================================================
// Desktop MQTTS adapter — same EMQX Cloud broker / topics as Esp32MqttCloudAdapter.
// Uses Eclipse Paho MQTT C (ssl://host:8883).
// =============================================================================
#pragma once

#include "hal/ICloudTransport.h"
#include "board/Log.h"
#include "sim/SimOtaEngine.h"

#include <MQTTClient.h>

#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstring>
#include <ctime>
#include <mutex>
#include <string>

namespace tappyheroes::sim {

class SimMqttCloudAdapter : public hal::ICloudTransport {
public:
    explicit SimMqttCloudAdapter(const char* householdId = "hh-1",
                                 const char* brokerUri =
                                     "mqtts://your-broker.emqxsl.com:8883",
                                 const char* hubId = "HF-HUB-SIMULATOR01") {
        std::strncpy(m_householdId, householdId ? householdId : "hh-1", sizeof(m_householdId) - 1);
        std::strncpy(m_brokerUri, brokerUri ? brokerUri : "", sizeof(m_brokerUri) - 1);
        std::strncpy(m_hubId, hubId ? hubId : "HF-HUB-SIMULATOR01", sizeof(m_hubId) - 1);
    }

    ~SimMqttCloudAdapter() override { disconnect(); }

    void setBrokerUri(const char* brokerUri) {
        if (!brokerUri || !brokerUri[0]) return;
        std::strncpy(m_brokerUri, brokerUri, sizeof(m_brokerUri) - 1);
        m_brokerUri[sizeof(m_brokerUri) - 1] = '\0';
    }

    void setCredentials(const char* username, const char* password) {
        std::strncpy(m_mqttUsername, username ? username : "", sizeof(m_mqttUsername) - 1);
        std::strncpy(m_mqttPassword, password ? password : "", sizeof(m_mqttPassword) - 1);
        m_mqttUsername[sizeof(m_mqttUsername) - 1] = '\0';
        m_mqttPassword[sizeof(m_mqttPassword) - 1] = '\0';
    }

    void setHubId(const char* hubId) {
        if (!hubId || !hubId[0]) return;
        std::strncpy(m_hubId, hubId, sizeof(m_hubId) - 1);
        m_hubId[sizeof(m_hubId) - 1] = '\0';
    }

    /// Desktop has no SoftAP — connect() ignores ssid/password and opens MQTTS.
    bool connect(const char* /*ssid*/, const char* /*password*/) override {
        m_wifiUp = true;
        return startMqtt();
    }

    void disconnect() override {
        std::lock_guard<std::mutex> lock(m_mu);
        if (m_client) {
            if (m_mqttConnected) {
                MQTTClient_disconnect(m_client, 1000);
            }
            MQTTClient_destroy(&m_client);
            m_client = nullptr;
        }
        m_mqttConnected = false;
    }

    bool isConnected() const override { return m_mqttConnected.load(); }
    bool isWifiConnected() const override { return m_wifiUp; }

    bool publishTelemetry(const char* topic, const char* jsonPayload) override {
        return publishTelemetry(topic, jsonPayload, 1);
    }

    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos) override {
        return publishTelemetry(topic, jsonPayload, qos, false);
    }

    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos, bool retain) override {
        if (!topic || !jsonPayload || !m_client || !m_mqttConnected) return false;
        MQTTClient_message pub = MQTTClient_message_initializer;
        pub.payload = const_cast<char*>(jsonPayload);
        pub.payloadlen = static_cast<int>(std::strlen(jsonPayload));
        pub.qos = qos;
        pub.retained = retain ? 1 : 0;
        MQTTClient_deliveryToken token = 0;
        std::lock_guard<std::mutex> lock(m_mu);
        const int rc = MQTTClient_publishMessage(m_client, topic, &pub, &token);
        if (rc != MQTTCLIENT_SUCCESS) {
            TH_LOGF("[SimMqtt] publish failed rc=%d topic=%s\n", rc, topic);
            return false;
        }
        MQTTClient_waitForCompletion(m_client, token, 2000);
        return true;
    }

    bool subscribe(const char* topic) override {
        if (!topic || !m_client || !m_mqttConnected) return false;
        std::lock_guard<std::mutex> lock(m_mu);
        const int rc = MQTTClient_subscribe(m_client, topic, 1);
        if (rc != MQTTCLIENT_SUCCESS) {
            TH_LOGF("[SimMqtt] subscribe failed rc=%d topic=%s\n", rc, topic);
            return false;
        }
        TH_LOGF("[SimMqtt] Subscribed: %s\n", topic);
        return true;
    }

    void setMessageHandler(hal::MqttMessageHandler handler, void* userData = nullptr) override {
        m_messageHandler = handler;
        m_handlerUserData = userData;
    }

    uint32_t syncNetworkTime() override {
        m_timeSynced = true;
        return getCurrentEpoch();
    }

    uint32_t getCurrentEpoch() const override {
        return static_cast<uint32_t>(std::time(nullptr));
    }

    bool isTimeSynced() const override { return m_timeSynced; }

    const char* getHubId() const override { return m_hubId; }
    const char* getHouseholdId() const override { return m_householdId; }

    void setHouseholdId(const char* householdId) override {
        if (!householdId) return;
        std::strncpy(m_householdId, householdId, sizeof(m_householdId) - 1);
        m_householdId[sizeof(m_householdId) - 1] = '\0';
        if (m_mqttConnected) {
            subscribeHouseholdTopics();
        }
    }

    void loop() override {
        // Keepalive / reconnect. yield processes inbound callbacks.
        if (m_client) {
            MQTTClient_yield();
        }
        if (m_wifiUp && !m_mqttConnected) {
            const uint32_t now = static_cast<uint32_t>(std::time(nullptr));
            if (now - m_lastReconnectAttemptSec >= 5) {
                m_lastReconnectAttemptSec = now;
                TH_LOGLN("[SimMqtt] Reconnecting...");
                startMqtt();
            }
        }
        if (m_mqttConnected) {
            const uint32_t nowMs = monotonicMs();
            // Match device steady cadence (~25s) so presence timers stay aligned.
            const uint32_t interval = m_pairingPresenceBoost ? 5000u : 25000u;
            if (nowMs - m_lastHeartbeatMs >= interval) {
                m_lastHeartbeatMs = nowMs;
                publishHeartbeat();
            }
        }
    }

    /// Match device: fast telemetry while Pair QR is up so PWA pair-wait cannot race.
    void setPairingPresenceBoost(bool enabled) {
        if (m_pairingPresenceBoost == enabled) return;
        m_pairingPresenceBoost = enabled;
        if (enabled && m_mqttConnected) {
            publishHeartbeat();
            m_lastHeartbeatMs = monotonicMs();
        }
    }

    void setPairingTelemetry(const char* pairEpoch, bool paired) override {
        std::lock_guard<std::mutex> lock(m_mu);
        m_pairedTelemetry = paired;
        if (pairEpoch) {
            std::strncpy(m_pairEpochTelemetry, pairEpoch, sizeof(m_pairEpochTelemetry) - 1);
            m_pairEpochTelemetry[sizeof(m_pairEpochTelemetry) - 1] = '\0';
        } else {
            m_pairEpochTelemetry[0] = '\0';
        }
    }

    bool hasCredentials() const { return m_mqttUsername[0] != '\0'; }

private:
    static uint32_t monotonicMs() {
        using namespace std::chrono;
        return static_cast<uint32_t>(
            duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count());
    }

    static int onMessageArrived(void* context, char* topicName, int topicLen,
                                MQTTClient_message* message) {
        auto* self = static_cast<SimMqttCloudAdapter*>(context);
        if (!self || !self->m_messageHandler || !message || !message->payload || message->payloadlen <= 0) {
            MQTTClient_freeMessage(&message);
            MQTTClient_free(topicName);
            return 1;
        }
        char topic[160];
        if (topicLen > 0 && topicLen < static_cast<int>(sizeof(topic))) {
            std::memcpy(topic, topicName, static_cast<size_t>(topicLen));
            topic[topicLen] = '\0';
        } else {
            std::strncpy(topic, topicName ? topicName : "", sizeof(topic) - 1);
            topic[sizeof(topic) - 1] = '\0';
        }
        self->m_messageHandler(topic,
                               static_cast<const char*>(message->payload),
                               static_cast<size_t>(message->payloadlen),
                               self->m_handlerUserData);
        MQTTClient_freeMessage(&message);
        MQTTClient_free(topicName);
        return 1;
    }

    static void onConnectionLost(void* context, char* cause) {
        auto* self = static_cast<SimMqttCloudAdapter*>(context);
        TH_LOGF("[SimMqtt] Connection lost: %s\n", cause ? cause : "(null)");
        if (self) self->m_mqttConnected = false;
    }

    bool startMqtt() {
        if (m_mqttUsername[0] == '\0') {
            TH_LOGLN("[SimMqtt] No HUB_MQTT_USERNAME — set env or sim/mqtt.env");
            return false;
        }

        disconnect();

        char pahoUri[160];
        toPahoSslUri(m_brokerUri, pahoUri, sizeof(pahoUri));
        TH_LOGF("[SimMqtt] Connecting %s as %s (user=%s)\n", pahoUri, m_hubId, m_mqttUsername);

        MQTTClient_connectOptions conn = MQTTClient_connectOptions_initializer;
        MQTTClient_SSLOptions ssl = MQTTClient_SSLOptions_initializer;
        // Only attach SSL for ssl:// — local tcp:// mosquitto must not set conn.ssl.
        const bool useSsl = (std::strncmp(pahoUri, "ssl://", 6) == 0);
        if (useSsl) {
            ssl.verify = 0; // EMQX Cloud OK with system CAs; 0 avoids missing CA store on Win
            ssl.enableServerCertAuth = 0;
            conn.ssl = &ssl;
        }
        conn.keepAliveInterval = 60;
        conn.cleansession = 1;
        conn.username = m_mqttUsername;
        conn.password = m_mqttPassword;

        std::lock_guard<std::mutex> lock(m_mu);
        int rc = MQTTClient_create(&m_client, pahoUri, m_hubId, MQTTCLIENT_PERSISTENCE_NONE, nullptr);
        if (rc != MQTTCLIENT_SUCCESS) {
            TH_LOGF("[SimMqtt] MQTTClient_create failed rc=%d\n", rc);
            m_client = nullptr;
            return false;
        }
        MQTTClient_setCallbacks(m_client, this, onConnectionLost, onMessageArrived, nullptr);
        rc = MQTTClient_connect(m_client, &conn);
        if (rc != MQTTCLIENT_SUCCESS) {
            TH_LOGF("[SimMqtt] MQTTClient_connect failed rc=%d\n", rc);
            MQTTClient_destroy(&m_client);
            m_client = nullptr;
            return false;
        }
        m_mqttConnected = true;
        m_timeSynced = true;
        TH_LOGLN("[SimMqtt] Connected to Tappy Heroes Cloud");
        subscribeHouseholdTopicsUnlocked();
        publishHeartbeatUnlocked();
        return true;
    }

    void subscribeHouseholdTopics() {
        std::lock_guard<std::mutex> lock(m_mu);
        subscribeHouseholdTopicsUnlocked();
    }

    void subscribeHouseholdTopicsUnlocked() {
        if (!m_client || !m_mqttConnected) return;
        const char* suffixes[] = {
            // HFMP Phase 3 preferred + legacy aliases (dual-subscribe).
            "cmd",
            "bands/sync", "points/reconcile", "tasks/outbound",
            "audio/prompt", "setup", "admin", "parents/+/presence", "revocation",
        };
        char topic[160];
        for (const char* suf : suffixes) {
            std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/%s",
                          m_householdId, m_hubId, suf);
            const int rc = MQTTClient_subscribe(m_client, topic, 1);
            if (rc == MQTTCLIENT_SUCCESS) {
                TH_LOGF("[SimMqtt] Subscribed: %s\n", topic);
            } else {
                TH_LOGF("[SimMqtt] subscribe failed rc=%d %s\n", rc, topic);
            }
        }
    }

    void publishHeartbeat() {
        std::lock_guard<std::mutex> lock(m_mu);
        publishHeartbeatUnlocked();
    }

    void publishHeartbeatUnlocked() {
        if (!m_client || !m_mqttConnected) return;
        char topic[128];
        std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/telemetry",
                      m_householdId, m_hubId);
        char payload[384];
        std::snprintf(payload, sizeof(payload),
            "{\"device_id\":\"%s\",\"firmware_version\":\"%s\",\"timestamp\":%u,"
            "\"uptime_seconds\":0,\"free_heap\":0,\"wifi_connected\":true,\"wifi_rssi\":0,"
            "\"battery_millivolts\":4180,\"paired\":%s,\"pair_epoch\":\"%s\",\"simulator\":true}",
            m_hubId, SimOtaEngine::reportedFirmwareVersion(), getCurrentEpoch(),
            m_pairedTelemetry ? "true" : "false", m_pairEpochTelemetry);
        MQTTClient_message pub = MQTTClient_message_initializer;
        pub.payload = payload;
        pub.payloadlen = static_cast<int>(std::strlen(payload));
        pub.qos = 0;
        MQTTClient_deliveryToken token = 0;
        MQTTClient_publishMessage(m_client, topic, &pub, &token);
    }

    static void toPahoSslUri(const char* in, char* out, size_t outLen) {
        if (!in || !out || outLen == 0) return;
        out[0] = '\0';
        // mqtts://host:8883 → ssl://host:8883
        if (std::strncmp(in, "mqtts://", 8) == 0) {
            std::snprintf(out, outLen, "ssl://%s", in + 8);
        } else if (std::strncmp(in, "ssl://", 6) == 0 || std::strncmp(in, "tcp://", 6) == 0) {
            std::strncpy(out, in, outLen - 1);
            out[outLen - 1] = '\0';
        } else {
            std::snprintf(out, outLen, "ssl://%s", in);
        }
    }

    char m_hubId[40]{};
    char m_householdId[64]{};
    char m_brokerUri[160]{};
    char m_mqttUsername[64]{};
    char m_mqttPassword[64]{};

    MQTTClient m_client = nullptr;
    std::atomic<bool> m_mqttConnected{false};
    bool m_wifiUp = false;
    bool m_timeSynced = false;
    uint32_t m_lastHeartbeatMs = 0;
    uint32_t m_lastReconnectAttemptSec = 0;
    bool m_pairingPresenceBoost = false;
    char m_pairEpochTelemetry[48]{};
    bool m_pairedTelemetry = false;

    hal::MqttMessageHandler m_messageHandler = nullptr;
    void* m_handlerUserData = nullptr;
    std::mutex m_mu;
};

} // namespace tappyheroes::sim
