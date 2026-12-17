// =============================================================================
// Compact SHA-256 (public-domain style) for Evolution asset verify on hub.
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>

namespace tappyheroes::domain {

struct Sha256 {
    uint32_t state[8]{};
    uint64_t bitLen = 0;
    uint8_t buffer[64]{};
    size_t bufferLen = 0;

    Sha256() { reset(); }

    void reset() {
        state[0] = 0x6a09e667u;
        state[1] = 0xbb67ae85u;
        state[2] = 0x3c6ef372u;
        state[3] = 0xa54ff53au;
        state[4] = 0x510e527fu;
        state[5] = 0x9b05688cu;
        state[6] = 0x1f83d9abu;
        state[7] = 0x5be0cd19u;
        bitLen = 0;
        bufferLen = 0;
    }

    void update(const uint8_t* data, size_t len) {
        for (size_t i = 0; i < len; ++i) {
            buffer[bufferLen++] = data[i];
            if (bufferLen == 64) {
                transform(buffer);
                bitLen += 512;
                bufferLen = 0;
            }
        }
    }

    void final(uint8_t out[32]) {
        bitLen += static_cast<uint64_t>(bufferLen) * 8u;
        buffer[bufferLen++] = 0x80;
        if (bufferLen > 56) {
            while (bufferLen < 64) buffer[bufferLen++] = 0;
            transform(buffer);
            bufferLen = 0;
        }
        while (bufferLen < 56) buffer[bufferLen++] = 0;
        for (int i = 7; i >= 0; --i) {
            buffer[bufferLen++] = static_cast<uint8_t>((bitLen >> (i * 8)) & 0xff);
        }
        transform(buffer);
        for (int i = 0; i < 8; ++i) {
            out[i * 4] = static_cast<uint8_t>((state[i] >> 24) & 0xff);
            out[i * 4 + 1] = static_cast<uint8_t>((state[i] >> 16) & 0xff);
            out[i * 4 + 2] = static_cast<uint8_t>((state[i] >> 8) & 0xff);
            out[i * 4 + 3] = static_cast<uint8_t>(state[i] & 0xff);
        }
    }

    static void hexOf(const uint8_t digest[32], char outHex[65]) {
        static const char* kHex = "0123456789abcdef";
        for (int i = 0; i < 32; ++i) {
            outHex[i * 2] = kHex[(digest[i] >> 4) & 0xf];
            outHex[i * 2 + 1] = kHex[digest[i] & 0xf];
        }
        outHex[64] = '\0';
    }

    static void hashHex(const uint8_t* data, size_t len, char outHex[65]) {
        Sha256 s;
        s.update(data, len);
        uint8_t d[32];
        s.final(d);
        hexOf(d, outHex);
    }

    /// Case-insensitive compare; empty expected → always true (skip verify).
    static bool matchesHex(const uint8_t* data, size_t len, const char* expectedHex) {
        if (!expectedHex || !expectedHex[0]) return true;
        if (std::strlen(expectedHex) < 64) return false;
        char got[65];
        hashHex(data, len, got);
        for (int i = 0; i < 64; ++i) {
            char a = got[i];
            char b = expectedHex[i];
            if (b >= 'A' && b <= 'F') b = static_cast<char>(b - 'A' + 'a');
            if (a != b) return false;
        }
        return true;
    }

private:
    static uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32 - n)); }

    void transform(const uint8_t* chunk) {
        static const uint32_t K[64] = {
            0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u,
            0x923f82a4u, 0xab1c5ed5u, 0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u,
            0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u, 0xe49b69c1u, 0xefbe4786u,
            0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
            0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u,
            0x06ca6351u, 0x14292967u, 0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u,
            0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u, 0xa2bfe8a1u, 0xa81a664bu,
            0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
            0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au,
            0x5b9cca4fu, 0x682e6ff3u, 0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u,
            0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u};
        uint32_t w[64];
        for (int i = 0; i < 16; ++i) {
            w[i] = (static_cast<uint32_t>(chunk[i * 4]) << 24) |
                   (static_cast<uint32_t>(chunk[i * 4 + 1]) << 16) |
                   (static_cast<uint32_t>(chunk[i * 4 + 2]) << 8) |
                   static_cast<uint32_t>(chunk[i * 4 + 3]);
        }
        for (int i = 16; i < 64; ++i) {
            const uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
            const uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        uint32_t a = state[0], b = state[1], c = state[2], d = state[3];
        uint32_t e = state[4], f = state[5], g = state[6], h = state[7];
        for (int i = 0; i < 64; ++i) {
            const uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const uint32_t ch = (e & f) ^ ((~e) & g);
            const uint32_t temp1 = h + S1 + ch + K[i] + w[i];
            const uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
            const uint32_t temp2 = S0 + maj;
            h = g;
            g = f;
            f = e;
            e = d + temp1;
            d = c;
            c = b;
            b = a;
            a = temp1 + temp2;
        }
        state[0] += a;
        state[1] += b;
        state[2] += c;
        state[3] += d;
        state[4] += e;
        state[5] += f;
        state[6] += g;
        state[7] += h;
    }
};

} // namespace tappyheroes::domain
