// =============================================================================
// Tappy Heroes — Evolution prefetch engine (PSRAM/RAM slabs + play latch)
// Slabs filled via EvolutionAssetStore + HTTPS (device) / synthetic (sim/native).
// Never blocks NFC on download — missing Geared → stock celebration.
// =============================================================================
#pragma once

#include "EvolutionSync.h"
#include "Thimg1.h"

#include <cstdint>
#include <cstdlib>
#include <cstring>

namespace tappyheroes::domain {

/// Max plate we keep resident (matches PWA plate soft target).
static constexpr uint16_t kEvoPrefetchMaxW = 160;
static constexpr uint16_t kEvoPrefetchMaxH = 240;
/// RGB565A8 (3 bpp) — adventure art ships alpha so plates blend on Standby.
static constexpr size_t kEvoSlabCap =
    kThimg1HeaderSize +
    static_cast<size_t>(kEvoPrefetchMaxW) * static_cast<size_t>(kEvoPrefetchMaxH) *
        thimg1BytesPerPixel(Thimg1ColorFormat::RGB565A8);

/// Fetch URL → THIMG1 bytes into caller buffer. Returns false on failure.
using EvolutionFetchFn = bool (*)(const char* url, uint8_t* out, size_t outCap, size_t& outLen,
                                  void* ctx);

class EvolutionPrefetchEngine {
public:
    EvolutionPrefetchEngine() = default;
    ~EvolutionPrefetchEngine() { releaseSlabs(); }

    EvolutionPrefetchEngine(const EvolutionPrefetchEngine&) = delete;
    EvolutionPrefetchEngine& operator=(const EvolutionPrefetchEngine&) = delete;

    void clear() {
        m_childId[0] = '\0';
        m_questId[0] = '\0';
        m_l1Len = 0;
        m_gearedLen = 0;
        m_l1Ready = false;
        m_gearedReady = false;
        m_playing = false;
        m_playUntilMs = 0;
        m_hdrL1 = Thimg1Header{};
        m_hdrGeared = Thimg1Header{};
    }

    bool ensureSlabs() {
        if (!m_l1Buf) {
            m_l1Buf = static_cast<uint8_t*>(evoAlloc(kEvoSlabCap));
            if (!m_l1Buf) return false;
        }
        if (!m_gearedBuf) {
            m_gearedBuf = static_cast<uint8_t*>(evoAlloc(kEvoSlabCap));
            if (!m_gearedBuf) {
                evoFree(m_l1Buf);
                m_l1Buf = nullptr;
                return false;
            }
        }
        return true;
    }

    void releaseSlabs() {
        evoFree(m_l1Buf);
        evoFree(m_gearedBuf);
        m_l1Buf = nullptr;
        m_gearedBuf = nullptr;
        clear();
    }

    /**
     * Prefetch L1 + Geared for one quest into the two fixed slabs.
     * Cap: one resident quest at a time (architecture: two PSRAM slabs).
     */
    bool prefetch(const EvolutionAssetEntry& entry, EvolutionFetchFn fetch, void* ctx) {
        if (!entry.hasUrls() || !fetch) return false;
        if (!ensureSlabs()) return false;

        clear();
        evolutionCopyStr(m_childId, sizeof(m_childId), entry.childId);
        evolutionCopyStr(m_questId, sizeof(m_questId), entry.questId);

        size_t n = 0;
        if (!fetch(entry.l1Url, m_l1Buf, kEvoSlabCap, n, ctx) || n == 0) {
            clear();
            return false;
        }
        if (!thimg1Validate(m_l1Buf, n, m_hdrL1)) {
            clear();
            return false;
        }
        if (m_hdrL1.width > kEvoPrefetchMaxW || m_hdrL1.height > kEvoPrefetchMaxH) {
            clear();
            return false;
        }
        m_l1Len = n;
        m_l1Ready = true;

        n = 0;
        if (!fetch(entry.gearedUrl, m_gearedBuf, kEvoSlabCap, n, ctx) || n == 0) {
            // Partial: keep L1, mark geared missing (stock celebration on NFC).
            m_gearedReady = false;
            m_gearedLen = 0;
            return true;
        }
        if (!thimg1Validate(m_gearedBuf, n, m_hdrGeared)) {
            m_gearedReady = false;
            m_gearedLen = 0;
            return true;
        }
        if (m_hdrGeared.width > kEvoPrefetchMaxW || m_hdrGeared.height > kEvoPrefetchMaxH) {
            m_gearedReady = false;
            m_gearedLen = 0;
            return true;
        }
        m_gearedLen = n;
        m_gearedReady = true;
        return true;
    }

    bool matches(const char* childId, const char* questId) const {
        if (!childId || !questId || !m_childId[0]) return false;
        return std::strcmp(m_childId, childId) == 0 && std::strcmp(m_questId, questId) == 0;
    }

    bool l1Ready() const { return m_l1Ready && m_l1Buf && m_l1Len > 0; }
    bool gearedReady() const { return m_gearedReady && m_gearedBuf && m_gearedLen > 0; }
    bool bothReady() const { return l1Ready() && gearedReady(); }

    const uint8_t* l1Bytes() const { return m_l1Buf; }
    size_t l1Len() const { return m_l1Len; }
    const uint8_t* gearedBytes() const { return m_gearedBuf; }
    size_t gearedLen() const { return m_gearedLen; }

    const Thimg1Header& l1Header() const { return m_hdrL1; }
    const Thimg1Header& gearedHeader() const { return m_hdrGeared; }

    const char* childId() const { return m_childId; }
    const char* questId() const { return m_questId; }

    /// Pixel payload pointer (after THIMG1 header) for lv_img_dsc_t.
    const uint8_t* l1Pixels() const {
        return l1Ready() ? (m_l1Buf + kThimg1HeaderSize) : nullptr;
    }
    const uint8_t* gearedPixels() const {
        return gearedReady() ? (m_gearedBuf + kThimg1HeaderSize) : nullptr;
    }

    /// Start EVOLUTION_PLAYING latch (max 4s). Returns false if already playing or not ready.
    bool beginPlay(uint32_t nowMs, uint32_t maxMs = 4000) {
        if (!bothReady()) return false;
        if (m_playing && nowMs < m_playUntilMs) return false;
        m_playing = true;
        m_playUntilMs = nowMs + maxMs;
        return true;
    }

    bool isPlaying(uint32_t nowMs) const {
        return m_playing && nowMs < m_playUntilMs;
    }

    void endPlay() {
        m_playing = false;
        m_playUntilMs = 0;
    }

private:
    char m_childId[40]{};
    char m_questId[40]{};
    uint8_t* m_l1Buf = nullptr;
    uint8_t* m_gearedBuf = nullptr;
    size_t m_l1Len = 0;
    size_t m_gearedLen = 0;
    bool m_l1Ready = false;
    bool m_gearedReady = false;
    bool m_playing = false;
    uint32_t m_playUntilMs = 0;
    Thimg1Header m_hdrL1{};
    Thimg1Header m_hdrGeared{};
};

} // namespace tappyheroes::domain
