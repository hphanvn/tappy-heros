/**
 * Hub Collection screen — Pet Arena pack shelf (exact mirror of PWA pet_collection).
 * Opens via household name-tap path (sim `O` hotkey = same onKidNameTapped).
 * Exit: Back (`B`), due-quest interrupt.
 *
 * Contract: Collection plates == HOUSEHOLD_STATE_SYNC pet_collection species list.
 * Completed career/adventure quest L1s must NOT appear as extra "dummy" pets.
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(false);

  const arenaPets = [
    {
      pet_id: 'pet_cyber_pup_1',
      species_id: 'cyber_pup',
      adopted_at: 1700000000000,
      quests_completed: 3,
      source_quest_id: 'quest-ai-pup',
      l1_url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/cyber_pup/quest-ai-pup/v1/l1.bin',
    },
    {
      pet_id: 'pet_cloud_kitty_2',
      species_id: 'cloud_kitty',
      adopted_at: 1700000100000,
      quests_completed: 2,
      source_quest_id: 'quest-ai-kitty',
      l1_url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/cloud_kitty/quest-ai-kitty/v1/l1.bin',
    },
    {
      pet_id: 'pet_pocket_dragon_3',
      species_id: 'pocket_dragon',
      adopted_at: 1700000200000,
      quests_completed: 1,
      source_quest_id: 'quest-ai-dragon',
      l1_url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/pocket_dragon/quest-ai-dragon/v1/l1.bin',
    },
  ];

  // Seed Pet Arena pack (authoritative Collection source) + one non-pet ready quest
  // that must NOT show as a fourth Collection plate.
  {
    const sync = await h.publishHousehold({
      configVersion: 410,
      points: 6500,
      children: [
        {
          child_id: 'child-leo',
          name: 'Leo',
          current_points: 6500,
          next_reward_name: 'Mystery Reward',
          hero_type: 'dragon',
          active_hero_slug: 'dragon',
          hero_stage: 1,
          quest_band_uid: h.BAND_UID,
          active_pet_id: arenaPets[0].pet_id,
          pet_companion: {
            pet_id: arenaPets[0].pet_id,
            species_id: arenaPets[0].species_id,
            adopted_at: arenaPets[0].adopted_at,
            quests_completed: arenaPets[0].quests_completed,
            special_unlocked: false,
            l1_url: arenaPets[0].l1_url,
          },
          pet_collection: arenaPets,
          quests: [
            h.makeQuest({
              quest_id: 'quest-career-ghost',
              quest_name: 'Must not become a dummy pet',
              points: 10,
              start_time: 0,
              estimate_duration_minutes: 15,
              is_completed: true,
              evolution: h.makeEvolution({
                status: 'ready',
                in_collection: true,
                assets: {
                  l1: {
                    url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-career-ghost/v1/l1.bin',
                    sha256: 'a'.repeat(64),
                    bytes: 76814,
                  },
                  geared: {
                    url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest-career-ghost/v1/geared.bin',
                    sha256: 'b'.repeat(64),
                    bytes: 76814,
                  },
                },
              }),
            }),
          ],
        },
      ],
    });
    await h.sleep(1500);
    h.record(
      'COL-01 Seed Pet Arena pack (3) + completed career quest (must not pollute Collection)',
      sync.ack?.ok ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; ${h.hubTail(10)}`
    );
  }

  h.pressSimKey('l');
  await h.sleep(500);
  h.shotSim(`${h.suiteId}-s1-household.png`);

  // Open Collection via the same onKidNameTapped path as glass name tap (sim O).
  h.pressSimKey('o');
  await h.sleep(900);
  const boundLine =
    (await h.waitForHubLog(/Collection bound \d+ plate\(s\).*treatTrail=\d+/i, 6000)) ||
    /Collection bound \d+ plate\(s\).*treatTrail=\d+/i.test(h.hubLog());
  const opened =
    boundLine ||
    /Collection open|Opening Collection|Collection bound/i.test(h.hubTail(40));
  const treatMatch = /treatTrail=(\d+)/i.exec(h.hubLog());
  const treatTrail = Boolean(treatMatch);
  const plateCount = /Collection bound (\d+) plate/i.exec(h.hubLog());
  const nPlates = plateCount ? Number(plateCount[1]) : 0;
  h.shotSim(`${h.suiteId}-s2-collection.png`);
  h.record(
    'COL-02 Open Collection (name-tap path)',
    opened ? 'PASS' : 'FAIL',
    `opened=${opened}; ${h.hubTail(16)}`
  );
  h.record(
    'COL-02b Collection treat trail bound (graphic fill, no on-glass digits)',
    opened && treatTrail ? 'PASS' : 'FAIL',
    `treatTrail=${treatTrail} value=${treatMatch ? treatMatch[1] : 'n/a'}; ${h.hubTail(12)}`
  );
  h.record(
    'COL-03 Collection plates exactly match Pet Arena pack (3) — no career dummy',
    opened && nPlates === 3 ? 'PASS' : 'FAIL',
    `plates=${nPlates} expected=3; ${h.hubTail(8)}`
  );

  // Empty pack → empty Collection (no synth chibi fillers).
  {
    const emptySync = await h.publishHousehold({
      configVersion: 411,
      points: 6500,
      children: [
        {
          child_id: 'child-leo',
          name: 'Leo',
          current_points: 6500,
          next_reward_name: 'Mystery Reward',
          hero_type: 'dragon',
          active_hero_slug: 'dragon',
          hero_stage: 1,
          quest_band_uid: h.BAND_UID,
          quests: [],
        },
      ],
    });
    await h.sleep(1200);
    h.pressSimKey('b');
    await h.sleep(500);
    const emptyMark = h.hubLog().length;
    h.pressSimKey('o');
    await h.sleep(900);
    const emptyBound = await h.waitForHubLogSince(
      /Collection bound \d+ plate\(s\).*treatTrail=\d+/i,
      emptyMark,
      6000
    );
    const emptySlice = h.hubLog().slice(emptyMark);
    const emptyMatches = [...emptySlice.matchAll(/Collection bound (\d+) plate/gi)];
    const emptyPlates =
      emptyMatches.length > 0 ? Number(emptyMatches[emptyMatches.length - 1][1]) : -1;
    h.shotSim(`${h.suiteId}-s2b-empty-collection.png`);
    h.record(
      'COL-03b Empty pet_collection → Collection bound 0 (no synth chibi)',
      emptySync.ack?.ok && emptyBound && emptyPlates === 0 ? 'PASS' : 'FAIL',
      `plates=${emptyPlates} expected=0; ack=${JSON.stringify(emptySync.ack)}; ${h.hubTail(10)}`
    );
    // Restore AI pack for remaining cases.
    await h.publishHousehold({
      configVersion: 412,
      points: 6500,
      children: [
        {
          child_id: 'child-leo',
          name: 'Leo',
          current_points: 6500,
          next_reward_name: 'Mystery Reward',
          hero_type: 'dragon',
          active_hero_slug: 'dragon',
          hero_stage: 1,
          quest_band_uid: h.BAND_UID,
          active_pet_id: arenaPets[0].pet_id,
          pet_companion: {
            pet_id: arenaPets[0].pet_id,
            species_id: arenaPets[0].species_id,
            adopted_at: arenaPets[0].adopted_at,
            quests_completed: arenaPets[0].quests_completed,
            special_unlocked: false,
            l1_url: arenaPets[0].l1_url,
          },
          pet_collection: arenaPets,
          quests: [],
        },
      ],
    });
    await h.sleep(1200);
  }

  // Back → household
  h.pressSimKey('b');
  await h.sleep(700);
  const backHome =
    (await h.waitForHubLog(/Collection Back|Transitioning to Hero Loading|Asleep session/i, 4000)) ||
    /Hero Loading|Asleep session/i.test(h.hubTail(20));
  h.shotSim(`${h.suiteId}-s4-back-household.png`);
  h.record(
    'COL-04 Back returns to household',
    backHome ? 'PASS' : 'FAIL',
    `back=${backHome}; ${h.hubTail(10)}`
  );

  // Re-open, then fire a due quest to interrupt Collection.
  h.pressSimKey('o');
  await h.sleep(700);
  const reopened = /Collection open|Opening Collection|Collection bound|Collection hotkey/i.test(
    h.hubTail(30)
  );
  h.shotSim(`${h.suiteId}-s5-collection-again.png`);

  const nowSec = Math.floor(Date.now() / 1000);
  const dueSync = await h.publishHousehold({
    configVersion: 413,
    points: 6500,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 6500,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        active_pet_id: arenaPets[0].pet_id,
        pet_companion: {
          pet_id: arenaPets[0].pet_id,
          species_id: arenaPets[0].species_id,
          adopted_at: arenaPets[0].adopted_at,
          quests_completed: arenaPets[0].quests_completed,
          special_unlocked: false,
          l1_url: arenaPets[0].l1_url,
        },
        pet_collection: arenaPets,
        quests: [
          h.makeQuest({
            quest_id: 'quest-col-due',
            quest_name: 'Due interrupt',
            points: 20,
            start_time: nowSec - 30,
            estimate_duration_minutes: 5,
            evolution: h.makeEvolution({ status: 'failed' }),
          }),
        ],
      },
    ],
  });
  await h.sleep(1800);
  const executing =
    (await h.waitForHubLog(/Quest ACTIVE|Due quest auto-wake|ShowQuestActive/i, 8000)) ||
    /Quest ACTIVE|auto-wake/i.test(h.hubTail(40));
  h.shotSim(`${h.suiteId}-s6-quest-interrupt.png`);
  h.record(
    'COL-05 Due quest interrupts Collection → Executing',
    dueSync.ack?.ok && reopened && executing ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(dueSync.ack)}; reopened=${reopened}; exec=${executing}; ${h.hubTail(14)}`
  );

  // After withdrawing active quests, Pet Arena pack must still drive Collection.
  h.pressSimKey('n');
  await h.sleep(800);
  h.pressSimKey('b');
  await h.sleep(600);
  const wipe = await h.publishHousehold({
    configVersion: 414,
    points: 6500,
    children: [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: 6500,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: h.BAND_UID,
        active_pet_id: arenaPets[1].pet_id,
        pet_companion: {
          pet_id: arenaPets[1].pet_id,
          species_id: arenaPets[1].species_id,
          adopted_at: arenaPets[1].adopted_at,
          quests_completed: arenaPets[1].quests_completed,
          special_unlocked: false,
          l1_url: arenaPets[1].l1_url,
        },
        pet_collection: arenaPets,
        quests: [],
      },
    ],
  });
  await h.sleep(1500);
  h.pressSimKey('l');
  await h.sleep(400);
  h.pressSimKey('o');
  await h.sleep(900);
  h.shotSim(`${h.suiteId}-s7-after-withdraw.png`);
  const afterOpen =
    /Collection open|Opening Collection|Collection bound|Collection hotkey/i.test(h.hubTail(40));
  const plateMatches = [...h.hubLog().matchAll(/Collection bound (\d+) plate/gi)];
  const lastPlateMatch = plateMatches.length > 0 ? plateMatches[plateMatches.length - 1] : null;
  const nAfter = lastPlateMatch ? Number(lastPlateMatch[1]) : 0;
  h.record(
    'COL-06 After quest withdraw, Collection still mirrors Pet Arena pack (3)',
    wipe.ack?.ok && afterOpen && nAfter === 3 ? 'PASS' : 'FAIL',
    `ack=${JSON.stringify(wipe.ack)}; opened=${afterOpen}; plates=${nAfter}; ${h.hubTail(16)}`
  );

  await realHttpPlateCase(h, arenaPets);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** THIMG1 (magic THI1, w/h u16le, cf=1 RGB565A8, crc32 of payload). */
