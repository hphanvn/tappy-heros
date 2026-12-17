// =============================================================================
// Tappy Heroes — Domain: ChildProfile (hub-side synced household child)
// Pure C++17 — populated by HOUSEHOLD_STATE_SYNC MQTT payloads.
// =============================================================================
#pragma once

#include "QuestInfo.h"
#include "HeroProgression.h"
#include <cstdint>
#include <cstdio>
#include <cstring>

namespace tappyheroes::domain {

/// MVP household cap — companion PWA also enforces 4 kids per household.
static constexpr size_t kMaxChildren = 4;
static constexpr size_t kMaxQuestsPerChild = 12;
static constexpr size_t kMaxChildIdLen = 40;
static constexpr size_t kMaxChildNameLen = 32;
static constexpr size_t kMaxRewardNameLen = 48;
static constexpr size_t kMaxHeroTypeLen = 32;
/// Synced pet pack shelf cap per child (matches companion PWA).
static constexpr size_t kMaxPetCollectionPerChild = 16;
/// CDN L1 URL length for Arena pets on pet_collection (matches EvolutionSync).
static constexpr size_t kMaxPetPlateUrlLen = 192;
/// NFC UID hex (8 or 14 chars) + null — matches QuestBandRegistry.
static constexpr size_t kMaxQuestBandUidLen = 16;
/// Stable per-pet plate key ("pk"/"pf" + 16 hex + null) — store path segment for pet plates.
static constexpr size_t kMaxPetKeyLen = 20;

/// FNV-1a 64 over up to three string parts joined with '|' (null parts skipped).
inline uint64_t petKeyHash64(const char* a, const char* b = nullptr, const char* c = nullptr) {
    uint64_t h = 1469598103934665603ull;
    const char* parts[3] = {a, b, c};
    for (int i = 0; i < 3; ++i) {
        if (!parts[i]) continue;
        if (i > 0) {
            h ^= static_cast<uint8_t>('|');
            h *= 1099511628211ull;
        }
        for (const char* p = parts[i]; *p; ++p) {
            h ^= static_cast<uint8_t>(*p);
            h *= 1099511628211ull;
        }
    }
    return h;
}

/// Plate identity for one Pet Arena pack entry: pet_id when synced ("pk…"), else
/// child + species + source_quest_id ("pf…") so two pets of one species never collapse.
inline void makePetPlateKey(char* out, size_t outLen, const char* petId, const char* childId,
                            const char* speciesId, const char* sourceQuestId) {
    if (!out || outLen == 0) return;
    out[0] = '\0';
    if (petId && petId[0]) {
        std::snprintf(out, outLen, "pk%016llx",
                      static_cast<unsigned long long>(petKeyHash64(petId)));
        return;
    }
    if (!speciesId || !speciesId[0]) return;
    std::snprintf(out, outLen, "pf%016llx",
                  static_cast<unsigned long long>(petKeyHash64(
                      childId ? childId : "", speciesId, sourceQuestId ? sourceQuestId : "")));
}

struct ChildProfile {
    char childId[kMaxChildIdLen];
    char name[kMaxChildNameLen];
    /// Synced hero companion slug (e.g. "dragon"). Empty / unknown → Character pending.
    char heroType[kMaxHeroTypeLen];
    /// Synced pet species id (e.g. "cyber_pup", "pocket_dragon", etc.).
    char petSpecies[kMaxHeroTypeLen];
    /// Synced pet collection species list (from pet_collection in HOUSEHOLD_STATE_SYNC).
    char petCollection[kMaxPetCollectionPerChild][kMaxHeroTypeLen];
    /// Parallel CDN L1 URLs for each petCollection slot (AI plates only; never hub.local).
    char petCollectionL1Url[kMaxPetCollectionPerChild][kMaxPetPlateUrlLen];
    uint8_t petCollectionCount;
    /// Optional Quest Band NFC UID from HOUSEHOLD_STATE_SYNC (`quest_band_uid`).
    char questBandUid[kMaxQuestBandUidLen];
    uint32_t currentPoints;
    char nextRewardName[kMaxRewardNameLen];
    /// Kid-facing stage 1..5 (from sync or derived from currentPoints).
    uint8_t heroStage;
    char inventory[kMaxInventoryItems][kMaxCosmeticIdLen];
    uint8_t inventoryCount;
    char activeItem[kMaxCosmeticIdLen];
    QuestInfo quests[kMaxQuestsPerChild];
    uint8_t questCount;
    /// Parallel plate keys for petCollection (see makePetPlateKey). Appended after the
    /// v1 snapshot layout so household snapshot v1 blobs stay readable.
    char petCollectionPetKey[kMaxPetCollectionPerChild][kMaxPetKeyLen];
    /// Plate key of `active_pet_id` (empty → fall back to petSpecies / first entry).
    char activePetKey[kMaxPetKeyLen];

    static ChildProfile makeEmpty() {
        ChildProfile c{};
        c.currentPoints = 0;
        c.questCount = 0;
        c.heroStage = 1;
        c.inventoryCount = 0;
        c.petCollectionCount = 0;
        return c;
    }

    const QuestInfo* findQuestById(const char* questId) const {
        if (!questId) return nullptr;
        for (uint8_t i = 0; i < questCount; ++i) {
            if (std::strcmp(quests[i].questId, questId) == 0) {
                return &quests[i];
            }
        }
        return nullptr;
    }

    QuestInfo* findQuestByIdMutable(const char* questId) {
        return const_cast<QuestInfo*>(findQuestById(questId));
    }
};

} // namespace tappyheroes::domain
