// =============================================================================
// Tappy Heroes — Pairing & Command Cryptographic Primitives (v2)
// Header-only, zero heap allocation, mirrors householdCoordinatorCore.mjs &
// app/src/domain/entities/PairingCrypto.ts byte-for-byte.
// =============================================================================
#pragma once

#include "domain/Sha256.h"

#include <cctype>
#include <cstddef>
#include <cstdint>
#include <cstring>

#if defined(ESP_PLATFORM)
#include <esp_random.h>
#else
#include <chrono>
#include <random>
#endif

namespace tappyheroes::app {

struct PairingCrypto {
    static bool constTimeEqual(const char* a, const char* b) {
        if (!a || !b) return false;
        const size_t la = std::strlen(a);
        const size_t lb = std::strlen(b);
        if (la == 0 || la != lb) return false;
        uint8_t diff = 0;
        for (size_t i = 0; i < la; ++i) {
            diff |= static_cast<uint8_t>(a[i]) ^ static_cast<uint8_t>(b[i]);
        }
        return diff == 0;
    }

    static void hmacSha256(const uint8_t* key, size_t keyLen,
                           const uint8_t* msg, size_t msgLen,
                           uint8_t outDigest[32]) {
        uint8_t keyBlock[64] = {0};
        if (key && keyLen > 64) {
            domain::Sha256 ks;
            ks.update(key, keyLen);
            ks.final(keyBlock);
        } else if (key && keyLen > 0) {
            std::memcpy(keyBlock, key, keyLen);
        }

        uint8_t ipad[64];
        uint8_t opad[64];
        for (size_t i = 0; i < 64; ++i) {
            ipad[i] = static_cast<uint8_t>(keyBlock[i] ^ 0x36U);
            opad[i] = static_cast<uint8_t>(keyBlock[i] ^ 0x5cU);
        }

        uint8_t innerDigest[32];
        domain::Sha256 inner;
        inner.update(ipad, sizeof(ipad));
        if (msg && msgLen > 0) inner.update(msg, msgLen);
        inner.final(innerDigest);

        domain::Sha256 outer;
        outer.update(opad, sizeof(opad));
        outer.update(innerDigest, sizeof(innerDigest));
        outer.final(outDigest);
    }

    static void hmacSha256Hex(const char* keyStr, size_t keyLen,
                              const char* msgStr, size_t msgLen,
                              char outHex[65]) {
        uint8_t digest[32];
        hmacSha256(reinterpret_cast<const uint8_t*>(keyStr ? keyStr : ""), keyLen,
                   reinterpret_cast<const uint8_t*>(msgStr ? msgStr : ""), msgLen,
                   digest);
        domain::Sha256::hexOf(digest, outHex);
    }

    static void hmacSha256Hex(const char* keyStr, const char* msgStr, char outHex[65]) {
        const size_t kLen = keyStr ? std::strlen(keyStr) : 0;
        const size_t mLen = msgStr ? std::strlen(msgStr) : 0;
        hmacSha256Hex(keyStr, kLen, msgStr, mLen, outHex);
    }

    static void fillRandomBytes(uint8_t* out, size_t len) {
        if (!out || len == 0) return;
#if defined(ESP_PLATFORM)
        esp_fill_random(out, len);
#else
        static uint64_t s_counter = 0;
        ++s_counter;
        std::random_device rd;
        uint64_t seed =
            (static_cast<uint64_t>(rd()) << 32) ^
            static_cast<uint64_t>(rd()) ^
            static_cast<uint64_t>(
                std::chrono::steady_clock::now().time_since_epoch().count()) ^
            (s_counter * 0x9e3779b97f4a7c15ULL);
        for (size_t i = 0; i < len; ++i) {
            seed += 0x9e3779b97f4a7c15ULL;
            uint64_t z = seed;
            z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ULL;
            z = (z ^ (z >> 27)) * 0x94d049bb133111ebULL;
            z = z ^ (z >> 31);
            out[i] = static_cast<uint8_t>(z & 0xffU);
        }
#endif
    }

    static bool generateRandomHex(size_t byteLen, char* outHex, size_t outCap) {
        if (!outHex || outCap < byteLen * 2 + 1) return false;
        static constexpr char kHex[] = "0123456789abcdef";
        uint8_t buf[64];
        size_t pos = 0;
        while (pos < byteLen) {
            const size_t chunk = (byteLen - pos) > sizeof(buf) ? sizeof(buf) : (byteLen - pos);
            fillRandomBytes(buf, chunk);
            for (size_t i = 0; i < chunk; ++i) {
                outHex[pos * 2 + i * 2] = kHex[(buf[i] >> 4) & 0x0f];
                outHex[pos * 2 + i * 2 + 1] = kHex[buf[i] & 0x0f];
            }
            pos += chunk;
        }
        outHex[byteLen * 2] = '\0';
        return true;
    }

