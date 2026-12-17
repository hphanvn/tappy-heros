// =============================================================================
// Tappy Heroes — Pairing v2 Native Crypto & Coordinator Tests
// Tests: PairingCrypto golden vectors + v2 HUB_CLAIM / zero-leak reclaim /
//        direct HUB_RELEASE / 5-attempt lockout / SYNC_SEATS / /revocation /
//        Seat-0-only factory_reset
// =============================================================================

#include <unity.h>
#include <cstdio>
#include <cstring>
#include "domain/HeroEntities.h"
#include "domain/AntiCheatEngine.h"
#include "domain/PointLedger.h"
#include "app/AppState.h"
#include "domain/QuestBandRegistry.h"
#include "board/AsciiText.h"
#include "hal/ICloudTransport.h"
#include "hal/IOtaUpdateEngine.h"
#include "app/HfmpWire.h"
#include "app/QuestOutbox.h"
#include "app/OtaImageVerifier.h"
#include "app/PairingCrypto.h"
#include "app/TappyHeroesCoordinator.h"
#include "../../src/app/RemoteDiagLog.cpp"
#include "../../src/app/TappyHeroesCoordinator.cpp"

using namespace tappyheroes::domain;
using namespace tappyheroes::hal;
using namespace tappyheroes::app;

class MockNfcReader : public INfcReader {
public:
    bool initialize() override { return true; }
    bool pollTag(NfcTagResult&, uint32_t) override { return false; }
    bool readPayload(uint8_t, uint8_t*, size_t) override { return true; }
    bool writePayload(uint8_t, const uint8_t*, size_t) override { return true; }
    bool isOperational() const override { return true; }
};

class MockAudioEngine : public IAudioEngine {
public:
    bool initialize(int, int, int, uint32_t) override { return true; }
    bool playCue(AudioCue) override { return true; }
    bool playPcmBuffer(const int16_t*, size_t) override { return true; }
    void setVolume(uint8_t) override {}
    bool isPlaying() const override { return false; }
    void stop() override {}
};

class MockDisplayEngine : public IDisplayEngine {
public:
    bool initialize() override { return true; }
    void showCelebrationScreen(const char*, uint32_t, uint8_t = 0, const char* = nullptr) override {}
    void showBossBanishedScreen(const char*) override {}
    void showDashboardForChild(const char*, uint32_t, uint32_t, const char*) override {}
    void bindDashboardQuestRow(uint8_t, const char*, const char*, uint32_t, bool) override {}
    void showHeroDashboard(const HeroProfile&) override {}
    void showCharacterStandby(const HeroProfile&) override {}
    bool bindEvolutionThimg1(const uint8_t*, size_t) override { return false; }
    void showCooldownNotice(const char*, uint32_t) override {}
    void showQuestActiveScreen(const char*, const char*, uint32_t, bool,
                               uint32_t = 0, bool = true, const void* = nullptr,
                               uint32_t = 0) override {}
    void showQuestActivePanes(const QuestActivePane*, size_t) override {}
    void showOtaProgress(uint8_t, const char*) override {}
    void hideOtaProgress() override {}
    bool isOtaProgressActive() const override { return false; }
    const void* bindAvatarThimg1Slot(uint8_t, const uint8_t*, size_t) override { return nullptr; }
    void showWifiSetupQr(const char*) override {}
    void showCollectionScreen(const char*) override {}
    void clearCollectionPlates() override {}
    const void* bindCollectionThimg1Slot(uint8_t, const uint8_t*, size_t) override { return nullptr; }
    void bindCollectionPlate(uint8_t, const void*) override {}
    void bindCollectionPlaceholder(uint8_t) override {}
    void setCollectionSpotlight(uint8_t) override {}
    bool consumeCollectionKidTap(char*, size_t) override { return false; }
    void showHeroLoadingScreen() override {}
    bool isLoadingScreenActive() const override { return false; }
    void setLoadingStatusText(const char*) override {}
    void setLoadingTimingUtc(uint32_t) override {}
    void bindLoadingKidRow(uint8_t, const char*, const char*, const char*, bool,
                           const void* = nullptr, const char* = nullptr,
                           uint32_t = 0) override {}
    bool consumeWokeFromEnergySaving() override { return false; }
    void setBacklightBrightness(uint8_t) override {}
    void update() override {}
    void setPairingState(bool paired, const char* phoneName = nullptr) override {
        lastPairingState = paired;
        if (phoneName) {
            std::strncpy(lastPairedPhoneName, phoneName, sizeof(lastPairedPhoneName) - 1);
            lastPairedPhoneName[sizeof(lastPairedPhoneName) - 1] = '\0';
        } else {
            lastPairedPhoneName[0] = '\0';
        }
    }
    void setActiveParentsState(const ActiveParentsDisplayState& st) override {
        lastActiveParents = st;
    }

