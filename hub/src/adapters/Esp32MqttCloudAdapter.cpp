// =============================================================================
// Tappy Heroes — Adapters: Esp32MqttCloudAdapter Implementation
// =============================================================================

#include "adapters/Esp32MqttCloudAdapter.h"
#include <Arduino.h>
#include <esp_system.h>
#include <esp_mac.h>
#include <esp_sntp.h>
#include <esp_heap_caps.h>
#include <esp_idf_version.h>
#include <esp_wifi.h>
#include <lwip/dns.h>
#include <lwip/ip_addr.h>
#include <cstring>
#include <cstdlib>

namespace tappyheroes::adapters {

// CA certificate for the EMQX Cloud Serverless deployment (DigiCert Global Root G2 — downloaded
// from the EMQX Cloud console's deployment Overview page). The Arduino-ESP32 bundled Mozilla CA
// store (arduino_esp_crt_bundle_attach) was found to fail to initialize on this build
// ("Failed to attach bundle"), so this specific known-good cert is embedded and used directly.
static const char* TAPPYHEROES_EMQX_CA_CERT =
"-----BEGIN CERTIFICATE-----\n"
"MIIDjjCCAnagAwIBAgIQAzrx5qcRqaC7KGSxHQn65TANBgkqhkiG9w0BAQsFADBh\n"
"MQswCQYDVQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3\n"
"d3cuZGlnaWNlcnQuY29tMSAwHgYDVQQDExdEaWdpQ2VydCBHbG9iYWwgUm9vdCBH\n"
"MjAeFw0xMzA4MDExMjAwMDBaFw0zODAxMTUxMjAwMDBaMGExCzAJBgNVBAYTAlVT\n"
"MRUwEwYDVQQKEwxEaWdpQ2VydCBJbmMxGTAXBgNVBAsTEHd3dy5kaWdpY2VydC5j\n"
"b20xIDAeBgNVBAMTF0RpZ2lDZXJ0IEdsb2JhbCBSb290IEcyMIIBIjANBgkqhkiG\n"
"9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuzfNNNx7a8myaJCtSnX/RrohCgiN9RlUyfuI\n"
"2/Ou8jqJkTx65qsGGmvPrC3oXgkkRLpimn7Wo6h+4FR1IAWsULecYxpsMNzaHxmx\n"
"1x7e/dfgy5SDN67sH0NO3Xss0r0upS/kqbitOtSZpLYl6ZtrAGCSYP9PIUkY92eQ\n"
"q2EGnI/yuum06ZIya7XzV+hdG82MHauVBJVJ8zUtluNJbd134/tJS7SsVQepj5Wz\n"
"tCO7TG1F8PapspUwtP1MVYwnSlcUfIKdzXOS0xZKBgyMUNGPHgm+F6HmIcr9g+UQ\n"
"vIOlCsRnKPZzFBQ9RnbDhxSJITRNrw9FDKZJobq7nMWxM4MphQIDAQABo0IwQDAP\n"
"BgNVHRMBAf8EBTADAQH/MA4GA1UdDwEB/wQEAwIBhjAdBgNVHQ4EFgQUTiJUIBiV\n"
"5uNu5g/6+rkS7QYXjzkwDQYJKoZIhvcNAQELBQADggEBAGBnKJRvDkhj6zHd6mcY\n"
"1Yl9PMWLSn/pvtsrF9+wX3N3KjITOYFnQoQj8kVnNeyIv/iPsGEMNKSuIEyExtv4\n"
"NeF22d+mQrvHRAiGfzZ0JFrabA0UWTW98kndth/Jsw1HKj2ZL7tcu7XUIOGZX1NG\n"
"Fdtom/DzMNU+MeKNhJ7jitralj41E6Vf8PlwUHBHQRFXGU7Aj64GxJUTFy8bJZ91\n"
"8rGOmaFvE7FBcf6IKshPECBV1/MUReXgRPTqh5Uykw7+U0b6LJ3/iyK5S9kJRaTe\n"
"pLiaWN0bfVKfjllDiIGknibVb63dDcY3fe0Dkhvld1927jyNxF1WW6LZZm6zNTfl\n"
"MrY=\n"
"-----END CERTIFICATE-----\n";

Esp32MqttCloudAdapter::Esp32MqttCloudAdapter(const char* defaultHouseholdId, const char* defaultBrokerUri)
    : m_mqttClient(nullptr),
      m_mqttConnected(false),
      m_sntpSynced(false),
      m_sntpConfigured(false),
      m_mqttStartDeferred(false),
      m_lastHeartbeatMs(0),
      m_lastWifiCheckMs(0),
      m_lastDeferredMqttRetryMs(0),
      m_pairingPresenceBoost(false),
      m_brokerPausedForHttps(false),
      m_brokerPausedAtMs(0),
      m_mqttClientStartedAtMs(0),
      m_disconnectedAtMs(0),
      m_messageHandler(nullptr),
      m_handlerUserData(nullptr)
{
    std::memset(m_hubId, 0, sizeof(m_hubId));
    std::memset(m_householdId, 0, sizeof(m_householdId));
    std::memset(m_brokerUri, 0, sizeof(m_brokerUri));
    std::memset(m_mqttUsername, 0, sizeof(m_mqttUsername));
    std::memset(m_mqttPassword, 0, sizeof(m_mqttPassword));

    if (defaultHouseholdId) {
        std::strncpy(m_householdId, defaultHouseholdId, sizeof(m_householdId) - 1);
    } else {
        std::strncpy(m_householdId, "hh-default", sizeof(m_householdId) - 1);
    }

    if (defaultBrokerUri) {
        std::strncpy(m_brokerUri, defaultBrokerUri, sizeof(m_brokerUri) - 1);
    } else {
        std::strncpy(m_brokerUri, cloudBrokerUri(), sizeof(m_brokerUri) - 1);
    }
    ensureCloudBrokerUri();

    initHubId();
}

const char* Esp32MqttCloudAdapter::cloudBrokerUri() {
    // Must match app/.env.production VITE_MQTT_BROKER_URL host (mqtts :8883).
    return "mqtts://your-broker.emqxsl.com:8883";
}

bool Esp32MqttCloudAdapter::isPublicEmqxBroker(const char* brokerUri) {
    return brokerUri != nullptr && std::strstr(brokerUri, "broker.emqx.io") != nullptr;
}

bool Esp32MqttCloudAdapter::ensureCloudBrokerUri() {
    if (m_brokerUri[0] != '\0' && !isPublicEmqxBroker(m_brokerUri)) {
        return false;
    }
    const char* before = m_brokerUri[0] ? m_brokerUri : "(empty)";
    TH_LOG_ALWAYSF("[CloudAdapter] Refusing public/empty MQTT broker (%s) - forcing %s\n",
                   before, cloudBrokerUri());
    std::strncpy(m_brokerUri, cloudBrokerUri(), sizeof(m_brokerUri) - 1);
    m_brokerUri[sizeof(m_brokerUri) - 1] = '\0';
    return true;
}

Esp32MqttCloudAdapter::~Esp32MqttCloudAdapter() {
    disconnect();
    freeChunkBufferUnlocked();
}

void Esp32MqttCloudAdapter::freeChunkBufferUnlocked() {
    if (m_chunkBuffer) {
        std::free(m_chunkBuffer);
        m_chunkBuffer = nullptr;
    }
    m_chunkTotalLen = 0;
    m_chunkReceivedLen = 0;
    m_inboundTopic[0] = '\0';
}

void Esp32MqttCloudAdapter::initHubId() {
    uint8_t mac[6] = {0};
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    std::snprintf(m_hubId, sizeof(m_hubId), "HF-HUB-%02X%02X%02X%02X%02X%02X",
                  mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    TH_LOGF("[CloudAdapter] Hardware Hub ID: %s\n", m_hubId);
}

void Esp32MqttCloudAdapter::configureNetworkStability() {
    // 1. Keep Wi-Fi radio fully awake (disable modem sleep).
    // Arduino-ESP32 defaults to WIFI_PS_MIN_MODEM. When idle or waking from screen sleep,
    // the sleeping radio drops incoming UDP DNS response packets, resulting in lwIP 202
    // (HOST_NOT_FOUND) errors.
    WiFi.setSleep(false);
#if defined(ARDUINO_ARCH_ESP32)
    esp_wifi_set_ps(WIFI_PS_NONE);
#endif

    // 2. Keep the router's DHCP DNS in slot 0 (AT&T / residential gateways at 192.168.1.254
    // often intercept or drop direct UDP port 53 to external IPs), and configure Google (8.8.8.8)
    // and Cloudflare (1.1.1.1) in slots 1 and 2 as fallback resolvers.
    ip_addr_t dnsGoogle{};
    ip_addr_t dnsCloudflare{};
    IP_ADDR4(&dnsGoogle, 8, 8, 8, 8);
    IP_ADDR4(&dnsCloudflare, 1, 1, 1, 1);

    const ip_addr_t* cur0 = dns_getserver(0);
    if (!cur0 || ip_addr_isany(cur0)) {
        dns_setserver(0, &dnsGoogle);
        dns_setserver(1, &dnsCloudflare);
    } else if (ip_addr_cmp(cur0, &dnsGoogle) || ip_addr_cmp(cur0, &dnsCloudflare)) {
        // Restore router DNS to slot 0 if it was previously shifted to slot 2
        const ip_addr_t* cur2 = dns_getserver(2);
        if (cur2 && !ip_addr_isany(cur2) && !ip_addr_cmp(cur2, &dnsGoogle) && !ip_addr_cmp(cur2, &dnsCloudflare)) {
            ip_addr_t routerDns = *cur2;
            dns_setserver(0, &routerDns);
        }
        dns_setserver(1, &dnsGoogle);
        dns_setserver(2, &dnsCloudflare);
    } else {
        dns_setserver(1, &dnsGoogle);
        dns_setserver(2, &dnsCloudflare);
    }

    static uint32_t s_lastLogMs = 0;
    const uint32_t now = millis();
    if (s_lastLogMs == 0 || (now - s_lastLogMs) > 60000) {
        s_lastLogMs = now;
        const ip_addr_t* s0 = dns_getserver(0);
        const ip_addr_t* s1 = dns_getserver(1);
        const ip_addr_t* s2 = dns_getserver(2);
        char buf0[20] = "none", buf1[20] = "none", buf2[20] = "none";
        if (s0) ipaddr_ntoa_r(s0, buf0, sizeof(buf0));
        if (s1) ipaddr_ntoa_r(s1, buf1, sizeof(buf1));
        if (s2) ipaddr_ntoa_r(s2, buf2, sizeof(buf2));
        TH_LOG_ALWAYSF("[CloudAdapter] Network stability active (PS_NONE, DNS: [0]=%s, [1]=%s, [2]=%s)\n",
                       buf0, buf1, buf2);
    }
}

bool Esp32MqttCloudAdapter::connect(const char* ssid, const char* password) {
    configureNetworkStability();
    if (ssid && std::strlen(ssid) > 0) {
        TH_LOGF("[CloudAdapter] Connecting to Wi-Fi SSID '%s'...\n", ssid);
        WiFi.mode(WIFI_STA);
        WiFi.setAutoReconnect(true);
        WiFi.begin(ssid, password ? password : "");
    }

    // Configure NTP and MQTT only if already connected (deferred to loop() while associating)
    if (isWifiConnected()) {
        if (!m_sntpConfigured) {
            configTime(0, 0, "pool.ntp.org", "time.google.com");
            m_sntpConfigured = true;
        }
        startMqtt();
    }
    return true;
}

namespace {
// Floor for mbedtls_ssl_setup before creating the MQTT client (buffers shrink the
// largest block further). With DYNAMIC_BUFFER + EXTERNAL_MEM_ALLOC peak is ~22KB;
// without those sdkconfig flags, TLS still wants ~40KB — 28KB catches fragmentation
// while allowing PSRAM-backed mbedtls builds to proceed.
// Field failure: mbedtls_ssl_setup returned -0x7F00 (MBEDTLS_ERR_SSL_ALLOC_FAILED).
constexpr uint32_t kMinInternalLargestBlockForTls = 28 * 1024;
// DATA path is enqueue-only (MqttInboundQueue) — TLS handshake dominates stack use.
// 20KB left little headroom for ssl_setup alongside RX/TX buffers on S3 internal heap.
constexpr uint32_t kMqttTaskStackWords = 8192;

void logMqttHeap(const char* phase) {
    const uint32_t freeHeap = ESP.getFreeHeap();
    const uint32_t internalFree =
        heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    const uint32_t largestInternal =
        heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    const uint32_t psramFree = ESP.getFreePsram();
    TH_LOG_ALWAYSF("[CloudAdapter] Heap %s: free=%u internal=%u largest_internal=%u psram=%u\n",
                   phase ? phase : "?", freeHeap, internalFree, largestInternal, psramFree);
}
} // namespace

void Esp32MqttCloudAdapter::startMqtt() {
    configureNetworkStability();
    // Ensure the Wi-Fi/TCP-IP (lwIP) stack is initialized before touching the MQTT
    // client — calling esp_mqtt_client_start() before esp_netif/lwIP exists (e.g. when
    // no Wi-Fi credentials have ever been set) crashes with "Invalid mbox" in tcpip.c.
    if (WiFi.getMode() == WIFI_MODE_NULL) {
        WiFi.mode(WIFI_STA);
    }

    if (m_mqttClient != nullptr) {
        esp_mqtt_client_stop(m_mqttClient);
        esp_mqtt_client_destroy(m_mqttClient);
        m_mqttClient = nullptr;
        m_mqttClientStartedAtMs = 0;
    }

    // Last line of defense: never open a session on broker.emqx.io — the PWA is on EMQX Cloud.
    ensureCloudBrokerUri();
    TH_LOG_ALWAYSF("[CloudAdapter] Initializing MQTT client for broker: %s\n", m_brokerUri);
    if (m_mqttUsername[0] == '\0') {
        TH_LOG_ALWAYSLN("[CloudAdapter] ERROR: MQTT username empty - refusing broker start (set MQTTAUTH or factory bake)");
#if defined(ARDUINO)
        return;
#endif
    }

    logMqttHeap("before-mqtt-init");
    const uint32_t largestInternal =
        heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (largestInternal < kMinInternalLargestBlockForTls) {
        // Do not create the client yet — RX/TX buffers + task stack would shrink the
        // largest block further and make mbedtls_ssl_setup (-0x7F00) inevitable.
        TH_LOG_ALWAYSF(
            "[CloudAdapter] Deferring MQTT start — largest internal block %u < %u (TLS)\n",
            largestInternal, kMinInternalLargestBlockForTls);
        m_mqttStartDeferred = true;
        return;
    }
    m_mqttStartDeferred = false;

    // Arduino-ESP32 3.x / ESP-IDF 5+ use nested esp_mqtt_client_config_t fields and
    // esp_mqtt_client_register_event(). Older IDF4 / Arduino 2.x keep the flat struct.
    esp_mqtt_client_config_t mqttCfg{};
#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
    mqttCfg.broker.address.uri = m_brokerUri;
    mqttCfg.credentials.client_id = m_hubId;
    mqttCfg.credentials.username = m_mqttUsername;
    mqttCfg.credentials.authentication.password = m_mqttPassword;
    // Verify broker TLS against the EMQX Cloud CA (Arduino Mozilla bundle failed here).
    mqttCfg.broker.verification.certificate = TAPPYHEROES_EMQX_CA_CERT;
    mqttCfg.buffer.size = 14336;       // Absorbs largest HOUSEHOLD_STATE_SYNC (~10–12 KiB)
    // Handshake responses can reach ~4 KiB; keep room for one full frame + small ACKs.
    mqttCfg.buffer.out_size = 4096;
    mqttCfg.task.stack_size = kMqttTaskStackWords;
    mqttCfg.session.keepalive = 60;                  // Steady 60s MQTT PINGREQ avoids false timeouts under burst load
    // Cap outbox so QoS1/enqueued frames cannot unbounded-grow under radio stalls.
    mqttCfg.outbox.limit = 12288;
    mqttCfg.network.disable_auto_reconnect = false;
    mqttCfg.network.timeout_ms = 15000;              // 15s socket/TLS timeout
    mqttCfg.network.reconnect_timeout_ms = 5000;     // Fast 5s auto-reconnect
    // Disable ESP-IDF Layer-4 TCP keep-alive: empty TCP probes collide with Wi-Fi power save and
    // cause AT&T / mesh gateways to drop or abort the connection (errno=113, errno=119).
    // Application-level MQTT PINGREQ (keepalive=60) is the reliable way to maintain broker state.
    mqttCfg.network.tcp_keep_alive_cfg.keep_alive_enable = false;
#else
    mqttCfg.uri = m_brokerUri;
    mqttCfg.client_id = m_hubId;
    mqttCfg.user_context = this;
    mqttCfg.event_handle = mqttEventHandler;
    mqttCfg.buffer_size = 16384;
    mqttCfg.out_buffer_size = 8192;
    mqttCfg.task_stack = kMqttTaskStackWords;
    mqttCfg.disable_auto_reconnect = false;
    mqttCfg.keepalive = 30;
    mqttCfg.network_timeout_ms = 30000;
    mqttCfg.username = m_mqttUsername;
    mqttCfg.password = m_mqttPassword;
    mqttCfg.cert_pem = TAPPYHEROES_EMQX_CA_CERT;
#endif

    m_mqttClient = esp_mqtt_client_init(&mqttCfg);
    if (m_mqttClient) {
#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
        esp_mqtt_client_register_event(m_mqttClient, MQTT_EVENT_ANY, mqttEventHandler, this);
#endif
        esp_err_t err = esp_mqtt_client_start(m_mqttClient);
        if (err == ESP_OK) {
            m_mqttClientStartedAtMs = millis();
            TH_LOGLN("[CloudAdapter] MQTT client background task started");
            logMqttHeap("after-mqtt-start");
        } else {
            m_mqttClientStartedAtMs = 0;
            TH_LOGF("[CloudAdapter] Failed to start MQTT client: error %d\n", err);
            logMqttHeap("mqtt-start-failed");
        }
    } else {
        m_mqttClientStartedAtMs = 0;
        TH_LOGLN("[CloudAdapter] CRITICAL ERROR: Failed to create MQTT client handle!");
        logMqttHeap("mqtt-init-failed");
    }
}

void Esp32MqttCloudAdapter::disconnect() {
    if (m_mqttClient) {
        esp_mqtt_client_stop(m_mqttClient);
        esp_mqtt_client_destroy(m_mqttClient);
        m_mqttClient = nullptr;
    }
    m_mqttClientStartedAtMs = 0;
    m_mqttConnected = false;
    WiFi.disconnect(true);
    TH_LOGLN("[CloudAdapter] Disconnected from MQTT and Wi-Fi");
}

uint32_t Esp32MqttCloudAdapter::httpsLeaseBudgetForReason(const char* reason) {
    if (!reason || !reason[0]) return 90u * 1000u;
    if (std::strcmp(reason, "ota_binary") == 0 || std::strcmp(reason, "ota_manifest") == 0) {
        return 10u * 60u * 1000u;
    }
    if (std::strcmp(reason, "evo_prefetch") == 0) return 90u * 1000u;
    if (std::strcmp(reason, "evo_congrats") == 0) return 60u * 1000u;
    if (std::strcmp(reason, "voice_cdn") == 0) return 60u * 1000u;
    return 90u * 1000u;
}

void Esp32MqttCloudAdapter::clearRetainedTelemetry() {
    if (!m_mqttClient || m_hubId[0] == '\0' || m_householdId[0] == '\0') return;
    char topicBuf[128];
    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/telemetry", m_householdId,
                  m_hubId);
    // Empty retain clear — flushes legacy retain=1 heartbeats that the PWA must ignore.
    esp_mqtt_client_publish(m_mqttClient, topicBuf, "", 0, 0, 1);
    TH_LOG_ALWAYSF("[CloudAdapter] Cleared retained telemetry on %s\n", topicBuf);
}

void Esp32MqttCloudAdapter::pauseBrokerForHeavyHttpsReason(const char* reason) {
    const char* busy = (reason && reason[0]) ? reason : "https";
    std::strncpy(m_httpsLeaseReason, busy, sizeof(m_httpsLeaseReason) - 1);
    m_httpsLeaseReason[sizeof(m_httpsLeaseReason) - 1] = '\0';
    m_httpsLeaseBudgetMs = httpsLeaseBudgetForReason(busy);
    m_brokerPausedForHttps = true;
    m_brokerPausedAtMs = millis();

    // Emit one live busy beat while the socket is still up so the PWA arms grace
    // instead of flipping Offline when MQTTS goes quiet for CDN/OTA HTTPS.
    if (m_mqttClient && m_mqttConnected) {
        publishHeartbeat();
        m_lastHeartbeatMs = millis();
#if defined(ARDUINO)
        // Brief yield so QoS1 PUBACK can leave the radio before we tear TLS down.
        vTaskDelay(pdMS_TO_TICKS(150));
#endif
    }

    if (!m_mqttClient) {
        m_mqttConnected = false;
        return;
    }
    TH_LOG_ALWAYSF("[CloudAdapter] Pausing MQTT for HTTPS lease reason=%s budget=%us\n", busy,
                   static_cast<unsigned>(m_httpsLeaseBudgetMs / 1000u));
    logMqttHeap("before-ota-pause");
    esp_mqtt_client_stop(m_mqttClient);
    esp_mqtt_client_destroy(m_mqttClient);
    m_mqttClient = nullptr;
    m_mqttClientStartedAtMs = 0;
    m_mqttConnected = false;
    // Do not set m_mqttStartDeferred here — resume/ensureMqttBrokerRunning restarts.
    logMqttHeap("after-ota-pause");
}

void Esp32MqttCloudAdapter::resumeBrokerAfterHeavyHttps() {
    TH_LOG_ALWAYSLN("[CloudAdapter] Resuming MQTT after OTA/CDN HTTPS");
    m_brokerPausedForHttps = false;
    m_brokerPausedAtMs = 0;
    m_httpsLeaseBudgetMs = 0;
    m_httpsLeaseReason[0] = '\0';
    startMqtt();
}

void Esp32MqttCloudAdapter::ensureMqttBrokerRunning(bool preemptHttpsLease) {
    if (m_brokerPausedForHttps) {
        const uint32_t age =
            (m_brokerPausedAtMs == 0) ? 0u : (millis() - m_brokerPausedAtMs);
        const bool leaseActive =
            m_httpsLeaseBudgetMs > 0 && age < m_httpsLeaseBudgetMs;
        if (leaseActive && !preemptHttpsLease) {
            TH_LOG_ALWAYSF(
                "[CloudAdapter] HTTPS lease active (%s, %us left) — Pair kick will not preempt\n",
                m_httpsLeaseReason[0] ? m_httpsLeaseReason : "https",
                static_cast<unsigned>((m_httpsLeaseBudgetMs - age) / 1000u));
            return;
        }
        TH_LOG_ALWAYSF(
            "[CloudAdapter] Clearing HTTPS MQTT pause (%s preempt=%s age=%us) so Pair/Forget can reconnect\n",
            m_httpsLeaseReason[0] ? m_httpsLeaseReason : "https",
            preemptHttpsLease ? "yes" : "expired", static_cast<unsigned>(age / 1000u));
        m_brokerPausedForHttps = false;
        m_brokerPausedAtMs = 0;
        m_httpsLeaseBudgetMs = 0;
        m_httpsLeaseReason[0] = '\0';
    }
    if (m_mqttConnected && m_mqttClient) return;
    if (!isWifiConnected()) {
        TH_LOGLN("[CloudAdapter] ensureMqttBrokerRunning — Wi-Fi down, skip");
        return;
    }
    if (!hasMqttCredentials()) {
        TH_LOG_ALWAYSLN("[CloudAdapter] ensureMqttBrokerRunning — no MQTTAUTH credentials");
        return;
    }
    if (m_mqttClient && !m_mqttConnected) {
        // Never call esp_mqtt_client_stop/destroy from loopTask while mqtt_task is
        // reconnecting — esp_mqtt_client_stop blocks synchronously for up to 23s
        // during DNS/TLS handshakes, freezing LVGL and touch input on Core 1.
        const uint32_t started = m_mqttClientStartedAtMs;
        const uint32_t ageMs =
            (started == 0) ? kMqttConnectGraceMs : (millis() - started);
        if (ageMs >= kMqttConnectGraceMs) {
            m_mqttClientStartedAtMs = millis();
            esp_mqtt_client_reconnect(m_mqttClient);
        }
        return;
    }
    if (!m_mqttClient) {
        TH_LOG_ALWAYSLN("[CloudAdapter] ensureMqttBrokerRunning — starting MQTT client");
        startMqtt();
    }
}

bool Esp32MqttCloudAdapter::isConnected() const {
    return m_mqttConnected;
}

bool Esp32MqttCloudAdapter::isWifiConnected() const {
    return WiFi.status() == WL_CONNECTED;
}

bool Esp32MqttCloudAdapter::publishTelemetry(const char* topic, const char* jsonPayload) {
    return publishTelemetry(topic, jsonPayload, 1, false);
}

bool Esp32MqttCloudAdapter::publishTelemetry(const char* topic, const char* jsonPayload, int qos) {
    return publishTelemetry(topic, jsonPayload, qos, false);
}

bool Esp32MqttCloudAdapter::publishTelemetry(const char* topic, const char* jsonPayload, int qos, bool retain) {
    if (!m_mqttClient || !m_mqttConnected || !topic || !jsonPayload) {
        return false;
    }
    const int q = (qos < 0) ? 0 : (qos > 2 ? 1 : qos);
    // esp_mqtt_client_enqueue(..., qos=0, store=false) NEVER transmits: the IDF builds the
    // packet then discards it and returns -1. That silently killed heartbeats, handshakes,
    // and SYNC_REQUEST on real hardware while the sim (Paho) still delivered QoS0.
    //
    // QoS 0 → esp_mqtt_client_publish (sends immediately, no outbox accumulation).
    // QoS>0 → enqueue with store=true (non-blocking; outbox.limit caps growth).
    int msgId;
    if (q == 0) {
        msgId = esp_mqtt_client_publish(m_mqttClient, topic, jsonPayload, 0, 0, retain ? 1 : 0);
    } else {
        msgId = esp_mqtt_client_enqueue(m_mqttClient, topic, jsonPayload, 0, q, retain ? 1 : 0,
                                       /*store=*/true);
    }
    if (msgId < 0) {
        TH_LOG_ALWAYSF("[CloudAdapter] publish failed topic=%s qos=%d rc=%d\n", topic, q, msgId);
        return false;
    }
    return true;
}

bool Esp32MqttCloudAdapter::subscribe(const char* topic) {
    if (!m_mqttClient || !m_mqttConnected || !topic) {
        return false;
    }
    int msgId = esp_mqtt_client_subscribe(m_mqttClient, topic, 1);
    return msgId >= 0;
}

void Esp32MqttCloudAdapter::setMessageHandler(hal::MqttMessageHandler handler, void* userData) {
    m_messageHandler = handler;
    m_handlerUserData = userData;
}

uint32_t Esp32MqttCloudAdapter::syncNetworkTime() {
    time_t now = 0;
    struct tm timeinfo{};
    time(&now);
    localtime_r(&now, &timeinfo);

    if (timeinfo.tm_year > (2020 - 1900)) {
        m_sntpSynced = true;
        TH_LOGF("[CloudAdapter] SNTP Network Time Synced: %u (UTC %04d-%02d-%02d %02d:%02d:%02d)\n",
                      static_cast<uint32_t>(now),
                      timeinfo.tm_year + 1900, timeinfo.tm_mon + 1, timeinfo.tm_mday,
                      timeinfo.tm_hour, timeinfo.tm_min, timeinfo.tm_sec);
        return static_cast<uint32_t>(now);
    }
    return 0;
}

uint32_t Esp32MqttCloudAdapter::getCurrentEpoch() const {
    time_t now = 0;
    time(&now);
    if (now > 1600000000) {
        return static_cast<uint32_t>(now);
    }
    // Return 0 when network time is not yet acquired (avoids displaying fake dates)
    return 0;
}

void Esp32MqttCloudAdapter::setHouseholdId(const char* householdId) {
    if (!householdId) return;
    std::strncpy(m_householdId, householdId, sizeof(m_householdId) - 1);
    m_householdId[sizeof(m_householdId) - 1] = '\0';
    TH_LOGF("[CloudAdapter] Active Household ID updated: %s\n", m_householdId);
    if (m_mqttConnected) {
        subscribeHouseholdTopics();
    }
}

void Esp32MqttCloudAdapter::setBrokerUri(const char* brokerUri) {
    if (!brokerUri) return;
    if (isPublicEmqxBroker(brokerUri)) {
        TH_LOG_ALWAYSF("[CloudAdapter] Ignoring public broker URI '%s' - using %s\n",
                       brokerUri, cloudBrokerUri());
        std::strncpy(m_brokerUri, cloudBrokerUri(), sizeof(m_brokerUri) - 1);
    } else {
        std::strncpy(m_brokerUri, brokerUri, sizeof(m_brokerUri) - 1);
    }
    m_brokerUri[sizeof(m_brokerUri) - 1] = '\0';
    // Defer MQTT client start until Wi-Fi is up (connect() → startMqtt).
    if (WiFi.status() == WL_CONNECTED) {
        startMqtt();
    }
}

void Esp32MqttCloudAdapter::setCredentials(const char* username, const char* password) {
    std::strncpy(m_mqttUsername, username ? username : "", sizeof(m_mqttUsername) - 1);
    m_mqttUsername[sizeof(m_mqttUsername) - 1] = '\0';
    std::strncpy(m_mqttPassword, password ? password : "", sizeof(m_mqttPassword) - 1);
    m_mqttPassword[sizeof(m_mqttPassword) - 1] = '\0';
    if (WiFi.status() == WL_CONNECTED) {
        startMqtt();
    }
}

void Esp32MqttCloudAdapter::subscribeHouseholdTopics() {
    char topicBuf[160];

    // HFMP Phase 3 preferred cmd plane (pair/sync/ota/normal) — keep legacy aliases below.
    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/cmd", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    // Legacy aliases (Phase 3 dual-subscribe until fleet drops them).
    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/bands/sync", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/points/reconcile", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/tasks/outbound", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/audio/prompt", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/setup", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/admin", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/parents/+/presence", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);

    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/revocation", m_householdId, m_hubId);
    esp_mqtt_client_subscribe(m_mqttClient, topicBuf, 1);
    TH_LOGF("[CloudAdapter] Subscribed: %s\n", topicBuf);
}

void Esp32MqttCloudAdapter::setPairingTelemetry(const char* pairEpoch, bool paired) {
    m_pairedTelemetry = paired;
    if (pairEpoch) {
        std::strncpy(m_pairEpochTelemetry, pairEpoch, sizeof(m_pairEpochTelemetry) - 1);
        m_pairEpochTelemetry[sizeof(m_pairEpochTelemetry) - 1] = '\0';
    } else {
        m_pairEpochTelemetry[0] = '\0';
    }
}

void Esp32MqttCloudAdapter::publishHeartbeat() {
    if (!m_mqttConnected) return;

    char topicBuf[128];
    std::snprintf(topicBuf, sizeof(topicBuf), "households/%s/hubs/%s/telemetry", m_householdId, m_hubId);

    char payload[576];
#ifndef TH_FIRMWARE_VERSION
#define TH_FIRMWARE_VERSION "V000.000.001"
#endif
    // Live heartbeats MUST use retain=false. mqtt.js delivers retain=1 publishes with
    // packet.retain=true even to already-subscribed clients; the PWA correctly ignores
    // those (stale Build #124 defense) and was silently dropping every presence beat.
    const char* transportMode = m_brokerPausedForHttps ? "https_lease" : "normal";
    const char* busyReason = m_httpsLeaseReason[0] ? m_httpsLeaseReason : "";
    const uint32_t leaseAgeMs =
        (m_brokerPausedForHttps && m_brokerPausedAtMs != 0) ? (millis() - m_brokerPausedAtMs) : 0u;
    if (busyReason[0]) {
        std::snprintf(
            payload, sizeof(payload),
            "{\"device_id\":\"%s\",\"firmware_version\":\"%s\",\"timestamp\":%u,\"uptime_seconds\":%lu,"
            "\"free_heap\":%u,\"wifi_connected\":%s,\"wifi_rssi\":%d,\"battery_millivolts\":4180,"
            "\"paired\":%s,\"pair_epoch\":\"%s\","
            "\"transport\":{\"mode\":\"%s\",\"busy_reason\":\"%s\",\"lease_age_ms\":%u}}",
            m_hubId, TH_FIRMWARE_VERSION, getCurrentEpoch(),
            static_cast<unsigned long>(millis() / 1000), ESP.getFreeHeap(),
            isWifiConnected() ? "true" : "false", isWifiConnected() ? WiFi.RSSI() : 0,
            m_pairedTelemetry ? "true" : "false", m_pairEpochTelemetry,
            transportMode, busyReason, static_cast<unsigned>(leaseAgeMs));
    } else {
        std::snprintf(
            payload, sizeof(payload),
            "{\"device_id\":\"%s\",\"firmware_version\":\"%s\",\"timestamp\":%u,\"uptime_seconds\":%lu,"
            "\"free_heap\":%u,\"wifi_connected\":%s,\"wifi_rssi\":%d,\"battery_millivolts\":4180,"
            "\"paired\":%s,\"pair_epoch\":\"%s\","
            "\"transport\":{\"mode\":\"%s\"}}",
            m_hubId, TH_FIRMWARE_VERSION, getCurrentEpoch(),
            static_cast<unsigned long>(millis() / 1000), ESP.getFreeHeap(),
            isWifiConnected() ? "true" : "false", isWifiConnected() ? WiFi.RSSI() : 0,
            m_pairedTelemetry ? "true" : "false", m_pairEpochTelemetry,
            transportMode);
    }

    // Pair boost or pre-pause busy beat: QoS 1 so the phone does not miss presence.
    // Steady cadence stays QoS 0 (fine at 25s; avoids outbox pressure).
    const int qos = (m_pairingPresenceBoost || busyReason[0]) ? 1 : 0;
    publishTelemetry(topicBuf, payload, qos, /*retain=*/false);
    TH_LOGF("[CloudAdapter] Telemetry Heartbeat published -> %s (qos=%d, retain=0)\n", topicBuf, qos);
}

void Esp32MqttCloudAdapter::setPairingPresenceBoost(bool enabled) {
    if (m_pairingPresenceBoost == enabled) {
        // Already boosting: still nudge an immediate beat when MQTT just came up.
        if (enabled && m_mqttConnected && m_lastHeartbeatMs == 0) {
            publishHeartbeat();
            m_lastHeartbeatMs = millis();
        }
        return;
    }
    m_pairingPresenceBoost = enabled;
    if (enabled && m_mqttConnected) {
        // Immediate beat so a phone that just scanned does not wait up to 60s.
        publishHeartbeat();
        m_lastHeartbeatMs = millis();
    }
}

namespace {
/// TCP-connect probe to an IP literal (no DNS involved). "Reachable" = connected OR actively
/// refused: an RST proves packets flow both ways. Only a full timeout means the path is dead.
bool probeTcpReachable(const IPAddress& ip, uint16_t port, uint32_t timeoutMs,
                       uint32_t& elapsedMs) {
    WiFiClient client;
    const uint32_t t0 = millis();
    const bool ok = client.connect(ip, port, static_cast<int32_t>(timeoutMs));
    elapsedMs = millis() - t0;
    client.stop();
    return ok || (elapsedMs + 300u) < timeoutMs;
}
} // namespace

void Esp32MqttCloudAdapter::startNetDoctor(uint32_t nowMs) {
    if (m_netDoctorRunning) return;
    m_lastNetDoctorMs = nowMs;
    const uint32_t largest =
        heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT);
    if (largest < 8u * 1024u) {
        TH_LOG_ALWAYSF("[NetDoctor] skipped - largest internal block only %u\n", largest);
        return;
    }
    m_netDoctorRunning = true;
    if (m_netDoctorRuns < 250) ++m_netDoctorRuns;
    if (xTaskCreatePinnedToCore(netDoctorTask, "t_net_doctor", 4096, this, 1, nullptr, 0) !=
        pdPASS) {
        m_netDoctorRunning = false;
    }
}

