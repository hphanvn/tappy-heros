# Tappy Heroes — Hardware Security, Secure Boot v2 & Flash Encryption Guide
**Tier-1 Enterprise / Mag-7 Standard Consumer Device Security Architecture**

This document details the hardware security architecture for the Tappy Heroes companion device, covering **Secure Boot v2 (RSA-3072)**, **Flash Encryption (AES-XTS-256)**, **Anti-Rollback Watchdogs**, and the **Factory Provisioning Protocol**.

---

## 1. Threat Model & Defense In Depth

| Threat Vector | Attack Mechanism | Countermeasure | Hardware Implementation |
| :--- | :--- | :--- | :--- |
| **Firmware Extraction & Reverse Engineering** | Desoldering SPI flash chip or connecting a logic analyzer / programmer to read binary instructions, assets, and business logic. | **Flash Encryption (AES-XTS-256)** | Hardware MMU transparently decrypts flash into I-Cache/D-Cache on the fly. To an external reader, all flash memory contains indistinguishable high-entropy cryptographic ciphertext. |
| **Malicious / Flawed Firmware Loading** | Attaching a USB cable to flash unauthorized code, altered point rules, or cheating exploits onto the device. | **Secure Boot v2 (RSA-3072)** | ESP32-S3 ROM bootloader computes SHA-256 digest of public key, compares with eFuse `BLOCK_KEY0`, and cryptographically verifies the RSA-3072 signature attached to the bootloader and app binary before allowing execution. |
| **Firmware Downgrade Attack** | Flashing an older, officially signed firmware that had a known software vulnerability or cheat flaw. | **Hardware Anti-Rollback Versioning** | Monotonic eFuse counter `SECURE_VERSION` prevents any firmware with an older security version from executing. |
| **Hardware JTAG Debug Tampering** | Attaching a JTAG hardware probe to freeze execution, inspect registers, or manipulate RAM. | **JTAG Port Disablement** | Burning eFuse `DIS_USB_JTAG` physically disconnects the JTAG TAP controller in silicon. |

---

## 2. Cryptographic Key Management

The keys live in the root `keys/` directory (excluded from git via `.gitignore`):

| Key File | Algorithm | Purpose | Sensitivity |
| :--- | :--- | :--- | :--- |
| `keys/secure_boot_signing_key.pem` | **RSA-3072** Private Key | Used by PlatformIO post-build hook to sign firmware binaries. | **CRITICAL**: In mass production, this key must be stored in a Hardware Security Module (HSM) or cloud KMS (e.g. AWS KMS / Google Cloud KMS). |
| `keys/public_key_digest.bin` | **SHA-256** (32 bytes) | Public key fingerprint burned permanently into eFuse `BLOCK_KEY0`. | **Public**: Stored on-chip in eFuses; used by ROM bootloader to verify signatures. |
| `keys/flash_encryption_key.bin` | **AES-256** (32 bytes) | AES-XTS key burned into eFuse `BLOCK_KEY1` for SPI flash bus encryption. | **CRITICAL**: Never exposed once burned into write-protected eFuses. |

### Generating Fresh Keys
```powershell
& "C:\Users\jessi\.platformio\penv\Scripts\python.exe" scripts/security/generate_keys.py
```

---

## 3. Automated PlatformIO Build Pipeline

Every time you compile firmware using PlatformIO:
```powershell
pio run -e wt32-sc01-plus
```

