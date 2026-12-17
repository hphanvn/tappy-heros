// =============================================================================
// Tappy Heroes — HAL Port: IStorageService
// Abstract interface for non-volatile storage (NVS, LittleFS, Secure Element)
// =============================================================================
#pragma once

#include "domain/HeroEntities.h"
#include <cstddef>
#include <cstdint>
#include <cstdlib>

namespace tappyheroes::hal {

class IStorageService {
public:
    virtual ~IStorageService() = default;

    /// Mounts/initializes non-volatile storage partition
    virtual bool initialize() = 0;

    /// Saves the current active hero profile
    virtual bool saveHeroProfile(const domain::HeroProfile& profile) = 0;

    /// Loads the stored hero profile (returns false if none found)
    virtual bool loadHeroProfile(domain::HeroProfile& outProfile) = 0;

    /// Appends a new completed task audit record
    virtual bool appendTaskRecord(const domain::CompletedTaskRecord& record) = 0;

    /// Retrieves un-synced audit records for cloud upload
    virtual size_t getUnsyncedRecords(domain::CompletedTaskRecord* outArray, size_t maxCount) = 0;

    /// Marks records up to recordId as successfully synced
    virtual bool markRecordsSynced(uint32_t upToRecordId) = 0;

    /// Marks a single audit/outcome record synced (preferred for quest UUID outbox).
    virtual bool markRecordSyncedById(uint32_t recordId) {
        return markRecordsSynced(recordId);
    }

    /// Highest record id ever appended (0 if none) — used to resume id allocation after reboot.
    virtual uint32_t getLastRecordId() { return 0; }

    /// Saves binary Quest Band registry data
    virtual bool saveBandRegistry(const void* data, size_t size) = 0;

    /// Loads binary Quest Band registry data
    virtual bool loadBandRegistry(void* outData, size_t maxSize, size_t& outReadSize) = 0;

    /// Saves household tenant ID and optional MQTT broker URI
    virtual bool saveHouseholdConfig(const char* householdId, const char* brokerUri) = 0;

    /// Loads household tenant ID and optional MQTT broker URI
    virtual bool loadHouseholdConfig(char* outHouseholdId, size_t maxHhLen, char* outBrokerUri, size_t maxUriLen) = 0;

    /// Persists the last successfully applied desired config_version from the PWA.
    virtual bool saveConfigVersion(uint32_t version) = 0;

    /// Loads applied config_version (false if never stored).
    virtual bool loadConfigVersion(uint32_t& outVersion) = 0;

    /// Persists last applied household children/quests snapshot (survives reboot).
    /// Large payloads may be chunked by the adapter; size is the full logical blob.
    virtual bool saveHouseholdSnapshot(const void* data, size_t size) {
        (void)data;
        (void)size;
        return false;
    }

    /// Loads household snapshot into outData. outReadSize is the full logical blob size.
    virtual bool loadHouseholdSnapshot(void* outData, size_t maxSize, size_t& outReadSize) {
        outReadSize = 0;
        (void)outData;
        (void)maxSize;
        return false;
    }

    /// Persists the exclusive paired PWA device id (empty string clears).
    virtual bool saveOwnerClientId(const char* clientId) = 0;

    /// Loads paired PWA device id (false if none / empty).
    virtual bool loadOwnerClientId(char* outClientId, size_t maxLen) = 0;

    /// Persists friendly name of the paired phone (empty string clears).
    virtual bool savePairedPhoneName(const char* phoneName) {
        (void)phoneName;
        return true;
    }

    /// Loads friendly name of the paired phone (false if none / empty).
    virtual bool loadPairedPhoneName(char* outPhoneName, size_t maxLen) {
        if (outPhoneName && maxLen > 0) outPhoneName[0] = '\0';
        return false;
    }

    /// Persists Seat 1 co-parent PWA device id (empty string clears).
    virtual bool saveCoParentClientId(const char* clientId) {
        (void)clientId;
        return true;
    }

    /// Loads Seat 1 co-parent PWA device id (false if none / empty).
    virtual bool loadCoParentClientId(char* outClientId, size_t maxLen) {
        if (outClientId && maxLen > 0) outClientId[0] = '\0';
        return false;
    }

    /// Persists friendly name of the Seat 1 co-parent phone (empty string clears).
    virtual bool saveCoParentPhoneName(const char* phoneName) {
        (void)phoneName;
        return true;
    }

    /// Loads friendly name of the Seat 1 co-parent phone (false if none / empty).
    virtual bool loadCoParentPhoneName(char* outPhoneName, size_t maxLen) {
        if (outPhoneName && maxLen > 0) outPhoneName[0] = '\0';
        return false;
    }

    /// Persists monotonic household generation counter (bumped on full unpair/forget).
    virtual bool saveHouseholdGeneration(uint32_t gen) {
        (void)gen;
        return true;
    }