function makeThimg1(w, h, seed) {
  const payload = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const v = (i * 7 + seed) & 0xffff;
    payload.writeUInt16LE(v, i * 2);
  }
  payload.fill(0xff, w * h * 2);
  const hdr = Buffer.alloc(14);
  hdr.write('THI1', 0, 'latin1');
  hdr.writeUInt16LE(w, 4);
  hdr.writeUInt16LE(h, 6);
  hdr.writeUInt8(1, 8);
  hdr.writeUInt32LE(crc32(payload), 10);
  return Buffer.concat([hdr, payload]);
}

/**
 * COL-07: plates come from the real l1_url over HTTP (sim fetches http:// for real),
 * verified against l1_sha256/l1_bytes; a bad digest stays a placeholder and retries.
 */
async function realHttpPlateCase(h, arenaPets) {
  const http = await import('node:http');
  const crypto = await import('node:crypto');
  const good = makeThimg1(64, 64, 11);
  const bad = makeThimg1(64, 64, 29);
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const body = req.url.startsWith('/good/') ? good : req.url.startsWith('/bad/') ? bad : null;
    if (!body) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length });
    res.end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const realPet = {
      pet_id: 'pet_real_http_4',
      species_id: 'cloud_kitty',
      adopted_at: 1700000300000,
      quests_completed: 1,
      source_quest_id: 'quest-real-http',
      l1_url: `${base}/good/l1.bin`,
      l1_sha256: crypto.createHash('sha256').update(good).digest('hex'),
      l1_bytes: good.length,
    };
    const badPet = {
      pet_id: 'pet_bad_sha_5',
      species_id: 'cloud_kitty',
      adopted_at: 1700000400000,
      quests_completed: 1,
      source_quest_id: 'quest-bad-sha',
      l1_url: `${base}/bad/l1.bin`,
      l1_sha256: crypto.createHash('sha256').update(good).digest('hex'),
      l1_bytes: bad.length,
    };
    h.pressSimKey('b');
    await h.sleep(500);
    const mark = h.hubLog().length;
    const sync = await h.publishHousehold({
      configVersion: 415,
      points: 6500,
      children: [
        {
          child_id: 'child-leo',
          name: 'Leo',
          current_points: 6500,
          next_reward_name: 'Mystery Reward',
          hero_type: 'dragon',
          active_hero_slug: 'dragon',
          hero_stage: 1,
          quest_band_uid: h.BAND_UID,
          active_pet_id: realPet.pet_id,
          pet_companion: {
            pet_id: realPet.pet_id,
            species_id: realPet.species_id,
            adopted_at: realPet.adopted_at,
            quests_completed: realPet.quests_completed,
            special_unlocked: false,
            l1_url: realPet.l1_url,
            l1_sha256: realPet.l1_sha256,
            l1_bytes: realPet.l1_bytes,
          },
          pet_collection: [...arenaPets, realPet, badPet],
          quests: [],
        },
      ],
    });
    const fetched = await h.waitForHubLogSince(
      /Collection plate fetched \(real HTTP\).*pet=pk[0-9a-f]+ species=cloud_kitty bytes=\d+ sha=verified/i,
      mark,
      10000
    );
    const rejected = await h.waitForHubLogSince(
      /Collection plate fetch sha_mismatch child=child-leo/i,
      mark,
      10000
    );
    h.pressSimKey('l');
    await h.sleep(400);
    const openMark = h.hubLog().length;
    h.pressSimKey('o');
    await h.sleep(900);
    await h.waitForHubLogSince(/Collection bound \d+ plate\(s\)/i, openMark, 6000);
    const openSlice = h.hubLog().slice(openMark);
    const boundMatch = /Collection bound (\d+) plate\(s\) \(pack=(\d+), pending=(\d+)\)/i.exec(
      openSlice
    );
    const bound = boundMatch ? Number(boundMatch[1]) : -1;
    const pack = boundMatch ? Number(boundMatch[2]) : -1;
    const pending = boundMatch ? Number(boundMatch[3]) : -1;
    const retried = /Pet plate retry \d+\/\d+ in \d+ ms child=child-leo/i.test(
      h.hubLog().slice(mark)
    );
    const goodHits = hits.filter((u) => u === '/good/l1.bin').length;
    const badHits = hits.filter((u) => u === '/bad/l1.bin').length;
    h.shotSim(`${h.suiteId}-s8-real-http-plates.png`);
    h.record(
      'COL-07 Collection plates fetched from real l1_url (sha verified); bad sha stays placeholder + retries',
      sync.ack?.ok &&
        fetched &&
        rejected &&
        retried &&
        goodHits >= 1 &&
        badHits >= 1 &&
        bound === 4 &&
        pack === 5 &&
        pending === 1
        ? 'PASS'
        : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; fetched=${Boolean(fetched)}; rejected=${Boolean(rejected)}; ` +
        `retried=${retried}; hits good=${goodHits} bad=${badHits}; bound=${bound} pack=${pack} ` +
        `pending=${pending}; ${h.hubTail(16)}`
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}
