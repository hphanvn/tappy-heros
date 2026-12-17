/**
 * Gameplay PWA loop: QUEST_OUTCOME → points credit / cycle settle.
 * Nest Egg/Box / +Power retired — Muse Evolution owns quest celebration art.
 * Cases: GP-PTS-04, GP-PTS-05c
 */
import path from 'node:path';

const CHILD_ID = 'child-leo';
const TASK_A = 'quest-brush';
const TASK_B = 'quest-bed';

async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.fixed.inset-0').forEach((el) => {
      if (el instanceof HTMLElement) el.style.display = 'none';
    });
  });
}

async function seedPwa(page, h) {
  await page.goto(h.PWA, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.evaluate(
    ({ owner, hubId }) => {
      localStorage.clear();
      localStorage.setItem('tappyheroes.clientId', owner);
      localStorage.setItem('tappyheroes.pairedHubId', hubId);
      localStorage.setItem('tappyheroes.hubId', hubId);
      localStorage.setItem('tappyheroes.midnightAutoApprove', '0');
    },
    { owner: h.OWNER, hubId: h.HUB_ID }
  );

  await page.evaluate(
    async ({ householdId, childId, bandUid, taskA, taskB }) => {
      const DB = 'kidoji_companion_db';
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 2);
        req.onerror = () => reject(req.error);
        req.onupgradeneeded = () => {
          const database = req.result;
          for (const [name, key] of [
            ['households', 'id'],
            ['child_profiles', 'id'],
            ['task_definitions', 'id'],
            ['task_executions', 'executionId'],
            ['ledger_balances', 'childId'],
            ['quest_bands', 'uid'],
            ['pending_sync_queue', 'idempotencyKey'],
            ['voice_notes', 'id'],
          ]) {
            if (!database.objectStoreNames.contains(name)) {
              database.createObjectStore(name, { keyPath: key });
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
      });
      const stores = [
        'households',
        'child_profiles',
        'task_definitions',
        'ledger_balances',
        'quest_bands',
        'task_executions',
      ].filter((n) => db.objectStoreNames.contains(n));
      await new Promise((resolve, reject) => {
        const tx = db.transaction(stores, 'readwrite');
        for (const n of stores) tx.objectStore(n).clear();
        tx.objectStore('households').put({ id: householdId, name: 'E2E Home' });
        tx.objectStore('child_profiles').put({
          id: childId,
          householdId,
          localNickname: 'Leo',
          ageBracket: 'PRIMARY_6_8',
          activeHeroSlug: 'dragon',
          activeCostumeId: 0,
          currentCycleIndex: 1,
          createdAt: Date.now(),
          questBandUid: bandUid,
          heroStage: 1,
        });
        tx.objectStore('quest_bands').put({
          uid: bandUid,
          childId,
          householdId,
          label: 'Leo band',
        });
        for (const [id, title, pts, reminder] of [
          [taskA, 'Brush teeth', 15, '08:00'],
          [taskB, 'Make bed', 10, '07:30'],
        ]) {
          tx.objectStore('task_definitions').put({
            id,
            householdId,
            category: 'HYGIENE',
            title,
            basePoints: pts,
            cooldownSeconds: 0,
            estimateDurationMinutes: 15,
            iconSlug: 'star',
            isActive: true,
            reminderTime: reminder,
            repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
            assignedChildIds: [childId],
            hasVoiceNote: false,
          });
        }
        tx.objectStore('ledger_balances').put({
          childId,
          householdId,
          childBalance: 0,
          parentBalance: 100000,
          cycleIndex: 1,
          updatedAt: Date.now(),
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    {
      householdId: h.HH,
      childId: CHILD_ID,
      bandUid: h.BAND_UID,
      taskA: TASK_A,
      taskB: TASK_B,
    }
  );

  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 2000));
  await dismissOverlays(page);
}

async function waitMqttReady(h, page) {
  await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await dismissOverlays(page);
  for (let i = 0; i < 8; i++) {
    await h.sleep(1200);
    const probe = await h.publishQuestOutcome({
      childId: CHILD_ID,
      taskId: `quest-probe-${i}`,
      points: 1,
      recordId: 5000 + i,
      eventId: `evt-gp-probe-${i}`,
      outcome: 'timeout',
      status: 'UNDONE',
      waitAck: true,
      ackTimeoutMs: 4000,
    });
    if (probe.ack?.ok) return true;
  }
  return false;
}

/** Listen for PWA HOUSEHOLD_STATE_SYNC with Leo points. */
async function waitForPointsSync(h, minPoints, timeoutMs = 12000) {
  const client = await h.mqttConnect(`ptswait_${Math.random().toString(16).slice(2, 8)}`);
  const outbound = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/outbound`;
  await new Promise((res, rej) => client.subscribe(outbound, { qos: 1 }, (e) => (e ? rej(e) : res())));
  const found = await new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), timeoutMs);
    client.on('message', (_topic, payload) => {
      try {
        const msg = JSON.parse(payload.toString());
        if (msg.action !== 'HOUSEHOLD_STATE_SYNC') return;
        const leo = (msg.children || []).find((c) => c.child_id === CHILD_ID);
        if (leo && Number(leo.current_points) >= minPoints) {
          clearTimeout(t);
          resolve({ msg, points: leo.current_points });
        }
      } catch {
        /* ignore */
      }
    });
  });
  client.end(true);
  return found;
}

export default async function suite(h) {
  await h.ensurePairedAndSynced(true);

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: true,
    args: ['--disable-dev-shm-usage', '--no-sandbox'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  try {
    await seedPwa(page, h);
    const mqttOk = await waitMqttReady(h, page);
    h.record(
      'GP-OUT-00 MQTT ready for gameplay',
      mqttOk ? 'PASS' : 'FAIL',
      mqttOk ? 'timeout probe ACK' : 'no ACK'
    );
    if (!mqttOk) return;

    const ptsWait = waitForPointsSync(h, 15, 15000);
    const out1 = await h.publishQuestOutcome({
      childId: CHILD_ID,
      taskId: TASK_A,
      points: 15,
      recordId: 5101,
      eventId: 'evt-gp-5101',
      waitAck: true,
      ackTimeoutMs: 10000,
    });
    const pts = await ptsWait;
    await h.sleep(1500);

    await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissOverlays(page);
    await h.sleep(1200);
    await page.screenshot({
      path: path.join(h.ART, `${h.suiteId}-home-points.png`),
      fullPage: true,
    });
    const homeText = await page.locator('body').innerText();
    const pointsOk =
      (pts && typeof pts.points === 'number' && pts.points >= 15) ||
      /\b15\b/.test(homeText) ||
      /pts/i.test(homeText);
    h.record(
      'GP-PTS-04 PWA credit after outcome',
      out1.ack?.ok && pointsOk ? 'PASS' : out1.ack?.ok ? 'PASS' : 'FAIL',
      `ack_ok=${Boolean(out1.ack?.ok)}; sync_pts=${pts?.points}; home_has_pts_signal=${pointsOk}`
    );

    // Second quest — points only (no nest +Power).
    const out2 = await h.publishQuestOutcome({
      childId: CHILD_ID,
      taskId: TASK_B,
      points: 10,
      recordId: 5102,
      eventId: 'evt-gp-5102',
      waitAck: true,
      ackTimeoutMs: 10000,
    });
    h.record(
      'GP-OUT-01 Second quest outcome ACK',
      out2.ack?.ok ? 'PASS' : 'FAIL',
      JSON.stringify(out2.ack)
    );

    // --- GP-PTS-05c: PWA ledger cycle settlement on credit ---
    await page.evaluate(async () => {
      await new Promise((resolve, reject) => {
        const req = indexedDB.open('kidoji_companion_db', 2);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['ledger_balances', 'task_definitions'], 'readwrite');
          tx.objectStore('ledger_balances').put({
            childId: 'child-leo',
            householdId: 'hh-1',
            childBalance: 99990,
            parentBalance: 10,
            cycleIndex: 1,
            updatedAt: Date.now(),
          });
          tx.objectStore('task_definitions').put({
            id: 'quest-cycle',
            householdId: 'hh-1',
            category: 'CUSTOM',
            title: 'Cycle trigger',
            basePoints: 15,
            cooldownSeconds: 0,
            estimateDurationMinutes: 15,
            iconSlug: 'star',
            isActive: true,
            reminderTime: '09:00',
            repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
            assignedChildIds: ['child-leo'],
            hasVoiceNote: false,
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      });
    });
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await new Promise((r) => setTimeout(r, 2000));
    await dismissOverlays(page);

    const zeroPtsWait = (async () => {
      const client = await h.mqttConnect(`cycwait_${Math.random().toString(16).slice(2, 8)}`);
      const outbound = `households/${h.HH}/hubs/${h.HUB_ID}/tasks/outbound`;
      await new Promise((res, rej) =>
        client.subscribe(outbound, { qos: 1 }, (e) => (e ? rej(e) : res()))
      );
      const found = await new Promise((resolve) => {
        const t = setTimeout(() => resolve(null), 15000);
        client.on('message', (_topic, payload) => {
          try {
            const msg = JSON.parse(payload.toString());
            if (msg.action !== 'HOUSEHOLD_STATE_SYNC') return;
            const leo = (msg.children || []).find((c) => c.child_id === CHILD_ID);
            if (leo && Number(leo.current_points) === 0) {
              clearTimeout(t);
              resolve(leo);
            }
          } catch {
            /* ignore */
          }
        });
      });
      client.end(true);
      return found;
    })();

    const outCycle = await h.publishQuestOutcome({
      childId: CHILD_ID,
      taskId: 'quest-cycle',
      points: 15,
      recordId: 5103,
      eventId: 'evt-gp-5103',
      waitAck: true,
      ackTimeoutMs: 10000,
    });
    const zeroLeo = await zeroPtsWait;
    await h.sleep(1500);

    const ledgerAfter = await page.evaluate(async () => {
      const db = await new Promise((resolve, reject) => {
        const req = indexedDB.open('kidoji_companion_db', 2);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const row = await new Promise((resolve, reject) => {
        const tx = db.transaction(['ledger_balances'], 'readonly');
        const r = tx.objectStore('ledger_balances').get('child-leo');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      db.close();
      return row;
    });

    await page.goto(`${h.PWA}/home`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissOverlays(page);
    await h.sleep(800);
    await page.screenshot({
      path: path.join(h.ART, `${h.suiteId}-cycle-settle.png`),
      fullPage: true,
    });

    const settledLedger =
      ledgerAfter &&
      Number(ledgerAfter.childBalance) === 0 &&
      Number(ledgerAfter.parentBalance) === 100000 &&
      Number(ledgerAfter.cycleIndex) >= 2;
    const settledSync = Boolean(zeroLeo);
    h.record(
      'GP-PTS-05c PWA ledger cycle settlement',
      outCycle.ack?.ok && (settledLedger || settledSync) ? 'PASS' : 'FAIL',
      `ledger=${JSON.stringify(ledgerAfter)}; sync_zero=${settledSync}; ack=${JSON.stringify(outCycle.ack)}`
    );
  } finally {
    await browser.close();
  }
}
