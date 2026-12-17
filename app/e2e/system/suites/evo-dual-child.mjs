/**
 * Dual-child evolution manifests (EV-S-09) — distinct plates per child, same quest_id.
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);
  const now = Math.floor(Date.now() / 1000);
  const questId = 'quest-shared-tidy';

  const leoEvo = h.makeEvolution({
    status: 'ready',
    class_id: 'WARRIOR',
    assets: {
      l1: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-shared-tidy/v1/l1.bin',
        sha256: '1'.repeat(64),
        bytes: 1000,
      },
      geared: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-shared-tidy/v1/geared.bin',
        sha256: '2'.repeat(64),
        bytes: 1000,
      },
    },
  });
  const miaEvo = h.makeEvolution({
    status: 'ready',
    class_id: 'MAGE',
    class_label: 'Scholar',
    assets: {
      l1: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-mia/quest-shared-tidy/v1/l1.bin',
        sha256: '3'.repeat(64),
        bytes: 1000,
      },
      geared: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-mia/quest-shared-tidy/v1/geared.bin',
        sha256: '4'.repeat(64),
        bytes: 1000,
      },
    },
  });

  const bodyChildren = [
    {
      child_id: 'child-leo',
      name: 'Leo',
      current_points: 10,
      next_reward_name: 'Mystery Reward',
      hero_type: 'dragon',
      hero_stage: 1,
      quest_band_uid: h.BAND_UID,
      quests: [
        h.makeQuest({
          quest_id: questId,
          quest_name: 'Tidy toys',
          points: 25,
          start_time: now + 100,
          evolution: leoEvo,
        }),
      ],
    },
    {
      child_id: 'child-mia',
      name: 'Mia',
      current_points: 10,
      next_reward_name: 'Mystery Reward',
      hero_type: 'unicorn',
      hero_stage: 1,
      quest_band_uid: '04FFEEDDCCBBAA',
      quests: [
        h.makeQuest({
          quest_id: questId,
          quest_name: 'Tidy toys',
          points: 25,
          start_time: now + 100,
          evolution: miaEvo,
        }),
      ],
    },
  ];

  const sync = await h.publishHousehold({
    configVersion: 210,
    children: bodyChildren,
  });
  await h.sleep(700);

  const leoUrl = leoEvo.assets.l1.url;
  const miaUrl = miaEvo.assets.l1.url;
  const distinct = leoUrl !== miaUrl;
  const log = h.hubTail(80);
  const sawLeo = log.includes('child-leo') && /META_CACHED|QUEST_PENDING_ASSETS/i.test(log);
  const sawMia = log.includes('child-mia') && /META_CACHED|QUEST_PENDING_ASSETS/i.test(log);
  // Hub must log both children for the shared quest_id (per-child plates).
  const bothCached =
    (log.match(/META_CACHED child=child-leo/g) || []).length >= 1 &&
    (log.match(/META_CACHED child=child-mia/g) || []).length >= 1;
  h.record(
    'EV-S-09 Dual-child same quest_id distinct evolution URLs + ACK',
    sync.ack?.ok && distinct && bothCached ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(sync.ack)}; leo=${leoUrl}; mia=${miaUrl}; sawLeo=${sawLeo}; sawMia=${sawMia}; both=${bothCached}`
  );
}
