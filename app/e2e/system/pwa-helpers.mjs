/**
 * Shared Playwright helpers for Companion PWA system E2E.
 *
 * Rules (see scripts/system-e2e/PWA_TEST_PLAN.md):
 * - Prefer real CTAs; never blanket-hide `.fixed.inset-0`.
 * - Dismiss the install banner only via its Dismiss control.
 * - Pair identity (`clientId`) is set once per browser context.
 */
import path from 'node:path';

export async function launchPwaBrowser() {
  const { chromium } = await import('playwright');
  const launchOpts = {
    headless: true,
    args: ['--disable-dev-shm-usage', '--no-sandbox'],
  };
  if (process.env.PLAYWRIGHT_CHANNEL) {
    launchOpts.channel = process.env.PLAYWRIGHT_CHANNEL;
  }
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  return { browser, context, page };
}

/**
 * Establish origin and set a stable clientId (optionally pre-paired).
 * Seed storage via addInitScript BEFORE app JS runs — otherwise the first paint
 * calls getOrCreateDeviceClientId(), keeps a random id in module memory, and
 * Unpair/Clear hit hub not_owner even though localStorage was overwritten later.
 */
export async function openFreshPwa(page, h, opts = {}) {
  const { paired = false, pin = null, clearStorage = true } = opts;
  // One-shot wipe token: addInitScript re-runs on every reload/navigation. Without this,
  // a later page.reload() would clear pairedHubId again and fail WA-EDGE-02.
  const wipeToken = `wipe_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  await page.addInitScript(
    ({ owner, hubId, paired, pin, clearStorage, wipeToken }) => {
      try {
        const doneKey = 'tappyheroes.e2eFreshWipe';
        const isFreshWipe =
          clearStorage && sessionStorage.getItem(doneKey) !== wipeToken;
        if (isFreshWipe) {
          // Preserve deferred Clear/Unpair wipe signal — main.tsx consumes it
          // before openDB. (Reload also carries ?local_wipe=1 as a backup.)
          const pendingWipe = localStorage.getItem('tappyheroes.pendingLocalWipe');
          localStorage.clear();
          sessionStorage.clear();
          sessionStorage.setItem(doneKey, wipeToken);
          if (pendingWipe === '1') {
            localStorage.setItem('tappyheroes.pendingLocalWipe', '1');
          }
          // Stamp a fresh companion wipe tombstone AFTER clear. Prior suites leave a
          // retained COMPANION_STATE_SYNC on hh-1; without wipedAt, empty-home e2e
          // rehydrates ghost kids + pairedHubId and Connect disappears (WA-INST-01 /
          // pwa-pair-unpair-storage). Preserving an old wipedAt is not enough when
          // the retained snapshot is newer than that prior wipe.
          localStorage.setItem('tappyheroes.companion.wipedAt', String(Date.now()));
        }
        localStorage.setItem('tappyheroes.clientId', owner);
        localStorage.setItem('tappyheroes.hubId', hubId);
        if (paired) {
          localStorage.setItem('tappyheroes.pairedHubId', hubId);
        } else if (isFreshWipe) {
          // Unpaired only on the fresh-wipe pass — never strip after the suite pairs
          // and reloads (WA-EDGE-02). Companion hydrate used to mask this bug.
          localStorage.removeItem('tappyheroes.pairedHubId');
        }
        // `pin` kept for call-site compatibility; parental PIN gate was removed.
      } catch {
        /* private mode */
      }
    },
    { owner: h.OWNER, hubId: h.HUB_ID, paired, pin, clearStorage, wipeToken }
  );
  await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  // Wipe IndexedDB on-origin (about:blank denies IDB). Close each DB handle first so
  // deleteDatabase is not left blocked by the SPA connection.
  if (clearStorage) {
    await page.evaluate(async () => {
      const names = new Set(['kidoji_companion_db']);
      try {
        const listed = await indexedDB.databases?.();
        if (Array.isArray(listed)) {
          for (const d of listed) {
            if (d?.name) names.add(d.name);
          }
        }
      } catch {
        /* ignore */
      }
      for (const name of names) {
        await new Promise((resolve) => {
          let done = false;
          const finish = () => {
            if (!done) {
              done = true;
              resolve();
            }
          };
          const openReq = indexedDB.open(name);
          openReq.onerror = () => {
            const del = indexedDB.deleteDatabase(name);
            del.onsuccess = finish;
            del.onerror = finish;
            del.onblocked = finish;
          };
          openReq.onsuccess = () => {
            try {
              openReq.result.close();
            } catch {
              /* ignore */
            }
            const del = indexedDB.deleteDatabase(name);
            del.onsuccess = finish;
            del.onerror = finish;
            del.onblocked = () => setTimeout(finish, 400);
          };
        });
      }
    });
    await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }
  await h.sleep(800);
}

/** Dismiss Install banner via aria-label=Dismiss only — never CSS-hide modals. */
export async function dismissInstallOnly(page) {
  const dismiss = page.getByRole('button', { name: /^Dismiss$/i });
  if (await dismiss.count()) {
    await dismiss.first().click({ timeout: 3000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
  }
  // If iOS install sheet was opened, close with Got It!
  const gotIt = page.getByRole('button', { name: /^Got It!$/i });
  if (await gotIt.count()) {
    await gotIt.first().click({ timeout: 3000 }).catch(() => {});
  }
}

/**
 * Close Adventure Art ("Use this look?") if open — leftover from prior suite quests
 * on a shared hub stack, or after Save quest kicks art. Never CSS-hide.
 * Retries: inbox can open a beat after hydrate.
 */
export async function dismissAdventureArtModal(page) {
  const art = page.getByRole('dialog').filter({
    hasText: /Use this look|Use these looks|Dùng look này|QUEST LOOK|Look nhiệm vụ/i,
  });
  let saw = false;
  for (let i = 0; i < 6; i++) {
    if (!(await art.count()) || !(await art.first().isVisible().catch(() => false))) {
      if (i === 0) return false;
      break;
    }
    saw = true;
    // Prefer header X (last Close) — backdrop Close is full-screen and can miss.
    const closes = art.getByRole('button', { name: /^(Close|Đóng)$/i });
    const n = await closes.count();
    if (n > 0) {
      await closes.nth(n - 1).click({ timeout: 5000 }).catch(() => {});
    } else {
      await page.keyboard.press('Escape').catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  await art.first().waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  return saw;
}

/** Install + adventure-art dismiss before clicking primary CTAs. */
export async function dismissPwaOverlays(page) {
  await dismissInstallOnly(page);
  await dismissAdventureArtModal(page);
}

/**
 * Wait for hub chip text. Online chip copy is just "Hub" (not "Online");
 * pass /Online|^\s*Hub\s*$/i or use waitHubChipOnline().
 */
export async function waitHubChip(page, pattern, timeoutMs = 20000) {
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern, 'i');
  await page.getByText(re).first().waitFor({ state: 'visible', timeout: timeoutMs });
}

/** Chip shows "Hub" when online, "Connecting", or "Hub offline". */
export async function waitHubChipOnline(page, timeoutMs = 20000) {
  const chip = page.locator('header button[aria-label*="Hub"]');
  await chip
    .filter({ hasNotText: /offline|Connecting/i })
    .first()
    .waitFor({ state: 'visible', timeout: timeoutMs });
}

export async function shotPwa(page, h, name) {
  await page.screenshot({
    path: path.join(h.ART, `${h.suiteId}-${name}.png`),
    fullPage: true,
  });
}

/** Open Add-child dialog from empty home ("Add") or populated home ("Add child" / "Add another child"). */
export async function openAddChildDialog(page) {
  await page
    .getByRole('button', { name: /^(Add child|Add another child|Add|Thêm|Thêm con)$/i })
    .first()
    .click({ timeout: 10000 });
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  return dialog;
}

/**
 * Complete Kids Step 2 (Quest Band) via DEV "Simulate hub tap", then close the sheet.
 * Without a linked band the PWA redirects /quests → /children and disables Kids "Add".
 */
export async function completeQuestBandViaSimulate(page, nickname) {
  const dialog = page.getByRole('dialog');
  const simulate = dialog.getByRole('button', { name: /Simulate hub tap|Giả lập chạm hub/i });
  await simulate.first().waitFor({ state: 'visible', timeout: 8000 });
  await simulate.first().click({ timeout: 5000 });
  const linkRe = new RegExp(`Link band to ${nickname}|Liên kết.*${nickname}`, 'i');
  await dialog.getByRole('button', { name: linkRe }).first().click({ timeout: 8000 });
  await dialog.getByText(/^Linked|Đã liên kết$/i).first().waitFor({ state: 'visible', timeout: 10000 });
  // Header X is inside the dialog (aria-label=Close). Do NOT use page-level Close —
  // the full-screen backdrop shares that label and is intercept-blocked by the sheet.
  await dialog.getByRole('button', { name: /^(Close|Đóng)$/i }).click({ timeout: 8000 });
  await dialog.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
}

/**
 * Unhappy path: Step 2/2 band listen stuck → Cancel & remove (no PIN when unlinked).
 * Sheet must dismiss and the nickname must leave the Kids list.
 */
export async function cancelAndRemoveUnlinkedChild(page, nickname) {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  const cancelRe = new RegExp(
    `Cancel & remove ${nickname}|Hủy & xóa ${nickname}|Huỷ & xóa ${nickname}`,
    'i'
  );
  await dialog.getByRole('button', { name: cancelRe }).click({ timeout: 8000 });
  const confirmRemove = dialog.getByRole('button', { name: /^(Remove|Xóa)$/i });
  await confirmRemove.first().waitFor({ state: 'visible', timeout: 5000 });
  await confirmRemove.first().click({ timeout: 5000 });
  await dialog.waitFor({ state: 'hidden', timeout: 15000 });
  await page.waitForTimeout(300);
  // List row / banner for this nickname should clear after local delete.
  await page
    .getByText(new RegExp(`^${nickname}$`))
    .first()
    .waitFor({ state: 'hidden', timeout: 15000 })
    .catch(async () => {
      const still = await page.getByText(nickname).count();
      if (still > 0) throw new Error(`${nickname} still visible after Cancel & remove`);
    });
}

/**
 * Open Cancel & remove confirm, then dismiss with Cancel — sheet + nickname stay.
 * Used by pwa-cancel-unhappy (abort remove).
 */
export async function abortCancelAndRemoveConfirm(page, nickname) {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  const cancelRe = new RegExp(
    `Cancel & remove ${nickname}|Hủy & xóa ${nickname}|Huỷ & xóa ${nickname}`,
    'i'
  );
  await dialog.getByRole('button', { name: cancelRe }).click({ timeout: 8000 });
  await dialog
    .getByRole('button', { name: /^(Remove|Xóa)$/i })
    .first()
    .waitFor({ state: 'visible', timeout: 5000 });
  await dialog.getByRole('button', { name: /^(Cancel|Hủy|Huỷ)$/i }).first().click({ timeout: 5000 });
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  // Confirm row gone; Cancel & remove CTA back.
  await dialog.getByRole('button', { name: cancelRe }).waitFor({ state: 'visible', timeout: 5000 });
}

/** Close Add-child (New hero) dialog via header X — must not create a child. */
export async function closeAddChildDialog(page) {
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  await dialog.getByRole('button', { name: /^(Close|Đóng)$/i }).click({ timeout: 5000 });
  await dialog.waitFor({ state: 'hidden', timeout: 8000 });
}

/** Fill New hero dialog and submit. Completes Quest Band Step 2 when DEV simulate is available. */
export async function createChildInDialog(page, nickname) {
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder(/Nickname/i).fill(nickname, { timeout: 8000 });
  await dialog.getByRole('button', { name: /^Add$/i }).click({ timeout: 8000 });
  // Create sheet may close while a follow-on band-link dialog opens — don't wait for
  // "any dialog" to vanish. Success = nickname field gone (or alert).
  await Promise.race([
    dialog.getByPlaceholder(/Nickname/i).waitFor({ state: 'hidden', timeout: 20000 }),
    dialog
      .getByRole('alert')
      .waitFor({ state: 'visible', timeout: 20000 })
      .then(async () => {
        const msg = (await dialog.getByRole('alert').textContent()) || 'create failed';
        throw new Error(msg);
      }),
  ]);

  // Step 2 of 2: band sheet opens after Add closes + navigate ?focus= — wait for it.
  // A one-shot count() races the sheet mount (worse now that create no longer awaits hub ACK).
  const simulate = page.getByRole('button', { name: /Simulate hub tap|Giả lập chạm hub/i });
  const step2Visible = await simulate
    .first()
    .waitFor({ state: 'visible', timeout: 10000 })
    .then(() => true)
    .catch(() => false);
  if (step2Visible) {
    await completeQuestBandViaSimulate(page, nickname);
    return;
  }

  // Prod builds hide Simulate — best-effort dismiss only (Close stays blocked while needsBand).
  const closeBtn = page.getByRole('button', { name: /^(Close|Đóng)$/i });
  if (await closeBtn.count()) {
    await closeBtn.first().click({ timeout: 3000 }).catch(() => {});
  } else {
    await page.keyboard.press('Escape').catch(() => {});
  }
}

/**
 * Spy for HOUSEHOLD_STATE_SYNC published by the PWA (parent → hub outbound).
 * Await `ready` before triggering UI that should publish; then await `result`.
 * @returns {{ ready: Promise<void>, result: Promise<object|null>, stop: () => void }}
 */
export function watchPwaHouseholdSync(h, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 15000;
  const clientId = opts.clientId ?? h.OWNER;
  const childName = opts.childName;
  let client = null;
  let timer = null;
  let resolveMsg;
  const result = new Promise((resolve) => {
    resolveMsg = resolve;
  });

  const ready = (async () => {
    client = await h.mqttConnect(`pwspy_${Math.random().toString(16).slice(2, 8)}`);
    const outbound = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/outbound`;
    const cmdTopic = `households/${h.HH}/hubs/${h.HUB_ID}/cmd`;
    await Promise.all([
      new Promise((res, rej) => client.subscribe(outbound, { qos: 1 }, (e) => (e ? rej(e) : res()))),
      new Promise((res, rej) => client.subscribe(cmdTopic, { qos: 1 }, (e) => (e ? rej(e) : res()))),
    ]);
    timer = setTimeout(() => {
      resolveMsg(null);
      stop();
    }, timeoutMs);
    client.on('message', (_topic, payload) => {
      try {
        const msg = JSON.parse(payload.toString());
        if (msg.action !== 'HOUSEHOLD_STATE_SYNC') return;
        if (clientId && msg.client_id !== clientId) return;
        if (childName) {
          const kids = Array.isArray(msg.children) ? msg.children : [];
          const hit = kids.some(
            (c) => String(c.name || c.local_nickname || c.localNickname || '') === childName
          );
          if (!hit) return;
        }
        resolveMsg(msg);
        stop();
      } catch {
        /* ignore */
      }
    });
  })();

  function stop() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (client) {
      try {
        client.end(true);
      } catch {
        /* ignore */
      }
      client = null;
    }
  }

  return { ready, result, stop };
}

