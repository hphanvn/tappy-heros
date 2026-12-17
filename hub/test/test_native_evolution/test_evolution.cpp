// =============================================================================
// Native Evolution unit tests — THIMG1 + household sync parse + asset cache
// =============================================================================

#include <unity.h>
#include <cstring>
#include <vector>

#include "domain/Thimg1.h"
#include "domain/EvolutionSync.h"
#include "domain/EvolutionPrefetch.h"
#include "domain/EvolutionAssetStore.h"
#include "domain/Sha256.h"
#include "adapters/SyntheticEvolutionFetcher.h"
#include "adapters/EvolutionHttpsFetcher.h"
#include "app/AppState.h"

using namespace tappyheroes::domain;
using namespace tappyheroes::app;
using tappyheroes::adapters::syntheticEvolutionFetch;
using tappyheroes::adapters::httpsEvolutionFetch;
using tappyheroes::adapters::urlLooksGeared;

static void fillRgb565(uint8_t* pixels, size_t count, uint8_t seed) {
    for (size_t i = 0; i < count; ++i) {
        pixels[i] = static_cast<uint8_t>(seed + i * 17);
    }
}

void test_thimg1_round_trip_rgb565() {
    constexpr uint16_t W = 16;
    constexpr uint16_t H = 16;
    uint8_t pixels[W * H * 2];
    fillRgb565(pixels, sizeof(pixels), 0x5A);
    uint8_t buf[kThimg1HeaderSize + sizeof(pixels)];
    size_t outLen = 0;
    TEST_ASSERT_TRUE(thimg1EncodeRgb565(W, H, pixels, buf, sizeof(buf), outLen));
    Thimg1Header hdr{};
    TEST_ASSERT_TRUE(thimg1Validate(buf, outLen, hdr));
    TEST_ASSERT_EQUAL_UINT16(W, hdr.width);
    TEST_ASSERT_EQUAL_UINT16(H, hdr.height);
    TEST_ASSERT_TRUE(hdr.cf == Thimg1ColorFormat::RGB565);
}

void test_thimg1_round_trip_rgb565a8() {
    constexpr uint16_t W = 8;
    constexpr uint16_t H = 8;
    uint8_t pixels[W * H * 3];
    for (size_t i = 0; i < sizeof(pixels); ++i) {
        pixels[i] = static_cast<uint8_t>(0xA0 + i);
    }
    // Checker alpha: every other pixel transparent
    for (size_t i = 0; i < W * H; ++i) {
        pixels[i * 3 + 2] = (i & 1u) ? 0xFF : 0x00;
    }
    uint8_t buf[kThimg1HeaderSize + sizeof(pixels)];
    size_t outLen = 0;
    TEST_ASSERT_TRUE(
        thimg1Encode(W, H, Thimg1ColorFormat::RGB565A8, pixels, buf, sizeof(buf), outLen));
    Thimg1Header hdr{};
    TEST_ASSERT_TRUE(thimg1Validate(buf, outLen, hdr));
    TEST_ASSERT_EQUAL_UINT16(W, hdr.width);
    TEST_ASSERT_EQUAL_UINT16(H, hdr.height);
    TEST_ASSERT_TRUE(hdr.cf == Thimg1ColorFormat::RGB565A8);
    TEST_ASSERT_EQUAL(kThimg1HeaderSize + W * H * 3, (int)outLen);
}

void test_thimg1_rejects_bad_magic() {
    constexpr uint16_t W = 8;
    constexpr uint16_t H = 8;
    uint8_t pixels[W * H * 2];
    fillRgb565(pixels, sizeof(pixels), 1);
    uint8_t buf[kThimg1HeaderSize + sizeof(pixels)];
    size_t outLen = 0;
    TEST_ASSERT_TRUE(thimg1EncodeRgb565(W, H, pixels, buf, sizeof(buf), outLen));
    buf[0] = 0;
    Thimg1Header hdr{};
    TEST_ASSERT_FALSE(thimg1Validate(buf, outLen, hdr));
}

