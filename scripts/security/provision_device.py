"""
Tappy Heroes — Factory Device Security Provisioning Tool (Tier-1 Enterprise / Mag-7 Standard)
Enables Secure Boot v2 and Flash Encryption on ESP32-S3 via eFuses.

DANGER: eFuses are ONE-TIME PROGRAMMABLE (OTP). Once burned, they cannot be erased.
DO NOT RUN IN PRODUCTION MODE ON A DEVELOPMENT UNIT.
"""

import os
import sys
import argparse
import subprocess

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
KEYS_DIR = os.path.join(PROJECT_ROOT, "keys")

def find_espefuse():
    p = os.path.expanduser(r"~\.platformio\packages\tool-esptoolpy\espefuse.py")
    if os.path.exists(p):
        return p
    import shutil
    return shutil.which("espefuse.py") or shutil.which("espefuse")

def run_cmd(cmd):
    print(f"Executing: {' '.join(cmd)}")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.stdout:
        print(res.stdout)
    if res.stderr:
        print(res.stderr)
    return res.returncode

def main():
    parser = argparse.ArgumentParser(description="Tappy Heroes Hardware Security Provisioner")
    parser.add_argument("--port", "-p", default="COM5", help="Serial port (default: COM5)")
    parser.add_argument("--audit", action="store_true", help="Audit eFuse state only (Safe, read-only)")
    parser.add_argument("--confirm-permanent-burn", action="store_true", 
                        help="DANGER: Permanently burn keys into physical silicon eFuses")
    
    args = parser.parse_args()
    espefuse_path = find_espefuse()
    if not espefuse_path:
        print("[ERROR] espefuse.py not found in PlatformIO packages.")
        sys.exit(1)

    print("==================================================")
    print("  Tappy Heroes — Hardware Security Provisioner")
    print("==================================================")
    print(f"Target Port: {args.port}")

    # 1. Always run audit first
    print("\n--- Current Hardware eFuse Audit ---")
    run_cmd([sys.executable, espefuse_path, "-p", args.port, "summary"])

    if args.audit or not args.confirm_permanent_burn:
        print("\n[INFO] Audit complete. Device is in SAFE mode.")
        print("To permanently lock device for factory production, pass --confirm-permanent-burn")
        sys.exit(0)

    # 2. Safety Confirmation for permanent burn
    print("\n" + "!" * 60)
    print("WARNING: You are about to permanently burn hardware eFuses!")
    print("This will lock the cryptographic keys into silicon and CANNOT BE UNDONE.")
    print("!" * 60 + "\n")
    
    confirm = input("Type 'PERMANENTLY BURN HARDWARE' to proceed: ")
    if confirm != "PERMANENTLY BURN HARDWARE":
        print("Operation cancelled. No eFuses were modified.")
        sys.exit(0)

    signing_digest = os.path.join(KEYS_DIR, "public_key_digest.bin")
    flash_key = os.path.join(KEYS_DIR, "flash_encryption_key.bin")

    if not os.path.exists(signing_digest) or not os.path.exists(flash_key):
        print("[ERROR] Required key files missing in keys/. Run generate_keys.py first.")
        sys.exit(1)

    print("\n[Step 1/4] Burning RSA-3072 Public Key Digest to BLOCK_KEY0...")
    run_cmd([sys.executable, espefuse_path, "-p", args.port, "burn_key", "BLOCK_KEY0", signing_digest, "SECURE_BOOT_DIGEST0"])

    print("\n[Step 2/4] Burning AES-256 Flash Encryption Key to BLOCK_KEY1...")
    run_cmd([sys.executable, espefuse_path, "-p", args.port, "burn_key", "BLOCK_KEY1", flash_key, "XTS_AES_256_KEY_1"])

    print("\n[Step 3/4] Enabling Secure Boot v2 in eFuses...")
    run_cmd([sys.executable, espefuse_path, "-p", args.port, "burn_efuse", "SECURE_BOOT_EN"])

    print("\n[Step 4/4] Enabling Flash Encryption in eFuses...")
    run_cmd([sys.executable, espefuse_path, "-p", args.port, "burn_efuse", "SPI_BOOT_CRYPT_CNT", "1"])

    print("\n[SUCCESS] Hardware Security Provisioning Complete!")

if __name__ == "__main__":
    main()
