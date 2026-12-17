#!/usr/bin/env bash
# Refresh .agents/skills/ui-ux-pro-max from nextlevelbuilder/ui-ux-pro-max-skill.
# Preserves the Hero-Forge SKILL.md wrapper.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="$REPO_ROOT/.agents/skills/ui-ux-pro-max"
CACHE="${UI_UX_CACHE:-/tmp/ui-ux-pro-max-skill}"
REPO_URL="${UI_UX_REPO:-https://github.com/nextlevelbuilder/ui-ux-pro-max-skill.git}"
REF="${SYNC_UI_UX_REF:-HEAD}"

if [[ ! -f "$DEST/SKILL.md" ]]; then
  echo "[ui-ux-pro-max] missing $DEST/SKILL.md" >&2
  exit 1
fi

echo "[ui-ux-pro-max] syncing $REPO_URL ($REF) → $DEST"
if [[ -d "$CACHE/.git" ]]; then
  git -C "$CACHE" fetch --depth 1 origin "$REF"
  git -C "$CACHE" reset --hard FETCH_HEAD
else
  rm -rf "$CACHE"
  git clone --depth 1 "$REPO_URL" "$CACHE"
  if [[ "$REF" != "HEAD" ]]; then
    git -C "$CACHE" fetch --depth 1 origin "$REF"
    git -C "$CACHE" reset --hard FETCH_HEAD
  fi
fi

WRAPPER="$(mktemp)"
cp -f "$DEST/SKILL.md" "$WRAPPER"

rm -rf "$DEST/data" "$DEST/scripts" "$DEST/templates" "$DEST/references"
cp -a "$CACHE/src/ui-ux-pro-max/data" "$DEST/data"
cp -a "$CACHE/src/ui-ux-pro-max/scripts" "$DEST/scripts"
cp -a "$CACHE/src/ui-ux-pro-max/templates" "$DEST/templates"
cp -a "$CACHE/.claude/skills/ui-ux-pro-max/references" "$DEST/references"
cp -f "$CACHE/.claude/skills/ui-ux-pro-max/SKILL.md" "$DEST/UPSTREAM_SKILL.md"
cp -f "$CACHE/LICENSE" "$DEST/LICENSE"
cp -f "$WRAPPER" "$DEST/SKILL.md"
rm -f "$WRAPPER"

find "$DEST" -type d -name '__pycache__' -print0 | xargs -0 rm -rf 2>/dev/null || true
find "$DEST" -name '*.pyc' -delete 2>/dev/null || true

COMMIT="$(git -C "$CACHE" rev-parse HEAD)"
SHORT="$(git -C "$CACHE" rev-parse --short HEAD)"
NOW="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
python3 - "$DEST/UPSTREAM.json" "$COMMIT" "$SHORT" "$NOW" <<'PY'
import json, sys
path, commit, short, now = sys.argv[1:5]
data = {
  "repo": "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
  "commit": commit,
  "short": short,
  "fetched_at_utc": now,
  "paths_vendored": [
    "src/ui-ux-pro-max/data",
    "src/ui-ux-pro-max/scripts",
    "src/ui-ux-pro-max/templates",
    ".claude/skills/ui-ux-pro-max/references",
    ".claude/skills/ui-ux-pro-max/SKILL.md → UPSTREAM_SKILL.md",
  ],
  "not_vendored": [
    "cli/", "projects/", "preview/", "stack/",
    ".claude/skills/{brand,design,design-system,ui-styling,banner-design,slides}",
  ],
}
open(path, "w", encoding="utf-8").write(json.dumps(data, indent=2) + "\n")
print(f"[ui-ux-pro-max] pinned {short} ({commit[:12]}…) @ {now}")
PY

python3 "$DEST/scripts/search.py" "claymorphism" --domain style >/dev/null
echo "[ui-ux-pro-max] ready: $DEST"
