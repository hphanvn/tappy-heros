/**
 * Shared helpers for system E2E suite plugins.
 * Prefer createHarness() so each runner invocation gets an isolated REPORT.
 */
import mqtt from 'mqtt';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// app/e2e/system → repository root
const ROOT = path.resolve(__dirname, '../../..');

const ART = process.env.SYSTEM_E2E_ART || path.join(ROOT, 'artifacts/system-e2e');
const DISPLAY = process.env.SYSTEM_E2E_DISPLAY || process.env.DISPLAY || ':99';
const PWA = process.env.SYSTEM_E2E_PWA_URL || 'http://127.0.0.1:5173';
const MQTT_WS = process.env.SYSTEM_E2E_MQTT_WS || 'ws://127.0.0.1:9001/mqtt';
const HUB_ID = process.env.HUB_SIM_HUB_ID || 'HF-HUB-SIMULATOR01';
const HH = process.env.HUB_SIM_HOUSEHOLD_ID || 'hh-1';
const BAND_UID = '04A1B2C3D4E5F6';
const HUB_LOG = path.join(ART, 'hub-sim.log');

export {
  ART,
  DISPLAY,
  PWA,
  MQTT_WS,
  HUB_ID,
  HH,
  BAND_UID,
  HUB_LOG,
  ROOT,
};

/**
 * @returns {object} harness with constants, helpers, mutable REPORT, and suiteId
 */