The post-build script [scripts/security/pio_sign_firmware.py](file:///c:/Users/jessi/Desktop/tappy-heroes/scripts/security/pio_sign_firmware.py) automatically executes:
1. Locates `.pio/build/wt32-sc01-plus/firmware.bin`.
2. Computes the image digest and appends an RSA-3072 signature block (4 KB sector aligned).
3. Produces `.pio/build/wt32-sc01-plus/firmware.signed.bin`.
4. Cryptographically verifies the signature block against `keys/secure_boot_signing_key.pem`.

### Verifying Signatures Manually
```powershell
& "C:\Users\jessi\.platformio\penv\Scripts\python.exe" scripts/security/verify_firmware.py
```

---

## 4. Firmware Runtime Security & Anti-Tamper Auditor

On every device boot, [SystemSecurityAdapter.cpp](file:///c:/Users/jessi/Desktop/tappy-heroes/src/SystemSecurityAdapter.cpp) runs an audit before launching the UI and prints the security posture over Serial:

```text
+==========================================================+
|         Tappy Heroes — Hardware Security Audit Report      |
+==========================================================+
| Firmware Version:     1.0.0                              |
| Build Timestamp:      Sep  6 2026 08:20:00               |
| App Anti-Rollback V:  1                                  |
| SHA-256 Digest:       4a2f8b91c0e3d2a7...               |
+----------------------------------------------------------+
| Secure Boot v2:       DEV_READY (RSA-3072 Signed)        |
| Flash Encryption:     DEV_READY (AES Key Staged)         |
| JTAG Debug Port:      ENABLED (Dev/Lab Active)           |
| Download Boot Mode:   ENABLED (Flashing Available)       |
+==========================================================+
```

---

## 5. Production Factory Provisioning Protocol (Mass Manufacturing)

> [!CAUTION]
> **DO NOT EXECUTE ON DEVELOPMENT BOARDS.** eFuses are One-Time Programmable (OTP). Once burned, the board will only run firmware signed with the specific RSA-3072 key, and flash memory will be permanently encrypted.

When assembling retail units in the factory:

1. **Flash Production Signed Firmware**:
   ```powershell
   pio run -e wt32-sc01-plus -t upload --upload-port COM5
   ```
2. **Audit eFuse State First (Safe)**:
   ```powershell
   python scripts/security/provision_device.py -p COM5 --audit
   ```
3. **Burn Production eFuses (Permanent Lock)**:
   ```powershell
   python scripts/security/provision_device.py -p COM5 --confirm-permanent-burn
   ```
   The tool requires explicit confirmation:
   - Burns `public_key_digest.bin` into `BLOCK_KEY0` with purpose `SECURE_BOOT_DIGEST0`.
   - Burns `flash_encryption_key.bin` into `BLOCK_KEY1` with purpose `XTS_AES_256_KEY_1`.
   - Burns `SECURE_BOOT_EN` (activates hardware ROM signature checking).
   - Burns `SPI_BOOT_CRYPT_CNT = 1` (activates hardware flash bus encryption).
   - Burns `DIS_USB_JTAG` (locks hardware debugging).
4. **Subsequent OTA Updates**:
   - Firmware updates are delivered over Wi-Fi signed with the same RSA-3072 key.
   - The device decrypts flash transparently and validates the signature before applying the OTA update.

---

## 6. Over-The-Air (OTA) Firmware Upgrades & Rollback Safety

The Tappy Heroes firmware features an enterprise dual-slot A/B partition architecture (`app0` at 0x10000, `app1` at 0x650000, each 6.25 MB in size) governed by `otadata`:

```
+-------------------------------------------------------------------------+
|                              16 MB SPI FLASH                            |
+---------+---------+--------------------+--------------------+-----------+
|   NVS   | otadata |   app0 (6.25 MB)   |   app1 (6.25 MB)   |  spiffs   |
| 0x9000  | 0xe000  | 0x10000 (Active)   | 0x650000 (Standby) | 0xc90000  |
+---------+---------+--------------------+--------------------+-----------+
```

### OTA Workflow with Cryptographic Verification
1. **Streaming**: Device streams `firmware.signed.bin` from local or cloud HTTPS server in 4 KB chunks directly into the inactive OTA slot (`app1`).
2. **On-The-Fly Flash Encryption**: If flash encryption is enabled in silicon, the ESP32-S3 hardware crypto MMU transparently encrypts the incoming stream before writing to SPI flash.
3. **Cryptographic Signature Verification**: When streaming completes, `Update.end(true)` validates the binary integrity and the appended RSA-3072 signature block against the factory public key.
4. **Partition Switching**: The `otadata` partition switches the boot target to the newly written slot in state `PENDING_VERIFY`.
5. **Rollback Watchdog**:
   - If the new firmware fails to boot or crashes within the initial boot cycle, the hardware watchdog triggers automatic rollback to the previous known-good partition.
   - Once the new firmware boots, self-tests, and initializes peripherals successfully, `TappyHeroesCoordinator` calls `esp_ota_mark_app_valid_cancel_rollback()`, confirming the slot as `VALID`.

### Local Testing Commands
Start the local OTA server:
```powershell
& "C:\Users\jessi\.platformio\penv\Scripts\python.exe" scripts/ota/run_local_ota_server.py
```
From the Serial Monitor on `COM5`:
- `WIFI <SSID> <PASSWORD>` — Connect WT32-SC01 Plus to LAN
- `OTA http://<host-ip>:8080/firmware.signed.bin` — Stream and arm signed firmware update
- `ROLLBACK` — Test manual partition rollback
- `PARTITIONS` — Inspect active and alternate OTA partition slots

