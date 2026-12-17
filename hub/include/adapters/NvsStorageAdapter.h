// =============================================================================
// Tappy Heroes — Adapters: NVS Non-Volatile Storage Adapter
// =============================================================================
#pragma once

#include "app/QuestOutbox.h"
#include "hal/IStorageService.h"
#include <LittleFS.h>
#include <Preferences.h>
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
#include <WiFi.h>
#include <esp_wifi.h>
#endif
#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace tappyheroes::adapters {

/// Outbox file on the `spiffs` data partition (LittleFS). Slot writes are in place.
class LittleFsOutboxBackend : public app::IQuestOutboxBackend {
public:
    bool readAll(uint8_t* dst, size_t cap, size_t& outLen) override {
        outLen = 0;
        if (!dst || !LittleFS.exists(kPath)) return false;
        File f = LittleFS.open(kPath, "r");
        if (!f) return false;
        const size_t len = f.size();
        if (len > cap) {
            f.close();
            return false;
        }
        const size_t got = len > 0 ? f.read(dst, len) : 0;
        f.close();
        if (got != len) return false;
        outLen = len;
        return true;
    }

    bool writeAt(size_t off, const void* src, size_t len) override {
        if (!src) return false;
        File f = LittleFS.exists(kPath) ? LittleFS.open(kPath, "r+") : LittleFS.open(kPath, "w+");
        if (!f) return false;
        bool ok = f.seek(off, SeekSet);
        if (ok) ok = f.write(static_cast<const uint8_t*>(src), len) == len;
        f.close();
        return ok;
    }

    bool replaceAll(const void* src, size_t len) override {
        if (!src) return false;
        File f = LittleFS.open(kTmpPath, "w");
        if (!f) return false;
        const bool wrote = f.write(static_cast<const uint8_t*>(src), len) == len;
        f.close();
        if (!wrote) {
            LittleFS.remove(kTmpPath);
            return false;
        }
        if (LittleFS.rename(kTmpPath, kPath)) return true;
        // Some VFS builds refuse rename-over-existing; fall back to remove + rename.
        LittleFS.remove(kPath);
        return LittleFS.rename(kTmpPath, kPath);
    }

    bool removeAll() override {
        if (LittleFS.exists(kTmpPath)) LittleFS.remove(kTmpPath);
        return !LittleFS.exists(kPath) || LittleFS.remove(kPath);
    }

private:
    static constexpr const char* kPath = "/qoutbox.bin";
    static constexpr const char* kTmpPath = "/qoutbox.tmp";
};

/// Fallback when the data partition cannot be mounted: whole file in one NVS blob.
class NvsBlobOutboxBackend : public app::IQuestOutboxBackend {
public:
    static constexpr size_t kMaxBytes =
        sizeof(app::QuestOutbox::Header) +
        app::kQuestOutboxNvsFallbackCapacity * sizeof(domain::CompletedTaskRecord);

    void bind(Preferences* prefs) { m_prefs = prefs; }

    bool readAll(uint8_t* dst, size_t cap, size_t& outLen) override {
        outLen = 0;
        if (!m_prefs || !dst || !m_prefs->isKey(kKey)) return false;
        const size_t len = m_prefs->getBytesLength(kKey);
        if (len == 0 || len > cap) return false;
        outLen = m_prefs->getBytes(kKey, dst, len);
        return outLen == len;
    }

    bool writeAt(size_t off, const void* src, size_t len) override {
        if (!m_prefs || !src || off + len > kMaxBytes) return false;
        auto* buf = static_cast<uint8_t*>(std::calloc(1, kMaxBytes));
        if (!buf) return false;
        size_t cur = 0;
        if (m_prefs->isKey(kKey)) {
            cur = m_prefs->getBytesLength(kKey);
            if (cur > kMaxBytes) cur = 0;
            if (cur > 0) cur = m_prefs->getBytes(kKey, buf, cur);
        }
        std::memcpy(buf + off, src, len);
        const size_t total = (off + len > cur) ? off + len : cur;
        const bool ok = m_prefs->putBytes(kKey, buf, total) == total;
        std::free(buf);
        return ok;
    }

