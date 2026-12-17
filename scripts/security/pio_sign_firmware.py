# =============================================================================
# Tappy Heroes — PlatformIO Post-Build Script: Secure Boot v2 Firmware Signer
# Automatically signs firmware.bin with RSA-3072 key after build
# =============================================================================

Import("env")

import os
import sys
import subprocess

def sign_firmware(source, target, env):
    bin_path = str(target[0])
    project_dir = env.get("PROJECT_DIR")
    key_path = os.path.join(project_dir, "keys", "secure_boot_signing_key.pem")
    signed_bin_path = os.path.join(os.path.dirname(bin_path), "firmware.signed.bin")

    if not os.path.exists(key_path):
        print(f"[Secure Boot] WARNING: Signing key not found at {key_path}. Run generate_keys.py first.")
        return

    # Locate espsecure.py
    espsecure_path = os.path.expanduser(r"~\.platformio\packages\tool-esptoolpy\espsecure.py")
    if not os.path.exists(espsecure_path):
        import shutil
        espsecure_path = shutil.which("espsecure.py") or shutil.which("espsecure")

    if not espsecure_path or not os.path.exists(espsecure_path):
        print("[Secure Boot] WARNING: espsecure.py not found. Skipping Secure Boot signing.")
        return

    print("--------------------------------------------------------------------------------")
    print(f"[Secure Boot v2] Signing binary with RSA-3072 key...")
    print(f"  Input:  {bin_path}")
    print(f"  Output: {signed_bin_path}")

    # Sign binary
    cmd = [
        sys.executable,
        espsecure_path,
        "sign_data",
        "--version", "2",
        "--keyfile", key_path,
        "--output", signed_bin_path,
        bin_path
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"[Secure Boot v2] ERROR: Signing failed:\n{res.stderr}")
        return

    # Verify signature
    cmd_verify = [
        sys.executable,
        espsecure_path,
        "verify_signature",
        "--version", "2",
        "--keyfile", key_path,
        signed_bin_path
    ]
    res_verify = subprocess.run(cmd_verify, capture_output=True, text=True)
    if res_verify.returncode == 0:
        orig_sz = os.path.getsize(bin_path)
        signed_sz = os.path.getsize(signed_bin_path)
        print(f"[Secure Boot v2] SUCCESS: RSA-3072 signature attached and verified!")
        print(f"  Original size: {orig_sz} bytes | Signed size: {signed_sz} bytes (+{signed_sz - orig_sz} B)")
    else:
        print(f"[Secure Boot v2] WARNING: Verification failed:\n{res_verify.stderr}")

    print("--------------------------------------------------------------------------------")

env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", sign_firmware)
