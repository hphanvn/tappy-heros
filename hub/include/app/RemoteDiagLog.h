/**
 * @file RemoteDiagLog.h
 * @brief Opt-in ring buffer that tees TH_LOG* lines to the paired PWA Log page.
 *
 * Enabled by HFMP `diag_subscribe` (owner only). Drained off mqtt_task in
 * TappyHeroesCoordinator::update() as batched `diag_log` events (QoS 0).
 */
#pragma once

#include <cstdarg>
#include <cstddef>
#include <cstdint>

namespace tappyheroes {
namespace app {
namespace diag {

/** Max chars stored per line (truncated; trailing newline stripped). */
inline constexpr size_t kLineCap = 192;
/** Drop-oldest ring depth. */
inline constexpr size_t kRingDepth = 64;
/** Default stream TTL when PWA enables without ttl_sec. */
inline constexpr uint32_t kDefaultTtlMs = 5u * 60u * 1000u;
/** Lines per MQTT batch (keep payload under hub TX 4 KiB with dual-publish). */
inline constexpr size_t kMaxBatchLines = 4;
/** Soft rate limit between publishes (5s avoids saturating TLS socket buffer). */
inline constexpr uint32_t kMinPublishIntervalMs = 5000;

/** Push a pre-formatted line (no-op when streaming is off). */
void pushCStr(const char* text);

/** printf-style push used by TH_LOGF macros. */
void pushFormatted(const char* fmt, ...);

/** Owner-gated enable/disable. ttlMs refreshed on each enable. */
void setStreaming(bool enabled, uint32_t nowMs, uint32_t ttlMs = kDefaultTtlMs);

bool isStreaming(uint32_t nowMs);

/**
 * Format one HFMP `diag_log` evt into buf when streaming and ring non-empty.
 * Returns bytes written (excluding NUL), or 0 when nothing to send.
 */
int formatBatchEvt(char* buf, size_t bufLen, const char* hubId, const char* hhId,
                   uint32_t epochSec, uint32_t nowMs);

} // namespace diag
} // namespace app
} // namespace tappyheroes
