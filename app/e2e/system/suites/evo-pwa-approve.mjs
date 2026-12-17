/**
 * Evolution PWA Approve → hub receives ready evolution on HOUSEHOLD_STATE_SYNC (E1 UI).
 */
const CHILD_ID = 'child-leo';
const TASK_ID = 'quest-evo-approve';

async function dismissOverlays(page) {
  await page.evaluate(() => {
    document.querySelectorAll('.fixed.inset-0').forEach((el) => {
      if (el instanceof HTMLElement) el.style.display = 'none';
    });
  });
}

export default async function suite(h) {
  await h.ensurePairedAndSynced(true);

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();

  try {
    await page.goto(h.PWA, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate(
      ({ owner, hubId }) => {
        localStorage.setItem('tappyheroes.clientId', owner);
        localStorage.setItem('tappyheroes.pairedHubId', hubId);
        localStorage.setItem('tappyheroes.hubId', hubId);
      },
      { owner: h.OWNER, hubId: h.HUB_ID }
    );

    await page.evaluate(
      async ({ householdId, childId, taskId, bandUid }) => {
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
        ].filter((n) => db.objectStoreNames.contains(n));
        await new Promise((resolve, reject) => {
          const tx = db.transaction(stores, 'readwrite');
          for (const n of stores) tx.objectStore(n).clear();
          tx.objectStore('households').put({ id: householdId, name: 'Evo Home' });
          tx.objectStore('child_profiles').put({
            id: childId,
            householdId,
            localNickname: 'Leo',
            ageBracket: 'PRIMARY_6_8',
            activeHeroSlug: 'dragon',
            questBandUid: bandUid,
            heroStage: 1,
            createdAt: Date.now(),
          });
          tx.objectStore('ledger_balances').put({
            childId,
            householdId,
            childBalance: 0,
            parentBalance: 100000,
            cycleIndex: 1,
            updatedAt: Date.now(),
          });
          tx.objectStore('quest_bands').put({
            uid: bandUid,
            householdId,
            assignedChildId: childId,
            label: 'Leo band',
          });
          const now = Date.now();
          tx.objectStore('task_definitions').put({
            id: taskId,
            householdId,
            category: 'RESPONSIBILITY',
            title: 'Make the bed',
            assignedChildIds: [childId],
            basePoints: 20,
            estimateDurationMinutes: 10,
            reminderTime: '08:00',
            repeatWeekdays: [1, 2, 3, 4, 5],
            createdAt: now,
            updatedAt: now,
            evolutionByChildId: {
              [childId]: {
                status: 'awaiting_approval',
                jobId: 'job-evo-approve',
                classId: 'WARRIOR',
                classLabel: 'Knight',
                congratsLine: 'Knight ready!',
                updatedAt: now,
                facePurgedAt: now,
                manifest: {
                  schemaVersion: 1,
                  status: 'ready',
                  classId: 'WARRIOR',
                  classLabel: 'Knight',
                  manifestVersion: 1,
                  congratsLine: 'Knight ready!',
                  plate: { w: 160, h: 240, cf: 'RGB565' },
                  assets: {
                    l1: {
                      url: `https://cdn.kiddoji.com/evo/${householdId}/${childId}/${taskId}/v1/l1.bin`,
                      sha256: 'a'.repeat(64),
                      bytes: 20000,
                    },
                    geared: {
                      url: `https://cdn.kiddoji.com/evo/${householdId}/${childId}/${taskId}/v1/geared.bin`,
                      sha256: 'b'.repeat(64),
                      bytes: 20000,
                    },
                    congratsWav: {
                      url: `https://cdn.kiddoji.com/evo/${householdId}/${childId}/${taskId}/v1/congrats.wav`,
                      sha256: 'c'.repeat(64),
                      bytes: 8000,
                      sample_rate: 16000,
                      channels: 1,
                    },
                  },
                },
              },
            },
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      },
      {
        householdId: h.HH,
        childId: CHILD_ID,
        taskId: TASK_ID,
        bandUid: h.BAND_UID,
      }
    );

    await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissOverlays(page);
    await page.goto(`${h.PWA}/quests`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dismissOverlays(page);
    await h.sleep(1000);

    const title = page.getByText('Make the bed').first();
    if (await title.isVisible().catch(() => false)) {
      await title.click();
      await h.sleep(500);
    }

    // Open AdventureArtModal via the quest card's "Review look" button or header sparkle badge
    const reviewBtn = page.getByRole('button', { name: /Review look|Review Art|Review/i }).first();
    const sparkleBtn = page.locator('button[data-testid="review-look-btn"], button[title*="art"], button[title*="Approve"]').first();
    if (await reviewBtn.isVisible().catch(() => false)) {
      await reviewBtn.click();
      await h.sleep(600);
    } else if (await sparkleBtn.isVisible().catch(() => false)) {
      await sparkleBtn.click();
      await h.sleep(600);
    }

    const approve = page.locator('button[data-testid="adventure-art-approve-btn"], button[aria-label="Approve"]')
      .or(page.getByRole('button', { name: /^(Approve|Use this)$/i })).first();
    await approve.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    const approveReady = await approve.isVisible().catch(() => false);
    h.record(
      'EV-UI-Approve Approve control visible',
      approveReady ? 'PASS' : 'FAIL',
      `approveReady=${approveReady}`
    );

    if (approveReady) {
      await approve.click();
      await h.sleep(1500);
    }

    const synced =
      (await h.waitForHubLog(
        /META_CACHED|QUEST_PENDING_ASSETS|QUEST_L1_READY|HOUSEHOLD_STATE_SYNC applied/i,
        12000
      )) || /META_CACHED|QUEST_L1_READY|HOUSEHOLD_STATE_SYNC applied/i.test(h.hubTail(100));
    const evoReady =
      (await h.waitForHubLog(/quest-evo-approve|META_CACHED/i, 8000)) ||
      /quest-evo-approve|META_CACHED/i.test(h.hubTail(120));
    h.record(
      'EV-UI-Approve Approve → hub sync evolution ready',
      approveReady && synced && evoReady ? 'PASS' : 'FAIL',
      `synced=${synced}; evoReady=${evoReady}; ${h.hubTail(16)}`
    );

    await page.screenshot({
      path: `${h.ART}/${h.suiteId}-after-approve.png`,
      fullPage: true,
    });
  } finally {
    await browser.close();
  }
}