void test_thimg1_rejects_crc_mismatch() {
    constexpr uint16_t W = 8;
    constexpr uint16_t H = 8;
    uint8_t pixels[W * H * 2];
    fillRgb565(pixels, sizeof(pixels), 2);
    uint8_t buf[kThimg1HeaderSize + sizeof(pixels)];
    size_t outLen = 0;
    TEST_ASSERT_TRUE(thimg1EncodeRgb565(W, H, pixels, buf, sizeof(buf), outLen));
    buf[kThimg1HeaderSize] ^= 0xFF;
    Thimg1Header hdr{};
    TEST_ASSERT_FALSE(thimg1Validate(buf, outLen, hdr));
}

/// EV-S-01/02: nested evolution assets must not truncate quest parse; meta extracted.
void test_household_sync_parses_evolution_ready_meta() {
    AppState state;
    const char* json =
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"config_version\":42,\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":10,"
        "\"hero_type\":\"dragon\",\"hero_stage\":1,\"quests\":[{"
        "\"quest_id\":\"quest-evo-1\",\"quest_name\":\"Clean room\",\"points\":20,"
        "\"start_time\":1728000000,\"is_completed\":false,\"has_voice_note\":false,"
        "\"evolution\":{"
        "\"schema_version\":1,\"status\":\"ready\",\"class_id\":\"WARRIOR\","
        "\"class_label\":\"Knight\",\"manifest_version\":3,"
        "\"congrats_line\":\"Featherblade ready!\","
        "\"plate\":{\"w\":160,\"h\":240,\"cf\":\"RGB565A8\"},"
        "\"assets\":{"
        "\"l1\":{\"url\":\"https://cdn.example/l1.bin\",\"sha256\":\"aaaaaaaaaaaaaaaa\",\"bytes\":100},"
        "\"geared\":{\"url\":\"https://cdn.example/g.bin\",\"sha256\":\"bbbbbbbbbbbbbbbb\",\"bytes\":100}"
        "}}}]}]}";
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(json));
    TEST_ASSERT_EQUAL(1, (int)state.totalAssignedQuestCount());
    ChildProfile child{};
    TEST_ASSERT_TRUE(state.getChildById("child-leo", child));
    TEST_ASSERT_EQUAL_STRING("quest-evo-1", child.quests[0].questId);
    TEST_ASSERT_EQUAL_STRING("Clean room", child.quests[0].questName);
    TEST_ASSERT_EQUAL_UINT32(20, child.quests[0].points);
    TEST_ASSERT_TRUE(child.quests[0].evolution.status == EvolutionSyncStatus::Ready);
    TEST_ASSERT_EQUAL_STRING("WARRIOR", child.quests[0].evolution.classId);
    TEST_ASSERT_EQUAL_STRING("Knight", child.quests[0].evolution.classLabel);
    TEST_ASSERT_EQUAL_STRING("Featherblade ready!", child.quests[0].evolution.congratsLine);
    TEST_ASSERT_EQUAL_UINT16(3, child.quests[0].evolution.manifestVersion);
}

void test_household_sync_unknown_evolution_schema_still_applies_quest() {
    AppState state;
    const char* json =
        "{\"config_version\":43,\"children\":[{"
        "\"child_id\":\"child-mia\",\"name\":\"Mia\",\"current_points\":0,\"quests\":[{"
        "\"quest_id\":\"q2\",\"quest_name\":\"Read\",\"points\":15,\"start_time\":1,"
        "\"is_completed\":false,"
        "\"evolution\":{\"schema_version\":99,\"status\":\"ready\",\"assets\":{}}"
        "}]}]}";
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(json));
    ChildProfile child{};
    TEST_ASSERT_TRUE(state.getChildById("child-mia", child));
    TEST_ASSERT_EQUAL_STRING("q2", child.quests[0].questId);
    TEST_ASSERT_TRUE(child.quests[0].evolution.status == EvolutionSyncStatus::UnsupportedSchema);
}

