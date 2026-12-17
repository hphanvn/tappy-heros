#!/usr/bin/env bash
# Refresh .agents/skills/pixelfx runtime + docs from patch-gg/pixelfx.
# Preserves the Hero-Forge SKILL.md wrapper.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
exec "$ROOT/scripts/agent/ensure-pixelfx.sh" --refresh
