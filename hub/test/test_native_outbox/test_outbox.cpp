/**
 * Native unit tests for the durable quest-outcome outbox (SYNC-01).
 */
#include <unity.h>
#include "app/QuestOutbox.h"

#include <cstdio>
#include <cstring>

using tappyheroes::app::kLegacyOutboxRingCap;
using tappyheroes::app::kQuestOutboxCapacity;
using tappyheroes::app::LegacyOutboxRing;
using tappyheroes::app::MemoryQuestOutboxBackend;
using tappyheroes::app::parseLegacyOutboxRing;
using tappyheroes::app::QuestOutbox;
using tappyheroes::domain::CompletedTaskRecord;

namespace {

MemoryQuestOutboxBackend g_backend;
CompletedTaskRecord g_scratch[kQuestOutboxCapacity + 8];

CompletedTaskRecord makeRecord(uint32_t id, uint8_t synced = 0) {
    CompletedTaskRecord r{};
    r.recordId = id;
    r.completionEpoch = 1700000000u + id;
    r.earnedPoints = 10;
    r.syncedWithCloud = synced;
    std::snprintf(r.childId, sizeof(r.childId), "child-%u", static_cast<unsigned>(id % 3));
    std::snprintf(r.questId, sizeof(r.questId), "quest-%u", static_cast<unsigned>(id));
    std::strncpy(r.outcome, "completed", sizeof(r.outcome) - 1);
    return r;
}

} // namespace

void setUp() {
    g_backend.removeAll();
    g_backend.failWrites = false;
}

void tearDown() {}

void test_outbox_fill_past_legacy_cap_keeps_every_unsent_row() {
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    TEST_ASSERT_EQUAL_UINT32(256, box.capacity());
    for (uint32_t id = 1; id <= 40; ++id) {
        TEST_ASSERT_EQUAL(static_cast<int>(QuestOutbox::AppendResult::Ok),
                          static_cast<int>(box.append(makeRecord(id))));
    }
    const size_t n = box.getUnsynced(g_scratch, kQuestOutboxCapacity);
    TEST_ASSERT_EQUAL_UINT32(40, n);
    for (uint32_t i = 0; i < 40; ++i) {
        TEST_ASSERT_EQUAL_UINT32(i + 1, g_scratch[i].recordId);
    }
    TEST_ASSERT_FALSE(box.backlogFull());
}

void test_outbox_full_of_unsent_refuses_and_keeps_oldest() {
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    for (uint32_t id = 1; id <= kQuestOutboxCapacity; ++id) {
        TEST_ASSERT_EQUAL(static_cast<int>(QuestOutbox::AppendResult::Ok),
                          static_cast<int>(box.append(makeRecord(id))));
    }
    TEST_ASSERT_EQUAL(static_cast<int>(QuestOutbox::AppendResult::Full),
                      static_cast<int>(box.append(makeRecord(kQuestOutboxCapacity + 1))));
    TEST_ASSERT_TRUE(box.backlogFull());
    TEST_ASSERT_EQUAL_UINT32(kQuestOutboxCapacity, box.unsyncedCount());
    TEST_ASSERT_TRUE(box.contains(1));
    TEST_ASSERT_FALSE(box.contains(kQuestOutboxCapacity + 1));

    // Backlog flag survives reboot.
    QuestOutbox reloaded;
    TEST_ASSERT_TRUE(reloaded.begin(&g_backend));
    TEST_ASSERT_TRUE(reloaded.backlogFull());
    TEST_ASSERT_EQUAL_UINT32(kQuestOutboxCapacity, reloaded.unsyncedCount());

    // An ACK frees exactly the synced row; the next append compacts only synced rows.
    TEST_ASSERT_TRUE(reloaded.markSyncedById(5));
    TEST_ASSERT_EQUAL(static_cast<int>(QuestOutbox::AppendResult::Ok),
                      static_cast<int>(reloaded.append(makeRecord(kQuestOutboxCapacity + 2))));
    TEST_ASSERT_FALSE(reloaded.backlogFull());
    TEST_ASSERT_EQUAL_UINT32(kQuestOutboxCapacity, reloaded.unsyncedCount());
    TEST_ASSERT_TRUE(reloaded.contains(1));
    TEST_ASSERT_TRUE(reloaded.contains(4));
    TEST_ASSERT_FALSE(reloaded.contains(5));
    TEST_ASSERT_TRUE(reloaded.contains(6));
}

void test_outbox_compaction_drops_only_synced_rows() {
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend, 8));
    for (uint32_t id = 1; id <= 8; ++id) box.append(makeRecord(id));
    TEST_ASSERT_TRUE(box.markSyncedById(3));
    TEST_ASSERT_TRUE(box.markSyncedById(7));
    TEST_ASSERT_EQUAL(static_cast<int>(QuestOutbox::AppendResult::Ok),
                      static_cast<int>(box.append(makeRecord(9))));
    const size_t n = box.getUnsynced(g_scratch, 16);
    TEST_ASSERT_EQUAL_UINT32(7, n);
    const uint32_t expected[] = {1, 2, 4, 5, 6, 8, 9};
    for (size_t i = 0; i < n; ++i) TEST_ASSERT_EQUAL_UINT32(expected[i], g_scratch[i].recordId);
}

void test_outbox_persists_and_reloads_synced_state() {
    {
        QuestOutbox box;
        TEST_ASSERT_TRUE(box.begin(&g_backend));
        for (uint32_t id = 10; id < 20; ++id) box.append(makeRecord(id));
        TEST_ASSERT_TRUE(box.markSyncedUpTo(12));
    }
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    TEST_ASSERT_EQUAL_UINT32(10, box.count());
    TEST_ASSERT_EQUAL_UINT32(7, box.unsyncedCount());
    TEST_ASSERT_EQUAL_UINT32(19, box.lastRecordId());
    const size_t n = box.getUnsynced(g_scratch, 4);
    TEST_ASSERT_EQUAL_UINT32(4, n);
    TEST_ASSERT_EQUAL_UINT32(13, g_scratch[0].recordId);
    TEST_ASSERT_EQUAL_STRING("quest-13", g_scratch[0].questId);
}

