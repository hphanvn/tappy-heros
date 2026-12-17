// =============================================================================
// Tappy Heroes — Application: Inter-Task Event Bus Definitions
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>

namespace tappyheroes::app {

enum class EventType : uint8_t {
    NONE = 0,
    NFC_TAG_DETECTED,
    CHORE_CONFIRMED,
    COOLDOWN_BLOCKED,
    AUDIO_FINISHED,
    WIFI_STATE_CHANGED,
    NOCTURNAL_REVOKE,
    HOUSEHOLD_SYNC_APPLIED,
    QUEST_DUE,
    QUEST_COMPLETED,
    BOOT_GATE_OPENED
};

struct AppEvent {
    EventType type = EventType::NONE;
    union Payload {
        struct NfcPayload {
            uint8_t uid[7];
            uint8_t uidLength;
        } nfc;

        struct ChorePayload {
            uint16_t habitId;
            uint32_t earnedPoints;
            bool leveledUp;
        } chore;

        struct CooldownPayload {
            uint16_t habitId;
            uint32_t remainingSeconds;
        } cooldown;

        struct WifiPayload {
            bool connected;
            int8_t rssi;
        } wifi;

        struct RevokePayload {
            uint32_t recordId;
            uint32_t pointsDeducted;
        } revoke;

        Payload() { std::memset(this, 0, sizeof(Payload)); }
    } payload;
};

} // namespace tappyheroes::app

