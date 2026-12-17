// =============================================================================
// Tappy Heroes — Domain: QuestBandRegistry (Pure C++17, Zero Framework Deps)
// Implements multi-child Quest Band registry for the Disney "Tap-to-Assign" model
// =============================================================================
#pragma once

#include <cstdint>
#include <cstddef>
#include <cstring>
#include <cctype>

namespace tappyheroes::domain {

struct QuestBandEntry {
    char nfcUid[16];        // 14-char uppercase hex string (e.g. "04A1B2C3D4E5F6") + null
    char childId[40];       // UUID string (36 chars) + null
    char localNickname[32]; // Child's display nickname (e.g. "Leo", "Maya")
    char color[20];         // Theme color (e.g. "dragon_crimson", "emerald_forest")
    bool isActive;
};

class QuestBandRegistry {
public:
    static constexpr size_t MAX_QUEST_BANDS = 32;

    QuestBandRegistry() : m_count(0), m_syncVersion(0), m_lastSyncTimestamp(0) {
        std::memset(m_bands, 0, sizeof(m_bands));
    }

    /// Normalizes raw UID string (stripping colons, dashes, spaces and converting to uppercase).
    /// Accepts 4-byte (8 hex chars) or 7-byte (14 hex chars) UIDs — both are standard
    /// ISO14443-3 lengths in real-world use, not just the 7-byte NTAG213/215/216 datasheet case.
    static bool normalizeUid(const char* rawUid, char* outUid, size_t maxLen) {
        if (!rawUid || !outUid || maxLen < 15) return false;
        size_t idx = 0;
        for (size_t i = 0; rawUid[i] != '\0' && idx < 14; ++i) {
            char c = rawUid[i];
            if (c == ':' || c == '-' || c == ' ' || c == '.') continue;
            if (std::isxdigit(static_cast<unsigned char>(c))) {
                outUid[idx++] = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
            } else {
                return false; // Invalid hex character
            }
        }
        if (idx != 8 && idx != 14) return false; // Must be a 4-byte or 7-byte UID
        outUid[idx] = '\0';
        return true;
    }

    /// Formats a raw NFC UID byte array into an uppercase hex string. Supports the standard
    /// ISO14443-3 UID lengths (4, 7, or 10 bytes) — do NOT hardcode to a single length here,
    /// real-world wristbands commonly ship with 4-byte UIDs (Mifare Classic-compatible) even
    /// though NTAG213/215/216 datasheets describe 7-byte UIDs.
    static void formatBytesToUid(const uint8_t* bytes, size_t len, char* outUid, size_t maxLen) {
        if (!bytes || !outUid || len == 0 || (len * 2 + 1) > maxLen) {
            if (outUid && maxLen > 0) outUid[0] = '\0';
            return;
        }
        static const char hexDigits[] = "0123456789ABCDEF";
        for (size_t i = 0; i < len; ++i) {
            outUid[i * 2]     = hexDigits[(bytes[i] >> 4) & 0x0F];
            outUid[i * 2 + 1] = hexDigits[bytes[i] & 0x0F];
        }
        outUid[len * 2] = '\0';
    }

