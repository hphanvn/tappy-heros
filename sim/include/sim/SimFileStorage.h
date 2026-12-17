// =============================================================================
// File-backed IStorageService for the hub simulator (pair / sync survive restart).
// =============================================================================
#pragma once

#include "app/QuestOutbox.h"
#include "hal/IStorageService.h"
#include "board/Log.h"

#include <cstdio>
#include <cstring>
#include <fstream>
#include <string>
#include <vector>
#include <sys/stat.h>

#if defined(_WIN32)
#include <direct.h>
#define TH_SIM_MKDIR(path) _mkdir(path)
#else
#include <sys/types.h>
#define TH_SIM_MKDIR(path) mkdir(path, 0755)
#endif

namespace tappyheroes::sim {

class SimFileStorage : public hal::IStorageService {
public:
    explicit SimFileStorage(std::string rootDir) : m_root(std::move(rootDir)) {}

    bool initialize() override {
        TH_SIM_MKDIR(m_root.c_str());
        TH_LOGF("[SimStorage] root=%s\n", m_root.c_str());
        return true;
    }

    bool saveHeroProfile(const domain::HeroProfile& profile) override {
        return writeBlob("hero.bin", &profile, sizeof(profile));
    }

    bool loadHeroProfile(domain::HeroProfile& outProfile) override {
        return readBlob("hero.bin", &outProfile, sizeof(outProfile));
    }

    bool appendTaskRecord(const domain::CompletedTaskRecord& record) override {
        if (!ensureOutbox()) return false;
        const auto res = m_outbox.append(record);
        if (res == app::QuestOutbox::AppendResult::Full) {
            TH_LOGF("[Outbox] !!! SYNC BACKLOG FULL: %u unsent rows, refusing record_id=%u "
                    "(oldest kept; open the app to sync)\n",
                    static_cast<unsigned>(m_outbox.unsyncedCount()),
                    static_cast<unsigned>(record.recordId));
            return false;
        }
        return res == app::QuestOutbox::AppendResult::Ok;
    }

    size_t getUnsyncedRecords(domain::CompletedTaskRecord* outArray, size_t maxCount) override {
        if (!ensureOutbox()) return 0;
        return m_outbox.getUnsynced(outArray, maxCount, 0);
    }

    size_t getUnsyncedRecordsAfter(uint32_t afterRecordId, domain::CompletedTaskRecord* outArray,
                                   size_t maxCount) override {
        if (!ensureOutbox()) return 0;
        return m_outbox.getUnsynced(outArray, maxCount, afterRecordId);
    }

    bool markRecordsSynced(uint32_t upToRecordId) override {
        return ensureOutbox() && m_outbox.markSyncedUpTo(upToRecordId);
    }

    bool markRecordSyncedById(uint32_t recordId) override {
        return ensureOutbox() && m_outbox.markSyncedById(recordId);
    }

    uint32_t getLastRecordId() override {
        return ensureOutbox() ? m_outbox.lastRecordId() : 0;
    }

    bool isOutboxBacklogFull() override { return ensureOutbox() && m_outbox.backlogFull(); }

    bool loadOutboxEpoch(uint32_t& outEpoch) override {
        outEpoch = 0;
        if (!readBlob("outbox_epoch.bin", &outEpoch, sizeof(outEpoch))) outEpoch = 0;
        if (outEpoch == 0 && ensureOutbox()) outEpoch = m_outbox.eventEpoch();
        return outEpoch != 0;
    }

    bool saveOutboxEpoch(uint32_t epoch) override {
        if (epoch == 0) return false;
        const bool fileOk = writeBlob("outbox_epoch.bin", &epoch, sizeof(epoch));
        const bool outboxOk = ensureOutbox() && m_outbox.setEventEpoch(epoch);
        return fileOk || outboxOk;
    }

    uint32_t getLegacyEventIdCeiling() override {
        return ensureOutbox() ? m_outbox.legacyIdCeiling() : 0;
    }

    bool saveBandRegistry(const void* data, size_t size) override {
        return writeBlob("bands.bin", data, size);
    }
    bool loadBandRegistry(void* outData, size_t maxSize, size_t& outReadSize) override {
        return readSized("bands.bin", outData, maxSize, outReadSize);
    }
    bool saveHouseholdConfig(const char* householdId, const char* brokerUri) override {
        char buf[192]{};
        std::snprintf(buf, sizeof(buf), "%s\n%s\n",
                      householdId ? householdId : "",
                      brokerUri ? brokerUri : "");
        return writeBlob("household.txt", buf, std::strlen(buf));
    }