    bool lastPairingState = false;
    char lastPairedPhoneName[48]{};
    ActiveParentsDisplayState lastActiveParents{};
};

class MockStorageService : public IStorageService {
public:
    bool initialize() override { return true; }
    bool saveHeroProfile(const HeroProfile& profile) override {
        savedHero = profile;
        hasSavedHero = true;
        return true;
    }
    bool loadHeroProfile(HeroProfile& outProfile) override {
        if (!hasSavedHero) return false;
        outProfile = savedHero;
        return true;
    }
    bool appendTaskRecord(const CompletedTaskRecord&) override { return true; }
    size_t getUnsyncedRecords(CompletedTaskRecord*, size_t) override { return 0; }
    bool markRecordsSynced(uint32_t) override { return true; }
    bool markRecordSyncedById(uint32_t) override { return true; }
    uint32_t getLastRecordId() override { return 0; }
    bool saveBandRegistry(const void* data, size_t size) override {
        if (!data || size > sizeof(bandBuffer)) return false;
        std::memcpy(bandBuffer, data, size);
        bandBufferSize = size;
        return true;
    }
    bool loadBandRegistry(void* outData, size_t maxSize, size_t& outReadSize) override {
        if (bandBufferSize == 0 || !outData || maxSize < bandBufferSize) {
            outReadSize = 0;
            return false;
        }
        std::memcpy(outData, bandBuffer, bandBufferSize);
        outReadSize = bandBufferSize;
        return true;
    }
    bool saveHouseholdConfig(const char* hh, const char* uri) override {
        if (hh) std::strncpy(savedHhId, hh, sizeof(savedHhId) - 1);
        if (uri) std::strncpy(savedBrokerUri, uri, sizeof(savedBrokerUri) - 1);
        return true;
    }
    bool loadHouseholdConfig(char* outHh, size_t maxHh, char* outUri, size_t maxUri) override {
        if (outHh && maxHh > 0) std::strncpy(outHh, savedHhId, maxHh - 1);
        if (outUri && maxUri > 0) std::strncpy(outUri, savedBrokerUri, maxUri - 1);
        return true;
    }
    bool saveConfigVersion(uint32_t v) override {
        configVersion = v;
        hasConfigVersion = true;
        return true;
    }
    bool loadConfigVersion(uint32_t& outV) override {
        if (!hasConfigVersion) return false;
        outV = configVersion;
        return true;
    }
    bool saveHouseholdSnapshot(const void* data, size_t size) override {
        if (!data || size == 0 || size > sizeof(householdSnapshot)) return false;
        std::memcpy(householdSnapshot, data, size);
        householdSnapshotSize = size;
        return true;
    }
    bool loadHouseholdSnapshot(void* outData, size_t maxSize, size_t& outReadSize) override {
        outReadSize = 0;
        if (householdSnapshotSize == 0 || !outData || maxSize < householdSnapshotSize) return false;
        std::memcpy(outData, householdSnapshot, householdSnapshotSize);
        outReadSize = householdSnapshotSize;
        return true;
    }
    bool saveOwnerClientId(const char* clientId) override {
        if (!clientId || clientId[0] == '\0') { ownerClientId[0] = '\0'; return true; }
        std::strncpy(ownerClientId, clientId, sizeof(ownerClientId) - 1);
        ownerClientId[sizeof(ownerClientId) - 1] = '\0';
        return true;
    }
    bool loadOwnerClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        if (ownerClientId[0] == '\0') return false;
        std::strncpy(outClientId, ownerClientId, maxLen - 1);
        outClientId[maxLen - 1] = '\0';
        return true;
    }
    bool savePairedPhoneName(const char* phoneName) override {
        if (!phoneName || phoneName[0] == '\0') { pairedPhoneName[0] = '\0'; return true; }
        std::strncpy(pairedPhoneName, phoneName, sizeof(pairedPhoneName) - 1);
        pairedPhoneName[sizeof(pairedPhoneName) - 1] = '\0';
        return true;
    }
    bool loadPairedPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        if (pairedPhoneName[0] == '\0') return false;
        std::strncpy(outPhoneName, pairedPhoneName, maxLen - 1);
        outPhoneName[maxLen - 1] = '\0';
        return true;
    }
    bool saveCoParentClientId(const char* clientId) override {
        if (!clientId || clientId[0] == '\0') { coParentClientId[0] = '\0'; return true; }
        std::strncpy(coParentClientId, clientId, sizeof(coParentClientId) - 1);
        coParentClientId[sizeof(coParentClientId) - 1] = '\0';
        return true;
    }
    bool loadCoParentClientId(char* outClientId, size_t maxLen) override {
        if (!outClientId || maxLen == 0) return false;
        outClientId[0] = '\0';
        if (coParentClientId[0] == '\0') return false;
        std::strncpy(outClientId, coParentClientId, maxLen - 1);
        outClientId[maxLen - 1] = '\0';
        return true;
    }
    bool saveCoParentPhoneName(const char* phoneName) override {
        if (!phoneName || phoneName[0] == '\0') { coParentPhoneName[0] = '\0'; return true; }
        std::strncpy(coParentPhoneName, phoneName, sizeof(coParentPhoneName) - 1);
        coParentPhoneName[sizeof(coParentPhoneName) - 1] = '\0';
        return true;
    }
    bool loadCoParentPhoneName(char* outPhoneName, size_t maxLen) override {
        if (!outPhoneName || maxLen == 0) return false;
        outPhoneName[0] = '\0';
        if (coParentPhoneName[0] == '\0') return false;
        std::strncpy(outPhoneName, coParentPhoneName, maxLen - 1);
        outPhoneName[maxLen - 1] = '\0';
        return true;
    }
    bool saveHouseholdGeneration(uint32_t gen) override {
        householdGeneration = gen;
        hasHouseholdGeneration = true;
        return true;
    }
    bool loadHouseholdGeneration(uint32_t& outGen) override {
        if (!hasHouseholdGeneration) return false;
        outGen = householdGeneration;
        return true;
    }
    bool saveAppliedLockEpoch(uint32_t epoch) override {
        appliedLockEpoch = epoch;
        hasAppliedLockEpoch = true;
        return true;
    }
    bool loadAppliedLockEpoch(uint32_t& outEpoch) override {
        if (!hasAppliedLockEpoch) return false;
        outEpoch = appliedLockEpoch;
        return true;
    }
    bool savePairEpoch(const char* ep) override {
        if (!ep) { pairEpoch[0] = '\0'; return true; }
        std::strncpy(pairEpoch, ep, sizeof(pairEpoch) - 1);
        pairEpoch[sizeof(pairEpoch) - 1] = '\0';
        return true;
    }
    bool loadPairEpoch(char* outEp, size_t maxLen) override {
        if (!outEp || maxLen == 0) return false;
        if (!pairEpoch[0]) { outEp[0] = '\0'; return false; }
        std::strncpy(outEp, pairEpoch, maxLen - 1);
        outEp[maxLen - 1] = '\0';
        return true;
    }
    bool saveHubCmdKey(const char* key) override {
        if (!key) { hubCmdKey[0] = '\0'; return true; }
        std::strncpy(hubCmdKey, key, sizeof(hubCmdKey) - 1);
        hubCmdKey[sizeof(hubCmdKey) - 1] = '\0';
        return true;
    }
    bool loadHubCmdKey(char* outKey, size_t maxLen) override {
        if (!outKey || maxLen == 0) return false;
        if (!hubCmdKey[0]) { outKey[0] = '\0'; return false; }
        std::strncpy(outKey, hubCmdKey, maxLen - 1);
        outKey[maxLen - 1] = '\0';
        return true;
    }
    bool saveSeatRev(uint32_t sr) override {
        seatRev = sr;
        hasSeatRev = true;
        return true;
    }
    bool loadSeatRev(uint32_t& outSr) override {
        if (!hasSeatRev) return false;
        outSr = seatRev;
        return true;
    }
    bool wipeHouseholdData(bool keepWifi) override {
        if (keepWifi) wipedKeepWifiCount++;
        else wipedAllCount++;
        configVersion = 0;
        hasConfigVersion = false;
        hasSavedHero = false;
        bandBufferSize = 0;
        householdSnapshotSize = 0;
        ownerClientId[0] = '\0';
        pairedPhoneName[0] = '\0';
        coParentClientId[0] = '\0';
        coParentPhoneName[0] = '\0';
        pairEpoch[0] = '\0';
        hubCmdKey[0] = '\0';
        seatRev = 0;
        hasSeatRev = false;
        appliedLockEpoch = 0;
        hasAppliedLockEpoch = false;
        return true;
    }
    bool factoryReset() override {
        return wipeHouseholdData(false);
    }

    HeroProfile savedHero{};
    bool hasSavedHero = false;
    uint8_t bandBuffer[2048]{};
    size_t bandBufferSize = 0;
    uint8_t householdSnapshot[32768]{};
    size_t householdSnapshotSize = 0;
    uint32_t configVersion = 0;
    bool hasConfigVersion = false;
    char savedHhId[64]{"hh-test"};
    char savedBrokerUri[128]{"mqtt://mock:1883"};
    char ownerClientId[64]{};
    char pairedPhoneName[48]{};
    char coParentClientId[64]{};
    char coParentPhoneName[48]{};
    uint32_t householdGeneration = 1;
    bool hasHouseholdGeneration = false;
    uint32_t appliedLockEpoch = 0;
    bool hasAppliedLockEpoch = false;
    char pairEpoch[64]{};
    char hubCmdKey[80]{};
    uint32_t seatRev = 0;
    bool hasSeatRev = false;
    uint32_t wipedKeepWifiCount = 0;
    uint32_t wipedAllCount = 0;
};

