// =============================================================================
// Tappy Heroes - ASCII text helpers for LVGL Montserrat labels
//
// Built-in Montserrat fonts are ASCII-only (plus a few symbols). Typographic
// punctuation and non-Latin bytes render as tofu/garbled glyphs on the glass.
// Sanitize dynamic copy (names, quest titles, SSIDs, status lines) before
// lv_label_set_text / snprintf into recolor templates.
// =============================================================================
#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace tappyheroes::ascii {

/// True for printable ASCII (space..tilde). Excludes control bytes.
inline bool isPrintableAscii(unsigned char c) {
    return c >= 32 && c < 127;
}

/// Copy src into dst, mapping common UTF-8 punctuation to ASCII and replacing
/// other non-ASCII with '?'. Always NUL-terminates when dstLen > 0.
/// @return characters written (excluding NUL).
inline size_t copyAscii(char* dst, size_t dstLen, const char* src) {
    if (!dst || dstLen == 0) return 0;
    dst[0] = '\0';
    if (!src) return 0;

    size_t out = 0;
    const auto push = [&](char ch) -> bool {
        if (out + 1 >= dstLen) return false;
        dst[out++] = ch;
        return true;
    };
    const auto pushStr = [&](const char* s) -> bool {
        for (; *s; ++s) {
            if (!push(*s)) return false;
        }
        return true;
    };

    const unsigned char* p = reinterpret_cast<const unsigned char*>(src);
    while (*p) {
        const unsigned char c = *p;
        if (c < 0x80) {
            if (isPrintableAscii(c)) {
                if (!push(static_cast<char>(c))) break;
            } else {
                // Drop control bytes (and NUL is already handled by loop).
            }
            ++p;
            continue;
        }

        // Decode one UTF-8 code point (best-effort; invalid sequences -> '?').
        uint32_t cp = 0;
        size_t len = 0;
        if ((c & 0xE0) == 0xC0 && p[1]) {
            cp = (static_cast<uint32_t>(c & 0x1F) << 6) |
                 static_cast<uint32_t>(p[1] & 0x3F);
            len = 2;
        } else if ((c & 0xF0) == 0xE0 && p[1] && p[2]) {
            cp = (static_cast<uint32_t>(c & 0x0F) << 12) |
                 (static_cast<uint32_t>(p[1] & 0x3F) << 6) |
                 static_cast<uint32_t>(p[2] & 0x3F);
            len = 3;
        } else if ((c & 0xF8) == 0xF0 && p[1] && p[2] && p[3]) {
            cp = (static_cast<uint32_t>(c & 0x07) << 18) |
                 (static_cast<uint32_t>(p[1] & 0x3F) << 12) |
                 (static_cast<uint32_t>(p[2] & 0x3F) << 6) |
                 static_cast<uint32_t>(p[3] & 0x3F);
            len = 4;
        } else {
            if (!push('?')) break;
            ++p;
            continue;
        }
        p += len;

        // Map common typography that parents/phones often emit.
        bool ok = true;
        switch (cp) {
            case 0x2013: // en dash
            case 0x2014: // em dash
            case 0x2015: // horizontal bar
            case 0x2212: // minus
            case 0x00AD: // soft hyphen
            case 0x2010: // hyphen
            case 0x2011: // non-breaking hyphen
                ok = push('-');
                break;
            case 0x2026: // ellipsis
                ok = pushStr("...");
                break;
            case 0x2018: // left single quote
            case 0x2019: // right single quote
            case 0x02BC: // modifier letter apostrophe
            case 0x00B4: // acute
                ok = push('\'');
                break;
            case 0x201C: // left double quote
            case 0x201D: // right double quote
                ok = push('"');
                break;
            case 0x00A0: // nbsp
                ok = push(' ');
                break;
            case 0x00B7: // middle dot
            case 0x2022: // bullet
            case 0x2023: // triangular bullet
            case 0x2219: // bullet operator
                ok = push('*');
                break;
            case 0x2192: // right arrow
            case 0x21D2: // double right arrow
                ok = pushStr("->");
                break;
            case 0x2190: // left arrow
                ok = pushStr("<-");
                break;
            case 0x00D7: // multiplication sign
                ok = push('x');
                break;
            case 0x00E9: // e acute (common in names)
                ok = push('e');
                break;
            case 0x00E8:
            case 0x00EA:
            case 0x00EB:
                ok = push('e');
                break;
            case 0x00E0:
            case 0x00E1:
            case 0x00E2:
            case 0x00E4:
            case 0x00E5:
                ok = push('a');
                break;
            case 0x00EC:
            case 0x00ED:
            case 0x00EE:
            case 0x00EF:
                ok = push('i');
                break;
            case 0x00F2:
            case 0x00F3:
            case 0x00F4:
            case 0x00F6:
                ok = push('o');
                break;
            case 0x00F9:
            case 0x00FA:
            case 0x00FB:
            case 0x00FC:
                ok = push('u');
                break;
            case 0x00F1:
                ok = push('n');
                break;
            case 0x00C9:
                ok = push('E');
                break;
            case 0x00C0:
            case 0x00C1:
            case 0x00C2:
            case 0x00C4:
                ok = push('A');
                break;
            default:
                ok = push('?');
                break;
        }
        if (!ok) break;
    }

    dst[out] = '\0';
    return out;
}

/// In-place sanitize into a known-capacity buffer (shortens when UTF-8 collapses).
inline void sanitizeInPlace(char* s, size_t capacity) {
    if (!s || capacity == 0) return;
    char tmp[256];
    copyAscii(tmp, sizeof(tmp), s);
    std::strncpy(s, tmp, capacity - 1);
    s[capacity - 1] = '\0';
}

} // namespace tappyheroes::ascii
