"""
Tappy Heroes — Firmware Signature & Integrity Verifier
Verifies RSA-3072 Secure Boot v2 signature blocks and SHA-256 digest.
"""

import os
import sys
import hashlib
import subprocess

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
KEYS_DIR = os.path.join(PROJECT_ROOT, "keys")
DEFAULT_BIN = os.path.join(PROJECT_ROOT, ".pio", "build", "wt32-sc01-plus", "firmware.signed.bin")

def find_espsecure():
    p = os.path.expanduser(r"~\.platformio\packages\tool-esptoolpy\espsecure.py")
    if os.path.exists(p):
        return p
    import shutil
    return shutil.which("espsecure.py") or shutil.which("espsecure")

def main():
    target_bin = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_BIN
    if not os.path.exists(target_bin):
        # Fall back to unsigned firmware.bin
        alt_bin = os.path.join(PROJECT_ROOT, ".pio", "build", "wt32-sc01-plus", "firmware.bin")
        if os.path.exists(alt_bin):
            target_bin = alt_bin
        else:
            print(f"[ERROR] Firmware binary not found: {target_bin}")
            sys.exit(1)

    print("==================================================")
    print("  Tappy Heroes — Firmware Security Inspector")
    print("==================================================")
    print(f"Target Binary: {target_bin}")
    file_size = os.path.getsize(target_bin)
    print(f"File Size:     {file_size} bytes")

    # Compute SHA-256
    with open(target_bin, "rb") as f:
        sha256 = hashlib.sha256(f.read()).hexdigest()
    print(f"SHA-256 Hash:  {sha256}")

    espsecure_path = find_espsecure()
    if not espsecure_path:
        print("[WARN] espsecure.py not found — skipping signature block inspection.")
        sys.exit(0)

    # 1. Signature Info
    print("\n--- Signature Block Info (Secure Boot v2) ---")
    cmd_info = [sys.executable, espsecure_path, "signature_info_v2", target_bin]
    res_info = subprocess.run(cmd_info, capture_output=True, text=True)
    if res_info.returncode == 0:
        print(res_info.stdout.strip())
    else:
        print(f"No signature block found or not signed: {res_info.stderr.strip()}")

    # 2. Signature Verification
    key_path = os.path.join(KEYS_DIR, "secure_boot_signing_key.pem")
    if os.path.exists(key_path):
        print("\n--- Cryptographic Signature Verification ---")
        cmd_verify = [sys.executable, espsecure_path, "verify_signature", "--version", "2", "--keyfile", key_path, target_bin]
        res_verify = subprocess.run(cmd_verify, capture_output=True, text=True)
        if res_verify.returncode == 0:
            print("[PASS] RSA-3072 signature is VALID and matches keys/secure_boot_signing_key.pem!")
        else:
            print(f"[FAIL] Verification failed:\n{res_verify.stderr.strip()}")

    print("==================================================")

if __name__ == "__main__":
    main()
