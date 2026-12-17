// =============================================================================
// Tappy Heroes — Structured logging (dev-only debug prints)
// Industrial practice: verbose Serial I/O is compiled out in release builds.
//
// Force-included via PlatformIO `-include board/Log.h` (also into Unity .c files),
// so this header must stay C-compatible. The Arduino/native Serial shim is C++ only.
// When TH_BUILD_DEV (or ALWAYS lines) and remote diag streaming is on, lines are
// also teed into RemoteDiagLog for the PWA Log page.
// =============================================================================
#pragma once

#include "board/BuildConfig.h"

#ifdef __cplusplus
#include "board/NativeSerial.h"
namespace tappyheroes {
namespace app {
namespace diag {
void pushFormatted(const char* fmt, ...);
void pushCStr(const char* s);
inline void pushPrintlnArg(const char* s) { pushCStr(s); }
inline void pushPrintlnArg(char* s) { pushCStr(s); }
template <typename T>
inline void pushPrintlnArg(const T&) {}
inline void pushPrintlnArg() {}
} // namespace diag
} // namespace app
} // namespace tappyheroes
#define TH_DIAG_PUSH_FMT(...) ::tappyheroes::app::diag::pushFormatted(__VA_ARGS__)
#define TH_DIAG_PUSH_STR(...) ::tappyheroes::app::diag::pushPrintlnArg(__VA_ARGS__)
#else
#define TH_DIAG_PUSH_FMT(...) ((void)0)
#define TH_DIAG_PUSH_STR(...) ((void)0)
#endif

#if TH_BUILD_DEV
#ifdef __cplusplus
#define TH_LOGF(...)                                                                               \
    do {                                                                                           \
        Serial.printf(__VA_ARGS__);                                                                \
        TH_DIAG_PUSH_FMT(__VA_ARGS__);                                                             \
    } while (0)
#define TH_LOGLN(...)                                                                              \
    do {                                                                                           \
        Serial.println(__VA_ARGS__);                                                               \
        TH_DIAG_PUSH_STR(__VA_ARGS__);                                                             \
    } while (0)
#define TH_LOG(...)                                                                                \
    do {                                                                                           \
        Serial.print(__VA_ARGS__);                                                                 \
        TH_DIAG_PUSH_STR(__VA_ARGS__);                                                             \
    } while (0)
#else
#include <stdio.h>
#define TH_LOGF(...)                                                                               \
    do {                                                                                           \
        printf(__VA_ARGS__);                                                                       \
    } while (0)
#define TH_LOGLN(...)                                                                              \
    do {                                                                                           \
        puts(__VA_ARGS__);                                                                         \
    } while (0)
#define TH_LOG(...)                                                                                \
    do {                                                                                           \
        fputs(__VA_ARGS__, stdout);                                                                \
    } while (0)
#endif
#else
#define TH_LOGF(...) ((void)0)
#define TH_LOGLN(...) ((void)0)
#define TH_LOG(...) ((void)0)
#endif

// Always-on operational line (boot banner, fatal). Prefer sparingly.
// Also teed to remote diag when the paired PWA has streaming enabled.
#ifdef __cplusplus
#define TH_LOG_ALWAYSF(...)                                                                        \
    do {                                                                                           \
        Serial.printf(__VA_ARGS__);                                                                \
        TH_DIAG_PUSH_FMT(__VA_ARGS__);                                                             \
    } while (0)
#define TH_LOG_ALWAYSLN(...)                                                                       \
    do {                                                                                           \
        Serial.println(__VA_ARGS__);                                                               \
        TH_DIAG_PUSH_STR(__VA_ARGS__);                                                             \
    } while (0)
#else
#include <stdio.h>
#define TH_LOG_ALWAYSF(...)                                                                        \
    do {                                                                                           \
        printf(__VA_ARGS__);                                                                       \
    } while (0)
#define TH_LOG_ALWAYSLN(...)                                                                       \
    do {                                                                                           \
        puts(__VA_ARGS__);                                                                         \
    } while (0)
#endif
