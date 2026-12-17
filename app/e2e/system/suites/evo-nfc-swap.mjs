/**
 * Evolution NFC path on hub sim (E3 + E2b synthetic prefetch).
 * Prefetch → L1 ready → band NFC → complete → EVOLUTION_PLAYING (Geared).
 */
export default async function suite(h) {
  await h.ensurePairedAndSynced(true);
  const questId = 'quest-evo-nfc';

  // Due quest + ready evolution → synthetic prefetch on sim
  {
    const sync = await h.publishHousehold({
      configVersion: 230,
      due: true,
      leoQuests: [
        h.makeQuest({
          quest_id: questId,
          quest_name: 'Adventure tidy',
          points: 20,
          start_time: Math.floor(Date.now() / 1000) - 60,
          evolution: h.makeEvolution({
            status: 'ready',
            congrats_line: 'Knight ready!',
            assets: {
              l1: {
                url: `https://cdn.kiddoji.com/evo/hh-1/child-leo/${questId}/v1/l1.bin`,
                sha256: 'a'.repeat(64),
                bytes: 20000,
              },
              geared: {
                url: `https://cdn.kiddoji.com/evo/hh-1/child-leo/${questId}/v1/geared.bin`,
                sha256: 'b'.repeat(64),
                bytes: 20000,
              },
              congrats_wav: {
                url: `https://cdn.kiddoji.com/evo/hh-1/child-leo/${questId}/v1/congrats.wav`,
                sha256: 'c'.repeat(64),
                bytes: 32000,
                sample_rate: 16000,
                channels: 1,
              },
            },
          }),
        }),
      ],
    });
    await h.sleep(800);
    const l1 =
      (await h.waitForHubLog(/QUEST_L1_READY/i, 8000)) ||
      /QUEST_L1_READY/i.test(h.hubTail(80));
    h.record(
      'EV-N-01 Prefetch → QUEST_L1_READY',
      sync.ack?.ok && l1 ? 'PASS' : 'FAIL',
      `ack=${JSON.stringify(sync.ack)}; ${h.hubTail(10)}`
    );
  }

  // Band wake → Executing (due quest)
  h.pressSimKey('n');
  await h.sleep(1400);

  // NFC complete
  h.pressSimKey('n');
  const playing = await h.waitForHubLog(/EVOLUTION_PLAYING/i, 8000);
  // Require the play log (url=…), not the "missing url" silent path.
  const congratsWav =
    (await h.waitForHubLog(/EVOLUTION_CONGRATS_WAV url=/i, 8000)) ||
    /EVOLUTION_CONGRATS_WAV url=/i.test(h.hubTail(80));
  const missingWav = /EVOLUTION_CONGRATS_WAV missing url/i.test(h.hubTail(80));
  const completed = await h.waitForHubLog(/Quest outcome 'completed'/i, 8000);
  await h.sleep(400);
  h.shotSim(`${h.suiteId}-after-evolution-play.png`);
  h.record(
    'EV-N-02 NFC complete → EVOLUTION_PLAYING + congrats WAV + outcome',
    playing && congratsWav && !missingWav && completed ? 'PASS' : 'FAIL',
    `playing=${playing}; congratsWav=${congratsWav}; missingWav=${missingWav}; completed=${completed}; ${h.hubTail(16)}`
  );

  // Spam NFC — must not start a second EVOLUTION_PLAYING or second completed outcome.
  const logMark = h.hubLog().length;
  h.pressSimKey('n');
  await h.sleep(900);
  const delta = h.hubLog().slice(logMark);
  const noSecondPlay = !/EVOLUTION_PLAYING/i.test(delta);
  const noSecondOutcome = !/Quest outcome 'completed'/i.test(delta);
  h.record(
    'EV-N-03 Spam NFC ignored (no second play/outcome)',
    noSecondPlay && noSecondOutcome ? 'PASS' : 'FAIL',
    `noSecondPlay=${noSecondPlay}; noSecondOutcome=${noSecondOutcome}; deltaTail=${delta.slice(-400)}`
  );
}
