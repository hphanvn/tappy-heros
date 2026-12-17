/**
 * Pairing v2 resilience system-E2E suite:
 * - PV2-01: v2 `#h=&e=&s=` fragment QR claim + URL scrub + attestation + DO `/session-status` valid
 * - PV2-02: Hub reset (`pressSimKey('u')`) while phone paired -> DO webhook revokes + phone auto clean-room wipes preserving locale/themeMode
 * - PV2-03: Signed retained `/revocation` tombstone wipes Hub + clears `/revocation` + self-heals phone
 * - PV2-04: Zero-leak reclaim without Recovery Code wipes prior child from Hub & DO
 * - PV2-05: Reclaim WITH KDJ Recovery Code preserves child in DO & new phone
 */
import {
  createChildInDialog,
  dismissInstallOnly,
  launchPwaBrowser,
  listIdbChildNicknames,
  openMoreSettings,
} from '../pwa-helpers.mjs';
import { computeRevocationSig } from '../../../workers/householdCoordinatorCore.mjs';

const DO_BASE = process.env.SYSTEM_E2E_DO_URL || 'http://127.0.0.1:8788';

async function waitForFreshV2PairQr(h) {
  const beforeLen = h.hubLog().length;
  h.pressSimKey('p');
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const slice = h.hubLog().slice(beforeLen);
    const match = slice.match(
      /\[Sim\] Pair QR:\s*(https?:\/\/[^\s#]+(#h=([^&\s]+)&e=([^&\s]+)&s=([^&\s]+)))/
    );
    if (match) {
      return {
        fullUrl: match[1],
        hash: match[2],
        hubId: match[3],
        pairEpoch: match[4],
        pairSecret: match[5],
      };
    }
    await h.sleep(200);
  }
  throw new Error('Timed out waiting for fresh v2 [Sim] Pair QR log line');
}

async function waitForPairedStorage(page, expectedHubId, expectedEpoch, timeoutMs = 25000) {
  await page.waitForFunction(
    ({ hubId, epoch }) => {
      try {
        const paired = localStorage.getItem('tappyheroes.pairedHubId');
        const ep = localStorage.getItem('tappyheroes.pairEpoch');
        const rawDo = localStorage.getItem('tappyheroes.doSession');
        if (!paired || paired.toLowerCase() !== hubId.toLowerCase()) return false;
        if (epoch && ep !== epoch) return false;
        if (!rawDo) return false;
        const sess = JSON.parse(rawDo);
        return Boolean(sess && sess.authToken && sess.hubCmdKey);
      } catch {
        return false;
      }
    },
    { hubId: expectedHubId, epoch: expectedEpoch },
    { timeout: timeoutMs }
  );
  return page.evaluate(() => ({
    hash: window.location.hash,
    pairedHubId: localStorage.getItem('tappyheroes.pairedHubId'),
    pairEpoch: localStorage.getItem('tappyheroes.pairEpoch'),
    doSession: JSON.parse(localStorage.getItem('tappyheroes.doSession') || 'null'),
  }));
}

async function addChildFromPairOrHome(page, nickname) {
  const addChildModalBtn = page.getByRole('button', { name: /^Add a child$|^Thêm con$/i }).first();
  if (await addChildModalBtn.isVisible().catch(() => false)) {
    await addChildModalBtn.click({ timeout: 8000 });
  } else {
    const laterBtn = page.getByRole('button', { name: /Do this later|Để sau/i }).first();
    if (await laterBtn.isVisible().catch(() => false)) {
      await laterBtn.click({ timeout: 5000 });
    }
    const kidsLink = page.getByRole('link', { name: /Kids|Bé|Children|Con/i }).first();
    if (await kidsLink.isVisible().catch(() => false)) {
      await kidsLink.click({ timeout: 8000 });
    }
    const addBtn = page.getByRole('button', { name: /Add Child|New Hero|Thêm con/i }).first();
    await addBtn.waitFor({ state: 'visible', timeout: 10000 });
    await addBtn.click({ timeout: 8000 });
  }
  await createChildInDialog(page, nickname);
}

async function waitForChildInDoSnapshot(h, hubId, authToken, nickname, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(`${DO_BASE}/api/household/${encodeURIComponent(hubId)}/snapshot`, {
      headers: { Authorization: `Bearer ${authToken}` },
    }).catch(() => null);
    if (res && res.ok) {
      const json = await res.json().catch(() => null);
      const entities = json?.snapshot?.entities || json?.entities || [];
      const found = entities.some(
        (e) =>
          e.entityType === 'child' &&
          (e.payload?.localNickname === nickname || e.payload?.name === nickname)
      );
      if (found) return entities;
    }
    await h.sleep(300);
  }
  throw new Error(`Child ${nickname} did not land in DO snapshot within ${timeoutMs}ms`);
}