    /// Loads household generation counter (false if unset).
    virtual bool loadHouseholdGeneration(uint32_t& outGen) {
        outGen = 1;
        return false;
    }

    /// Persists highest applied edit-lock fencing epoch (0 = legacy / unfenced).
    virtual bool saveAppliedLockEpoch(uint32_t epoch) {
        (void)epoch;
        return true;
    }

    /// Loads highest applied edit-lock fencing epoch (false if unset).
    virtual bool loadAppliedLockEpoch(uint32_t& outEpoch) {
        outEpoch = 0;
        return false;
    }

    /// Persists paired phone timezone offset in minutes (UTC -> local) across reboots.
    virtual bool saveHouseholdTzOffsetMinutes(int16_t tzMinutes) {
        (void)tzMinutes;
        return false;
    }

    /// Loads paired phone timezone offset in minutes (false if none persisted).
    virtual bool loadHouseholdTzOffsetMinutes(int16_t& outTzMinutes) {
        outTzMinutes = 0;
        return false;
    }

    /// Clears persisted paired phone timezone offset.
    virtual void clearHouseholdTzOffsetMinutes() {}

    /// Persists voice-note CDN URL cache (noteId → https URL slots). Survives reboot
    /// so activateQuest / dashboard tap can play without a fresh audio/prompt.
    virtual bool saveVoiceCdnCache(const void* data, size_t size) {
        (void)data;
        (void)size;
        return false;
    }

    /// Loads voice CDN cache blob. outReadSize is bytes copied.
    virtual bool loadVoiceCdnCache(void* outData, size_t maxSize, size_t& outReadSize) {
        outReadSize = 0;
        (void)outData;
        (void)maxSize;
        return false;
    }

    /// Clears Wi-Fi and household/user data. MQTT broker URI and auth are preserved.
    virtual bool factoryReset() = 0;

    /// Persists the active cryptographic pairing epoch (`ep_<32hex>`).
    virtual bool savePairEpoch(const char* pairEpoch) {
        (void)pairEpoch;
        return false;
    }
    virtual bool loadPairEpoch(char* outEpoch, size_t maxLen) {
        if (outEpoch && maxLen > 0) outEpoch[0] = '\0';
        return false;
    }

    /// Persists derived 64-hex `hub_cmd_key` used for v2 HMAC command signatures.
    virtual bool saveHubCmdKey(const char* cmdKey) {
        (void)cmdKey;
        return false;
    }
    virtual bool loadHubCmdKey(char* outCmdKey, size_t maxLen) {
        if (outCmdKey && maxLen > 0) outCmdKey[0] = '\0';
        return false;
    }

    /// Persists monotonic seat roster revision synced with HouseholdCoordinatorDO.
    virtual bool saveSeatRev(uint32_t seatRev) {
        (void)seatRev;
        return false;
    }
    virtual bool loadSeatRev(uint32_t& outSeatRev) {
        outSeatRev = 0;
        return false;
    }

    /// Wipes all household, pairing, snapshot, and outbox data.
    /// When `keepWifi` is true (unpair / zero-leak reclaim), Wi-Fi STA credentials survive.
    /// When `keepWifi` is false (Factory Reset), Wi-Fi credentials are also erased.
    virtual bool wipeHouseholdData(bool keepWifi) {
        (void)keepWifi;
        return factoryReset();
    }

    /// Un-synced records with recordId > afterRecordId (oldest first) — handshake paging.
    virtual size_t getUnsyncedRecordsAfter(uint32_t afterRecordId,
                                           domain::CompletedTaskRecord* outArray,
                                           size_t maxCount) {
        if (!outArray || maxCount == 0) return 0;
        static constexpr size_t kScan = 64;
        auto* scan = static_cast<domain::CompletedTaskRecord*>(
            std::malloc(kScan * sizeof(domain::CompletedTaskRecord)));
        if (!scan) return 0;
        const size_t got = getUnsyncedRecords(scan, kScan);
        size_t n = 0;
        for (size_t i = 0; i < got && n < maxCount; ++i) {
            if (scan[i].recordId > afterRecordId) outArray[n++] = scan[i];
        }
        std::free(scan);
        return n;
    }

    /// True when the outbox is full of un-acked rows and refused the last append.
    virtual bool isOutboxBacklogFull() { return false; }

    /// Persisted random event-id epoch (8 hex chars on the wire). False when absent.
    virtual bool loadOutboxEpoch(uint32_t& outEpoch) {
        outEpoch = 0;
        return false;
    }

    virtual bool saveOutboxEpoch(uint32_t epoch) {
        (void)epoch;
        return false;
    }

    /// Records with recordId <= this were queued by firmware that published `evt-qout-<id>`;
    /// they keep that event_id so an in-flight outcome is not re-ingested after upgrade.
    virtual uint32_t getLegacyEventIdCeiling() { return 0; }
};

} // namespace tappyheroes::hal

