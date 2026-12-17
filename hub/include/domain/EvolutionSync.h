// =============================================================================
// Tappy Heroes — Hero Evolution sync meta + asset URL cache (hub-side)
// Pixels stay on HTTPS CDN; MQTT carries status + URLs only (voice CDN pattern).
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>
#include <cstdlib>

#if (defined(ESP_PLATFORM) || defined(ARDUINO_ARCH_ESP32)) && !defined(TH_HUB_SIM)
#include <Arduino.h>
#endif

namespace tappyheroes::domain {

inline void* evoAlloc(size_t len) {
#if (defined(ESP_PLATFORM) || defined(ARDUINO_ARCH_ESP32)) && !defined(TH_HUB_SIM)
    if (psramFound()) {
        void* p = ps_malloc(len);
        if (p) return p;
    }
#endif
    return std::malloc(len);
}

inline void evoFree(void* ptr) {
    if (ptr) std::free(ptr);
}

static constexpr size_t kMaxEvolutionClassIdLen = 12;
static constexpr size_t kMaxEvolutionClassLabelLen = 17; // 16 + NUL
static constexpr size_t kMaxEvolutionCongratsLen = 37;   // 36 + NUL
static constexpr size_t kMaxEvolutionUrlLen = 192;
static constexpr size_t kMaxEvolutionShaLen = 65;
static constexpr size_t kMaxEvolutionAssetSlots = 16;

enum class EvolutionSyncStatus : uint8_t {
    None = 0,
    Generating,
    PartialReady,
    Ready,
    Failed,
    Rejected,
    UnsupportedSchema, // unknown schema_version — ignore assets
};

inline EvolutionSyncStatus evolutionStatusFromWire(const char* status) {
    if (!status || !status[0]) return EvolutionSyncStatus::None;
    if (std::strcmp(status, "generating") == 0) return EvolutionSyncStatus::Generating;
    if (std::strcmp(status, "partial_ready") == 0) return EvolutionSyncStatus::PartialReady;
    if (std::strcmp(status, "ready") == 0) return EvolutionSyncStatus::Ready;
    if (std::strcmp(status, "failed") == 0) return EvolutionSyncStatus::Failed;
    if (std::strcmp(status, "rejected") == 0) return EvolutionSyncStatus::Rejected;
    return EvolutionSyncStatus::None;
}

inline const char* evolutionStatusLabel(EvolutionSyncStatus s) {
    switch (s) {
        case EvolutionSyncStatus::Generating: return "generating";
        case EvolutionSyncStatus::PartialReady: return "partial_ready";
        case EvolutionSyncStatus::Ready: return "ready";
        case EvolutionSyncStatus::Failed: return "failed";
        case EvolutionSyncStatus::Rejected: return "rejected";
        case EvolutionSyncStatus::UnsupportedSchema: return "unsupported_schema";
        default: return "none";
    }
}

/// Compact per-quest evolution meta stored on QuestInfo (no CDN URLs).
struct EvolutionQuestMeta {
    EvolutionSyncStatus status;
    uint8_t schemaVersion;
    uint16_t manifestVersion;
    bool inCollection;
    char classId[kMaxEvolutionClassIdLen];
    char classLabel[kMaxEvolutionClassLabelLen];
    char congratsLine[kMaxEvolutionCongratsLen];

    static EvolutionQuestMeta makeEmpty() {
        EvolutionQuestMeta m{};
        m.status = EvolutionSyncStatus::None;
        m.schemaVersion = 0;
        m.manifestVersion = 0;
        m.inCollection = false;
        return m;
    }

    bool hasArtIntent() const {
        return status == EvolutionSyncStatus::Ready ||
               status == EvolutionSyncStatus::PartialReady ||
               status == EvolutionSyncStatus::Generating;
    }
};

enum class EvolutionLocalState : uint8_t {
    Empty = 0,
    MetaCached,     // URLs known; pixels not on device yet
    PendingFetch,   // fetch scheduled / in flight
    Ready,          // validated local bytes (SD/PSRAM)
    Failed,
};

/// Side-cache entry: URLs for one (childId, questId). Not embedded in QuestInfo NVS.
struct EvolutionAssetEntry {
    char childId[40];
    char questId[40];
    char l1Url[kMaxEvolutionUrlLen];
    char gearedUrl[kMaxEvolutionUrlLen];
    char congratsWavUrl[kMaxEvolutionUrlLen];
    char l1Sha[kMaxEvolutionShaLen];
    char gearedSha[kMaxEvolutionShaLen];
    uint32_t l1Bytes;
    uint32_t gearedBytes;
    uint16_t manifestVersion;
    EvolutionLocalState localState;

    static EvolutionAssetEntry makeEmpty() {
        EvolutionAssetEntry e{};
        e.l1Bytes = 0;
        e.gearedBytes = 0;
        e.manifestVersion = 0;
        e.localState = EvolutionLocalState::Empty;
        return e;
    }

    bool hasUrls() const {
        return l1Url[0] != '\0' && gearedUrl[0] != '\0' &&
               (std::strncmp(l1Url, "http", 4) == 0) &&
               (std::strncmp(gearedUrl, "http", 4) == 0);
    }
};

inline void evolutionCopyStr(char* dst, size_t dstLen, const char* src) {
    if (!dst || dstLen == 0) return;
    if (!src) {
        dst[0] = '\0';
        return;
    }
    std::strncpy(dst, src, dstLen - 1);
    dst[dstLen - 1] = '\0';
}

class EvolutionAssetCache {
public:
    void clear() {
        for (size_t i = 0; i < kMaxEvolutionAssetSlots; ++i) {
            m_slots[i] = EvolutionAssetEntry::makeEmpty();
        }
        m_count = 0;
    }

    size_t count() const { return m_count; }

    const EvolutionAssetEntry* slots() const { return m_slots; }

    /// Upsert by (childId, questId). Returns false if full and key was new.
    bool remember(const EvolutionAssetEntry& entry) {
        if (!entry.childId[0] || !entry.questId[0]) return false;
        for (size_t i = 0; i < m_count; ++i) {
            if (std::strcmp(m_slots[i].childId, entry.childId) == 0 &&
                std::strcmp(m_slots[i].questId, entry.questId) == 0) {
                m_slots[i] = entry;
                return true;
            }
        }
        if (m_count >= kMaxEvolutionAssetSlots) return false;
        m_slots[m_count++] = entry;
        return true;
    }

    const EvolutionAssetEntry* find(const char* childId, const char* questId) const {
        if (!childId || !questId) return nullptr;
        for (size_t i = 0; i < m_count; ++i) {
            if (std::strcmp(m_slots[i].childId, childId) == 0 &&
                std::strcmp(m_slots[i].questId, questId) == 0) {
                return &m_slots[i];
            }
        }
        return nullptr;
    }

    EvolutionAssetEntry* findMutable(const char* childId, const char* questId) {
        return const_cast<EvolutionAssetEntry*>(find(childId, questId));
    }

private:
    EvolutionAssetEntry m_slots[kMaxEvolutionAssetSlots]{};
    size_t m_count = 0;
};

} // namespace tappyheroes::domain
