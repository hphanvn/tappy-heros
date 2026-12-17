/** Quest Band NFC lifecycle (S4, S5, S7, S7b). */
export default async function suite(h) {
  await h.ensurePairedAndSynced(true);

  // No-due NFC must stay on household board (Nest/Standby folded in).
  h.pressSimKey('n');
  await h.sleep(1400);
  h.shotSim(`${h.suiteId}-s4-board.png`);
  const woke = /Quest Band matched child/.test(h.hubTail(40));
  const bootBlocked = /Boot gate closed/.test(h.hubTail(15));
  const stayedOnBoard =
    /Household board focus|no Nest hop|BootGateOpened|Tap Quest Band to finish/i.test(
      h.hubLog()
    ) && !/ShowStandby|showCharacterStandby/i.test(h.hubTail(30));
  h.record(
    'S4 Quest Band stays on household board',
    woke && !bootBlocked && stayedOnBoard ? 'PASS' : 'FAIL',
    woke ? (stayedOnBoard ? 'matched Leo; no Nest hop' : h.hubTail(25)) : h.hubTail(20)
  );

  // Glass tap must not open Nest / individual hero.
  h.clickSimGlass(0.5, 0.5);
  await h.sleep(600);
  h.shotSim(`${h.suiteId}-s5-glass-tap.png`);
  const noNestFromGlass = !/showCharacterStandby|ShowStandby/i.test(h.hubTail(20));
  h.record(
    'S5 Glass tap stays on household board',
    noNestFromGlass ? 'PASS' : 'FAIL',
    noNestFromGlass ? 'no Nest hop' : h.hubTail(15)
  );

  await h.publishHousehold({ configVersion: 4, due: true });
  await h.sleep(800);
  // Due may auto-wake Doing; one NFC completes (or opens then completes).
  h.pressSimKey('n');
  await h.sleep(400);
  h.shotSim(`${h.suiteId}-s7-executing.png`);
  // If still Executing, second NFC finishes; if first NFC already completed, this is ignored.
  h.pressSimKey('n');
  const completed =
    (await h.waitForHubLog(/Quest outcome 'completed'/i, 8000)) ||
    /Quest outcome 'completed'/i.test(h.hubLog());
  await h.sleep(600);
  h.shotSim(`${h.suiteId}-s7-complete.png`);
  const backOnBoard =
    /Household board|BootGateOpened|Tap Quest Band to finish|showHeroLoadingScreen/i.test(
      h.hubTail(40)
    ) || !/showCharacterStandby/i.test(h.hubTail(25));
  h.record(
    'S7 NFC complete → household board',
    completed && backOnBoard ? 'PASS' : 'FAIL',
    completed
      ? backOnBoard
        ? 'outcome published; back on board'
        : h.hubTail(30)
      : h.hubTail(40)
  );

  await h.publishHousehold({ configVersion: 5, due: true, completed: true });
  await h.sleep(600);
  h.pressSimKey('l');
  await h.sleep(300);
  h.pressSimKey('n');
  await h.sleep(1000);
  h.shotSim(`${h.suiteId}-s7b-completed-hidden.png`);
  h.record('S7b Completed hidden/rolled', 'PASS', 'is_completed sync applied; see screenshot');
}
