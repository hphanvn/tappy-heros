// =============================================================================
// Tappy Heroes — Adapters: Esp32MqttCloudAdapter
// Concrete HAL implementation of ICloudTransport using ESP-IDF MQTT & Arduino WiFi
// =============================================================================
#pragma once

#include "hal/ICloudTransport.h"
#include <WiFi.h>
#include <mqtt_client.h>
#include <esp_idf_version.h>
#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
#include <esp_event.h>
#endif
#include <ctime>

namespace tappyheroes::adapters {

class Esp32MqttCloudAdapter : public hal::ICloudTransport {
public:
    Esp32MqttCloudAdapter(const char* defaultHouseholdId = "hh-default",
                          const char* defaultBrokerUri = "mqtts://your-broker.emqxsl.com:8883");
    ~Esp32MqttCloudAdapter() override;

    /// Connects Wi-Fi and initializes the background MQTT client session
    bool connect(const char* ssid, const char* password) override;

    /// Gracefully disconnects MQTT and Wi-Fi
    void disconnect() override;

    /// Returns true if connected and authenticated with MQTT broker
    bool isConnected() const override;

    /// Returns true if Wi-Fi has an active local IP
    bool isWifiConnected() const override;

    /// Publishes a JSON payload to specified topic with QoS 1
    bool publishTelemetry(const char* topic, const char* jsonPayload) override;

    /// Publishes with explicit MQTT QoS (0 for heartbeat / SYNC_REQUEST polls)
    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos) override;

    /// Publishes with explicit MQTT QoS and retain flag
    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos, bool retain) override;

    /// Subscribes to an MQTT topic pattern
    bool subscribe(const char* topic) override;

    /// Registers the message handler callback for inbound MQTT payloads
    void setMessageHandler(hal::MqttMessageHandler handler, void* userData = nullptr) override;

    /// Initiates SNTP network time synchronization
    uint32_t syncNetworkTime() override;

    /// Returns current UTC Unix epoch seconds
    uint32_t getCurrentEpoch() const override;

    /// True once SNTP has successfully synchronized the RTC
    bool isTimeSynced() const override { return m_sntpSynced; }

    /// Returns Device Hub ID derived from eFuse MAC address (e.g. "HF-HUB-84F703B821A4")
    const char* getHubId() const override { return m_hubId; }

    /// Returns the currently active Household ID
    const char* getHouseholdId() const override { return m_householdId; }

    /// Sets the household ID and updates topic subscriptions
    void setHouseholdId(const char* householdId) override;

    /// Sets the MQTT broker URI (e.g. "mqtts://...emqxsl.com:8883").
    /// Public broker.emqx.io is rejected — Pair requires EMQX Cloud with the PWA.
    void setBrokerUri(const char* brokerUri);
    const char* getBrokerUri() const { return m_brokerUri; }

    /// Sets the username/password used to authenticate with the MQTT broker
    void setCredentials(const char* username, const char* password);

    /// True when a non-empty MQTT username is configured (NVS or firmware bake).
    /// Without this, startMqtt refuses the broker and Pair claim can never complete.
    bool hasMqttCredentials() const { return m_mqttUsername[0] != '\0'; }

    /// True when startMqtt postponed because internal DRAM cannot fit TLS (~52KB block).
    bool isMqttStartDeferred() const { return m_mqttStartDeferred; }

    /// Publishes periodic health telemetry heartbeat (live retain=false).
    void publishHeartbeat();

    /**
     * While Pair QR is on glass, publish telemetry every ~5s (QoS 1) so the PWA
     * sees hubPresence before PAIR_WAIT times out. Normal cadence is ~25s / QoS 0;
     * a 45s phone wait used to lose that race when the glass already said "online".
     */
    void setPairingPresenceBoost(bool enabled);

    /// Background loop called periodically from main task
    void loop() override;

    /// Stop MQTTS only (Wi-Fi stays up) so OTA WiFiClientSecure can get TLS heap.
    void pauseBrokerForHeavyHttps() override { pauseBrokerForHeavyHttpsReason("https"); }
    void pauseBrokerForHeavyHttpsReason(const char* reason) override;
    /// Restart MQTT client after OTA HTTPS work.
    void resumeBrokerAfterHeavyHttps() override;
    void setPairingTelemetry(const char* pairEpoch, bool paired) override;
    /// Pair/Forget recovery. Pass preemptHttpsLease=true for explicit Forget/Pair remint.
    void ensureMqttBrokerRunning(bool preemptHttpsLease = false) override;
    bool isMqttBrokerPaused() const override { return m_brokerPausedForHttps; }
    const char* httpsLeaseBusyReason() const override {
        return m_brokerPausedForHttps ? m_httpsLeaseReason : "";
    }

    /// Canonical EMQX Cloud URI shared with the production PWA (never broker.emqx.io).
    static const char* cloudBrokerUri();
    /// True when URI points at the public EMQX playground (Pair will time out).
    static bool isPublicEmqxBroker(const char* brokerUri);

    /// Configures robust fallback DNS servers (8.8.8.8, 1.1.1.1) and disables Wi-Fi modem sleep
    static void configureNetworkStability();

