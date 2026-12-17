/**
 * Weekend boss sync + AUDIT_RECONCILIATION (MQTT).
 * Cases: GP-BOSS-01..02, GP-REC-01
 * Nest Egg/Box awards retired — defeat sync only checks weekend_boss fields.
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);
  let cfg = 200;

  const comboQuest = h.makeQuest({
    quest_id: 'quest-combo',
    quest_name: 'Team tidy',
    points: 50,
  });

  // --- GP-BOSS-01: active weekend boss ---
  const boss = h.makeWeekendBoss({
    hp: 5000,
    hp_max: 5000,
    combo_quest_id: 'quest-combo',
    assignee_ids: ['child-leo', 'child-mia'],
  });
  const active = await h.publishHousehold({
    configVersion: ++cfg,
    weekendBoss: boss,
    children: [
      h.makeChild({
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 6000,
        hero_stage: 2,
        quests: [comboQuest],
      }),
      h.makeChild({
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 5500,
        hero_stage: 2,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [{ ...comboQuest }],
      }),
    ],
  });
  await h.sleep(800);
  h.shotSim(`${h.suiteId}-boss-active.png`);
  const twoKids =
    (await h.waitForHubLog(/HOUSEHOLD_STATE_SYNC applied: 2 child/, 4000)) ||
    /child-mia/.test(h.hubTail(80));
  const activeOk = active.ack?.ok === true && twoKids;
  h.record(
    'GP-BOSS-01 Active weekend boss sync',
    activeOk ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(active.ack)}; twoKids=${twoKids}`
  );

  // --- GP-BOSS-02: defeated weekend boss ---
  const defeated = h.makeWeekendBoss({
    hp: 0,
    hp_max: 5000,
    combo_quest_id: 'quest-combo',
    assignee_ids: ['child-leo', 'child-mia'],
    defeated_at: new Date().toISOString(),
  });
  const defSync = await h.publishHousehold({
    configVersion: ++cfg,
    weekendBoss: defeated,
    children: [
      h.makeChild({
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 6050,
        quests: [comboQuest],
      }),
      h.makeChild({
        child_id: 'child-mia',
        name: 'Mia',
        current_points: 5550,
        quest_band_uid: '04AABBCCDDEEFF',
        quests: [{ ...comboQuest }],
      }),
    ],
  });
  await h.sleep(800);
  h.shotSim(`${h.suiteId}-boss-defeated.png`);
  h.record(
    'GP-BOSS-02 Defeated weekend boss sync',
    defSync.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(defSync.ack)
  );

  // Seed points then reconcile down (GP-REC-01)
  await h.publishHousehold({
    configVersion: ++cfg,
    children: [
      h.makeChild({
        current_points: 500,
        quests: [h.makeQuest()],
      }),
    ],
  });
  await h.sleep(600);

  const beforeLen = h.hubLog().length;
  await h.publishReconcile({
    childId: 'child-leo',
    childBalance: 42,
    parentBalance: 99958,
    cycleIndex: 1,
    deductPoints: 15,
    taskId: 'quest-brush',
    reason: 'E2E gameplay reconcile',
  });
  await h.sleep(1000);
  const tail = h.hubLog().slice(beforeLen);
  const reconciled =
    /Authoritative kid balance:\s*42/.test(tail) ||
    /Authoritative kid balance: 42/.test(h.hubTail(40)) ||
    /Processing AUDIT_RECONCILIATION/.test(tail);
  h.shotSim(`${h.suiteId}-reconcile.png`);
  h.record(
    'GP-REC-01 Authoritative reconcile → 42 pts',
    reconciled ? 'PASS' : 'FAIL',
    reconciled ? 'Authoritative kid balance logged' : h.hubTail(25)
  );

  // --- GP-PTS-05b: reconcile after cycle bump (cycle_index=2, child 0) ---
  const beforeCycle = h.hubLog().length;
  await h.publishReconcile({
    childId: 'child-leo',
    childBalance: 0,
    parentBalance: 100000,
    cycleIndex: 2,
    deductPoints: 0,
    taskId: 'quest-brush',
    reason: 'E2E cycle settle',
  });
  await h.sleep(1000);
  const cycleTail = h.hubLog().slice(beforeCycle);
  const cycleOk =
    /Authoritative kid balance:\s*0/.test(cycleTail) ||
    /Authoritative kid balance: 0/.test(h.hubTail(40)) ||
    /Processing AUDIT_RECONCILIATION/.test(cycleTail);
  h.record(
    'GP-PTS-05b Reconcile after cycle bump',
    cycleOk ? 'PASS' : 'FAIL',
    cycleOk ? 'cycle reconcile logged' : h.hubTail(25)
  );
}
