// =============================================================================
// Native tests: AppState + QuestScheduler (quest naming, boot gate, conflicts)
// =============================================================================
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include "app/AppState.h"
#include "app/QuestScheduler.h"
#include "domain/QuestInfo.h"

using tappyheroes::app::AppState;
using tappyheroes::app::QuestScheduler;
using tappyheroes::app::DueQuestCandidate;
using tappyheroes::domain::pointsToNextMilestone;
using tappyheroes::domain::milestoneWindowProgressPercent;

static int g_failures = 0;

#define EXPECT_TRUE(cond) do { \
  if (!(cond)) { std::printf("FAIL %s:%d: %s\n", __FILE__, __LINE__, #cond); ++g_failures; } \
} while (0)

#define EXPECT_EQ(a, b) do { \
  auto _a = (a); auto _b = (b); \
  if (_a != _b) { std::printf("FAIL %s:%d: %s != %s (%lld vs %lld)\n", __FILE__, __LINE__, #a, #b, (long long)_a, (long long)_b); ++g_failures; } \
} while (0)

#define EXPECT_STREQ(a, b) do { \
  if (std::strcmp((a), (b)) != 0) { std::printf("FAIL %s:%d: '%s' != '%s'\n", __FILE__, __LINE__, (a), (b)); ++g_failures; } \
} while (0)

static void test_milestone_math() {
    EXPECT_EQ(pointsToNextMilestone(14500), 5500u);
    EXPECT_EQ(pointsToNextMilestone(0), 10000u);
    EXPECT_EQ(pointsToNextMilestone(100000), 0u);

    // Treat-trail fill: progress inside the current 10k window (graphic only).
    EXPECT_EQ(milestoneWindowProgressPercent(0), 0u);
    EXPECT_EQ(milestoneWindowProgressPercent(2500), 25u);
    EXPECT_EQ(milestoneWindowProgressPercent(14500), 45u); // 4500 / 10000
    EXPECT_EQ(milestoneWindowProgressPercent(9999), 99u);
    EXPECT_EQ(milestoneWindowProgressPercent(10000), 0u);  // new window
    EXPECT_EQ(milestoneWindowProgressPercent(100000), 100u);
}

static void test_household_state_sync_parses_quests() {
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"version\":3,"
        "\"children\":["
        "{\"child_id\":\"child-b\",\"name\":\"Bea\",\"current_points\":14500,"
        "\"next_reward_name\":\"LEGO Set\",\"hero_type\":\"dragon\","
        "\"quest_band_uid\":\"04A1B2C3D4E5F6\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":true,\"is_completed\":false,\"estimate_duration_minutes\":20}]},"
        "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"phoenix\","
        "\"quests\":[{\"quest_id\":\"q2\",\"quest_name\":\"Bed\",\"points\":40,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    EXPECT_EQ((int)state.childCount(), 2);
    EXPECT_TRUE(state.hasReceivedFirstSync());

    tappyheroes::domain::ChildProfile a{};
    EXPECT_TRUE(state.getChildById("child-a", a));
    EXPECT_STREQ(a.name, "Ava");
    EXPECT_STREQ(a.heroType, "phoenix");
    EXPECT_EQ((int)a.questCount, 1);
    EXPECT_STREQ(a.quests[0].questId, "q2");
    EXPECT_STREQ(a.questBandUid, "");

    tappyheroes::domain::ChildProfile b{};
    EXPECT_TRUE(state.getChildById("child-b", b));
    EXPECT_STREQ(b.heroType, "dragon");
    EXPECT_EQ((int)b.quests[0].estimateDurationMinutes, 20);
    EXPECT_STREQ(b.questBandUid, "04A1B2C3D4E5F6");
}

static void test_estimate_seconds_fallback_to_minutes() {
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-sec\",\"name\":\"Sam\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-sec\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"is_completed\":false,\"estimate_seconds\":300}]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    tappyheroes::domain::ChildProfile c{};
    EXPECT_TRUE(state.getChildById("child-sec", c));
    EXPECT_EQ((int)c.quests[0].estimateDurationMinutes, 5); // ceil(300/60)
}

static void test_conflict_prefers_smaller_child_id() {
    AppState state;
    state.setWifiReady(true);
    state.setMqttReady(true);
    state.setNtpReady(true);
    const char* json =
        "{"
        "\"children\":["
        "{\"child_id\":\"child-b\",\"name\":\"Bea\",\"current_points\":0,\"next_reward_name\":\"X\","
        "\"quests\":[{\"quest_id\":\"qb\",\"quest_name\":\"B\",\"points\":10,\"start_time\":100,\"has_voice_note\":false,\"is_completed\":false}]},"
        "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":0,\"next_reward_name\":\"Y\","
        "\"quests\":[{\"quest_id\":\"qa\",\"quest_name\":\"A\",\"points\":10,\"start_time\":100,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    EXPECT_TRUE(state.isBootGateOpen());
    DueQuestCandidate first{};
    bool hasFirst = false;
    EXPECT_TRUE(QuestScheduler::collectDueQuests(state, 100, &first, &hasFirst));
    EXPECT_TRUE(hasFirst);
    EXPECT_STREQ(first.childId, "child-a");
    EXPECT_STREQ(first.questId, "qa");
}

static void test_many_due_quests_keeps_earliest_capped() {
    // Regression: previously allocated due[8*12] on stack (~8KB) and blew t_quest_sched.
    AppState state;
    state.setWifiReady(true);
    state.setMqttReady(true);
    state.setNtpReady(true);

    // Build a large household JSON with many already-due quests.
    char* json = static_cast<char*>(std::malloc(12000));
    EXPECT_TRUE(json != nullptr);
    if (!json) return;
    std::strcpy(json, "{\"children\":[");
    size_t len = std::strlen(json);
    for (int ci = 0; ci < 8; ++ci) {
        if (ci > 0) { json[len++] = ','; json[len] = '\0'; }
        len += static_cast<size_t>(std::sprintf(
            json + len,
            "{\"child_id\":\"child-%d\",\"name\":\"N%d\",\"current_points\":0,\"next_reward_name\":\"R\","
            "\"quests\":[",
            ci, ci));
        for (int qi = 0; qi < 12; ++qi) {
            if (qi > 0) { json[len++] = ','; json[len] = '\0'; }
            // Later children / higher qi have later start times; earliest is child-0/q0 @ 50.
            len += static_cast<size_t>(std::sprintf(
                json + len,
                "{\"quest_id\":\"c%dq%d\",\"quest_name\":\"Q\",\"points\":10,"
                "\"start_time\":%d,\"has_voice_note\":false,\"is_completed\":false}",
                ci, qi, 50 + ci * 12 + qi));
        }
        len += static_cast<size_t>(std::sprintf(json + len, "]}"));
    }
    std::strcpy(json + len, "]}");

    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    std::free(json);
    // JSON offers 8 kids; hub hard-caps at domain::kMaxChildren (4).
    EXPECT_EQ((int)state.childCount(), (int)tappyheroes::domain::kMaxChildren);

    DueQuestCandidate first{};
    bool hasFirst = false;
    EXPECT_TRUE(QuestScheduler::collectDueQuests(state, 10000, &first, &hasFirst));
    EXPECT_TRUE(hasFirst);
    EXPECT_STREQ(first.childId, "child-0");
    EXPECT_STREQ(first.questId, "c0q0");
}

static void test_empty_children_sync_opens_gate() {
    AppState state;
    state.setWifiReady(true);
    state.setMqttReady(true);
    state.setNtpReady(true);
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"version\":3,\"tz_offset_minutes\":-420,\"children\":[]}"));
    EXPECT_TRUE(state.hasReceivedFirstSync());
    EXPECT_TRUE(state.isBootGateOpen());
    EXPECT_EQ(state.childCount(), 0u);
    EXPECT_TRUE(state.hasHouseholdTzOffset());
    EXPECT_EQ(state.householdTzOffsetMinutes(), static_cast<int16_t>(-420));
}

