// =============================================================================
// Evolution local asset store — /evo layout, atomic .part commit, GC (E2 device).
// Memory-backed for native/sim; SD adapter can wrap the same API later.
// =============================================================================
#pragma once

#include "EvolutionSync.h"
#include "Sha256.h"
#include "Thimg1.h"

#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <cstring>

namespace tappyheroes::domain {

static constexpr size_t kEvoSoftBudgetBytes = 32u * 1024u * 1024u;
static constexpr size_t kEvoMaxAssetBytes = 300u * 1024u;
static constexpr size_t kEvoMaxStoreSlots = 48; // ~16 quests × 3 files
static constexpr size_t kEvoMaxPathLen = 160;

enum class EvolutionFetchStatus : uint8_t {
    Ok = 0,
    Http403,
    HttpError,
    TooLarge,
    Truncated,
    ShaMismatch,
    BadThimg1,
    StoreFull,
    IoError,
};

inline const char* evolutionFetchStatusLabel(EvolutionFetchStatus s) {
    switch (s) {
        case EvolutionFetchStatus::Ok: return "ok";
        case EvolutionFetchStatus::Http403: return "http_403";
        case EvolutionFetchStatus::HttpError: return "http_error";
        case EvolutionFetchStatus::TooLarge: return "too_large";
        case EvolutionFetchStatus::Truncated: return "truncated";
        case EvolutionFetchStatus::ShaMismatch: return "sha_mismatch";
        case EvolutionFetchStatus::BadThimg1: return "bad_thimg1";
        case EvolutionFetchStatus::StoreFull: return "store_full";
        case EvolutionFetchStatus::IoError: return "io_error";
        default: return "unknown";
    }
}

/// Extended fetch callback — httpCode set by HTTPS adapter (0 for synthetic).
struct EvolutionFetchIo {
    int httpCode = 0;
};

using EvolutionFetchIoFn = bool (*)(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                                    EvolutionFetchIo* io);

struct EvolutionStoreKey {
    char childId[40]{};
    char questId[40]{};
    uint16_t manifestVersion = 0;
};

inline void evoBuildAssetPath(char* out, size_t outLen, const char* childId, const char* questId,
                              uint16_t manifestVersion, const char* fileName) {
    if (!out || outLen == 0) return;
    out[0] = '\0';
    if (!childId || !questId || !fileName) return;
    // /evo/{child}/{quest}/v{ver}/{file}
    std::snprintf(out, outLen, "/evo/%s/%s/v%u/%s", childId, questId,
                  static_cast<unsigned>(manifestVersion), fileName);
}

/// In-RAM stand-in for SD `/evo` tree (native tests + hub sim).
class EvolutionAssetStore {
public:
    void clear() {
        for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
            m_slots[i].used = false;
            m_slots[i].len = 0;
            m_slots[i].path[0] = '\0';
            evoFree(m_slots[i].data);
            m_slots[i].data = nullptr;
        }
        m_count = 0;
        m_usedBytes = 0;
        m_lastGcDeleted = 0;
    }

    ~EvolutionAssetStore() { clear(); }

    size_t usedBytes() const { return m_usedBytes; }
    size_t fileCount() const { return m_count; }
    size_t lastGcDeleted() const { return m_lastGcDeleted; }

    bool exists(const char* path) const { return find(path) != nullptr; }

    /// Zero-copy view of a stored file. Pointer stays valid until remove/GC/clear.
    bool peek(const char* path, const uint8_t*& outData, size_t& outLen) const {
        outData = nullptr;
        outLen = 0;
        const Slot* s = find(path);
        if (!s || !s->data || s->len == 0) return false;
        outData = s->data;
        outLen = s->len;
        return true;
    }

    /// One archived AI adventure-art L1 plate (zero-copy peek into store).
    struct L1Plate {
        const uint8_t* data = nullptr;
        size_t len = 0;
        char questId[40]{};
        uint16_t manifestVersion = 0;
        size_t seq = 0;
    };

    /// Last archived AI L1 for a child: highest write-seq among that child's l1.bin files.
    bool peekLatestL1ForChild(const char* childId, const uint8_t*& outData, size_t& outLen) const {
        outData = nullptr;
        outLen = 0;
        L1Plate one{};
        if (listL1ForChild(childId, &one, 1) == 0) return false;
        outData = one.data;
        outLen = one.len;
        return outData != nullptr && outLen > 0;
    }