export function createHarness() {
  const OWNER = `pwa_e2e_${Date.now().toString(16)}`;
  const REPORT = [];
  /** Set by the runner before invoking a suite module. */
  let suiteId = '';

  const log = (m) => console.log(m);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const record = (id, status, detail) => {
    REPORT.push({ id, status, detail: String(detail) });
    log(`[${status}] ${id}: ${String(detail).split('\n')[0]}`);
  };

  function hubLog() {
    try {
      return fs.readFileSync(HUB_LOG, 'utf8');
    } catch {
      return '';
    }
  }
  function hubTail(n = 50) {
    return hubLog().trim().split('\n').slice(-n).join('\n');
  }
  function currentNonce() {
    const m = [...hubLog().matchAll(/nonce=([a-z0-9]+)/g)];
    return m.length ? m[m.length - 1][1] : '';
  }

  /** Latest on-glass unpair code from sim/native log (never published on MQTT). */
  function currentUnpairCode() {
    const m = [...hubLog().matchAll(/Unpair glass code \(test\): (\d{4})/g)];
    return m.length ? m[m.length - 1][1] : '';
  }

  function pressSimKey(key) {
    const r = spawnSync(
      'bash',
      [
        '-lc',
        `WID=$(xdotool search --name 'Tappy Heroes Hub Simulator' | head -1); ` +
          `test -n "$WID"; xdotool windowactivate --sync "$WID"; xdotool key --window "$WID" ${key}`,
      ],
      { env: { ...process.env, DISPLAY }, encoding: 'utf8' }
    );
    if (r.status !== 0) throw new Error(`pressSimKey ${key}: ${r.stderr || r.stdout}`);
  }

  function clickSimGlass(fx = 0.5, fy = 0.66) {
    spawnSync(
      'bash',
      [
        '-lc',
        `WID=$(xdotool search --name 'Tappy Heroes Hub Simulator' | head -1); ` +
          `xdotool windowactivate --sync "$WID"; ` +
          `eval $(xdotool getwindowgeometry --shell "$WID"); ` +
          `xdotool mousemove --window "$WID" $((WIDTH*${fx})) $((HEIGHT*${fy})) click 1`,
      ],
      { env: { ...process.env, DISPLAY }, encoding: 'utf8' }
    );
  }

  function shotSim(name) {
    const outPath = path.join(ART, name);
    const tmpPath = `/tmp/system-e2e-${name}`;
    const py = `
import os, shutil
os.environ['DISPLAY']=${JSON.stringify(DISPLAY)}
from Xlib import display, X
from PIL import Image
d=display.Display(); root=d.screen().root
def find(w):
  out=[]
  for c in w.query_tree().children:
    try: n=c.get_wm_name()
    except Exception: n=None
    if n and 'Tappy' in str(n): out.append(c)
    out.extend(find(c))
  return out
wins=find(root)
assert wins, 'no sim window'
w=wins[0]; g=w.get_geometry()
raw=w.get_image(0,0,g.width,g.height,X.ZPixmap,0xffffffff)
tmp=${JSON.stringify(tmpPath)}
Image.frombytes('RGB',(g.width,g.height),raw.data,'raw','BGRX').save(tmp)
shutil.copyfile(tmp, ${JSON.stringify(outPath)})
`;
    const r = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
    if (r.status !== 0) console.warn('shotSim failed', name, r.stderr || r.stdout);
    return outPath;
  }

  function mqttConnect(clientId) {
    return new Promise((resolve, reject) => {
      const client = mqtt.connect(MQTT_WS, {
        username: process.env.HUB_MQTT_USERNAME || 'sim',
        password: process.env.HUB_MQTT_PASSWORD || 'sim',
        clientId,
        reconnectPeriod: 0,
      });
      client.once('connect', () => resolve(client));
      client.once('error', reject);
      setTimeout(() => reject(new Error('mqtt timeout')), 10000);
    });
  }

  async function mqttClaim(nonce, clientId = OWNER) {
    const claimAs = clientId || OWNER;
    const client = await mqttConnect(`claim_${claimAs}`);
    const inbound = `households/${HH}/hubs/${HUB_ID}/tasks/inbound`;
    const admin = `households/${HH}/hubs/${HUB_ID}/admin`;
    await new Promise((res, rej) => client.subscribe(inbound, { qos: 1 }, (e) => (e ? rej(e) : res())));
    const requestId = `claim_${Date.now()}`;
    const ackP = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 6000);
      client.on('message', (_t, payload) => {
        try {
          const msg = JSON.parse(payload.toString());
          if (msg.action === 'HUB_CLAIM_ACK' && msg.request_id === requestId) {
            clearTimeout(t);
            resolve(msg);
          }
        } catch {
          /* ignore */
        }
      });
    });
    client.publish(
      admin,
      JSON.stringify({
        action: 'HUB_CLAIM',
        hub_id: HUB_ID,
        household_id: HH,
        client_id: claimAs,
        request_id: requestId,
        nonce,
        timestamp: Math.floor(Date.now() / 1000),
      }),
      { qos: 1 }
    );
    const ack = await ackP;
    client.end(true);
    return ack;
  }

  /**
   * Owner HUB_RELEASE: challenge (no code), confirm_code, or cancel.
   * @param {{ clientId?: string, confirmCode?: string, cancel?: boolean }} opts
   */
  async function mqttRelease(opts = {}) {
    const clientId = opts.clientId ?? OWNER;
    const client = await mqttConnect(`release_${Math.random().toString(16).slice(2, 8)}`);
    const inbound = `households/${HH}/hubs/${HUB_ID}/tasks/inbound`;
    const admin = `households/${HH}/hubs/${HUB_ID}/admin`;
    await new Promise((res, rej) =>
      client.subscribe(inbound, { qos: 1 }, (e) => (e ? rej(e) : res()))
    );
    const requestId = `release_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
    const ackP = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 8000);
      client.on('message', (_t, payload) => {
        try {
          const msg = JSON.parse(payload.toString());
          if (msg.action === 'HUB_RELEASE_ACK' && msg.request_id === requestId) {
            clearTimeout(t);
            resolve(msg);
          }
        } catch {
          /* ignore */
        }
      });
    });
    const body = {
      action: 'HUB_RELEASE',
      hub_id: HUB_ID,
      household_id: HH,
      client_id: clientId,
      request_id: requestId,
      timestamp: Math.floor(Date.now() / 1000),
    };
    if (opts.confirmCode) body.confirm_code = String(opts.confirmCode);
    if (opts.cancel) body.cancel = true;
    client.publish(admin, JSON.stringify(body), { qos: 1 });
    const ack = await ackP;
    client.end(true);
    return ack;
  }

  async function publishHousehold(opts = {}) {
    const client = await mqttConnect(`sync_${Math.random().toString(16).slice(2, 8)}`);
    const inbound = `households/${HH}/hubs/${HUB_ID}/tasks/inbound`;
    const outbound = `households/${HH}/hubs/${HUB_ID}/tasks/outbound`;
    await new Promise((res, rej) => client.subscribe(inbound, { qos: 1 }, (e) => (e ? rej(e) : res())));
    const now = Math.floor(Date.now() / 1000);
    const requestId = opts.requestId || `req_${now}_${Math.random().toString(16).slice(2, 6)}`;
    const configVersion = opts.configVersion ?? now % 100000;
    const leoQuests =
      opts.leoQuests ??
      [
        {
          quest_id: 'quest-brush',
          quest_name: 'Brush teeth',
          points: 15,
          start_time: opts.due ? now - 10 : now + 3600,
          repeat_weekdays: 127,
          tz_offset_minutes: 0,
          estimate_duration_minutes: opts.due ? 2 : 15,
          has_voice_note: false,
          is_completed: Boolean(opts.completed),
        },
      ];
    const children = opts.children || [
      {
        child_id: 'child-leo',
        name: 'Leo',
        current_points: opts.points || 0,
        next_reward_name: 'Mystery Reward',
        hero_type: 'dragon',
        active_hero_slug: 'dragon',
        hero_stage: 1,
        quest_band_uid: BAND_UID,
        quests: leoQuests,
      },
    ];
    const body = {
      action: 'HOUSEHOLD_STATE_SYNC',
      schema_version: 3,
      version: 3,
      config_version: configVersion,
      client_id: OWNER,
      request_id: requestId,
      expect_ack: true,
      timestamp: now,
      children,
      ...(opts.weekendBoss ? { weekend_boss: opts.weekendBoss } : {}),
    };
    const ackP = new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), 7000);
      client.on('message', (_t, payload) => {
        try {
          const msg = JSON.parse(payload.toString());
          if (msg.action === 'HOUSEHOLD_STATE_SYNC_ACK' && msg.request_id === requestId) {
            clearTimeout(t);
            resolve(msg);
          }
        } catch {
          /* ignore */
        }
      });
    });
    client.publish(outbound, JSON.stringify(body), { qos: 1 });
    const ack = await ackP;
    client.end(true);
    return { ack, body };
  }

  async function ensurePairedAndSynced(seedQuests = true) {
    const logLenBefore = hubLog().length;
    pressSimKey('p');
    await sleep(400);
    let nonce = null;
    for (let i = 0; i < 25; i++) {
      const slice = hubLog().slice(logLenBefore);
      const m = [...slice.matchAll(/nonce=([a-z0-9]+)/g)];
      if (m.length) {
        nonce = m[m.length - 1][1];
        break;
      }
      await sleep(200);
    }
    if (!nonce) nonce = currentNonce();
    if (!nonce) throw new Error('no claim nonce in hub log');
    let claimAck = await mqttClaim(nonce);
    // If hub was left paired to another client ID (from a prior PWA suite),
    // forget phone from glass ('u') to reset owner and re-claim cleanly as OWNER.
    if (claimAck?.reason === 'already_paired') {
      const logLenBeforeU = hubLog().length;
      pressSimKey('u');
      await sleep(500);
      let nonceU = null;
      for (let i = 0; i < 25; i++) {
        const slice = hubLog().slice(logLenBeforeU);
        const m = [...slice.matchAll(/nonce=([a-z0-9]+)/g)];
        if (m.length) {
          nonceU = m[m.length - 1][1];
          break;
        }
        await sleep(200);
      }
      if (!nonceU) nonceU = currentNonce();
      if (nonceU) {
        claimAck = await mqttClaim(nonceU);
      }
    }
    const paired =
      claimAck?.ok === true ||
      /HUB_CLAIM ok|claimed|already_owner/.test(hubTail(40));
    if (!paired) throw new Error(`claim failed: ${JSON.stringify(claimAck)}`);
    if (seedQuests) {
      const sync = await publishHousehold({ configVersion: 1 });
      if (!sync.ack?.ok) throw new Error(`seed sync failed: ${JSON.stringify(sync.ack)}`);
      await sleep(600);
    }
    return claimAck;
  }

  /** Build a wire-format quest object for HOUSEHOLD_STATE_SYNC. */
  function makeQuest(overrides = {}) {
    const now = Math.floor(Date.now() / 1000);
    return {
      quest_id: overrides.quest_id ?? 'quest-brush',
      quest_name: overrides.quest_name ?? 'Brush teeth',
      points: overrides.points ?? 15,
      start_time: overrides.start_time ?? now + 3600,
      repeat_weekdays: overrides.repeat_weekdays ?? 127,
      tz_offset_minutes: overrides.tz_offset_minutes ?? 0,
      estimate_duration_minutes: overrides.estimate_duration_minutes ?? 15,
      has_voice_note: Boolean(overrides.has_voice_note),
      is_completed: Boolean(overrides.is_completed),
      ...(overrides.voice_note_id ? { voice_note_id: overrides.voice_note_id } : {}),
      ...(overrides.voice_cdn_url ? { voice_cdn_url: overrides.voice_cdn_url } : {}),
      // Forward-compat: hub ignores unknown evolution today; evo-* suites assert ACK.
      ...(overrides.evolution ? { evolution: overrides.evolution } : {}),
    };
  }

  /** Wire-format evolution block for HOUSEHOLD_STATE_SYNC quests[].evolution */
  function makeEvolution(overrides = {}) {
    const status = overrides.status ?? 'ready';
    const base = {
      schema_version: overrides.schema_version ?? 1,
      status,
      class_id: overrides.class_id ?? 'WARRIOR',
      class_label: overrides.class_label ?? 'Knight',
      manifest_version: overrides.manifest_version ?? 1,
      congrats_line: overrides.congrats_line ?? 'Quest complete!',
      plate: overrides.plate ?? { w: 160, h: 240, cf: 'RGB565' },
    };
    if (status === 'generating' || status === 'failed' || status === 'rejected') {
      return { ...base, ...(overrides.assets ? { assets: overrides.assets } : {}) };
    }
    // Merge asset overrides so suites that customize l1/geared keep congrats_wav.
    const defaultAssets = {
      l1: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest/v1/l1.bin',
        sha256: 'a'.repeat(64),
        bytes: 76814,
      },
      geared: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest/v1/geared.bin',
        sha256: 'b'.repeat(64),
        bytes: 76814,
      },
      congrats_wav: {
        url: 'https://cdn.kiddoji.com/evo/hh-1/child-leo/quest/v1/congrats.wav',
        sha256: 'c'.repeat(64),
        bytes: 32000,
        sample_rate: 16000,
        channels: 1,
      },
    };
    const assets = {
      ...defaultAssets,
      ...(overrides.assets || {}),
      congrats_wav:
        overrides.assets?.congrats_wav === null
          ? undefined
          : {
              ...defaultAssets.congrats_wav,
              ...(overrides.assets?.congrats_wav || {}),
            },
    };
    if (assets.congrats_wav === undefined) delete assets.congrats_wav;
    return {
      ...base,
      ...(overrides.in_collection !== undefined
        ? { in_collection: overrides.in_collection }
        : {}),
      assets,
    };
  }

  /** Wire-format child snapshot (Leo defaults). */
  function makeChild(overrides = {}) {
    return {
      child_id: overrides.child_id ?? 'child-leo',
      name: overrides.name ?? 'Leo',
      current_points: overrides.current_points ?? overrides.points ?? 0,
      next_reward_name: overrides.next_reward_name ?? 'Mystery Reward',
      hero_type: overrides.hero_type ?? 'dragon',
      active_hero_slug: overrides.active_hero_slug ?? 'dragon',
      hero_stage: overrides.hero_stage ?? 1,
      quest_band_uid: overrides.quest_band_uid ?? BAND_UID,
      quests: overrides.quests ?? [makeQuest()],
    };
  }

  /** Wire-format weekend_boss object. */
  function makeWeekendBoss(overrides = {}) {
    const now = Math.floor(Date.now() / 1000);
    return {
      id: overrides.id ?? 'messy-e2e-week',
      name: overrides.name ?? 'Messy Monster',
      episode_title: overrides.episode_title ?? 'Sock Avalanche',
      episode_tagline: overrides.episode_tagline ?? 'Team up!',
      hp: overrides.hp ?? 5000,
      hp_max: overrides.hp_max ?? 5000,
      combo_active: overrides.combo_active !== false,
      active_until: overrides.active_until ?? now + 86400,
      ...(overrides.combo_quest_id
        ? { combo_quest_id: overrides.combo_quest_id }
        : { combo_quest_id: 'quest-combo' }),
      ...(overrides.assignee_ids
        ? { assignee_ids: overrides.assignee_ids }
        : { assignee_ids: ['child-leo', 'child-mia'] }),
      ...(overrides.defeated_at ? { defeated_at: overrides.defeated_at } : {}),
    };
  }

  /**
   * Publish AUDIT_RECONCILIATION on points/reconcile (silent hub balance update).
   */
  async function publishReconcile(opts = {}) {
    const client = await mqttConnect(`rec_${Math.random().toString(16).slice(2, 8)}`);
    const topic = `households/${HH}/hubs/${HUB_ID}/points/reconcile`;
    const now = Math.floor(Date.now() / 1000);
    const body = {
      action: 'AUDIT_RECONCILIATION',
      reconciliation_id: opts.reconciliationId ?? `rec_${now}`,
      timestamp: now,
      child_id: opts.childId ?? 'child-leo',
      revocations: opts.revocations ?? [
        {
          task_id: opts.taskId ?? 'quest-brush',
          deduct_points: opts.deductPoints ?? 15,
          reason: opts.reason ?? 'E2E undo',
        },
      ],
      authoritative_child_balance: opts.childBalance ?? 0,
      authoritative_parent_balance: opts.parentBalance ?? 100000,
      cycle_index: opts.cycleIndex ?? 1,
      client_id: OWNER,
    };
    client.publish(topic, JSON.stringify(body), { qos: 1 });
    await sleep(800);
    client.end(true);
    return { body };
  }

  /** Wait until hub log matches regex (or timeout). */
  async function waitForHubLog(pattern, timeoutMs = 8000) {
    const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (re.test(hubLog())) return true;
      await sleep(150);
    }
    return false;
  }

  /**
   * Wait until hub log *after* `markLen` matches regex.
   * Use after a prior event already left the same pattern in the full log
   * (e.g. second kid's Quest outcome after the first).
   */
  async function waitForHubLogSince(pattern, markLen, timeoutMs = 8000) {
    const re = pattern instanceof RegExp ? pattern : new RegExp(pattern);
    const start = Date.now();
    const mark = Math.max(0, Number(markLen) || 0);
    while (Date.now() - start < timeoutMs) {
      if (re.test(hubLog().slice(mark))) return true;
      await sleep(150);
    }
    return false;
  }

  /**
   * Publish a QUEST_OUTCOME-shaped payload on tasks/inbound (same shape as hub firmware).
   * Optionally waits for QUEST_OUTCOME_ACK on outbound.
   */
  async function publishQuestOutcome(opts = {}) {
    const client = await mqttConnect(`qout_${Math.random().toString(16).slice(2, 8)}`);
    const inbound = `households/${HH}/hubs/${HUB_ID}/tasks/inbound`;
    const outbound = `households/${HH}/hubs/${HUB_ID}/tasks/outbound`;
    const cmdTopic = `households/${HH}/hubs/${HUB_ID}/cmd`;
    const waitAck = opts.waitAck !== false;
    if (waitAck) {
      await new Promise((res, rej) => client.subscribe([outbound, cmdTopic], { qos: 1 }, (e) => (e ? rej(e) : res())));
    }
    const now = Math.floor(Date.now() / 1000);
    const recordId = opts.recordId ?? Math.floor(Math.random() * 9000) + 100;
    const eventId = opts.eventId ?? `evt-qout-${recordId}`;
    const outcome = opts.outcome ?? 'completed';
    const isTimeout = outcome === 'timeout';
    const body = {
      event_id: eventId,
      record_id: recordId,
      hub_id: HUB_ID,
      child_id: opts.childId ?? 'child-leo',
      task_id: opts.taskId ?? 'quest-brush',
      nfc_uid: opts.nfcUid ?? BAND_UID,
      timestamp: opts.timestamp ?? now,
      points_awarded: opts.points ?? 15,
      outcome,
      status: opts.status ?? (isTimeout ? 'UNDONE' : 'COMPLETED'),
      anti_cheat_passed: opts.antiCheatPassed !== false,
    };
    const ackP = waitAck
      ? new Promise((resolve) => {
          const t = setTimeout(() => resolve(null), opts.ackTimeoutMs ?? 8000);
          client.on('message', (_t, payload) => {
            try {
              const msg = JSON.parse(payload.toString());
              if (msg.action === 'QUEST_OUTCOME_ACK' && Number(msg.record_id) === recordId) {
                clearTimeout(t);
                resolve(msg);
              }
            } catch {
              /* ignore */
            }
          });
        })
      : Promise.resolve(null);
    client.publish(inbound, JSON.stringify(body), { qos: 1 });
    const ack = await ackP;
    client.end(true);
    return { body, ack, recordId, eventId };
  }

  const h = {
    ART,
    DISPLAY,
    PWA,
    MQTT_WS,
    HUB_ID,
    HH,
    BAND_UID,
    OWNER,
    HUB_LOG,
    ROOT,
    REPORT,
    log,
    sleep,
    record,
    hubLog,
    hubTail,
    currentNonce,
    currentUnpairCode,
    pressSimKey,
    clickSimGlass,
    shotSim,
    mqttConnect,
    mqttClaim,
    mqttRelease,
    publishHousehold,
    ensurePairedAndSynced,
    makeQuest,
    makeEvolution,
    makeChild,
    makeWeekendBoss,
    waitForHubLog,
    waitForHubLogSince,
    publishQuestOutcome,
    publishReconcile,
    get suiteId() {
      return suiteId;
    },
    set suiteId(v) {
      suiteId = String(v || '');
    },
    /** Alias used by screenshot naming in suites. */
    get SUITE() {
      return suiteId;
    },
  };

  return h;
}
