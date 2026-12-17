/**
 * Native unit tests for RemoteDiagLog ring / HFMP batch formatting.
 */
#include <unity.h>
#include "app/RemoteDiagLog.h"
#include "../src/app/RemoteDiagLog.cpp"
#include <cstring>

namespace diag = tappyheroes::app::diag;

void setUp() {
    diag::setStreaming(false, 0, 0);
}

void tearDown() {}

void test_diag_off_drops_lines() {
    diag::pushCStr("should drop");
    char buf[512];
    TEST_ASSERT_EQUAL(0, diag::formatBatchEvt(buf, sizeof(buf), "HF-1", "hh-1", 1, 1000));
}

void test_diag_batch_and_rate_limit() {
    diag::setStreaming(true, 1000, 60000u);
    diag::pushCStr("line-a");
    diag::pushCStr("line-b");
    char buf[1024];
    const int n = diag::formatBatchEvt(buf, sizeof(buf), "HF-1", "hh-1", 42, 1000);
    TEST_ASSERT_TRUE(n > 0);
    TEST_ASSERT_NOT_NULL(std::strstr(buf, "\"kind\":\"diag_log\""));
    TEST_ASSERT_NOT_NULL(std::strstr(buf, "line-a"));
    TEST_ASSERT_NOT_NULL(std::strstr(buf, "line-b"));
    // Rate limit: immediate second publish returns 0 even if new lines arrive.
    diag::pushCStr("line-c");
    TEST_ASSERT_EQUAL(0, diag::formatBatchEvt(buf, sizeof(buf), "HF-1", "hh-1", 43, 1050));
    const int n2 = diag::formatBatchEvt(buf, sizeof(buf), "HF-1", "hh-1", 44, 1000 + diag::kMinPublishIntervalMs + 50);
    TEST_ASSERT_TRUE(n2 > 0);
    TEST_ASSERT_NOT_NULL(std::strstr(buf, "line-c"));
}

void test_diag_ttl_expires() {
    diag::setStreaming(true, 1000, 500);
    diag::pushCStr("ephemeral");
    TEST_ASSERT_FALSE(diag::isStreaming(1600));
    char buf[512];
    TEST_ASSERT_EQUAL(0, diag::formatBatchEvt(buf, sizeof(buf), "HF-1", "hh-1", 1, 1600));
}

int main() {
    UNITY_BEGIN();
    RUN_TEST(test_diag_off_drops_lines);
    RUN_TEST(test_diag_batch_and_rate_limit);
    RUN_TEST(test_diag_ttl_expires);
    return UNITY_END();
}
