// =============================================================================
// Load HUB_MQTT_* / VITE_MQTT_* from environment and optional .env files.
// =============================================================================
#pragma once

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <string>

namespace tappyheroes::sim {

struct SimMqttConfig {
    std::string brokerUri = "mqtts://your-broker.emqxsl.com:8883";
    std::string username;
    std::string password;
    std::string hubId = "HF-HUB-SIMULATOR01";
    std::string householdId = "hh-1";
};

inline void applyEnvKey(SimMqttConfig& cfg, const std::string& key, const std::string& val) {
    if (val.empty()) return;
    if (key == "HUB_MQTT_BROKER_URL" || key == "VITE_MQTT_BROKER_URL") {
        // PWA uses wss://…:8084/mqtt — hub/sim need mqtts://…:8883
        if (val.rfind("wss://", 0) == 0 || val.rfind("ws://", 0) == 0) {
            std::string host = val;
            const auto schemeEnd = host.find("://");
            if (schemeEnd != std::string::npos) host = host.substr(schemeEnd + 3);
            const auto slash = host.find('/');
            if (slash != std::string::npos) host = host.substr(0, slash);
            const auto colon = host.find(':');
            if (colon != std::string::npos) host = host.substr(0, colon);
            cfg.brokerUri = "mqtts://" + host + ":8883";
        } else {
            cfg.brokerUri = val;
        }
    } else if (key == "HUB_MQTT_USERNAME" || key == "VITE_MQTT_USERNAME") {
        // Prefer HUB_ credentials when both exist — set only if empty or HUB_ key.
        if (key.rfind("HUB_", 0) == 0 || cfg.username.empty()) cfg.username = val;
    } else if (key == "HUB_MQTT_PASSWORD" || key == "VITE_MQTT_PASSWORD") {
        if (key.rfind("HUB_", 0) == 0 || cfg.password.empty()) cfg.password = val;
    } else if (key == "HUB_SIM_HUB_ID") {
        cfg.hubId = val;
    } else if (key == "HUB_SIM_HOUSEHOLD_ID") {
        cfg.householdId = val;
    }
}

inline void loadEnvFile(SimMqttConfig& cfg, const char* path) {
    std::ifstream in(path);
    if (!in) return;
    std::string line;
    while (std::getline(in, line)) {
        if (line.empty() || line[0] == '#') continue;
        const auto eq = line.find('=');
        if (eq == std::string::npos) continue;
        std::string key = line.substr(0, eq);
        std::string val = line.substr(eq + 1);
        while (!val.empty() && (val.back() == '\r' || val.back() == '\n')) val.pop_back();
        if (!val.empty() && val.front() == '"' && val.back() == '"') {
            val = val.substr(1, val.size() - 2);
        }
        applyEnvKey(cfg, key, val);
    }
}

inline SimMqttConfig loadMqttConfigFromEnv() {
    SimMqttConfig cfg;
    // Lower priority first, then higher (HUB_ / process env wins).
    loadEnvFile(cfg, "app/.env.development");
    loadEnvFile(cfg, "app/.env.local");
    loadEnvFile(cfg, "secrets/mqtt.env");
    loadEnvFile(cfg, "sim/mqtt.env");
    loadEnvFile(cfg, "mqtt.env");

    const char* keys[] = {
        "HUB_MQTT_BROKER_URL", "VITE_MQTT_BROKER_URL",
        "HUB_MQTT_USERNAME", "VITE_MQTT_USERNAME",
        "HUB_MQTT_PASSWORD", "VITE_MQTT_PASSWORD",
        "HUB_SIM_HUB_ID", "HUB_SIM_HOUSEHOLD_ID",
    };
    for (const char* k : keys) {
        if (const char* v = std::getenv(k)) {
            applyEnvKey(cfg, k, v);
        }
    }
    return cfg;
}

} // namespace tappyheroes::sim
