#!/usr/bin/env bash
# Scaffold an evidence-backed experience entry (Harness²-style improvement library).
# Usage:
#   scripts/agent/experience-append.sh <domain> <slug> "One-line situation"
# Domains: hub | pwa | evo | harness | general
# Example:
#   scripts/agent/experience-append.sh hub cohort-deadline-no-reset \
#     "NFC finish must not reset shared Executing deadlineEpoch"
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DOMAIN="${1:-}"
SLUG="${2:-}"
SITUATION="${3:-}"

usage() {
  sed -n '2,10p' "$0" >&2
  exit 2
}

[[ -n "$DOMAIN" && -n "$SLUG" && -n "$SITUATION" ]] || usage

case "$DOMAIN" in
  hub|pwa|evo|harness|general) ;;
  *)
    echo "domain must be hub|pwa|evo|harness|general" >&2
    exit 2
    ;;
esac

# slug: lowercase kebab
if [[ ! "$SLUG" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "slug must be lowercase kebab-case: got '$SLUG'" >&2
  exit 2
fi

DIR="$ROOT/docs/agent-experience/$DOMAIN"
mkdir -p "$DIR"
STAMP="$(date -u +%Y%m%d)"
FILE="$DIR/${STAMP}-${SLUG}.md"

if [[ -e "$FILE" ]]; then
  echo "exists: $FILE" >&2
  exit 1
fi

cat >"$FILE" <<EOF
# ${SITUATION}

| Field | Value |
|-------|-------|
| **Date (UTC)** | ${STAMP} |
| **Domain** | ${DOMAIN} |
| **Suites (evidence)** | <!-- e.g. dual-quest, nfc-lifecycle --> |
| **Status** | draft — fill evidence before linking from INDEX |

## Situation

${SITUATION}

## Failure mode (what went wrong)

<!-- Trajectory / symptom. Cite hub log lines or report ids if available. -->

## Contrast / evidence

<!-- What Probe showed: suite red→green, or behavioral contrast between attempts. -->

- Suite reports: \`artifacts/system-e2e/report-<suite>.json\`
- Relevant logs:

## Adopted change

<!-- Harness file, skill, or product code change that is supported by evidence. -->

## Lesson (reusable)

<!-- When to apply; when NOT to apply. No task-specific trivia. -->

## Do not inherit blindly

Next tasks still start from base harness (AGENTS.md + skills on demand). Reuse
this lesson via Propose, not by pasting the whole prior patch.
EOF

INDEX="$ROOT/docs/agent-experience/INDEX.md"
if [[ -f "$INDEX" ]] && ! grep -q "${STAMP}-${SLUG}.md" "$INDEX"; then
  {
    echo ""
    echo "- [${DOMAIN}/${STAMP}-${SLUG}](./${DOMAIN}/${STAMP}-${SLUG}.md) — ${SITUATION} *(draft)*"
  } >>"$INDEX"
fi

echo "wrote $FILE"
echo "edit evidence, then set Status to adopted and refresh INDEX wording."