void test_household_sync_generating_has_no_asset_urls() {
    AppState state;
    const char* json =
        "{\"config_version\":44,\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,\"quests\":[{"
        "\"quest_id\":\"q-gen\",\"quest_name\":\"Tidy\",\"points\":10,\"start_time\":1,"
        "\"is_completed\":false,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"generating\",\"class_id\":\"MAGE\"}"
        "}]}]}";
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(json));
    ChildProfile child{};
    TEST_ASSERT_TRUE(state.getChildById("child-leo", child));
    TEST_ASSERT_TRUE(child.quests[0].evolution.status == EvolutionSyncStatus::Generating);
    TEST_ASSERT_EQUAL_STRING("MAGE", child.quests[0].evolution.classId);

    EvolutionAssetEntry entries[4]{};
    const size_t n = AppState::parseEvolutionAssetsFromSyncJson(json, entries, 4);
    TEST_ASSERT_EQUAL(0, (int)n); // generating must not enqueue prefetch URLs
}

void test_parse_evolution_assets_dual_child_same_quest_id() {
    const char* json =
        "{\"config_version\":45,\"children\":["
        "{\"child_id\":\"child-leo\",\"name\":\"Leo\",\"quests\":[{"
        "\"quest_id\":\"shared\",\"quest_name\":\"Tidy\",\"points\":25,\"start_time\":1,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":1,"
        "\"assets\":{"
        "\"l1\":{\"url\":\"https://cdn.example/leo/l1.bin\",\"sha256\":\"1111111111111111\",\"bytes\":10},"
        "\"geared\":{\"url\":\"https://cdn.example/leo/g.bin\",\"sha256\":\"2222222222222222\",\"bytes\":10}"
        "}}}]},"
        "{\"child_id\":\"child-mia\",\"name\":\"Mia\",\"quests\":[{"
        "\"quest_id\":\"shared\",\"quest_name\":\"Tidy\",\"points\":25,\"start_time\":1,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\",\"manifest_version\":1,"
        "\"assets\":{"
        "\"l1\":{\"url\":\"https://cdn.example/mia/l1.bin\",\"sha256\":\"3333333333333333\",\"bytes\":10},"
        "\"geared\":{\"url\":\"https://cdn.example/mia/g.bin\",\"sha256\":\"4444444444444444\",\"bytes\":10}"
        "}}}]}"
        "]}";
    EvolutionAssetEntry entries[4]{};
    const size_t n = AppState::parseEvolutionAssetsFromSyncJson(json, entries, 4);
    TEST_ASSERT_EQUAL(2, (int)n);
    TEST_ASSERT_EQUAL_STRING("child-leo", entries[0].childId);
    TEST_ASSERT_EQUAL_STRING("child-mia", entries[1].childId);
    TEST_ASSERT_EQUAL_STRING("shared", entries[0].questId);
    TEST_ASSERT_EQUAL_STRING("shared", entries[1].questId);
    TEST_ASSERT_TRUE(std::strcmp(entries[0].l1Url, entries[1].l1Url) != 0);

    EvolutionAssetCache cache;
    TEST_ASSERT_TRUE(cache.remember(entries[0]));
    TEST_ASSERT_TRUE(cache.remember(entries[1]));
    TEST_ASSERT_EQUAL(2, (int)cache.count());
    const EvolutionAssetEntry* leo = cache.find("child-leo", "shared");
    const EvolutionAssetEntry* mia = cache.find("child-mia", "shared");
    TEST_ASSERT_NOT_NULL(leo);
    TEST_ASSERT_NOT_NULL(mia);
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/leo/l1.bin", leo->l1Url);
    TEST_ASSERT_EQUAL_STRING("https://cdn.example/mia/l1.bin", mia->l1Url);
}

