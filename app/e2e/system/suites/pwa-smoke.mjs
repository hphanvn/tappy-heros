/** Companion PWA smoke (S11, S12). Requires SYSTEM_E2E_WITH_PWA=1 / Vite up. */
import {
  cancelAndRemoveUnlinkedChild,
  createChildInDialog,
  dismissInstallOnly,
  launchPwaBrowser,
  openAddChildDialog,
  openFreshPwa,
  shotPwa,
  waitHubChip,
  watchPwaHouseholdSync,
} from '../pwa-helpers.mjs';

export default async function suite(h) {
  // Hub claim via harness (full UI pair is `pwa-onboard-pair`).
  await h.ensurePairedAndSynced(false);

  const { browser, page } = await launchPwaBrowser();
  try {
    await openFreshPwa(page, h, { paired: true });
    await dismissInstallOnly(page);
    await shotPwa(page, h, 's11-home');

    try {
      // Prefer Online for ACK path; offline local-save still OK for smoke visibility.
      await waitHubChip(page, /Online|Connecting|Offline/i, 15000).catch(() => {});

      // Hub HOUSEHOLD_STATE_SYNC is deferred until Quest Band link (create is local-only).
      const syncWatch = watchPwaHouseholdSync(h, {
        clientId: h.OWNER,
        childName: 'Leo',
        timeoutMs: 45000,
      });
      await syncWatch.ready;

      await openAddChildDialog(page);
      await createChildInDialog(page, 'Leo');
      await h.sleep(1000);
      await shotPwa(page, h, 's11-child');

      const hasLeo = (await page.getByText('Leo').count()) > 0;
      const syncMsg = await syncWatch.result;
      if (!hasLeo) {
        h.record('S11 PWA Add child', 'FAIL', 'Leo missing after create');
      } else if (syncMsg) {
        h.record(
          'S11 PWA Add child',
          'PASS',
          'Leo visible + HOUSEHOLD_STATE_SYNC (on band link)'
        );
      } else {
        // Offline / Connecting may skip wire sync — UI success still counts for smoke.
        h.record('S11 PWA Add child', 'PASS', 'Leo visible (no sync observed — hub may be offline)');
      }
    } catch (e) {
      h.record('S11 PWA Add child', 'FAIL', String(e));
      await shotPwa(page, h, 's11-fail').catch(() => {});
    }

    // Second-kid unhappy path: Step 2/2 listen can stall — Cancel & remove must dismiss.
    try {
      await page.goto(`${h.PWA}/children`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(500);
      await dismissInstallOnly(page);
      await openAddChildDialog(page);
      // Skip full createChildInDialog band link — leave Tom on Step 2/2.
      const addDialog = page.getByRole('dialog');
      await addDialog.getByPlaceholder(/Nickname/i).fill('Tom', { timeout: 8000 });
      await addDialog.getByRole('button', { name: /^Add$/i }).click({ timeout: 8000 });
      await addDialog
        .getByPlaceholder(/Nickname/i)
        .waitFor({ state: 'hidden', timeout: 20000 });
      await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 10000 });
      await shotPwa(page, h, 's11b-second-kid-listen');
      await cancelAndRemoveUnlinkedChild(page, 'Tom');
      await shotPwa(page, h, 's11b-second-kid-removed');
      const tomGone = (await page.getByText(/^Tom$/).count()) === 0;
      const leoStill = (await page.getByText(/Leo/).count()) > 0;
      h.record(
        'S11b Cancel & remove unlinked second kid',
        tomGone && leoStill ? 'PASS' : 'FAIL',
        tomGone && leoStill
          ? 'Tom removed without PIN; Leo kept'
          : `tomGone=${tomGone} leoStill=${leoStill}`
      );
    } catch (e) {
      h.record('S11b Cancel & remove unlinked second kid', 'FAIL', String(e));
      await shotPwa(page, h, 's11b-fail').catch(() => {});
    }

    // Second-kid happy path: unique simulate UID must link (not stuck on Leo’s band).
    try {
      await page.goto(`${h.PWA}/children`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(500);
      await dismissInstallOnly(page);
      await openAddChildDialog(page);
      await createChildInDialog(page, 'Mia');
      await h.sleep(500);
      await shotPwa(page, h, 's11c-second-kid-linked');
      const hasMia = (await page.getByText(/Mia/).count()) > 0;
      const listenStuck =
        (await page.getByText(/Listening for NFC|Đang chờ chạm NFC/i).count()) > 0;
      h.record(
        'S11c Second kid band link',
        hasMia && !listenStuck ? 'PASS' : 'FAIL',
        hasMia && !listenStuck
          ? 'Mia linked with distinct simulate UID'
          : `hasMia=${hasMia} listenStuck=${listenStuck}`
      );
    } catch (e) {
      h.record('S11c Second kid band link', 'FAIL', String(e));
      await shotPwa(page, h, 's11c-fail').catch(() => {});
    }

    try {
      // Unlinked kids force Navigate → /children; band must already be linked (createChild helper).
      await page.goto(`${h.PWA}/quests`, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await h.sleep(1000);
      await dismissInstallOnly(page);
      await page.getByRole('heading', { name: /Quests|Nhiệm vụ/i }).first().waitFor({
        state: 'visible',
        timeout: 10000,
      });

      // Header CTA is common.add ("Add"); empty-state CTA is quests.addQuest ("Add quest").
      await page
        .getByRole('button', { name: /^(Add|Add quest|Thêm|Thêm nhiệm vụ)$/i })
        .first()
        .click({ timeout: 8000 });
      await h.sleep(400);
      // Title field is <input aria-label="Quest name"> inside the open card (no wrapping <label>).
      const nameField = page.locator('[data-quest-selected="true"] input[aria-label]').first();
      if (await nameField.count()) {
        await nameField.fill('Brush teeth');
        await nameField.press('Enter');
      } else {
        const inp = page.locator('input[value="New quest"]');
        if (!(await inp.count())) throw new Error('quest name field not found');
        await inp.fill('Brush teeth');
        await inp.press('Enter');
      }
      await h.sleep(1500);
      await shotPwa(page, h, 's12-quests');

      const hasBrush = (await page.getByText('Brush teeth').count()) > 0;
      h.record(
        'S12 PWA Add quest',
        hasBrush ? 'PASS' : 'FAIL',
        hasBrush ? 'Brush teeth visible' : 'quest title missing after edit'
      );
    } catch (e) {
      h.record('S12 PWA Add quest', 'FAIL', String(e));
      await shotPwa(page, h, 's12-fail').catch(() => {});
    }
  } finally {
    await browser.close();
  }
}
