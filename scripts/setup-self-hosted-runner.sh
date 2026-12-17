#!/usr/bin/env bash
# =============================================================================
# Tappy Heroes / Hero-Forge — Self-Hosted Runner Environment Provisioner
# Prepares an Ubuntu/Debian Linux machine to run all Hero-Forge CI workflows:
#  - ESP32-S3 Firmware Compilation (PlatformIO)
#  - Native Unit Tests & Simulator Compilation (CMake, GCC/G++, SDL2, Paho MQTT)
#  - Companion PWA (Node.js 20+, TypeScript, Vitest, Vite)
#  - System E2E Automation (Xvfb, Mosquitto, Playwright Chromium)
#  - Cloudflare R2 OTA Deployments (Wrangler)
# =============================================================================
set -euo pipefail

echo "================================================================="
echo " Provisioning Hero-Forge Self-Hosted Runner Environment"
echo "================================================================="

export DEBIAN_FRONTEND=noninteractive

# 1. System packages & build tools
echo "[1/6] Updating apt and installing core build dependencies..."
sudo apt-get update -qq
sudo apt-get install -y --no-install-recommends \
  ca-certificates curl gnupg git build-essential \
  cmake g++ gcc pkg-config \
  libsdl2-dev libsdl2-2.0-0 \
  libpaho-mqtt-dev libpaho-mqtt1.3 \
  libssl-dev \
  xvfb xdotool \
  mosquitto mosquitto-clients \
  python3 python3-pip python3-venv \
  python3-xlib python3-pil \
  clang-format

# Try installing libstdc++-14-dev if available on this Ubuntu release
sudo apt-get install -y --no-install-recommends libstdc++-14-dev 2>/dev/null || true

# 2. Disable default mosquitto daemon so system-e2e stack can bind ports :1883 and :9001
echo "[2/6] Configuring Mosquitto service..."
sudo systemctl stop mosquitto 2>/dev/null || true
sudo systemctl disable mosquitto 2>/dev/null || true

# 3. Node.js (v20+ LTS)
echo "[3/6] Verifying / Installing Node.js LTS..."
if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | cut -d'.' -f1 | tr -d 'v')" -lt 20 ]]; then
  echo "Installing Node.js 22.x LTS repository..."
  sudo mkdir -p /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sudo gpg --dearmor -o /etc/apt/keyrings/nodesource.gpg --yes
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" | sudo tee /etc/apt/sources.list.d/nodesource.list
  sudo apt-get update -qq
  sudo apt-get install -y nodejs
fi
echo "Node version: $(node -v)"
echo "NPM version:  $(npm -v)"

# 4. PlatformIO Core
echo "[4/6] Installing PlatformIO Core..."
python3 -m pip install --upgrade pip 2>/dev/null || true
pip3 install platformio || pip3 install --break-system-packages platformio || true

# Verify pio executable
if command -v pio >/dev/null 2>&1; then
  echo "PlatformIO Core: $(pio --version)"
else
  echo "PlatformIO installed into ~/.local/bin. Ensure ~/.local/bin is in your PATH."
  export PATH="$HOME/.local/bin:$PATH"
fi

# 5. Playwright system dependencies (for PWA E2E tests)
echo "[5/6] Installing Playwright browser dependencies..."
npx --yes playwright install-deps chromium 2>/dev/null || true

# 6. Wrangler (Cloudflare R2 OTA deployment)
echo "[6/6] Installing Wrangler CLI..."
sudo npm install -g wrangler@4 2>/dev/null || npm install -g wrangler@4 2>/dev/null || true

echo "================================================================="
echo " Environment setup completed successfully!"
echo "================================================================="
echo ""
echo "Next step: Download and register your GitHub Self-Hosted Runner:"
echo " 1. Go to your GitHub repository -> Settings -> Actions -> Runners -> New runner"
echo " 2. Select Linux and your architecture: x64 (Linux x64 workstation / VPS) or ARM64 (Raspberry Pi)"
echo " 3. Run the registration commands (config.sh with token)"
echo " 4. Start the runner service with: ./run.sh (or 'sudo ./svc.sh install' && 'sudo ./svc.sh start')"
echo ""
echo "Workflows use runs-on: [self-hosted, Linux] so any Linux runner can take"
echo "jobs (e.g. Linux x64 workstation primary, Raspberry Pi ARM64 fallback)."
echo "Keep passwordless sudo for the runner user (apt installs in CI)."
echo ""
echo "Do NOT register a macOS runner on Catalina/older: Actions Node 24 needs"
echo "macOS 13.5+. Use Ubuntu on that hardware instead."
echo ""