    /// Registers or updates an existing band in the registry
    bool registerOrUpdateBand(const char* rawUid, const char* childId, const char* nickname,
                              const char* color = "dragon_crimson", bool isActive = true) {
        char normalizedUid[16];
        if (!normalizeUid(rawUid, normalizedUid, sizeof(normalizedUid))) {
            return false;
        }

        // Check if UID already exists
        for (size_t i = 0; i < m_count; ++i) {
            if (std::strcmp(m_bands[i].nfcUid, normalizedUid) == 0) {
                if (childId) {
                    std::strncpy(m_bands[i].childId, childId, sizeof(m_bands[i].childId) - 1);
                    m_bands[i].childId[sizeof(m_bands[i].childId) - 1] = '\0';
                }
                if (nickname) {
                    std::strncpy(m_bands[i].localNickname, nickname, sizeof(m_bands[i].localNickname) - 1);
                    m_bands[i].localNickname[sizeof(m_bands[i].localNickname) - 1] = '\0';
                }
                if (color) {
                    std::strncpy(m_bands[i].color, color, sizeof(m_bands[i].color) - 1);
                    m_bands[i].color[sizeof(m_bands[i].color) - 1] = '\0';
                }
                m_bands[i].isActive = isActive;
                return true;
            }
        }

        // Add new entry
        if (m_count >= MAX_QUEST_BANDS) {
            return false; // Capacity reached
        }

        QuestBandEntry& entry = m_bands[m_count++];
        std::strncpy(entry.nfcUid, normalizedUid, sizeof(entry.nfcUid) - 1);
        entry.nfcUid[sizeof(entry.nfcUid) - 1] = '\0';

        if (childId) {
            std::strncpy(entry.childId, childId, sizeof(entry.childId) - 1);
            entry.childId[sizeof(entry.childId) - 1] = '\0';
        } else {
            entry.childId[0] = '\0';
        }

        if (nickname) {
            std::strncpy(entry.localNickname, nickname, sizeof(entry.localNickname) - 1);
            entry.localNickname[sizeof(entry.localNickname) - 1] = '\0';
        } else {
            std::strncpy(entry.localNickname, "Hero", sizeof(entry.localNickname) - 1);
            entry.localNickname[sizeof(entry.localNickname) - 1] = '\0';
        }

        if (color) {
            std::strncpy(entry.color, color, sizeof(entry.color) - 1);
            entry.color[sizeof(entry.color) - 1] = '\0';
        } else {
            std::strncpy(entry.color, "dragon_crimson", sizeof(entry.color) - 1);
            entry.color[sizeof(entry.color) - 1] = '\0';
        }

        entry.isActive = isActive;
        return true;
    }

    /// Looks up a band by UID (accepts raw or formatted UID)
    const QuestBandEntry* findBandByUid(const char* rawUid) const {
        char normalizedUid[16];
        if (!normalizeUid(rawUid, normalizedUid, sizeof(normalizedUid))) {
            return nullptr;
        }
        for (size_t i = 0; i < m_count; ++i) {
            if (std::strcmp(m_bands[i].nfcUid, normalizedUid) == 0) {
                return &m_bands[i];
            }
        }
        return nullptr;
    }

    /// Looks up first active band registered to a child
    const QuestBandEntry* findBandByChildId(const char* childId) const {
        if (!childId) return nullptr;
        for (size_t i = 0; i < m_count; ++i) {
            if (m_bands[i].isActive && std::strcmp(m_bands[i].childId, childId) == 0) {
                return &m_bands[i];
            }
        }
        return nullptr;
    }

    size_t getBandCount() const { return m_count; }
    const QuestBandEntry* getBandByIndex(size_t index) const {
        if (index < m_count) return &m_bands[index];
        return nullptr;
    }

    uint32_t getSyncVersion() const { return m_syncVersion; }
    void setSyncVersion(uint32_t v) { m_syncVersion = v; }

    uint32_t getLastSyncTimestamp() const { return m_lastSyncTimestamp; }
    void setLastSyncTimestamp(uint32_t ts) { m_lastSyncTimestamp = ts; }

    void clear() {
        m_count = 0;
        m_syncVersion = 0;
        m_lastSyncTimestamp = 0;
        std::memset(m_bands, 0, sizeof(m_bands));
    }

    /// Removes one band by NFC UID (raw or normalized). Returns true if an entry was deleted.
    bool removeBandByUid(const char* rawUid) {
        char normalizedUid[16];
        if (!normalizeUid(rawUid, normalizedUid, sizeof(normalizedUid))) {
            return false;
        }
        for (size_t i = 0; i < m_count; ++i) {
            if (std::strcmp(m_bands[i].nfcUid, normalizedUid) == 0) {
                if (i + 1 < m_count) {
                    m_bands[i] = m_bands[m_count - 1];
                }
                std::memset(&m_bands[m_count - 1], 0, sizeof(m_bands[0]));
                --m_count;
                return true;
            }
        }
        return false;
    }

