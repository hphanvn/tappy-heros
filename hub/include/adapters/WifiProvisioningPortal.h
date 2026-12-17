// =============================================================================
// Tappy Heroes — Adapters: WifiProvisioningPortal
// SoftAP + captive-portal DNS/HTTP Wi-Fi provisioning (no USB cable required).
// Broadcasts an open "Kiddoji-Setup-XXXX" network; a phone connecting to it is
// redirected (via DNS hijack) to a simple HTML form to pick a home network and
// enter its password, which is then handed back to the caller to persist/connect.
// =============================================================================
#pragma once

#include <WiFi.h>
#include <WebServer.h>
#include <DNSServer.h>
#if defined(ESP_PLATFORM)
#include <esp_random.h>
#endif
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <vector>
#include "board/Log.h"

namespace tappyheroes::adapters {

/// Callback invoked once the parent submits Wi-Fi credentials via the captive portal form.
using WifiCredentialsSubmittedHandler = void (*)(const char* ssid, const char* password, void* userData);

class WifiProvisioningPortal {
public:
    WifiProvisioningPortal()
        : m_httpServer(80),
          m_active(false),
          m_scanDone(false),
          m_scanRetryLeft(0),
          m_nextScanRetryMs(0),
          m_stopScheduledAtMs(0),
          m_handler(nullptr),
          m_handlerUserData(nullptr) {
        m_apSsid[0] = '\0';
        m_apPassword[0] = '\0';
    }