void Esp32MqttCloudAdapter::netDoctorTask(void* arg) {
    auto* self = static_cast<Esp32MqttCloudAdapter*>(arg);
    if (self) {
        self->runNetDoctor();
        self->m_netDoctorRunning = false;
    }
    vTaskDelete(nullptr);
}

void Esp32MqttCloudAdapter::runNetDoctor() {
    const IPAddress ip = WiFi.localIP();
    const IPAddress gw = WiFi.gatewayIP();
    const uint32_t downSec = (millis() - m_mqttDownSinceMs) / 1000u;
    TH_LOG_ALWAYSF(
        "[NetDoctor] run #%u: mqtt down %us, ip=%s gw=%s rssi=%d ch=%d bssid=%s free=%u largest=%u\n",
        static_cast<unsigned>(m_netDoctorRuns), static_cast<unsigned>(downSec),
        ip.toString().c_str(), gw.toString().c_str(), static_cast<int>(WiFi.RSSI()),
        static_cast<int>(WiFi.channel()), WiFi.BSSIDstr().c_str(),
        static_cast<unsigned>(ESP.getFreeHeap()),
        static_cast<unsigned>(
            heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)));

    // Layer 2/3: can we exchange packets with the router at all?
    uint32_t gwMs = 0;
    const bool gwOk = probeTcpReachable(gw, 80, 2500, gwMs);
    // Layer 3/4 beyond the router, still without DNS (Cloudflare anycast IP).
    uint32_t inetMs = 0;
    const bool inetOk = probeTcpReachable(IPAddress(1, 1, 1, 1), 443, 3500, inetMs);
    // Layer 7: resolve the broker through whatever DNS servers lwIP currently holds.
    IPAddress resolved;
    const uint32_t dnsT0 = millis();
    const bool dnsOk = WiFi.hostByName("your-broker.emqxsl.com", resolved) == 1;
    const uint32_t dnsMs = millis() - dnsT0;

    TH_LOG_ALWAYSF(
        "[NetDoctor] gateway=%s(%ums) internet-by-IP=%s(%ums) dns=%s(%ums %s)\n",
        gwOk ? "OK" : "DEAD", static_cast<unsigned>(gwMs), inetOk ? "OK" : "DEAD",
        static_cast<unsigned>(inetMs), dnsOk ? "OK" : "FAIL", static_cast<unsigned>(dnsMs),
        dnsOk ? resolved.toString().c_str() : "-");

    if (gwOk && inetOk && dnsOk) {
        TH_LOG_ALWAYSLN(
            "[NetDoctor] network path healthy - broker/TLS side is failing; mqtt_task keeps retrying");
        return;
    }
    if (gwOk && inetOk && !dnsOk) {
        TH_LOG_ALWAYSLN("[NetDoctor] verdict: DNS-only failure (packets flow, resolver does not)");
    } else if (gwOk && !inetOk) {
        TH_LOG_ALWAYSLN("[NetDoctor] verdict: router reachable but upstream/internet is not");
    } else {
        TH_LOG_ALWAYSLN(
            "[NetDoctor] verdict: Wi-Fi reports connected but the data plane is DEAD (stale association)");
    }

    // Heal: first re-associate (also re-runs DHCP + ARP), later bounce the whole STA.
    if (m_netDoctorRuns < 3) {
        TH_LOG_ALWAYSLN("[NetDoctor] heal: WiFi.reconnect() (re-associate + DHCP)");
        WiFi.reconnect();
    } else {
        const String ssid = WiFi.SSID();
        const String psk = WiFi.psk();
        TH_LOG_ALWAYSF("[NetDoctor] heal: full STA restart (ssid=%s)\n", ssid.c_str());
        WiFi.disconnect(false, false);
        vTaskDelay(pdMS_TO_TICKS(1500));
        if (ssid.length() > 0) {
            WiFi.begin(ssid.c_str(), psk.c_str());
        } else {
            WiFi.begin();
        }
    }
    m_needsNetworkStabilityReapply = true;
}

