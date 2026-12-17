/**
 * @file HfmpWire.h
 * @brief Hero-Forge MQTT Protocol (HFMP) wire helpers (dual-emit + Phase 3 topics).
 *
 * Keeps JSON envelope formatting / field extraction out of TappyHeroesCoordinator
 * so pairing, sync, and OTA share one wire layer. See docs/tech-design/mqtt_protocol_vnext.md.
 */
#pragma once

#include <cstdio>
#include <cstdint>
#include <cstdlib>
#include <cstring>

namespace tappyheroes {
namespace app {
namespace hfmp {

inline constexpr const char* kSchema = "hfmp/1";
inline constexpr size_t kPayloadCap = 640;

/** Preferred PWA → Hub topic (Phase 3). */
inline int formatCmdTopic(char* buf, size_t bufLen, const char* hh, const char* hub) {
    if (!buf || bufLen == 0) return -1;
    return std::snprintf(buf, bufLen, "households/%s/hubs/%s/cmd", hh ? hh : "", hub ? hub : "");
}

/** Preferred Hub → PWA topic (Phase 3). */
inline int formatEvtTopic(char* buf, size_t bufLen, const char* hh, const char* hub) {
    if (!buf || bufLen == 0) return -1;
    return std::snprintf(buf, bufLen, "households/%s/hubs/%s/evt", hh ? hh : "", hub ? hub : "");
}

/** Legacy Hub → PWA alias (tasks/inbound). */
inline int formatLegacyInboundTopic(char* buf, size_t bufLen, const char* hh, const char* hub) {
    if (!buf || bufLen == 0) return -1;
    return std::snprintf(buf, bufLen, "households/%s/hubs/%s/tasks/inbound", hh ? hh : "",
                         hub ? hub : "");
}

inline bool topicEndsWith(const char* topic, const char* suffix) {
    if (!topic || !suffix || !suffix[0]) return false;
    const size_t tLen = std::strlen(topic);
    const size_t sLen = std::strlen(suffix);
    if (sLen > tLen) return false;
    return std::strcmp(topic + (tLen - sLen), suffix) == 0;
}

inline bool topicIsCmd(const char* topic) { return topicEndsWith(topic, "/cmd"); }

/** Extract `/parents/{0|1}/presence` seat index (`0` or `1`). */
inline bool topicIsParentPresence(const char* topic, int& outSeat) {
    outSeat = -1;
    if (!topic) return false;
    if (topicEndsWith(topic, "/parents/0/presence")) {
        outSeat = 0;
        return true;
    }
    if (topicEndsWith(topic, "/parents/1/presence")) {
        outSeat = 1;
        return true;
    }
    return false;
}

/** Extract an unsigned integer JSON field anywhere in the payload. */
inline bool extractUintField(const char* json, const char* key, uint32_t& outVal) {
    outVal = 0;
    if (!json || !key || !key[0]) return false;
    char needle[64];
    std::snprintf(needle, sizeof(needle), "\"%s\"", key);
    const char* found = std::strstr(json, needle);
    if (!found) return false;
    const char* colon = std::strchr(found + std::strlen(needle), ':');
    if (!colon) return false;
    const char* p = colon + 1;
    while (*p == ' ' || *p == '\t') ++p;
    if (*p < '0' || *p > '9') return false;
    outVal = static_cast<uint32_t>(std::strtoul(p, nullptr, 10));
    return true;
}

/** Extract optional `lock_epoch` fencing token (`false` if absent). */
inline bool extractLockEpoch(const char* json, uint32_t& outEpoch) {
    return extractUintField(json, "lock_epoch", outEpoch);
}

/** Prefer legacy request_id, then HFMP id. */
inline bool extractRequestId(const char* json, char* out, size_t outLen,
                             bool (*extractString)(const char*, const char*, char*, size_t)) {
    if (!json || !out || outLen == 0 || !extractString) return false;
    out[0] = '\0';
    if (extractString(json, "request_id", out, outLen) && out[0]) return true;
    return extractString(json, "id", out, outLen) && out[0] != '\0';
}

/** Prefer legacy client_id, then HFMP cid. */
inline bool extractClientId(const char* json, char* out, size_t outLen,
                            bool (*extractString)(const char*, const char*, char*, size_t)) {
    if (!json || !out || outLen == 0 || !extractString) return false;
    out[0] = '\0';
    if (extractString(json, "client_id", out, outLen) && out[0]) return true;
    return extractString(json, "cid", out, outLen) && out[0] != '\0';
}

/**
 * Read config revision: config_version, then HFMP rev, then pwa_config_version.
 * Returns false when none present.
 */
inline bool extractRev(const char* json, uint32_t& outVersion) {
    outVersion = 0;
    if (!json) return false;
    const char* key = std::strstr(json, "\"config_version\"");
    if (!key) key = std::strstr(json, "\"rev\"");
    if (!key) key = std::strstr(json, "\"pwa_config_version\"");
    if (!key) return false;
    const char* colon = std::strchr(key, ':');
    if (!colon) return false;
    outVersion = static_cast<uint32_t>(std::strtoul(colon + 1, nullptr, 10));
    return true;
}

inline bool hasKind(const char* json, const char* kind) {
    if (!json || !kind || !kind[0]) return false;
    char needle[64];
    std::snprintf(needle, sizeof(needle), "\"kind\":\"%s\"", kind);
    return std::strstr(json, needle) != nullptr;
}

inline void pairingModeKind(const char* action, const char*& modeOut, const char*& kindOut) {
    modeOut = "pair";
    kindOut = "claim_ack";
    if (!action) return;
    if (std::strstr(action, "RELEASE")) {
        kindOut = "release_ack";
    } else if (std::strstr(action, "FIRMWARE") || std::strstr(action, "OTA")) {
        modeOut = "ota";
        kindOut = "ota_ack";
    } else if (std::strstr(action, "FACTORY")) {
        kindOut = "factory_reset";
    }
}

#ifndef TH_FIRMWARE_VERSION
#define TH_FIRMWARE_VERSION "V000.000.001"
#endif

/** Dual-emit desired_ack (legacy action + HFMP header + fencing lock_epoch). */
inline int formatDesiredAckWithEpoch(char* buf, size_t bufLen, const char* legacyAction,
                                     const char* requestId, const char* hubId, const char* hhId,
                                     uint32_t epoch, uint32_t appliedRev, uint32_t appliedLockEpoch,
                                     bool ok, const char* reason) {
    if (!buf || bufLen == 0 || !legacyAction || !requestId) return -1;
    const char* hub = hubId ? hubId : "";
    const char* hh = hhId ? hhId : "";
    if (ok) {
        return std::snprintf(
            buf, bufLen,
            "{\"schema\":\"%s\",\"v\":1,\"mode\":\"sync\",\"kind\":\"desired_ack\","
            "\"id\":\"ack_%s\",\"corr\":\"%s\",\"action\":\"%s\",\"request_id\":\"%s\","
            "\"hub_id\":\"%s\",\"household_id\":\"%s\",\"hh\":\"%s\",\"hub\":\"%s\","
            "\"firmware_version\":\"%s\","
            "\"timestamp\":%u,\"ts\":%u,\"ok\":true,"
            "\"applied_config_version\":%u,\"rev\":%u,\"applied_lock_epoch\":%u}",
            kSchema, requestId, requestId, legacyAction, requestId, hub, hh, hh, hub,
            TH_FIRMWARE_VERSION, epoch, epoch,
            appliedRev, appliedRev, static_cast<unsigned>(appliedLockEpoch));
    }
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"sync\",\"kind\":\"desired_ack\","
        "\"id\":\"ack_%s\",\"corr\":\"%s\",\"action\":\"%s\",\"request_id\":\"%s\","
        "\"hub_id\":\"%s\",\"household_id\":\"%s\",\"hh\":\"%s\",\"hub\":\"%s\","
        "\"firmware_version\":\"%s\","
        "\"timestamp\":%u,\"ts\":%u,\"ok\":false,"
        "\"reason\":\"%s\",\"applied_config_version\":%u,\"rev\":%u,\"applied_lock_epoch\":%u}",
        kSchema, requestId, requestId, legacyAction, requestId, hub, hh, hh, hub,
        TH_FIRMWARE_VERSION, epoch, epoch,
        reason && reason[0] ? reason : "rejected", appliedRev, appliedRev,
        static_cast<unsigned>(appliedLockEpoch));
}

inline int formatDesiredAck(char* buf, size_t bufLen, const char* legacyAction,
                            const char* requestId, const char* hubId, const char* hhId,
                            uint32_t epoch, uint32_t appliedRev, bool ok, const char* reason) {
    return formatDesiredAckWithEpoch(buf, bufLen, legacyAction, requestId, hubId, hhId, epoch,
                                     appliedRev, 0, ok, reason);
}

/** Dual-emit invite_ack for arm_coparent_invite / register_coparent. */
inline int formatInviteAck(char* buf, size_t bufLen, const char* legacyAction,
                           const char* requestId, const char* hubId, const char* hhId,
                           uint32_t epoch, bool ok, const char* reason, uint32_t hhGen) {
    if (!buf || bufLen == 0 || !legacyAction) return -1;
    const char* rid = requestId && requestId[0] ? requestId : "";
    const char* hub = hubId ? hubId : "";
    const char* hh = hhId ? hhId : "";
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"pair\",\"kind\":\"invite_ack\","
        "\"id\":\"ack_%s\",\"corr\":\"%s\",\"action\":\"%s\",\"request_id\":\"%s\","
        "\"hub_id\":\"%s\",\"household_id\":\"%s\",\"hh\":\"%s\",\"hub\":\"%s\","
        "\"timestamp\":%u,\"ts\":%u,\"ok\":%s,\"reason\":\"%s\",\"household_gen\":%u}",
        kSchema, rid, rid, legacyAction, rid, hub, hh, hh, hub, epoch, epoch,
        ok ? "true" : "false", reason && reason[0] ? reason : (ok ? "ok" : "error"),
        static_cast<unsigned>(hhGen));
}

/** Dual-emit pairing / OTA ACK. */
inline int formatPairingAck(char* buf, size_t bufLen, const char* legacyAction,
                            const char* requestId, const char* hubId, const char* hhId,
                            uint32_t epoch, bool ok, const char* reason) {
    if (!buf || bufLen == 0 || !legacyAction) return -1;
    const char* mode = "pair";
    const char* kind = "claim_ack";
    pairingModeKind(legacyAction, mode, kind);
    const char* rid = requestId && requestId[0] ? requestId : "";
    const char* hub = hubId ? hubId : "";
    const char* hh = hhId ? hhId : "";
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"%s\",\"kind\":\"%s\","
        "\"id\":\"ack_%s\",\"corr\":\"%s\",\"action\":\"%s\",\"request_id\":\"%s\","
        "\"hub_id\":\"%s\",\"household_id\":\"%s\",\"hh\":\"%s\",\"hub\":\"%s\","
        "\"firmware_version\":\"%s\","
        "\"timestamp\":%u,\"ts\":%u,\"ok\":%s,\"reason\":\"%s\"}",
        kSchema, mode, kind, rid, rid, legacyAction, rid, hub, hh, hh, hub,
        TH_FIRMWARE_VERSION, epoch, epoch,
        ok ? "true" : "false", reason && reason[0] ? reason : (ok ? "ok" : "error"));
}

