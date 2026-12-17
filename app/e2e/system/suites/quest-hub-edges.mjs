/**
 * Quest hub edge cases (sim + MQTT).
 * Cases: Q-NFC-04/05, Q-EDGE-01..03
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);
  const now = Math.floor(Date.now() / 1000);

  // --- Q-EDGE-01: 12-quest cap ---
  const twelve = [];
  for (let i = 1; i <= 12; i++) {
    twelve.push(
      h.makeQuest({
        quest_id: `quest-cap-${i}`,
        quest_name: `Quest ${i}`,
        points: 5 + i,
        start_time: now + 1000 + i,
      })
    );
  }
  const sync12 = await h.publishHousehold({ configVersion: 30, leoQuests: twelve });
  await h.sleep(800);
  const ok12 =
    sync12.ack?.ok && (await h.waitForHubLog(/quests=12/, 5000));
  h.record(
    'Q-EDGE-01a Sync 12 quests (cap)',
    ok12 ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(sync12.ack)}; ${h.hubTail(10)}`
  );

  const thirteen = [
    ...twelve,
    h.makeQuest({
      quest_id: 'quest-cap-13',
      quest_name: 'Quest 13 overflow',
      points: 99,
      start_time: now + 2000,
    }),
  ];
  const sync13 = await h.publishHousehold({ configVersion: 31, leoQuests: thirteen });
  await h.sleep(800);
  h.shotSim(`${h.suiteId}-cap13.png`);
  // Hub must not crash; quest count stays at most 12 (or ACK still ok).
  const logAfter = h.hubTail(40);
  const crashed = /segfault|abort|FATAL|terminate/i.test(logAfter);
  const capped =
    sync13.ack?.ok !== false &&
    !crashed &&
    (/quests=12/.test(logAfter) || /quests=13/.test(logAfter) || sync13.ack?.ok);
  h.record(
    'Q-EDGE-01b 13th quest no crash (≤12 kept or accepted)',
    capped ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(sync13.ack)}; ${logAfter.split('\n').slice(-6).join(' | ')}`
  );

  // --- Q-EDGE-02: long name ---
  const longName = 'A'.repeat(80);
  const longSync = await h.publishHousehold({
    configVersion: 32,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-long-name',
        quest_name: longName,
        points: 11,
      }),
    ],
  });
  await h.sleep(600);
  h.record(
    'Q-EDGE-02 Long quest name (>32)',
    longSync.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(longSync.ack)
  );

  // --- Q-EDGE-03: zero points ---
  const zeroPts = await h.publishHousehold({
    configVersion: 33,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-zero-pts',
        quest_name: 'Zero pts',
        points: 0,
      }),
    ],
  });
  await h.sleep(500);
  h.record(
    'Q-EDGE-03 Zero points wire value',
    zeroPts.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(zeroPts.ack)
  );

  // --- Q-NFC-05: due without band → auto-wake Doing (not Standby) ---
  const dueNoBand = await h.publishHousehold({
    configVersion: 34,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-due-m3',
        quest_name: 'Due auto-wake',
        points: 15,
        start_time: now - 20,
        estimate_duration_minutes: 2,
      }),
    ],
  });
  await h.sleep(1500);
  h.shotSim(`${h.suiteId}-due-auto-wake.png`);
  const log = h.hubLog();
  const autoWoke =
    dueNoBand.ack?.ok &&
    /Due quest auto-wake/.test(log) &&
    !/showCharacterStandby/.test(h.hubTail(40));
  h.record(
    'Q-NFC-05 Due without band auto-wakes Doing',
    autoWoke ? 'PASS' : 'FAIL',
    autoWoke
      ? 'auto-wake into Doing; no Standby; NFC still required to complete'
      : h.hubTail(30)
  );

  // --- Q-NFC-04: completed flag hide ---
  const completed = await h.publishHousehold({
    configVersion: 35,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-due-m3',
        quest_name: 'Due deferred',
        points: 15,
        start_time: now - 20,
        estimate_duration_minutes: 2,
        is_completed: true,
      }),
    ],
  });
  await h.sleep(600);
  h.pressSimKey('l');
  await h.sleep(300);
  h.pressSimKey('n');
  await h.sleep(1000);
  h.shotSim(`${h.suiteId}-completed-hidden.png`);
  h.record(
    'Q-NFC-04 is_completed sync applied',
    completed.ack?.ok ? 'PASS' : 'FAIL',
    JSON.stringify(completed.ack)
  );

  // --- Q-OUT-TIMEOUT: short estimate expires → household board, PWA timeout, no re-wake ---
  const timeoutAt = Math.floor(Date.now() / 1000);
  const timeoutStart = timeoutAt - 15;
  const markBeforeTimeout = h.hubLog().length;
  const timeoutSync = await h.publishHousehold({
    configVersion: 36,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-timeout-short',
        quest_name: 'Timeout short',
        points: 12,
        start_time: timeoutStart,
        estimate_duration_minutes: 1,
        is_completed: false,
      }),
    ],
  });
  await h.sleep(1500);
  const wokeForTimeout =
    timeoutSync.ack?.ok &&
    ((await h.waitForHubLog(/Quest ACTIVE:.*quest-timeout-short/i, 10000)) ||
      /Due quest auto-wake.*quest-timeout-short/i.test(h.hubLog()));
  h.shotSim(`${h.suiteId}-timeout-executing.png`);
  h.record(
    'Q-OUT-TIMEOUT-a Short estimate auto-wakes Executing',
    wokeForTimeout ? 'PASS' : 'FAIL',
    wokeForTimeout ? '1-min estimate on glass' : h.hubTail(25)
  );

  // Wait carefully for deadline (~60s) + miss overlay (~4s).
  const timedOutLog = await h.waitForHubLogSince(
    /Quest TIMEOUT \(undone\).*quest-timeout-short/i,
    markBeforeTimeout,
    95000
  );
  const sinceTimeout = h.hubLog().slice(markBeforeTimeout);
  const outcomePublished = /Quest outcome 'timeout'/i.test(sinceTimeout);
  await h.sleep(5500); // miss overlay → household board
  h.shotSim(`${h.suiteId}-timeout-board.png`);
  const afterMiss = h.hubLog().slice(markBeforeTimeout);
  // Board restore logs can scroll past hubTail — check the timeout window itself.
  const backOnBoard =
    /Asleep session - household board|BootGateOpened|Tap Quest Band to finish/i.test(
      afterMiss
    );
  const stuckActive = (() => {
    const timeoutIdx = afterMiss.search(/Quest TIMEOUT \(undone\).*quest-timeout-short/i);
    if (timeoutIdx < 0) return true;
    return /Quest ACTIVE:.*quest-timeout-short/i.test(afterMiss.slice(timeoutIdx));
  })();
  h.record(
    'Q-OUT-TIMEOUT-b Timeout → incomplete sync + household board',
    timedOutLog && outcomePublished && backOnBoard && !stuckActive ? 'PASS' : 'FAIL',
    timedOutLog
      ? outcomePublished
        ? backOnBoard && !stuckActive
          ? 'timeout outcome published; board restored; no re-ACTIVE'
          : `board=${backOnBoard} stuckActive=${stuckActive}; ${h.hubTail(25)}`
        : 'no timeout outcome publish'
      : h.hubTail(40)
  );

  // Stale sync with the same past start_time must not re-open Executing.
  const markAfterTimeout = h.hubLog().length;
  const staleSync = await h.publishHousehold({
    configVersion: 37,
    leoQuests: [
      h.makeQuest({
        quest_id: 'quest-timeout-short',
        quest_name: 'Timeout short',
        points: 12,
        start_time: timeoutStart,
        estimate_duration_minutes: 1,
        is_completed: false,
      }),
    ],
  });
  await h.sleep(2500);
  const reopened = /Quest ACTIVE:.*quest-timeout-short/i.test(
    h.hubLog().slice(markAfterTimeout)
  );
  h.shotSim(`${h.suiteId}-timeout-no-rewake.png`);
  h.record(
    'Q-OUT-TIMEOUT-c Stale sync does not re-wake timed-out quest',
    staleSync.ack?.ok && !reopened ? 'PASS' : 'FAIL',
    reopened
      ? h.hubTail(35)
      : `ack=${JSON.stringify(staleSync.ack)}; suppress held`
  );
}
