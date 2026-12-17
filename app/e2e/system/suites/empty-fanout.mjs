/** Empty assignee fan-out / quest-disappear contract (S6, S10). */
export default async function suite(h) {
  await h.ensurePairedAndSynced(true);
  const before = /quests=1/.test(h.hubTail(40));
  h.record('S6a Seed quests present', before ? 'PASS' : 'FAIL', before ? 'quests=1' : h.hubTail(20));

  const syncEmpty = await h.publishHousehold({ configVersion: 2, leoQuests: [] });
  await h.sleep(800);
  h.pressSimKey('n');
  await h.sleep(1000);
  h.shotSim(`${h.suiteId}-s6-empty.png`);
  const empty = /quests=0/.test(h.hubTail(40));
  h.record(
    'S6 Empty fan-out clears hub quests',
    empty && syncEmpty.ack?.ok ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(syncEmpty.ack)}; quests=0=${empty}`
  );

  // Restore then wipe again (S10 contract)
  await h.publishHousehold({ configVersion: 3 });
  await h.sleep(500);
  const wipe = await h.publishHousehold({ configVersion: 8, leoQuests: [] });
  await h.sleep(600);
  h.pressSimKey('n');
  await h.sleep(1000);
  h.shotSim(`${h.suiteId}-s10-wiped.png`);
  const wiped = /quests=0/.test(h.hubTail(40));
  h.record(
    'S10 Empty fan-out wipe contract',
    wiped && wipe.ack?.ok ? 'PASS' : 'FAIL',
    'quests=[] desired-state must clear glass pending list'
  );
}