export default async function suite(h) {
  const resetRes = await fetch(`${DO_BASE}/__test/reset`, { method: 'POST' });
  if (!resetRes.ok) {
    throw new Error(`Local DO reset failed (${resetRes.status})`);
  }

  h.pressSimKey('u');
  await h.sleep(500);

  const { browser, context: ctx1, page: page1 } = await launchPwaBrowser();
  const extraContexts = [];
  const openContextPage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    extraContexts.push(ctx);
    return ctx.newPage();
  };

  try {
    // --- PV2-01: v2 #h=&e=&s= fragment QR claim + URL scrub + DO session-status ---
    const qr1 = await waitForFreshV2PairQr(h);
    await page1.goto(`${h.PWA}/pair${qr1.hash}`, { waitUntil: 'domcontentloaded' });
    await dismissInstallOnly(page1);

    const paired1 = await waitForPairedStorage(page1, qr1.hubId, qr1.pairEpoch);
    const statusRes1 = await fetch(
      `${DO_BASE}/api/household/${encodeURIComponent(qr1.hubId)}/session-status`,
      {
        headers: {
          Authorization: `Bearer ${paired1.doSession.authToken}`,
          'X-Pair-Epoch': qr1.pairEpoch,
        },
      }
    );
    const statusJson1 = await statusRes1.json();
    const pv201Ok =
      paired1.hash === '' &&
      paired1.pairedHubId === qr1.hubId &&
      paired1.pairEpoch === qr1.pairEpoch &&
      Boolean(paired1.doSession?.hubCmdKey) &&
      statusJson1.valid === true;
    h.record(
      'PV2-01 v2 # fragment QR claim scrubs URL, derives hubCmdKey & verifies DO session-status',
      pv201Ok ? 'PASS' : 'FAIL',
      `hash="${paired1.hash}" valid=${statusJson1.valid} ep=${paired1.pairEpoch}`
    );

    // --- PV2-02: Hub reset while phone paired -> DO webhook + Clean-Room auto-wipe ---
    await page1.evaluate(() => {
      localStorage.setItem('tappyheroes.locale', 'vi');
      localStorage.setItem('tappyheroes.themeMode', 'night');
    });
    await addChildFromPairOrHome(page1, 'Milo');
    await waitForChildInDoSnapshot(h, qr1.hubId, paired1.doSession.authToken, 'Milo');

    h.pressSimKey('u');

    let doRevoked = false;
    for (let i = 0; i < 30; i++) {
      const r = await fetch(
        `${DO_BASE}/api/household/${encodeURIComponent(qr1.hubId)}/session-status`,
        {
          headers: {
            Authorization: `Bearer ${paired1.doSession.authToken}`,
            'X-Pair-Epoch': qr1.pairEpoch,
          },
        }
      ).catch(() => null);
      if (r) {
        const j = await r.json().catch(() => ({}));
        if (j.valid === false) {
          doRevoked = true;
          break;
        }
      }
      await h.sleep(300);
    }

    await page1.waitForFunction(
      () =>
        !localStorage.getItem('tappyheroes.pairedHubId') &&
        !localStorage.getItem('tappyheroes.doSession') &&
        !localStorage.getItem('tappyheroes.pairEpoch'),
      { timeout: 25000 }
    );
    await h.sleep(500);
    const wipedKids1 = await listIdbChildNicknames(page1);
    const prefs1 = await page1.evaluate(() => ({
      locale: localStorage.getItem('tappyheroes.locale'),
      themeMode: localStorage.getItem('tappyheroes.themeMode'),
    }));
    const pv202Ok =
      doRevoked &&
      wipedKids1.length === 0 &&
      prefs1.locale === 'vi' &&
      prefs1.themeMode === 'night';
    h.record(
      'PV2-02 Hub reset revokes DO via webhook and clean-room wipes phone keeping locale/theme',
      pv202Ok ? 'PASS' : 'FAIL',
      `doRevoked=${doRevoked} kids=${wipedKids1.length} prefs=${JSON.stringify(prefs1)}`
    );

    // --- PV2-03: Signed retained /revocation tombstone self-wipes Hub & clears tombstone ---
    const page2 = await openContextPage();
    const qr2 = await waitForFreshV2PairQr(h);
    await page2.goto(`${h.PWA}/pair${qr2.hash}`, { waitUntil: 'domcontentloaded' });
    await dismissInstallOnly(page2);
    const paired2 = await waitForPairedStorage(page2, qr2.hubId, qr2.pairEpoch);

    const logBeforeRev = h.hubLog().length;
    const rawMqtt = await h.mqttConnect(`pv2_rev_${Date.now()}`);
    const revTopic = `households/${h.HH}/hubs/${qr2.hubId}/revocation`;
    let clearedRetainedRev = false;
    await new Promise((res) =>
      rawMqtt.subscribe(revTopic, { qos: 1 }, () => res())
    );
    rawMqtt.on('message', (topic, payload) => {
      if (topic === revTopic && payload.length === 0) {
        clearedRetainedRev = true;
      }
    });
    const revTombstone = JSON.stringify({
      type: 'REVOCATION_TOMBSTONE',
      hub_id: qr2.hubId,
      revoked_pair_epoch: qr2.pairEpoch,
      sig: computeRevocationSig(paired2.doSession.hubCmdKey, qr2.hubId, qr2.pairEpoch),
      ts: Math.floor(Date.now() / 1000),
    });
    await new Promise((res, rej) =>
      rawMqtt.publish(revTopic, revTombstone, { qos: 1, retain: true }, (e) => (e ? rej(e) : res()))
    );

    let hubUnpairedByTombstone = false;
    for (let i = 0; i < 30; i++) {
      const slice = h.hubLog().slice(logBeforeRev);
      if (/Revocation tombstone|state["']?:\s*["']?unpaired|wipeHouseholdState/i.test(slice)) {
        hubUnpairedByTombstone = true;
      }
      if (hubUnpairedByTombstone && clearedRetainedRev) break;
      await h.sleep(250);
    }
    rawMqtt.end(true);
    h.record(
      'PV2-03 Signed retained /revocation tombstone wipes hub and clears retained topic',
      hubUnpairedByTombstone && clearedRetainedRev ? 'PASS' : 'FAIL',
      `hubWiped=${hubUnpairedByTombstone} clearedRetained=${clearedRetainedRev}`
    );

    // --- PV2-04 & PV2-05: Zero-leak reclaim vs KDJ Recovery Code reclaim ---
    const page3 = await openContextPage();
    const qr3 = await waitForFreshV2PairQr(h);
    await page3.goto(`${h.PWA}/pair${qr3.hash}`, { waitUntil: 'domcontentloaded' });
    await dismissInstallOnly(page3);
    const paired3 = await waitForPairedStorage(page3, qr3.hubId, qr3.pairEpoch);
    await addChildFromPairOrHome(page3, 'Luna');
    await waitForChildInDoSnapshot(h, qr3.hubId, paired3.doSession.authToken, 'Luna');

    // Reclaim without Recovery Code -> Zero-Leak must wipe Luna!
    const page4 = await openContextPage();
    const qr4 = await waitForFreshV2PairQr(h);
    await page4.goto(`${h.PWA}/pair${qr4.hash}`, { waitUntil: 'domcontentloaded' });
    await dismissInstallOnly(page4);
    const paired4 = await waitForPairedStorage(page4, qr4.hubId, qr4.pairEpoch);
    await h.sleep(800);
    const kids4 = await listIdbChildNicknames(page4);
    const snap4Res = await fetch(
      `${DO_BASE}/api/household/${encodeURIComponent(qr4.hubId)}/snapshot`,
      { headers: { Authorization: `Bearer ${paired4.doSession.authToken}` } }
    );
    const snap4Json = await snap4Res.json();
    const snap4Entities = snap4Json?.snapshot?.entities || [];
    const zeroLeakOk =
      !kids4.includes('Luna') &&
      !snap4Entities.some((e) => e.entityType === 'child' && e.payload?.localNickname === 'Luna');
    h.record(
      'PV2-04 Reclaim without Recovery Code guarantees zero-leak wipe of prior Luna data',
      zeroLeakOk ? 'PASS' : 'FAIL',
      `kids4=${JSON.stringify(kids4)} doCount=${snap4Entities.length}`
    );

    // Now on page4: add "Nova", generate Recovery Code KDJ-..., then reclaim WITH KDJ on page5!
    await addChildFromPairOrHome(page4, 'Nova');
    await waitForChildInDoSnapshot(h, qr4.hubId, paired4.doSession.authToken, 'Nova');
    await openMoreSettings(page4, h);
    await page4.getByTestId('open-recovery-code-btn').click({ timeout: 8000 });
    await page4.getByTestId('generate-recovery-code-btn').click({ timeout: 8000 });
    const kdjCodeEl = page4.getByTestId('recovery-code-value');
    await kdjCodeEl.waitFor({ state: 'visible', timeout: 8000 });
    const kdjCode = ((await kdjCodeEl.textContent()) || '').trim();
    if (!kdjCode.startsWith('KDJ-')) {
      throw new Error(`Invalid generated Recovery Code: ${kdjCode}`);
    }

    const page5 = await openContextPage();
    await page5.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded' });
    await dismissInstallOnly(page5);
    await page5.getByRole('button', { name: /^Connect$/i }).first().click({ timeout: 10000 });
    await page5.getByTestId('recovery-toggle-btn').click({ timeout: 5000 });
    await page5.getByTestId('pairing-recovery-code-input').fill(kdjCode);
    await page5.getByTestId('scan-hub-qr-btn').click({ timeout: 5000 });
    const qr5 = await waitForFreshV2PairQr(h);
    await page5.getByTestId('qr-paste-input').fill(qr5.fullUrl);
    await page5.getByTestId('qr-paste-submit').click({ timeout: 5000 });

    const paired5 = await waitForPairedStorage(page5, qr5.hubId, qr5.pairEpoch);
    await waitForChildInDoSnapshot(h, qr5.hubId, paired5.doSession.authToken, 'Nova');
    await h.sleep(800);
    const kids5 = await listIdbChildNicknames(page5);
    h.record(
      'PV2-05 Reclaim with valid KDJ Recovery Code preserves child Nova on DO and new phone',
      kids5.includes('Nova') ? 'PASS' : 'FAIL',
      `kdj=${kdjCode} kids5=${JSON.stringify(kids5)}`
    );
  } finally {
    const closeQuiet = (fn) => Promise.race([Promise.resolve().then(fn).catch(() => {}), h.sleep(3000)]);
    for (const c of extraContexts) await closeQuiet(() => c.close());
    await closeQuiet(() => ctx1.close());
    await closeQuiet(() => browser.close());
    try {
      h.pressSimKey('u');
    } catch {}
    await h.sleep(300);
  }
}
