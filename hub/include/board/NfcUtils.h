// =============================================================================
// Tappy Heroes — NFC Utilities (pure C++, no hardware dependency)
//
// Testable helper functions for NFC UID handling, hero figure data
// serialisation / deserialisation, and tag data validation.
// =============================================================================

#pragma once

#include <cstdint>
#include <cstddef>
#include <cstring>
#include <cstdio>

namespace nfc {

// ---- Constants -------------------------------------------------------------
constexpr size_t  MAX_UID_LENGTH  = 10;   // Longest UID (ISO 14443-3)
constexpr size_t  MAX_NAME_LENGTH = 31;   // Max hero name (+ null terminator)
constexpr uint8_t HERO_DATA_MIN_SIZE = 8; // heroId(2) + level(1) + xp(4) + nameLen(1)

// ---- Hero figure data stored on NFC tag ------------------------------------
struct HeroData {
    uint8_t  uid[MAX_UID_LENGTH];
    uint8_t  uidLength;
    uint16_t heroId;
    uint8_t  level;
    uint32_t experience;
    char     name[MAX_NAME_LENGTH + 1];
    bool     valid;
};

// ---- UID helpers -----------------------------------------------------------

/// Format UID bytes as a colon-separated hex string (e.g. "04:A3:2B:7F").
/// @return  Number of characters written (excluding null terminator).
inline size_t formatUid(const uint8_t* uid, uint8_t length,
                        char* out, size_t outSize) {
    if (!uid || !out || outSize == 0 || length == 0) return 0;

    size_t pos = 0;
    for (uint8_t i = 0; i < length; i++) {
        if (pos + 3 >= outSize) break;          // need room for "XX\0" or ":XX\0"
        if (i > 0) out[pos++] = ':';
        int written = snprintf(out + pos, outSize - pos, "%02X", uid[i]);
        if (written < 0) break;
        pos += static_cast<size_t>(written);
    }
    return pos;
}

/// Parse a colon-separated hex string back into UID bytes.
/// @return  Number of bytes parsed.
inline uint8_t parseUid(const char* hexStr, uint8_t* uid, uint8_t maxLen) {
    if (!hexStr || !uid || maxLen == 0) return 0;

    uint8_t count = 0;
    const char* p = hexStr;
    while (*p && count < maxLen) {
        unsigned int byte = 0;
        if (sscanf(p, "%02X", &byte) != 1 && sscanf(p, "%02x", &byte) != 1) break;
        uid[count++] = static_cast<uint8_t>(byte);
        p += 2;
        if (*p == ':') p++;
    }
    return count;
}

/// Compare two UIDs for equality.
inline bool uidEqual(const uint8_t* a, uint8_t aLen,
                     const uint8_t* b, uint8_t bLen) {
    if (aLen != bLen) return false;
    return memcmp(a, b, aLen) == 0;
}

// ---- HeroData helpers ------------------------------------------------------

/// Initialise a HeroData struct with safe defaults.
inline void initHeroData(HeroData& hero) {
    memset(&hero, 0, sizeof(HeroData));
    hero.valid = false;
    hero.level = 1;
}

/// Serialise a HeroData struct into a byte buffer (for writing to an NFC tag).
/// Layout: heroId(2) | level(1) | experience(4) | nameLen(1) | name(N)
/// @return  Number of bytes written, or 0 on failure.
inline size_t serializeHero(const HeroData& hero, uint8_t* buf, size_t bufSize) {
    size_t nameLen = strlen(hero.name);
    size_t needed  = 2 + 1 + 4 + 1 + nameLen;
    if (!buf || bufSize < needed) return 0;

    size_t pos = 0;
    buf[pos++] = static_cast<uint8_t>(hero.heroId >> 8);
    buf[pos++] = static_cast<uint8_t>(hero.heroId & 0xFF);
    buf[pos++] = hero.level;
    buf[pos++] = static_cast<uint8_t>(hero.experience >> 24);
    buf[pos++] = static_cast<uint8_t>(hero.experience >> 16);
    buf[pos++] = static_cast<uint8_t>(hero.experience >>  8);
    buf[pos++] = static_cast<uint8_t>(hero.experience & 0xFF);
    buf[pos++] = static_cast<uint8_t>(nameLen);
    memcpy(buf + pos, hero.name, nameLen);
    pos += nameLen;
    return pos;
}

/// Deserialise a byte buffer (read from an NFC tag) into a HeroData struct.
/// @return  true on success, false if the buffer is too short or malformed.
inline bool deserializeHero(const uint8_t* buf, size_t bufSize, HeroData& hero) {
    if (!buf || bufSize < HERO_DATA_MIN_SIZE) return false;

    size_t pos = 0;
    hero.heroId = static_cast<uint16_t>((buf[pos] << 8) | buf[pos + 1]); pos += 2;
    hero.level  = buf[pos++];
    hero.experience = (static_cast<uint32_t>(buf[pos])     << 24) |
                      (static_cast<uint32_t>(buf[pos + 1]) << 16) |
                      (static_cast<uint32_t>(buf[pos + 2]) <<  8) |
                       static_cast<uint32_t>(buf[pos + 3]);
    pos += 4;

    uint8_t nameLen = buf[pos++];
    if (pos + nameLen > bufSize || nameLen > MAX_NAME_LENGTH) return false;

    memcpy(hero.name, buf + pos, nameLen);
    hero.name[nameLen] = '\0';
    hero.valid = true;
    return true;
}

/// Validate that a HeroData struct contains sane values.
inline bool validateHero(const HeroData& hero) {
    if (!hero.valid)       return false;
    if (hero.heroId == 0)  return false;
    if (hero.level == 0)   return false;
    if (hero.name[0] == '\0') return false;
    return true;
}

} // namespace nfc

