// =============================================================================
// Tappy Heroes — streaming SHA-256 / size check for OTA images (pure C++17)
// =============================================================================
#pragma once

#include <cstddef>
#include <cstdint>
#include <cstdio>
#include "domain/Sha256.h"

namespace tappyheroes::app {

/// Hashes the image as it streams to flash; the slot is armed only if finish() passes.
class OtaImageVerifier {
public:
    /// expectedSha256Hex: 64 hex chars, or null/empty for "no digest published".
    /// expectedBytes: 0 = unchecked. False when the digest is present but malformed.
    bool begin(const char* expectedSha256Hex, uint32_t expectedBytes) {
        m_sha.reset();
        m_bytes = 0;
        m_expectedBytes = expectedBytes;
        m_hasDigest = false;
        if (!expectedSha256Hex || !expectedSha256Hex[0]) return true;
        for (size_t i = 0; i < 64; ++i) {
            const char c = expectedSha256Hex[i];
            const bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') ||
                             (c >= 'A' && c <= 'F');
            if (!hex) return false;
            m_expected[i] = (c >= 'A' && c <= 'F') ? static_cast<char>(c - 'A' + 'a') : c;
        }
        if (expectedSha256Hex[64] != '\0') return false;
        m_expected[64] = '\0';
        m_hasDigest = true;
        return true;
    }

    bool hasDigest() const { return m_hasDigest; }

    void update(const uint8_t* data, size_t len) {
        if (!data || len == 0) return;
        m_sha.update(data, len);
        m_bytes += len;
    }

    /// True when size and digest match. On failure writes a stable reason token.
    bool finish(char* reason, size_t reasonLen) {
        if (m_expectedBytes > 0 && m_bytes != m_expectedBytes) {
            if (reason && reasonLen) {
                std::snprintf(reason, reasonLen, "size_mismatch (got %u, expected %u)",
                              static_cast<unsigned>(m_bytes),
                              static_cast<unsigned>(m_expectedBytes));
            }
            return false;
        }
        if (!m_hasDigest) return true;
        uint8_t digest[32];
        m_sha.final(digest);
        char got[65];
        domain::Sha256::hexOf(digest, got);
        for (size_t i = 0; i < 64; ++i) {
            if (got[i] != m_expected[i]) {
                if (reason && reasonLen) {
                    std::snprintf(reason, reasonLen, "sha256_mismatch (got %.12s..)", got);
                }
                return false;
            }
        }
        return true;
    }

private:
    domain::Sha256 m_sha;
    size_t m_bytes = 0;
    uint32_t m_expectedBytes = 0;
    bool m_hasDigest = false;
    char m_expected[65]{};
};

} // namespace tappyheroes::app
