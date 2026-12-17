// =============================================================================
// Tappy Heroes — HAL Port: ICloudTransport
// Abstract interface for network connectivity and cloud messaging (MQTTS, BLE)
// =============================================================================
#pragma once

#include "domain/HeroEntities.h"
#include <cstdint>
#include <cstddef>
#include <cstdio>

namespace tappyheroes::hal {

/// Callback signature for incoming MQTT messages
using MqttMessageHandler = void (*)(const char* topic, const char* payload, size_t length, void* userData);

class ICloudTransport {
public:
    virtual ~ICloudTransport() = default;

    /// Connects to Wi-Fi and establishes secure TLS session
    /// Connects to Wi-Fi and initializes connection to cloud broker
    virtual bool connect(const char* ssid, const char* password) = 0;

    /// Disconnects from network
    virtual void disconnect() = 0;

    /// Returns true if connected and authenticated with cloud broker
    virtual bool isConnected() const = 0;

    /// Returns true if Wi-Fi station link is active
    virtual bool isWifiConnected() const = 0;

    /// Publishes telemetry/task event packet (default QoS 1 for desired-state / outcomes).
    virtual bool publishTelemetry(const char* topic, const char* jsonPayload) = 0;

    /// Same as publishTelemetry with explicit MQTT QoS (0 = heartbeat / SYNC_REQUEST polls).
    virtual bool publishTelemetry(const char* topic, const char* jsonPayload, int qos) {
        (void)qos;
        return publishTelemetry(topic, jsonPayload);
    }

    /// Same as publishTelemetry with explicit MQTT QoS and retain flag (e.g. retained telemetry heartbeat).
    virtual bool publishTelemetry(const char* topic, const char* jsonPayload, int qos, bool retain) {
        (void)retain;
        return publishTelemetry(topic, jsonPayload, qos);
    }

    /// Publishes hardware onboarding / tap-to-assign event to households/{household_id}/hubs/{hub_id}/setup
    virtual bool publishSetupEvent(const char* jsonPayload) {
        if (!getHubId() || !getHouseholdId() || !jsonPayload) return false;
        char topic[160];
        std::snprintf(topic, sizeof(topic), "households/%s/hubs/%s/setup", getHouseholdId(), getHubId());
        return publishTelemetry(topic, jsonPayload);
    }

    /// Subscribes to parental commands (e.g. audit revocation)
    /// Subscribes to parental commands (e.g. audit revocation, band sync)
    virtual bool subscribe(const char* topic) = 0;

    /// Registers the application message handler for inbound MQTT payloads
    virtual void setMessageHandler(MqttMessageHandler handler, void* userData = nullptr) = 0;

    /// Synchronizes internal hardware RTC with SNTP time server
    virtual uint32_t syncNetworkTime() = 0;

    /// Returns current UTC Unix epoch seconds
    virtual uint32_t getCurrentEpoch() const = 0;

    /// True once SNTP has successfully synchronized the RTC
    virtual bool isTimeSynced() const { return false; }

    /// Device Hub ID string (e.g. "HF-HUB-84F703B821A4")
    virtual const char* getHubId() const = 0;

    /// Current active Household ID string (e.g. "hh-1")
    virtual const char* getHouseholdId() const = 0;

    /// Sets the household ID tenant boundary
    virtual void setHouseholdId(const char* householdId) = 0;

    /// Periodic worker tick for connection health, telemetry, and background tasks
    virtual void loop() = 0;

    /**
     * Temporarily tear down the MQTTS session so a second TLS client (OTA / CDN
     * HTTPS) can allocate mbedtls buffers. Keep Wi-Fi up. Default: no-op (sim/tests).
     */
    virtual void pauseBrokerForHeavyHttps() {}

    /**
     * Same as pauseBrokerForHeavyHttps, but records a busy_reason emitted on the last
     * telemetry beat before teardown so the PWA does not mark the hub Offline.
     * Reasons: "ota_binary" | "ota_manifest" | "voice_cdn" | "evo_prefetch" | "evo_congrats" | "https".
     * Default delegates to pauseBrokerForHeavyHttps() so mocks that only override pause keep working.
     */
    virtual void pauseBrokerForHeavyHttpsReason(const char* reason) {
        (void)reason;
        pauseBrokerForHeavyHttps();
    }

    /// Re-open MQTTS after pauseBrokerForHeavyHttps (async connect on device).
    virtual void resumeBrokerAfterHeavyHttps() {}

    /**
     * Ensure an MQTT client session exists while Wi-Fi is up (Pair QR / Forget recovery).
     * When preemptHttpsLease is false, an active HTTPS lease budget is respected so
     * periodic Pair kicks cannot tear down mid-OTA/CDN TLS. Explicit Forget/Pair QR
     * remints pass true.
     * Default: no-op (sim/tests).
     */
    virtual void ensureMqttBrokerRunning(bool preemptHttpsLease = false) {
        (void)preemptHttpsLease;
    }

    /// True while pauseBrokerForHeavyHttps has torn down the client (device only).
    virtual bool isMqttBrokerPaused() const { return false; }

    /// Active HTTPS lease busy_reason, or empty when MQTT is not intentionally paused.
    virtual const char* httpsLeaseBusyReason() const { return ""; }

    /// Updates optional pairing metadata included in heartbeat telemetry payloads.
    virtual void setPairingTelemetry(const char* pairEpoch, bool paired) {
        (void)pairEpoch;
        (void)paired;
    }
};

} // namespace tappyheroes::hal