    /**
     * Drop band entries whose childId is missing from the callback set.
     * Used after HOUSEHOLD_STATE_SYNC so deleted children cannot keep owning a tag in hub RAM/NVS.
     */
    template <typename ChildExistsFn>
    size_t pruneOrphanChildBands(ChildExistsFn childExists) {
        size_t removed = 0;
        size_t i = 0;
        while (i < m_count) {
            const bool orphan =
                m_bands[i].childId[0] == '\0' || !childExists(m_bands[i].childId);
            if (orphan) {
                if (i + 1 < m_count) {
                    m_bands[i] = m_bands[m_count - 1];
                }
                std::memset(&m_bands[m_count - 1], 0, sizeof(m_bands[0]));
                --m_count;
                ++removed;
            } else {
                ++i;
            }
        }
        return removed;
    }

    /// Parses the authoritative BAND_REGISTRY_SYNC JSON payload (full replace, not merge).
    /// When requireBandRegistryAction is false, accepts HFMP unified desired with a bands array
    /// (e.g. sections.bands inside HOUSEHOLD_STATE_SYNC).
    bool parseSyncPayloadJson(const char* json, bool requireBandRegistryAction = true) {
        if (!json) return false;

        if (requireBandRegistryAction) {
            const char* actionKey = std::strstr(json, "\"action\"");
            if (!actionKey || !std::strstr(actionKey, "BAND_REGISTRY_SYNC")) {
                return false;
            }
        } else if (!std::strstr(json, "\"bands\"")) {
            return false;
        }

        uint32_t nextVersion = 0;
        uint32_t nextTimestamp = 0;

        // Extract version if present
        const char* verKey = std::strstr(json, "\"version\"");
        if (verKey) {
            const char* colon = std::strchr(verKey, ':');
            if (colon) {
                nextVersion = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
            }
        }

        // Extract timestamp if present
        const char* tsKey = std::strstr(json, "\"timestamp\"");
        if (tsKey) {
            const char* colon = std::strchr(tsKey, ':');
            if (colon) {
                nextTimestamp = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
            }
        }

        // Locate bands array
        const char* bandsArray = std::strstr(json, "\"bands\"");
        if (!bandsArray) return false;
        const char* openBracket = std::strchr(bandsArray, '[');
        if (!openBracket) return false;

        // Full replace: empty registry first so deleted child/band mappings leave hub memory.
        clear();
        m_syncVersion = nextVersion;
        m_lastSyncTimestamp = nextTimestamp;

        // Iterate through each object inside the bands array
        const char* p = openBracket;
        while ((p = std::strchr(p, '{')) != nullptr) {
            const char* closeBrace = std::strchr(p, '}');
            if (!closeBrace) break;

            char uid[32] = {0};
            char childId[64] = {0};
            char nickname[32] = {0};
            char color[32] = "dragon_crimson";
            bool isActive = true;

            extractStringField(p, closeBrace, "nfc_uid", uid, sizeof(uid));
            extractStringField(p, closeBrace, "child_id", childId, sizeof(childId));
            extractStringField(p, closeBrace, "local_nickname", nickname, sizeof(nickname));
            extractStringField(p, closeBrace, "color", color, sizeof(color));

            // Extract is_active boolean
            const char* activeField = findFieldInObject(p, closeBrace, "is_active");
            if (activeField) {
                const char* colon = std::strchr(activeField, ':');
                if (colon && colon < closeBrace) {
                    while (*colon == ' ' || *colon == ':') colon++;
                    if (std::strncmp(colon, "false", 5) == 0) {
                        isActive = false;
                    }
                }
            }

            if (uid[0] != '\0') {
                registerOrUpdateBand(uid, childId, nickname[0] ? nickname : "Hero", color, isActive);
            }

            p = closeBrace + 1;
        }

        return true;
    }

    /// Compact NVS wire (active bands only) — never persist the full 32-slot class.
    static constexpr uint32_t kCompactMagic = 0x31475242u; // 'BRG1' LE
    static constexpr uint16_t kCompactVersion = 1;

    size_t compactSerializedBytes() const {
        return sizeof(uint32_t) + sizeof(uint16_t) * 2 + sizeof(uint32_t) * 2 +
               m_count * sizeof(QuestBandEntry);
    }