/** @deprecated prefer watchPwaHouseholdSync — kept for short call sites */
export async function waitForPwaHouseholdSync(h, opts = {}) {
  const w = watchPwaHouseholdSync(h, opts);
  await w.ready;
  return w.result;
}

/**
 * Wait for a freshly minted claim nonce after hub auto-shows Pair QR
 * (HUB_RELEASE / Forget / unpaired recover). Does not press sim 'p'.
 */
export async function waitForAutoPairQrNonce(h, { afterLogLen = 0, timeoutMs = 8000 } = {}) {
  const started = Date.now();
  let nonce = '';
  while (Date.now() - started < timeoutMs) {
    const log = h.hubLog();
    const slice = afterLogLen > 0 ? log.slice(afterLogLen) : log;
    const minted = [...slice.matchAll(/Minted claim nonce=([a-z0-9]+)/g)];
    const shown = /Pair QR:|Unpaired recover → Pair QR|Pair QR requested/i.test(slice);
    if (minted.length && shown) {
      nonce = minted[minted.length - 1][1];
      break;
    }
    if (minted.length) {
      nonce = minted[minted.length - 1][1];
      break;
    }
    await hSleep(200);
  }
  if (!nonce) throw new Error('hub did not auto-show Pair QR / mint claim nonce');
  return nonce;
}