    /// Generates `ep_<32hex>` (requires outCap >= 36).
    static bool generatePairEpoch(char* outEpoch, size_t outCap) {
        if (!outEpoch || outCap < 36) return false;
        outEpoch[0] = 'e';
        outEpoch[1] = 'p';
        outEpoch[2] = '_';
        return generateRandomHex(16, outEpoch + 3, outCap - 3);
    }

    static void deriveHubCmdKey(const char* pairSecret, const char* hubId,
                                const char* pairEpoch, char outHex[65]) {
        char sec[128], hub[48], ep[64];
        trimLower(pairSecret, sec, sizeof(sec));
        trimUpper(hubId, hub, sizeof(hub));
        trimExact(pairEpoch, ep, sizeof(ep));
        char msg[192];
        const size_t msgLen = buildMsg3("hf-cmd:", hub, ":", ep, msg, sizeof(msg));
        hmacSha256Hex(sec, std::strlen(sec), msg, msgLen, outHex);
    }

    static void computeClaimProof(const char* pairSecret, const char* hubId,
                                  const char* pairEpoch, const char* clientId,
                                  char outHex[65]) {
        char sec[128], hub[48], ep[64], cid[80];
        trimLower(pairSecret, sec, sizeof(sec));
        trimUpper(hubId, hub, sizeof(hub));
        trimExact(pairEpoch, ep, sizeof(ep));
        trimExact(clientId, cid, sizeof(cid));
        char msg[256];
        const size_t msgLen = buildMsg4("hf-claim:", hub, ":", ep, ":", cid, msg, sizeof(msg));
        hmacSha256Hex(sec, std::strlen(sec), msg, msgLen, outHex);
    }

    static void deriveClaimVerifier(const char* hubCmdKey, char outHex[65]) {
        char key[128];
        trimLower(hubCmdKey, key, sizeof(key));
        char msg[160];
        std::strncpy(msg, "verify:", sizeof(msg) - 1);
        msg[sizeof(msg) - 1] = '\0';
        const size_t prefixLen = std::strlen(msg);
        const size_t keyLen = std::strlen(key);
        const size_t copyLen = keyLen < (sizeof(msg) - 1 - prefixLen) ? keyLen : (sizeof(msg) - 1 - prefixLen);
        if (copyLen > 0) std::memcpy(msg + prefixLen, key, copyLen);
        const size_t total = prefixLen + copyLen;
        msg[total] = '\0';
        domain::Sha256::hashHex(reinterpret_cast<const uint8_t*>(msg), total, outHex);
    }

    static void computeSeatHash(const char* parentId, char outHex[17]) {
        char pid[80];
        trimExact(parentId, pid, sizeof(pid));
        char full[65];
        domain::Sha256::hashHex(reinterpret_cast<const uint8_t*>(pid), std::strlen(pid), full);
        std::memcpy(outHex, full, 16);
        outHex[16] = '\0';
    }

    static void computeHubAttestation(const char* hubCmdKey, const char* hubId,
                                      const char* pairEpoch, const char* clientId,
                                      const char* requestId, char outHex[33]) {
        char key[128], hub[48], ep[64], cid[80], rid[80];
        trimLower(hubCmdKey, key, sizeof(key));
        trimUpper(hubId, hub, sizeof(hub));
        trimExact(pairEpoch, ep, sizeof(ep));
        trimExact(clientId, cid, sizeof(cid));
        trimExact(requestId, rid, sizeof(rid));
        char msg[320];
        const size_t msgLen =
            buildMsg5("hf-ack:", hub, ":", ep, ":", cid, ":", rid, msg, sizeof(msg));
        char full[65];
        hmacSha256Hex(key, std::strlen(key), msg, msgLen, full);
        std::memcpy(outHex, full, 32);
        outHex[32] = '\0';
    }

    static void computeCommandSig(const char* hubCmdKey, const char* hubId,
                                  const char* pairEpoch, const char* action,
                                  const char* requestId, const char* clientId,
                                  char outHex[33]) {
        char key[128], hub[48], ep[64], act[48], rid[80], cid[80];
        trimLower(hubCmdKey, key, sizeof(key));
        trimUpper(hubId, hub, sizeof(hub));
        trimExact(pairEpoch, ep, sizeof(ep));
        trimUpper(action, act, sizeof(act));
        trimExact(requestId, rid, sizeof(rid));
        trimExact(clientId, cid, sizeof(cid));
        char msg[360];
        size_t pos = 0;
        appendStr(msg, sizeof(msg), pos, "hf-sig:");
        appendStr(msg, sizeof(msg), pos, hub);
        appendStr(msg, sizeof(msg), pos, ":");
        appendStr(msg, sizeof(msg), pos, ep);
        appendStr(msg, sizeof(msg), pos, ":");
        appendStr(msg, sizeof(msg), pos, act);
        appendStr(msg, sizeof(msg), pos, ":");
        appendStr(msg, sizeof(msg), pos, rid);
        appendStr(msg, sizeof(msg), pos, ":");
        appendStr(msg, sizeof(msg), pos, cid);
        char full[65];
        hmacSha256Hex(key, std::strlen(key), msg, pos, full);
        std::memcpy(outHex, full, 32);
        outHex[32] = '\0';
    }