    bool replaceAll(const void* src, size_t len) override {
        if (!m_prefs || !src || len > kMaxBytes) return false;
        return m_prefs->putBytes(kKey, src, len) == len;
    }

    bool removeAll() override {
        if (!m_prefs) return false;
        return !m_prefs->isKey(kKey) || m_prefs->remove(kKey);
    }

private:
    static constexpr const char* kKey = "qout_v2";
    Preferences* m_prefs = nullptr;
};

class NvsStorageAdapter : public hal::IStorageService {
public:
    NvsStorageAdapter() : m_initialized(false) {}

    bool initialize() override {
        if (m_initialized) return true;
        m_initialized = m_prefs.begin("tappyheroes", false);
        return m_initialized;
    }

    bool saveHeroProfile(const domain::HeroProfile& profile) override {
        if (!m_initialized) return false;
        size_t written = m_prefs.putBytes("hero_prof", &profile, sizeof(domain::HeroProfile));
        return written == sizeof(domain::HeroProfile);
    }

    bool loadHeroProfile(domain::HeroProfile& outProfile) override {
        if (!m_initialized) return false;
        if (!m_prefs.isKey("hero_prof")) return false;

        size_t read = m_prefs.getBytes("hero_prof", &outProfile, sizeof(domain::HeroProfile));
        return read == sizeof(domain::HeroProfile) && outProfile.isValid;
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
        if (res != app::QuestOutbox::AppendResult::Ok) {
            TH_LOGF("[Outbox] WARN: append record_id=%u failed (io)\n",
                    static_cast<unsigned>(record.recordId));
            return false;
        }
        m_prefs.putUInt("last_rec_id", record.recordId);
        return true;
    }

    size_t getUnsyncedRecords(domain::CompletedTaskRecord* outArray, size_t maxCount) override {
        if (!ensureOutbox() || !outArray || maxCount == 0) return 0;
        return m_outbox.getUnsynced(outArray, maxCount, 0);
    }

    size_t getUnsyncedRecordsAfter(uint32_t afterRecordId, domain::CompletedTaskRecord* outArray,
                                   size_t maxCount) override {
        if (!ensureOutbox() || !outArray || maxCount == 0) return 0;
        return m_outbox.getUnsynced(outArray, maxCount, afterRecordId);
    }

    bool markRecordsSynced(uint32_t upToRecordId) override {
        if (!ensureOutbox()) return false;
        return m_outbox.markSyncedUpTo(upToRecordId);
    }

    bool markRecordSyncedById(uint32_t recordId) override {
        if (!ensureOutbox()) return false;
        return m_outbox.markSyncedById(recordId);
    }

    uint32_t getLastRecordId() override {
        if (!m_initialized) return 0;
        const uint32_t nvsLast = m_prefs.getUInt("last_rec_id", 0);
        const uint32_t outboxLast = ensureOutbox() ? m_outbox.lastRecordId() : 0;
        return nvsLast > outboxLast ? nvsLast : outboxLast;
    }

    bool isOutboxBacklogFull() override {
        return ensureOutbox() && m_outbox.backlogFull();
    }

    bool loadOutboxEpoch(uint32_t& outEpoch) override {
        outEpoch = 0;
        if (!m_initialized) return false;
        if (m_prefs.isKey("qout_epoch")) outEpoch = m_prefs.getUInt("qout_epoch", 0);
        if (outEpoch == 0 && ensureOutbox()) outEpoch = m_outbox.eventEpoch();
        return outEpoch != 0;
    }

    bool saveOutboxEpoch(uint32_t epoch) override {
        if (!m_initialized || epoch == 0) return false;
        const bool nvsOk = m_prefs.putUInt("qout_epoch", epoch) > 0;
        const bool fileOk = ensureOutbox() && m_outbox.setEventEpoch(epoch);
        return nvsOk || fileOk;
    }

    uint32_t getLegacyEventIdCeiling() override {
        return ensureOutbox() ? m_outbox.legacyIdCeiling() : 0;
    }

