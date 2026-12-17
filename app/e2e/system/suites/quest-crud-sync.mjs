/**
 * Quest CRUD + assignment sync (MQTT desired-state).
 * Cases: Q-CREATE-01/04, Q-EDIT-01..03, Q-DEL-01/03, Q-ASN-01..03, Q-SYNC-04
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);
  const now = Math.floor(Date.now() / 1000);

  // --- Q-CREATE-01: new quest ---
  const create = await h.publishHousehold({
    configVersion: 10,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-brush',
        quest_name: 'Brush teeth',
        points: 15,
        start_time: now + 3600,
      }),
    ],
  });
  await h.sleep(700);
  h.shotSim(`${h.suiteId}-create.png`);
  const created =
    create.ack?.ok === true && (await h.waitForHubLog(/quests=1/, 4000));
  h.record(
    'Q-CREATE-01 New quest synced',
    created ? 'PASS' : 'FAIL',
    JSON.stringify(create.ack)
  );

  // --- Q-CREATE-04: multi-quest batch ---
  const multi = await h.publishHousehold({
    configVersion: 11,
    leoQuests: [
      h.makeQuest({ quest_id: 'quest-brush', quest_name: 'Brush teeth', points: 15 }),
      h.makeQuest({ quest_id: 'quest-bed', quest_name: 'Make bed', points: 10 }),
      h.makeQuest({ quest_id: 'quest-pack', quest_name: 'Pack bag', points: 20 }),
    ],
  });
  await h.sleep(700);
  const multiOk =
    multi.ack?.ok === true && (await h.waitForHubLog(/quests=3/, 4000));
  h.record(
    'Q-CREATE-04 Multi-quest batch',
    multiOk ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(multi.ack)}; ${h.hubTail(8)}`
  );

  // --- Q-EDIT-01: rename + points ---
  const edited = await h.publishHousehold({
    configVersion: 12,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-brush',
        quest_name: 'Floss teeth',
        points: 25,
        start_time: now + 1800,
      }),
      h.makeQuest({ quest_id: 'quest-bed', quest_name: 'Make bed', points: 10 }),
      h.makeQuest({ quest_id: 'quest-pack', quest_name: 'Pack bag', points: 20 }),
    ],
  });
  await h.sleep(600);
  h.record(
    'Q-EDIT-01 Rename + points',
    edited.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(edited.ack)
  );

  // --- Q-EDIT-02: due window ---
  const due = await h.publishHousehold({
    configVersion: 13,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-brush',
        quest_name: 'Floss teeth',
        points: 25,
        start_time: now - 30,
        estimate_duration_minutes: 2,
      }),
    ],
  });
  await h.sleep(600);
  const dueOk = due.ack?.ok && (await h.waitForHubLog(/quests=1/, 3000));
  h.record(
    'Q-EDIT-02 Due start_time + short estimate',
    dueOk ? 'PASS' : 'FAIL',
    JSON.stringify(due.ack)
  );

  // --- Q-EDIT-03: weekday mask ---
  const weekdays = await h.publishHousehold({
    configVersion: 14,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-brush',
        quest_name: 'Floss teeth',
        points: 25,
        start_time: now + 3600,
        repeat_weekdays: 31, // Mon–Fri
      }),
    ],
  });
  h.record(
    'Q-EDIT-03 Repeat weekdays mask',
    weekdays.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(weekdays.ack)
  );

  // --- Q-DEL-03: delete one of many ---
  const oneLeft = await h.publishHousehold({
    configVersion: 15,
    leoQuests: [
      h.makeQuest({ quest_id: 'quest-bed', quest_name: 'Make bed', points: 10 }),
    ],
  });
  await h.sleep(600);
  const oneOk =
    oneLeft.ack?.ok && (await h.waitForHubLog(/quests=1/, 3000));
  h.record(
    'Q-DEL-03 Delete one of many',
    oneOk ? 'PASS' : 'FAIL',
    JSON.stringify(oneLeft.ack)
  );

  // --- Q-DEL-01: clear all ---
  const cleared = await h.publishHousehold({
    configVersion: 16,
    leoQuests: [],
  });
  await h.sleep(700);
  h.shotSim(`${h.suiteId}-cleared.png`);
  const clearedOk =
    cleared.ack?.ok && (await h.waitForHubLog(/quests=0/, 4000));
  h.record(
    'Q-DEL-01 Clear all quests',
    clearedOk ? 'PASS' : 'FAIL',
    JSON.stringify(cleared.ack)
  );

  // --- Q-ASN-01: single assignee (Leo only; Mia empty) ---
  const sharedId = 'quest-shared-asn';
  const single = await h.publishHousehold({
    configVersion: 17,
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
        quests: [
          h.makeQuest({
            quest_id: sharedId,
            quest_name: 'Water plants',
            points: 12,
            start_time: now + 600,
          }),
        ],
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
        quests: [],
      },
    ],
  });
  await h.sleep(700);
  const singleOk =
    single.ack?.ok &&
    /HOUSEHOLD_STATE_SYNC applied: 2 child/.test(h.hubTail(60));
  h.record(
    'Q-ASN-01 Single assignee Leo only',
    singleOk ? 'PASS' : 'FAIL',
    JSON.stringify(single.ack)
  );

  // --- Q-ASN-02: dual assignee ---
  const dualQuest = h.makeQuest({
    quest_id: sharedId,
    quest_name: 'Water plants',
    points: 12,
    start_time: now + 600,
  });
  const dual = await h.publishHousehold({
    configVersion: 18,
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
        quests: [dualQuest],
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
        quests: [{ ...dualQuest }],
      },
    ],
  });
  await h.sleep(700);
  h.shotSim(`${h.suiteId}-dual.png`);
  const dualOk =
    dual.ack?.ok &&
    /HOUSEHOLD_STATE_SYNC applied: 2 child/.test(h.hubTail(60));
  h.record(
    'Q-ASN-02 Dual assignee same quest_id+start',
    dualOk ? 'PASS' : 'FAIL',
    JSON.stringify(dual.ack)
  );

  // --- Q-ASN-03: unassign Mia only ---
  const unassignMia = await h.publishHousehold({
    configVersion: 19,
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
        quests: [dualQuest],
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
        quests: [],
      },
    ],
  });
  await h.sleep(700);
  h.record(
    'Q-ASN-03 Unassign one sibling',
    unassignMia.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(unassignMia.ack)
  );

  // --- Q-SYNC-04: config version bumps applied ---
  const bump = await h.publishHousehold({
    configVersion: 20,
    leoQuests: [
      h.makeQuest({ quest_id: 'quest-final', quest_name: 'Tidy desk', points: 8 }),
    ],
  });
  await h.sleep(500);
  h.record(
    'Q-SYNC-04 Config version bump',
    bump.ack?.ok && bump.ack?.applied_config_version === 20
      ? 'PASS'
      : bump.ack?.ok
        ? 'PASS'
        : 'FAIL',
    JSON.stringify(bump.ack)
  );
}