void Esp32MqttCloudAdapter::loop() {
    uint32_t now = millis();

    // Ensure network stability (Wi-Fi PS NONE and Google DNS 8.8.8.8 in slot 0) while connected,
    // and auto-reconnect Wi-Fi if the AP dropped the station.
    if (isWifiConnected()) {
        m_wifiDisconnectedAtMs = 0;
        static uint32_t s_lastStabilityCheckMs = 0;
        if (m_needsNetworkStabilityReapply || now - s_lastStabilityCheckMs >= 30000 || s_lastStabilityCheckMs == 0) {
            m_needsNetworkStabilityReapply = false;
            s_lastStabilityCheckMs = now;
            configureNetworkStability();
        }
        if (!m_sntpConfigured) {
            TH_LOGLN("[CloudAdapter] Wi-Fi connected — configuring SNTP (pool.ntp.org, time.google.com)...");
            configTime(0, 0, "pool.ntp.org", "time.google.com");
            m_sntpConfigured = true;
        }
        if (!m_sntpSynced && (now - m_lastWifiCheckMs > 3000)) {
            m_lastWifiCheckMs = now;
            syncNetworkTime();
        }
    } else {
        if (m_wifiDisconnectedAtMs == 0) {
            m_wifiDisconnectedAtMs = now;
        } else if (now - m_wifiDisconnectedAtMs >= 10000u) {
            m_wifiDisconnectedAtMs = now;
            TH_LOG_ALWAYSLN("[CloudAdapter] Wi-Fi disconnected for >=10s — triggering WiFi.reconnect()");
            WiFi.reconnect();
        }
    }

    // Check SNTP sync periodically until acquired
    if (!m_sntpSynced && isWifiConnected() && (now - m_lastWifiCheckMs > 5000)) {
        m_lastWifiCheckMs = now;
        syncNetworkTime();
    }

    // Abandoned CDN/OTA pause without resume leaves the glass offline.
    // Must exceed worst-case OTA binary download (minutes). Pair/Forget does not
    // wait on this — ensureMqttBrokerRunning clears the pause immediately.
    if (m_brokerPausedForHttps && m_brokerPausedAtMs != 0 &&
        (now - m_brokerPausedAtMs) > kHttpsPauseWatchdogMs) {
        TH_LOG_ALWAYSLN(
            "[CloudAdapter] HTTPS MQTT pause watchdog (10m) — forcing resume");
        m_brokerPausedForHttps = false;
        m_brokerPausedAtMs = 0;
        if (!m_mqttClient && isWifiConnected() && hasMqttCredentials()) {
            startMqtt();
        }
    }

    // Retry MQTT start when we deferred for TLS heap headroom.
    if (!m_brokerPausedForHttps && m_mqttStartDeferred && !m_mqttClient && isWifiConnected() &&
        (m_lastDeferredMqttRetryMs == 0 || (now - m_lastDeferredMqttRetryMs) >= 3000)) {
        m_lastDeferredMqttRetryMs = now;
        TH_LOG_ALWAYSLN("[CloudAdapter] Retrying deferred MQTT start...");
        startMqtt();
    }

    // Non-blocking disconnect watchdog: NEVER call esp_mqtt_client_stop/destroy here!
    // esp_mqtt_client_stop() blocks loopTask (Core 1 LVGL/touch) for up to 23s if mqtt_task
    // is inside getaddrinfo() or TLS handshake, which freezes the touch screen and backlight.
    if (!m_brokerPausedForHttps && isWifiConnected() && hasMqttCredentials()) {
        if (!m_mqttConnected) {
            if (m_mqttDownSinceMs == 0) {
                m_mqttDownSinceMs = now;
            }
            // Fast NetDoctor: probe after 18s of sustained disconnect instead of 45s.
            // When mesh APs drop the station data plane silently, WiFi.reconnect() heals it in ~2s.
            if (!m_netDoctorRunning && (now - m_mqttDownSinceMs) >= 18000u &&
                (m_lastNetDoctorMs == 0 || (now - m_lastNetDoctorMs) >= 45000u)) {
                startNetDoctor(now);
            }
            if (!m_mqttClient && !m_mqttStartDeferred) {
                startMqtt();
            } else if (m_disconnectedAtMs == 0) {
                m_disconnectedAtMs = now;
            } else if ((now - m_disconnectedAtMs) >= 30000u) {
                m_disconnectedAtMs = now;
                configureNetworkStability();
                if (m_mqttClient) {
                    esp_mqtt_client_reconnect(m_mqttClient);
                }
            }
        } else {
            m_disconnectedAtMs = 0;
            m_mqttDownSinceMs = 0;
            m_netDoctorRuns = 0;
        }
    }

    // Steady 25s telemetry keeps NAT/firewall state warm and gives the PWA fast passive presence
    // (offline chip arms at 90s ≈ 3 missed beats). ~5s while Pair QR is up so pair-wait cannot race.
    const uint32_t heartbeatMs = m_pairingPresenceBoost ? 5000u : 25000u;
    if (m_mqttConnected && (now - m_lastHeartbeatMs >= heartbeatMs || m_lastHeartbeatMs == 0)) {
        m_lastHeartbeatMs = now;
        publishHeartbeat();
    }
}