    bool serializeCompact(void* out, size_t maxSize, size_t& outLen) const {
        outLen = 0;
        if (!out) return false;
        const size_t need = compactSerializedBytes();
        if (need > maxSize) return false;
        uint8_t* p = static_cast<uint8_t*>(out);
        auto write = [&](const void* src, size_t n) {
            std::memcpy(p, src, n);
            p += n;
        };
        const uint32_t magic = kCompactMagic;
        const uint16_t ver = kCompactVersion;
        const uint16_t count = static_cast<uint16_t>(m_count);
        write(&magic, sizeof(magic));
        write(&ver, sizeof(ver));
        write(&count, sizeof(count));
        write(&m_syncVersion, sizeof(m_syncVersion));
        write(&m_lastSyncTimestamp, sizeof(m_lastSyncTimestamp));
        if (m_count > 0) {
            write(m_bands, m_count * sizeof(QuestBandEntry));
        }
        outLen = need;
        return true;
    }

    bool deserializeCompactOrLegacy(const void* data, size_t size) {
        if (!data || size < sizeof(uint32_t)) return false;
        const uint8_t* p = static_cast<const uint8_t*>(data);
        uint32_t magic = 0;
        std::memcpy(&magic, p, sizeof(magic));
        if (magic == kCompactMagic) {
            if (size < sizeof(uint32_t) + sizeof(uint16_t) * 2 + sizeof(uint32_t) * 2) {
                return false;
            }
            p += sizeof(magic);
            uint16_t ver = 0;
            uint16_t count = 0;
            std::memcpy(&ver, p, sizeof(ver));
            p += sizeof(ver);
            std::memcpy(&count, p, sizeof(count));
            p += sizeof(count);
            if (ver != kCompactVersion || count > MAX_QUEST_BANDS) return false;
            const size_t need = sizeof(uint32_t) + sizeof(uint16_t) * 2 + sizeof(uint32_t) * 2 +
                                static_cast<size_t>(count) * sizeof(QuestBandEntry);
            if (size < need) return false;
            clear();
            std::memcpy(&m_syncVersion, p, sizeof(m_syncVersion));
            p += sizeof(m_syncVersion);
            std::memcpy(&m_lastSyncTimestamp, p, sizeof(m_lastSyncTimestamp));
            p += sizeof(m_lastSyncTimestamp);
            if (count > 0) {
                std::memcpy(m_bands, p, static_cast<size_t>(count) * sizeof(QuestBandEntry));
            }
            m_count = count;
            return true;
        }
        // Legacy: full in-memory class image (pre-compact). Accept exact size only.
        if (size == sizeof(QuestBandRegistry)) {
            std::memcpy(this, data, sizeof(QuestBandRegistry));
            if (m_count > MAX_QUEST_BANDS) m_count = MAX_QUEST_BANDS;
            return true;
        }
        return false;
    }

private:
    QuestBandEntry m_bands[MAX_QUEST_BANDS];
    size_t m_count;
    uint32_t m_syncVersion;
    uint32_t m_lastSyncTimestamp;

    static const char* findFieldInObject(const char* start, const char* end, const char* fieldName) {
        size_t nameLen = std::strlen(fieldName);
        const char* cur = start;
        while (cur < end) {
            const char* quote = std::strchr(cur, '\"');
            if (!quote || quote >= end) break;
            if (std::strncmp(quote + 1, fieldName, nameLen) == 0 && quote[1 + nameLen] == '\"') {
                return quote;
            }
            cur = quote + 1;
        }
        return nullptr;
    }

    static bool extractStringField(const char* start, const char* end, const char* fieldName,
                                   char* outVal, size_t maxLen) {
        const char* field = findFieldInObject(start, end, fieldName);
        if (!field) return false;
        const char* colon = std::strchr(field, ':');
        if (!colon || colon >= end) return false;
        const char* openQuote = std::strchr(colon, '\"');
        if (!openQuote || openQuote >= end) return false;
        const char* closeQuote = std::strchr(openQuote + 1, '\"');
        if (!closeQuote || closeQuote > end) return false;

        size_t len = closeQuote - (openQuote + 1);
        if (len >= maxLen) len = maxLen - 1;
        std::strncpy(outVal, openQuote + 1, len);
        outVal[len] = '\0';
        return true;
    }
};

} // namespace tappyheroes::domain