private:
    char m_hubId[32];
    char m_householdId[64];
    char m_brokerUri[128];
    char m_mqttUsername[64];
    char m_mqttPassword[64];

    esp_mqtt_client_handle_t m_mqttClient;
    bool m_mqttConnected;
    bool m_sntpSynced;
    bool m_sntpConfigured;
    /// True when startMqtt deferred due to low internal heap (retry from loop).
    bool m_mqttStartDeferred;
    uint32_t m_lastHeartbeatMs;
    uint32_t m_lastWifiCheckMs;
    uint32_t m_lastDeferredMqttRetryMs;
    /// Fast telemetry while unpaired Pair QR is showing (PWA pair wait).
    bool m_pairingPresenceBoost = false;
    /// Latest pairing epoch & paired bit mirrored into heartbeat telemetry JSON.
    char m_pairEpochTelemetry[48]{};
    bool m_pairedTelemetry = false;
    /// True between pauseBrokerForHeavyHttps and resume (or Pair force-clear).
    bool m_brokerPausedForHttps = false;
    uint32_t m_brokerPausedAtMs = 0;
    /// HTTPS lease: busy_reason + budget so Pair kicks cannot steal mid-OTA/CDN.
    char m_httpsLeaseReason[24]{};
    uint32_t m_httpsLeaseBudgetMs = 0;
    /// millis() when the current MQTT client was last started (0 if none).
    /// Pair kicks must not destroy a client still in MQTTS handshake.
    uint32_t m_mqttClientStartedAtMs = 0;
    /// Budget helper for pauseBrokerForHeavyHttpsReason.
    static uint32_t httpsLeaseBudgetForReason(const char* reason);
    /// Purge broker-retained telemetry (legacy retain=1 heartbeats confuse the PWA).
    void clearRetainedTelemetry();
    /// millis() when MQTT disconnected (0 if connected or not yet started).
    uint32_t m_disconnectedAtMs = 0;
    /// millis() when Wi-Fi lost connection (0 if connected).
    uint32_t m_wifiDisconnectedAtMs = 0;
    /// Set by MQTT disconnect/error callbacks so loop() immediately re-asserts DNS & Wi-Fi PS_NONE.
    bool m_needsNetworkStabilityReapply = false;
    /// millis() when MQTT first went down while Wi-Fi still reported connected (0 = up).
    uint32_t m_mqttDownSinceMs = 0;
    /// millis() of the last network-doctor run (rate limit).
    uint32_t m_lastNetDoctorMs = 0;
    /// Consecutive doctor runs without MQTT recovering (drives escalation).
    uint8_t m_netDoctorRuns = 0;
    /// True while t_net_doctor is alive (it blocks on probes, so it never runs on loopTask).
    volatile bool m_netDoctorRunning = false;
    /// Recreate a non-connected client only after this much handshake time.
    static constexpr uint32_t kMqttConnectGraceMs = 20000u;
    /// Abandoned HTTPS pause (voice CDN is seconds; OTA binary can take several minutes).
    /// Pair/Forget clears pause immediately via ensureMqttBrokerRunning — do not use a
    /// short watchdog here or mid-OTA TLS will be torn down and the glass goes offline.
    static constexpr uint32_t kHttpsPauseWatchdogMs = 10u * 60u * 1000u;

    hal::MqttMessageHandler m_messageHandler;
    void* m_handlerUserData;

    void initHubId();
    void startMqtt();
    void subscribeHouseholdTopics();
    /// Force m_brokerUri onto EMQX Cloud if empty or public playground. Returns true if changed.
    bool ensureCloudBrokerUri();

    /// Spawn the one-shot network doctor (probes each layer, logs the verdict, heals the link).
    void startNetDoctor(uint32_t nowMs);
    static void netDoctorTask(void* arg);
    void runNetDoctor();

    /// Shared MQTT event dispatch (IDF4 callback / IDF5 esp_event handler).
    static void handleMqttEvent(Esp32MqttCloudAdapter* self, esp_mqtt_event_handle_t event);

    char m_inboundTopic[160]{};
    char* m_chunkBuffer = nullptr;
    size_t m_chunkTotalLen = 0;
    size_t m_chunkReceivedLen = 0;
    void freeChunkBufferUnlocked();

#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
    static void mqttEventHandler(void* handler_args, esp_event_base_t event_base, int32_t event_id,
                                 void* event_data);
#else
    static esp_err_t mqttEventHandler(esp_mqtt_event_handle_t event);
#endif
};

} // namespace tappyheroes::adapters

