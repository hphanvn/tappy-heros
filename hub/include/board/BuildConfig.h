// =============================================================================
// Tappy Heroes — Build configuration (dev / release / factory)
// =============================================================================
#pragma once

// TH_BUILD_DEV:
//   1 (default) — development: verbose Serial + USB CLI
//   0           — release: debug logs compiled out, USB CLI off
// Override from PlatformIO (see platformio.ini envs).
#ifndef TH_BUILD_DEV
#define TH_BUILD_DEV 1
#endif

// TH_FACTORY_WIPE_NVS:
//   1 — full NVS erase on first boot of each factory Build+Upload
//       (Wi-Fi SSID, owner pair, MQTT NVS), then seed compile-time MQTT defaults.
//   0 — keep existing NVS (normal field builds).
#ifndef TH_FACTORY_WIPE_NVS
#define TH_FACTORY_WIPE_NVS 0
#endif

// Wipe token: must change for a factory reflash to clear Wi-Fi again.
// Factory PlatformIO builds inject a unique TH_FACTORY_WIPE_ID every pio run
// (scripts/pio_factory_wipe_id.py) so incremental uploads still wipe once.
// Fallback is the compile stamp. Reboots of the same binary keep SoftAP/pair data.
#if TH_FACTORY_WIPE_NVS
#  ifndef TH_FACTORY_WIPE_ID
#    define TH_FACTORY_WIPE_ID (__DATE__ " " __TIME__)
#  endif
#else
#  ifndef TH_FACTORY_WIPE_ID
#    define TH_FACTORY_WIPE_ID "none"
#  endif
#endif

#define TH_IS_DEV     (TH_BUILD_DEV)
#define TH_IS_RELEASE (!TH_BUILD_DEV)

// Canonical CalVer YYYY.MM.DD.HHMM — PlatformIO pre-script overrides this at build time.
#ifndef TH_FIRMWARE_VERSION
#define TH_FIRMWARE_VERSION "2026.01.01.0000"
#endif

#if TH_FACTORY_WIPE_NVS && TH_BUILD_DEV
#define TH_BUILD_NAME "FACTORY-DEV"
#elif TH_FACTORY_WIPE_NVS
#define TH_BUILD_NAME "FACTORY-RELEASE"
#elif TH_BUILD_DEV
#define TH_BUILD_NAME "DEV"
#else
#define TH_BUILD_NAME "RELEASE"
#endif
