#!/usr/bin/env bash
# Cloud Agent / environment-build install — idempotent, must exit.
# Prepares companion PWA deps + hub simulator for System E2E (local Mosquitto; no EMQX secrets).
set -euo pipefail

cd /workspace

export DEBIAN_FRONTEND=noninteractive

echo "[cloud-agent-install] apt packages"
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends \
  cmake g++ build-essential libstdc++-14-dev \
  libsdl2-dev pkg-config libpaho-mqtt-dev libssl-dev \
  xvfb xdotool mosquitto mosquitto-clients \
  python3-xlib python3-pil curl \
  libsdl2-2.0-0 libpaho-mqtt1.3

# Prefer g++ over clang as c++ (some images symlink c++ → clang without libstdc++ link paths).
export CC="${CC:-gcc}"
export CXX="${CXX:-g++}"

echo "[cloud-agent-install] companion PWA npm ci"
if [[ -f app/package-lock.json ]]; then
  (cd app && npm ci)
else
  (cd app && npm install)
fi

echo "[cloud-agent-install] build hub simulator"
cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_CXX_COMPILER="$CXX" -DCMAKE_C_COMPILER="$CC"
cmake --build sim/build -j"$(nproc)"
test -x sim/build/tappyheroes_hub_sim

echo "[cloud-agent-install] done"