class MockCloudTransport : public ICloudTransport {
public:
    bool connect(const char*, const char*) override { m_connected = true; return true; }
    void disconnect() override { m_connected = false; }
    bool isConnected() const override { return m_connected; }
    bool isWifiConnected() const override { return m_connected; }
    bool publishTelemetry(const char* topic, const char* jsonPayload) override {
        return publishTelemetry(topic, jsonPayload, 1, false);
    }
    bool publishTelemetry(const char* topic, const char* jsonPayload, int qos) override {
        return publishTelemetry(topic, jsonPayload, qos, false);
    }
    bool publishTelemetry(const char* topic, const char* jsonPayload, int, bool retain) override {
        const size_t slot = historyCount % kHistory;
        std::snprintf(historyTopics[slot], sizeof(historyTopics[slot]), "%s", topic ? topic : "");
        std::snprintf(historyPayloads[slot], sizeof(historyPayloads[slot]), "%s",
                      jsonPayload ? jsonPayload : "");
        historyRetain[slot] = retain;
        historyCount++;
        return true;
    }
    bool subscribe(const char*) override { return true; }
    void setMessageHandler(MqttMessageHandler handler, void* userData) override {
        m_handler = handler;
        m_userData = userData;
    }
    uint32_t syncNetworkTime() override { return mockEpoch; }
    uint32_t getCurrentEpoch() const override { return mockEpoch; }
    const char* getHubId() const override { return "HF-HUB-V2TEST"; }
    const char* getHouseholdId() const override { return m_hhId; }
    void setHouseholdId(const char* hhId) override {
        if (hhId) std::strncpy(m_hhId, hhId, sizeof(m_hhId) - 1);
    }
    void loop() override {}