    bool saveBandRegistry(const void* data, size_t size) override {
        if (!m_initialized || !data || size == 0) return false;
        size_t written = m_prefs.putBytes("band_reg", data, size);
        if (written == size) return true;
        // NVS fragmentation / full — drop household snapshot chunks (rebuildable from MQTT)
        // and retry once so band bindings survive reboot.
        reclaimHouseholdSnapshotKeys();
        written = m_prefs.putBytes("band_reg", data, size);
        return written == size;
    }

    bool loadBandRegistry(void* outData, size_t maxSize, size_t& outReadSize) override {
        outReadSize = 0;
        if (!m_initialized || !outData || maxSize == 0) return false;
        if (!m_prefs.isKey("band_reg")) return false;

        outReadSize = m_prefs.getBytes("band_reg", outData, maxSize);
        return outReadSize > 0;
    }

    bool saveHouseholdConfig(const char* householdId, const char* brokerUri) override {
        if (!m_initialized) return false;
        if (householdId) m_prefs.putString("hh_id", householdId);
        if (brokerUri) m_prefs.putString("mqtt_uri", brokerUri);
        return true;
    }

    bool loadHouseholdConfig(char* outHouseholdId, size_t maxHhLen, char* outBrokerUri, size_t maxUriLen) override {
        if (!m_initialized) return false;
        bool loaded = false;
        if (outHouseholdId && maxHhLen > 0 && m_prefs.isKey("hh_id")) {
            String hh = m_prefs.getString("hh_id");
            std::strncpy(outHouseholdId, hh.c_str(), maxHhLen - 1);
            outHouseholdId[maxHhLen - 1] = '\0';
            loaded = true;
        }
        if (outBrokerUri && maxUriLen > 0 && m_prefs.isKey("mqtt_uri")) {
            String uri = m_prefs.getString("mqtt_uri");
            std::strncpy(outBrokerUri, uri.c_str(), maxUriLen - 1);
            outBrokerUri[maxUriLen - 1] = '\0';
            loaded = true;
        }
        return loaded;
    }

    bool saveConfigVersion(uint32_t version) override {
        if (!m_initialized) return false;
        return m_prefs.putUInt("cfg_ver", version) > 0;
    }

    bool loadConfigVersion(uint32_t& outVersion) override {
        outVersion = 0;
        if (!m_initialized) return false;
        if (!m_prefs.isKey("cfg_ver")) return false;
        outVersion = m_prefs.getUInt("cfg_ver", 0);
        return true;
    }

    bool saveHouseholdSnapshot(const void* data, size_t size) override {
        if (!m_initialized || !data || size == 0) return false;
        if (writeHouseholdSnapshotChunks(data, size)) return true;
        // Partition full / fragmented — wipe prior hh_s* (including orphans) and retry.
        reclaimHouseholdSnapshotKeys();
        return writeHouseholdSnapshotChunks(data, size);
    }

    bool loadHouseholdSnapshot(void* outData, size_t maxSize, size_t& outReadSize) override {
        outReadSize = 0;
        if (!m_initialized || !outData || maxSize == 0) return false;
        if (!m_prefs.isKey("hh_sn") || !m_prefs.isKey("hh_sc")) return false;
        const uint32_t total = m_prefs.getUInt("hh_sn", 0);
        const uint8_t chunks = m_prefs.getUChar("hh_sc", 0);
        if (total == 0 || chunks == 0 || total > maxSize || chunks > 16) return false;
        static constexpr size_t kChunk = 3500;
        uint8_t* bytes = static_cast<uint8_t*>(outData);
        char key[8];
        size_t got = 0;
        for (uint8_t i = 0; i < chunks; ++i) {
            std::snprintf(key, sizeof(key), "hh_s%u", static_cast<unsigned>(i));
            if (!m_prefs.isKey(key)) return false;
            const size_t need = (got + kChunk <= total) ? kChunk : (total - got);
            const size_t n = m_prefs.getBytes(key, bytes + got, need);
            if (n != need) return false;
            got += n;
        }
        if (got != total) return false;
        outReadSize = total;
        return true;
    }

