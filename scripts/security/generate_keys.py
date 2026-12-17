"""
Tappy Heroes — Secure Boot v2 & Flash Encryption Key Generator
Generates:
1. RSA-3072 Private Signing Key (keys/secure_boot_signing_key.pem)
2. Public Key SHA-256 Digest (keys/public_key_digest.bin)
3. AES-256 Flash Encryption Key (keys/flash_encryption_key.bin)
"""

import os
import sys
import subprocess

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
KEYS_DIR = os.path.join(PROJECT_ROOT, "keys")
os.makedirs(KEYS_DIR, exist_ok=True)

# Find espsecure.py in platformio packages
ESPSECURE_PATH = None
PIO_PACKAGES = os.path.expanduser(r"~\.platformio\packages\tool-esptoolpy\espsecure.py")
if os.path.exists(PIO_PACKAGES):
    ESPSECURE_PATH = PIO_PACKAGES
else:
    # Try system PATH
    import shutil
    ESPSECURE_PATH = shutil.which("espsecure.py") or shutil.which("espsecure")

if not ESPSECURE_PATH or not os.path.exists(ESPSECURE_PATH):
    print(f"[ERROR] Could not find espsecure.py at {PIO_PACKAGES}")
    sys.exit(1)

def run_espsecure(args):
    cmd = [sys.executable, ESPSECURE_PATH] + args
    print(f"Running: {' '.join(cmd)}")
    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"[ERROR] espsecure failed: {result.stderr}")
        sys.exit(result.returncode)
    if result.stdout.strip():
        print(result.stdout.strip())

def main():
    print("==================================================")
    print("  Tappy Heroes — Cryptographic Key Generator")
    print("==================================================\n")
    
    signing_key_path = os.path.join(KEYS_DIR, "secure_boot_signing_key.pem")
    digest_path = os.path.join(KEYS_DIR, "public_key_digest.bin")
    flash_enc_key_path = os.path.join(KEYS_DIR, "flash_encryption_key.bin")
    
    # 1. Secure Boot v2 RSA-3072 Private Key
    if not os.path.exists(signing_key_path):
        print("[1/3] Generating RSA-3072 Secure Boot v2 Private Key...")
        run_espsecure(["generate_signing_key", "--version", "2", "--scheme", "rsa3072", signing_key_path])
    else:
        print(f"[1/3] Secure Boot signing key already exists: {signing_key_path}")

    # 2. Public Key SHA-256 Digest (Burned to eFuse BLOCK_KEY0 in production)
    print("[2/3] Extracting RSA-3072 Public Key SHA-256 Digest...")
    run_espsecure(["digest_sbv2_public_key", "--keyfile", signing_key_path, "--output", digest_path])
    if os.path.exists(digest_path):
        size = os.path.getsize(digest_path)
        print(f"      Created public key digest ({size} bytes): {digest_path}")

    # 3. Flash Encryption AES-256 Key
    if not os.path.exists(flash_enc_key_path):
        print("[3/3] Generating 256-bit AES Flash Encryption Key...")
        run_espsecure(["generate_flash_encryption_key", flash_enc_key_path])
        if os.path.exists(flash_enc_key_path):
            size = os.path.getsize(flash_enc_key_path)
            print(f"      Created Flash Encryption key ({size} bytes): {flash_enc_key_path}")
    else:
        print(f"[3/3] Flash Encryption key already exists: {flash_enc_key_path}")

    print("\n==================================================")
    print("  [SUCCESS] All Cryptographic Keys Ready!")
    print("==================================================")
    print("Private keys stored securely in 'keys/' (excluded from git).")
    print("Next step: Build firmware to generate signed binary.")

if __name__ == "__main__":
    main()