    void simulateIncomingMessage(const char* topic, const char* payload) {
        if (m_handler) m_handler(topic, payload, payload ? std::strlen(payload) : 0, m_userData);
    }

    const char* findRecentPayload(const char* needle, const char** outTopic = nullptr) const {
        const size_t n = historyCount < kHistory ? historyCount : kHistory;
        for (size_t i = 0; i < n; ++i) {
            const size_t slot = (historyCount - 1 - i) % kHistory;
            if (!needle || std::strstr(historyPayloads[slot], needle)) {
                if (outTopic) *outTopic = historyTopics[slot];
                return historyPayloads[slot];
            }
        }
        return nullptr;
    }

    const char* findRecentByTopic(const char* topicSubstr, size_t nth = 0, bool* outRetain = nullptr) const {
        const size_t n = historyCount < kHistory ? historyCount : kHistory;
        size_t seen = 0;
        for (size_t i = 0; i < n; ++i) {
            const size_t slot = (historyCount - 1 - i) % kHistory;
            if (topicSubstr && std::strstr(historyTopics[slot], topicSubstr)) {
                if (seen++ == nth) {
                    if (outRetain) *outRetain = historyRetain[slot];
                    return historyPayloads[slot];
                }
            }
        }
        return nullptr;
    }

    static constexpr size_t kHistory = 64;
    char historyTopics[kHistory][160]{};
    char historyPayloads[kHistory][4096]{};
    bool historyRetain[kHistory]{};
    size_t historyCount = 0;
    bool m_connected = false;
    uint32_t mockEpoch = 1725580800;
    char m_hhId[64]{"hh-test"};
    MqttMessageHandler m_handler = nullptr;
    void* m_userData = nullptr;
};

void setUp(void) {}
void tearDown(void) {}

