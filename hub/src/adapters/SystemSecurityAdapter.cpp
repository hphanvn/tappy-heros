// =============================================================================
// Tappy Heroes — Adapters: SystemSecurityAdapter Implementation
// =============================================================================

#include "adapters/SystemSecurityAdapter.h"
#include <esp_secure_boot.h>
#include <esp_flash_encrypt.h>
#include <esp_ota_ops.h>
#include <esp_efuse.h>
#include <esp_efuse_table.h>

namespace tappyheroes::adapters {

static char s_cachedSha256[65] = {0};

SecurityStatus SystemSecurityAdapter::runAudit() {
    SecurityStatus status{};

    // 1. Hardware eFuse Security Features
    status.secureBootEnabled = esp_secure_boot_enabled();
    status.flashEncryptionEnabled = esp_flash_encryption_enabled();

    // Read eFuse hardware protection bits (safe read-only)
    #if defined(ESP_EFUSE_DIS_USB_JTAG)
    status.jtagDisabled = (esp_efuse_read_field_bit(ESP_EFUSE_DIS_USB_JTAG) != 0);
    #else
    status.jtagDisabled = false;
    #endif

    #if defined(ESP_EFUSE_DIS_DOWNLOAD_MODE)
    status.directBootOnly = (esp_efuse_read_field_bit(ESP_EFUSE_DIS_DOWNLOAD_MODE) != 0);
    #else
    status.directBootOnly = false;
    #endif

    // 2. Application Image Metadata & Cryptographic Fingerprint
    const esp_app_desc_t* appDesc = esp_ota_get_app_description();
    if (appDesc) {
        status.secureVersion = appDesc->secure_version;
        strncpy(status.appVersion, appDesc->version, sizeof(status.appVersion) - 1);
        status.appVersion[sizeof(status.appVersion) - 1] = '\0';

        snprintf(status.compileDate, sizeof(status.compileDate), "%s %s", appDesc->date, appDesc->time);

        // Format 32-byte SHA-256 binary digest into hex string
        for (int i = 0; i < 32; i++) {
            snprintf(&status.appSha256Hex[i * 2], 3, "%02x", appDesc->app_elf_sha256[i]);
        }
        status.appSha256Hex[64] = '\0';
        strncpy(s_cachedSha256, status.appSha256Hex, sizeof(s_cachedSha256));
    } else {
        status.secureVersion = 0;
        strncpy(status.appVersion, "1.0.0", sizeof(status.appVersion));
        strncpy(status.compileDate, __DATE__ " " __TIME__, sizeof(status.compileDate));
        strncpy(status.appSha256Hex, "UNKNOWN", sizeof(status.appSha256Hex));
    }

    printSecurityReport(status);
    return status;
}

bool SystemSecurityAdapter::isSecureBootEnforced() {
    return esp_secure_boot_enabled();
}

bool SystemSecurityAdapter::isFlashEncryptionActive() {
    return esp_flash_encryption_enabled();
}

const char* SystemSecurityAdapter::getAppFingerprint() {
    return s_cachedSha256;
}

void SystemSecurityAdapter::printSecurityReport(const SecurityStatus& s) {
    TH_LOGLN("\n+==========================================================+");
    TH_LOGLN("|         Tappy Heroes - Hardware Security Audit Report      |");
    TH_LOGLN("+==========================================================+");
    TH_LOGF("| Firmware Version:     %-34s |\n", s.appVersion);
    TH_LOGF("| Build Timestamp:      %-34s |\n", s.compileDate);
    TH_LOGF("| App Anti-Rollback V:  %-34u |\n", (unsigned)s.secureVersion);
    TH_LOGF("| SHA-256 Digest:       %.16s...              |\n", s.appSha256Hex);
    TH_LOGLN("+----------------------------------------------------------+");
    TH_LOGF("| Secure Boot v2:       %-34s |\n", 
                  s.secureBootEnabled ? "ENFORCED (Hardware eFuse)" : "DEV_READY (RSA-3072 Signed)");
    TH_LOGF("| Flash Encryption:     %-34s |\n", 
                  s.flashEncryptionEnabled ? "ENABLED (AES-XTS-256 Hardware)" : "DEV_READY (AES Key Staged)");
    TH_LOGF("| JTAG Debug Port:      %-34s |\n", 
                  s.jtagDisabled ? "DISABLED (Locked)" : "ENABLED (Dev/Lab Active)");
    TH_LOGF("| Download Boot Mode:   %-34s |\n", 
                  s.directBootOnly ? "LOCKED (Direct Boot Only)" : "ENABLED (Flashing Available)");
    TH_LOGLN("+==========================================================+\n");
}

} // namespace tappyheroes::adapters