/** Dual-emit real-time OTA progress event. */
inline int formatOtaProgress(char* buf, size_t bufLen, const char* requestId,
                             const char* hubId, const char* hhId, uint32_t epoch,
                             uint8_t percent, const char* status, const char* stage) {
    if (!buf || bufLen == 0) return -1;
    const char* rid = requestId && requestId[0] ? requestId : "";
    const char* hub = hubId ? hubId : "";
    const char* hh = hhId ? hhId : "";
    const char* st = status ? status : "";
    const char* sg = stage ? stage : "downloading";
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"ota\",\"kind\":\"ota_progress\","
        "\"id\":\"ota_prog_%u\",\"corr\":\"%s\",\"action\":\"OTA_PROGRESS\",\"request_id\":\"%s\","
        "\"hub_id\":\"%s\",\"household_id\":\"%s\",\"hh\":\"%s\",\"hub\":\"%s\","
        "\"firmware_version\":\"%s\","
        "\"percent\":%u,\"status\":\"%s\",\"stage\":\"%s\","
        "\"timestamp\":%u,\"ts\":%u}",
        kSchema, static_cast<unsigned>(percent), rid, rid, hub, hh, hh, hub,
        TH_FIRMWARE_VERSION, percent, st, sg, epoch, epoch);
}

