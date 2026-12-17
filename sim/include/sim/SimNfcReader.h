// =============================================================================
// Simulated PN532 — keyboard injects a Quest Band UID into the coordinator.
// =============================================================================
#pragma once

#include "hal/INfcReader.h"
#include <cstring>

namespace tappyheroes::sim {

class SimNfcReader : public hal::INfcReader {
public:
    bool initialize() override {
        m_operational = true;
        return true;
    }

    bool pollTag(hal::NfcTagResult& outResult, uint32_t) override {
        outResult = {};
        if (!m_pending) return false;
        outResult = m_pendingTag;
        m_pending = false;
        return true;
    }

    bool readPayload(uint8_t, uint8_t*, size_t) override { return false; }
    bool writePayload(uint8_t, const uint8_t*, size_t) override { return false; }
    bool isOperational() const override { return m_operational; }

    /// Inject a 4–7 byte UID (or parse 8–14 hex chars).
    void injectUidHex(const char* hex) {
        if (!hex) return;
        hal::NfcTagResult tag{};
        tag.detected = true;
        size_t nibbles = 0;
        uint8_t byte = 0;
        for (const char* p = hex; *p && tag.uidLength < sizeof(tag.uid); ++p) {
            char c = *p;
            if (c == ' ' || c == ':' || c == '-') continue;
            int v = -1;
            if (c >= '0' && c <= '9') v = c - '0';
            else if (c >= 'a' && c <= 'f') v = 10 + c - 'a';
            else if (c >= 'A' && c <= 'F') v = 10 + c - 'A';
            if (v < 0) continue;
            if ((nibbles & 1) == 0) {
                byte = static_cast<uint8_t>(v << 4);
            } else {
                byte = static_cast<uint8_t>(byte | v);
                tag.uid[tag.uidLength++] = byte;
            }
            ++nibbles;
        }
        if (tag.uidLength == 0) return;
        m_pendingTag = tag;
        m_pending = true;
    }

    void injectUidBytes(const uint8_t* uid, uint8_t len) {
        if (!uid || len == 0 || len > sizeof(m_pendingTag.uid)) return;
        m_pendingTag = {};
        m_pendingTag.detected = true;
        m_pendingTag.uidLength = len;
        std::memcpy(m_pendingTag.uid, uid, len);
        m_pending = true;
    }

private:
    bool m_operational = false;
    bool m_pending = false;
    hal::NfcTagResult m_pendingTag{};
};

} // namespace tappyheroes::sim