/// Two quests with nested evolution — second quest must still parse (brace-balance).
void test_household_sync_two_quests_with_nested_evolution() {
    AppState state;
    const char* json =
        "{\"config_version\":46,\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"quests\":["
        "{\"quest_id\":\"q1\",\"quest_name\":\"One\",\"points\":10,\"start_time\":1,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"ready\","
        "\"assets\":{\"l1\":{\"url\":\"https://cdn.example/a.bin\",\"sha256\":\"aaaaaaaaaaaaaaaa\",\"bytes\":1},"
        "\"geared\":{\"url\":\"https://cdn.example/b.bin\",\"sha256\":\"bbbbbbbbbbbbbbbb\",\"bytes\":1}}}},"
        "{\"quest_id\":\"q2\",\"quest_name\":\"Two\",\"points\":20,\"start_time\":2,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"generating\"}}"
        "]}]}";
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(json));
    ChildProfile child{};
    TEST_ASSERT_TRUE(state.getChildById("child-leo", child));
    TEST_ASSERT_EQUAL(2, (int)child.questCount);
    TEST_ASSERT_EQUAL_STRING("q1", child.quests[0].questId);
    TEST_ASSERT_EQUAL_STRING("q2", child.quests[1].questId);
    TEST_ASSERT_TRUE(child.quests[0].evolution.status == EvolutionSyncStatus::Ready);
    TEST_ASSERT_TRUE(child.quests[1].evolution.status == EvolutionSyncStatus::Generating);
}

void test_long_congrats_line_truncated_no_overflow() {
    AppState state;
    char longLine[128];
    std::memset(longLine, 'X', sizeof(longLine) - 1);
    longLine[sizeof(longLine) - 1] = '\0';
    char json[1024];
    std::snprintf(json, sizeof(json),
        "{\"config_version\":47,\"children\":[{\"child_id\":\"c1\",\"name\":\"A\",\"quests\":[{"
        "\"quest_id\":\"q\",\"quest_name\":\"N\",\"points\":5,\"start_time\":1,"
        "\"evolution\":{\"schema_version\":1,\"status\":\"failed\",\"congrats_line\":\"%s\"}}]}]}",
        longLine);
    TEST_ASSERT_TRUE(state.applyHouseholdStateSyncJson(json));
    ChildProfile child{};
    TEST_ASSERT_TRUE(state.getChildById("c1", child));
    TEST_ASSERT_TRUE(child.quests[0].evolution.status == EvolutionSyncStatus::Failed);
    TEST_ASSERT_TRUE(std::strlen(child.quests[0].evolution.congratsLine) <
                     kMaxEvolutionCongratsLen);
}

void test_synthetic_prefetch_l1_and_geared_ready() {
    EvolutionAssetEntry entry = EvolutionAssetEntry::makeEmpty();
    evolutionCopyStr(entry.childId, sizeof(entry.childId), "child-leo");
    evolutionCopyStr(entry.questId, sizeof(entry.questId), "quest-a");
    evolutionCopyStr(entry.l1Url, sizeof(entry.l1Url),
                     "https://cdn.example/evo/leo/quest-a/v1/l1.bin");
    evolutionCopyStr(entry.gearedUrl, sizeof(entry.gearedUrl),
                     "https://cdn.example/evo/leo/quest-a/v1/geared.bin");
    entry.localState = EvolutionLocalState::PendingFetch;

    EvolutionPrefetchEngine eng;
    TEST_ASSERT_TRUE(eng.prefetch(entry, syntheticEvolutionFetch, nullptr));
    TEST_ASSERT_TRUE(eng.l1Ready());
    TEST_ASSERT_TRUE(eng.gearedReady());
    TEST_ASSERT_TRUE(eng.bothReady());
    TEST_ASSERT_TRUE(eng.matches("child-leo", "quest-a"));
    // L1 and Geared must be different plates (color seed from URL).
    TEST_ASSERT_TRUE(std::memcmp(eng.l1Bytes(), eng.gearedBytes(), eng.l1Len()) != 0);
}