/** Outcome event id buffer: "evt-qout-" + hub(31) + "-" + 8 hex + "-" + 10 digits + NUL. */
inline constexpr size_t kOutcomeEventIdCap = 72;

/**
 * Globally unique, republish-stable outcome id: `evt-qout-<hub_id>-<epoch8hex>-<record_id>`.
 * Records queued by pre-epoch firmware (recordId <= legacyIdCeiling) keep `evt-qout-<record_id>`.
 */
inline int formatOutcomeEventId(char* buf, size_t bufLen, const char* hubId, uint32_t eventEpoch,
                                uint32_t recordId, uint32_t legacyIdCeiling = 0) {
    if (!buf || bufLen == 0) return -1;
    if (recordId != 0 && recordId <= legacyIdCeiling) {
        return std::snprintf(buf, bufLen, "evt-qout-%u", static_cast<unsigned>(recordId));
    }
    return std::snprintf(buf, bufLen, "evt-qout-%s-%08x-%u", hubId ? hubId : "",
                         static_cast<unsigned>(eventEpoch), static_cast<unsigned>(recordId));
}

/** Dual-emit quest outcome with an explicit event id (same value in `id` and `event_id`). */
inline int formatOutcomeWithEventId(char* buf, size_t bufLen, uint32_t recordId,
                                    const char* eventId, const char* hubId, const char* childId,
                                    const char* taskId, const char* nfcUid, uint32_t epoch,
                                    uint32_t pointsAwarded, uint32_t pointsAfter,
                                    const char* outcome, const char* status, bool antiCheatPassed) {
    if (!buf || bufLen == 0 || !eventId || !eventId[0]) return -1;
    const char* hub = hubId ? hubId : "";
    const char* child = childId && childId[0] ? childId : "unassigned-child";
    const char* task = taskId ? taskId : "unknown";
    const char* nfc = nfcUid && nfcUid[0] ? nfcUid : "NONE";
    const char* outc = outcome && outcome[0] ? outcome : "unknown";
    const char* st = status ? status : "COMPLETED";
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"normal\",\"kind\":\"outcome\","
        "\"id\":\"%s\",\"hub\":\"%s\",\"hh\":\"\","
        "\"event_id\":\"%s\",\"record_id\":%u,\"hub_id\":\"%s\",\"child_id\":\"%s\","
        "\"task_id\":\"%s\",\"nfc_uid\":\"%s\",\"timestamp\":%u,\"ts\":%u,\"points_awarded\":%u,"
        "\"current_points_after\":%u,\"outcome\":\"%s\",\"status\":\"%s\",\"anti_cheat_passed\":%s}",
        kSchema, eventId, hub, eventId, static_cast<unsigned>(recordId), hub, child, task, nfc,
        epoch, epoch, static_cast<unsigned>(pointsAwarded), static_cast<unsigned>(pointsAfter),
        outc, st, antiCheatPassed ? "true" : "false");
}