/**
 * Put hub in Pair QR mode and return the latest nonce from hub-sim.log.
 * Prefer waitForAutoPairQrNonce after unpair — that path must not need 'p'.
 */
export async function hubPairNonce(h) {
  h.pressSimKey('p');
  await h.sleep(500);
  let nonce = h.currentNonce();
  for (let i = 0; i < 20 && !nonce; i++) {
    await h.sleep(200);
    nonce = h.currentNonce();
  }
  if (!nonce) throw new Error('no claim nonce in hub log');
  return nonce;
}

/**
 * Pair via HardwareOnboardingModal manual form (Hub ID + code).
 * Assumes Connect / Setup already opened the modal, or opens Connect from home.
 */
export async function pairViaManualForm(page, h, nonce) {
  // Copy is i18n `pairing.title` ("Pair hub") — older builds said "Pair your Hero Hub".
  const modalTitle = page.getByText(/^(Pair hub|Pair your Hero Hub|Ghép hub)$/i);
  if (!(await modalTitle.count())) {
    const connect = page.getByRole('button', { name: /^Connect$/i });
    if (await connect.count()) {
      await connect.first().click({ timeout: 8000 });
    } else {
      // Empty-home Connect missing (ghost companion hydrate) — More → Hub → Setup.
      await page.getByRole('link', { name: /More|Thêm/i }).first().click({ timeout: 8000 });
      await page
        .getByRole('button', { name: /Hero Hub Setup|Thiết lập Hero Hub/i })
        .first()
        .click({ timeout: 8000 });
      await page.getByRole('button', { name: /^(Setup|Cài đặt)$/i }).first().click({ timeout: 8000 });
    }
  }
  await modalTitle.first().waitFor({ state: 'visible', timeout: 8000 });

  // Manual form auto-opens when there is no pending nonce. Only toggle if collapsed —
  // clicking the disclosure while open would collapse it again.
  const pairSubmit = page.getByRole('button', { name: /^(Pair this phone|Ghép điện thoại này)$/i });
  for (let i = 0; i < 4 && !(await pairSubmit.isVisible().catch(() => false)); i++) {
    await page
      .getByRole('button', {
        name: /Enter Hub ID( and code)?|Enter Hub ID manually|Nhập Mã hub( và mã ghép)?|Nhập Mã hub thủ công/i,
      })
      .click({ timeout: 5000 });
    await new Promise((r) => setTimeout(r, 300));
  }
  await pairSubmit.waitFor({ state: 'visible', timeout: 8000 });

  // Placeholder is the glass hint ("On hub under Hub ID"), not a fixed 6-char string.
  const codeField = page
    .getByPlaceholder(/On hub under Hub ID|Trên hub, dưới Mã hub|6-character code/i)
    .or(page.locator('form input').nth(1));
  const hubField = page.locator('form input').first();
  await hubField.fill(h.HUB_ID);
  await codeField.fill(nonce);
  // Wait until Pair is enabled (broker up + fields filled). Modal rejects submit while offline.
  await page.waitForFunction(
    () => {
      const btn = [...document.querySelectorAll('button')].find((b) =>
        /^(Pair this phone|Ghép điện thoại này)$/i.test((b.textContent || '').trim())
      );
      return btn && !btn.disabled;
    },
    undefined,
    { timeout: 20000 }
  );
  await pairSubmit.click({ timeout: 8000 });

  await page
    .getByText(/This phone is paired|Điện thoại này đã được ghép/i)
    .first()
    .waitFor({ state: 'visible', timeout: 25000 });
}

