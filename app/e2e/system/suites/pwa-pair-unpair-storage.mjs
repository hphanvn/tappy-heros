/**
 * PWA UI: pair → persist storage → clear phone data → reclaim → unpair wipe.
 * Cases: WA-EDGE-02 storage, WA-MORE-04 unpair, clear-phone-data, reclaim.
 */
import {
  clearPhoneDataViaUi,
  createChildInDialog,
  dismissInstallOnly,
  hubPairNonce,
  launchPwaBrowser,
  listIdbChildNicknames,
  openFreshPwa,
  pairViaManualForm,
  shotPwa,
  unpairViaUi,
  waitForAutoPairQrNonce,
  waitHubChipOnline,
} from '../pwa-helpers.mjs';

export default async function suite(h) {
  // Fresh hub ownership for this suite (Forget any prior owner).
  h.pressSimKey('u');
  await h.sleep(500);

  const { browser, page } = await launchPwaBrowser();
  try {
    await openFreshPwa(page, h, { paired: false });
    await dismissInstallOnly(page);

    // --- Pair + Add child ---
    try {
      const nonce = await hubPairNonce(h);
      await pairViaManualForm(page, h, nonce);
      await page.getByRole('button', { name: /^Add a child$/i }).click({ timeout: 8000 });
      await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 8000 });
      await createChildInDialog(page, 'Leo');
      await h.sleep(1200);
      await waitHubChipOnline(page, 45000).catch(() => {});
      const hasLeo = (await page.getByText('Leo').count()) > 0;
      h.record(
        'WA-PAIR Storage: pair + Add Leo',
        hasLeo ? 'PASS' : 'FAIL',
        hasLeo ? 'Leo visible' : 'Leo missing'
      );
      await shotPwa(page, h, 'paired-leo');
      if (!hasLeo) return;
    } catch (e) {
      h.record('WA-PAIR Storage: pair + Add Leo', 'FAIL', String(e));
      await shotPwa(page, h, 'pair-fail').catch(() => {});
      return;
    }

    // --- IndexedDB + reload persistence ---
    try {
      const before = await listIdbChildNicknames(page);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(1500);
      await dismissInstallOnly(page);
      const after = await listIdbChildNicknames(page);
      const stillLeo = (await page.getByText('Leo').count()) > 0;
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      const ok =
        before.includes('Leo') && after.includes('Leo') && stillLeo && pairedKey === h.HUB_ID;
      h.record(
        'WA-EDGE-02 Storage survives reload',
        ok ? 'PASS' : 'FAIL',
        `idbBefore=${before.join(',')} idbAfter=${after.join(',')} leo=${stillLeo} paired=${pairedKey}`
      );
      await shotPwa(page, h, 'after-reload');
    } catch (e) {
      h.record('WA-EDGE-02 Storage survives reload', 'FAIL', String(e));
    }

    // --- Clear this phone’s app data (Safari cache does not do this) + hub empty force-sync ---
    try {
      await clearPhoneDataViaUi(page, h);
      const nicknames = await listIdbChildNicknames(page);
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      const leoUi = (await page.getByText('Leo').count()) > 0;
      const cleared = !nicknames.includes('Leo') && !pairedKey && !leoUi;
      h.record(
        'WA-MORE Clear phone data wipes IDB',
        cleared ? 'PASS' : 'FAIL',
        `idb=${nicknames.join(',') || '∅'} paired=${pairedKey} leoUi=${leoUi}`
      );
      // Hub must apply empty roster (force sync), not keep Leo on glass.
      const hubEmpty = /HOUSEHOLD_STATE_SYNC applied: 0 child/i.test(h.hubLog());
      h.record(
        'WA-MORE Clear phone data clears hub roster',
        hubEmpty ? 'PASS' : 'FAIL',
        hubEmpty ? 'hub applied 0 children' : 'missing empty HOUSEHOLD_STATE_SYNC apply log'
      );
      await shotPwa(page, h, 'after-clear');
    } catch (e) {
      h.record('WA-MORE Clear phone data wipes IDB', 'FAIL', String(e));
      await shotPwa(page, h, 'clear-fail').catch(() => {});
    }

    // --- Reclaim via Pair QR (hub still owned until reclaim / Forget) ---
    try {
      // Restore stable clientId after wipe.
      await page.evaluate(
        ({ owner, hubId }) => {
          localStorage.setItem('tappyheroes.clientId', owner);
          localStorage.setItem('tappyheroes.hubId', hubId);
        },
        { owner: h.OWNER, hubId: h.HUB_ID }
      );
      await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(800);
      await dismissInstallOnly(page);
      const nonce = await hubPairNonce(h);
      await pairViaManualForm(page, h, nonce);
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      h.record(
        'WA-PAIR Reclaim after clear',
        pairedKey === h.HUB_ID ? 'PASS' : 'FAIL',
        `paired=${pairedKey}`
      );
      await shotPwa(page, h, 'reclaimed');
    } catch (e) {
      h.record('WA-PAIR Reclaim after clear', 'FAIL', String(e));
      await shotPwa(page, h, 'reclaim-fail').catch(() => {});
      return;
    }

    // Seed a child again so unpair wipe has something to clear.
    try {
      await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(600);
      await dismissInstallOnly(page);
      const addBtn = page.getByRole('button', { name: /^(Add child|Add)$/i }).first();
      if (await addBtn.isEnabled().catch(() => false)) {
        await addBtn.click({ timeout: 8000 });
        await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 8000 });
        await createChildInDialog(page, 'Mia');
        await h.sleep(1000);
      }
    } catch {
      /* optional — unpair wipe still valid without child */
    }

    // --- Unpair with glass code ---
    let logLenBeforeUnpair = 0;
    try {
      logLenBeforeUnpair = h.hubLog().length;
      await unpairViaUi(page, h);
      const nicknames = await listIdbChildNicknames(page);
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      const wiped = !pairedKey && nicknames.length === 0;
      h.record(
        'WA-MORE-04 Unpair wipes local storage',
        wiped ? 'PASS' : 'FAIL',
        `idb=${nicknames.join(',') || '∅'} paired=${pairedKey}`
      );
      await shotPwa(page, h, 'after-unpair');
    } catch (e) {
      h.record('WA-MORE-04 Unpair wipes local storage', 'FAIL', String(e));
      await shotPwa(page, h, 'unpair-fail').catch(() => {});
    }

    // --- Hub auto-shows Pair QR after PWA unpair (no manual sim 'p') ---
    try {
      await page.evaluate(
        ({ owner, hubId }) => {
          localStorage.clear();
          localStorage.setItem('tappyheroes.clientId', owner);
          localStorage.setItem('tappyheroes.hubId', hubId);
        },
        { owner: h.OWNER, hubId: h.HUB_ID }
      );
      await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(800);
      await dismissInstallOnly(page);
      const nonce = await waitForAutoPairQrNonce(h, { afterLogLen: logLenBeforeUnpair });
      h.record('WA-PAIR Auto Pair QR after unpair', 'PASS', `nonce=${nonce}`);
      await pairViaManualForm(page, h, nonce);
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      h.record(
        'WA-PAIR Pair again after unpair',
        pairedKey === h.HUB_ID ? 'PASS' : 'FAIL',
        `paired=${pairedKey}`
      );
    } catch (e) {
      h.record('WA-PAIR Auto Pair QR after unpair', 'FAIL', String(e));
      h.record('WA-PAIR Pair again after unpair', 'FAIL', String(e));
    }
  } finally {
    await browser.close();
  }
}
