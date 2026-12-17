#!/usr/bin/env bash
# One-shot system-e2e Probe: ensure sim built, start stack, run suite(s), stop, show reports.
# Usage:
#   scripts/agent/probe-suite.sh dual-quest
#   scripts/agent/probe-suite.sh nfc-lifecycle dual-quest
#   scripts/agent/probe-suite.sh --from-diff          # suites-for-diff.sh then probe
#   SYSTEM_E2E_WITH_PWA=1 scripts/agent/probe-suite.sh pwa-smoke
# Env:
#   SKIP_SIM_BUILD=1   skip cmake build if binary already exists
#   KEEP_STACK=1       do not stop-stack on exit (debug)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

FROM_DIFF=0
SUITES=()
while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-diff) FROM_DIFF=1; shift ;;
    --help|-h)
      sed -n '2,12p' "$0"
      exit 0
      ;;
    *)
      SUITES+=("$1")
      shift
      ;;
  esac
done

if [[ "$FROM_DIFF" -eq 1 ]]; then
  # suites-for-diff prints ids on stdout; comments on stderr
  mapped="$("$ROOT/scripts/agent/suites-for-diff.sh" 2>/dev/null || true)"
  # shellcheck disable=SC2206
  for s in $mapped; do
    [[ -n "$s" ]] && SUITES+=("$s")
  done
fi

if [[ ${#SUITES[@]} -eq 0 ]]; then
  echo "usage: $0 [--from-diff] <suiteId> [suiteId…]" >&2
  echo "list: (cd app && node ./e2e/system/run-suite.mjs --list)" >&2
  exit 2
fi

DEDUPED=()
declare -A SEEN=()
for s in "${SUITES[@]}"; do
  [[ -n "${SEEN[$s]:-}" ]] && continue
  SEEN[$s]=1
  DEDUPED+=("$s")
done
SUITES=("${DEDUPED[@]}")

export SYSTEM_E2E_ART="${SYSTEM_E2E_ART:-$ROOT/artifacts/system-e2e}"
export SYSTEM_E2E_DISPLAY="${SYSTEM_E2E_DISPLAY:-${DISPLAY:-:99}}"
mkdir -p "$SYSTEM_E2E_ART"

NEEDS_PWA="${SYSTEM_E2E_WITH_PWA:-0}"
if [[ "$NEEDS_PWA" != "1" ]]; then
  if python3 - "$ROOT/scripts/system-e2e/suites.json" "${SUITES[@]}" <<'PY'
import json, sys
catalog = {s["id"]: s for s in json.load(open(sys.argv[1]))["suites"]}
sys.exit(0 if any(catalog.get(sid, {}).get("needsPwa") for sid in sys.argv[2:]) else 1)
PY
  then
    NEEDS_PWA=1
  else
    NEEDS_PWA=0
  fi
fi
export SYSTEM_E2E_WITH_PWA="$NEEDS_PWA"

SIM_BIN="$ROOT/sim/build/tappyheroes_hub_sim"
if [[ "${SKIP_SIM_BUILD:-0}" == "1" ]]; then
  if [[ ! -x "$SIM_BIN" ]]; then
    echo "[probe] SKIP_SIM_BUILD=1 but missing $SIM_BIN" >&2
    exit 1
  fi
else
  echo "[probe] building hub simulator…"
  cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release \
    -DCMAKE_CXX_COMPILER="${CXX:-g++}" -DCMAKE_C_COMPILER="${CC:-gcc}"
  cmake --build sim/build -j"$(nproc)"
fi
test -x "$SIM_BIN"

STARTED=0
cleanup() {
  if [[ "${KEEP_STACK:-0}" == "1" ]]; then
    echo "[probe] KEEP_STACK=1 — leaving stack up"
    return
  fi
  if [[ "$STARTED" -eq 1 ]]; then
    echo "[probe] stopping stack…"
    "$ROOT/scripts/system-e2e/stop-stack.sh" || true
  fi
}
trap cleanup EXIT

echo "[probe] suites=${SUITES[*]} WITH_PWA=$SYSTEM_E2E_WITH_PWA ART=$SYSTEM_E2E_ART"
"$ROOT/scripts/system-e2e/start-stack.sh"
STARTED=1

FAIL=0
for suite in "${SUITES[@]}"; do
  echo "[probe] running $suite …"
  if (cd "$ROOT/app" && node ./e2e/system/run-suite.mjs "$suite"); then
    echo "[probe] OK $suite → $SYSTEM_E2E_ART/report-${suite}.json"
  else
    echo "[probe] FAIL $suite" >&2
    FAIL=1
  fi
done

if [[ "$FAIL" -ne 0 ]]; then
  echo "[probe] one or more suites failed; see $SYSTEM_E2E_ART" >&2
  exit 1
fi
echo "[probe] all green: ${SUITES[*]}"
