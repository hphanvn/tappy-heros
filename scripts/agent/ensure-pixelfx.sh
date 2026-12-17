#!/usr/bin/env bash
# Resolve PixelFX runtime for .agents/skills/pixelfx (list/render/new).
# Prefers the vendored skill runtime; use --refresh to pull upstream into it
# (or into $PIXELFX_ROOT when overridden).
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
VENDORED="$REPO_ROOT/.agents/skills/pixelfx/runtime"
REPO_URL="${PIXELFX_REPO:-https://github.com/patch-gg/pixelfx.git}"
REFRESH=0

for arg in "$@"; do
  case "$arg" in
    --refresh|-u|--update) REFRESH=1 ;;
    -h|--help)
      echo "Usage: $0 [--refresh]"
      echo "  Prefers vendored runtime at .agents/skills/pixelfx/runtime"
      echo "  PIXELFX_ROOT=… overrides destination (default: vendored)"
      exit 0
      ;;
  esac
done

ROOT="${PIXELFX_ROOT:-$VENDORED}"

sync_into() {
  local dest="$1"
  local cache="${PIXELFX_CACHE:-/tmp/pixelfx}"
  echo "[pixelfx] refreshing upstream → $dest"
  if [[ -d "$cache/.git" ]]; then
    git -C "$cache" fetch --depth 1 origin HEAD
    git -C "$cache" reset --hard FETCH_HEAD
  else
    rm -rf "$cache"
    git clone --depth 1 "$REPO_URL" "$cache"
  fi
  mkdir -p "$dest"
  rm -rf "$dest/src" "$dest/tools"
  cp -a "$cache/src" "$dest/src"
  cp -a "$cache/tools" "$dest/tools"
  cp -f "$cache/package.json" "$dest/package.json"
  cp -f "$cache/LICENSE" "$dest/LICENSE"

  # When refreshing the skill tree, also refresh docs + pins
  if [[ "$dest" == "$VENDORED" ]]; then
    local skill="$REPO_ROOT/.agents/skills/pixelfx"
    cp -f "$cache/docs/AUTHORING.md" "$skill/docs/AUTHORING.md"
    cp -f "$cache/docs/CATALOG.md" "$skill/docs/CATALOG.md"
    cp -f "$cache/skills/pixelfx/SKILL.md" "$skill/UPSTREAM_SKILL.md"
    cp -f "$cache/NOTICE.md" "$skill/NOTICE.upstream.md"
    local commit short ver now
    commit="$(git -C "$cache" rev-parse HEAD)"
    short="$(git -C "$cache" rev-parse --short HEAD)"
    ver="$(node -p "require('$cache/package.json').version")"
    now="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    python3 - "$skill/UPSTREAM.json" "$commit" "$short" "$ver" "$now" <<'PY'
import json, sys
path, commit, short, ver, now = sys.argv[1:6]
open(path, "w", encoding="utf-8").write(json.dumps({
  "repo": "https://github.com/patch-gg/pixelfx",
  "commit": commit,
  "short": short,
  "version": ver,
  "fetched_at_utc": now,
  "paths_vendored": [
    "skills/pixelfx/SKILL.md → UPSTREAM_SKILL.md",
    "docs/AUTHORING.md",
    "docs/CATALOG.md",
    "src/ → runtime/src/",
    "tools/ → runtime/tools/",
    "package.json → runtime/package.json",
    "LICENSE → runtime/LICENSE",
  ],
  "not_vendored": ["docs/readme/", "gallery/", ".git/"],
}, indent=2) + "\n")
print(f"[pixelfx] pinned {short} v{ver} @ {now}")
PY
  fi
}

if [[ "$REFRESH" -eq 1 ]]; then
  sync_into "$ROOT"
elif [[ ! -f "$ROOT/tools/render.mjs" ]]; then
  if [[ "$ROOT" == "$VENDORED" ]]; then
    echo "[pixelfx] vendored runtime missing; cloning into $ROOT" >&2
    sync_into "$ROOT"
  else
    echo "[pixelfx] cloning $REPO_URL → $ROOT"
    rm -rf "$ROOT"
    git clone --depth 1 "$REPO_URL" "$ROOT"
  fi
else
  echo "[pixelfx] using $ROOT"
fi

if [[ ! -f "$ROOT/tools/render.mjs" ]]; then
  echo "[pixelfx] missing tools/render.mjs under $ROOT" >&2
  exit 1
fi

echo "[pixelfx] ready: PIXELFX_ROOT=$ROOT"
echo "[pixelfx] try: node \"$ROOT/tools/list.mjs\" sparkle"
# Export-friendly last line for eval
echo "$ROOT"
