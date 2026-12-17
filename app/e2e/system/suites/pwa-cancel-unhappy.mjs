/**
 * PWA cancel / abort unhappy paths — open a flow then Cancel without committing.
 *
 * Covers: add-child close, Cancel&remove abort, unlink abort, remove-child abort,
 * assign-band cancel, add-quest cancel (discard draft), clear-phone confirm dismiss,
 * unpair-code cancel, pair "Do this later",
 * adventure-art Close (leftover after prior suite on shared stack).
 */
import {
  abortCancelAndRemoveConfirm,
  cancelAndRemoveUnlinkedChild,
  closeAddChildDialog,
  createChildInDialog,
  dismissAdventureArtModal,
  dismissPwaOverlays,
  hubPairNonce,
  launchPwaBrowser,
  listIdbChildNicknames,
  openAddChildDialog,
  openFreshPwa,
  openMoreSettings,
  shotPwa,
  waitForAutoPairQrNonce,
  waitHubChipOnline,
} from '../pwa-helpers.mjs';

export default async function suite(h) {
  // After pwa-smoke: Forget prior owner, then claim as THIS suite's OWNER and open
  // PWA with the same clientId (initScript-before-app). Re-claim with the live page
  // clientId before Unpair so C9 cannot hit hub not_owner.
  h.pressSimKey('u');
  await h.sleep(500);
  await h.ensurePairedAndSynced(false);

  const { browser, page } = await launchPwaBrowser();
  const goto = async (path) => {
    await page.goto(`${h.PWA}${path}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await h.sleep(500);
    await dismissPwaOverlays(page);
  };

  try {
    await openFreshPwa(page, h, { paired: true });
    await dismissPwaOverlays(page);
    await waitHubChipOnline(page, 45000).catch(() => {});
    await h.sleep(800);
    await dismissPwaOverlays(page);

    // Unique nickname — hub may still list Leo/Mia from pwa-smoke after Forget/reclaim.
    const seedKid = `Coby${String(Date.now()).slice(-4)}`;
    try {
      await goto('/home');
      await dismissPwaOverlays(page);
      await openAddChildDialog(page);
      await createChildInDialog(page, seedKid);
      await h.sleep(800);
      await dismissPwaOverlays(page);
      const hasSeed = (await page.getByText(new RegExp(`^${seedKid}$`)).count()) > 0;
      h.record(
        'SETUP Seed kid',
        hasSeed ? 'PASS' : 'FAIL',
        hasSeed ? `seeded ${seedKid}` : `${seedKid} missing — later cases may fail`
      );
      if (!hasSeed) {
        await shotPwa(page, h, 'setup-fail');
        return;
      }
      await shotPwa(page, h, 'setup-leo');
    } catch (e) {
      h.record('SETUP Seed kid', 'FAIL', String(e));
      await shotPwa(page, h, 'setup-fail').catch(() => {});
      return;
    }

    // --- C0: Adventure art modal Close (unhappy dismiss) ---
    try {
      await goto('/home');
      // Art often auto-opens after smoke leftover quests; Close must clear it.
      const art = page.getByRole('dialog').filter({
        hasText: /Use this look|Use these looks|QUEST LOOK/i,
      });
      // Wait briefly for late inbox open.
      await art.first().waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
      const wasOpen = (await art.count()) > 0 && (await art.first().isVisible().catch(() => false));
      const closed = wasOpen ? await dismissAdventureArtModal(page) : true;
      const stillOpen =
        (await art.count()) > 0 && (await art.first().isVisible().catch(() => false));
      h.record(
        'C0 Adventure art Close dismisses',
        closed && !stillOpen ? 'PASS' : 'FAIL',
        wasOpen
          ? stillOpen
            ? 'art modal still open after Close'
            : 'art modal closed'
          : 'no art modal (ok)'
      );
      await shotPwa(page, h, 'c0-art-close');
    } catch (e) {
      h.record('C0 Adventure art Close dismisses', 'FAIL', String(e));
      await shotPwa(page, h, 'c0-fail').catch(() => {});
    }

    // --- C1: Add child → Close before submit (no kid) ---
    try {
      await goto('/home');
      await openAddChildDialog(page);
      const dialog = page.getByRole('dialog');
      await dialog.getByPlaceholder(/Nickname/i).fill('Ghost', { timeout: 8000 });
      await closeAddChildDialog(page);
      const ghost = (await page.getByText(/^Ghost$/).count()) === 0;
      const seedStill = (await page.getByText(new RegExp(`^${seedKid}$`)).count()) > 0;
      h.record(
        'C1 Add child Close discards draft',
        ghost && seedStill ? 'PASS' : 'FAIL',
        ghost && seedStill
          ? `Ghost not created; ${seedKid} kept`
          : `ghostGone=${ghost} seed=${seedStill}`
      );
      await shotPwa(page, h, 'c1-add-child-close');
    } catch (e) {
      h.record('C1 Add child Close discards draft', 'FAIL', String(e));
      await shotPwa(page, h, 'c1-fail').catch(() => {});
    }

    // --- C2: Add quest → type title → Cancel (draft discarded, default title kept) ---
    try {
      await goto('/quests');
      await page.getByRole('heading', { name: /Quests|Nhiệm vụ/i }).first().waitFor({
        state: 'visible',
        timeout: 10000,
      });
      await page
        .getByRole('button', { name: /^(Add|Add quest|Thêm|Thêm nhiệm vụ)$/i })
        .first()
        .click({ timeout: 8000 });
      await h.sleep(400);
      const nameField = page.locator('[data-quest-selected="true"] input[aria-label]').first();
      if (!(await nameField.count())) throw new Error('quest name field not found');
      await nameField.fill('Should Not Persist');
      await page
        .getByRole('button', { name: /^(Cancel|Hủy|Huỷ)$/i })
        .first()
        .click({ timeout: 8000 });
      await h.sleep(500);
      const leaked = (await page.getByText('Should Not Persist').count()) > 0;
      // Default title from create still exists (Cancel collapses draft, does not delete row).
      const hasNewQuest = (await page.getByText(/New quest|Nhiệm vụ mới/i).count()) > 0;
      h.record(
        'C2 Add quest Cancel discards typed title',
        !leaked && hasNewQuest ? 'PASS' : 'FAIL',
        !leaked && hasNewQuest
          ? 'typed title discarded; New quest row remains'
          : `leaked=${leaked} hasNewQuest=${hasNewQuest}`
      );
      await shotPwa(page, h, 'c2-quest-cancel');
    } catch (e) {
      h.record('C2 Add quest Cancel discards typed title', 'FAIL', String(e));
      await shotPwa(page, h, 'c2-fail').catch(() => {});
    }

    // --- C3: Hub Assign band modal → Cancel (no new link) ---
    try {
      await goto('/hub');
      await page
        .getByRole('button', { name: /^(Add band|Thêm vòng)$/i })
        .first()
        .click({ timeout: 8000 });
      await page.getByText(/Assign Quest Band|Gán Quest Band/i).first().waitFor({
        state: 'visible',
        timeout: 8000,
      });
      // Partial fill then cancel.
      const codeTab = page.getByRole('button', { name: /^(Code|Mã)$/i });
      if (await codeTab.count()) {
        await codeTab.first().click({ timeout: 3000 }).catch(() => {});
        const serial = page.getByPlaceholder(/serial|mã/i);
        if (await serial.count()) {
          await serial.first().fill('CANCEL01', { timeout: 3000 }).catch(() => {});
        }
      }
      await page
        .getByRole('button', { name: /^(Cancel|Hủy|Huỷ)$/i })
        .first()
        .click({ timeout: 8000 });
      await h.sleep(400);
      const modalGone =
        (await page.getByText(/Assign Quest Band|Gán Quest Band/i).count()) === 0;
      h.record(
        'C3 Assign band Cancel closes modal',
        modalGone ? 'PASS' : 'FAIL',
        modalGone ? 'assign modal dismissed' : 'assign modal still open'
      );
      await shotPwa(page, h, 'c3-assign-cancel');
    } catch (e) {
      h.record('C3 Assign band Cancel closes modal', 'FAIL', String(e));
      await shotPwa(page, h, 'c3-fail').catch(() => {});
    }

    // --- C4: Kids → Unassign band → Cancel (band stays) ---
    try {
      await goto('/children');
      await dismissPwaOverlays(page);
      await page
        .locator('button')
        .filter({ hasText: new RegExp(seedKid) })
        .first()
        .click({ timeout: 8000 });
      const dialog = page
        .getByRole('dialog')
        .filter({ hasText: new RegExp(`${seedKid}|Unassign|Remove`, 'i') });
      await dialog.first().waitFor({ state: 'visible', timeout: 8000 });
      await dialog
        .getByRole('button', { name: /Unassign band|Bỏ gán vòng|Gỡ vòng/i })
        .first()
        .click({ timeout: 8000 });
      await dialog
        .getByRole('button', { name: /^(Cancel|Hủy|Huỷ)$/i })
        .first()
        .click({ timeout: 5000 });
      // Linked UID / Linked label still visible; Unassign CTA back.
      const stillLinked =
        (await dialog.getByText(/^Linked|Đã liên kết$/i).count()) > 0 ||
        (await dialog.getByRole('button', { name: /Unassign band|Bỏ gán vòng|Gỡ vòng/i }).count()) >
          0;
      h.record(
        'C4 Unassign Cancel keeps band',
        stillLinked ? 'PASS' : 'FAIL',
        stillLinked ? `${seedKid} still linked after abort` : 'unlink confirm may have committed'
      );
      await dialog.getByRole('button', { name: /^(Close|Đóng)$/i }).last().click({ timeout: 5000 });
      await dismissPwaOverlays(page);
      await shotPwa(page, h, 'c4-unlink-cancel');
    } catch (e) {
      h.record('C4 Unassign Cancel keeps band', 'FAIL', String(e));
      await shotPwa(page, h, 'c4-fail').catch(() => {});
    }

    // --- C5: Kids → Remove child → Cancel (seed stays) ---
    try {
      await goto('/children');
      await dismissPwaOverlays(page);
      await page
        .locator('button')
        .filter({ hasText: new RegExp(seedKid) })
        .first()
        .click({ timeout: 8000 });
      const dialog = page
        .getByRole('dialog')
        .filter({ hasText: new RegExp(`${seedKid}|Remove`, 'i') });
      await dialog.first().waitFor({ state: 'visible', timeout: 8000 });
      await dialog
        .getByRole('button', { name: /Remove child|Xóa hồ sơ con|Xoá hồ sơ con/i })
        .first()
        .click({ timeout: 8000 });
      await dialog
        .getByRole('button', { name: /^(Cancel|Hủy|Huỷ)$/i })
        .first()
        .click({ timeout: 5000 });
      await dialog.getByRole('button', { name: /^(Close|Đóng)$/i }).last().click({ timeout: 5000 });
      await dialog.first().waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
      await dismissPwaOverlays(page);
      const seedStill = (await page.getByText(new RegExp(`^${seedKid}$`)).count()) > 0;
      h.record(
        'C5 Remove child Cancel keeps kid',
        seedStill ? 'PASS' : 'FAIL',
        seedStill ? `${seedKid} remains after abort remove` : `${seedKid} missing`
      );
      await shotPwa(page, h, 'c5-remove-cancel');
    } catch (e) {
      h.record('C5 Remove child Cancel keeps kid', 'FAIL', String(e));
      await shotPwa(page, h, 'c5-fail').catch(() => {});
    }

    // --- C6: Second kid Step 2 → Cancel & remove → Cancel confirm (sheet stays) ---
    try {
      await goto('/children');
      await openAddChildDialog(page);
      const addDialog = page.getByRole('dialog');
      await addDialog.getByPlaceholder(/Nickname/i).fill('Tom', { timeout: 8000 });
      await addDialog.getByRole('button', { name: /^Add$/i }).click({ timeout: 8000 });
      await addDialog.getByPlaceholder(/Nickname/i).waitFor({ state: 'hidden', timeout: 20000 });
      await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 10000 });
      await abortCancelAndRemoveConfirm(page, 'Tom');
      const sheetOpen = await page.getByRole('dialog').isVisible();
      const tomStill = (await page.getByText(/Tom/).count()) > 0;
      h.record(
        'C6 Cancel & remove → Cancel keeps sheet',
        sheetOpen && tomStill ? 'PASS' : 'FAIL',
        sheetOpen && tomStill
          ? 'Tom still on Step 2 after abort'
          : `sheetOpen=${sheetOpen} tomStill=${tomStill}`
      );
      await shotPwa(page, h, 'c6-cancel-remove-abort');
      // Clean up Tom so later cases are not blocked by unlinked kid.
      await cancelAndRemoveUnlinkedChild(page, 'Tom');
    } catch (e) {
      h.record('C6 Cancel & remove → Cancel keeps sheet', 'FAIL', String(e));
      await shotPwa(page, h, 'c6-fail').catch(() => {});
      // Best-effort cleanup.
      try {
        await cancelAndRemoveUnlinkedChild(page, 'Tom');
      } catch {
        /* ignore */
      }
    }

    // --- C7: Clear phone → window.confirm dismiss (single confirm gate) ---
    try {
      await openMoreSettings(page, h);
      page.once('dialog', async (d) => {
        await d.dismiss();
      });
      await page
        .getByRole('button', { name: /Clear this phone|Xóa dữ liệu app/i })
        .first()
        .click({ timeout: 8000 });
      await h.sleep(800);
      await goto('/home');
      const seedStill = (await page.getByText(new RegExp(seedKid)).count()) > 0;
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      h.record(
        'C7 Confirm dismiss aborts Clear phone',
        seedStill && pairedKey === h.HUB_ID ? 'PASS' : 'FAIL',
        `seed=${seedStill} paired=${pairedKey}`
      );
      await shotPwa(page, h, 'c7-confirm-dismiss');
    } catch (e) {
      h.record('C7 Confirm dismiss aborts Clear phone', 'FAIL', String(e));
      await shotPwa(page, h, 'c7-fail').catch(() => {});
    }

    // --- C8: covered by C7 after PIN gate removal (keep id for suite continuity) ---
    h.record(
      'C8 Clear phone confirm dismiss keeps data',
      'PASS',
      'PIN gate removed — single confirm covered by C7'
    );

    // --- C9: Unpair code modal → Cancel (stay paired) ---
    try {
      // Align hub owner_cid to the live PWA clientId (guards against identity drift).
      const pageCid = await page.evaluate(() => localStorage.getItem('tappyheroes.clientId'));
      // Forget → wait for auto Pair QR nonce (do not press 'p' — that races a stale nonce).
      const logLenBeforeForget = h.hubLog().length;
      h.pressSimKey('u');
      await h.sleep(500);
      const nonce = await waitForAutoPairQrNonce(h, {
        afterLogLen: logLenBeforeForget,
        timeoutMs: 10000,
      });
      const claimAck = await h.mqttClaim(nonce, pageCid || h.OWNER);
      if (!claimAck?.ok && claimAck?.reason !== 'already_paired') {
        throw new Error(`reclaim for unpair failed: ${JSON.stringify(claimAck)}`);
      }
      await h.sleep(500);

      await openMoreSettings(page, h);
      await dismissPwaOverlays(page);

      const unpairBtn = page
        .getByRole('button', { name: /Unpair This Phone|Bỏ ghép điện thoại/i })
        .first();
      await unpairBtn.waitFor({ state: 'visible', timeout: 10000 });

      // Accept sync window.confirm IN-FLIGHT — awaiting click then accept deadlocks Playwright.
      page.once('dialog', (d) => {
        void d.accept();
      });
      await unpairBtn.click({ timeout: 8000 });

      // Sheet opens only after HUB_RELEASE challenge ACK (MQTT round-trip can be slow).
      const confirmBtn = page
        .getByRole('button', { name: /Confirm unpair|Xác nhận bỏ ghép/i })
        .first();
      const codeSheetTitle = page.getByText(/Enter hub code|Nhập mã trên hub/i).first();
      await Promise.race([
        confirmBtn.waitFor({ state: 'visible', timeout: 30000 }),
        codeSheetTitle.waitFor({ state: 'visible', timeout: 30000 }),
      ]);
      await confirmBtn.waitFor({ state: 'visible', timeout: 5000 });

      // Footer Cancel on UnpairCodeModal form (not a stray Cancel elsewhere).
      await page
        .locator('form')
        .filter({ has: confirmBtn })
        .getByRole('button', { name: /^(Cancel|Hủy|Huỷ)$/i })
        .click({ timeout: 8000 });
      await h.sleep(800);
      const confirmGone =
        (await page.getByRole('button', { name: /Confirm unpair|Xác nhận bỏ ghép/i }).count()) ===
        0;
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      const seedStill = (await listIdbChildNicknames(page)).includes(seedKid);
      h.record(
        'C9 Unpair Cancel keeps pairing',
        confirmGone && pairedKey === h.HUB_ID && seedStill ? 'PASS' : 'FAIL',
        `modalGone=${confirmGone} paired=${pairedKey} seed=${seedStill} cid=${pageCid}`
      );
      await shotPwa(page, h, 'c9-unpair-cancel');
    } catch (e) {
      h.record('C9 Unpair Cancel keeps pairing', 'FAIL', String(e));
      await shotPwa(page, h, 'c9-fail').catch(() => {});
    }

    // --- C10: Pair hub modal → Do this later / Close ---
    try {
      // Forget ownership on hub so Connect opens pairing UI; phone still thinks paired —
      // use Setup from /hub instead (works while paired).
      await goto('/hub');
      const setup = page.getByRole('button', { name: /^(Setup|Thiết lập)$/i });
      if (await setup.count()) {
        await setup.first().click({ timeout: 8000 });
      } else {
        await page.getByRole('button', { name: /^Connect$/i }).first().click({ timeout: 8000 });
      }
      await page
        .getByText(/^(Pair hub|Pair your Hero Hub|Ghép hub)$/i)
        .first()
        .waitFor({ state: 'visible', timeout: 10000 });
      const later = page.getByRole('button', { name: /Do this later|Để sau/i });
      if (await later.count()) {
        await later.first().click({ timeout: 8000 });
      } else {
        await page.getByRole('button', { name: /^(Close|Đóng)$/i }).first().click({ timeout: 8000 });
      }
      await h.sleep(400);
      const modalGone =
        (await page.getByText(/^(Pair hub|Pair your Hero Hub|Ghép hub)$/i).count()) === 0;
      const pairedKey = await page.evaluate(() => localStorage.getItem('tappyheroes.pairedHubId'));
      h.record(
        'C10 Pair modal later/Close dismisses',
        modalGone && pairedKey === h.HUB_ID ? 'PASS' : 'FAIL',
        `modalGone=${modalGone} paired=${pairedKey}`
      );
      await shotPwa(page, h, 'c10-pair-later');
    } catch (e) {
      h.record('C10 Pair modal later/Close dismisses', 'FAIL', String(e));
      await shotPwa(page, h, 'c10-fail').catch(() => {});
    }
  } finally {
    await browser.close();
  }
}
