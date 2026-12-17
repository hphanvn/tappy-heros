# =============================================================================
# Tappy Heroes — PlatformIO Pre-Build Script
# Reads Hub MQTT env and injects compile-time defaults so a newly flashed
# (or factory-wiped) unit does not need USB MQTTAUTH.
#
# Applies to EVERY PlatformIO env that lists this script (DEV default,
# RELEASE, FACTORY-DEV, FACTORY-RELEASE) — not factory-only.
#
# Hub auth uses HUB_MQTT_USERNAME / HUB_MQTT_PASSWORD (not the PWA VITE_* user).
# Broker host is taken from HUB_MQTT_BROKER_URL if set, else VITE_MQTT_BROKER_URL
# (WSS is converted to mqtts://host:8883).
#
# Lookup order (first file with a real HUB_MQTT_USERNAME wins):
#   1. app/.env.production
#   2. app/.env.local
#   3. secrets/mqtt.env
#
# After a factory flash that wiped NVS without a bake, inject over USB:
#   .\scripts\bake_hub_mqtt_auth.ps1
# =============================================================================
Import("env")

import os
from urllib.parse import urlparse

PROJECT_DIR = env.get("PROJECT_DIR")
PIOENV = env.get("PIOENV", "unknown")

ENV_CANDIDATES = (
    os.path.join(PROJECT_DIR, "app", ".env.production"),
    os.path.join(PROJECT_DIR, "app", ".env.local"),
    os.path.join(PROJECT_DIR, "secrets", "mqtt.env"),
)


def load_env_file(path):
    data = {}
    with open(path, encoding="utf-8") as handle:
        for raw in handle:
            line = raw.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, value = line.split("=", 1)
            value = value.strip().strip("'").strip('"')
            data[key.strip()] = value
    return data


def hub_mqtts_uri(broker_url):
    if not broker_url:
        return "mqtts://your-broker.emqxsl.com:8883"
    if broker_url.startswith("mqtts://") or broker_url.startswith("mqtt://"):
        return broker_url
    parsed = urlparse(broker_url)
    host = parsed.hostname or "your-broker.emqxsl.com"
    return f"mqtts://{host}:8883"


def is_real_user(user):
    return bool(user) and user not in ("replace-me", "changeme", "TODO", "todo")


def pick_env_file():
    """Prefer the first candidate that exists and has HUB_MQTT_USERNAME filled."""
    existing = []
    for path in ENV_CANDIDATES:
        if not os.path.isfile(path):
            continue
        existing.append(path)
        vals = load_env_file(path)
        if is_real_user(vals.get("HUB_MQTT_USERNAME", "")):
            return path, vals, True
    if existing:
        path = existing[0]
        return path, load_env_file(path), False
    return None, {}, False


env_path, vals, has_auth = pick_env_file()
if not env_path:
    print(f"[MQTT build] env={PIOENV}: no app/.env.production (or .env.local / secrets/mqtt.env)")
    print("[MQTT build] Hub image will NOT bake MQTTAUTH — use scripts/bake_hub_mqtt_auth.ps1 after flash")
else:
    broker_url = vals.get("HUB_MQTT_BROKER_URL") or vals.get("VITE_MQTT_BROKER_URL", "")
    uri = hub_mqtts_uri(broker_url)
    user = vals.get("HUB_MQTT_USERNAME", "")
    password = vals.get("HUB_MQTT_PASSWORD", "")

    env.Append(CPPDEFINES=[("TAPPYHEROES_MQTT_URI", env.StringifyMacro(uri))])
    print(f"[MQTT build] env={PIOENV}: broker URI from {os.path.relpath(env_path, PROJECT_DIR)}: {uri}")

    if has_auth and is_real_user(user):
        env.Append(CPPDEFINES=[
            ("TAPPYHEROES_MQTT_USER", env.StringifyMacro(user)),
            ("TAPPYHEROES_MQTT_PASS", env.StringifyMacro(password)),
        ])
        print(f"[MQTT build] env={PIOENV}: baking Hub MQTT user: {user}")
    else:
        vite_user = vals.get("VITE_MQTT_USERNAME", "")
        print(f"[MQTT build] env={PIOENV}: HUB_MQTT_USERNAME missing in {os.path.relpath(env_path, PROJECT_DIR)}")
        if is_real_user(vite_user):
            print("[MQTT build] Found VITE_MQTT_USERNAME only — Hub bake needs HUB_MQTT_USERNAME / HUB_MQTT_PASSWORD")
        print("[MQTT build] After flash run: .\\scripts\\bake_hub_mqtt_auth.ps1")