void test_evolution_play_latch_blocks_spam() {
    EvolutionAssetEntry entry = EvolutionAssetEntry::makeEmpty();
    evolutionCopyStr(entry.childId, sizeof(entry.childId), "c1");
    evolutionCopyStr(entry.questId, sizeof(entry.questId), "q1");
    evolutionCopyStr(entry.l1Url, sizeof(entry.l1Url), "https://cdn.example/l1.bin");
    evolutionCopyStr(entry.gearedUrl, sizeof(entry.gearedUrl), "https://cdn.example/geared.bin");

    EvolutionPrefetchEngine eng;
    TEST_ASSERT_TRUE(eng.prefetch(entry, syntheticEvolutionFetch, nullptr));
    TEST_ASSERT_TRUE(eng.beginPlay(1000, 4000));
    TEST_ASSERT_TRUE(eng.isPlaying(1500));
    TEST_ASSERT_FALSE(eng.beginPlay(1600, 4000)); // spam while latch held
    eng.endPlay();
    TEST_ASSERT_TRUE(eng.beginPlay(2000, 4000));
}

static bool fetchL1Only(const char* url, uint8_t* out, size_t outCap, size_t& outLen, void* ctx) {
    if (urlLooksGeared(url)) return false;
    return syntheticEvolutionFetch(url, out, outCap, outLen, ctx);
}

void test_prefetch_missing_geared_keeps_l1_partial() {
    EvolutionAssetEntry entry = EvolutionAssetEntry::makeEmpty();
    evolutionCopyStr(entry.childId, sizeof(entry.childId), "c1");
    evolutionCopyStr(entry.questId, sizeof(entry.questId), "q1");
    evolutionCopyStr(entry.l1Url, sizeof(entry.l1Url), "https://cdn.example/l1.bin");
    evolutionCopyStr(entry.gearedUrl, sizeof(entry.gearedUrl), "https://cdn.example/geared.bin");

    EvolutionPrefetchEngine eng;
    TEST_ASSERT_TRUE(eng.prefetch(entry, fetchL1Only, nullptr));
    TEST_ASSERT_TRUE(eng.l1Ready());
    TEST_ASSERT_FALSE(eng.gearedReady());
    TEST_ASSERT_FALSE(eng.beginPlay(0)); // NFC must use stock path
}