static void test_household_sync_skips_duplicate_child_id_and_name() {
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"version\":3,"
        "\"children\":["
        "{\"child_id\":\"child-a\",\"name\":\"Leo\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]},"
        "{\"child_id\":\"child-a\",\"name\":\"Other\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]},"
        "{\"child_id\":\"child-b\",\"name\":\"leo\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]},"
        "{\"child_id\":\"child-d\",\"name\":\"stephen \",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]},"
        "{\"child_id\":\"child-e\",\"name\":\"Stephen\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]},"
        "{\"child_id\":\"child-c\",\"name\":\"Mia\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\",\"quests\":[]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    EXPECT_EQ((int)state.childCount(), 3);
    tappyheroes::domain::ChildProfile a{};
    tappyheroes::domain::ChildProfile c{};
    tappyheroes::domain::ChildProfile d{};
    EXPECT_TRUE(state.getChildById("child-a", a));
    EXPECT_STREQ(a.name, "Leo");
    EXPECT_EQ(a.currentPoints, 10u);
    EXPECT_TRUE(!state.getChildById("child-b", c));
    EXPECT_TRUE(!state.getChildById("child-e", c));
    EXPECT_TRUE(state.getChildById("child-d", d));
    EXPECT_TRUE(state.getChildById("child-c", c));
    EXPECT_STREQ(c.name, "Mia");
}