    bool saveOwnerClientId(const char* clientId) override {
        if (!m_initialized) return false;
        if (!clientId || clientId[0] == '\0') {
            m_prefs.remove("phone_name");
            m_prefs.remove("hh_tz_min");
            return m_prefs.remove("owner_cid");
        }
        return m_prefs.putString("owner_cid", clientId) > 0;
    }

    bool loadOwnerClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        if (!m_initialized || !m_prefs.isKey("owner_cid")) return false;
        String val = m_prefs.getString("owner_cid");
        if (val.length() == 0) return false;
        std::strncpy(outClientId, val.c_str(), maxLen - 1);
        outClientId[maxLen - 1] = '\0';
        return outClientId[0] != '\0';
    }

    bool savePairedPhoneName(const char* phoneName) override {
        if (!m_initialized) return false;
        if (!phoneName || phoneName[0] == '\0') {
            return m_prefs.remove("phone_name");
        }
        return m_prefs.putString("phone_name", phoneName) > 0;
    }

    bool loadPairedPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        if (!m_initialized || !m_prefs.isKey("phone_name")) return false;
        String val = m_prefs.getString("phone_name");
        if (val.length() == 0) return false;
        std::strncpy(outPhoneName, val.c_str(), maxLen - 1);
        outPhoneName[maxLen - 1] = '\0';
        return outPhoneName[0] != '\0';
    }

    bool saveCoParentClientId(const char* clientId) override {
        if (!m_initialized) return false;
        if (!clientId || clientId[0] == '\0') {
            m_prefs.remove("phone2_name");
            return m_prefs.remove("owner2_cid");
        }
        return m_prefs.putString("owner2_cid", clientId) > 0;
    }

    bool loadCoParentClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        if (!m_initialized || !m_prefs.isKey("owner2_cid")) return false;
        String val = m_prefs.getString("owner2_cid");
        if (val.length() == 0) return false;
        std::strncpy(outClientId, val.c_str(), maxLen - 1);
        outClientId[maxLen - 1] = '\0';
        return outClientId[0] != '\0';
    }

    bool saveCoParentPhoneName(const char* phoneName) override {
        if (!m_initialized) return false;
        if (!phoneName || phoneName[0] == '\0') {
            return m_prefs.remove("phone2_name");
        }
        return m_prefs.putString("phone2_name", phoneName) > 0;
    }

    bool loadCoParentPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        if (!m_initialized || !m_prefs.isKey("phone2_name")) return false;
        String val = m_prefs.getString("phone2_name");
        if (val.length() == 0) return false;
        std::strncpy(outPhoneName, val.c_str(), maxLen - 1);
        outPhoneName[maxLen - 1] = '\0';
        return outPhoneName[0] != '\0';
    }

    bool saveHouseholdGeneration(uint32_t gen) override {
        if (!m_initialized) return false;
        return m_prefs.putUInt("hh_gen", gen) == sizeof(uint32_t);
    }

    bool loadHouseholdGeneration(uint32_t& outGen) override {
        outGen = 1;
        if (!m_initialized || !m_prefs.isKey("hh_gen")) return false;
        outGen = m_prefs.getUInt("hh_gen", 1);
        if (outGen == 0) outGen = 1;
        return true;
    }

    bool saveAppliedLockEpoch(uint32_t epoch) override {
        if (!m_initialized) return false;
        if (epoch == 0) {
            return m_prefs.remove("lock_epoch");
        }
        return m_prefs.putUInt("lock_epoch", epoch) == sizeof(uint32_t);
    }

    bool loadAppliedLockEpoch(uint32_t& outEpoch) override {
        outEpoch = 0;
        if (!m_initialized || !m_prefs.isKey("lock_epoch")) return false;
        outEpoch = m_prefs.getUInt("lock_epoch", 0);
        return true;
    }

    bool saveHouseholdTzOffsetMinutes(int16_t tzMinutes) override {
        if (!m_initialized) return false;
        if (tzMinutes < -840 || tzMinutes > 840) return false;
        return m_prefs.putShort("hh_tz_min", tzMinutes) > 0;
    }

    bool loadHouseholdTzOffsetMinutes(int16_t& outTzMinutes) override {
        outTzMinutes = 0;
        if (!m_initialized || !m_prefs.isKey("hh_tz_min")) return false;
        const int16_t v = m_prefs.getShort("hh_tz_min", 0);
        if (v < -840 || v > 840) return false;
        outTzMinutes = v;
        return true;
    }

    void clearHouseholdTzOffsetMinutes() override {
        if (!m_initialized) return;
        m_prefs.remove("hh_tz_min");
    }

    bool saveVoiceCdnCache(const void* data, size_t size) override {
        if (!m_initialized) return false;
        if (!data || size == 0) {
            return m_prefs.remove("vcdn");
        }
        // 8 slots × ~300B ≪ NVS blob limit.
        if (size > 4096) return false;
        return m_prefs.putBytes("vcdn", data, size) == size;
    }

    bool loadVoiceCdnCache(void* outData, size_t maxSize, size_t& outReadSize) override {
        outReadSize = 0;
        if (!m_initialized || !outData || maxSize == 0) return false;
        if (!m_prefs.isKey("vcdn")) return false;
        const size_t n = m_prefs.getBytes("vcdn", outData, maxSize);
        if (n == 0) return false;
        outReadSize = n;
        return true;
    }

    bool savePairEpoch(const char* pairEpoch) override {
        if (!m_initialized) return false;
        if (!pairEpoch || pairEpoch[0] == '\0') return m_prefs.remove("pair_epoch");
        return m_prefs.putString("pair_epoch", pairEpoch) > 0;
    }

    bool loadPairEpoch(char* outEpoch, size_t maxLen) override {
        if (!outEpoch || maxLen == 0) return false;
        outEpoch[0] = '\0';
        if (!m_initialized || !m_prefs.isKey("pair_epoch")) return false;
        String val = m_prefs.getString("pair_epoch");
        if (val.length() == 0) return false;
        std::strncpy(outEpoch, val.c_str(), maxLen - 1);
        outEpoch[maxLen - 1] = '\0';
        return outEpoch[0] != '\0';
    }

    bool saveHubCmdKey(const char* cmdKey) override {
        if (!m_initialized) return false;
        if (!cmdKey || cmdKey[0] == '\0') return m_prefs.remove("hub_cmd_key");
        return m_prefs.putString("hub_cmd_key", cmdKey) > 0;
    }

    bool loadHubCmdKey(char* outCmdKey, size_t maxLen) override {
        if (!outCmdKey || maxLen == 0) return false;
        outCmdKey[0] = '\0';
        if (!m_initialized || !m_prefs.isKey("hub_cmd_key")) return false;
        String val = m_prefs.getString("hub_cmd_key");
        if (val.length() == 0) return false;
        std::strncpy(outCmdKey, val.c_str(), maxLen - 1);
        outCmdKey[maxLen - 1] = '\0';
        return outCmdKey[0] != '\0';
    }

    bool saveSeatRev(uint32_t seatRev) override {
        if (!m_initialized) return false;
        if (seatRev == 0) return m_prefs.remove("seat_rev");
        return m_prefs.putUInt("seat_rev", seatRev) == sizeof(uint32_t);
    }

    bool loadSeatRev(uint32_t& outSeatRev) override {
        outSeatRev = 0;
        if (!m_initialized || !m_prefs.isKey("seat_rev")) return false;
        outSeatRev = m_prefs.getUInt("seat_rev", 0);
        return true;
    }

    bool factoryReset() override {
        return wipeHouseholdData(false);
    }

    bool wipeHouseholdData(bool keepWifi) override {
        if (!m_initialized) return false;

        // Device MQTT identity is factory/firmware state, not household data.
        char mqttUri[128] = {0};
        char mqttUser[64] = {0};
        char mqttPass[64] = {0};
        bool keepUri = m_prefs.isKey("mqtt_uri");
        const bool keepUser = m_prefs.isKey("mqtt_user");
        const bool keepPass = m_prefs.isKey("mqtt_pass");
        if (keepUri) m_prefs.getString("mqtt_uri", mqttUri, sizeof(mqttUri));
        if (keepUser) m_prefs.getString("mqtt_user", mqttUser, sizeof(mqttUser));
        if (keepPass) m_prefs.getString("mqtt_pass", mqttPass, sizeof(mqttPass));
        // Public playground broker must not survive reset — Pair needs EMQX Cloud.
        if (keepUri && strstr(mqttUri, "broker.emqx.io") != nullptr) {
            keepUri = false;
            mqttUri[0] = '\0';
        }

        const bool outboxCleared = ensureOutbox() && m_outbox.clear();
        if (!outboxCleared) {
            // Fail loud if outbox init/clear failed, but still scrub remaining household NVS.
            if (LittleFS.begin(false, "/littlefs", 4, "spiffs")) {
                if (LittleFS.exists("/qoutbox.bin")) LittleFS.remove("/qoutbox.bin");
                if (LittleFS.exists("/qoutbox.tmp")) LittleFS.remove("/qoutbox.tmp");
            }
        }

        if (keepWifi) {
            static constexpr const char* kHouseholdKeys[] = {
                "hero_prof", "last_rec_id", "qout_epoch", "band_reg",
                "hh_id", "cfg_ver", "owner_cid", "phone_name",
                "owner2_cid", "phone2_name", "hh_gen", "lock_epoch",
                "hh_tz_min", "vcdn", "pair_epoch", "hub_cmd_key",
                "seat_rev", "qout_ring", "last_rec"
            };
            for (const char* key : kHouseholdKeys) {
                if (m_prefs.isKey(key)) m_prefs.remove(key);
            }
            reclaimHouseholdSnapshotKeys();
            return outboxCleared;
        }

        if (!m_prefs.clear()) return false;
        if (keepUri) m_prefs.putString("mqtt_uri", mqttUri);
        if (keepUser) m_prefs.putString("mqtt_user", mqttUser);
        if (keepPass) m_prefs.putString("mqtt_pass", mqttPass);

#if defined(ARDUINO) && !defined(TH_HUB_SIM)
        WiFi.disconnect(true /* wifioff */, true /* eraseAP */);
        esp_wifi_restore();
#endif
        return outboxCleared;
    }

    bool saveString(const char* key, const char* value) {
        if (!m_initialized || !key || !value) return false;
        return m_prefs.putString(key, value) > 0;
    }

    bool loadString(const char* key, char* outValue, size_t maxLen) {
        if (!m_initialized || !key || !outValue || maxLen == 0) return false;
        if (!m_prefs.isKey(key)) return false;
        String val = m_prefs.getString(key);
        std::strncpy(outValue, val.c_str(), maxLen - 1);
        outValue[maxLen - 1] = '\0';
        return true;
    }

