// =============================================================================
// Tappy Heroes — Adapters: SystemSecurityAdapter
// Hardware security auditing, Secure Boot state, Flash Encryption & Anti-Tamper
// =============================================================================
#pragma once

#include <Arduino.h>
#include <cstdint>

namespace tappyheroes::adapters {

struct SecurityStatus {
    bool secureBootEnabled;
    bool flashEncryptionEnabled;
    bool jtagDisabled;
    bool directBootOnly;
    uint32_t secureVersion;
    char appVersion[32];
    char appSha256Hex[65];
    char compileDate[24];
};

class SystemSecurityAdapter {
public:
    /// Runs a hardware and firmware integrity audit and prints report to Serial
    static SecurityStatus runAudit();

    /// Check if hardware Secure Boot is enforced by eFuses
    static bool isSecureBootEnforced();

    /// Check if hardware Flash Encryption is active
    static bool isFlashEncryptionActive();

    /// Retrieve the 32-byte SHA-256 fingerprint of the running firmware binary
    static const char* getAppFingerprint();

    /// Log a formatted security banner to Serial
    static void printSecurityReport(const SecurityStatus& status);
};

} // namespace tappyheroes::adapters