static void test_household_state_sync_accepts_large_quest_points() {
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"version\":3,"
        "\"children\":["
        "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":0,"
        "\"next_reward_name\":\"Bike\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-big\",\"quest_name\":\"Epic Clean\","
        "\"points\":75000,\"start_time\":1700000000,\"has_voice_note\":false,"
        "\"is_completed\":false,\"estimate_duration_minutes\":30}]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    tappyheroes::domain::ChildProfile a{};
    EXPECT_TRUE(state.getChildById("child-a", a));
    EXPECT_EQ(a.quests[0].points, 75000u);

    uint32_t awarded = 0;
    EXPECT_TRUE(state.markQuestCompleted("child-a", "q-big", &awarded));
    EXPECT_EQ(awarded, 75000u);
    EXPECT_TRUE(state.getChildById("child-a", a));
    EXPECT_EQ(a.currentPoints, 75000u);
    EXPECT_EQ(a.heroStage, 5u); // 60k+ → Majestic
}

void test_mark_quest_completed_clamps_to_economy_ceiling() {
    using tappyheroes::app::AppState;
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"version\":3,"
        "\"children\":["
        "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":98000,"
        "\"next_reward_name\":\"Bike\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q-over\",\"quest_name\":\"Too Much\","
        "\"points\":5000,\"start_time\":1700000000,\"has_voice_note\":false,"
        "\"is_completed\":false,\"estimate_duration_minutes\":10}]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    uint32_t awarded = 0;
    EXPECT_TRUE(state.markQuestCompleted("child-a", "q-over", &awarded));
    EXPECT_EQ(awarded, 2000u);
    tappyheroes::domain::ChildProfile a{};
    EXPECT_TRUE(state.getChildById("child-a", a));
    // Ceiling hit → cycle settle: points reset to 0, stage back to Hatchling.
    EXPECT_EQ(a.currentPoints, 0u);
    EXPECT_EQ(a.heroStage, 1u);
}

void test_household_sync_clamps_overcap_current_points() {
    using tappyheroes::app::AppState;
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"version\":3,"
        "\"children\":["
        "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":250000,"
        "\"next_reward_name\":\"Bike\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    tappyheroes::domain::ChildProfile a{};
    EXPECT_TRUE(state.getChildById("child-a", a));
    EXPECT_EQ(a.currentPoints, 0u);
}

void test_restore_snapshot_clamps_overcap_current_points() {
    tappyheroes::domain::ChildProfile kids[1]{};
    kids[0] = tappyheroes::domain::ChildProfile::makeEmpty();
    std::strncpy(kids[0].childId, "child-a", sizeof(kids[0].childId) - 1);
    std::strncpy(kids[0].name, "Ava", sizeof(kids[0].name) - 1);
    kids[0].currentPoints = 180000;
    kids[0].questCount = 1;
    std::strncpy(kids[0].quests[0].questId, "q1", sizeof(kids[0].quests[0].questId) - 1);
    std::strncpy(kids[0].quests[0].questName, "Brush", sizeof(kids[0].quests[0].questName) - 1);

    AppState restored;
    EXPECT_TRUE(restored.restoreChildrenSnapshot(kids, 1, 3));
    tappyheroes::domain::ChildProfile a{};
    EXPECT_TRUE(restored.getChildById("child-a", a));
    EXPECT_EQ(a.currentPoints, 0u);
}

