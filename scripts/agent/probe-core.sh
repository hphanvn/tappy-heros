#!/usr/bin/env bash
# Probe the core glass/MQTT suite set (G6). One-shot wrapper around probe-suite.sh.
# Usage:
#   scripts/agent/probe-core.sh
#   SKIP_SIM_BUILD=1 scripts/agent/probe-core.sh
# Suite list: scripts/agent/core-suites.txt (keep aligned with PR system-e2e).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
LIST="$ROOT/scripts/agent/core-suites.txt"

if [[ ! -f "$LIST" ]]; then
  echo "missing $LIST" >&2
  exit 2
fi

SUITES=()
while IFS= read -r line || [[ -n "$line" ]]; do
  # strip comments / blank
  line="${line%%#*}"
  line="$(echo "$line" | tr -d '[:space:]')"
  [[ -z "$line" ]] && continue
  SUITES+=("$line")
done <"$LIST"

if [[ ${#SUITES[@]} -eq 0 ]]; then
  echo "no suites in $LIST" >&2
  exit 2
fi

echo "[probe-core] ${SUITES[*]}"
exec "$ROOT/scripts/agent/probe-suite.sh" "${SUITES[@]}"
