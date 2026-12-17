/**
 * Real UI onboard: empty home → Connect → pair → Online → Add child → reload.
 * Cases: WA-INST-01/05-ish, WA-PAIR-01/03/04/08, WA-CHILD-01, WA-EDGE-02
 */
import {
  createChildInDialog,
  dismissInstallOnly,
  hubPairNonce,
  launchPwaBrowser,
  openFreshPwa,
  pairViaManualForm,
  shotPwa,
  waitHubChipOnline,
  watchPwaHouseholdSync,
} from '../pwa-helpers.mjs';

export default async function suite(h) {
  // Do NOT harness-claim — this suite owns the pair path via the PWA.
  const { browser, page } = await launchPwaBrowser();
  try {
    await openFreshPwa(page, h, { paired: false });
    await dismissInstallOnly(page);
    // Wait for empty-home checklist — MQTT companion hydrate used to race past Welcome.
    await page.getByRole('button', { name: /^Connect$/i }).first().waitFor({
      state: 'visible',
      timeout: 15000,
    });
    await shotPwa(page, h, 'empty-home');

    // WA-INST-01 — empty home shows Welcome checklist + Connect (older builds: "Let's go").
    try {
      const welcome =
        (await page.getByText(/^Welcome$/i).count()) > 0 ||
        (await page.getByText(/Let'?s go/i).count()) > 0;
      const hasConnect = (await page.getByRole('button', { name: /^Connect$/i }).count()) > 0;
      h.record(
        'WA-INST-01 Empty home composition',
        welcome && hasConnect ? 'PASS' : 'FAIL',
        welcome && hasConnect
          ? 'Welcome + Connect'
          : `welcome=${welcome} connect=${hasConnect}`
      );
    } catch (e) {
      h.record('WA-INST-01 Empty home composition', 'FAIL', String(e));
    }

    const nonce = await hubPairNonce(h);

    // WA-PAIR-01 + WA-PAIR-03 — Connect → manual Hub ID + code
    try {
      await pairViaManualForm(page, h, nonce);
      await shotPwa(page, h, 'paired-success');
      h.record('WA-PAIR-01/03 Connect + manual pair', 'PASS', 'This phone is paired');
    } catch (e) {
      h.record('WA-PAIR-01/03 Connect + manual pair', 'FAIL', String(e));
      await shotPwa(page, h, 'pair-fail').catch(() => {});
      return;
    }

    // WA-PAIR-04 — Add a child from success sheet
    try {
      const syncWatch = watchPwaHouseholdSync(h, {
        clientId: h.OWNER,
        childName: 'Leo',
        timeoutMs: 25000,
      });
      await syncWatch.ready;

      await page.getByRole('button', { name: /^Add a child$/i }).click({ timeout: 8000 });
      await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 8000 });
      await createChildInDialog(page, 'Leo');
      await h.sleep(1200);
      await shotPwa(page, h, 'leo-added');

      const hasLeo = (await page.getByText('Leo').count()) > 0;
      const syncMsg = await syncWatch.result;
      h.record(
        'WA-PAIR-04/WA-CHILD-01 Add child after pair',
        hasLeo ? 'PASS' : 'FAIL',
        hasLeo
          ? syncMsg
            ? 'Leo visible + HOUSEHOLD_STATE_SYNC'
            : 'Leo visible (sync not observed)'
          : 'Leo missing'
      );
    } catch (e) {
      h.record('WA-PAIR-04/WA-CHILD-01 Add child after pair', 'FAIL', String(e));
      await shotPwa(page, h, 'add-child-fail').catch(() => {});
    }

    // WA-PAIR-08 — hub chip online (label is "Hub", not the word "Online")
    try {
      await waitHubChipOnline(page, 45000);
      h.record('WA-PAIR-08 Hub chip Online', 'PASS', 'Online');
    } catch (e) {
      // Chip may still be Connecting if telemetry is slow — soft detail but FAIL for P0.
      const chip = await page
        .locator('header')
        .getByText(/Hub|Connecting|Offline/i)
        .first()
        .textContent()
        .catch(() => '?');
      h.record('WA-PAIR-08 Hub chip Online', 'FAIL', `chip=${chip} ${e}`);
      await shotPwa(page, h, 'chip-fail').catch(() => {});
    }

    // WA-EDGE-02 — reload stays paired
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(1500);
      await dismissInstallOnly(page);
      const stillLeo = (await page.getByText('Leo').count()) > 0;
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      const ok = stillLeo && pairedKey === h.HUB_ID;
      await shotPwa(page, h, 'after-reload');
      h.record(
        'WA-EDGE-02 Reload stays paired',
        ok ? 'PASS' : 'FAIL',
        ok ? 'Leo + pairedHubId' : `leo=${stillLeo} paired=${pairedKey}`
      );
    } catch (e) {
      h.record('WA-EDGE-02 Reload stays paired', 'FAIL', String(e));
    }

    // WA-INST-05 — deep-link /setup?hub_id=&nonce= on a second phone (distinct clientId).
    // Hub is already owned → expect already_paired / error copy, or success if hub re-opened pair.
    try {
      const ctx2 = await page.context().browser().newContext({ viewport: { width: 1280, height: 800 } });
      const page2 = await ctx2.newPage();
      try {
        await page2.goto(h.PWA, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page2.evaluate((hubId) => {
          localStorage.clear();
          localStorage.setItem('tappyheroes.clientId', `other_${Date.now().toString(16)}`);
          localStorage.setItem('tappyheroes.hubId', hubId);
        }, h.HUB_ID);
        const nonce2 = await hubPairNonce(h);
        const url = `${h.PWA}/setup?hub_id=${encodeURIComponent(h.HUB_ID)}&nonce=${encodeURIComponent(nonce2)}`;
        await page2.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page2
          .getByText(
            /Pair hub|Pair your Hero Hub|Ghép hub|This phone is paired|Could not pair|Looking for your hub|Pairing with|already/i
          )
          .first()
          .waitFor({ state: 'visible', timeout: 20000 });
        // Auto-claim soft-retries for up to ~2 min; reclaim / already_paired usually finishes faster.
        const deadline = Date.now() + 45000;
        let pairedOk = false;
        let busy = false;
        while (Date.now() < deadline && !pairedOk && !busy) {
          pairedOk = (await page2.getByText(/This phone is paired|Điện thoại này đã được ghép/i).count()) > 0;
          busy =
            (await page2
              .getByText(/already paired|Factory Reset|reclaim|Could not pair|busy|Chưa ghép được/i)
              .count()) > 0;
          if (pairedOk || busy) break;
          await h.sleep(1000);
        }
        h.record(
          'WA-INST-05 Deep link pair attempt',
          pairedOk || busy ? 'PASS' : 'FAIL',
          pairedOk
            ? 'paired via deep link'
            : busy
              ? 'already_paired / error surfaced'
              : 'no success or error UI'
        );
        await page2.screenshot({
          path: `${h.ART}/${h.suiteId}-deep-link.png`,
          fullPage: true,
        });
      } finally {
        await ctx2.close();
      }
    } catch (e) {
      h.record('WA-INST-05 Deep link pair attempt', 'FAIL', String(e));
    }
  } finally {
    await browser.close();
  }
}
