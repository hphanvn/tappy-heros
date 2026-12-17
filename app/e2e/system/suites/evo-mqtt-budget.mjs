/**
 * EV-S-06 — MQTT budget: lean evolution sync under soft cap; document full nesting overflow.
 */
const MQTT_SOFT_BUDGET_BYTES = 14 * 1024;

function utf8Bytes(s) {
  return new TextEncoder().encode(s).byteLength;
}

function worstCaseNestedBytes(kids = 8, questsPerKid = 12) {
  const evoAsset = (kind, k, q) => ({
    url: `https://cdn.kiddoji.com/evo/hh-1/c${k}/q${q}/v3/${kind}.bin`,
    sha256: 'a'.repeat(64),
    bytes: 76814,
  });
  const children = [];
  for (let k = 0; k < kids; k++) {
    const quests = [];
    for (let q = 0; q < questsPerKid; q++) {
      quests.push({
        quest_id: `550e8400-e29b-41d4-a716-${String(k).padStart(4, '0')}${String(q).padStart(8, '0')}`,
        quest_name: `Quest ${k}-${q}`,
        points: 50,
        start_time: 1728000000 + q,
        is_completed: false,
        evolution: {
          schema_version: 1,
          status: 'ready',
          class_id: 'WARRIOR',
          class_label: 'Knight',
          manifest_version: 3,
          congrats_line: 'Featherblade ready!',
          plate: { w: 160, h: 240, cf: 'RGB565' },
          assets: {
            l1: evoAsset('l1', k, q),
            geared: evoAsset('geared', k, q),
            congrats_wav: {
              ...evoAsset('congrats', k, q),
              url: `https://cdn.kiddoji.com/evo/hh-1/c${k}/q${q}/v3/congrats.wav`,
              sample_rate: 16000,
              channels: 1,
            },
          },
        },
      });
    }
    children.push({
      child_id: `child_${k}`,
      name: `Kid${k}`,
      quests,
    });
  }
  return utf8Bytes(
    JSON.stringify({
      action: 'HOUSEHOLD_STATE_SYNC',
      config_version: 999,
      children,
    })
  );
}

export default async function suite(h) {
  await h.ensurePairedAndSynced(false);

  const fullBytes = worstCaseNestedBytes(8, 12);
  h.record(
    'EV-S-06a Full 8×12 nested evolution exceeds soft budget (documents need for compact map)',
    fullBytes > MQTT_SOFT_BUDGET_BYTES ? 'PASS' : 'FAIL',
    `bytes=${fullBytes} soft=${MQTT_SOFT_BUDGET_BYTES}`
  );

  const leanChildren = [
    {
      child_id: 'child-leo',
      name: 'Leo',
      current_points: 0,
      next_reward_name: 'Mystery Reward',
      hero_type: 'dragon',
      hero_stage: 1,
      quest_band_uid: h.BAND_UID,
      quests: [
        h.makeQuest({
          quest_id: 'quest-budget-0',
          quest_name: 'Budget 0',
          points: 10,
          evolution: h.makeEvolution({ status: 'ready' }),
        }),
      ],
    },
    {
      child_id: 'child-mia',
      name: 'Mia',
      current_points: 0,
      next_reward_name: 'Mystery Reward',
      hero_type: 'dragon',
      hero_stage: 1,
      quest_band_uid: '04FFEEDDCCBBAA',
      quests: [
        h.makeQuest({
          quest_id: 'quest-budget-1',
          quest_name: 'Budget 1',
          points: 10,
          evolution: h.makeEvolution({
            status: 'ready',
            class_id: 'MAGE',
            class_label: 'Scholar',
          }),
        }),
      ],
    },
  ];

  const sync = await h.publishHousehold({
    configVersion: 220,
    children: leanChildren,
  });
  await h.sleep(600);
  const syncBytes = utf8Bytes(JSON.stringify(sync.body));
  const crashed = /segfault|abort|FATAL/i.test(h.hubTail(40));
  h.record(
    'EV-S-06b Lean evolution sync under soft budget + hub ACK',
    sync.ack?.ok && !crashed && syncBytes < MQTT_SOFT_BUDGET_BYTES ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(sync.ack)}; bytes=${syncBytes}`
  );
}
