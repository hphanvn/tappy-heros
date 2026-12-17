# Tappy Heroes — Hub Window Simulator

> **Hard rule for agents:** hub code changes are not complete until the matching [`scripts/system-e2e`](../scripts/system-e2e/README.md) suites pass on this binary. See [`AGENTS.md`](../AGENTS.md) · probe via [`scripts/agent/probe-suite.sh`](../scripts/agent/probe-suite.sh).

Desktop host that **reuses the same hub LVGL UI** (`LvglDisplayAdapter`, scene headers, compiled assets) so the 480×320 glass can be driven from a window. Mouse clicks are fed into LVGL as pointer presses — the same path as FT5x06 capacitive taps on the WT32-SC01 Plus.

## What is shared vs stubbed

| Shared (hub C/C++) | Stubbed for desktop |
| --- | --- |
| `adapters/scenes/*` + `LvglDisplayAdapter` | `Arduino.h` → `millis()` / `delay()` |
| `TappyHeroesCoordinator` (claim / sync / NFC) | `board/DisplayConfig.h` → brightness-only `LGFX` |
| `hub/src/assets/*.c` image packs | SDL2 window + mouse → LVGL pointer |
| `HeroCatalog` / domain / AppState | `SimMqttCloudAdapter` (Paho MQTTS) |
| Same EMQX topics as firmware | `SimFileStorage`, `SimNfcReader`, silent audio |

### Live PWA sync

The simulator connects with **MQTTS** to the same EMQX Cloud broker as the companion app, then:

1. Shows **Pair QR** (`https://app.kiddoji.com/setup?hub_id=…&nonce=…`) if unpaired  
2. Accepts `HUB_CLAIM` from the PWA  
3. Publishes `SYNC_REQUEST` and applies `HOUSEHOLD_STATE_SYNC`  
4. Keyboard **`N`** injects the next registered Quest Band UID (cycles the registry for dual-quest). Digits **`1`…`8`** inject a specific band index.

```bash
cp sim/mqtt.env.example sim/mqtt.env   # fill HUB_MQTT_USERNAME / PASSWORD
# or: export HUB_MQTT_USERNAME=… HUB_MQTT_PASSWORD=…
./sim/build/tappyheroes_hub_sim
```

For **local/CI system tests** without EMQX Cloud, point at a local Mosquitto broker
(`tcp://127.0.0.1:1883`) — see [`scripts/system-e2e/README.md`](../scripts/system-e2e/README.md).
The sim attaches TLS options only for `ssl://` URIs so plain TCP brokers work.

## Controls

| Input | Action |
| --- | --- |
| Mouse click | Glass tap |
| `N` | Simulate NFC Quest Band (cycles registry UIDs) |
| `1`…`8` | Inject band registry index 0…7 |
| `L` | Loading / Idle |
| `O` | Collection for focused/first kid (same path as name tap) |
| `B` | Back from Collection → household |
| `D` | Dashboard |
| `C` / `E` / `X` | Celebration / Evolve / Quest Executing |
| `P` / `W` | Pair QR / SoftAP setup |
| `H` | Refresh stock dragon (Ignis) buddy art |
| `Esc` / `Q` | Quit |

## Build

Requires **CMake ≥ 3.16**, a C++17 compiler, and **SDL2**.

### Windows (MSVC + vcpkg)

```bat
vcpkg install sdl2:x64-windows
cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release ^
  -DCMAKE_TOOLCHAIN_FILE=%VCPKG_ROOT%/scripts/buildsystems/vcpkg.cmake
cmake --build sim/build --config Release
sim\build\Release\tappyheroes_hub_sim.exe
```

### Windows (MSYS2 / MinGW)

```bash
pacman -S mingw-w64-x86_64-SDL2 mingw-w64-x86_64-cmake mingw-w64-x86_64-gcc
cmake -S sim -B sim/build -G "MinGW Makefiles" -DCMAKE_BUILD_TYPE=Release
cmake --build sim/build -j
./sim/build/tappyheroes_hub_sim.exe
```

### Linux

```bash
sudo apt install libsdl2-dev cmake g++
cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release
cmake --build sim/build -j
./sim/build/tappyheroes_hub_sim
```

The window is scaled **2×** (960×640) with nearest-neighbor filtering so pixels match the hub panel.

## CI

GitHub Actions builds the simulator on every push / PR (`hub-sim` job in `.github/workflows/ci.yml`), in parallel with the ESP32 firmware job, and uploads `tappyheroes_hub_sim` as an artifact.