void test_outbox_paging_after_record_id() {
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    for (uint32_t id = 1; id <= 30; ++id) box.append(makeRecord(id));
    box.markSyncedById(12);
    size_t n = box.getUnsynced(g_scratch, 5, 10);
    TEST_ASSERT_EQUAL_UINT32(5, n);
    TEST_ASSERT_EQUAL_UINT32(11, g_scratch[0].recordId);
    TEST_ASSERT_EQUAL_UINT32(13, g_scratch[1].recordId);
    TEST_ASSERT_EQUAL_UINT32(16, g_scratch[4].recordId);
    n = box.getUnsynced(g_scratch, 5, 30);
    TEST_ASSERT_EQUAL_UINT32(0, n);
}

void test_outbox_legacy_nvs_ring_migrates() {
    LegacyOutboxRing ring{};
    ring.count = kLegacyOutboxRingCap;
    for (uint32_t i = 0; i < kLegacyOutboxRingCap; ++i) {
        ring.items[i] = makeRecord(100 + i, (i == 2 || i == 5) ? 1 : 0);
    }
    uint8_t blob[sizeof(LegacyOutboxRing)];
    std::memcpy(blob, &ring, sizeof(ring));

    CompletedTaskRecord rows[kLegacyOutboxRingCap];
    TEST_ASSERT_EQUAL_UINT32(0, parseLegacyOutboxRing(blob, sizeof(blob) - 1, rows, kLegacyOutboxRingCap));
    const size_t n = parseLegacyOutboxRing(blob, sizeof(blob), rows, kLegacyOutboxRingCap);
    TEST_ASSERT_EQUAL_UINT32(kLegacyOutboxRingCap, n);

    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    TEST_ASSERT_TRUE(box.importRows(rows, n, 107));
    TEST_ASSERT_EQUAL_UINT32(6, box.unsyncedCount());
    TEST_ASSERT_EQUAL_UINT32(107, box.lastRecordId());
    TEST_ASSERT_FALSE(box.contains(102));
    TEST_ASSERT_TRUE(box.contains(100));
    TEST_ASSERT_TRUE(box.contains(107));

    // Re-running the migration (crash before legacy key delete) must not duplicate rows.
    TEST_ASSERT_TRUE(box.importRows(rows, n, 107));
    TEST_ASSERT_EQUAL_UINT32(6, box.unsyncedCount());

    QuestOutbox reloaded;
    TEST_ASSERT_TRUE(reloaded.begin(&g_backend));
    TEST_ASSERT_EQUAL_UINT32(6, reloaded.unsyncedCount());
    const size_t got = reloaded.getUnsynced(g_scratch, 16);
    TEST_ASSERT_EQUAL_UINT32(6, got);
    TEST_ASSERT_EQUAL_UINT32(100, g_scratch[0].recordId);
    TEST_ASSERT_EQUAL_STRING("quest-100", g_scratch[0].questId);
}

void test_outbox_legacy_ring_rejects_corrupt_count() {
    LegacyOutboxRing ring{};
    ring.count = kLegacyOutboxRingCap + 1;
    CompletedTaskRecord rows[kLegacyOutboxRingCap];
    TEST_ASSERT_EQUAL_UINT32(0, parseLegacyOutboxRing(&ring, sizeof(ring), rows, kLegacyOutboxRingCap));
}

void test_outbox_io_failure_does_not_lose_existing_rows() {
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    box.append(makeRecord(1));
    g_backend.failWrites = true;
    TEST_ASSERT_EQUAL(static_cast<int>(QuestOutbox::AppendResult::IoError),
                      static_cast<int>(box.append(makeRecord(2))));
    TEST_ASSERT_EQUAL_UINT32(1, box.count());
    g_backend.failWrites = false;
    QuestOutbox reloaded;
    TEST_ASSERT_TRUE(reloaded.begin(&g_backend));
    TEST_ASSERT_EQUAL_UINT32(1, reloaded.count());
    TEST_ASSERT_TRUE(reloaded.contains(1));
}

void test_outbox_clear_resets_last_record_id() {
    QuestOutbox box;
    TEST_ASSERT_TRUE(box.begin(&g_backend));
    box.append(makeRecord(41));
    TEST_ASSERT_TRUE(box.clear());
    TEST_ASSERT_EQUAL_UINT32(0, box.count());
    TEST_ASSERT_EQUAL_UINT32(0, box.lastRecordId());
    QuestOutbox reloaded;
    TEST_ASSERT_TRUE(reloaded.begin(&g_backend));
    TEST_ASSERT_EQUAL_UINT32(0, reloaded.count());
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_outbox_fill_past_legacy_cap_keeps_every_unsent_row);
    RUN_TEST(test_outbox_full_of_unsent_refuses_and_keeps_oldest);
    RUN_TEST(test_outbox_compaction_drops_only_synced_rows);
    RUN_TEST(test_outbox_persists_and_reloads_synced_state);
    RUN_TEST(test_outbox_paging_after_record_id);
    RUN_TEST(test_outbox_legacy_nvs_ring_migrates);
    RUN_TEST(test_outbox_legacy_ring_rejects_corrupt_count);
    RUN_TEST(test_outbox_io_failure_does_not_lose_existing_rows);
    RUN_TEST(test_outbox_clear_resets_last_record_id);
    return UNITY_END();
}