    /// All archived L1 plates for a child, newest write-seq first. Returns count written to out[].
    /// When deduplicateByQuest is true (default), each quest yields only its newest evolved plate.
    size_t listL1ForChild(const char* childId, L1Plate* out, size_t maxOut,
                          bool deduplicateByQuest = true) const {
        if (!childId || !childId[0] || !out || maxOut == 0) return 0;
        // Collect matching slot indices first (small N ≤ kEvoMaxStoreSlots).
        int idxs[kEvoMaxStoreSlots];
        size_t n = 0;
        for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
            if (!m_slots[i].used || !m_slots[i].data || m_slots[i].len == 0) continue;
            char child[40]{}, quest[40]{}, file[32]{};
            uint16_t ver = 0;
            if (!parsePath(m_slots[i].path, child, sizeof(child), quest, sizeof(quest), ver, file,
                           sizeof(file))) {
                continue;
            }
            if (std::strcmp(child, childId) != 0) continue;
            if (std::strcmp(file, "l1.bin") != 0) continue;
            idxs[n++] = static_cast<int>(i);
        }
        // Insertion sort by seq descending (newest first).
        for (size_t a = 1; a < n; ++a) {
            const int key = idxs[a];
            const size_t keySeq = m_slots[key].seq;
            size_t b = a;
            while (b > 0 && m_slots[idxs[b - 1]].seq < keySeq) {
                idxs[b] = idxs[b - 1];
                --b;
            }
            idxs[b] = key;
        }
        size_t write = 0;
        for (size_t i = 0; i < n && write < maxOut; ++i) {
            const Slot& s = m_slots[idxs[i]];
            char child[40]{}, quest[40]{}, file[32]{};
            uint16_t ver = 0;
            (void)parsePath(s.path, child, sizeof(child), quest, sizeof(quest), ver, file,
                            sizeof(file));
            if (deduplicateByQuest) {
                bool alreadySeen = false;
                for (size_t w = 0; w < write; ++w) {
                    if (std::strcmp(out[w].questId, quest) == 0) {
                        alreadySeen = true;
                        break;
                    }
                }
                if (alreadySeen) continue;
            }
            out[write] = L1Plate{};
            out[write].data = s.data;
            out[write].len = s.len;
            out[write].manifestVersion = ver;
            out[write].seq = s.seq;
            evolutionCopyStr(out[write].questId, sizeof(out[write].questId), quest);
            ++write;
        }
        return write;
    }

    bool read(const char* path, uint8_t* out, size_t outCap, size_t& outLen) const {
        outLen = 0;
        const Slot* s = find(path);
        if (!s || !s->data) return false;
        if (s->len > outCap) return false;
        std::memcpy(out, s->data, s->len);
        outLen = s->len;
        return true;
    }

    /// Atomic commit: write `.part` then rename to final (never leave partial final).
    bool writeAtomic(const char* path, const uint8_t* data, size_t len) {
        if (!path || !data || len == 0) return false;
        if (len > kEvoMaxAssetBytes) return false;
        char part[kEvoMaxPathLen];
        if (std::strlen(path) + 6 >= sizeof(part)) return false;
        std::snprintf(part, sizeof(part), "%s.part", path);
        // Stage into .part
        if (!writeRaw(part, data, len)) return false;
        // Commit: in-place rename .part to final path (replacing old path if present).
        // Avoids allocating 3 simultaneous ~115KB buffers which exhausted heap.
        Slot* sPart = findMutable(part);
        if (!sPart) return false;
        if (Slot* sFinal = findMutable(path)) {
            remove(sFinal->path);
        }
        evolutionCopyStr(sPart->path, sizeof(sPart->path), path);
        return true;
    }

    bool remove(const char* path) {
        Slot* s = findMutable(path);
        if (!s) return false;
        m_usedBytes -= s->len;
        evoFree(s->data);
        s->data = nullptr;
        s->len = 0;
        s->path[0] = '\0';
        s->used = false;
        if (m_count > 0) --m_count;
        return true;
    }

    /// Delete files whose quest is not in referenced[]; never touch protectChild/protectQuest.
    ///
    /// Collection archive: keep every `l1.bin` (adventure-art plates kids browse after
    /// completing quests). Only drop L1s under soft-budget pressure. Geared/WAV for
    /// unreferenced or superseded manifests may still be removed.
    size_t gcUnreferenced(const EvolutionStoreKey* referenced, size_t refCount,
                          const char* protectChild, const char* protectQuest) {
        size_t deleted = 0;
        for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
            if (!m_slots[i].used) continue;
            char child[40]{}, quest[40]{};
            uint16_t ver = 0;
            char file[32]{};
            if (!parsePath(m_slots[i].path, child, sizeof(child), quest, sizeof(quest), ver, file,
                           sizeof(file))) {
                continue;
            }
            if (protectChild && protectQuest && protectChild[0] && protectQuest[0] &&
                std::strcmp(child, protectChild) == 0 && std::strcmp(quest, protectQuest) == 0) {
                continue;
            }
            // Archived Collection heroes survive quest withdraw / daily outfit version bumps.
            if (std::strcmp(file, "l1.bin") == 0) {
                continue;
            }
            bool ref = false;
            for (size_t r = 0; r < refCount; ++r) {
                if (std::strcmp(referenced[r].childId, child) == 0 &&
                    std::strcmp(referenced[r].questId, quest) == 0) {
                    ref = true;
                    // Older manifest versions for same quest → delete (geared/wav only).
                    if (ver < referenced[r].manifestVersion) {
                        ref = false;
                    }
                    break;
                }
            }
            if (!ref) {
                if (remove(m_slots[i].path)) ++deleted;
            }
        }
        m_lastGcDeleted = deleted;
        return deleted;
    }

    /// Soft budget: if over budget, GC unreferenced then drop oldest non-protected slots.
    size_t enforceSoftBudget(size_t budget, const EvolutionStoreKey* referenced, size_t refCount,
                             const char* protectChild, const char* protectQuest) {
        size_t deleted = gcUnreferenced(referenced, refCount, protectChild, protectQuest);
        while (m_usedBytes > budget) {
            int victim = -1;
            size_t victimSeq = 0;
            for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
                if (!m_slots[i].used) continue;
                char child[40]{}, quest[40]{};
                uint16_t ver = 0;
                char file[32]{};
                if (!parsePath(m_slots[i].path, child, sizeof(child), quest, sizeof(quest), ver,
                               file, sizeof(file))) {
                    continue;
                }
                if (protectChild && protectQuest &&
                    std::strcmp(child, protectChild) == 0 &&
                    std::strcmp(quest, protectQuest) == 0) {
                    continue;
                }
                if (victim < 0 || m_slots[i].seq < victimSeq) {
                    victim = static_cast<int>(i);
                    victimSeq = m_slots[i].seq;
                }
            }
            if (victim < 0) break;
            if (remove(m_slots[victim].path)) ++deleted;
        }
        m_lastGcDeleted = deleted;
        return deleted;
    }

    void purgeOlderVersions(const char* childId, const char* questId, uint16_t currentVer,
                            const char* fileName) {
        if (!childId || !questId || !fileName) return;
        for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
            if (!m_slots[i].used || !m_slots[i].data) continue;
            char child[40]{}, quest[40]{}, file[32]{};
            uint16_t ver = 0;
            if (!parsePath(m_slots[i].path, child, sizeof(child), quest, sizeof(quest), ver, file,
                           sizeof(file))) {
                continue;
            }
            if (std::strcmp(child, childId) == 0 && std::strcmp(quest, questId) == 0 &&
                std::strcmp(file, fileName) == 0 && ver < currentVer) {
                remove(m_slots[i].path);
            }
        }
    }

    /**
     * Fetch URL → verify → atomic store → optional load into outBuf.
     * On sha mismatch / truncate: delete `.part`, never leave bad final file.
     */
    EvolutionFetchStatus fetchAndStore(const char* childId, const char* questId,
                                       uint16_t manifestVersion, const char* fileName,
                                       const char* url, const char* expectedSha,
                                       uint32_t expectedBytes, EvolutionFetchIoFn fetch,
                                       uint8_t* outBuf, size_t outCap, size_t& outLen) {
        outLen = 0;
        if (!fetch || !url || !childId || !questId || !fileName) {
            return EvolutionFetchStatus::IoError;
        }
        if (expectedBytes > 0 && expectedBytes > kEvoMaxAssetBytes) {
            return EvolutionFetchStatus::TooLarge;
        }

        char path[kEvoMaxPathLen];
        evoBuildAssetPath(path, sizeof(path), childId, questId, manifestVersion, fileName);

        // Fast path: already on store and verifies.
        if (exists(path)) {
            size_t n = 0;
            if (read(path, outBuf, outCap, n) && n > 0) {
                if (expectedBytes > 0 && n != expectedBytes) {
                    remove(path);
                } else if (!Sha256::matchesHex(outBuf, n, expectedSha)) {
                    remove(path);
                } else {
                    Thimg1Header hdr{};
                    if (std::strstr(fileName, ".bin") && !thimg1Validate(outBuf, n, hdr)) {
                        remove(path);
                    } else {
                        purgeOlderVersions(childId, questId, manifestVersion, fileName);
                        outLen = n;
                        return EvolutionFetchStatus::Ok;
                    }
                }
            }
        }

        EvolutionFetchIo io{};
        size_t n = 0;
        if (!fetch(url, outBuf, outCap, n, &io)) {
            if (io.httpCode == 403) return EvolutionFetchStatus::Http403;
            if (io.httpCode > 0) return EvolutionFetchStatus::HttpError;
            return EvolutionFetchStatus::HttpError;
        }
        if (n == 0) return EvolutionFetchStatus::Truncated;
        if (n > kEvoMaxAssetBytes) return EvolutionFetchStatus::TooLarge;
        if (expectedBytes > 0 && n != expectedBytes) return EvolutionFetchStatus::Truncated;
        if (!Sha256::matchesHex(outBuf, n, expectedSha)) {
            // Never commit bad bytes (drop any leftover .part).
            char part[kEvoMaxPathLen + 8];
            std::snprintf(part, sizeof(part), "%s.part", path);
            remove(part);
            return EvolutionFetchStatus::ShaMismatch;
        }
        if (std::strstr(fileName, ".bin")) {
            Thimg1Header hdr{};
            if (!thimg1Validate(outBuf, n, hdr)) return EvolutionFetchStatus::BadThimg1;
        }
        if (!writeAtomic(path, outBuf, n)) return EvolutionFetchStatus::StoreFull;
        purgeOlderVersions(childId, questId, manifestVersion, fileName);
        outLen = n;
        return EvolutionFetchStatus::Ok;
    }