    bool loadHouseholdConfig(char* outHouseholdId, size_t maxHhLen,
                             char* outBrokerUri, size_t maxUriLen) override {
        if (outHouseholdId && maxHhLen) outHouseholdId[0] = '\0';
        if (outBrokerUri && maxUriLen) outBrokerUri[0] = '\0';
        std::ifstream in(path("household.txt"));
        if (!in) return false;
        std::string hh, uri;
        std::getline(in, hh);
        std::getline(in, uri);
        if (outHouseholdId && maxHhLen) {
            std::strncpy(outHouseholdId, hh.c_str(), maxHhLen - 1);
            outHouseholdId[maxHhLen - 1] = '\0';
        }
        if (outBrokerUri && maxUriLen) {
            std::strncpy(outBrokerUri, uri.c_str(), maxUriLen - 1);
            outBrokerUri[maxUriLen - 1] = '\0';
        }
        return hh.size() > 0;
    }

    bool saveConfigVersion(uint32_t version) override {
        return writeBlob("config_version.bin", &version, sizeof(version));
    }
    bool loadConfigVersion(uint32_t& outVersion) override {
        return readBlob("config_version.bin", &outVersion, sizeof(outVersion));
    }

    bool saveHouseholdSnapshot(const void* data, size_t size) override {
        return writeBlob("household_snapshot.bin", data, size);
    }
    bool loadHouseholdSnapshot(void* outData, size_t maxSize, size_t& outReadSize) override {
        return readSized("household_snapshot.bin", outData, maxSize, outReadSize);
    }

    bool saveOwnerClientId(const char* clientId) override {
        const char* s = clientId ? clientId : "";
        if (s[0] == '\0') {
            std::remove(path("phone_name.txt").c_str());
        }
        return writeBlob("owner_cid.txt", s, std::strlen(s));
    }
    bool loadOwnerClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        size_t n = 0;
        if (!readSized("owner_cid.txt", outClientId, maxLen - 1, n)) return false;
        outClientId[n] = '\0';
        return n > 0;
    }