/** Pair via /setup?hub_id=&nonce= deep link (QR scan path). clientId must already be set. */
export async function pairViaDeepLink(page, h, nonce) {
  const url = `${h.PWA}/setup?hub_id=${encodeURIComponent(h.HUB_ID)}&nonce=${encodeURIComponent(nonce)}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page
    .getByText(
      /Pair hub|Pair your Hero Hub|Ghép hub|This phone is paired|Pairing with (your )?hub|Looking for your hub|waiting for hub online|Đang tìm hub/i
    )
    .first()
    .waitFor({
      state: 'visible',
      timeout: 15000,
    });
  await page
    .getByText(/This phone is paired|Điện thoại này đã được ghép/i)
    .first()
    .waitFor({ state: 'visible', timeout: 45000 });
}

/**
 * Former parental PIN modal helper — PIN gate removed.
 * Dangerous actions now use a single `window.confirm`; callers must
 * `page.once('dialog', …)` before clicking the action.
 */
export async function passParentalGate(_page, _pin = '1234') {
  /* no-op */
}

function hSleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Open More → Settings (hub tools / reset live here). */
export async function openMoreSettings(page, h) {
  await page.goto(`${h.PWA}/more`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await hSleep(600);
  await dismissPwaOverlays(page);
  const settings = page.getByRole('button', { name: /Settings|Cài đặt/i }).first();
  if (await settings.count()) {
    await settings.click({ timeout: 8000 });
    await hSleep(400);
  }
}

/**
 * More → Clear this phone’s app data → confirm → status sheet → reload.
 * Accepts native confirm() via page dialog handler.
 * Status sheet lists exact phone + hub wipe outcomes before Erase & reload.
 */
export async function clearPhoneDataViaUi(page, h, _pin = '1234') {
  await openMoreSettings(page, h);
  page.once('dialog', async (d) => {
    await d.accept();
  });
  await page
    .getByRole('button', { name: /Clear this phone|Xóa dữ liệu app/i })
    .first()
    .click({ timeout: 8000 });
  // Hub force-sync + status report (do not reload until Continue).
  const statusDialog = page.getByRole('dialog').filter({
    hasText: /Clear complete|Đã xóa — trạng thái|This phone|Điện thoại này/i,
  });
  await statusDialog.first().waitFor({ state: 'visible', timeout: 45000 });
  await Promise.all([
    // Must wait for a real navigation — waitForLoadState alone resolves immediately
    // on the already-loaded Clear status page.
    page.waitForEvent('load', { timeout: 30000 }),
    statusDialog
      .getByRole('button', { name: /Erase phone storage|Xóa bộ nhớ điện thoại/i })
      .first()
      .click({ timeout: 8000 }),
  ]);
  // Boot applies pending IDB wipe before App mounts (top-level await in main.tsx).
  await page.waitForFunction(
    () => {
      try {
        const pendingGone = localStorage.getItem('tappyheroes.pendingLocalWipe') !== '1';
        const queryGone = !new URL(location.href).searchParams.has('local_wipe');
        return pendingGone && queryGone;
      } catch {
        return true;
      }
    },
    { timeout: 30000 }
  );
  await hSleep(500);
  await dismissInstallOnly(page);
}

/**
 * More → Unpair → supports both v2 Hold-to-Unpair sheet (`unpair-hold-btn`) and legacy 4-digit glass code.
 */
export async function unpairViaUi(page, h, _pin = '1234') {
  await openMoreSettings(page, h);
  // Watermark before arming — shared hub-sim.log may still hold codes from prior suites.
  const logLenBefore = h.hubLog().length;
  const unpairBtn = page
    .getByRole('button', { name: /Unpair This Phone|Bỏ ghép điện thoại/i })
    .first();
  await unpairBtn.waitFor({ state: 'visible', timeout: 10000 });
  // Accept legacy sync window.confirm if triggered; v2 opens sheet without dialog.
  const onDialog = (d) => {
    void d.accept();
  };
  page.once('dialog', onDialog);
  await unpairBtn.click({ timeout: 8000 });

  const holdBtn = page.getByTestId('unpair-hold-btn').first();
  const confirmBtn = page
    .getByRole('button', { name: /Confirm unpair|Xác nhận bỏ ghép/i })
    .first();
  const codeSheetTitle = page.getByText(/Enter hub code|Nhập mã trên hub/i).first();

  await Promise.race([
    holdBtn.waitFor({ state: 'visible', timeout: 30000 }),
    confirmBtn.waitFor({ state: 'visible', timeout: 30000 }),
    codeSheetTitle.waitFor({ state: 'visible', timeout: 30000 }),
  ]);

  let code = '';
  if (await holdBtn.isVisible().catch(() => false)) {
    page.off('dialog', onDialog);
    const box = await holdBtn.boundingBox();
    if (!box) throw new Error('unpair-hold-btn has no bounding box');
    const loadPromise = page.waitForEvent('load', { timeout: 30000 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await hSleep(2350);
    await page.mouse.up().catch(() => {});
    await loadPromise;
  } else {
    await confirmBtn.waitFor({ state: 'visible', timeout: 5000 });
    for (let i = 0; i < 40; i++) {
      const minted = [
        ...h.hubLog().slice(logLenBefore).matchAll(/Unpair glass code \(test\): (\d{4})/g),
      ];
      if (minted.length) {
        code = minted[minted.length - 1][1];
        break;
      }
      await hSleep(150);
    }
    if (!code) throw new Error('no fresh Unpair glass code (test) in hub log after arming');

    const codeInput = page.locator('input[inputmode="numeric"][maxlength="4"]').last();
    await codeInput.fill(code);
    await Promise.all([
      page.waitForEvent('load', { timeout: 30000 }),
      page.getByRole('button', { name: /Confirm unpair|Xác nhận bỏ ghép/i }).first().click({
        timeout: 8000,
      }),
    ]);
  }

  await page.waitForFunction(
    () => {
      try {
        const pendingGone = localStorage.getItem('tappyheroes.pendingLocalWipe') !== '1';
        const queryGone = !new URL(location.href).searchParams.has('local_wipe');
        return pendingGone && queryGone;
      } catch {
        return true;
      }
    },
    { timeout: 30000 }
  );
  await hSleep(500);
  await dismissInstallOnly(page);
  return code;
}

/** IndexedDB child nicknames on this origin (empty if wiped / never hydrated). */
export async function listIdbChildNicknames(page) {
  return page.evaluate(async () => {
    const dbName = 'kidoji_companion_db';
    return new Promise((resolve) => {
      const req = indexedDB.open(dbName);
      req.onerror = () => resolve([]);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('child_profiles')) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction('child_profiles', 'readonly');
        const getAll = tx.objectStore('child_profiles').getAll();
        getAll.onsuccess = () => {
          const rows = getAll.result || [];
          db.close();
          resolve(rows.map((r) => r.localNickname || r.name || '').filter(Boolean));
        };
        getAll.onerror = () => {
          db.close();
          resolve([]);
        };
      };
    });
  });
}
