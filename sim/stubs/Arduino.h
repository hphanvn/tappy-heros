// =============================================================================
// Tappy Heroes Hub Simulator — Arduino API shim (host / Windows / Linux)
// Provides millis()/delay() so hub scene headers compile unchanged.
// =============================================================================
#pragma once

#include <stdint.h>
#include <chrono>
#include <thread>

#ifndef ARDUINO
// Keep hub lv_conf.h on the manual lv_tick_inc() path (LV_TICK_CUSTOM=0).
#endif

inline uint32_t millis() {
    using clock = std::chrono::steady_clock;
    static const auto start = clock::now();
    return static_cast<uint32_t>(
        std::chrono::duration_cast<std::chrono::milliseconds>(clock::now() - start).count());
}

inline void delay(uint32_t ms) {
    std::this_thread::sleep_for(std::chrono::milliseconds(ms));
}

inline void yield() {}