    static void computeRevocationSig(const char* hubCmdKey, const char* hubId,
                                     const char* revokedPairEpoch, char outHex[33]) {
        char key[128], hub[48], ep[64];
        trimLower(hubCmdKey, key, sizeof(key));
        trimUpper(hubId, hub, sizeof(hub));
        trimExact(revokedPairEpoch, ep, sizeof(ep));
        char msg[192];
        const size_t msgLen = buildMsg3("hf-revoke:", hub, ":", ep, msg, sizeof(msg));
        char full[65];
        hmacSha256Hex(key, std::strlen(key), msg, msgLen, full);
        std::memcpy(outHex, full, 32);
        outHex[32] = '\0';
    }

private:
    static bool isWs(char c) {
        return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\v' || c == '\f';
    }

    static void trimBounds(const char* in, size_t& start, size_t& end) {
        start = 0;
        end = 0;
        if (!in) return;
        end = std::strlen(in);
        while (start < end && isWs(in[start])) ++start;
        while (end > start && isWs(in[end - 1])) --end;
    }

    static void trimExact(const char* in, char* out, size_t cap) {
        if (!out || cap == 0) return;
        size_t s = 0, e = 0;
        trimBounds(in, s, e);
        size_t n = e - s;
        if (n >= cap) n = cap - 1;
        if (n > 0) std::memcpy(out, in + s, n);
        out[n] = '\0';
    }

    static void trimLower(const char* in, char* out, size_t cap) {
        if (!out || cap == 0) return;
        size_t s = 0, e = 0;
        trimBounds(in, s, e);
        size_t n = e - s;
        if (n >= cap) n = cap - 1;
        for (size_t i = 0; i < n; ++i) {
            out[i] = static_cast<char>(std::tolower(static_cast<unsigned char>(in[s + i])));
        }
        out[n] = '\0';
    }

    static void trimUpper(const char* in, char* out, size_t cap) {
        if (!out || cap == 0) return;
        size_t s = 0, e = 0;
        trimBounds(in, s, e);
        size_t n = e - s;
        if (n >= cap) n = cap - 1;
        for (size_t i = 0; i < n; ++i) {
            out[i] = static_cast<char>(std::toupper(static_cast<unsigned char>(in[s + i])));
        }
        out[n] = '\0';
    }

    static void appendStr(char* dst, size_t cap, size_t& pos, const char* s) {
        if (!dst || !s || pos + 1 >= cap) return;
        while (*s && pos + 1 < cap) {
            dst[pos++] = *s++;
        }
        dst[pos] = '\0';
    }

    static size_t buildMsg3(const char* p0, const char* p1, const char* p2,
                            const char* p3, char* dst, size_t cap) {
        size_t pos = 0;
        dst[0] = '\0';
        appendStr(dst, cap, pos, p0);
        appendStr(dst, cap, pos, p1);
        appendStr(dst, cap, pos, p2);
        appendStr(dst, cap, pos, p3);
        return pos;
    }

    static size_t buildMsg4(const char* p0, const char* p1, const char* p2,
                            const char* p3, const char* p4, const char* p5,
                            char* dst, size_t cap) {
        size_t pos = 0;
        dst[0] = '\0';
        appendStr(dst, cap, pos, p0);
        appendStr(dst, cap, pos, p1);
        appendStr(dst, cap, pos, p2);
        appendStr(dst, cap, pos, p3);
        appendStr(dst, cap, pos, p4);
        appendStr(dst, cap, pos, p5);
        return pos;
    }

    static size_t buildMsg5(const char* p0, const char* p1, const char* p2,
                            const char* p3, const char* p4, const char* p5,
                            const char* p6, const char* p7,
                            char* dst, size_t cap) {
        size_t pos = 0;
        dst[0] = '\0';
        appendStr(dst, cap, pos, p0);
        appendStr(dst, cap, pos, p1);
        appendStr(dst, cap, pos, p2);
        appendStr(dst, cap, pos, p3);
        appendStr(dst, cap, pos, p4);
        appendStr(dst, cap, pos, p5);
        appendStr(dst, cap, pos, p6);
        appendStr(dst, cap, pos, p7);
        return pos;
    }
};

} // namespace tappyheroes::app
