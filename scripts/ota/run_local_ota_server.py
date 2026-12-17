#!/usr/bin/env python3
"""
=============================================================================
Tappy Heroes — Local Development OTA Firmware & Manifest Server
=============================================================================
Serves the RSA-3072 signed firmware binary and JSON manifest over local HTTP.
Prints the exact CLI command to trigger the OTA update over Serial.

Usage:
  python scripts/ota/run_local_ota_server.py [--port 8080] [--binary path/to/bin]
"""

import argparse
import hashlib
import http.server
import json
import os
import socket
import socketserver
import sys

DEFAULT_PORT = 8080
DEFAULT_BIN = os.path.join(".pio", "build", "wt32-sc01-plus", "firmware.signed.bin")
FALLBACK_BIN = os.path.join(".pio", "build", "wt32-sc01-plus", "firmware.bin")


def get_local_ip():
    """Detects local IPv4 address connected to the LAN."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        # Doesn't actually send packets
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
    except Exception:
        ip = "127.0.0.1"
    finally:
        s.close()
    return ip


def compute_sha256(filepath):
    sha = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            sha.update(chunk)
    return sha.hexdigest()


def main():
    parser = argparse.ArgumentParser(description="Tappy Heroes Local OTA Server")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="HTTP server port (default 8080)")
    parser.add_argument("--binary", type=str, default=DEFAULT_BIN, help="Path to signed firmware binary")
    args = parser.parse_args()

    bin_path = args.binary
    if not os.path.isfile(bin_path):
        if os.path.isfile(FALLBACK_BIN):
            print(f"[WARN] '{bin_path}' not found. Falling back to unsigned binary '{FALLBACK_BIN}'")
            bin_path = FALLBACK_BIN
        else:
            print(f"[ERROR] Firmware binary not found at '{bin_path}'. Please run 'pio run -e wt32-sc01-plus' first.")
            sys.exit(1)

    bin_size = os.path.getsize(bin_path)
    bin_sha256 = compute_sha256(bin_path)
    bin_filename = os.path.basename(bin_path)
    local_ip = get_local_ip()

    # Create temporary directory or serve directory
    serve_dir = os.path.abspath(os.path.dirname(bin_path))

    # Generate ota_manifest.json in the same directory
    manifest = {
        "version": "1.1.0",
        "size": bin_size,
        "sha256": bin_sha256,
        "url": f"http://{local_ip}:{args.port}/{bin_filename}",
        "mandatory": False,
        "releaseNotes": "Tappy Heroes Firmware Update with Secure Boot v2 and Animated LCD"
    }

    manifest_path = os.path.join(serve_dir, "ota_manifest.json")
    with open(manifest_path, "w") as f:
        json.dump(manifest, f, indent=2)

    os.chdir(serve_dir)

    print("=================================================================")
    print("        TAPPY HEROES LOCAL OVER-THE-AIR (OTA) UPDATE SERVER        ")
    print("=================================================================")
    print(f" Serving Directory : {serve_dir}")
    print(f" Firmware Binary   : {bin_filename} ({bin_size:,} bytes, {bin_size / (1024*1024):.2f} MB)")
    print(f" SHA-256 Digest    : {bin_sha256}")
    print(f" Manifest URL      : http://{local_ip}:{args.port}/ota_manifest.json")
    print(f" Direct Binary URL : http://{local_ip}:{args.port}/{bin_filename}")
    print("-----------------------------------------------------------------")
    print(" Step 1: Connect your WT32-SC01 Plus to Wi-Fi via Serial Monitor:")
    print("   WIFI <Your-SSID> <Your-Password>")
    print("")
    print(" Step 2: Trigger the OTA upgrade via Serial Monitor:")
    print(f"   OTA http://{local_ip}:{args.port}/{bin_filename}")
    print("=================================================================\n")

    handler = http.server.SimpleHTTPRequestHandler
    with socketserver.TCPServer(("", args.port), handler) as httpd:
        print(f"Listening on http://{local_ip}:{args.port}/ (Press Ctrl+C to stop)...")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down OTA server.")


if __name__ == "__main__":
    main()