void test_restore_snapshot_with_quests_opens_boot_gate() {
    AppState seeded;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"version\":7,"
        "\"children\":["
        "{\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":100,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700000000,\"has_voice_note\":false,\"is_completed\":false}]}"
        "]"
        "}";
    EXPECT_TRUE(seeded.applyHouseholdStateSyncJson(json));
    EXPECT_EQ((int)seeded.totalAssignedQuestCount(), 1);

    tappyheroes::domain::ChildProfile kids[tappyheroes::domain::kMaxChildren]{};
    size_t count = 0;
    EXPECT_TRUE(seeded.copyChildrenSnapshot(kids, tappyheroes::domain::kMaxChildren, count));
    EXPECT_EQ((int)count, 1);

    AppState restored;
    restored.setWifiReady(true);
    restored.setMqttReady(true);
    restored.setNtpReady(true);
    EXPECT_TRUE(restored.restoreChildrenSnapshot(kids, count, 7));
    EXPECT_TRUE(restored.hasReceivedFirstSync());
    EXPECT_TRUE(restored.isBootGateOpen());
    EXPECT_EQ(restored.appliedConfigVersion(), 7u);
    char label[64]{};
    restored.getBootStatusLabel(label, sizeof(label));
    EXPECT_STREQ(label, "Tap Quest Band to finish!");
}

void test_restore_snapshot_without_quests_opens_boot_gate() {
    // Regression: kids+0 quests used to leave firstSync false, so NFC stayed ignored
    // after reboot until the companion app pushed a fresh HOUSEHOLD_STATE_SYNC.
    tappyheroes::domain::ChildProfile kids[1]{};
    kids[0] = tappyheroes::domain::ChildProfile::makeEmpty();
    std::strncpy(kids[0].childId, "child-a", sizeof(kids[0].childId) - 1);
    std::strncpy(kids[0].name, "Ava", sizeof(kids[0].name) - 1);
    kids[0].questCount = 0;

    AppState restored;
    restored.setWifiReady(true);
    restored.setMqttReady(true);
    restored.setNtpReady(true);
    EXPECT_TRUE(restored.restoreChildrenSnapshot(kids, 1, 3));
    EXPECT_EQ((int)restored.childCount(), 1);
    EXPECT_EQ((int)restored.totalAssignedQuestCount(), 0);
    EXPECT_TRUE(restored.hasReceivedFirstSync());
    EXPECT_TRUE(restored.isBootGateOpen());
    char label[64]{};
    restored.getBootStatusLabel(label, sizeof(label));
    EXPECT_STREQ(label, "Tap Quest Band to finish!");
}

static void test_add_wins_one_shot_only_recurring_unsticks() {
    AppState state;
    uint32_t awarded = 0;

    // Simulate a stuck recurring occurrence (legacy PWA sent is_completed=true).
    const char* stuck =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":50,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700003600,\"repeat_weekdays\":127,\"has_voice_note\":false,"
        "\"is_completed\":true}]"
        "}]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(stuck));
    tappyheroes::domain::ChildProfile stuckKid{};
    EXPECT_TRUE(state.getChildById("child-a", stuckKid));
    EXPECT_TRUE(stuckKid.quests[0].isCompleted);

    // Healthy PWA snapshot (recurring wire is_completed=false) must clear the stick.
    const char* clear =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":50,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q1\",\"quest_name\":\"Brush\",\"points\":50,"
        "\"start_time\":1700003600,\"repeat_weekdays\":127,\"has_voice_note\":false,"
        "\"is_completed\":false}]"
        "}]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(clear));
    tappyheroes::domain::ChildProfile cleared{};
    EXPECT_TRUE(state.getChildById("child-a", cleared));
    EXPECT_TRUE(!cleared.quests[0].isCompleted);

    // One-shot Add-Wins: same start_time keeps hub completion when PWA sends false.
    const char* oneShot =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-b\",\"name\":\"Bea\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q2\",\"quest_name\":\"Bed\",\"points\":10,"
        "\"start_time\":1800000000,\"repeat_weekdays\":0,\"has_voice_note\":false,"
        "\"is_completed\":false}]"
        "}]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(oneShot));
    EXPECT_TRUE(state.markQuestCompleted("child-b", "q2", &awarded));
    const char* staleFalse =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-b\",\"name\":\"Bea\",\"current_points\":10,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[{\"quest_id\":\"q2\",\"quest_name\":\"Bed\",\"points\":10,"
        "\"start_time\":1800000000,\"repeat_weekdays\":0,\"has_voice_note\":false,"
        "\"is_completed\":false}]"
        "}]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(staleFalse));
    tappyheroes::domain::ChildProfile bea{};
    EXPECT_TRUE(state.getChildById("child-b", bea));
    EXPECT_TRUE(bea.quests[0].isCompleted);
}

