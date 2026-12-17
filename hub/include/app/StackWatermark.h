// =============================================================================
// Tappy Heroes — FreeRTOS stack watermark helper (Core 0/1 tasks)
// Log when remaining stack margin drops below the safety floor.
// =============================================================================
#pragma once

#include <cstdint>

#if defined(ARDUINO) || defined(ESP_PLATFORM)
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <Arduino.h>
#endif

namespace tappyheroes::app {

/// Words remaining below which we warn (512 words ≈ 2KB on Xtensa).
static constexpr uint32_t kStackWarnWords = 512;

inline void logStackWatermark(const char* label) {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    const UBaseType_t wordsLeft = uxTaskGetStackHighWaterMark(nullptr);
    if (wordsLeft < static_cast<UBaseType_t>(kStackWarnWords)) {
        TH_LOGF("[StackWARN] %s high-water=%u words (<%u) task=%s\n",
                      label ? label : "?",
                      static_cast<unsigned>(wordsLeft),
                      static_cast<unsigned>(kStackWarnWords),
                      pcTaskGetName(nullptr));
    }
#else
    (void)label;
#endif
}

/// Periodic watermark (call from long-running loops).
inline void logStackWatermarkPeriodic(const char* label, uint32_t& lastMs, uint32_t nowMs,
                                      uint32_t periodMs = 30000) {
#if defined(ARDUINO) || defined(ESP_PLATFORM)
    if (lastMs != 0 && (nowMs - lastMs) < periodMs) return;
    lastMs = nowMs;
    const UBaseType_t wordsLeft = uxTaskGetStackHighWaterMark(nullptr);
    TH_LOGF("[Stack] %s high-water=%u words task=%s\n",
                  label ? label : "?",
                  static_cast<unsigned>(wordsLeft),
                  pcTaskGetName(nullptr));
    if (wordsLeft < static_cast<UBaseType_t>(kStackWarnWords)) {
        TH_LOGF("[StackWARN] %s margin critically low\n", label ? label : "?");
    }
#else
    (void)label;
    (void)lastMs;
    (void)nowMs;
    (void)periodMs;
#endif
}

} // namespace tappyheroes::app