    bool savePairedPhoneName(const char* phoneName) override {
        const char* s = phoneName ? phoneName : "";
        if (s[0] == '\0') {
            std::remove(path("phone_name.txt").c_str());
            return true;
        }
        return writeBlob("phone_name.txt", s, std::strlen(s));
    }
    bool loadPairedPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        size_t n = 0;
        if (!readSized("phone_name.txt", outPhoneName, maxLen - 1, n)) return false;
        outPhoneName[n] = '\0';
        return n > 0;
    }

    bool saveCoParentClientId(const char* clientId) override {
        const char* s = clientId ? clientId : "";
        if (s[0] == '\0') {
            std::remove(path("owner2_cid.txt").c_str());
            std::remove(path("phone2_name.txt").c_str());
            return true;
        }
        return writeBlob("owner2_cid.txt", s, std::strlen(s));
    }
    bool loadCoParentClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        size_t n = 0;
        if (!readSized("owner2_cid.txt", outClientId, maxLen - 1, n)) return false;
        outClientId[n] = '\0';
        return n > 0;
    }

    bool saveCoParentPhoneName(const char* phoneName) override {
        const char* s = phoneName ? phoneName : "";
        if (s[0] == '\0') {
            std::remove(path("phone2_name.txt").c_str());
            return true;
        }
        return writeBlob("phone2_name.txt", s, std::strlen(s));
    }
    bool loadCoParentPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        size_t n = 0;
        if (!readSized("phone2_name.txt", outPhoneName, maxLen - 1, n)) return false;
        outPhoneName[n] = '\0';
        return n > 0;
    }

    bool saveHouseholdGeneration(uint32_t gen) override {
        return writeBlob("hh_gen.bin", &gen, sizeof(gen));
    }
    bool loadHouseholdGeneration(uint32_t& outGen) override {
        outGen = 1;
        size_t n = 0;
        if (!readSized("hh_gen.bin", &outGen, sizeof(outGen), n) || n != sizeof(outGen)) {
            outGen = 1;
            return false;
        }
        if (outGen == 0) outGen = 1;
        return true;
    }

    bool saveAppliedLockEpoch(uint32_t epoch) override {
        if (epoch == 0) {
            std::remove(path("lock_epoch.bin").c_str());
            return true;
        }
        return writeBlob("lock_epoch.bin", &epoch, sizeof(epoch));
    }
    bool loadAppliedLockEpoch(uint32_t& outEpoch) override {
        outEpoch = 0;
        size_t n = 0;
        if (!readSized("lock_epoch.bin", &outEpoch, sizeof(outEpoch), n) || n != sizeof(outEpoch)) {
            outEpoch = 0;
            return false;
        }
        return true;
    }

    bool saveVoiceCdnCache(const void* data, size_t size) override {
        return writeBlob("voice_cdn.bin", data, size);
    }
    bool loadVoiceCdnCache(void* outData, size_t maxSize, size_t& outReadSize) override {
        return readSized("voice_cdn.bin", outData, maxSize, outReadSize);
    }

    bool savePairEpoch(const char* pairEpoch) override {
        const char* s = pairEpoch ? pairEpoch : "";
        if (s[0] == '\0') {
            std::remove(path("pair_epoch.txt").c_str());
            return true;
        }
        return writeBlob("pair_epoch.txt", s, std::strlen(s));
    }
    bool loadPairEpoch(char* outEpoch, size_t maxLen) override {
        if (!outEpoch || maxLen == 0) return false;
        outEpoch[0] = '\0';
        size_t n = 0;
        if (!readSized("pair_epoch.txt", outEpoch, maxLen - 1, n)) return false;
        outEpoch[n] = '\0';
        return n > 0;
    }

    bool saveHubCmdKey(const char* cmdKey) override {
        const char* s = cmdKey ? cmdKey : "";
        if (s[0] == '\0') {
            std::remove(path("hub_cmd_key.txt").c_str());
            return true;
        }
        return writeBlob("hub_cmd_key.txt", s, std::strlen(s));
    }
    bool loadHubCmdKey(char* outCmdKey, size_t maxLen) override {
        if (!outCmdKey || maxLen == 0) return false;
        outCmdKey[0] = '\0';
        size_t n = 0;
        if (!readSized("hub_cmd_key.txt", outCmdKey, maxLen - 1, n)) return false;
        outCmdKey[n] = '\0';
        return n > 0;
    }

    bool saveSeatRev(uint32_t seatRev) override {
        if (seatRev == 0) {
            std::remove(path("seat_rev.bin").c_str());
            return true;
        }
        return writeBlob("seat_rev.bin", &seatRev, sizeof(seatRev));
    }
    bool loadSeatRev(uint32_t& outSeatRev) override {
        outSeatRev = 0;
        size_t n = 0;
        if (!readSized("seat_rev.bin", &outSeatRev, sizeof(outSeatRev), n) || n != sizeof(outSeatRev)) {
            outSeatRev = 0;
            return false;
        }
        return true;
    }

    bool saveHouseholdTzOffsetMinutes(int16_t tzMinutes) override {
        if (tzMinutes < -840 || tzMinutes > 840) return false;
        return writeBlob("hh_tz_min.bin", &tzMinutes, sizeof(tzMinutes));
    }
    bool loadHouseholdTzOffsetMinutes(int16_t& outTzMinutes) override {
        outTzMinutes = 0;
        size_t n = 0;
        if (!readSized("hh_tz_min.bin", &outTzMinutes, sizeof(outTzMinutes), n) || n != sizeof(outTzMinutes)) {
            outTzMinutes = 0;
            return false;
        }
        if (outTzMinutes < -840 || outTzMinutes > 840) {
            outTzMinutes = 0;
            return false;
        }
        return true;
    }
    void clearHouseholdTzOffsetMinutes() override {
        std::remove(path("hh_tz_min.bin").c_str());
    }

    bool factoryReset() override {
        return wipeHouseholdData(false);
    }

    bool wipeHouseholdData(bool keepWifi) override {
        (void)keepWifi;
        const char* files[] = {
            "hero.bin", "records.bin", "bands.bin", "household.txt",
            "config_version.bin", "household_snapshot.bin", "owner_cid.txt", "phone_name.txt",
            "owner2_cid.txt", "phone2_name.txt", "hh_gen.bin", "lock_epoch.bin",
            "voice_cdn.bin", "outbox_epoch.bin", "pair_epoch.txt", "hub_cmd_key.txt",
            "seat_rev.bin", "hh_tz_min.bin",
        };
        for (const char* f : files) {
            std::remove(path(f).c_str());
        }
        return ensureOutbox() && m_outbox.clear();
    }