static void test_pet_collection_sync_matches_arena_pack_exactly() {
    AppState state;
    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":100,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"pet_companion\":{\"pet_id\":\"pet_cloud_kitty_1\",\"species_id\":\"cloud_kitty\","
        "\"adopted_at\":1700000100000,\"quests_completed\":2,\"special_unlocked\":false,"
        "\"l1_url\":\"https://cdn.kiddoji.com/evo/hh-1/child-leo/cloud_kitty/q2/l1.bin\"},"
        "\"pet_collection\":["
        "{\"pet_id\":\"pet_cyber_pup_1\",\"species_id\":\"cyber_pup\",\"adopted_at\":1700000000000,"
        "\"quests_completed\":3,\"special_unlocked\":false,"
        "\"l1_url\":\"https://cdn.kiddoji.com/evo/hh-1/child-leo/cyber_pup/q1/l1.bin\"},"
        "{\"pet_id\":\"pet_cloud_kitty_1\",\"species_id\":\"cloud_kitty\",\"adopted_at\":1700000100000,"
        "\"quests_completed\":2,\"special_unlocked\":false,"
        "\"l1_url\":\"https://cdn.kiddoji.com/evo/hh-1/child-leo/cloud_kitty/q2/l1.bin\"},"
        "{\"pet_id\":\"pet_pocket_dragon_1\",\"species_id\":\"pocket_dragon\",\"adopted_at\":1700000200000,"
        "\"quests_completed\":1,\"special_unlocked\":false,"
        "\"l1_url\":\"https://cdn.kiddoji.com/evo/hh-1/child-leo/pocket_dragon/q3/l1.bin\"}"
        "],"
        "\"quests\":[{\"quest_id\":\"quest-career-ghost\",\"quest_name\":\"Ghost\","
        "\"points\":10,\"start_time\":0,\"is_completed\":true,"
        "\"evolution\":{\"status\":\"ready\",\"in_collection\":true,\"class_id\":\"WARRIOR\","
        "\"class_label\":\"Firefighter\"}}]"
        "}]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));

    char active[tappyheroes::domain::kMaxHeroTypeLen]{};
    EXPECT_TRUE(state.getChildPetSpecies("child-leo", active, sizeof(active)));
    EXPECT_STREQ(active, "cloud_kitty");

    char pack[16][tappyheroes::domain::kMaxHeroTypeLen]{};
    const size_t n = state.getChildPetCollection("child-leo", pack, 16);
    EXPECT_EQ((int)n, 3);
    EXPECT_STREQ(pack[0], "cyber_pup");
    EXPECT_STREQ(pack[1], "cloud_kitty");
    EXPECT_STREQ(pack[2], "pocket_dragon");

    // Completed career quest must not inflate the pet pack used by Collection.
    char completed[16][tappyheroes::domain::kMaxQuestIdLen]{};
    const size_t cCount =
        state.getChildCompletedEvolutionQuestIds("child-leo", completed, 16);
    EXPECT_EQ((int)cCount, 1);
    EXPECT_STREQ(completed[0], "quest-career-ghost");
}

