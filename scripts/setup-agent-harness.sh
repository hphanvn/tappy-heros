#!/usr/bin/env bash
# One-command setup for Antigravity & Cursor zero-regression harness
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "[1/3] Ensuring pre-commit hook is active..."
mkdir -p "$ROOT/.git/hooks"
cp -f "$ROOT/scripts/git-hooks/pre-commit" "$ROOT/.git/hooks/pre-commit"
chmod +x "$ROOT/.git/hooks/pre-commit" "$ROOT/scripts/agent/check-invariants.sh" 2>/dev/null || true

echo "[2/3] Checking Node.js runtime..."
if ! command -v node >/dev/null 2>&1; then
  echo "::error::Node.js is required for invariant pre-flight checks."
  exit 1
fi

echo "[3/3] Running initial pre-flight check..."
node "$ROOT/scripts/agent/check-invariants.mjs"

echo "✔ Harness setup complete! Antigravity & Cursor are fully locked to invariant protection."

