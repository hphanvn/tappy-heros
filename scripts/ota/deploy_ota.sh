#!/usr/bin/env bash
# =============================================================================
# Tappy Heroes — OTA Firmware Deploy to Cloudflare R2
# =============================================================================
# Builds, signs, and uploads the firmware binary + manifest to Cloudflare R2.
#
# Prerequisites:
#   - Wrangler CLI installed and authenticated: npm i -g wrangler && wrangler login
#   - R2 bucket "tappyheroes-ota" created in Cloudflare dashboard
#   - PlatformIO CLI available (pio)
#
# Usage:
#   ./scripts/ota/deploy_ota.sh [--version 2026.10.25.2115] [--notes "Bug fixes"]
# Version defaults to CalVer YYYY.MM.DD.HHMM and is baked into the binary via
# TH_FIRMWARE_VERSION so hub telemetry matches the CDN manifest.
# =============================================================================

set -euo pipefail

# Defaults — CalVer YYYYMMDD.HHMM.BUILD# (must match TH_FIRMWARE_VERSION baked into the binary)
if [[ -z "${VERSION:-}" ]]; then
    DATE_PART="$(TZ=America/Los_Angeles date +%Y%m%d)"
    TIME_PART="$(TZ=America/Los_Angeles date +%H%M)"
    BUILD_NUM="${GITHUB_RUN_NUMBER:-${OTA_BUILD_NUMBER:-${BUILD_NUMBER:-}}}"
    if [[ -z "$BUILD_NUM" ]]; then
        BUILD_NUM=$(gh run list --workflow=ota-deploy.yml --limit 1 --json number -q '.[0].number' 2>/dev/null || echo "109")
    fi
    VERSION="${DATE_PART}.${TIME_PART}.${BUILD_NUM:-109}"
fi
NOTES="${NOTES:-Firmware update}"
R2_BUCKET="tappyheroes-ota"
CDN_BASE="https://cdn.kiddoji.com"

# Parse args
while [[ $# -gt 0 ]]; do
    case "$1" in
        --version) VERSION="$2"; shift 2 ;;
        --notes) NOTES="$2"; shift 2 ;;
        *) echo "Unknown arg: $1"; exit 1 ;;
    esac
done

BINARY_NAME="firmware-v${VERSION}.signed.bin"
SIGNED_BIN=".pio/build/wt32-sc01-plus/firmware.signed.bin"
FALLBACK_BIN=".pio/build/wt32-sc01-plus/firmware.bin"

echo "=================================================="
echo "  Tappy Heroes OTA Deploy to Cloudflare R2"
echo "  Version: ${VERSION}  (Format YYYYMMDD.HHMM.BUILD#)"
echo "=================================================="

# Step 1: Build firmware — bake the same version string the CDN will advertise
echo "[1/5] Building firmware..."
export TH_FIRMWARE_VERSION="${VERSION}"
pio run -e wt32-sc01-plus

# Step 2: Locate binary (prefer signed, fallback to unsigned)
if [[ -f "$SIGNED_BIN" ]]; then
    BIN_PATH="$SIGNED_BIN"
    echo "[2/5] Using signed binary: ${BIN_PATH}"
else
    BIN_PATH="$FALLBACK_BIN"
    echo "[2/5] WARNING: No signed binary found, using unsigned: ${BIN_PATH}"
fi

if [[ ! -f "$BIN_PATH" ]]; then
    echo "ERROR: No firmware binary found at ${BIN_PATH}"
    exit 1
fi

FILE_SIZE=$(stat -c%s "$BIN_PATH" 2>/dev/null || stat -f%z "$BIN_PATH")
SHA256=$(sha256sum "$BIN_PATH" | cut -d' ' -f1)
# ESP_IMAGE_HEADER_MAGIC — hub OTA aborts if byte0 != 0xE9 (was wrongly 0xE7).
MAGIC_HEX=$(od -An -tx1 -N1 "$BIN_PATH" | tr -d ' \n')
if [[ "$MAGIC_HEX" != "e9" ]]; then
    echo "ERROR: firmware magic is 0x${MAGIC_HEX}, expected 0xE9 (ESP32 app image)"
    exit 1
fi

echo "  File size: ${FILE_SIZE} bytes"
echo "  SHA256:    ${SHA256}"
echo "  Magic:     0xE9 (ESP32 app image OK)"

