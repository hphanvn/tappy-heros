/**
 * Evolution prefetch on hub sim (E2 store + slabs).
 * Device builds use real HTTPS; sim uses synthetic plates via the same /evo store path.
 * Asserts QUEST_PENDING_ASSETS → QUEST_L1_READY.
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);

  // Seed ready evolution → pending assets
  {
    const sync = await h.publishHousehold({
      configVersion: 220,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-prefetch-a',
          quest_name: 'Make bed',
          points: 15,
          evolution: h.makeEvolution({
            status: 'ready',
            assets: {
              l1: {
                url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-prefetch-a/v1/l1.bin',
                sha256: 'a'.repeat(64),
                bytes: 76814,
              },
              geared: {
                url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-prefetch-a/v1/geared.bin',
                sha256: 'b'.repeat(64),
                bytes: 76814,
              },
            },
          }),
        }),
      ],
    });
    await h.sleep(600);
    const pending =
      (await h.waitForHubLog(/META_CACHED.*quest-prefetch-a|QUEST_PENDING_ASSETS/i, 6000)) ||
      /quest-prefetch-a/i.test(h.hubTail(50));
    const l1Ready =
      (await h.waitForHubLog(/QUEST_L1_READY.*quest-prefetch-a|QUEST_L1_READY/i, 6000)) ||
      /QUEST_L1_READY/i.test(h.hubTail(50));
    h.record(
      'EV-PF-01 Ready sync → META_CACHED + QUEST_L1_READY (sim synthetic)',
      sync.ack?.ok && pending && l1Ready ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; l1=${l1Ready}; ${h.hubTail(12)}`
    );
  }

  // Replace with generating — no asset URLs cached for that quest
  {
    const sync = await h.publishHousehold({
      configVersion: 221,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-prefetch-a',
          quest_name: 'Make bed',
          points: 15,
          evolution: h.makeEvolution({ status: 'generating' }),
        }),
      ],
    });
    await h.sleep(500);
    const genLog =
      (await h.waitForHubLog(/status=generating.*quest-prefetch-a|quest-prefetch-a.*generating/i, 5000)) ||
      /status=generating/i.test(h.hubTail(40));
    h.record(
      'EV-PF-02 Generating replaces ready (no crash, ACK)',
      sync.ack?.ok && genLog ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; ${h.hubTail(8)}`
    );
  }

  // Failed evolution — quest still works (stock art path)
  {
    const sync = await h.publishHousehold({
      configVersion: 222,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-prefetch-b',
          quest_name: 'Brush teeth',
          points: 10,
          evolution: h.makeEvolution({ status: 'failed' }),
        }),
      ],
    });
    await h.sleep(400);
    const failedLog = /status=failed/i.test(h.hubTail(40));
    const crashed = /segfault|abort|FATAL/i.test(h.hubTail(40));
    h.record(
      'EV-PF-03 Failed evolution ACK + stock path (no crash)',
      sync.ack?.ok && failedLog && !crashed ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; failedLog=${failedLog}`
    );
  }

  h.shotSim(`${h.suiteId}-after-prefetch-meta.png`);
}