void test_pairing_v2_crypto_golden_vectors() {
    const char* pairSecret = "0123456789abcdef0123456789abcdef";
    const char* hubId = "HF-HUB-V2TEST";
    const char* pairEpoch = "ep_1700000000_a1b2c3d4";
    const char* clientId = "pwa_parent_001";
    const char* requestId = "req_42";

    char cmdKey[65];
    PairingCrypto::deriveHubCmdKey(pairSecret, hubId, pairEpoch, cmdKey);
    TEST_ASSERT_EQUAL_STRING("79082f28920722923ac5b5949693713c535b7a18fbc963d6e28759769d23888a", cmdKey);

    char claimProof[65];
    PairingCrypto::computeClaimProof(pairSecret, hubId, pairEpoch, clientId, claimProof);
    TEST_ASSERT_EQUAL_STRING("08371de0f8266851108d18a463aa7863e031b47c34fdf743a073c500ea4a873e", claimProof);

    char claimVerifier[65];
    PairingCrypto::deriveClaimVerifier(cmdKey, claimVerifier);
    TEST_ASSERT_EQUAL_STRING("d815869c1237b54d2543c5cd092fee031bbea770adf4cc126dab19b03cd855dd", claimVerifier);

    char seatHash[17];
    PairingCrypto::computeSeatHash(clientId, seatHash);
    TEST_ASSERT_EQUAL_STRING("1ac302695bdd936b", seatHash);

    char attest[33];
    PairingCrypto::computeHubAttestation(cmdKey, hubId, pairEpoch, clientId, requestId, attest);
    TEST_ASSERT_EQUAL_STRING("bf3f3094fa85d76dc9c00e67a10ce07d", attest);

    char cmdSig[33];
    PairingCrypto::computeCommandSig(cmdKey, hubId, pairEpoch, "HUB_RELEASE", requestId, clientId, cmdSig);
    TEST_ASSERT_EQUAL_STRING("b3018f8cb940213e37b9f28f0c400150", cmdSig);

    char revSig[33];
    PairingCrypto::computeRevocationSig(cmdKey, hubId, pairEpoch, revSig);
    TEST_ASSERT_EQUAL_STRING("0ce84602e0656f818bdfad25e1764720", revSig);

    TEST_ASSERT_TRUE(PairingCrypto::constTimeEqual(cmdSig, "b3018f8cb940213e37b9f28f0c400150"));
    TEST_ASSERT_FALSE(PairingCrypto::constTimeEqual(cmdSig, "b3018f8cb940213e37b9f28f0c400151"));
}

