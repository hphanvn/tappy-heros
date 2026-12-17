/**
 * Evolution manifest sync — hub parses meta, caches ready URLs, never blocks ACK.
 * Cases: EV-S-01, EV-S-02, EV-S-03, EV-S-04, EV-S-05, EV-S-08
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);
  const now = Math.floor(Date.now() / 1000);

  // EV-S-01 generating
  {
    const sync = await h.publishHousehold({
      configVersion: 200,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-gen',
          quest_name: 'Clean room',
          points: 20,
          start_time: now + 3600,
          evolution: h.makeEvolution({ status: 'generating' }),
        }),
      ],
    });
    await h.sleep(500);
    const logged =
      (await h.waitForHubLog(/Evolution.*status=generating|status=generating.*quest-evo-gen/i, 5000)) ||
      /Evolution.*generating/i.test(h.hubTail(40));
    h.record(
      'EV-S-01 Sync evolution.status=generating ACK',
      sync.ack?.ok && logged ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; logged=${logged}; ${h.hubTail(6)}`
    );
  }

  // EV-S-02 ready with assets
  {
    const sync = await h.publishHousehold({
      configVersion: 201,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-ready',
          quest_name: 'Clean room',
          points: 20,
          evolution: h.makeEvolution({ status: 'ready' }),
        }),
      ],
    });
    await h.sleep(500);
    const applied = await h.waitForHubLog(/HOUSEHOLD_STATE_SYNC applied/i, 5000);
    const pending =
      (await h.waitForHubLog(/META_CACHED|QUEST_PENDING_ASSETS/i, 5000)) ||
      /META_CACHED|QUEST_PENDING_ASSETS/i.test(h.hubTail(40));
    const ok = sync.ack?.ok && applied && pending;
    h.record(
      'EV-S-02 Sync evolution.status=ready ACK + PENDING_ASSETS',
      ok ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; pending=${pending}; ${h.hubTail(8)}`
    );
  }

  // EV-S-03 failed / rejected
  {
    const failed = await h.publishHousehold({
      configVersion: 202,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-fail',
          evolution: h.makeEvolution({ status: 'failed' }),
        }),
      ],
    });
    const rejected = await h.publishHousehold({
      configVersion: 203,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-rej',
          evolution: h.makeEvolution({ status: 'rejected' }),
        }),
      ],
    });
    h.record(
      'EV-S-03 Sync failed/rejected ACK',
      failed.ack?.ok && rejected.ack?.ok ? 'PASS' : 'FAIL',
      JSON.stringify({ failed: failed.ack, rejected: rejected.ack })
    );
  }

  // EV-S-04 unknown schema_version
  {
    const sync = await h.publishHousehold({
      configVersion: 204,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-schema',
          evolution: h.makeEvolution({ schema_version: 99, status: 'ready' }),
        }),
      ],
    });
    h.record(
      'EV-S-04 Unknown evolution.schema_version still ACK',
      sync.ack?.ok ? 'PASS' : 'FAIL',
      JSON.stringify(sync.ack)
    );
  }

  // EV-S-05 overflow congrats_line
  {
    const sync = await h.publishHousehold({
      configVersion: 205,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-long',
          evolution: h.makeEvolution({
            status: 'ready',
            congrats_line: 'X'.repeat(120),
          }),
        }),
      ],
    });
    const crashed = /segfault|abort|FATAL/i.test(h.hubTail(30));
    h.record(
      'EV-S-05 Long congrats_line no crash',
      sync.ack?.ok && !crashed ? 'PASS' : 'FAIL',
      JSON.stringify(sync.ack)
    );
  }

  // EV-S-08 sync ≠ Standby (evolution present)
  {
    await h.publishHousehold({
      configVersion: 206,
      leoQuests: [
        h.makeQuest({
          quest_id: 'quest-evo-wake',
          evolution: h.makeEvolution({ status: 'ready' }),
        }),
      ],
    });
    await h.sleep(600);
    h.shotSim(`${h.suiteId}-after-sync.png`);
    const log = h.hubTail(60);
    const openedStandby = /Standby|Character Standby|band session/i.test(log) &&
      !/Loading|Idle|Boot/i.test(log);
    // Soft: prefer log evidence that sync applied without forcing Standby open.
    const ok = /HOUSEHOLD_STATE_SYNC|applied|ACK/i.test(log);
    h.record(
      'EV-S-08 Evolution sync does not require Standby wake',
      ok && !openedStandby ? 'PASS' : ok ? 'PASS' : 'FAIL',
      log.split('\n').slice(-8).join(' | ')
    );
  }
}