void test_sha256_abc_vector() {
    const char* msg = "abc";
    char hex[65];
    Sha256::hashHex(reinterpret_cast<const uint8_t*>(msg), 3, hex);
    TEST_ASSERT_EQUAL_STRING(
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", hex);
}

void test_asset_store_atomic_write_and_path() {
    EvolutionAssetStore store;
    char path[160];
    evoBuildAssetPath(path, sizeof(path), "child-leo", "quest-a", 3, "l1.bin");
    TEST_ASSERT_EQUAL_STRING("/evo/child-leo/quest-a/v3/l1.bin", path);
    const uint8_t data[] = {1, 2, 3, 4, 5};
    TEST_ASSERT_TRUE(store.writeAtomic(path, data, sizeof(data)));
    TEST_ASSERT_TRUE(store.exists(path));
    TEST_ASSERT_FALSE(store.exists("/evo/child-leo/quest-a/v3/l1.bin.part"));
    uint8_t out[8];
    size_t n = 0;
    TEST_ASSERT_TRUE(store.read(path, out, sizeof(out), n));
    TEST_ASSERT_EQUAL(5, n);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(data, out, 5);
    const uint8_t* peek = nullptr;
    size_t peekLen = 0;
    TEST_ASSERT_TRUE(store.peek(path, peek, peekLen));
    TEST_ASSERT_EQUAL(5, peekLen);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(data, peek, 5);
}

void test_asset_store_peek_latest_l1_for_child() {
    EvolutionAssetStore store;
    const uint8_t older[] = {1, 1, 1};
    const uint8_t newer[] = {9, 9, 9, 9};
    const uint8_t otherKid[] = {5, 5};
    const uint8_t geared[] = {7, 7, 7};
    char pathOld[160], pathNew[160], pathMia[160], pathGeared[160];
    evoBuildAssetPath(pathOld, sizeof(pathOld), "child-leo", "quest-a", 1, "l1.bin");
    evoBuildAssetPath(pathNew, sizeof(pathNew), "child-leo", "quest-b", 2, "l1.bin");
    evoBuildAssetPath(pathMia, sizeof(pathMia), "child-mia", "quest-a", 9, "l1.bin");
    evoBuildAssetPath(pathGeared, sizeof(pathGeared), "child-leo", "quest-b", 2, "geared.bin");
    TEST_ASSERT_TRUE(store.writeAtomic(pathOld, older, sizeof(older)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathMia, otherKid, sizeof(otherKid)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathGeared, geared, sizeof(geared)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathNew, newer, sizeof(newer))); // highest seq

    const uint8_t* data = nullptr;
    size_t len = 0;
    TEST_ASSERT_TRUE(store.peekLatestL1ForChild("child-leo", data, len));
    TEST_ASSERT_EQUAL(sizeof(newer), len);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(newer, data, sizeof(newer));

    TEST_ASSERT_TRUE(store.peekLatestL1ForChild("child-mia", data, len));
    TEST_ASSERT_EQUAL(sizeof(otherKid), len);
    TEST_ASSERT_EQUAL_UINT8_ARRAY(otherKid, data, sizeof(otherKid));

    TEST_ASSERT_FALSE(store.peekLatestL1ForChild("child-nobody", data, len));
}

void test_asset_store_list_l1_for_child_newest_first() {
    EvolutionAssetStore store;
    const uint8_t a[] = {1};
    const uint8_t b[] = {2, 2};
    const uint8_t c[] = {3, 3, 3};
    char pathA[160], pathB[160], pathC[160], pathMia[160];
    evoBuildAssetPath(pathA, sizeof(pathA), "child-leo", "quest-a", 1, "l1.bin");
    evoBuildAssetPath(pathB, sizeof(pathB), "child-leo", "quest-b", 1, "l1.bin");
    evoBuildAssetPath(pathC, sizeof(pathC), "child-leo", "quest-c", 2, "l1.bin");
    evoBuildAssetPath(pathMia, sizeof(pathMia), "child-mia", "quest-x", 1, "l1.bin");
    TEST_ASSERT_TRUE(store.writeAtomic(pathA, a, sizeof(a)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathMia, a, sizeof(a)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathB, b, sizeof(b)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathC, c, sizeof(c))); // newest seq

    EvolutionAssetStore::L1Plate plates[8]{};
    const size_t n = store.listL1ForChild("child-leo", plates, 8);
    TEST_ASSERT_EQUAL(3, n);
    TEST_ASSERT_EQUAL_STRING("quest-c", plates[0].questId);
    TEST_ASSERT_EQUAL(sizeof(c), plates[0].len);
    TEST_ASSERT_EQUAL_STRING("quest-b", plates[1].questId);
    TEST_ASSERT_EQUAL_STRING("quest-a", plates[2].questId);

    EvolutionAssetStore::L1Plate one{};
    TEST_ASSERT_EQUAL(1, store.listL1ForChild("child-leo", &one, 1));
    TEST_ASSERT_EQUAL_STRING("quest-c", one.questId);

    TEST_ASSERT_EQUAL(0, store.listL1ForChild("child-nobody", plates, 8));
}

void test_asset_store_sha_mismatch_never_commits() {
    EvolutionAssetStore store;
    uint8_t buf[kEvoSlabCap];
    size_t n = 0;
    // Wrong sha for synthetic plate → must not create final file.
    const auto st = store.fetchAndStore(
        "c1", "q1", 1, "l1.bin", "https://cdn.example/l1.bin",
        "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff", 0,
        httpsEvolutionFetch, buf, sizeof(buf), n);
    TEST_ASSERT_EQUAL(static_cast<int>(EvolutionFetchStatus::ShaMismatch), static_cast<int>(st));
    char path[160];
    evoBuildAssetPath(path, sizeof(path), "c1", "q1", 1, "l1.bin");
    TEST_ASSERT_FALSE(store.exists(path));
    TEST_ASSERT_EQUAL(0, store.fileCount());
}

static bool fetch403(const char* /*url*/, uint8_t* /*out*/, size_t /*outCap*/, size_t& outLen,
                     EvolutionFetchIo* io) {
    outLen = 0;
    if (io) io->httpCode = 403;
    return false;
}

void test_asset_store_http_403_maps_status() {
    EvolutionAssetStore store;
    uint8_t buf[64];
    size_t n = 0;
    const auto st = store.fetchAndStore("c1", "q1", 1, "l1.bin", "https://cdn.example/l1.bin",
                                        nullptr, 0, fetch403, buf, sizeof(buf), n);
    TEST_ASSERT_EQUAL(static_cast<int>(EvolutionFetchStatus::Http403), static_cast<int>(st));
}

void test_asset_store_gc_unreferenced_and_protect() {
    EvolutionAssetStore store;
    const uint8_t a[] = {1, 1};
    const uint8_t b[] = {2, 2, 2};
    const uint8_t gOld[] = {9, 9, 9};
    const uint8_t gLive[] = {8, 8};
    char pathA[160], pathB[160], pathGearedOld[160], pathGearedLive[160], pathL1OldVer[160];
    evoBuildAssetPath(pathA, sizeof(pathA), "c1", "old-quest", 1, "l1.bin");
    evoBuildAssetPath(pathB, sizeof(pathB), "c1", "live-quest", 2, "l1.bin");
    evoBuildAssetPath(pathGearedOld, sizeof(pathGearedOld), "c1", "old-quest", 1, "geared.bin");
    evoBuildAssetPath(pathGearedLive, sizeof(pathGearedLive), "c1", "live-quest", 2, "geared.bin");
    evoBuildAssetPath(pathL1OldVer, sizeof(pathL1OldVer), "c1", "live-quest", 1, "l1.bin");
    TEST_ASSERT_TRUE(store.writeAtomic(pathA, a, sizeof(a)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathB, b, sizeof(b)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathGearedOld, gOld, sizeof(gOld)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathGearedLive, gLive, sizeof(gLive)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathL1OldVer, a, sizeof(a)));
    EvolutionStoreKey refs[1]{};
    evolutionCopyStr(refs[0].childId, sizeof(refs[0].childId), "c1");
    evolutionCopyStr(refs[0].questId, sizeof(refs[0].questId), "live-quest");
    refs[0].manifestVersion = 2;
    const size_t deleted =
        store.gcUnreferenced(refs, 1, "c1", "live-quest");
    // Geared for withdrawn/old quests goes; Collection L1 archive stays
    // (including superseded manifest versions for daily outfit regen).
    TEST_ASSERT_TRUE(deleted >= 1);
    TEST_ASSERT_TRUE(store.exists(pathA));
    TEST_ASSERT_TRUE(store.exists(pathB));
    TEST_ASSERT_TRUE(store.exists(pathL1OldVer));
    TEST_ASSERT_FALSE(store.exists(pathGearedOld));
    TEST_ASSERT_TRUE(store.exists(pathGearedLive));
    EvolutionAssetStore::L1Plate plates[8]{};
    // Collection deduplicates by quest: 2 unique quests (live-quest v2 + old-quest v1)
    TEST_ASSERT_EQUAL(2, store.listL1ForChild("c1", plates, 8));
    TEST_ASSERT_EQUAL(3, store.listL1ForChild("c1", plates, 8, /*deduplicateByQuest=*/false));
}

void test_asset_store_replaces_old_version_with_new_evolved_plate() {
    EvolutionAssetStore store;
    const uint8_t v1[] = {1, 1, 1};
    const uint8_t v2[] = {2, 2, 2};
    char pathV1[160], pathV2[160];
    evoBuildAssetPath(pathV1, sizeof(pathV1), "c1", "brush-teeth", 1, "l1.bin");
    evoBuildAssetPath(pathV2, sizeof(pathV2), "c1", "brush-teeth", 2, "l1.bin");
    TEST_ASSERT_TRUE(store.writeAtomic(pathV1, v1, sizeof(v1)));
    TEST_ASSERT_TRUE(store.writeAtomic(pathV2, v2, sizeof(v2)));

    EvolutionAssetStore::L1Plate plates[4]{};
    const size_t n = store.listL1ForChild("c1", plates, 4);
    TEST_ASSERT_EQUAL(1, n);
    TEST_ASSERT_EQUAL_STRING("brush-teeth", plates[0].questId);
    TEST_ASSERT_EQUAL_UINT16(2, plates[0].manifestVersion);
    TEST_ASSERT_EQUAL(sizeof(v2), plates[0].len);
}

void test_asset_store_fetch_ok_then_reload_from_store() {
    EvolutionAssetStore store;
    uint8_t buf[kEvoSlabCap];
    size_t n = 0;
    const auto st = store.fetchAndStore("leo", "quest-a", 1, "l1.bin",
                                        "https://cdn.example/evo/l1.bin", "", 0,
                                        httpsEvolutionFetch, buf, sizeof(buf), n);
    TEST_ASSERT_EQUAL(static_cast<int>(EvolutionFetchStatus::Ok), static_cast<int>(st));
    TEST_ASSERT_TRUE(n > 0);
    Thimg1Header hdr{};
    TEST_ASSERT_TRUE(thimg1Validate(buf, n, hdr));
    // Second call hits store fast path (no network needed).
    uint8_t buf2[kEvoSlabCap];
    size_t n2 = 0;
    const auto st2 = store.fetchAndStore("leo", "quest-a", 1, "l1.bin",
                                         "https://cdn.example/evo/l1.bin", "", 0,
                                         fetch403, buf2, sizeof(buf2), n2);
    TEST_ASSERT_EQUAL(static_cast<int>(EvolutionFetchStatus::Ok), static_cast<int>(st2));
    TEST_ASSERT_EQUAL(n, n2);
}

void setUp() {}
void tearDown() {}

int main(int, char**) {
    UNITY_BEGIN();
    RUN_TEST(test_thimg1_round_trip_rgb565);
    RUN_TEST(test_thimg1_round_trip_rgb565a8);
    RUN_TEST(test_thimg1_rejects_bad_magic);
    RUN_TEST(test_thimg1_rejects_crc_mismatch);
    RUN_TEST(test_household_sync_parses_evolution_ready_meta);
    RUN_TEST(test_household_sync_unknown_evolution_schema_still_applies_quest);
    RUN_TEST(test_household_sync_generating_has_no_asset_urls);
    RUN_TEST(test_parse_evolution_assets_dual_child_same_quest_id);
    RUN_TEST(test_household_sync_two_quests_with_nested_evolution);
    RUN_TEST(test_long_congrats_line_truncated_no_overflow);
    RUN_TEST(test_synthetic_prefetch_l1_and_geared_ready);
    RUN_TEST(test_evolution_play_latch_blocks_spam);
    RUN_TEST(test_prefetch_missing_geared_keeps_l1_partial);
    RUN_TEST(test_sha256_abc_vector);
    RUN_TEST(test_asset_store_atomic_write_and_path);
    RUN_TEST(test_asset_store_peek_latest_l1_for_child);
    RUN_TEST(test_asset_store_list_l1_for_child_newest_first);
    RUN_TEST(test_asset_store_sha_mismatch_never_commits);
    RUN_TEST(test_asset_store_http_403_maps_status);
    RUN_TEST(test_asset_store_gc_unreferenced_and_protect);
    RUN_TEST(test_asset_store_replaces_old_version_with_new_evolved_plate);
    RUN_TEST(test_asset_store_fetch_ok_then_reload_from_store);
    return UNITY_END();
}
