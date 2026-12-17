# Hub firmware (ESP32-S3)

PlatformIO project roots are configured in the repo-level `platformio.ini`:

| Path | Role |
| :--- | :--- |
| `hub/src/main.cpp` | Arduino `setup` / `loop`, FreeRTOS task wiring |
| `hub/src/app/` | Application layer (`TappyHeroesCoordinator`, catalogs) |
| `hub/src/adapters/` | MQTT, OTA, I2S audio, security adapters |
| `hub/src/assets/` | LVGL image & audio banks (splash, loading, messy_monster, mystery_hero, nest_buddy_*, cheer_bank, encourage_bank) |
| `hub/include/domain/` | Pure domain types (quests, bands, evolution, heroes, ledger) |
| `hub/include/hal/` | Hardware ports (`IDisplayEngine`, `INfcReader`, …) |
| `hub/include/app/` | App state, queues, scheduler, coordinator API |
| `hub/include/adapters/` | Adapter headers + `scenes/` LVGL UI |
| `hub/include/board/` | Pinout, display config, audio/NFC helpers |
| `hub/include/assets/` | `screen_assets.h`, `nest_buddy_assets.h`, `boss_assets.h`, `mystery_hero_assets.h`, `cheer_sounds.h`, `encourage_sounds.h`, `incompetech_sfx.h` (Kevin MacLeod CC BY stingers) |
| `hub/include/lv_conf.h` | LVGL config (`LV_CONF_INCLUDE_SIMPLE`) |
| `hub/test/` | Native (`test_native_*`) and on-device (`test_embedded_*`) tests |

## Build

```bash
# DEV (default) — verbose Serial via TH_LOG*
pio run -e wt32-sc01-plus
pio test -e native

# RELEASE — debug logs compiled out
pio run -e wt32-sc01-plus-release

# Hardware bring-up sketch
pio run -e hw-test
```

Logging: prefer `TH_LOGF` / `TH_LOGLN` / `TH_LOG` (gated by `TH_BUILD_DEV`).
Boot identity uses `TH_LOG_ALWAYS*` so the firmware banner remains visible in release.

## Kid UX

Screen copy, color meaning, motion, and non-negotiables for the 480×320 toy UI:
[`docs/tech-design/hub-kid-ux.md`](../docs/tech-design/hub-kid-ux.md).