# Step 3: Upload binary to R2
echo "[3/5] Uploading firmware binary to R2..."
wrangler r2 object put "${R2_BUCKET}/ota/${BINARY_NAME}" \
    --file "$BIN_PATH" \
    --content-type "application/octet-stream" \
    --remote

# Step 4: Generate and upload manifest (dual-key schema for hub parser + CDN docs)
echo "[4/5] Generating and uploading manifest.json..."
MANIFEST=$(cat <<EOF
{
  "version": "${VERSION}",
  "firmware_version": "${VERSION}",
  "url": "${CDN_BASE}/ota/${BINARY_NAME}",
  "download_url": "${CDN_BASE}/ota/${BINARY_NAME}",
  "sha256": "${SHA256}",
  "size": ${FILE_SIZE},
  "file_size": ${FILE_SIZE},
  "releaseNotes": "${NOTES}",
  "release_notes": "${NOTES}",
  "mandatory": false,
  "min_hardware_version": "1.0",
  "published_at": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
EOF
)

echo "$MANIFEST" > /tmp/ota_manifest.json
wrangler r2 object put "${R2_BUCKET}/ota/manifest.json" \
    --file /tmp/ota_manifest.json \
    --content-type "application/json" \
    --remote

# Optional: also publish via OTA CDN worker PUT when OTA_UPLOAD_URL + OTA_UPLOAD_TOKEN are set.
if [[ -n "${OTA_UPLOAD_URL:-}" && -n "${OTA_UPLOAD_TOKEN:-}" ]]; then
    echo "[4b/5] Mirroring via OTA CDN worker..."
    curl -fsS -X PUT \
        -H "Authorization: Bearer ${OTA_UPLOAD_TOKEN}" \
        -H "Content-Type: application/octet-stream" \
        --data-binary @"${BIN_PATH}" \
        "${OTA_UPLOAD_URL%/}/ota/${BINARY_NAME}" >/dev/null
    curl -fsS -X PUT \
        -H "Authorization: Bearer ${OTA_UPLOAD_TOKEN}" \
        -H "Content-Type: application/json" \
        --data-binary @/tmp/ota_manifest.json \
        "${OTA_UPLOAD_URL%/}/ota/manifest.json" >/dev/null
fi

# Step 5: Verify public CDN GET (this is what the hub fetches)
echo "[5/5] Verifying public CDN..."
MANIFEST_URL="${CDN_BASE}/ota/manifest.json"
BINARY_URL="${CDN_BASE}/ota/${BINARY_NAME}"
HTTP_CODE=$(curl -sS -o /tmp/ota_manifest_fetched.json -w "%{http_code}" "${MANIFEST_URL}" || true)
if [[ "${HTTP_CODE}" != "200" ]]; then
    echo "ERROR: ${MANIFEST_URL} returned HTTP ${HTTP_CODE} (hub will fail with manifest_not_published)."
    echo "  Check: R2 custom domain cdn.kiddoji.com → bucket ${R2_BUCKET}"
    echo "  Or deploy scripts/cdn/wrangler.ota-cdn.toml and route /ota/* to the worker."
    exit 1
fi
if ! grep -q "${BINARY_NAME}" /tmp/ota_manifest_fetched.json; then
    echo "ERROR: Fetched manifest does not reference ${BINARY_NAME}"
    cat /tmp/ota_manifest_fetched.json
    exit 1
fi
BIN_CODE=$(curl -sS -o /dev/null -w "%{http_code}" -r 0-0 "${BINARY_URL}" || true)
if [[ "${BIN_CODE}" != "200" && "${BIN_CODE}" != "206" ]]; then
    echo "ERROR: ${BINARY_URL} returned HTTP ${BIN_CODE}"
    exit 1
fi

echo "Deployment complete and CDN verified!"
echo ""
echo "  Manifest URL:  ${MANIFEST_URL}  (HTTP ${HTTP_CODE})"
echo "  Binary URL:    ${BINARY_URL}  (HTTP ${BIN_CODE})"
echo ""
echo "  Trigger without USB (paired parent app):"
echo "    More → Update hub firmware"
echo "  Or MQTT admin:"
echo "    {\"action\":\"FIRMWARE_UPDATE\",\"url\":\"${MANIFEST_URL}\",\"client_id\":\"<paired>\"}"
echo "  Or DEV serial CLI:"
echo "    OTA ${MANIFEST_URL}"
echo ""
echo "=================================================="