void test_v2_claim_attestation_zero_leak_reclaim_and_direct_release() {
    MockNfcReader nfc;
    MockAudioEngine audio;
    MockDisplayEngine display;
    MockStorageService storage;
    MockCloudTransport cloud;
    TappyHeroesCoordinator coord(&nfc, &audio, &display, &storage, &cloud);
    TEST_ASSERT_TRUE(coord.initialize());
    cloud.connect("ssid", "pass");

    // 1. Mint v2 Pair QR secret + epoch
    coord.mintClaimNonce();
    char ep1[64]{};
    char sec1[80]{};
    std::strncpy(ep1, coord.getActiveQrPairEpoch(), sizeof(ep1) - 1);
    std::strncpy(sec1, coord.getPairSecret(), sizeof(sec1) - 1);
    TEST_ASSERT_TRUE(ep1[0] != '\0' && sec1[0] != '\0');

    const char* momCid = "pwa_mom_v2";
    char proof1[65]{};
    PairingCrypto::computeClaimProof(sec1, cloud.getHubId(), ep1, momCid, proof1);

    char claimJson1[512];
    std::snprintf(claimJson1, sizeof(claimJson1),
                  "{\"action\":\"HUB_CLAIM\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"req_v2_1\","
                  "\"pair_epoch\":\"%s\",\"claim_proof\":\"%s\",\"phone_name\":\"Mom iPhone\"}",
                  cloud.getHubId(), momCid, ep1, proof1);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", claimJson1);
    coord.update();

    TEST_ASSERT_TRUE(coord.isPaired());
    char cmdKey1[65]{};
    PairingCrypto::deriveHubCmdKey(sec1, cloud.getHubId(), ep1, cmdKey1);
    char expectedAttest[33]{};
    PairingCrypto::computeHubAttestation(cmdKey1, cloud.getHubId(), ep1, momCid, "req_v2_1", expectedAttest);

    const char* ack1 = cloud.findRecentPayload("req_v2_1");
    TEST_ASSERT_NOT_NULL(ack1);
    TEST_ASSERT_NOT_NULL(std::strstr(ack1, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(ack1, expectedAttest));

    // Check zero-PII retained PAIRING_STATE on /pairing
    const char* pairing1 = cloud.findRecentByTopic("/pairing");
    TEST_ASSERT_NOT_NULL(pairing1);
    TEST_ASSERT_NOT_NULL(std::strstr(pairing1, "\"type\":\"PAIRING_STATE\""));
    TEST_ASSERT_NOT_NULL(std::strstr(pairing1, "\"state\":\"paired\""));
    TEST_ASSERT_NOT_NULL(std::strstr(pairing1, "\"claim_verifier\":\""));
    TEST_ASSERT_NOT_NULL(std::strstr(pairing1, "\"seat0_hash\":\""));
    TEST_ASSERT_NULL(std::strstr(pairing1, "\"owner_client_id\""));
    TEST_ASSERT_NULL(std::strstr(pairing1, "Mom iPhone"));

    // 2. Push child Luna onto Hub before Buyer reclaims via new QR
    cloud.simulateIncomingMessage(
        "households/hh-test/hubs/HF-HUB-V2TEST/cmd",
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"client_id\":\"pwa_mom_v2\",\"request_id\":\"s1\","
        "\"config_version\":5,\"lock_epoch\":1,\"expect_ack\":true,"
        "\"children\":[{\"id\":\"c_luna\",\"name\":\"Luna\",\"points\":20,\"quests\":[]}]}");
    coord.update();
    ChildProfile checkLuna{};
    TEST_ASSERT_TRUE(coord.getAppState().getChildByIndex(0, checkLuna));
    TEST_ASSERT_EQUAL_STRING("Luna", checkLuna.name);

    // 3. Reclaim by a second buyer scanning physical Pair QR -> Zero-Leak must wipe Luna!
    coord.mintClaimNonce();
    char ep2[64]{};
    char sec2[80]{};
    std::strncpy(ep2, coord.getActiveQrPairEpoch(), sizeof(ep2) - 1);
    std::strncpy(sec2, coord.getPairSecret(), sizeof(sec2) - 1);
    TEST_ASSERT_TRUE(std::strcmp(ep1, ep2) != 0);

    const char* buyerCid = "pwa_buyer_v2";
    char proof2[65]{};
    PairingCrypto::computeClaimProof(sec2, cloud.getHubId(), ep2, buyerCid, proof2);
    char claimJson2[512];
    std::snprintf(claimJson2, sizeof(claimJson2),
                  "{\"action\":\"HUB_CLAIM\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"req_v2_2\","
                  "\"pair_epoch\":\"%s\",\"claim_proof\":\"%s\",\"phone_name\":\"Buyer Phone\"}",
                  cloud.getHubId(), buyerCid, ep2, proof2);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", claimJson2);
    coord.update();

    TEST_ASSERT_FALSE(coord.getAppState().getChildByIndex(0, checkLuna));
    TEST_ASSERT_TRUE(storage.wipedKeepWifiCount >= 1);

    // 4. Direct HMAC-signed HUB_RELEASE (no 4-digit glass code!)
    char cmdKey2[65]{};
    PairingCrypto::deriveHubCmdKey(sec2, cloud.getHubId(), ep2, cmdKey2);
    char relSig[33]{};
    PairingCrypto::computeCommandSig(cmdKey2, cloud.getHubId(), ep2, "HUB_RELEASE", "req_rel_1", buyerCid, relSig);

    char relJson[512];
    std::snprintf(relJson, sizeof(relJson),
                  "{\"action\":\"HUB_RELEASE\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"req_rel_1\",\"direct\":true,"
                  "\"pair_epoch\":\"%s\",\"sig\":\"%s\"}",
                  cloud.getHubId(), buyerCid, ep2, relSig);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", relJson);
    coord.update();

    const char* relAck = cloud.findRecentPayload("req_rel_1");
    TEST_ASSERT_NOT_NULL(relAck);
    TEST_ASSERT_NOT_NULL(std::strstr(relAck, "\"ok\":true"));
    TEST_ASSERT_NOT_NULL(std::strstr(relAck, "\"released\""));
    TEST_ASSERT_FALSE(coord.isPaired());
}

void test_v2_sync_seats_revocation_tombstone_and_lockout_and_factory_reset() {
    MockNfcReader nfc;
    MockAudioEngine audio;
    MockDisplayEngine display;
    MockStorageService storage;
    MockCloudTransport cloud;
    TappyHeroesCoordinator coord(&nfc, &audio, &display, &storage, &cloud);
    TEST_ASSERT_TRUE(coord.initialize());
    cloud.connect("ssid", "pass");

    coord.mintClaimNonce();
    char ep[64]{}, sec[80]{};
    std::strncpy(ep, coord.getActiveQrPairEpoch(), sizeof(ep) - 1);
    std::strncpy(sec, coord.getPairSecret(), sizeof(sec) - 1);
    const char* momCid = "pwa_mom_s0";
    char proof[65]{};
    PairingCrypto::computeClaimProof(sec, cloud.getHubId(), ep, momCid, proof);
    char claimJson[512];
    std::snprintf(claimJson, sizeof(claimJson),
                  "{\"action\":\"HUB_CLAIM\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"c_s0\","
                  "\"pair_epoch\":\"%s\",\"claim_proof\":\"%s\",\"phone_name\":\"Mom\"}",
                  cloud.getHubId(), momCid, ep, proof);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", claimJson);
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(1, coord.pairedSeatCount());

    char cmdKey[65]{};
    PairingCrypto::deriveHubCmdKey(sec, cloud.getHubId(), ep, cmdKey);

    // 1. SYNC_SEATS registers Co-Parent Seat 1 + rejects stale replay
    char syncSig[33]{};
    PairingCrypto::computeCommandSig(cmdKey, cloud.getHubId(), ep, "SYNC_SEATS", "ss_1", momCid, syncSig);
    char ssJson[512];
    std::snprintf(ssJson, sizeof(ssJson),
                  "{\"action\":\"SYNC_SEATS\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"ss_1\",\"pair_epoch\":\"%s\",\"sig\":\"%s\","
                  "\"seat_rev\":2,\"seat0_name\":\"Mom\",\"seat1_client_id\":\"pwa_dad_s1\",\"seat1_name\":\"Dad\"}",
                  cloud.getHubId(), momCid, ep, syncSig);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", ssJson);
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(2, coord.pairedSeatCount());
    TEST_ASSERT_EQUAL_UINT32(2, coord.getSeatRev());

    char staleSig[33]{};
    PairingCrypto::computeCommandSig(cmdKey, cloud.getHubId(), ep, "SYNC_SEATS", "ss_stale", momCid, staleSig);
    char ssStale[512];
    std::snprintf(ssStale, sizeof(ssStale),
                  "{\"action\":\"SYNC_SEATS\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"ss_stale\",\"pair_epoch\":\"%s\",\"sig\":\"%s\","
                  "\"seat_rev\":1,\"seat1_client_id\":\"\",\"seat1_name\":\"\"}",
                  cloud.getHubId(), momCid, ep, staleSig);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", ssStale);
    coord.update();
    TEST_ASSERT_EQUAL_UINT8(2, coord.pairedSeatCount()); // unchanged

    // 2. Seat 1 cannot call factory_reset (Seat 0 only)
    const char* s1Freset = "{\"action\":\"factory_reset\",\"client_id\":\"pwa_dad_s1\",\"request_id\":\"fr_s1\"}";
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", s1Freset);
    coord.update();
    TEST_ASSERT_TRUE(coord.isPaired());
    TEST_ASSERT_EQUAL_UINT32(0, storage.wipedAllCount);

    // 3. Invalid v2 signature rejects with "invalid_sig", and 5 wrong glass codes lock ("code_locked")
    char badRel[256];
    std::snprintf(badRel, sizeof(badRel),
                  "{\"action\":\"HUB_RELEASE\",\"client_id\":\"%s\",\"request_id\":\"bad_sig_1\","
                  "\"direct\":true,\"pair_epoch\":\"%s\",\"sig\":\"00000000000000000000000000000000\"}",
                  momCid, ep);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", badRel);
    coord.update();
    const char* badSigAck = cloud.findRecentPayload("bad_sig_1");
    TEST_ASSERT_NOT_NULL(badSigAck);
    TEST_ASSERT_NOT_NULL(std::strstr(badSigAck, "invalid_sig"));

    char chalSig[33]{};
    PairingCrypto::computeCommandSig(cmdKey, cloud.getHubId(), ep, "HUB_RELEASE", "chal_1", momCid, chalSig);
    char chalJson[320];
    std::snprintf(chalJson, sizeof(chalJson),
                  "{\"action\":\"HUB_RELEASE\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"chal_1\",\"pair_epoch\":\"%s\",\"sig\":\"%s\"}",
                  cloud.getHubId(), momCid, ep, chalSig);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", chalJson);
    coord.update();
    TEST_ASSERT_TRUE(coord.isUnpairChallengeActive());

    for (int i = 0; i < 5; ++i) {
        char rid[24];
        std::snprintf(rid, sizeof(rid), "wrong_%d", i);
        char wSig[33]{};
        PairingCrypto::computeCommandSig(cmdKey, cloud.getHubId(), ep, "HUB_RELEASE", rid, momCid, wSig);
        char wrongJson[360];
        std::snprintf(wrongJson, sizeof(wrongJson),
                      "{\"action\":\"HUB_RELEASE\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                      "\"client_id\":\"%s\",\"request_id\":\"%s\",\"confirm_code\":\"0000\","
                      "\"pair_epoch\":\"%s\",\"sig\":\"%s\"}",
                      cloud.getHubId(), momCid, rid, ep, wSig);
        cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", wrongJson);
        coord.update();
    }
    const char* lockAck = cloud.findRecentPayload("wrong_4");
    TEST_ASSERT_NOT_NULL(lockAck);
    TEST_ASSERT_NOT_NULL(std::strstr(lockAck, "code_locked"));
    TEST_ASSERT_FALSE(coord.isUnpairChallengeActive());

    // 4. Signed retained /revocation tombstone wipes hub + clears /revocation
    char revSig[33]{};
    PairingCrypto::computeRevocationSig(cmdKey, cloud.getHubId(), ep, revSig);
    char tombJson[256];
    std::snprintf(tombJson, sizeof(tombJson),
                  "{\"type\":\"REVOCATION_TOMBSTONE\",\"hub_id\":\"%s\",\"revoked_pair_epoch\":\"%s\",\"sig\":\"%s\"}",
                  cloud.getHubId(), ep, revSig);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/revocation", tombJson);
    coord.update();

    TEST_ASSERT_FALSE(coord.isPaired());
    bool clearedRetain = false;
    const char* clearedRev = cloud.findRecentByTopic("/revocation", 0, &clearedRetain);
    TEST_ASSERT_NOT_NULL(clearedRev);
    TEST_ASSERT_TRUE(clearedRetain);
    TEST_ASSERT_EQUAL_STRING("", clearedRev);

    // 5. Re-pair and test Seat 0 signed factory_reset wipes everything (keepWifi=false)
    coord.mintClaimNonce();
    char epF[64]{}, secF[80]{};
    std::strncpy(epF, coord.getActiveQrPairEpoch(), sizeof(epF) - 1);
    std::strncpy(secF, coord.getPairSecret(), sizeof(secF) - 1);
    char proofF[65]{};
    PairingCrypto::computeClaimProof(secF, cloud.getHubId(), epF, momCid, proofF);
    char claimF[512];
    std::snprintf(claimF, sizeof(claimF),
                  "{\"action\":\"HUB_CLAIM\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"c_f\",\"pair_epoch\":\"%s\",\"claim_proof\":\"%s\"}",
                  cloud.getHubId(), momCid, epF, proofF);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", claimF);
    coord.update();
    TEST_ASSERT_TRUE(coord.isPaired());

    char cmdKeyF[65]{};
    PairingCrypto::deriveHubCmdKey(secF, cloud.getHubId(), epF, cmdKeyF);
    char frSig[33]{};
    PairingCrypto::computeCommandSig(cmdKeyF, cloud.getHubId(), epF, "factory_reset", "fr_s0", momCid, frSig);
    char frJson[384];
    std::snprintf(frJson, sizeof(frJson),
                  "{\"action\":\"factory_reset\",\"hub_id\":\"%s\",\"household_id\":\"hh-test\","
                  "\"client_id\":\"%s\",\"request_id\":\"fr_s0\",\"pair_epoch\":\"%s\",\"sig\":\"%s\"}",
                  cloud.getHubId(), momCid, epF, frSig);
    cloud.simulateIncomingMessage("households/hh-test/hubs/HF-HUB-V2TEST/cmd", frJson);
    coord.update();

    TEST_ASSERT_FALSE(coord.isPaired());
    TEST_ASSERT_EQUAL_UINT32(1, storage.wipedAllCount);
    const char* frAck = cloud.findRecentPayload("FACTORY_RESET_ACK");
    TEST_ASSERT_NOT_NULL(frAck);
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_pairing_v2_crypto_golden_vectors);
    RUN_TEST(test_v2_claim_attestation_zero_leak_reclaim_and_direct_release);
    RUN_TEST(test_v2_sync_seats_revocation_tombstone_and_lockout_and_factory_reset);
    return UNITY_END();
}