static void test_pet_pack_two_pets_same_species_are_two_plates() {
    AppState state;
    const char* sha =
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    char json[2048];
    std::snprintf(json, sizeof(json),
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"active_pet_id\":\"pet_kitty_b\","
        "\"pet_companion\":{\"pet_id\":\"pet_kitty_b\",\"species_id\":\"cloud_kitty\","
        "\"l1_url\":\"https://cdn.example.com/kitty-b/l1.bin\"},"
        "\"pet_collection\":["
        "{\"pet_id\":\"pet_kitty_a\",\"species_id\":\"cloud_kitty\","
        "\"l1_url\":\"https://cdn.example.com/kitty-a/l1.bin\",\"l1_sha256\":\"%s\",\"l1_bytes\":4321},"
        "{\"pet_id\":\"pet_kitty_b\",\"species_id\":\"cloud_kitty\","
        "\"l1_url\":\"https://cdn.example.com/kitty-b/l1.bin\"}"
        "],\"quests\":[]}]}", sha);
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));

    tappyheroes::app::PetPackEntry pack[16]{};
    const size_t n = state.getChildPetPack("child-leo", pack, 16);
    EXPECT_EQ((int)n, 2);
    // Active companion first, regardless of pack order.
    EXPECT_TRUE(pack[0].active);
    EXPECT_STREQ(pack[0].l1Url, "https://cdn.example.com/kitty-b/l1.bin");
    EXPECT_STREQ(pack[1].l1Url, "https://cdn.example.com/kitty-a/l1.bin");
    EXPECT_STREQ(pack[0].speciesId, "cloud_kitty");
    EXPECT_STREQ(pack[1].speciesId, "cloud_kitty");
    EXPECT_TRUE(std::strcmp(pack[0].petKey, pack[1].petKey) != 0);
    EXPECT_TRUE(pack[0].petKey[0] != '\0' && pack[1].petKey[0] != '\0');
    // Expected digest/size travel with the entry so the fetcher can verify the plate.
    EXPECT_STREQ(pack[1].l1Sha256, sha);
    EXPECT_EQ(pack[1].l1Bytes, 4321u);

    tappyheroes::app::PetPackEntry active{};
    EXPECT_TRUE(state.getChildActivePetEntry("child-leo", active));
    EXPECT_STREQ(active.petKey, pack[0].petKey);

    // Legacy species list still reports both pets.
    char species[16][tappyheroes::domain::kMaxHeroTypeLen]{};
    EXPECT_EQ((int)state.getChildPetCollection("child-leo", species, 16), 2);
}

static void test_pet_pack_over_cap_keeps_active_pet() {
    AppState state;
    char json[8192];
    int off = std::snprintf(json, sizeof(json),
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"active_pet_id\":\"pet_19\",\"pet_collection\":[");
    for (int i = 0; i < 20; ++i) {
        off += std::snprintf(json + off, sizeof(json) - off,
            "%s{\"pet_id\":\"pet_%d\",\"species_id\":\"sp_%d\","
            "\"l1_url\":\"https://cdn.example.com/p%d/l1.bin\"}",
            i ? "," : "", i, i, i);
    }
    std::snprintf(json + off, sizeof(json) - off, "],\"quests\":[]}]}");
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));

    tappyheroes::app::PetPackEntry pack[16]{};
    const size_t n = state.getChildPetPack("child-leo", pack, 16);
    EXPECT_EQ((int)n, 16);
    EXPECT_TRUE(pack[0].active);
    EXPECT_STREQ(pack[0].speciesId, "sp_19");
    for (size_t i = 1; i < n; ++i) {
        EXPECT_TRUE(!pack[i].active);
        EXPECT_TRUE(std::strcmp(pack[i].speciesId, "sp_19") != 0);
    }
    EXPECT_STREQ(pack[1].speciesId, "sp_0");
    EXPECT_STREQ(pack[15].speciesId, "sp_14");
}