    /// Starts SoftAP (WPA2-PSK secured) + captive DNS/HTTP, then scans nearby Wi-Fi networks.
    void start() {
        if (m_active) return;

        uint8_t mac[6] = {0};
        WiFi.macAddress(mac);
        snprintf(m_apSsid, sizeof(m_apSsid), "Kiddoji-Setup-%02X%02X", mac[4], mac[5]);
        generateApPin(m_apPassword, sizeof(m_apPassword));

        // Leave any prior STA association cleanly, but keep the radio available for SoftAP.
        WiFi.persistent(false);
        WiFi.disconnect(false /* wifioff */, true /* eraseAP */);
        delay(100);

        // SoftAP first — parent can already see/join Kiddoji-Setup while we scan.
        if (!startSoftAp()) {
            TH_LOGLN("[WifiProvisioning] SoftAP start FAILED - retrying once");
            delay(200);
            if (!startSoftAp()) {
                TH_LOGLN("[WifiProvisioning] SoftAP start FAILED after retry");
                m_apSsid[0] = '\0';
                m_apPassword[0] = '\0';
                return;
            }
        }

        m_dnsServer.setErrorReplyCode(DNSReplyCode::NoError);
        m_dnsServer.start(53, "*", WiFi.softAPIP());

        m_httpServer.on("/", HTTP_GET, [this]() { handleRoot(); });
        m_httpServer.on("/save", HTTP_POST, [this]() { handleSave(); });
        m_httpServer.on("/status", HTTP_GET, [this]() { handleStatus(); });
        // Phone captive-portal probes — serve portal content immediately (no "handler not found").
        m_httpServer.on("/generate_204", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/gen_204", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/hotspot-detect.html", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/library/test/success.html", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/ncsi.txt", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/connecttest.txt", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/fwlink/", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.on("/canonical.html", HTTP_GET, [this]() { handleCaptivePortalRedirect(); });
        m_httpServer.onNotFound([this]() { handleCaptivePortalRedirect(); });
        m_httpServer.begin();

        m_active = true;
        m_scannedOptionsHtml = "";
        m_cachedPage = "";
        m_scanDone = false;
        m_scanRetryLeft = 2;
        m_nextScanRetryMs = 0;
        TH_LOGF("[WifiProvisioning] SoftAP started: SSID='%s' IP=%s\n",
                      m_apSsid, WiFi.softAPIP().toString().c_str());

        // Blocking STA scan while SoftAP is up (WIFI_AP_STA). Async scan was racing
        // captive probes and caching an empty dropdown before results arrived.
        refreshScannedNetworksBlocking();
        if (m_scannedOptionsHtml.length() == 0) {
            // Radio may still be settling — loop() retries after a short delay.
            TH_LOGLN("[WifiProvisioning] Initial SSID scan empty — will retry in loop()");
            m_nextScanRetryMs = millis() + 2500u;
        }
    }

    /// Stops the AP/DNS/HTTP servers — call once valid credentials have been captured.
    void stop() {
        if (!m_active) return;
        m_stopScheduledAtMs = 0;
        m_dnsServer.stop();
        m_httpServer.stop();
        WiFi.scanDelete();
        WiFi.softAPdisconnect(true);
        WiFi.mode(WIFI_STA);
        WiFi.disconnect(false, false);
        delay(100);
        m_active = false;
        m_scanDone = false;
        m_scanRetryLeft = 0;
        m_nextScanRetryMs = 0;
        m_cachedPage = "";
        m_pendingSsid = "";
        m_pendingPass = "";
        TH_LOGLN("[WifiProvisioning] SoftAP portal stopped - radio in STA mode");
    }

    bool isActive() const { return m_active; }

    /// Must be called frequently (every main-loop iteration) while active() to service requests.
    void loop() {
        if (!m_active) return;
        // DNS first — captive redirect depends on hijacked lookups answering quickly.
        m_dnsServer.processNextRequest();
        m_httpServer.handleClient();

        // Deferred stop after /save HTTP 200 so TCP response flushes cleanly before teardown.
        if (m_stopScheduledAtMs != 0 &&
            static_cast<int32_t>(millis() - m_stopScheduledAtMs) >= 0) {
            String ssidCopy = m_pendingSsid;
            String passCopy = m_pendingPass;
            stop();
            if (m_handler) {
                m_handler(ssidCopy.c_str(), passCopy.c_str(), m_handlerUserData);
            }
            return;
        }

        // If first scan missed networks (radio still settling), retry without
        // hammering every loop tick — only when the dropdown is still empty.
        if (m_scannedOptionsHtml.length() == 0 && m_scanRetryLeft > 0 &&
            m_nextScanRetryMs != 0 && static_cast<int32_t>(millis() - m_nextScanRetryMs) >= 0) {
            --m_scanRetryLeft;
            m_nextScanRetryMs = (m_scanRetryLeft > 0) ? (millis() + 2500u) : 0;
            refreshScannedNetworksBlocking();
        }
    }

    /// Registers the callback fired when the parent submits SSID/password via the portal form.
    void setCredentialsSubmittedHandler(WifiCredentialsSubmittedHandler handler, void* userData = nullptr) {
        m_handler = handler;
        m_handlerUserData = userData;
    }

    const char* getApSsid() const { return m_apSsid; }
    const char* getApPassword() const { return m_apPassword; }

    /// Formats standard `WIFI:T:WPA;S:<ssid>;P:<pin>;;` QR string for zero-typing SoftAP join.
    void buildWifiQrString(char* out, size_t outCap) const {
        if (!out || outCap == 0) return;
        std::snprintf(out, outCap, "WIFI:T:WPA;S:%s;P:%s;;", m_apSsid, m_apPassword);
    }

private:
    static void generateApPin(char* out, size_t outCap) {
        if (!out || outCap < 9) return;
        static constexpr char kChars[] = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        static constexpr size_t kN = sizeof(kChars) - 1;
        for (size_t i = 0; i < 8; ++i) {
#if defined(ESP_PLATFORM)
            const uint32_t r = esp_random();
#else
            const uint32_t r = static_cast<uint32_t>(millis() ^ (i * 2654435761u));
#endif
            out[i] = kChars[r % kN];
        }
        out[8] = '\0';
    }

    bool startSoftAp() {
        // AP+STA is required so STA scan can list home networks while SoftAP is up.
        WiFi.mode(WIFI_AP_STA);
        delay(50);
        const char* apPass = m_apPassword[0] ? m_apPassword : nullptr;
        const bool ok = WiFi.softAP(m_apSsid, apPass, 1 /* channel */, 0 /* not hidden */, 4);
        delay(150);
        if (!ok || WiFi.softAPIP() == IPAddress()) {
            // Fallback: AP-only recovers a stuck radio, but STA scan will not work —
            // parent can still type the SSID manually.
            WiFi.mode(WIFI_AP);
            delay(50);
            const bool okAp = WiFi.softAP(m_apSsid, apPass, 1, 0, 4);
            delay(150);
            return okAp && WiFi.softAPIP() != IPAddress();
        }
        return true;
    }

    void refreshScannedNetworksBlocking() {
        // Ensure STA interface is available for scan (SoftAP-only mode cannot list APs).
        if (WiFi.getMode() == WIFI_AP) {
            WiFi.mode(WIFI_AP_STA);
            delay(50);
            const char* apPass = m_apPassword[0] ? m_apPassword : nullptr;
            (void)WiFi.softAP(m_apSsid, apPass, 1, 0, 4);
            delay(100);
        }

        WiFi.scanDelete();
        int found = WIFI_SCAN_FAILED;
        for (int attempt = 0; attempt < 2 && found < 0; ++attempt) {
            found = WiFi.scanNetworks(/* async= */ false, /* hidden= */ false);
            if (found < 0) {
                TH_LOGF("[WifiProvisioning] Wi-Fi scan attempt %d failed (code %d)\n",
                              attempt + 1, found);
                delay(200);
            }
        }

        m_scannedOptionsHtml = "";
        if (found > 0) {
            struct NetEntry {
                String ssid;
                int32_t rssi;
            };
            std::vector<NetEntry> unique;
            unique.reserve(static_cast<size_t>(found));
            for (int i = 0; i < found; ++i) {
                String ssid = WiFi.SSID(i);
                if (ssid.length() == 0 || ssid == m_apSsid) continue;
                const int32_t rssi = WiFi.RSSI(i);
                bool merged = false;
                for (auto& item : unique) {
                    if (item.ssid == ssid) {
                        if (rssi > item.rssi) item.rssi = rssi;
                        merged = true;
                        break;
                    }
                }
                if (!merged && unique.size() < 32) {
                    unique.push_back({ssid, rssi});
                }
            }
            std::sort(unique.begin(), unique.end(),
                      [](const NetEntry& a, const NetEntry& b) { return a.rssi > b.rssi; });
            for (const auto& item : unique) {
                m_scannedOptionsHtml += "<option value=\"" + htmlEscape(item.ssid) + "\">"
                    + htmlEscape(item.ssid) + "</option>";
            }
        }
        WiFi.scanDelete();
        m_cachedPage = "";
        m_scanDone = (m_scannedOptionsHtml.length() > 0) || (m_scanRetryLeft == 0);
        TH_LOGF("[WifiProvisioning] Wi-Fi scan found %d network(s) (options=%u)\n",
                      found >= 0 ? found : 0,
                      static_cast<unsigned>(m_scannedOptionsHtml.length()));
    }

    void buildPage() {
        String options = m_scannedOptionsHtml;
        options += "<option value=''>-- Type network name below --</option>";

        // Auto-reload while the list is still empty so a late scan fills the dropdown.
        const bool waitingForList =
            (m_scannedOptionsHtml.length() == 0 && (m_scanRetryLeft > 0 || !m_scanDone));
        String refresh =
            waitingForList ? "<meta http-equiv='refresh' content='2'>" : "";

        m_cachedPage.reserve(1500 + options.length());
        m_cachedPage =
            "<!DOCTYPE html><html><head><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            + refresh +
            "<title>Hero Hub Setup</title>"
            "<style>"
            "body{font-family:system-ui,sans-serif;background:#0D1117;color:#fff;"
            "padding:20px;max-width:420px;margin:auto}"
            "h1{color:#FBBF24;font-size:1.25rem;margin:0 0 8px}"
            "p{color:#94A3B8;font-size:.85rem;margin:0 0 16px}"
            "label{display:block;margin:12px 0 4px;color:#94A3B8;font-size:.8rem}"
            "select,input{width:100%;padding:10px;border-radius:8px;border:1px solid #30363D;"
            "background:#161B22;color:#fff;font-size:1rem;box-sizing:border-box}"
            "button{margin-top:18px;width:100%;padding:12px;border-radius:12px;border:none;"
            "background:#38BDF8;color:#000;font-weight:700;font-size:1rem}"
            "</style></head><body>"
            "<h1>Connect Hero Hub</h1>"
            "<p>Pick your home Wi-Fi and enter its password.</p>"
            "<form action='/save' method='POST'>"
            "<label>Wi-Fi Network</label><select name='ssid'>" + options + "</select>"
            "<label>Or type the network name</label>"
            "<input type='text' name='ssid_manual' placeholder='Network name (SSID)' "
            "autocapitalize='none' autocomplete='off'>"
            "<label>Password</label>"
            "<input type='password' name='pass' autocomplete='current-password'>"
            "<button type='submit'>Connect Hero Hub</button>"
            "</form></body></html>";
    }

    void handleRoot() {
        // Rebuild when empty or after a fresh scan cleared the cache.
        if (m_cachedPage.length() == 0) {
            buildPage();
        }
        m_httpServer.sendHeader("Cache-Control", "no-cache, no-store, must-revalidate");
        m_httpServer.sendHeader("Pragma", "no-cache");
        m_httpServer.send(200, "text/html", m_cachedPage);
    }

    void handleSave() {
        String ssid = m_httpServer.arg("ssid_manual");
        ssid.trim();
        if (ssid.length() == 0) {
            ssid = m_httpServer.arg("ssid");
        }
        String pass = m_httpServer.arg("pass");

        if (ssid.length() == 0) {
            m_httpServer.send(400, "text/plain", "Missing Wi-Fi network selection.");
            return;
        }

        m_httpServer.sendHeader("Connection", "close");
        m_httpServer.send(200, "text/html",
            "<!DOCTYPE html><html><body style='font-family:system-ui,sans-serif;"
            "background:#0D1117;color:#fff;padding:24px'>"
            "<h2 style='color:#22C55E'>Connecting Hero Hub&hellip;</h2>"
            "<p>Credentials sent. Return to the Tappy Heroes app while your Hub joins Wi-Fi.</p>"
            "</body></html>");

        // Defer teardown ~350ms so HTTP 200 flushes cleanly before closing SoftAP.
        m_pendingSsid = ssid;
        m_pendingPass = pass;
        m_stopScheduledAtMs = millis() + 350u;
    }

    void handleStatus() {
        char buf[192];
        const bool connected = (WiFi.status() == WL_CONNECTED);
        String ip = connected ? WiFi.localIP().toString() : "";
        String curSsid = connected ? WiFi.SSID() : "";
        std::snprintf(buf, sizeof(buf),
                      "{\"wifi_connected\":%s,\"ssid\":\"%s\",\"ip\":\"%s\",\"rssi\":%d}",
                      connected ? "true" : "false",
                      curSsid.c_str(),
                      ip.c_str(),
                      connected ? WiFi.RSSI() : 0);
        m_httpServer.send(200, "application/json", buf);
    }

    void handleCaptivePortalRedirect() {
        // Serve the portal page directly (HTTP 200) rather than a 302 redirect — iOS/Android
        // captive-portal probes pop the sign-in sheet when they get unexpected HTML content.
        handleRoot();
    }

    static String htmlEscape(const String& in) {
        String out = in;
        out.replace("&", "&amp;");
        out.replace("<", "&lt;");
        out.replace(">", "&gt;");
        out.replace("\"", "&quot;");
        return out;
    }

    WebServer m_httpServer;
    DNSServer m_dnsServer;
    bool m_active;
    bool m_scanDone;
    uint8_t m_scanRetryLeft;
    uint32_t m_nextScanRetryMs;
    uint32_t m_stopScheduledAtMs;
    char m_apSsid[32];
    char m_apPassword[16];
    String m_scannedOptionsHtml;
    String m_cachedPage;
    String m_pendingSsid;
    String m_pendingPass;
    WifiCredentialsSubmittedHandler m_handler;
    void* m_handlerUserData;
};

} // namespace tappyheroes::adapters
