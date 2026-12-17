/** Dual-assignee shared quest (S9) + cohort NFC (Q-ASN-06/07) + multi-kid ready-art I2/I4. */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);
  const now = Math.floor(Date.now() / 1000);
  const shared = {
    quest_id: 'quest-shared',
    quest_name: 'Make bed',
    points: 10,
    start_time: now - 30,
    repeat_weekdays: 127,
    tz_offset_minutes: 0,
    estimate_duration_minutes: 15,
    has_voice_note: false,
    is_completed: false,
  };
  const dual = await h.publishHousehold({
    configVersion: 7,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 0,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [shared],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 0,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [{ ...shared }],
      },
    ],
  });
  await h.sleep(1200);
  h.shotSim(`${h.suiteId}-s9-dual.png`);
  const syncOk =
    dual.ack?.ok &&
    /HOUSEHOLD_STATE_SYNC applied: 2 child/.test(h.hubTail(50)) &&
    /child-mia/.test(h.hubTail(50));
  h.record('S9 Dual-assignee sync', syncOk ? 'PASS' : 'FAIL', JSON.stringify(dual.ack));

  // Due shared quest should auto-wake Executing for the cohort.
  const woke =
    /Due quest auto-wake/.test(h.hubLog()) ||
    /Quest ACTIVE|showQuestActive|Quest Executing/i.test(h.hubTail(80));
  h.record(
    'Q-ASN-06a Due shared quest auto-wake',
    woke ? 'PASS' : 'FAIL',
    woke ? 'cohort Executing armed' : h.hubTail(25)
  );

  // Band index 0 = Leo — auto-wake already armed Executing; one NFC completes.
  const beforeLeo = h.hubLog().length;
  h.pressSimKey('1');
  const leoDone = await h.waitForHubLogSince(/Quest outcome 'completed'/i, beforeLeo, 8000);
  await h.sleep(400);
  h.shotSim(`${h.suiteId}-leo-done.png`);
  h.record(
    'Q-ASN-06b Leo NFC completes; cohort continues',
    leoDone ? 'PASS' : 'FAIL',
    leoDone ? 'Leo outcome published' : h.hubTail(40)
  );

  // Mid-window PWA-style sync with rolled start_time (tomorrow). Hub must pin the
  // active cohort occurrence so Mia can still NFC-finish (deadline unchanged).
  const rolledStart = shared.start_time + 86400;
  const midSync = await h.publishHousehold({
    configVersion: 8,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 10,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [{ ...shared, start_time: rolledStart, is_completed: false }],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 0,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [{ ...shared, start_time: rolledStart, is_completed: false }],
      },
    ],
  });
  await h.sleep(800);
  const cohortPinned =
    midSync.ack?.ok &&
    !/dismissing Executing/i.test(h.hubTail(40)) &&
    (/Quest ACTIVE|cohort continue|child-mia/i.test(h.hubTail(60)) ||
      /QuestActive unchanged/i.test(h.hubTail(40)));
  h.record(
    'Q-ASN-06b2 Mid-window rolled start_time keeps Mia finishable',
    cohortPinned ? 'PASS' : 'FAIL',
    cohortPinned ? 'cohort pinned after rolled sync' : h.hubTail(30)
  );

  // Band index 1 = Mia — must wait for a *new* outcome after Leo's line.
  const beforeMia = h.hubLog().length;
  h.pressSimKey('2');
  const miaDone = await h.waitForHubLogSince(/Quest outcome 'completed'/i, beforeMia, 8000);
  const outcomes = (h.hubLog().match(/Quest outcome 'completed'/gi) || []).length;
  const miaDelta = h.hubLog().slice(beforeMia);
  h.shotSim(`${h.suiteId}-mia-done.png`);
  h.record(
    'Q-ASN-06c Mia NFC finishes shared window',
    miaDone && outcomes >= 2
      ? 'PASS'
      : 'FAIL',
    `outcomes=${outcomes}; ${miaDelta.split('\n').slice(-8).join(' | ') || h.hubTail(30)}`
  );

  // -------------------------------------------------------------------------
  // Q-ASN-06b / I2: asymmetric adventure art — Leo ready, Mia awaiting.
  // PWA omits Mia’s row until ready; only Leo is on the wire / finishable.
  // -------------------------------------------------------------------------
  const artNow = Math.floor(Date.now() / 1000);
  const artShared = {
    quest_id: 'quest-art-asym',
    quest_name: 'Brush teeth',
    points: 10,
    start_time: artNow - 20,
    repeat_weekdays: 127,
    tz_offset_minutes: 0,
    estimate_duration_minutes: 15,
    has_voice_note: false,
    is_completed: false,
  };
  const readyEvo = {
    status: 'ready',
    class_id: 'WARRIOR',
    class_label: 'Firefighter',
    congrats_line: 'Nice!',
    l1_url: 'https://cdn.example/l1.bin',
    geared_url: 'https://cdn.example/g.bin',
  };
  const asym = await h.publishHousehold({
    configVersion: 9,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 10,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [{ ...artShared, evolution: readyEvo }],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 10,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        // Awaiting approval on PWA — HouseholdQuestSync omits Mia’s row (I2).
        quests: [],
      },
    ],
  });
  await h.sleep(1200);
  const hubLog = h.hubLog();
  const onlyLeoOnWire =
    asym.ack?.ok &&
    /child\[0]=child-leo.*quests=1/i.test(hubLog) &&
    /child\[1]=child-mia.*quests=0/i.test(hubLog);
  // Hub snapshot total must match ready-art rows only (1), not assignee count (2).
  const totalMatches =
    /Household snapshot saved \(2 child, 1 quest/i.test(hubLog) ||
    /2 child, 1 quest/i.test(hubLog);
  h.record(
    'Q-ASN-06d Asymmetric art syncs only ready-art kid',
    onlyLeoOnWire && totalMatches ? 'PASS' : 'FAIL',
    onlyLeoOnWire && totalMatches
      ? 'Leo quests=1 Mia quests=0; hub total=1'
      : `leoMia=${onlyLeoOnWire} total=${totalMatches}; ${h.hubTail(25)}`
  );

  const beforeArtLeo = h.hubLog().length;
  h.pressSimKey('1');
  const artLeo = await h.waitForHubLogSince(/Quest outcome 'completed'/i, beforeArtLeo, 8000);
  await h.sleep(400);
  const beforeArtMia = h.hubLog().length;
  h.pressSimKey('2');
  await h.sleep(1500);
  const artMia = /Quest outcome 'completed'/i.test(h.hubLog().slice(beforeArtMia));
  h.record(
    'Q-ASN-06e Leo finishes solo while Mia art still pending',
    artLeo && !artMia ? 'PASS' : 'FAIL',
    `leo=${artLeo} miaOutcome=${artMia}; ${h.hubTail(20)}`
  );

  // -------------------------------------------------------------------------
  // I4: mid-Executing sync omits glass (Leo) copy; Mia must remain finishable.
  // -------------------------------------------------------------------------
  const reanchorNow = Math.floor(Date.now() / 1000);
  const reanchorShared = {
    quest_id: 'quest-reanchor',
    quest_name: 'Tidy toys',
    points: 10,
    start_time: reanchorNow - 15,
    repeat_weekdays: 127,
    tz_offset_minutes: 0,
    estimate_duration_minutes: 15,
    has_voice_note: false,
    is_completed: false,
  };
  await h.publishHousehold({
    configVersion: 10,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 20,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [reanchorShared],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 20,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [{ ...reanchorShared }],
      },
    ],
  });
  await h.sleep(1200);
  // Wait for Executing on quest-reanchor
  await h.waitForHubLog(/quest-reanchor/i, 5000);
  await h.sleep(400);

  // Withdraw Leo's copy while window is active — Mia must stay in cohort.
  await h.publishHousehold({
    configVersion: 11,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 20,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 20,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [{ ...reanchorShared }],
      },
    ],
  });
  await h.sleep(800);
  const reanchored =
    /re-anchored Executing to child-mia/i.test(h.hubLog()) ||
    (/Quest ACTIVE: child=child-mia quest=quest-reanchor/i.test(h.hubLog()) &&
      !/dismissing Executing \(no remaining cohort member\)/i.test(
        h.hubLog().slice(-2000)
      ));
  h.record(
    'Q-ASN-06f Sync omit glass copy re-anchors to Mia',
    reanchored ? 'PASS' : 'FAIL',
    reanchored ? 're-anchored to Mia' : h.hubTail(30)
  );

  const beforeReanchorMia = h.hubLog().length;
  h.pressSimKey('2');
  const reanchorMiaDone = await h.waitForHubLogSince(
    /Quest outcome 'completed'/i,
    beforeReanchorMia,
    8000
  );
  h.record(
    'Q-ASN-06g Mia NFC finishes after glass re-anchor',
    reanchorMiaDone ? 'PASS' : 'FAIL',
    reanchorMiaDone ? 'Mia completed post-reanchor' : h.hubTail(25)
  );

  // Fresh single-kid active quest: sibling band must not steal (H4 / Q-ASN-07).
  await h.publishHousehold({
    configVersion: 12,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 30,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [
          {
            ...shared,
            quest_id: 'quest-leo-only',
            quest_name: 'Leo only',
            start_time: Math.floor(Date.now() / 1000) - 10,
            is_completed: false,
          },
        ],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 20,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [],
      },
    ],
  });
  await h.sleep(1200);
  const mark = h.hubLog().length;
  h.pressSimKey('2'); // Mia band while Leo quest active
  await h.sleep(1000);
  const delta = h.hubLog().slice(mark);
  const stolen =
    /Quest outcome 'completed'/i.test(delta) ||
    /Quest Band matched child=child-mia/i.test(delta);
  const ignored =
    /ignored|not in cohort|Ignoring band/i.test(delta) || !stolen;
  h.record(
    'Q-ASN-07 Sibling band ignored during Leo-only quest',
    ignored ? 'PASS' : 'FAIL',
    ignored ? 'Mia tap did not steal Executing' : delta.split('\n').slice(-12).join(' | ')
  );

  // -------------------------------------------------------------------------
  // I5: unrelated dues — split panes; first NFC wins congrats; second finishes own.
  // Ring avatars = last archived AI L1 (synthetic on sim) when prefetch lands.
  // -------------------------------------------------------------------------
  const unrelatedNow = Math.floor(Date.now() / 1000);
  const leoEvo = h.makeEvolution({
    status: 'ready',
    assets: {
      l1: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-leo-brush/v1/l1.bin',
        sha256: 'a'.repeat(64),
        bytes: 76814,
      },
      geared: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-leo-brush/v1/geared.bin',
        sha256: 'b'.repeat(64),
        bytes: 76814,
      },
    },
  });
  const miaEvo = h.makeEvolution({
    status: 'ready',
    assets: {
      l1: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-mia/quest-mia-bed/v1/l1.bin',
        sha256: 'c'.repeat(64),
        bytes: 76814,
      },
      geared: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-mia/quest-mia-bed/v1/geared.bin',
        sha256: 'd'.repeat(64),
        bytes: 76814,
      },
    },
  });
  const unrelated = await h.publishHousehold({
    configVersion: 13,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 40,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        quests: [
          {
            quest_id: 'quest-leo-brush',
            quest_name: 'Brush',
            points: 10,
            start_time: unrelatedNow - 20,
            repeat_weekdays: 127,
            tz_offset_minutes: 0,
            estimate_duration_minutes: 15,
            has_voice_note: false,
            is_completed: false,
            evolution: leoEvo,
          },
        ],
      },
      {
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 40,
        next_reward_name: 'Mystery Reward',
        hero_type: 'unicorn',
        active_hero_slug: 'unicorn',
        hero_stage: 1,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [
          {
            quest_id: 'quest-mia-bed',
            quest_name: 'Make Bed',
            points: 10,
            start_time: unrelatedNow - 20,
            repeat_weekdays: 127,
            tz_offset_minutes: 0,
            estimate_duration_minutes: 10,
            has_voice_note: false,
            is_completed: false,
            evolution: miaEvo,
          },
        ],
      },
    ],
  });
  await h.sleep(800);
  const dualArmed = await h.waitForHubLog(/slots=2/i, 6000);
  // Drain both kids' L1 into /evo so ring avatars use archived AI plates (not stock).
  const leoL1 =
    (await h.waitForHubLog(/QUEST_L1_READY.*quest-leo-brush|QUEST_L1_READY.*child-leo/i, 8000)) ||
    /QUEST_L1_READY/i.test(h.hubLog());
  const miaL1 =
    (await h.waitForHubLog(/QUEST_L1_READY.*quest-mia-bed|QUEST_L1_READY.*child-mia/i, 8000)) ||
    (/QUEST_L1_READY/i.test(h.hubLog()) && /child-mia/i.test(h.hubLog()));
  await h.sleep(400);
  h.shotSim(`${h.suiteId}-i5-split.png`);
  const dualSlots =
    unrelated.ack?.ok &&
    (dualArmed ||
      /slots=2/i.test(h.hubLog()) ||
      (/quest-leo-brush/i.test(h.hubLog()) && /quest-mia-bed/i.test(h.hubLog())));
  h.record(
    'Q-ASN-08a Unrelated dues open dual Executing slots',
    dualSlots ? 'PASS' : 'FAIL',
    dualSlots
      ? `two unrelated actives; leoL1=${!!leoL1} miaL1=${!!miaL1}`
      : h.hubTail(35)
  );

  // Mia taps first — her outcome + congrats before Leo; Leo slot must remain.
  const beforeMiaFirst = h.hubLog().length;
  h.pressSimKey('2');
  const miaFirst = await h.waitForHubLogSince(/Quest outcome 'completed'/i, beforeMiaFirst, 8000);
  await h.sleep(500);
  h.shotSim(`${h.suiteId}-i5-mia-first.png`);
  const afterMia = h.hubLog().slice(beforeMiaFirst);
  const miaIgnored = /Ignoring band for child child-mia/i.test(afterMia);
  const miaWon =
    miaFirst &&
    !miaIgnored &&
    /quest-mia-bed|Make Bed/i.test(afterMia);
  h.record(
    'Q-ASN-08b First NFC (Mia) wins congrats; Leo pane remains',
    miaWon ? 'PASS' : 'FAIL',
    miaWon ? 'Mia completed first; sibling slot live' : afterMia.split('\n').slice(-12).join(' | ')
  );

  const beforeLeoSecond = h.hubLog().length;
  h.pressSimKey('1');
  const leoSecond = await h.waitForHubLogSince(
    /Quest outcome 'completed'/i,
    beforeLeoSecond,
    8000
  );
  await h.sleep(400);
  h.shotSim(`${h.suiteId}-i5-leo-second.png`);
  h.record(
    'Q-ASN-08c Second NFC (Leo) finishes own unrelated quest',
    leoSecond ? 'PASS' : 'FAIL',
    leoSecond ? 'Leo completed after Mia' : h.hubTail(25)
  );
}
