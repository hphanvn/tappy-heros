#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ART="${SYSTEM_E2E_ART:-$ROOT/artifacts/system-e2e}"

stop_pidfile() {
  local f="$1"
  if [[ -f "$f" ]]; then
    local pid
    pid="$(cat "$f" || true)"
    if [[ -n "${pid:-}" ]] && kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
      sleep 0.5
      kill -9 "$pid" 2>/dev/null || true
    fi
    rm -f "$f"
  fi
}

stop_pidfile "$ART/pwa.pid"
stop_pidfile "$ART/household-do.pid"
stop_pidfile "$ART/hub-sim.pid"
stop_pidfile "$ART/mosquitto.pid"
stop_pidfile "$ART/xvfb.pid"
echo "[system-e2e] stack stopped"
