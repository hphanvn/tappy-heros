/**
 * Two-parent live PWA sync, single-writer edit lock, 3rd-parent block, Hub badge & removal.
 * Assumes local DO HTTP/WS mock is running on 127.0.0.1:8788 (started by start-stack.sh).
 */
import {
  createChildInDialog,
  dismissInstallOnly,
  hubPairNonce,
  launchPwaBrowser,
  openFreshPwa,
  openMoreSettings,
  pairViaManualForm,
  shotPwa,
  waitHubChipOnline,
} from '../pwa-helpers.mjs';

export default async function suite(h) {
  // Reset local DO state before starting
  const doResetUrl = `${process.env.SYSTEM_E2E_DO_URL || 'http://127.0.0.1:8788'}/__test/reset`;
  const resetRes = await fetch(doResetUrl, { method: 'POST' });
  if (!resetRes.ok) {
    throw new Error(`Local DO reset failed (${resetRes.status}) at ${doResetUrl}`);
  }

  // Fresh hub ownership for this suite (Forget any prior owner).
  h.pressSimKey('u');
  await h.sleep(500);

  const { browser, page: pageMom } = await launchPwaBrowser();
  let ctxDad = null;
  let pageDad = null;
  let ctxThird = null;

  try {
    // --- 1. Mom opens fresh PWA, names phone "Mom", pairs via Hub code, adds Leo ---
    await openFreshPwa(pageMom, h, { paired: false });
    await dismissInstallOnly(pageMom);

    const nonce = await hubPairNonce(h);
    const connectBtn = pageMom.getByRole('button', { name: /^Connect$/i }).first();
    await connectBtn.waitFor({ state: 'visible', timeout: 15000 });
    await connectBtn.click({ timeout: 8000 });

    const momNameInput = pageMom.getByTestId('pairing-phone-name-input');
    await momNameInput.waitFor({ state: 'visible', timeout: 8000 });
    await momNameInput.fill('Mom');

    await pairViaManualForm(pageMom, h, nonce);
    await pageMom.getByRole('button', { name: /^Add a child$/i }).click({ timeout: 8000 });
    await pageMom.getByRole('dialog').waitFor({ state: 'visible', timeout: 8000 });
    await createChildInDialog(pageMom, 'Leo');
    await h.sleep(1200);
    await waitHubChipOnline(pageMom, 45000).catch(() => {});

    const momHasLeo = (await pageMom.getByText('Leo').count()) > 0;
    const momDoSession = await pageMom.evaluate(() => localStorage.getItem('tappyheroes.doSession'));
    h.record(
      'WA-DP-01 Mom pairs, bootstraps DO & adds Leo',
      momHasLeo && Boolean(momDoSession) ? 'PASS' : 'FAIL',
      `hasLeo=${momHasLeo} hasDoSession=${Boolean(momDoSession)}`
    );
    if (!momHasLeo || !momDoSession) {
      await shotPwa(pageMom, h, 'dp01-fail').catch(() => {});
      return;
    }

    // --- 2. Mom generates Co-Parent invite from More → Settings ---
    await openMoreSettings(pageMom, h);
    await pageMom.getByTestId('family-parents-section').waitFor({ state: 'visible', timeout: 8000 });
    await pageMom.getByTestId('invite-coparent-btn').click({ timeout: 8000 });

    const urlInput = pageMom.getByTestId('coparent-invite-url');
    await urlInput.waitFor({ state: 'visible', timeout: 10000 });
    const inviteUrl = await urlInput.inputValue();
    await pageMom.getByRole('button', { name: /^(Close|Đóng)$/i }).first().click({ timeout: 5000 });

    h.record(
      'WA-DP-02 Mom generates Co-Parent invite link',
      inviteUrl.includes('mode=coparent') && inviteUrl.includes('nonce=') ? 'PASS' : 'FAIL',
      inviteUrl || 'missing'
    );
    if (!inviteUrl) return;

    // Navigate Mom back to Home via SPA nav
    await pageMom.getByRole('link', { name: /^(Home|Today|Trang chủ)$/i }).first().click({ timeout: 8000 }).catch(async () => {
      await pageMom.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    });
    await h.sleep(500);

    // --- 3. Dad opens invite URL, names phone "Dad", joins Seat 1 & auto-hydrates Leo ---
    ctxDad = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    pageDad = await ctxDad.newPage();
    const dadClientId = `dad_${Date.now().toString(16)}`;
    await openFreshPwa(pageDad, { ...h, OWNER: dadClientId }, { paired: false });
    await pageDad.goto(inviteUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissInstallOnly(pageDad);

    const dadNameInput = pageDad.getByTestId('pairing-phone-name-input');
    await dadNameInput.waitFor({ state: 'visible', timeout: 10000 });
    await dadNameInput.fill('Dad');
    await pageDad.getByTestId('join-coparent-submit').click({ timeout: 8000 });

    // Close success modal if shown ("Do this later" or Close), wait for Leo hydrated from DO
    const laterBtn = pageDad.getByRole('button', { name: /Do this later|Để sau/i });
    if (await laterBtn.isVisible().catch(() => false)) {
      await laterBtn.click().catch(() => {});
    }
    await pageDad.getByText('Leo').first().waitFor({ state: 'visible', timeout: 25000 });
    const dadDoSession = await pageDad.evaluate(() => localStorage.getItem('tappyheroes.doSession'));
    h.record(
      'WA-DP-03 Dad joins Seat 1 & hydrates Leo without manual entry',
      Boolean(dadDoSession) ? 'PASS' : 'FAIL',
      dadDoSession ? 'Leo visible + DO session Seat 1' : 'missing DO session'
    );
    await shotPwa(pageDad, h, 'dad-joined');

    // --- 4. 3rd parent attempt is rejected with household_full (max 2 parents) ---
    ctxThird = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageThird = await ctxThird.newPage();
    const thirdClientId = `third_${Date.now().toString(16)}`;
    await openFreshPwa(pageThird, { ...h, OWNER: thirdClientId }, { paired: false });
    await pageThird.goto(inviteUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissInstallOnly(pageThird);
    await pageThird.getByTestId('pairing-phone-name-input').fill('Grandpa');
    await pageThird.getByTestId('join-coparent-submit').click({ timeout: 8000 });

    const fullMsg = pageThird.getByText(/2 parents connected|max 2|household_full|đủ 2 phụ huynh/i).first();
    await fullMsg.waitFor({ state: 'visible', timeout: 10000 });
    h.record('WA-DP-04 3rd parent rejected with household_full', 'PASS', 'max 2 parents enforced');
    await ctxThird.close();
    ctxThird = null;

    // --- 5. Single-writer lock + Hub top-left parent badge + Take Over ---
    const logLenBeforeEdit = h.hubLog().length;
    await pageMom.getByRole('link', { name: /^(Quests|Nhiệm vụ)$/i }).first().click({ timeout: 8000 });
    await h.sleep(400);
    await pageMom
      .getByRole('button', { name: /^(Add quest|Add|Thêm nhiệm vụ|Thêm)$/i })
      .first()
      .click({ timeout: 8000 });

    await pageDad.getByTestId('edit-lock-peer').waitFor({ state: 'visible', timeout: 12000 });
    const peerText = await pageDad.getByTestId('edit-lock-peer').textContent();

    let badgeUpdated = false;
    for (let i = 0; i < 20; i++) {
      const slice = h.hubLog().slice(logLenBeforeEdit);
      if (/\[Display\] Top-left parent badge: .*(Mom|2_online)/.test(slice)) {
        badgeUpdated = true;
        break;
      }
      await h.sleep(250);
    }

    h.record(
      'WA-DP-05 Single-writer lock shows peer banner + Hub badge',
      /Mom/i.test(peerText || '') && badgeUpdated ? 'PASS' : 'FAIL',
      `banner=${peerText?.trim()} hubBadge=${badgeUpdated}`
    );

    // Dad takes over the lock
    await pageDad.getByTestId('edit-lock-takeover').click({ timeout: 8000 });
    await pageDad.getByTestId('edit-lock-self').waitFor({ state: 'visible', timeout: 10000 });
    await pageMom.getByTestId('edit-lock-peer').waitFor({ state: 'visible', timeout: 10000 });
    h.record('WA-DP-06 Peer Take Over transfers single-writer lock', 'PASS', 'Dad holds lock');

    // --- 6. Dad creates/saves quest "Read Book" → Mom receives via DO STATE_PATCH ---
    await pageDad.getByRole('link', { name: /^(Quests|Nhiệm vụ)$/i }).first().click({ timeout: 8000 });
    await h.sleep(400);
    await pageDad
      .getByRole('button', { name: /^(Add quest|Add|Thêm nhiệm vụ|Thêm)$/i })
      .first()
      .click({ timeout: 8000 });

    const titleInput = pageDad.getByLabel(/Quest name|Tên nhiệm vụ/i).first();
    await titleInput.waitFor({ state: 'visible', timeout: 8000 });
    await titleInput.fill('Read Book');
    await pageDad.getByRole('button', { name: /^(Save|Lưu)$/i }).first().click({ timeout: 8000 });
    // Dismiss Adventure Art popup if auto-opened
    const closeArt = pageDad.getByRole('button', { name: /^(Close|Đóng)$/i }).first();
    if (await closeArt.isVisible().catch(() => false)) {
      await closeArt.click().catch(() => {});
    }

    await pageMom.getByText('Read Book').first().waitFor({ state: 'visible', timeout: 12000 });
    h.record('WA-DP-07 Dad quest "Read Book" syncs live to Mom', 'PASS', 'STATE_PATCH converged');
    await shotPwa(pageMom, h, 'mom-sees-read-book');

    // --- 7. Hub QUEST_OUTCOME converges on BOTH Mom and Dad ---
    const ids = await pageMom.evaluate(async () => {
      const req = indexedDB.open('kidoji_companion_db', 2);
      const db = await new Promise((res, rej) => {
        req.onsuccess = () => res(req.result);
        req.onerror = () => rej(req.error);
      });
      const kids = await new Promise((res) => {
        const t = db.transaction('child_profiles', 'readonly').objectStore('child_profiles').getAll();
        t.onsuccess = () => res(t.result || []);
      });
      const tasks = await new Promise((res) => {
        const t = db.transaction('task_definitions', 'readonly').objectStore('task_definitions').getAll();
        t.onsuccess = () => res(t.result || []);
      });
      db.close();
      const leo = kids.find((k) => k.localNickname === 'Leo');
      const readBook = tasks.find((t) => t.title === 'Read Book');
      return { childId: leo?.id, taskId: readBook?.id, nfcUid: leo?.questBandUid };
    });

    if (!ids.childId || !ids.taskId) {
      throw new Error(`Missing IDs in Mom IDB: ${JSON.stringify(ids)}`);
    }

    const qout = await h.publishQuestOutcome({
      childId: ids.childId,
      taskId: ids.taskId,
      nfcUid: ids.nfcUid || h.BAND_UID,
      points: 50,
      recordId: 901,
      eventId: `evt_dp_${Date.now()}`,
      waitAck: true,
      ackTimeoutMs: 12000,
    });

    const readPointsAndExecs = (page) =>
      page.evaluate(async (cid) => {
        const req = indexedDB.open('kidoji_companion_db', 2);
        const db = await new Promise((res, rej) => {
          req.onsuccess = () => res(req.result);
          req.onerror = () => rej(req.error);
        });
        const led = await new Promise((res) => {
          const r = db.transaction('ledger_balances', 'readonly').objectStore('ledger_balances').get(cid);
          r.onsuccess = () => res(r.result || null);
        });
        const execs = await new Promise((res) => {
          const r = db.transaction('task_executions', 'readonly').objectStore('task_executions').getAll();
          r.onsuccess = () => res(r.result || []);
        });
        db.close();
        return { childBalance: led?.childBalance ?? 0, execCount: execs.length };
      }, ids.childId);

    let momState = { childBalance: 0, execCount: 0 };
    let dadState = { childBalance: 0, execCount: 0 };
    for (let i = 0; i < 30; i++) {
      momState = await readPointsAndExecs(pageMom);
      dadState = await readPointsAndExecs(pageDad);
      if (
        momState.childBalance >= 50 &&
        dadState.childBalance >= 50 &&
        momState.execCount >= 1 &&
        dadState.execCount >= 1
      ) {
        break;
      }
      await h.sleep(300);
    }
    const outcomeOk =
      Boolean(qout.ack) &&
      momState.childBalance === 50 &&
      dadState.childBalance === 50 &&
      momState.execCount >= 1 &&
      dadState.execCount >= 1;
    h.record(
      'WA-DP-08 Hub QUEST_OUTCOME converges +50 pts & execution on both parents',
      outcomeOk ? 'PASS' : 'FAIL',
      `ack=${Boolean(qout.ack)} mom=${JSON.stringify(momState)} dad=${JSON.stringify(dadState)}`
    );

    // --- 8. Mom removes Seat 1 (Co-Parent) → Dad revoked cleanly ---
    await openMoreSettings(pageMom, h);
    await pageMom.getByTestId('remove-coparent-btn').waitFor({ state: 'visible', timeout: 8000 });
    pageMom.once('dialog', (d) => {
      void d.accept();
    });
    await pageMom.getByTestId('remove-coparent-btn').click({ timeout: 8000 });

    let dadRevoked = false;
    for (let i = 0; i < 30; i++) {
      const sess = await pageDad
        .evaluate(() => ({
          paired: localStorage.getItem('tappyheroes.pairedHubId'),
          doSess: localStorage.getItem('tappyheroes.doSession'),
        }))
        .catch(() => ({ paired: null, doSess: null }));
      if (!sess.paired && !sess.doSess) {
        dadRevoked = true;
        break;
      }
      await h.sleep(400);
    }
    h.record(
      'WA-DP-09 Primary removes Co-Parent and revokes Dad local session',
      dadRevoked ? 'PASS' : 'FAIL',
      `revoked=${dadRevoked}`
    );
  } finally {
    const closeWithTimeout = (fn, ms) =>
      Promise.race([Promise.resolve().then(fn).catch(() => {}), h.sleep(ms)]);
    if (ctxThird) await closeWithTimeout(() => ctxThird.close(), 3000);
    if (ctxDad) await closeWithTimeout(() => ctxDad.close(), 3000);
    await closeWithTimeout(() => browser.close(), 6000);
    try {
      h.pressSimKey('u');
    } catch {}
    await h.sleep(400);
  }
}