/** Dual-emit quest outcome (legacy flat fields + HFMP kind). */
inline int formatOutcome(char* buf, size_t bufLen, uint32_t recordId, const char* hubId,
                         const char* childId, const char* taskId, const char* nfcUid,
                         uint32_t epoch, uint32_t pointsAwarded, uint32_t pointsAfter,
                         const char* outcome, const char* status, bool antiCheatPassed) {
    if (!buf || bufLen == 0) return -1;
    const char* hub = hubId ? hubId : "";
    const char* child = childId && childId[0] ? childId : "unassigned-child";
    const char* task = taskId ? taskId : "unknown";
    const char* nfc = nfcUid && nfcUid[0] ? nfcUid : "NONE";
    const char* outc = outcome && outcome[0] ? outcome : "unknown";
    const char* st = status ? status : "COMPLETED";
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"normal\",\"kind\":\"outcome\","
        "\"id\":\"evt-qout-%u\",\"hub\":\"%s\",\"hh\":\"\","
        "\"event_id\":\"evt-qout-%u\",\"record_id\":%u,\"hub_id\":\"%s\",\"child_id\":\"%s\","
        "\"task_id\":\"%s\",\"nfc_uid\":\"%s\",\"timestamp\":%u,\"ts\":%u,\"points_awarded\":%u,"
        "\"current_points_after\":%u,\"outcome\":\"%s\",\"status\":\"%s\",\"anti_cheat_passed\":%s}",
        kSchema, static_cast<unsigned>(recordId), hub, static_cast<unsigned>(recordId),
        static_cast<unsigned>(recordId), hub, child, task, nfc, epoch, epoch,
        static_cast<unsigned>(pointsAwarded), static_cast<unsigned>(pointsAfter), outc, st,
        antiCheatPassed ? "true" : "false");
}

/** Dual-emit SYNC_REQUEST / want_desired. */
inline int formatWantDesired(char* buf, size_t bufLen, const char* hubId, const char* hhId,
                             uint32_t epoch, uint32_t appliedRev, bool needsSnapshot) {
    if (!buf || bufLen == 0) return -1;
    const char* hub = hubId ? hubId : "";
    const char* hh = hhId ? hhId : "";
    return std::snprintf(
        buf, bufLen,
        "{\"schema\":\"%s\",\"v\":1,\"mode\":\"sync\",\"kind\":\"want_desired\","
        "\"action\":\"SYNC_REQUEST\",\"hub_id\":\"%s\",\"household_id\":\"%s\","
        "\"hub\":\"%s\",\"hh\":\"%s\",\"firmware_version\":\"%s\",\"timestamp\":%u,\"ts\":%u,"
        "\"applied_config_version\":%u,\"rev\":%u,\"needs_snapshot\":%s}",
        kSchema, hub, hh, hub, hh, TH_FIRMWARE_VERSION, epoch, epoch, appliedRev, appliedRev,
        needsSnapshot ? "true" : "false");
}

} // namespace hfmp
} // namespace app
} // namespace tappyheroes
