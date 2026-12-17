# =============================================================================
# Tappy Heroes — PlatformIO Pre-Build Script
# Inject a unique TH_FACTORY_WIPE_ID on every factory-* build so each
# Build+Upload clears NVS (Wi-Fi SSID), even when sources are unchanged.
#
# Why: __DATE__/__TIME__ only change when a TU is recompiled. Incremental
# PlatformIO uploads of an unchanged tree kept the old wipe token → wipe
# skipped → SoftAP skipped → Pair with the old home SSID still stored.
# =============================================================================

Import("env")

import time
import uuid

pioenv = env["PIOENV"]
if "factory" in pioenv:
    wipe_id = f"build-{int(time.time())}-{uuid.uuid4().hex[:8]}"
    env.Append(CPPDEFINES=[("TH_FACTORY_WIPE_ID", env.StringifyMacro(wipe_id))])
    print(f"[Factory wipe] Unique wipe token for this build: {wipe_id}")