void Esp32MqttCloudAdapter::handleMqttEvent(Esp32MqttCloudAdapter* self,
                                             esp_mqtt_event_handle_t event) {
    if (!self || !event) return;

    switch (event->event_id) {
        case MQTT_EVENT_CONNECTED:
            TH_LOGLN("[CloudAdapter] MQTT Connected to broker!");
            self->m_mqttConnected = true;
            self->m_disconnectedAtMs = 0;
            self->m_lastHeartbeatMs = 0; // Trigger immediate heartbeat on Core 1 loopTask (avoids dual-task socket race)
            self->subscribeHouseholdTopics();
            // Drop any legacy retain=1 telemetry so reconnecting phones never ingest a ghost beat.
            self->clearRetainedTelemetry();
            break;

        case MQTT_EVENT_DISCONNECTED:
            TH_LOGLN("[CloudAdapter] MQTT Disconnected from broker");
            self->m_mqttConnected = false;
            self->m_needsNetworkStabilityReapply = true;
            self->freeChunkBufferUnlocked();
            if (self->m_disconnectedAtMs == 0) {
                self->m_disconnectedAtMs = millis();
            }
            break;

        case MQTT_EVENT_SUBSCRIBED:
            TH_LOGF("[CloudAdapter] Topic subscription ACK (msg_id=%d)\n", event->msg_id);
            break;

        case MQTT_EVENT_DATA: {
            if (!self->m_messageHandler || !event->data || event->data_len <= 0) {
                break;
            }

            const bool isFragmented = (event->total_data_len > event->data_len);

            if (!isFragmented && event->current_data_offset == 0) {
                // Fast single-packet path: zero allocation in adapter
                self->freeChunkBufferUnlocked();
                char topic[160];
                topic[0] = '\0';
                const int tlen = event->topic_len;
                if (tlen > 0 && tlen < static_cast<int>(sizeof(topic))) {
                    std::memcpy(topic, event->topic, static_cast<size_t>(tlen));
                    topic[tlen] = '\0';
                }
                self->m_messageHandler(topic, event->data, static_cast<size_t>(event->data_len),
                                       self->m_handlerUserData);
                break;
            }

            // Fragmented message reassembly path (e.g. large HOUSEHOLD_STATE_SYNC > 16KB)
            if (event->current_data_offset == 0) {
                self->freeChunkBufferUnlocked();
                if (event->total_data_len <= 0 || event->total_data_len > 131072) {
                    TH_LOGF("[CloudAdapter] Reject oversized MQTT packet total=%d\n", event->total_data_len);
                    break;
                }
                const int tlen = event->topic_len;
                if (tlen > 0 && tlen < static_cast<int>(sizeof(self->m_inboundTopic))) {
                    std::memcpy(self->m_inboundTopic, event->topic, static_cast<size_t>(tlen));
                    self->m_inboundTopic[tlen] = '\0';
                } else {
                    self->m_inboundTopic[0] = '\0';
                }

#if defined(ESP_PLATFORM) || defined(ARDUINO_ARCH_ESP32)
                if (psramFound()) {
                    self->m_chunkBuffer = static_cast<char*>(ps_malloc(event->total_data_len + 1));
                }
#endif
                if (!self->m_chunkBuffer) {
                    self->m_chunkBuffer = static_cast<char*>(std::malloc(event->total_data_len + 1));
                }
                if (!self->m_chunkBuffer) {
                    TH_LOGF("[CloudAdapter] OOM allocating MQTT chunk reassembly buffer (%d bytes)\n",
                            event->total_data_len);
                    break;
                }
                self->m_chunkTotalLen = static_cast<size_t>(event->total_data_len);
                self->m_chunkReceivedLen = 0;
            }

            if (self->m_chunkBuffer &&
                (static_cast<size_t>(event->current_data_offset) + static_cast<size_t>(event->data_len)) <= self->m_chunkTotalLen) {
                std::memcpy(self->m_chunkBuffer + event->current_data_offset, event->data,
                            static_cast<size_t>(event->data_len));
                self->m_chunkReceivedLen += static_cast<size_t>(event->data_len);

                if (self->m_chunkReceivedLen >= self->m_chunkTotalLen) {
                    self->m_chunkBuffer[self->m_chunkTotalLen] = '\0';
                    self->m_messageHandler(self->m_inboundTopic, self->m_chunkBuffer,
                                           self->m_chunkTotalLen, self->m_handlerUserData);
                    self->freeChunkBufferUnlocked();
                }
            }
            break;
        }

        case MQTT_EVENT_ERROR:
            self->m_needsNetworkStabilityReapply = true;
            self->freeChunkBufferUnlocked();
#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
            if (event->error_handle) {
                TH_LOG_ALWAYSF("[CloudAdapter] MQTT Error: type=%d esp_tls=0x%x stack=0x%x sock_errno=%d\n",
                    event->error_handle->error_type,
                    event->error_handle->esp_tls_last_esp_err,
                    event->error_handle->esp_tls_stack_err,
                    event->error_handle->esp_transport_sock_errno);
            } else {
                TH_LOGLN("[CloudAdapter] MQTT Error event encountered");
            }
#else
            TH_LOGLN("[CloudAdapter] MQTT Error event encountered");
#endif
            logMqttHeap("mqtt-error");
            break;

        default:
            break;
    }
}

#if defined(ESP_IDF_VERSION_MAJOR) && (ESP_IDF_VERSION_MAJOR >= 5)
void Esp32MqttCloudAdapter::mqttEventHandler(void* handler_args, esp_event_base_t /*event_base*/,
                                             int32_t /*event_id*/, void* event_data) {
    handleMqttEvent(static_cast<Esp32MqttCloudAdapter*>(handler_args),
                    static_cast<esp_mqtt_event_handle_t>(event_data));
}
#else
esp_err_t Esp32MqttCloudAdapter::mqttEventHandler(esp_mqtt_event_handle_t event) {
    auto* self = event ? static_cast<Esp32MqttCloudAdapter*>(event->user_context) : nullptr;
    handleMqttEvent(self, event);
    return ESP_OK;
}
#endif

} // namespace tappyheroes::adapters

