# =============================================================================
# Tappy Heroes — PlatformIO Pre-Build Script
#
# Canonical hub firmware version (CalVer, parent-readable):
#   YYYYMMDD.HHMM.BUILD#
# Example: 20261029.2205.105
#
# Automatically syncs local build number with GitHub Actions CI runs via `gh` CLI
# or falls back to GITHUB_RUN_NUMBER / OTA_BUILD_NUMBER / BUILD_NUMBER / git commit offset.
#
# Override (CI / OTA deploy — MUST match manifest.version):
#   export TH_FIRMWARE_VERSION=20261029.2205.105
# =============================================================================
Import("env")

import json
import os
import re
import subprocess
from datetime import datetime

# Accept both YYYYMMDD.HHMM.BUILD# (canonical) and legacy dotted formats
VERSION_RE = re.compile(r"^(\d{4}\.?\d{1,2}\.?\d{1,2})[.-](\d{1,4})(?:[.-](\d+))?$")


def detect_ci_run_number() -> int:
    """Detect current/next GitHub Actions OTA build number."""
    env_run = (
        os.environ.get("GITHUB_RUN_NUMBER")
        or os.environ.get("OTA_BUILD_NUMBER")
        or os.environ.get("BUILD_NUMBER")
    )
    if env_run and env_run.isdigit():
        return int(env_run)

    # Try querying the GitHub CLI if installed and authenticated
    try:
        out = subprocess.check_output(
            ["gh", "run", "list", "--workflow=ota-deploy.yml", "--limit", "1", "--json", "number"],
            stderr=subprocess.DEVNULL,
            timeout=3,
        )
        data = json.loads(out.decode("utf-8"))
        if data and isinstance(data, list) and "number" in data[0]:
            return int(data[0]["number"])
    except Exception:
        pass

    # Fallback: estimate from git rev-list
    try:
        count_out = subprocess.check_output(
            ["git", "rev-list", "--count", "HEAD"], stderr=subprocess.DEVNULL, timeout=2
        )
        count = int(count_out.decode("utf-8").strip())
        # git commits is ~506 while CI run number is ~109 (offset ~397)
        est = max(1, count - 397)
        return est
    except Exception:
        pass

    return 109


def default_calver() -> str:
    # Format: YYYYMMDD.HHMM.BUILD# (e.g. 20261029.2205.105)
    now = datetime.now()
    date_part = now.strftime("%Y%m%d")
    time_part = now.strftime("%H%M")
    build_num = detect_ci_run_number()
    return f"{date_part}.{time_part}.{build_num}"


raw = (
    os.environ.get("TH_FIRMWARE_VERSION")
    or os.environ.get("TH_FIRMWARE_BASE_VERSION")
    or ""
).strip()

if raw and VERSION_RE.match(raw):
    full_ver = raw
elif raw:
    if re.search(r"\d{4}\.?\d{1,2}\.?\d{1,2}", raw):
        full_ver = raw
    else:
        full_ver = default_calver()
        print(f"[firmware-version] ignoring non-version override {raw!r}; using {full_ver}")
else:
    full_ver = default_calver()

# Compile-time string: digits, dots only (safe + comparable). Cap length for NVS/UI.
safe = "".join(ch for ch in full_ver if ch.isdigit() or ch == ".")[:31] or default_calver()
env.Append(CPPDEFINES=[("TH_FIRMWARE_VERSION", env.StringifyMacro(safe))])
print(f"[firmware-version] {safe} ({env.get('PIOENV', '?')})")
