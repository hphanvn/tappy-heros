#!/usr/bin/env bash
# Start Mosquitto + hub simulator (+ optional Vite PWA) for system-e2e suites.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ART="${SYSTEM_E2E_ART:-$ROOT/artifacts/system-e2e}"
DISPLAY_NUM="${SYSTEM_E2E_DISPLAY:-:99}"
WITH_PWA="${SYSTEM_E2E_WITH_PWA:-0}"
HUB_BIN="${SYSTEM_E2E_HUB_BIN:-$ROOT/sim/build/tappyheroes_hub_sim}"
MQTT_CONF="${SYSTEM_E2E_MQTT_CONF:-$ROOT/scripts/system-e2e/mosquitto.conf}"

mkdir -p "$ART" "$HOME/.tappyheroes-hub-sim-ci"
rm -rf "$HOME/.tappyheroes-hub-sim-ci"/*
export DISPLAY="$DISPLAY_NUM"
export HUB_MQTT_BROKER_URL="${HUB_MQTT_BROKER_URL:-tcp://127.0.0.1:1883}"
export HUB_MQTT_USERNAME="${HUB_MQTT_USERNAME:-sim}"
export HUB_MQTT_PASSWORD="${HUB_MQTT_PASSWORD:-sim}"
export HUB_SIM_HUB_ID="${HUB_SIM_HUB_ID:-HF-HUB-SIMULATOR01}"
export HUB_SIM_HOUSEHOLD_ID="${HUB_SIM_HOUSEHOLD_ID:-hh-1}"
# Point sim storage at a CI-scoped dir (override home default via symlink/copy if needed).
export HOME_SIM_DIR="$HOME/.tappyheroes-hub-sim-ci"

echo "[system-e2e] ART=$ART DISPLAY=$DISPLAY WITH_PWA=$WITH_PWA"

if ! command -v Xvfb >/dev/null; then
  echo "Xvfb required" >&2
  exit 1
fi
if [[ ! -x "$HUB_BIN" ]]; then
  echo "Hub sim binary missing: $HUB_BIN" >&2
  exit 1
fi

# Fresh Xvfb
if [[ -f /tmp/.X99-lock ]]; then
  sudo rm -f /tmp/.X99-lock || rm -f /tmp/.X99-lock || true
fi
Xvfb "$DISPLAY" -screen 0 1280x800x24 -ac +extension GLX +render -noreset \
  >"$ART/xvfb.log" 2>&1 &
echo $! >"$ART/xvfb.pid"
sleep 1

# Mosquitto — Ubuntu's apt package enables mosquitto.service which binds :1883
# without websockets. That makes our second instance fail with "Address already
# in use", leaving :9001 dead and every suite on ECONNREFUSED.
if command -v systemctl >/dev/null 2>&1; then
  sudo systemctl stop mosquitto 2>/dev/null || true
  sudo systemctl disable mosquitto 2>/dev/null || true
fi
fuser -k 1883/tcp 9001/tcp >/dev/null 2>&1 || true
sleep 0.3

mosquitto -c "$MQTT_CONF" >"$ART/mosquitto.log" 2>&1 &
echo $! >"$ART/mosquitto.pid"

# Wait until BOTH TCP MQTT and WebSocket listeners are accepting connections.
mqtt_port_up() {
  local port="$1"
  if command -v mosquitto_pub >/dev/null 2>&1 && [[ "$port" == "1883" ]]; then
    mosquitto_pub -h 127.0.0.1 -p 1883 -t 'system-e2e/health' -m ok -q 0 >/dev/null 2>&1
    return $?
  fi
  (echo >/dev/tcp/127.0.0.1/"$port") >/dev/null 2>&1
}
for i in $(seq 1 40); do
  if mqtt_port_up 1883 && mqtt_port_up 9001; then
    echo "[system-e2e] mosquitto ready (1883 + 9001/ws)"
    break
  fi
  if ! kill -0 "$(cat "$ART/mosquitto.pid")" 2>/dev/null; then
    echo "[system-e2e] mosquitto died — log:" >&2
    cat "$ART/mosquitto.log" >&2 || true
    exit 1
  fi
  sleep 0.25
done
if ! mqtt_port_up 1883 || ! mqtt_port_up 9001; then
  echo "[system-e2e] mosquitto listeners not ready — log:" >&2
  cat "$ART/mosquitto.log" >&2 || true
  ss -ltnp 2>/dev/null | grep -E '1883|9001' >&2 || netstat -ltnp 2>/dev/null | grep -E '1883|9001' >&2 || true
  exit 1
fi

# Hub sim (line-buffered logs). Sim stores under ~/.tappyheroes-hub-sim — redirect via symlink.
rm -rf "$HOME/.tappyheroes-hub-sim"
ln -sfn "$HOME_SIM_DIR" "$HOME/.tappyheroes-hub-sim"
stdbuf -oL -eL "$HUB_BIN" >"$ART/hub-sim.log" 2>&1 &
echo $! >"$ART/hub-sim.pid"

# Wait for Pair QR / MQTT connect
for i in $(seq 1 40); do
  if grep -q 'Pair QR:' "$ART/hub-sim.log" 2>/dev/null; then
    echo "[system-e2e] hub sim ready"
    break
  fi
  if ! kill -0 "$(cat "$ART/hub-sim.pid")" 2>/dev/null; then
    echo "[system-e2e] hub sim died — log:" >&2
    tail -80 "$ART/hub-sim.log" >&2 || true
    exit 1
  fi
  sleep 0.5
done
grep -q 'Pair QR:' "$ART/hub-sim.log" || {
  echo "[system-e2e] timeout waiting for Pair QR" >&2
  tail -80 "$ART/hub-sim.log" >&2 || true
  exit 1
}

if [[ "$WITH_PWA" == "1" ]]; then
  cd "$ROOT"
  HOUSEHOLD_DO_PORT="${HOUSEHOLD_DO_PORT:-8788}"
  fuser -k "${HOUSEHOLD_DO_PORT}/tcp" >/dev/null 2>&1 || true
  sleep 0.2
  HOUSEHOLD_DO_PORT="$HOUSEHOLD_DO_PORT" node "$ROOT/scripts/system-e2e/local-household-do.mjs" >"$ART/household-do.log" 2>&1 &
  echo $! >"$ART/household-do.pid"
  for i in $(seq 1 40); do
    if curl -sf "http://127.0.0.1:${HOUSEHOLD_DO_PORT}/health" >/dev/null; then
      echo "[system-e2e] household-do ready (:${HOUSEHOLD_DO_PORT})"
      break
    fi
    if ! kill -0 "$(cat "$ART/household-do.pid")" 2>/dev/null; then
      echo "[system-e2e] household-do died — log:" >&2
      cat "$ART/household-do.log" >&2 || true
      exit 1
    fi
    sleep 0.2
  done
  curl -sf "http://127.0.0.1:${HOUSEHOLD_DO_PORT}/health" >/dev/null || {
    echo "[system-e2e] household-do failed to start" >&2
    cat "$ART/household-do.log" >&2 || true
    exit 1
  }

  cd "$ROOT/app"
  # Local broker for Vite (must exist before dev server starts).
  # Only rewrite when contents change — Vite restarts on every .env.local touch.
  ENV_LOCAL_CONTENT=$'VITE_TH_BUILD=dev\nVITE_MQTT_BROKER_URL=ws://127.0.0.1:9001/mqtt\nVITE_MQTT_USERNAME=sim\nVITE_MQTT_PASSWORD=sim\nVITE_MQTT_REQUIRE_AUTH=false\n'
  if [[ ! -f "$ROOT/app/.env.local" ]] || ! printf '%s' "$ENV_LOCAL_CONTENT" | cmp -s - "$ROOT/app/.env.local"; then
    printf '%s' "$ENV_LOCAL_CONTENT" >"$ROOT/app/.env.local"
  fi
  # Free the port if a stray Vite is holding it (otherwise Vite binds :5174+ and harness
  # still curls :5173 — serving a stale app without the suite's .env.local MQTT).
  pkill -f 'vite --mode development --host 127.0.0.1 --port 517' >/dev/null 2>&1 || true
  fuser -k 5173/tcp 5174/tcp 5175/tcp 5176/tcp >/dev/null 2>&1 || true
  sleep 0.5
  npm run dev -- --host 127.0.0.1 --port 5173 --strictPort >"$ART/pwa.log" 2>&1 &
  echo $! >"$ART/pwa.pid"
  for i in $(seq 1 60); do
    if curl -sf "http://127.0.0.1:5173/" >/dev/null; then
      # Prefer the log line that proves we bound 5173 (not a bumped port).
      if grep -q 'http://127.0.0.1:5173' "$ART/pwa.log" 2>/dev/null || \
         grep -q 'Local:.*5173' "$ART/pwa.log" 2>/dev/null; then
        echo "[system-e2e] PWA ready"
        break
      fi
      # Still answering on 5173 — good enough.
      echo "[system-e2e] PWA ready"
      break
    fi
    sleep 0.5
  done
  curl -sf "http://127.0.0.1:5173/" >/dev/null || {
    echo "[system-e2e] PWA failed to start" >&2
    tail -80 "$ART/pwa.log" >&2 || true
    exit 1
  }
fi

echo "[system-e2e] stack up"