private:
    struct Slot {
        bool used = false;
        char path[kEvoMaxPathLen]{};
        uint8_t* data = nullptr;
        size_t len = 0;
        size_t seq = 0;
    };

    Slot m_slots[kEvoMaxStoreSlots]{};
    size_t m_count = 0;
    size_t m_usedBytes = 0;
    size_t m_lastGcDeleted = 0;
    size_t m_seq = 1;

    const Slot* find(const char* path) const {
        if (!path) return nullptr;
        for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
            if (m_slots[i].used && std::strcmp(m_slots[i].path, path) == 0) return &m_slots[i];
        }
        return nullptr;
    }

    Slot* findMutable(const char* path) {
        return const_cast<Slot*>(find(path));
    }

    bool writeRaw(const char* path, const uint8_t* data, size_t len) {
        Slot* s = findMutable(path);
        if (!s) {
            for (size_t i = 0; i < kEvoMaxStoreSlots; ++i) {
                if (!m_slots[i].used) {
                    s = &m_slots[i];
                    break;
                }
            }
        }
        if (!s) return false;
        uint8_t* buf = static_cast<uint8_t*>(evoAlloc(len));
        if (!buf) return false;
        if (s->used) {
            m_usedBytes -= s->len;
            evoFree(s->data);
        } else {
            ++m_count;
        }
        std::memcpy(buf, data, len);
        evolutionCopyStr(s->path, sizeof(s->path), path);
        s->data = buf;
        s->len = len;
        s->used = true;
        s->seq = m_seq++;
        m_usedBytes += len;
        return true;
    }

    static bool parsePath(const char* path, char* child, size_t childLen, char* quest,
                          size_t questLen, uint16_t& ver, char* file, size_t fileLen) {
        // /evo/{child}/{quest}/v{ver}/{file}
        if (!path || std::strncmp(path, "/evo/", 5) != 0) return false;
        const char* p = path + 5;
        const char* slash1 = std::strchr(p, '/');
        if (!slash1) return false;
        size_t cl = static_cast<size_t>(slash1 - p);
        if (cl == 0 || cl >= childLen) return false;
        std::memcpy(child, p, cl);
        child[cl] = '\0';
        p = slash1 + 1;
        const char* slash2 = std::strchr(p, '/');
        if (!slash2) return false;
        size_t ql = static_cast<size_t>(slash2 - p);
        if (ql == 0 || ql >= questLen) return false;
        std::memcpy(quest, p, ql);
        quest[ql] = '\0';
        p = slash2 + 1;
        if (*p != 'v') return false;
        ++p;
        unsigned v = 0;
        while (*p >= '0' && *p <= '9') {
            v = v * 10u + static_cast<unsigned>(*p - '0');
            ++p;
        }
        ver = static_cast<uint16_t>(v);
        if (*p != '/') return false;
        ++p;
        evolutionCopyStr(file, fileLen, p);
        // Strip trailing .part if present in listing
        char* part = std::strstr(file, ".part");
        if (part) *part = '\0';
        return file[0] != '\0';
    }
};

} // namespace tappyheroes::domain
