// =============================================================================
// Native (host) Serial shim for unit tests — mirrors Arduino Serial logging API
// =============================================================================
#pragma once

#ifdef __cplusplus

#if !defined(ARDUINO) && !defined(ESP_PLATFORM)

#include <chrono>
#include <cstdio>
#include <cstdint>
#include <thread>
#include <utility>

struct NativeSerialShim {
    void println(const char* str = "") { std::printf("%s\n", str ? str : ""); }
    void println(int val) { std::printf("%d\n", val); }
    void print(const char* str) { std::printf("%s", str ? str : ""); }
    void print(int val) { std::printf("%d", val); }
    template <typename... Args>
    void printf(const char* fmt, Args&&... args) {
        std::printf(fmt, std::forward<Args>(args)...);
    }
};

static NativeSerialShim Serial;

// Hub sim already provides millis()/delay() via sim/stubs/Arduino.h (TH_HUB_SIM).
#if !defined(TH_HUB_SIM)
/// Host shim for Arduino millis()/delay() used by coordinator + native tests.
inline uint32_t& nativeMillisSkewMs() {
    static uint32_t skew = 0;
    return skew;
}

inline void nativeAdvanceMillis(uint32_t ms) { nativeMillisSkewMs() += ms; }

inline uint32_t millis() {
    using clock = std::chrono::steady_clock;
    static const auto start = clock::now();
    const uint32_t wall = static_cast<uint32_t>(
        std::chrono::duration_cast<std::chrono::milliseconds>(clock::now() - start).count());
    return wall + nativeMillisSkewMs();
}

inline void delay(uint32_t ms) {
    std::this_thread::sleep_for(std::chrono::milliseconds(ms));
}
#endif // !TH_HUB_SIM

#endif  // !ARDUINO && !ESP_PLATFORM

#endif  // __cplusplus
