/** Pair + household sync (S1, S2/S3, S3b, S8). */
export default async function suite(h) {
  h.pressSimKey('p');
  await h.sleep(400);
  const nonce = h.currentNonce();
  if (!nonce) throw new Error('no nonce');
  const claimAck = await h.mqttClaim(nonce);
  h.shotSim(`${h.suiteId}-s1-claim.png`);
  h.record('S1 Pair hub', claimAck?.ok ? 'PASS' : 'FAIL', JSON.stringify(claimAck));
  if (!claimAck?.ok) throw new Error('abort: claim failed');

  await h.sleep(500);
  h.shotSim(`${h.suiteId}-s1b-loading.png`);
  h.record('S1b Hub after claim', /HUB_CLAIM ok|claimed/.test(h.hubTail(30)) ? 'PASS' : 'FAIL', 'claim in log');

  const sync1 = await h.publishHousehold({ configVersion: 1 });
  await h.sleep(800);
  h.shotSim(`${h.suiteId}-s3-sync.png`);
  const applied = sync1.ack?.ok === true && /quests=1/.test(h.hubTail(40));
  h.record('S2+S3 Child+quest sync', applied ? 'PASS' : 'FAIL', JSON.stringify(sync1.ack));

  const noStandby = !/showCharacterStandby/.test(h.hubTail(15));
  h.record('S3b Sync does not open Standby', noStandby ? 'PASS' : 'FAIL', 'sync-only stays Loading');

  h.pressSimKey('l');
  await h.sleep(400);
  await h.publishHousehold({
    configVersion: 2,
    leoQuests: [
      {
        quest_id: 'quest-make-bed',
        quest_name: 'Make bed',
        points: 10,
        start_time: Math.floor(Date.now() / 1000) + 1800,
        repeat_weekdays: 127,
        tz_offset_minutes: 0,
        estimate_duration_minutes: 15,
        has_voice_note: false,
        is_completed: false,
      },
    ],
  });
  await h.sleep(800);
  h.shotSim(`${h.suiteId}-s8-loading-sync.png`);
  const opened = /showCharacterStandby|band session active/.test(h.hubTail(15));
  h.record('S8 Sync while Loading', !opened ? 'PASS' : 'FAIL', !opened ? 'stayed asleep' : 'opened Standby');
}