static void test_pet_pack_skips_placeholder_urls_and_rotates_on_url_change() {
    AppState state;
    const char* a =
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"pet_collection\":["
        "{\"pet_id\":\"pet_a\",\"species_id\":\"cyber_pup\",\"l1_url\":\"https://cdn.example.com/v1/l1.bin\"},"
        "{\"pet_id\":\"pet_b\",\"species_id\":\"cloud_kitty\",\"l1_url\":\"http://hub.local/x.bin\"}"
        "],\"quests\":[]}]}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(a));
    tappyheroes::app::PetPackEntry pack[16]{};
    EXPECT_EQ((int)state.getChildPetPack("child-leo", pack, 16), 1);
    char keyBefore[tappyheroes::domain::kMaxPetKeyLen]{};
    std::strncpy(keyBefore, pack[0].petKey, sizeof(keyBefore) - 1);

    const char* b =
        "{\"action\":\"HOUSEHOLD_STATE_SYNC\",\"children\":[{"
        "\"child_id\":\"child-leo\",\"name\":\"Leo\",\"current_points\":0,"
        "\"pet_collection\":["
        "{\"pet_id\":\"pet_a\",\"species_id\":\"cyber_pup\",\"l1_url\":\"https://cdn.example.com/v2/l1.bin\"}"
        "],\"quests\":[]}]}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(b));
    EXPECT_EQ((int)state.getChildPetPack("child-leo", pack, 16), 1);
    // Same pet keeps its identity; the new source URL is what the cache compares.
    EXPECT_STREQ(pack[0].petKey, keyBefore);
    EXPECT_STREQ(pack[0].l1Url, "https://cdn.example.com/v2/l1.bin");
}

static void test_mark_first_sync_and_clear_household_roster() {
    AppState state;
    state.setWifiReady(true);
    state.setMqttReady(true);
    state.setNtpReady(true);
    EXPECT_TRUE(!state.hasReceivedFirstSync());
    EXPECT_TRUE(!state.isBootGateOpen());

    state.markFirstSyncReceived();
    EXPECT_TRUE(state.hasReceivedFirstSync());
    EXPECT_TRUE(state.isBootGateOpen());
    char label[64]{};
    state.getBootStatusLabel(label, sizeof(label));
    EXPECT_STREQ(label, "Add a child in the app");

    const char* json =
        "{"
        "\"action\":\"HOUSEHOLD_STATE_SYNC\","
        "\"children\":[{"
        "\"child_id\":\"child-a\",\"name\":\"Ava\",\"current_points\":0,"
        "\"next_reward_name\":\"Sticker\",\"hero_type\":\"dragon\","
        "\"quests\":[]"
        "}]"
        "}";
    EXPECT_TRUE(state.applyHouseholdStateSyncJson(json));
    state.setAppliedConfigVersion(9);
    EXPECT_EQ((int)state.childCount(), 1);

    state.clearHouseholdRoster();
    EXPECT_EQ((int)state.childCount(), 0);
    EXPECT_EQ(state.appliedConfigVersion(), 0u);
    EXPECT_TRUE(!state.hasReceivedFirstSync());
    // Boot readiness flags survive unpair wipe — gate closed only because firstSync cleared.
    EXPECT_TRUE(!state.isBootGateOpen());
    state.markFirstSyncReceived();
    EXPECT_TRUE(state.isBootGateOpen());
}

int main() {
    test_milestone_math();
    test_household_state_sync_parses_quests();
    test_estimate_seconds_fallback_to_minutes();
    test_household_state_sync_accepts_large_quest_points();
    test_conflict_prefers_smaller_child_id();
    test_many_due_quests_keeps_earliest_capped();
    test_empty_children_sync_opens_gate();
    test_household_sync_skips_duplicate_child_id_and_name();
    test_mark_quest_completed_clamps_to_economy_ceiling();
    test_household_sync_clamps_overcap_current_points();
    test_restore_snapshot_clamps_overcap_current_points();
    test_restore_snapshot_with_quests_opens_boot_gate();
    test_restore_snapshot_without_quests_opens_boot_gate();
    test_add_wins_one_shot_only_recurring_unsticks();
    test_pet_collection_sync_matches_arena_pack_exactly();
    test_pet_pack_two_pets_same_species_are_two_plates();
    test_pet_pack_over_cap_keeps_active_pet();
    test_pet_pack_skips_placeholder_urls_and_rotates_on_url_change();
    test_mark_first_sync_and_clear_household_roster();
    if (g_failures == 0) {
        std::printf("All AppState/QuestScheduler tests passed\n");
        return 0;
    }
    std::printf("%d failure(s)\n", g_failures);
    return 1;
}