private:
    /// Same QuestOutbox format as the device LittleFS file, on a host file.
    class FileOutboxBackend : public app::IQuestOutboxBackend {
    public:
        void setPath(std::string path) { m_path = std::move(path); }

        bool readAll(uint8_t* dst, size_t cap, size_t& outLen) override {
            outLen = 0;
            std::FILE* f = std::fopen(m_path.c_str(), "rb");
            if (!f) return false;
            std::fseek(f, 0, SEEK_END);
            const long len = std::ftell(f);
            std::fseek(f, 0, SEEK_SET);
            bool ok = len >= 0 && static_cast<size_t>(len) <= cap;
            if (ok && len > 0) ok = std::fread(dst, 1, static_cast<size_t>(len), f) == static_cast<size_t>(len);
            std::fclose(f);
            if (ok) outLen = static_cast<size_t>(len);
            return ok;
        }
        bool writeAt(size_t off, const void* src, size_t len) override {
            std::FILE* f = std::fopen(m_path.c_str(), "r+b");
            if (!f) f = std::fopen(m_path.c_str(), "w+b");
            if (!f) return false;
            bool ok = std::fseek(f, static_cast<long>(off), SEEK_SET) == 0 &&
                      std::fwrite(src, 1, len, f) == len;
            ok = (std::fclose(f) == 0) && ok;
            return ok;
        }
        bool replaceAll(const void* src, size_t len) override {
            const std::string tmp = m_path + ".tmp";
            std::FILE* f = std::fopen(tmp.c_str(), "wb");
            if (!f) return false;
            bool ok = len == 0 || std::fwrite(src, 1, len, f) == len;
            ok = (std::fclose(f) == 0) && ok;
            if (!ok) {
                std::remove(tmp.c_str());
                return false;
            }
            std::remove(m_path.c_str());
            return std::rename(tmp.c_str(), m_path.c_str()) == 0;
        }
        bool removeAll() override {
            std::remove(m_path.c_str());
            return true;
        }

    private:
        std::string m_path;
    };

    bool ensureOutbox() {
        if (m_outbox.ready()) return true;
        m_outboxBackend.setPath(path("qoutbox.bin"));
        if (!m_outbox.begin(&m_outboxBackend, app::kQuestOutboxCapacity)) return false;
        // Pre-v2 sim stored a raw CompletedTaskRecord array in records.bin.
        std::vector<domain::CompletedTaskRecord> legacy;
        loadRecords(legacy);
        if (!legacy.empty()) {
            uint32_t maxId = 0;
            for (const auto& r : legacy) {
                if (r.recordId > maxId) maxId = r.recordId;
            }
            if (m_outbox.importRows(legacy.data(), legacy.size(), maxId)) {
                std::remove(path("records.bin").c_str());
                TH_LOGF("[Outbox] Migrated legacy records.bin: %u row(s)\n",
                        static_cast<unsigned>(legacy.size()));
            }
        }
        TH_LOGF("[Outbox] File outbox ready: %u row(s), cap=%u\n",
                static_cast<unsigned>(m_outbox.count()),
                static_cast<unsigned>(m_outbox.capacity()));
        return true;
    }

    FileOutboxBackend m_outboxBackend;
    app::QuestOutbox m_outbox;

    std::string path(const char* name) const { return m_root + "/" + name; }

    bool writeBlob(const char* name, const void* data, size_t size) {
        std::ofstream out(path(name), std::ios::binary | std::ios::trunc);
        if (!out) return false;
        if (size && data) out.write(static_cast<const char*>(data), static_cast<std::streamsize>(size));
        return static_cast<bool>(out);
    }

    bool readBlob(const char* name, void* out, size_t size) {
        size_t n = 0;
        if (!readSized(name, out, size, n)) return false;
        return n == size;
    }

    bool readSized(const char* name, void* out, size_t maxSize, size_t& outReadSize) {
        outReadSize = 0;
        std::ifstream in(path(name), std::ios::binary | std::ios::ate);
        if (!in) return false;
        const auto sz = static_cast<size_t>(in.tellg());
        if (sz == 0 || sz > maxSize || !out) return false;
        in.seekg(0);
        in.read(static_cast<char*>(out), static_cast<std::streamsize>(sz));
        outReadSize = sz;
        return static_cast<bool>(in);
    }

    void loadRecords(std::vector<domain::CompletedTaskRecord>& out) {
        out.clear();
        std::ifstream in(path("records.bin"), std::ios::binary | std::ios::ate);
        if (!in) return;
        const auto sz = static_cast<size_t>(in.tellg());
        if (sz == 0 || (sz % sizeof(domain::CompletedTaskRecord)) != 0) return;
        const size_t n = sz / sizeof(domain::CompletedTaskRecord);
        out.resize(n);
        in.seekg(0);
        in.read(reinterpret_cast<char*>(out.data()), static_cast<std::streamsize>(sz));
    }

    std::string m_root;
};

} // namespace tappyheroes::sim