private:
    /// Lazy so the SoftAP-lean boot never mounts the data partition.
    bool ensureOutbox() {
        if (!m_initialized) return false;
        if (m_outbox.ready()) return true;
        if (m_outboxInitFailed) return false;
        m_fsMounted = LittleFS.begin(/*formatOnFail=*/true, "/littlefs", 4, "spiffs");
        bool ok = false;
        if (m_fsMounted) {
            ok = m_outbox.begin(&m_fsBackend, app::kQuestOutboxCapacity);
            TH_LOGF("[Outbox] LittleFS outbox ready: %u row(s), cap=%u\n",
                    static_cast<unsigned>(m_outbox.count()),
                    static_cast<unsigned>(m_outbox.capacity()));
        } else {
            m_nvsBackend.bind(&m_prefs);
            ok = m_outbox.begin(&m_nvsBackend, app::kQuestOutboxNvsFallbackCapacity);
            TH_LOGF("[Outbox] WARN: LittleFS mount failed - NVS fallback outbox cap=%u\n",
                    static_cast<unsigned>(m_outbox.capacity()));
        }
        if (!ok) {
            m_outboxInitFailed = true;
            TH_LOGLN("[Outbox] ERROR: outbox init failed (OOM)");
            return false;
        }
        migrateLegacyOutbox();
        return true;
    }

    /// Moves the pre-v2 NVS ring (`qout_ring`, or single `last_rec`) into the outbox file.
    /// Legacy keys are deleted only after the rows are durably stored.
    void migrateLegacyOutbox() {
        const bool hasRing = m_prefs.isKey("qout_ring");
        const bool hasLast = m_prefs.isKey("last_rec");
        if (!hasRing && !hasLast) return;
        domain::CompletedTaskRecord rows[app::kLegacyOutboxRingCap]{};
        size_t n = 0;
        bool ringValid = false;
        if (hasRing) {
            app::LegacyOutboxRing ring{};
            const size_t got = m_prefs.getBytes("qout_ring", &ring, sizeof(ring));
            ringValid = got == sizeof(ring) && ring.count <= app::kLegacyOutboxRingCap;
            n = app::parseLegacyOutboxRing(&ring, got, rows, app::kLegacyOutboxRingCap);
        }
        if (!ringValid && hasLast) {
            domain::CompletedTaskRecord rec{};
            if (m_prefs.getBytes("last_rec", &rec, sizeof(rec)) == sizeof(rec)) {
                rows[0] = rec;
                n = 1;
            }
        }
        const uint32_t lastId = m_prefs.getUInt("last_rec_id", 0);
        if (!m_outbox.importRows(rows, n, lastId)) {
            TH_LOGF("[Outbox] WARN: legacy outbox migration failed - keeping qout_ring (%u rows)\n",
                    static_cast<unsigned>(n));
            return;
        }
        if (hasRing) m_prefs.remove("qout_ring");
        if (hasLast) m_prefs.remove("last_rec");
        TH_LOGF("[Outbox] Migrated legacy NVS outbox: %u row(s), %u unsent now queued\n",
                static_cast<unsigned>(n), static_cast<unsigned>(m_outbox.unsyncedCount()));
    }

    void reclaimHouseholdSnapshotKeys() {
        if (!m_initialized) return;
        char key[8];
        for (size_t i = 0; i < 16; ++i) {
            std::snprintf(key, sizeof(key), "hh_s%u", static_cast<unsigned>(i));
            if (m_prefs.isKey(key)) m_prefs.remove(key);
        }
        if (m_prefs.isKey("hh_sn")) m_prefs.remove("hh_sn");
        if (m_prefs.isKey("hh_sc")) m_prefs.remove("hh_sc");
    }

    bool writeHouseholdSnapshotChunks(const void* data, size_t size) {
        // ESP32 NVS blobs are happiest under ~4KB; chunk large household snapshots.
        static constexpr size_t kChunk = 3500;
        const size_t chunks = (size + kChunk - 1) / kChunk;
        if (chunks > 16) return false;
        if (!m_prefs.putUInt("hh_sn", static_cast<uint32_t>(size))) return false;
        if (!m_prefs.putUChar("hh_sc", static_cast<uint8_t>(chunks))) return false;
        const uint8_t* bytes = static_cast<const uint8_t*>(data);
        char key[8];
        for (size_t i = 0; i < chunks; ++i) {
            std::snprintf(key, sizeof(key), "hh_s%u", static_cast<unsigned>(i));
            const size_t off = i * kChunk;
            const size_t n = (off + kChunk <= size) ? kChunk : (size - off);
            if (m_prefs.putBytes(key, bytes + off, n) != n) return false;
        }
        for (size_t i = chunks; i < 16; ++i) {
            std::snprintf(key, sizeof(key), "hh_s%u", static_cast<unsigned>(i));
            if (m_prefs.isKey(key)) m_prefs.remove(key);
        }
        return true;
    }

    Preferences m_prefs;
    bool m_initialized;
    app::QuestOutbox m_outbox;
    LittleFsOutboxBackend m_fsBackend;
    NvsBlobOutboxBackend m_nvsBackend;
    bool m_fsMounted = false;
    bool m_outboxInitFailed = false;
};

} // namespace tappyheroes::adapters

