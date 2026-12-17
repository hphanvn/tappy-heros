#!/usr/bin/env bash
# Fast zero-regression & anti-erosion invariant pre-flight check.
# Exit 0 if invariants hold; Exit 1 if test erosion or hard contract breakage detected.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
exec node "$ROOT/scripts/agent/check-invariants.mjs" "$@"

