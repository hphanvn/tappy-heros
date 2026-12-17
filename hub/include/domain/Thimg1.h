// =============================================================================
// Tappy Heroes — THIMG1 hub image container (pure C++17)
// magic[4]='THI1' | w:u16le | h:u16le | cf:u8 | reserved:u8 | crc32:u32le | payload
// =============================================================================
#pragma once

#include <cstdint>
#include <cstring>

namespace tappyheroes::domain {

static constexpr uint8_t kThimg1Magic[4] = { 'T', 'H', 'I', '1' };
static constexpr size_t kThimg1HeaderSize = 14;
static constexpr size_t kThimg1MaxBytes = 300u * 1024u;

enum class Thimg1ColorFormat : uint8_t {
    RGB565 = 0,
    RGB565A8 = 1,
};

struct Thimg1Header {
    uint16_t width;
    uint16_t height;
    Thimg1ColorFormat cf;
    uint32_t payloadCrc32;
};

inline uint32_t thimg1Crc32(const uint8_t* data, size_t len) {
    uint32_t c = 0xFFFFFFFFu;
    for (size_t i = 0; i < len; ++i) {
        c ^= data[i];
        for (int k = 0; k < 8; ++k) {
            c = (c & 1u) ? (0xEDB88320u ^ (c >> 1)) : (c >> 1);
        }
    }
    return c ^ 0xFFFFFFFFu;
}

inline constexpr uint8_t thimg1BytesPerPixel(Thimg1ColorFormat cf) {
    return (cf == Thimg1ColorFormat::RGB565A8) ? 3u : 2u;
}

inline bool thimg1ParseHeader(const uint8_t* buf, size_t len, Thimg1Header& out) {
    if (!buf || len < kThimg1HeaderSize) return false;
    if (std::memcmp(buf, kThimg1Magic, 4) != 0) return false;
    out.width = static_cast<uint16_t>(buf[4] | (buf[5] << 8));
    out.height = static_cast<uint16_t>(buf[6] | (buf[7] << 8));
    out.cf = (buf[8] == 1) ? Thimg1ColorFormat::RGB565A8 : Thimg1ColorFormat::RGB565;
    out.payloadCrc32 = static_cast<uint32_t>(buf[10] | (buf[11] << 8) | (buf[12] << 16) |
                                             (buf[13] << 24));
    return true;
}

inline bool thimg1Validate(const uint8_t* buf, size_t len, Thimg1Header& out) {
    if (len > kThimg1MaxBytes) return false;
    if (!thimg1ParseHeader(buf, len, out)) return false;
    if (out.width == 0 || out.height == 0) return false;
    const size_t expected =
        static_cast<size_t>(out.width) * static_cast<size_t>(out.height) *
        thimg1BytesPerPixel(out.cf);
    if (len != kThimg1HeaderSize + expected) return false;
    const uint32_t crc = thimg1Crc32(buf + kThimg1HeaderSize, expected);
    return crc == out.payloadCrc32;
}

/// Encode RGB565 or RGB565A8 payload into caller buffer.
inline bool thimg1Encode(uint16_t width, uint16_t height, Thimg1ColorFormat cf,
                         const uint8_t* pixels, uint8_t* out, size_t outCap, size_t& outLen) {
    if (!pixels || !out || width == 0 || height == 0) return false;
    const size_t payload =
        static_cast<size_t>(width) * static_cast<size_t>(height) * thimg1BytesPerPixel(cf);
    outLen = kThimg1HeaderSize + payload;
    if (outCap < outLen || outLen > kThimg1MaxBytes) return false;
    std::memcpy(out, kThimg1Magic, 4);
    out[4] = static_cast<uint8_t>(width & 0xFF);
    out[5] = static_cast<uint8_t>((width >> 8) & 0xFF);
    out[6] = static_cast<uint8_t>(height & 0xFF);
    out[7] = static_cast<uint8_t>((height >> 8) & 0xFF);
    out[8] = (cf == Thimg1ColorFormat::RGB565A8) ? 1 : 0;
    out[9] = 0;
    const uint32_t crc = thimg1Crc32(pixels, payload);
    out[10] = static_cast<uint8_t>(crc & 0xFF);
    out[11] = static_cast<uint8_t>((crc >> 8) & 0xFF);
    out[12] = static_cast<uint8_t>((crc >> 16) & 0xFF);
    out[13] = static_cast<uint8_t>((crc >> 24) & 0xFF);
    std::memcpy(out + kThimg1HeaderSize, pixels, payload);
    return true;
}

/// Encode RGB565 payload into caller buffer (must be >= header + w*h*2).
inline bool thimg1EncodeRgb565(uint16_t width, uint16_t height, const uint8_t* pixels,
                               uint8_t* out, size_t outCap, size_t& outLen) {
    return thimg1Encode(width, height, Thimg1ColorFormat::RGB565, pixels, out, outCap, outLen);
}

} // namespace tappyheroes::domain
