// =============================================================================
// SD mirror for Evolution /evo assets (architecture §2.3).
// Mount optional — if SD missing, Evolution stays RAM-only (EV-H-07).
// =============================================================================
#pragma once

#include "domain/EvolutionAssetStore.h"
#include "board/HardwarePinout.h"
#include "board/Log.h"

#include <cstdio>
#include <cstring>

#if defined(ARDUINO) && !defined(TH_HUB_SIM)
#include <SD.h>
#include <SPI.h>
#include <Arduino.h>
#endif

namespace tappyheroes::adapters {

class SdEvolutionMirror {
public:
    bool begin() {
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
        if (m_tried) return m_ok;
        m_tried = true;
        SPI.begin(tappyheroes::pins::SD_CLK, tappyheroes::pins::SD_MISO,
                  tappyheroes::pins::SD_MOSI, tappyheroes::pins::SD_CS);
        m_ok = SD.begin(tappyheroes::pins::SD_CS);
        if (m_ok) {
            SD.mkdir("/evo");
            TH_LOGLN("[Evolution] SD /evo mounted");
        } else {
            TH_LOGLN("[Evolution] SD missing/fail — RAM store only (stock path OK)");
        }
        return m_ok;
#else
        m_tried = true;
        m_ok = false; // native/sim: memory store is authoritative
        return false;
#endif
    }

    bool available() const { return m_ok; }

    /// Best-effort persist after RAM atomic commit.
    bool mirrorWrite(const char* path, const uint8_t* data, size_t len) {
        if (!m_ok || !path || !data || len == 0) return false;
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
        // Ensure parent dirs: /evo/{child}/{quest}/vN
        ensureParentDirs(path);
        char part[192];
        std::snprintf(part, sizeof(part), "%s.part", path);
        File f = SD.open(part, FILE_WRITE);
        if (!f) return false;
        const size_t written = f.write(data, len);
        f.close();
        if (written != len) {
            SD.remove(part);
            return false;
        }
        SD.remove(path);
        if (!SD.rename(part, path)) {
            SD.remove(part);
            return false;
        }
        return true;
#else
        (void)path;
        (void)data;
        (void)len;
        return false;
#endif
    }

    bool mirrorRead(const char* path, uint8_t* out, size_t outCap, size_t& outLen) {
        outLen = 0;
        if (!m_ok || !path || !out) return false;
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
        if (!SD.exists(path)) return false;
        File f = SD.open(path, FILE_READ);
        if (!f) return false;
        const size_t n = f.size();
        if (n == 0 || n > outCap) {
            f.close();
            return false;
        }
        const size_t got = f.read(out, n);
        f.close();
        if (got != n) return false;
        outLen = n;
        return true;
#else
        (void)path;
        (void)out;
        (void)outCap;
        return false;
#endif
    }

    /// Wipes all cached Evolution assets under /evo on SD (Zero-Leak Reclaim / Factory Reset).
    bool clearAll() {
#if defined(ARDUINO) && !defined(TH_HUB_SIM)
        if (!m_ok) return true;
        const bool ok = removeDirRecursive("/evo", 0);
        if (!SD.exists("/evo")) {
            SD.mkdir("/evo");
        }
        return ok;
#else
        return true;
#endif
    }

private:
    bool m_tried = false;
    bool m_ok = false;

#if defined(ARDUINO) && !defined(TH_HUB_SIM)
    static bool removeDirRecursive(const char* dirPath, uint8_t depth) {
        if (!dirPath || depth > 8 || !SD.exists(dirPath)) return true;
        File dir = SD.open(dirPath);
        if (!dir) return false;
        if (!dir.isDirectory()) {
            dir.close();
            return SD.remove(dirPath);
        }
        bool allOk = true;
        // Collect child names in small batches or delete step-by-step while closing handles first.
        while (true) {
            File entry = dir.openNextFile();
            if (!entry) break;
            char childPath[192];
            const char* rawName = entry.name();
            const bool isDir = entry.isDirectory();
            if (rawName && rawName[0] == '/') {
                evolutionCopyStrSafe(childPath, sizeof(childPath), rawName);
            } else {
                std::snprintf(childPath, sizeof(childPath), "%s/%s",
                              std::strcmp(dirPath, "/") == 0 ? "" : dirPath,
                              rawName ? rawName : "");
            }
            entry.close();
            if (isDir) {
                allOk &= removeDirRecursive(childPath, static_cast<uint8_t>(depth + 1));
                SD.rmdir(childPath);
            } else {
                allOk &= SD.remove(childPath);
            }
        }
        dir.close();
        return allOk;
    }
    static void ensureParentDirs(const char* path) {
        // path = /evo/c/q/v1/l1.bin → mkdir /evo, /evo/c, /evo/c/q, /evo/c/q/v1
        char tmp[192];
        evolutionCopyStrSafe(tmp, sizeof(tmp), path);
        char* slash = std::strrchr(tmp, '/');
        if (!slash) return;
        *slash = '\0';
        // Walk cumulative segments
        char build[192]{};
        build[0] = '\0';
        const char* p = tmp;
        if (*p == '/') ++p;
        while (*p) {
            const char* next = std::strchr(p, '/');
            char seg[64]{};
            if (next) {
                const size_t n = static_cast<size_t>(next - p);
                if (n >= sizeof(seg)) return;
                std::memcpy(seg, p, n);
                seg[n] = '\0';
                p = next + 1;
            } else {
                evolutionCopyStrSafe(seg, sizeof(seg), p);
                p += std::strlen(p);
            }
            std::strncat(build, "/", sizeof(build) - std::strlen(build) - 1);
            std::strncat(build, seg, sizeof(build) - std::strlen(build) - 1);
            if (!SD.exists(build)) SD.mkdir(build);
        }
    }

    static void evolutionCopyStrSafe(char* dst, size_t dstLen, const char* src) {
        if (!dst || dstLen == 0) return;
        if (!src) {
            dst[0] = '\0';
            return;
        }
        std::strncpy(dst, src, dstLen - 1);
        dst[dstLen - 1] = '\0';
    }
#endif
};

} // namespace tappyheroes::adapters
