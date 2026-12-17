/**
 * @file RemoteDiagLog.cpp
 * @brief Ring + batch formatter for remote hub diag lines → PWA Log.
 */
#include "app/RemoteDiagLog.h"

#include <atomic>
#include <cstdio>
#include <cstdlib>
#include <cstring>

#if (defined(ARDUINO_ARCH_ESP32) || defined(ESP_PLATFORM)) && !defined(TH_HUB_SIM)
#include <esp_heap_caps.h>
#endif

namespace tappyheroes {
namespace app {
namespace diag {
namespace {

struct LineSlot {
    char text[kLineCap];
};

LineSlot* g_ring = nullptr;
size_t g_head = 0; // next write
size_t g_count = 0;
std::atomic<bool> g_enabled{false};
uint32_t g_untilMs = 0;
uint32_t g_lastPublishMs = 0;
uint32_t g_batchSeq = 0;
bool g_reentrant = false;

LineSlot* ensureRing() {
    if (g_ring != nullptr) {
        return g_ring;
    }
    LineSlot* ring = nullptr;
#if (defined(ARDUINO_ARCH_ESP32) || defined(ESP_PLATFORM)) && !defined(TH_HUB_SIM)
    ring = static_cast<LineSlot*>(
        heap_caps_calloc(kRingDepth, sizeof(LineSlot), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
    if (!ring) {
        ring = static_cast<LineSlot*>(std::calloc(kRingDepth, sizeof(LineSlot)));
    }
#else
    ring = static_cast<LineSlot*>(std::calloc(kRingDepth, sizeof(LineSlot)));
#endif
    g_ring = ring;
    return g_ring;
}

void pushRaw(const char* text) {
    if (!text || !text[0] || !g_enabled.load(std::memory_order_acquire) || g_reentrant || !g_ring) return;

    // Strip leading/trailing whitespace and newlines for compact wire lines.
    while (*text == ' ' || *text == '\t' || *text == '\r' || *text == '\n') ++text;
    if (!*text) return;

    char* dest = g_ring[g_head].text;
    size_t i = 0;
    for (; text[i] && i + 1 < kLineCap; ++i) {
        const char c = text[i];
        if (c == '\r' || c == '\n') break;
        // Keep JSON-safe: drop control chars and quotes that break snprintf wire.
        if (c == '"' || c == '\\' || static_cast<unsigned char>(c) < 0x20) {
            dest[i] = ' ';
        } else {
            dest[i] = c;
        }
    }
    dest[i] = '\0';
    if (i == 0) return;

    g_head = (g_head + 1) % kRingDepth;
    if (g_count < kRingDepth) {
        ++g_count;
    }
}

} // namespace

void pushCStr(const char* text) { pushRaw(text); }

void pushFormatted(const char* fmt, ...) {
    if (!fmt || !g_enabled.load(std::memory_order_acquire) || g_reentrant) return;
    char buf[kLineCap];
    va_list args;
    va_start(args, fmt);
    std::vsnprintf(buf, sizeof(buf), fmt, args);
    va_end(args);
    pushRaw(buf);
}

void setStreaming(bool enabled, uint32_t nowMs, uint32_t ttlMs) {
    if (enabled) {
        if (!ensureRing()) {
            g_enabled.store(false, std::memory_order_release);
            return;
        }
        const uint32_t ttl = ttlMs > 0 ? ttlMs : kDefaultTtlMs;
        g_untilMs = nowMs + ttl;
        g_enabled.store(true, std::memory_order_release);
        pushRaw("[diag] hub log streaming on");
    } else {
        g_enabled.store(false, std::memory_order_release);
        g_untilMs = 0;
        g_count = 0;
        g_head = 0;
    }
}

bool isStreaming(uint32_t nowMs) {
    if (!g_enabled.load(std::memory_order_acquire)) return false;
    if (g_untilMs != 0 && nowMs > g_untilMs) {
        g_enabled.store(false, std::memory_order_release);
        g_untilMs = 0;
        g_count = 0;
        g_head = 0;
        return false;
    }
    return true;
}

int formatBatchEvt(char* buf, size_t bufLen, const char* hubId, const char* hhId,
                   uint32_t epochSec, uint32_t nowMs) {
    if (!buf || bufLen < 64) return 0;
    if (!isStreaming(nowMs) || g_count == 0 || !g_ring) return 0;
    if (g_lastPublishMs != 0 && (nowMs - g_lastPublishMs) < kMinPublishIntervalMs) {
        return 0;
    }

    g_reentrant = true;

    const char* hub = hubId ? hubId : "";
    const char* hh = hhId ? hhId : "";

    // Oldest first: head points past newest; start at (head - count) mod depth.
    const size_t start =
        (g_head + kRingDepth - g_count) % kRingDepth;
    const size_t take = g_count < kMaxBatchLines ? g_count : kMaxBatchLines;

    const uint32_t seq = ++g_batchSeq;
    int n = std::snprintf(
        buf, bufLen,
        "{\"schema\":\"hfmp/1\",\"v\":1,\"mode\":\"normal\",\"kind\":\"diag_log\","
        "\"action\":\"DIAG_LOG\",\"id\":\"diag_%u_%u\",\"hub\":\"%s\",\"hh\":\"%s\","
        "\"hub_id\":\"%s\",\"household_id\":\"%s\",\"timestamp\":%u,\"ts\":%u,"
        "\"lines\":[",
        static_cast<unsigned>(epochSec), static_cast<unsigned>(seq), hub, hh, hub, hh,
        epochSec, epochSec);
    if (n < 0 || static_cast<size_t>(n) >= bufLen) {
        g_reentrant = false;
        return 0;
    }

    for (size_t i = 0; i < take; ++i) {
        const char* line = g_ring[(start + i) % kRingDepth].text;
        const int add = std::snprintf(buf + n, bufLen - static_cast<size_t>(n),
                                      "%s\"%s\"", i ? "," : "", line);
        if (add < 0 || static_cast<size_t>(n + add) >= bufLen - 8) {
            // Truncate batch early if wire buffer tight.
            break;
        }
        n += add;
        // Consume one line from ring (advance logical start by shrinking count).
        --g_count;
    }

    const int end = std::snprintf(buf + n, bufLen - static_cast<size_t>(n), "]}");
    if (end < 0 || static_cast<size_t>(n + end) >= bufLen) {
        g_reentrant = false;
        return 0;
    }
    n += end;
    g_lastPublishMs = nowMs;
    g_reentrant = false;
    return n;
}

} // namespace diag
} // namespace app
} // namespace tappyheroes
