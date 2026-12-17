// =============================================================================
// Tappy Heroes — Durable quest-outcome outbox (QUEST_OUTCOME until PWA ACK).
//
// One logical file: 32-byte header + `count` CompletedTaskRecord rows in append
// order. A RAM mirror (PSRAM on device) serves reads; writes go through to the
// backend slot-by-slot so an append or ACK touches ~150 bytes, not the whole file.
//
// Unsent rows are never dropped. When every slot holds an unsent row the append
// is refused, the backlog flag is raised and the caller must surface it.
// =============================================================================
#pragma once

#include "domain/EvolutionSync.h"
#include "domain/HeroEntities.h"

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace tappyheroes::app {

static constexpr size_t kQuestOutboxCapacity = 256;
/// NVS-only fallback (no flash filesystem): one blob must stay well under the 20 KiB partition.
static constexpr size_t kQuestOutboxNvsFallbackCapacity = 24;
/// Pre-LittleFS NVS ring (`qout_ring`) slot count.
static constexpr size_t kLegacyOutboxRingCap = 8;

/// Exact layout of the legacy NVS `qout_ring` blob (firmware <= outbox v1).
struct LegacyOutboxRing {
    uint8_t count = 0;
    domain::CompletedTaskRecord items[kLegacyOutboxRingCap]{};
};

/// Copies the rows of a legacy `qout_ring` blob. Returns rows copied (0 on bad blob).
inline size_t parseLegacyOutboxRing(const void* blob, size_t len, domain::CompletedTaskRecord* out,
                                    size_t maxOut) {
    if (!blob || !out || maxOut == 0 || len != sizeof(LegacyOutboxRing)) return 0;
    LegacyOutboxRing ring{};
    std::memcpy(&ring, blob, sizeof(ring));
    if (ring.count > kLegacyOutboxRingCap) return 0;
    size_t n = 0;
    for (size_t i = 0; i < ring.count && n < maxOut; ++i) {
        out[n++] = ring.items[i];
    }
    return n;
}

/// Byte-addressable persistence for the outbox file.
class IQuestOutboxBackend {
public:
    virtual ~IQuestOutboxBackend() = default;
    /// Reads the whole file. Returns false when it does not exist / cannot be read.
    virtual bool readAll(uint8_t* dst, size_t cap, size_t& outLen) = 0;
    /// Writes in place (file grows when off+len > size).
    virtual bool writeAt(size_t off, const void* src, size_t len) = 0;
    /// Atomically replaces the file contents (temp + rename where the FS allows).
    virtual bool replaceAll(const void* src, size_t len) = 0;
    virtual bool removeAll() = 0;
};

/// RAM-only backend for native tests.
class MemoryQuestOutboxBackend : public IQuestOutboxBackend {
public:
    static constexpr size_t kMaxBytes = 64 + kQuestOutboxCapacity * sizeof(domain::CompletedTaskRecord);

    bool readAll(uint8_t* dst, size_t cap, size_t& outLen) override {
        outLen = 0;
        if (!m_exists || !dst || m_len > cap) return false;
        std::memcpy(dst, m_bytes, m_len);
        outLen = m_len;
        return true;
    }
    bool writeAt(size_t off, const void* src, size_t len) override {
        if (failWrites || !src || off + len > kMaxBytes) return false;
        std::memcpy(m_bytes + off, src, len);
        if (off + len > m_len) m_len = off + len;
        m_exists = true;
        ++writeCount;
        return true;
    }
    bool replaceAll(const void* src, size_t len) override {
        if (failWrites || !src || len > kMaxBytes) return false;
        std::memcpy(m_bytes, src, len);
        m_len = len;
        m_exists = true;
        ++writeCount;
        return true;
    }
    bool removeAll() override {
        m_len = 0;
        m_exists = false;
        return true;
    }
    size_t length() const { return m_len; }

    bool failWrites = false;
    size_t writeCount = 0;

private:
    uint8_t m_bytes[kMaxBytes]{};
    size_t m_len = 0;
    bool m_exists = false;
};

class QuestOutbox {
public:
    enum class AppendResult : uint8_t { Ok = 0, Full, IoError, NotReady };

    struct Header {
        uint32_t magic;
        uint16_t version;
        uint16_t recordSize;
        uint16_t count;
        uint16_t capacity;
        uint32_t lastRecordId;
        uint32_t flags;
        /// Random event-id epoch mirrored from NVS (survives an NVS-only wipe).
        uint32_t eventEpoch;
        /// Rows with recordId <= this were migrated from firmware that used `evt-qout-<id>`.
        uint32_t legacyIdCeiling;
        uint32_t reserved;
    };
    static_assert(sizeof(Header) == 32, "outbox header is part of the on-flash format");

    static constexpr uint32_t kMagic = 0x4F514854u; // "THQO"
    static constexpr uint16_t kVersion = 1;
    static constexpr uint32_t kFlagBacklogFull = 1u;

    QuestOutbox() = default;
    ~QuestOutbox() { release(); }
    QuestOutbox(const QuestOutbox&) = delete;
    QuestOutbox& operator=(const QuestOutbox&) = delete;

    /// Loads (or creates) the outbox on `backend`. Capacity is clamped to kQuestOutboxCapacity.
    bool begin(IQuestOutboxBackend* backend, size_t capacity = kQuestOutboxCapacity) {
        release();
        if (!backend || capacity == 0) return false;
        m_backend = backend;
        m_capacity = capacity > kQuestOutboxCapacity ? kQuestOutboxCapacity : capacity;
        // Rows are sized for the full format so a file written with a larger capacity still
        // loads every unsent row; m_capacity only limits new appends.
        m_rows = static_cast<domain::CompletedTaskRecord*>(
            domain::evoAlloc(kQuestOutboxCapacity * sizeof(domain::CompletedTaskRecord)));
        if (!m_rows) {
            m_backend = nullptr;
            return false;
        }
        std::memset(m_rows, 0, kQuestOutboxCapacity * sizeof(domain::CompletedTaskRecord));
        m_count = 0;
        m_lastRecordId = 0;
        m_flags = 0;
        m_eventEpoch = 0;
        m_legacyIdCeiling = 0;
        loadFromBackend();
        return true;
    }

    bool ready() const { return m_rows != nullptr && m_backend != nullptr; }
    size_t capacity() const { return m_capacity; }
    size_t count() const { return m_count; }
    uint32_t lastRecordId() const { return m_lastRecordId; }
    bool backlogFull() const { return (m_flags & kFlagBacklogFull) != 0; }
    uint32_t eventEpoch() const { return m_eventEpoch; }
    uint32_t legacyIdCeiling() const { return m_legacyIdCeiling; }

    bool setEventEpoch(uint32_t epoch) {
        if (!ready()) return false;
        if (m_eventEpoch == epoch) return true;
        m_eventEpoch = epoch;
        return writeHeader();
    }
    /// True when begin() found a file it could not parse and started empty.
    bool recoveredFromCorruptFile() const { return m_recoveredCorrupt; }

    size_t unsyncedCount() const {
        size_t n = 0;
        for (size_t i = 0; i < m_count; ++i) {
            if (m_rows[i].syncedWithCloud == 0) ++n;
        }
        return n;
    }

    AppendResult append(const domain::CompletedTaskRecord& record) {
        if (!ready()) return AppendResult::NotReady;
        if (m_count >= m_capacity) {
            compact();
        }
        if (m_count >= m_capacity) {
            if (!backlogFull()) {
                m_flags |= kFlagBacklogFull;
                (void)writeHeader();
            }
            return AppendResult::Full;
        }
        const size_t idx = m_count;
        m_rows[idx] = record;
        if (!m_backend->writeAt(rowOffset(idx), &m_rows[idx], sizeof(domain::CompletedTaskRecord))) {
            m_rows[idx] = domain::CompletedTaskRecord{};
            return AppendResult::IoError;
        }
        ++m_count;
        if (record.recordId > m_lastRecordId) m_lastRecordId = record.recordId;
        m_flags &= ~kFlagBacklogFull;
        if (!writeHeader()) {
            --m_count;
            return AppendResult::IoError;
        }
        return AppendResult::Ok;
    }

    /// Unsynced rows with recordId > afterRecordId, in append order.
    size_t getUnsynced(domain::CompletedTaskRecord* out, size_t maxOut,
                       uint32_t afterRecordId = 0) const {
        if (!ready() || !out || maxOut == 0) return 0;
        size_t n = 0;
        for (size_t i = 0; i < m_count && n < maxOut; ++i) {
            if (m_rows[i].syncedWithCloud != 0) continue;
            if (m_rows[i].recordId <= afterRecordId) continue;
            out[n++] = m_rows[i];
        }
        return n;
    }

    bool markSyncedById(uint32_t recordId) {
        if (!ready()) return false;
        for (size_t i = 0; i < m_count; ++i) {
            if (m_rows[i].recordId != recordId) continue;
            if (m_rows[i].syncedWithCloud != 0) return true;
            m_rows[i].syncedWithCloud = 1;
            return m_backend->writeAt(rowOffset(i), &m_rows[i], sizeof(domain::CompletedTaskRecord));
        }
        return false;
    }

    bool markSyncedUpTo(uint32_t upToRecordId) {
        if (!ready()) return false;
        bool ok = true;
        for (size_t i = 0; i < m_count; ++i) {
            if (m_rows[i].recordId > upToRecordId || m_rows[i].syncedWithCloud != 0) continue;
            m_rows[i].syncedWithCloud = 1;
            ok = m_backend->writeAt(rowOffset(i), &m_rows[i], sizeof(domain::CompletedTaskRecord)) && ok;
        }
        return ok;
    }

    /// Merges legacy rows (skipping record ids already present) and persists.
    /// Returns false when rows could not be stored — the caller must keep the legacy blob.
    bool importRows(const domain::CompletedTaskRecord* rows, size_t n, uint32_t legacyLastRecordId) {
        if (!ready()) return false;
        bool changed = false;
        for (size_t i = 0; i < n; ++i) {
            if (rows[i].recordId > m_lastRecordId) m_lastRecordId = rows[i].recordId;
            if (rows[i].syncedWithCloud != 0) continue;
            if (contains(rows[i].recordId)) continue;
            if (m_count >= kQuestOutboxCapacity) compactInMemory();
            if (m_count >= kQuestOutboxCapacity) return false;
            m_rows[m_count++] = rows[i];
            changed = true;
        }
        if (legacyLastRecordId > m_lastRecordId) {
            m_lastRecordId = legacyLastRecordId;
            changed = true;
        }
        if (m_lastRecordId > m_legacyIdCeiling) {
            m_legacyIdCeiling = m_lastRecordId;
            changed = true;
        }
        return changed ? rewrite() : true;
    }

    bool clear() {
        if (!ready()) return false;
        std::memset(m_rows, 0, kQuestOutboxCapacity * sizeof(domain::CompletedTaskRecord));
        m_count = 0;
        m_lastRecordId = 0;
        m_flags = 0;
        m_eventEpoch = 0;
        m_legacyIdCeiling = 0;
        return m_backend->removeAll();
    }

    bool contains(uint32_t recordId) const {
        for (size_t i = 0; i < m_count; ++i) {
            if (m_rows[i].recordId == recordId) return true;
        }
        return false;
    }

private:
    static size_t rowOffset(size_t idx) {
        return sizeof(Header) + idx * sizeof(domain::CompletedTaskRecord);
    }

    void release() {
        domain::evoFree(m_rows);
        m_rows = nullptr;
        m_backend = nullptr;
        m_count = 0;
        m_capacity = 0;
    }

    Header makeHeader() const {
        Header h{};
        h.magic = kMagic;
        h.version = kVersion;
        h.recordSize = static_cast<uint16_t>(sizeof(domain::CompletedTaskRecord));
        h.count = static_cast<uint16_t>(m_count);
        h.capacity = static_cast<uint16_t>(m_capacity);
        h.lastRecordId = m_lastRecordId;
        h.flags = m_flags;
        h.eventEpoch = m_eventEpoch;
        h.legacyIdCeiling = m_legacyIdCeiling;
        return h;
    }

    bool writeHeader() {
        const Header h = makeHeader();
        return m_backend->writeAt(0, &h, sizeof(h));
    }

    void loadFromBackend() {
        m_recoveredCorrupt = false;
        const size_t maxBytes = sizeof(Header) + kQuestOutboxCapacity * sizeof(domain::CompletedTaskRecord);
        auto* buf = static_cast<uint8_t*>(domain::evoAlloc(maxBytes));
        if (!buf) return;
        size_t len = 0;
        if (!m_backend->readAll(buf, maxBytes, len)) {
            domain::evoFree(buf);
            return;
        }
        Header h{};
        if (len < sizeof(Header)) {
            m_recoveredCorrupt = len > 0;
            domain::evoFree(buf);
            return;
        }
        std::memcpy(&h, buf, sizeof(h));
        if (h.magic != kMagic || h.version != kVersion ||
            h.recordSize != sizeof(domain::CompletedTaskRecord)) {
            m_recoveredCorrupt = true;
            domain::evoFree(buf);
            return;
        }
        size_t rows = h.count;
        const size_t rowsOnDisk = (len - sizeof(Header)) / sizeof(domain::CompletedTaskRecord);
        if (rows > rowsOnDisk) rows = rowsOnDisk;
        if (rows > kQuestOutboxCapacity) rows = kQuestOutboxCapacity;
        size_t kept = 0;
        for (size_t i = 0; i < rows; ++i) {
            domain::CompletedTaskRecord r{};
            std::memcpy(&r, buf + rowOffset(i), sizeof(r));
            m_rows[kept++] = r;
        }
        m_count = kept;
        m_lastRecordId = h.lastRecordId;
        m_flags = h.flags;
        m_eventEpoch = h.eventEpoch;
        m_legacyIdCeiling = h.legacyIdCeiling;
        for (size_t i = 0; i < m_count; ++i) {
            if (m_rows[i].recordId > m_lastRecordId) m_lastRecordId = m_rows[i].recordId;
        }
        domain::evoFree(buf);
    }

    void compactInMemory() {
        size_t w = 0;
        for (size_t r = 0; r < m_count; ++r) {
            if (m_rows[r].syncedWithCloud != 0) continue;
            if (w != r) m_rows[w] = m_rows[r];
            ++w;
        }
        for (size_t i = w; i < m_count; ++i) m_rows[i] = domain::CompletedTaskRecord{};
        m_count = w;
    }

    /// Drops ACKed rows only. Never touches an unsent row.
    void compact() {
        const size_t before = m_count;
        compactInMemory();
        if (m_count != before) (void)rewrite();
    }

    bool rewrite() {
        const size_t bytes = rowOffset(m_count);
        auto* buf = static_cast<uint8_t*>(domain::evoAlloc(bytes));
        if (!buf) return false;
        const Header h = makeHeader();
        std::memcpy(buf, &h, sizeof(h));
        if (m_count > 0) {
            std::memcpy(buf + sizeof(Header), m_rows, m_count * sizeof(domain::CompletedTaskRecord));
        }
        const bool ok = m_backend->replaceAll(buf, bytes);
        domain::evoFree(buf);
        return ok;
    }

    IQuestOutboxBackend* m_backend = nullptr;
    domain::CompletedTaskRecord* m_rows = nullptr;
    size_t m_capacity = 0;
    size_t m_count = 0;
    uint32_t m_lastRecordId = 0;
    uint32_t m_flags = 0;
    uint32_t m_eventEpoch = 0;
    uint32_t m_legacyIdCeiling = 0;
    bool m_recoveredCorrupt = false;
};

} // namespace tappyheroes::app
