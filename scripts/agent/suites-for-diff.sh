#!/usr/bin/env bash
# Map changed paths → system-e2e suite ids (union).
# Usage:
#   scripts/agent/suites-for-diff.sh              # working tree + commits vs origin/master
#   scripts/agent/suites-for-diff.sh --staged
#   scripts/agent/suites-for-diff.sh --base HEAD~3
#   scripts/agent/suites-for-diff.sh path/a path/b
# Env:
#   AGENT_SUITE_MAP     override suite-map.json path
#   AGENT_SUITES_JSON=1 print one JSON object instead of suite id list
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MAP="${AGENT_SUITE_MAP:-$ROOT/scripts/agent/suite-map.json}"
MODE="diff"
BASE_REF=""
PATHS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --staged) MODE="staged"; shift ;;
    --base)
      BASE_REF="${2:-}"
      [[ -n "$BASE_REF" ]] || { echo "--base requires a ref" >&2; exit 2; }
      shift 2
      ;;
    --help|-h)
      sed -n '2,14p' "$0"
      exit 0
      ;;
    *)
      PATHS+=("$1")
      shift
      ;;
  esac
done

if [[ ! -f "$MAP" ]]; then
  echo "suite-map missing: $MAP" >&2
  exit 1
fi

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

if [[ ${#PATHS[@]} -gt 0 ]]; then
  printf '%s\n' "${PATHS[@]}" >"$TMP"
else
  cd "$ROOT"
  case "$MODE" in
    staged)
      git diff --cached --name-only --diff-filter=ACMR >"$TMP" || true
      ;;
    diff)
      local_base=""
      if [[ -n "$BASE_REF" ]]; then
        local_base="$BASE_REF"
      elif git rev-parse --verify origin/master >/dev/null 2>&1; then
        local_base="$(git merge-base HEAD origin/master 2>/dev/null || echo origin/master)"
      else
        local_base="HEAD~1"
      fi
      {
        git diff --name-only --diff-filter=ACMR "${local_base}...HEAD" 2>/dev/null || true
        git diff --name-only --diff-filter=ACMR 2>/dev/null || true
        git ls-files --others --exclude-standard 2>/dev/null || true
      } | sed '/^$/d' | sort -u >"$TMP"
      ;;
  esac
fi

python3 - "$MAP" "$TMP" <<'PY'
import fnmatch
import json
import os
import sys

map_path, list_path = sys.argv[1], sys.argv[2]
with open(map_path, encoding="utf-8") as f:
    cfg = json.load(f)
with open(list_path, encoding="utf-8") as f:
    paths = [ln.strip() for ln in f if ln.strip()]

rules = cfg.get("rules") or []
suites = set()
needs_pwa = False
matched = []


def path_matches(glob: str, path: str) -> bool:
    variants = {
        glob,
        glob.replace("**/", ""),
        glob.replace("**/", "*/"),
    }
    for g in variants:
        if fnmatch.fnmatch(path, g):
            return True
    # Prefix directory rules like hub/**
    if glob.endswith("/**"):
        prefix = glob[:-3]
        if path == prefix or path.startswith(prefix + "/"):
            return True
    return False


for rule in rules:
    globs = rule.get("globs") or []
    hit = any(path_matches(g, p) for p in paths for g in globs)
    if not hit:
        continue
    matched.append(rule.get("note") or ",".join(globs[:2]))
    suites.update(rule.get("suites") or [])
    if rule.get("needsPwa"):
        needs_pwa = True

hubbish = any(p.startswith("hub/") or p.startswith("sim/") for p in paths)
if hubbish and not suites:
    suites.update(cfg.get("default_hub_suites") or ["nfc-lifecycle"])

ordered = sorted(suites)
as_json = bool(os.environ.get("AGENT_SUITES_JSON"))
if as_json:
    print(
        json.dumps(
            {
                "suites": ordered,
                "needsPwa": needs_pwa,
                "paths": paths,
                "matched": matched,
            }
        )
    )
else:
    if not paths:
        print("# no changed paths detected", file=sys.stderr)
    if matched:
        print("# matched: " + "; ".join(matched), file=sys.stderr)
    if needs_pwa:
        print("# needsPwa=1 for at least one matched rule", file=sys.stderr)
    print(" ".join(ordered))
PY
