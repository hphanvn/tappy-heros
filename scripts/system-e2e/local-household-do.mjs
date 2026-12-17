#!/usr/bin/env node
/**
 * @file local-household-do.mjs
 * @description Zero-dependency local HTTP + RFC 6455 WebSocket server running the exact
 * `HouseholdCoordinatorCore` logic from `app/workers/householdCoordinatorCore.mjs`.
 * Used for local dev (`vite.config.ts` proxy) and CI system-e2e without Cloudflare credentials.
 */

import http from 'node:http';
import crypto from 'node:crypto';
import {
  HouseholdCoordinatorCore,
  createMemoryHouseholdStorage,
} from '../../app/workers/householdCoordinatorCore.mjs';

const PORT = Number(process.env.HOUSEHOLD_DO_PORT || 8788);
const HOST = process.env.HOUSEHOLD_DO_HOST || '127.0.0.1';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_WS_PAYLOAD_BYTES = 2 * 1024 * 1024;

let mqttBridgeReady = false;

/** Map<hubId, { core, sockets: Set<WsConn>, alarmTimer }> */
const coordinators = new Map();

function getOrCreateCoordinator(hubId) {
  const key = String(hubId || '').trim().toUpperCase();
  let entry = coordinators.get(key);
  if (!entry) {
    entry = {
      hubId: key,
      core: new HouseholdCoordinatorCore({
        storage: createMemoryHouseholdStorage(),
      }),
      sockets: new Set(),
      alarmTimer: null,
    };
    coordinators.set(key, entry);
  }
  return entry;
}

function encodeWsFrame(opcode, payloadBuf) {
  const data = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf), 'utf8');
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

function attachRfc6455Socket(socket, meta, onTextMessage, onClosed) {
  let recvBuf = Buffer.alloc(0);
  let fragOpcode = 0;
  let fragChunks = [];
  let closed = false;

  const sendText = (str) => {
    if (closed || socket.destroyed) return;
    try {
      socket.write(encodeWsFrame(0x1, Buffer.from(str, 'utf8')));
    } catch {
      /* closed */
    }
  };

  const close = (code = 1000, reason = '') => {
    if (closed) return;
    closed = true;
    try {
      const reasonBuf = Buffer.from(String(reason).slice(0, 120), 'utf8');
      const payload = Buffer.alloc(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      socket.end(encodeWsFrame(0x8, payload));
    } catch {
      socket.destroy();
    }
    onClosed(conn);
  };

  const conn = {
    ...meta,
    sendText,
    close,
  };

  socket.on('data', (chunk) => {
    recvBuf = Buffer.concat([recvBuf, chunk]);
    while (recvBuf.length >= 2) {
      const b0 = recvBuf[0];
      const b1 = recvBuf[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (recvBuf.length < 4) return;
        payloadLen = recvBuf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (recvBuf.length < 10) return;
        const big = recvBuf.readBigUInt64BE(2);
        if (big > BigInt(MAX_WS_PAYLOAD_BYTES)) {
          close(1009, 'message_too_big');
          return;
        }
        payloadLen = Number(big);
        offset = 10;
      }

      if (payloadLen > MAX_WS_PAYLOAD_BYTES) {
        close(1009, 'message_too_big');
        return;
      }

      const maskLen = masked ? 4 : 0;
      const totalLen = offset + maskLen + payloadLen;
      if (recvBuf.length < totalLen) return;

      let payload = recvBuf.subarray(offset + maskLen, totalLen);
      if (masked) {
        const mask = recvBuf.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          unmasked[i] = payload[i] ^ mask[i & 3];
        }
        payload = unmasked;
      }
      recvBuf = recvBuf.subarray(totalLen);

      if (opcode === 0x8) {
        close(1000, 'normal');
        return;
      }
      if (opcode === 0x9) {
        if (!closed && !socket.destroyed) {
          socket.write(encodeWsFrame(0xA, payload));
        }
        continue;
      }
      if (opcode === 0xA) {
        continue;
      }
      if (opcode === 0x0) {
        fragChunks.push(payload);
        if (fin) {
          const combined = Buffer.concat(fragChunks);
          fragChunks = [];
          if (fragOpcode === 0x1) onTextMessage(conn, combined.toString('utf8'));
          fragOpcode = 0;
        }
      } else {
        if (!fin) {
          fragOpcode = opcode;
          fragChunks = [payload];
        } else if (opcode === 0x1) {
          onTextMessage(conn, payload.toString('utf8'));
        }
      }
    }
  });

  socket.on('close', () => {
    if (!closed) {
      closed = true;
      onClosed(conn);
    }
  });
  socket.on('error', () => {
    if (!closed) {
      closed = true;
      onClosed(conn);
    }
  });

  return conn;
}

function syncSessions(entry) {
  entry.core.syncActiveSessions(
    Array.from(entry.sockets).map((s) => ({
      sessionId: s.sessionId,
      parentId: s.parentId,
      seat: s.seat,
      connectedAt: s.connectedAt,
    }))
  );
}

function broadcast(entry, msg, filterFn = null) {
  const raw = JSON.stringify(msg);
  for (const s of entry.sockets) {
    if (filterFn && !filterFn(s)) continue;
    s.sendText(raw);
  }
}

function broadcastPresence(entry) {
  syncSessions(entry);
  broadcast(entry, {
    type: 'PRESENCE_UPDATE',
    presence: entry.core.getPresenceSummary(),
  });
}

function armAlarm(entry) {
  if (entry.alarmTimer) {
    clearTimeout(entry.alarmTimer);
    entry.alarmTimer = null;
  }
  const next = entry.core.nextAlarmAt();
  if (!next) return;
  const delay = Math.max(10, next - Date.now());
  entry.alarmTimer = setTimeout(() => {
    entry.alarmTimer = null;
    syncSessions(entry);
    const res = entry.core.checkAlarm();
    armAlarm(entry);
    if (res.expiredEvt) {
      broadcastPresence(entry);
    }
  }, delay);
  entry.alarmTimer.unref?.();
}

function revokeParents(entry, parentIds, reason) {
  if (!parentIds || parentIds.length === 0) return;
  const set = new Set(parentIds);
  for (const s of Array.from(entry.sockets)) {
    if (set.has(s.parentId)) {
      s.sendText(JSON.stringify({ type: 'SEAT_REVOKED', reason }));
      s.close(4001, reason || 'seat_revoked');
    }
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 4 * 1024 * 1024) {
        reject(new Error('body_too_large'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, body, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(body));
}

function handleWsMessage(entry, conn, text) {
  if (text === 'ping') {
    conn.sendText('pong');
    return;
  }
  syncSessions(entry);
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return;
  }
  const reqId = msg.reqId || null;
  const reply = (payload) => {
    conn.sendText(JSON.stringify({ ...payload, ...(reqId ? { reqId } : {}) }));
  };

  switch (msg.type) {
    case 'PING':
      reply({ type: 'PONG', ts: Date.now() });
      break;
    case 'LOCK_ACQUIRE': {
      const res = entry.core.acquireLock({
        parentId: conn.parentId,
        sessionId: conn.sessionId,
        reason: msg.reason,
      });
      armAlarm(entry);
      reply({ type: 'LOCK_RESULT', ...res });
      if (res.ok || res.expiredEvt) broadcastPresence(entry);
      break;
    }
    case 'LOCK_HEARTBEAT': {
      const res = entry.core.heartbeatLock({
        parentId: conn.parentId,
        sessionId: conn.sessionId,
        lockEpoch: msg.lockEpoch,
      });
      armAlarm(entry);
      reply({ type: 'LOCK_HEARTBEAT_RESULT', ...res });
      if (!res.ok && res.expiredEvt) broadcastPresence(entry);
      break;
    }
    case 'LOCK_RELEASE': {
      const res = entry.core.releaseLock({
        parentId: conn.parentId,
        sessionId: conn.sessionId,
        lockEpoch: msg.lockEpoch,
      });
      armAlarm(entry);
      reply({ type: 'LOCK_RELEASE_RESULT', ...res });
      if (res.ok) broadcastPresence(entry);
      break;
    }
    case 'LOCK_TAKEOVER': {
      const res = entry.core.takeoverLock({
        parentId: conn.parentId,
        sessionId: conn.sessionId,
        reason: msg.reason,
      });
      armAlarm(entry);
      reply({ type: 'LOCK_RESULT', ...res });
      if (res.ok) {
        if (res.revokedHolder) {
          broadcast(
            entry,
            { type: 'LOCK_REVOKED', ...res.revokedHolder },
            (s) => s.sessionId === res.revokedHolder.sessionId
          );
        }
        broadcastPresence(entry);
      }
      break;
    }
    case 'COMMIT_OP': {
      const res = entry.core.commitOp({
        parentId: conn.parentId,
        sessionId: conn.sessionId,
        lockEpoch: msg.lockEpoch,
        baseStateRev: msg.baseStateRev,
        op: msg.op,
      });
      armAlarm(entry);
      reply({ type: 'COMMIT_RESULT', ...res });
      if (res.ok) {
        broadcast(entry, {
          type: 'STATE_PATCH',
          stateRev: res.stateRev,
          lockEpoch: res.lockEpoch,
          actorParentId: conn.parentId,
          delta: res.delta,
        });
      }
      break;
    }
    case 'INGEST_HUB_OUTCOME': {
      const res = entry.core.ingestHubOutcome({
        actorParentId: conn.parentId,
        ...msg.outcome,
      });
      reply({ type: 'OUTCOME_RESULT', ...res });
      if (res.ok && !res.duplicate && res.delta) {
        broadcast(entry, {
          type: 'STATE_PATCH',
          stateRev: res.stateRev,
          lockEpoch: res.lockEpoch,
          actorParentId: conn.parentId,
          delta: res.delta,
          petEvent: res.petEvent || null,
        });
      }
      break;
    }
    case 'SYNC_SINCE': {
      const res = entry.core.getEventsSince(msg.sinceRev || 0);
      if (res.needsSnapshot) {
        reply({ type: 'STATE_SNAPSHOT', ...entry.core.getSnapshot() });
      } else {
        reply({ type: 'SYNC_EVENTS', ...res });
      }
      break;
    }
    default:
      reply({ type: 'ERROR', reason: 'unknown_message_type' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  if (url.pathname === '/health') {
    sendJson(res, { ok: true, coordinators: coordinators.size });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/__test/reset') {
    const hubId = url.searchParams.get('hubId');
    if (hubId) {
      const key = hubId.trim().toUpperCase();
      const entry = coordinators.get(key);
      if (entry) {
        for (const s of Array.from(entry.sockets)) s.close(1000, 'test_reset');
        if (entry.alarmTimer) clearTimeout(entry.alarmTimer);
        coordinators.delete(key);
      }
    } else {
      for (const entry of coordinators.values()) {
        for (const s of Array.from(entry.sockets)) s.close(1000, 'test_reset');
        if (entry.alarmTimer) clearTimeout(entry.alarmTimer);
      }
      coordinators.clear();
    }
    sendJson(res, { ok: true });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/internal/hub-event') {
    const expectedSecret = process.env.EMQX_WEBHOOK_SECRET || '';
    if (expectedSecret && req.headers['x-webhook-secret'] !== expectedSecret) {
      sendJson(res, { ok: false, reason: 'unauthorized' }, 401);
      return;
    }
    let eventBody = {};
    try {
      eventBody = await readJsonBody(req);
    } catch (err) {
      sendJson(res, { ok: false, reason: err instanceof Error ? err.message : 'bad_json' }, 400);
      return;
    }
    const targetHub = String(eventBody.hubId || eventBody.hub_id || '').trim().toUpperCase();
    if (!targetHub) {
      sendJson(res, { ok: false, reason: 'missing_hub_id' }, 400);
      return;
    }
    const hubEntry = getOrCreateCoordinator(targetHub);
    syncSessions(hubEntry);
    const out = hubEntry.core.applyHubStateEvent({
      hubId: targetHub,
      state: eventBody.state,
      paired: eventBody.paired,
      pairEpoch: eventBody.pairEpoch || eventBody.pair_epoch || '',
      claimVerifier: eventBody.claimVerifier || eventBody.claim_verifier || '',
      seat0Hash: eventBody.seat0Hash || eventBody.seat0_hash || '',
    });
    if (out.ok && Array.isArray(out.revokedParentIds) && out.revokedParentIds.length > 0) {
      revokeParents(hubEntry, out.revokedParentIds, out.reason || 'hub_reset');
      broadcastPresence(hubEntry);
      armAlarm(hubEntry);
    }
    sendJson(res, out, out.status || 200);
    return;
  }

  const m = url.pathname.match(/^\/api\/household\/([^/]+)(\/.*)?$/);
  if (!m) {
    sendJson(res, { ok: false, reason: 'not_found' }, 404);
    return;
  }
  const hubId = decodeURIComponent(m[1]).trim().toUpperCase();
  const subPath = m[2] || '/';
  const entry = getOrCreateCoordinator(hubId);
  syncSessions(entry);

  let body = {};
  if (req.method === 'POST') {
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, { ok: false, reason: err instanceof Error ? err.message : 'bad_json' }, 400);
      return;
    }
  }

  if (req.method === 'GET' && subPath === '/session-status') {
    const out = entry.core.getSessionStatus({
      bearerToken: req.headers.authorization || '',
      pairEpoch: url.searchParams.get('pairEpoch') || '',
    });
    sendJson(res, out, out.status || (out.ok ? 200 : 401));
    return;
  }

  if (req.method === 'POST' && subPath === '/internal/hub-event') {
    const expectedSecret = process.env.EMQX_WEBHOOK_SECRET || '';
    if (expectedSecret && req.headers['x-internal-webhook-secret'] !== expectedSecret) {
      sendJson(res, { ok: false, reason: 'unauthorized' }, 401);
      return;
    }
    const out = entry.core.applyHubStateEvent({
      hubId: body.hubId || body.hub_id || hubId,
      state: body.state,
      paired: body.paired,
      pairEpoch: body.pairEpoch || body.pair_epoch || '',
      claimVerifier: body.claimVerifier || body.claim_verifier || '',
      seat0Hash: body.seat0Hash || body.seat0_hash || '',
    });
    if (out.ok && Array.isArray(out.revokedParentIds) && out.revokedParentIds.length > 0) {
      revokeParents(entry, out.revokedParentIds, out.reason || 'hub_reset');
      broadcastPresence(entry);
      armAlarm(entry);
    }
    sendJson(res, out, out.status || 200);
    return;
  }

  if (req.method === 'POST' && subPath === '/bootstrap') {
    const authHeader = req.headers.authorization || '';
    const out = entry.core.bootstrapPrimary({
      hubId,
      householdId: body.householdId || 'hh-1',
      householdGen: body.householdGen || 1,
      parentId: body.parentId,
      displayName: body.displayName,
      initialSnapshot: body.initialSnapshot || null,
      reclaim: Boolean(body.reclaim),
      resetEntities: Boolean(body.resetEntities),
      verifiedClaim: Boolean(body.verifiedClaim),
      bearerToken: authHeader.replace(/^Bearer\s+/i, '').trim() || body.authToken || null,
      pairEpoch: body.pairEpoch || body.pair_epoch || '',
      hubCmdKey: body.hubCmdKey || body.hub_cmd_key || '',
      recoveryCode: body.recoveryCode || body.recovery_code || '',
      requireHubAttestation: Boolean(mqttBridgeReady),
    });
    if (out.ok && Array.isArray(out.revokedParentIds) && out.revokedParentIds.length > 0) {
      revokeParents(entry, out.revokedParentIds, 'reclaimed');
      broadcastPresence(entry);
      armAlarm(entry);
    }
    sendJson(res, out, out.status || (out.ok ? 200 : 400));
    return;
  }

  if (req.method === 'POST' && subPath === '/tokens/redeem') {
    const out = entry.core.redeemSurfaceLink({
      code: body.code,
      deviceLabel: body.deviceLabel || 'Home Screen App',
    });
    if (out.ok) broadcastPresence(entry);
    sendJson(res, out, out.status || (out.ok ? 200 : 400));
    return;
  }

  if (req.method === 'POST' && subPath === '/join') {
    const authHeader = req.headers.authorization || '';
    const out = entry.core.joinCoParent({
      inviteNonce: body.inviteNonce || body.nonce,
      parentId: body.parentId,
      displayName: body.displayName,
      householdGen: body.householdGen || 0,
      pairEpoch: body.pairEpoch || body.pair_epoch || '',
      bearerToken: authHeader.replace(/^Bearer\s+/i, '').trim() || body.authToken || null,
    });
    if (out.ok) broadcastPresence(entry);
    sendJson(res, out, out.status || (out.ok ? 200 : 400));
    return;
  }

  const auth = entry.core.authenticate(req.headers.authorization || '');
  if (!auth) {
    sendJson(res, { ok: false, reason: 'unauthorized' }, 401);
    return;
  }

  if (req.method === 'GET' && subPath === '/snapshot') {
    sendJson(res, { ok: true, seat: auth.seat, ...entry.core.getSnapshot() });
    return;
  }
  if (req.method === 'GET' && subPath === '/events') {
    const since = Number(url.searchParams.get('since') || '0');
    sendJson(res, { ok: true, ...entry.core.getEventsSince(since) });
    return;
  }
  if (req.method === 'POST' && subPath === '/invites') {
    const out = entry.core.createInvite({
      actorParentId: auth.parentId,
      ttlMs: body.ttlMs,
    });
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/recovery-code') {
    const out = entry.core.generateRecoveryCode({
      actorParentId: auth.parentId,
    });
    if (out.ok) broadcastPresence(entry);
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/tokens/link') {
    const out = entry.core.createSurfaceLink({
      actorParentId: auth.parentId,
      ttlMs: body.ttlMs,
    });
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/unpair-all') {
    const out = entry.core.unpairAll({
      actorParentId: auth.parentId,
    });
    if (out.ok) {
      revokeParents(entry, out.revokedParentIds, 'unpaired');
      broadcastPresence(entry);
      armAlarm(entry);
    }
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/enroll-physical') {
    const out = entry.core.enrollPhysicalCoParent({
      actorParentId: auth.parentId,
      coParentId: body.coParentId,
      displayName: body.displayName,
    });
    if (out.ok) broadcastPresence(entry);
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/seat/hub-synced') {
    entry.core.markSeat1HubSynced(body.seatRev);
    broadcastPresence(entry);
    sendJson(res, { ok: true });
    return;
  }
  if (req.method === 'POST' && subPath === '/seat/name') {
    const out = entry.core.updateSeatName({
      parentId: auth.parentId,
      displayName: body.displayName,
    });
    if (out.ok) broadcastPresence(entry);
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/seat/remove') {
    const out = entry.core.leaveOrRemoveSeat({
      actorParentId: auth.parentId,
      targetSeat: body.targetSeat,
      transferPrimary: Boolean(body.transferPrimary),
    });
    if (out.ok) {
      revokeParents(entry, out.revokedParentIds, out.reason);
      if (out.reason === 'primary_transferred') {
        const revokedSet = new Set(out.revokedParentIds || []);
        const snap = entry.core.getSnapshot();
        for (const s of entry.sockets) {
          if (!revokedSet.has(s.parentId) && s.seat === 1) {
            s.seat = 0;
            s.sendText(
              JSON.stringify({
                type: 'STATE_SNAPSHOT',
                seat: 0,
                parentId: s.parentId,
                sessionId: s.sessionId,
                ...snap,
              })
            );
          }
        }
      }
      broadcastPresence(entry);
      armAlarm(entry);
    }
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/lock/acquire') {
    const out = entry.core.acquireLock({
      parentId: auth.parentId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
    armAlarm(entry);
    if (out.ok || out.expiredEvt) broadcastPresence(entry);
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/lock/heartbeat') {
    const out = entry.core.heartbeatLock({
      parentId: auth.parentId,
      sessionId: body.sessionId,
      lockEpoch: body.lockEpoch,
    });
    armAlarm(entry);
    if (!out.ok && out.expiredEvt) broadcastPresence(entry);
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/lock/release') {
    const out = entry.core.releaseLock({
      parentId: auth.parentId,
      sessionId: body.sessionId,
      lockEpoch: body.lockEpoch,
    });
    armAlarm(entry);
    if (out.ok) broadcastPresence(entry);
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/lock/takeover') {
    const out = entry.core.takeoverLock({
      parentId: auth.parentId,
      sessionId: body.sessionId,
      reason: body.reason,
    });
    armAlarm(entry);
    if (out.ok) {
      if (out.revokedHolder) {
        broadcast(
          entry,
          { type: 'LOCK_REVOKED', ...out.revokedHolder },
          (s) => s.sessionId === out.revokedHolder.sessionId
        );
      }
      broadcastPresence(entry);
    }
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/commit') {
    const out = entry.core.commitOp({
      parentId: auth.parentId,
      sessionId: body.sessionId,
      lockEpoch: body.lockEpoch,
      baseStateRev: body.baseStateRev,
      op: body.op,
    });
    armAlarm(entry);
    if (out.ok) {
      broadcast(entry, {
        type: 'STATE_PATCH',
        stateRev: out.stateRev,
        lockEpoch: out.lockEpoch,
        actorParentId: auth.parentId,
        delta: out.delta,
      });
    }
    sendJson(res, out, out.status || 200);
    return;
  }
  if (req.method === 'POST' && subPath === '/outcome') {
    const out = entry.core.ingestHubOutcome({
      actorParentId: auth.parentId,
      ...body,
    });
    if (out.ok && !out.duplicate && out.delta) {
      broadcast(entry, {
        type: 'STATE_PATCH',
        stateRev: out.stateRev,
        lockEpoch: out.lockEpoch,
        actorParentId: auth.parentId,
        delta: out.delta,
        petEvent: out.petEvent || null,
      });
    }
    sendJson(res, out, out.status || 200);
    return;
  }

  sendJson(res, { ok: false, reason: 'not_found' }, 404);
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const m = url.pathname.match(/^\/api\/household\/([^/]+)\/ws$/);
  const wsKey = req.headers['sec-websocket-key'];
  if (!m || !wsKey) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  const hubId = decodeURIComponent(m[1]).trim().toUpperCase();
  const entry = getOrCreateCoordinator(hubId);
  syncSessions(entry);

  const token = url.searchParams.get('token') || req.headers.authorization || '';
  const sessionId = (url.searchParams.get('sessionId') || '').trim();
  const auth = entry.core.authenticate(token);
  if (!auth || !sessionId) {
    socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash('sha1')
    .update(String(wsKey) + WS_GUID)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n')
  );

  const conn = attachRfc6455Socket(
    socket,
    {
      parentId: auth.parentId,
      seat: auth.seat,
      sessionId,
      connectedAt: Date.now(),
    },
    (c, text) => handleWsMessage(entry, c, text),
    (c) => {
      entry.sockets.delete(c);
      syncSessions(entry);
      entry.core.disconnectSession({ parentId: c.parentId, sessionId: c.sessionId });
      armAlarm(entry);
      broadcastPresence(entry);
    }
  );
  entry.sockets.add(conn);
  syncSessions(entry);
  entry.core.connectSession({ parentId: auth.parentId, sessionId });

  const snap = entry.core.getSnapshot();
  conn.sendText(
    JSON.stringify({
      type: 'STATE_SNAPSHOT',
      seat: auth.seat,
      parentId: auth.parentId,
      sessionId,
      ...snap,
    })
  );
  broadcastPresence(entry);
  armAlarm(entry);
});

async function startMqttBridge() {
  const mqttUrl = process.env.SYSTEM_E2E_MQTT_URL || 'mqtt://127.0.0.1:1883';
  if (mqttUrl === 'disabled') return;
  try {
    const mqttMod = await import('../../app/node_modules/mqtt/dist/mqtt.esm.js');
    const connectFn = mqttMod.default?.connect || mqttMod.connect;
    if (typeof connectFn !== 'function') return;
    const client = connectFn(mqttUrl, {
      clientId: `local-household-do-${process.pid}`,
      reconnectPeriod: 500,
    });
    client.on('connect', () => {
      mqttBridgeReady = true;
      client.subscribe('households/+/hubs/+/pairing', { qos: 1 });
    });
    client.on('close', () => {
      mqttBridgeReady = false;
    });
    client.on('error', () => {
      // Broker might still be starting up; mqtt.js retries automatically.
    });
    client.on('message', (topic, payloadBuf) => {
      const m = topic.match(/^households\/([^/]+)\/hubs\/([^/]+)\/pairing$/);
      if (!m) return;
      const raw = payloadBuf.toString('utf8').trim();
      if (!raw) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      const hubId = String(msg.hub_id || msg.hubId || m[2] || '').trim().toUpperCase();
      if (!hubId) return;
      const entry = getOrCreateCoordinator(hubId);
      syncSessions(entry);
      const out = entry.core.applyHubStateEvent({
        hubId,
        state: msg.state,
        paired: msg.paired,
        pairEpoch: msg.pairEpoch || msg.pair_epoch || '',
        claimVerifier: msg.claimVerifier || msg.claim_verifier || '',
        seat0Hash: msg.seat0Hash || msg.seat0_hash || '',
      });
      if (out.ok && Array.isArray(out.revokedParentIds) && out.revokedParentIds.length > 0) {
        revokeParents(entry, out.revokedParentIds, out.reason || 'hub_reset');
        broadcastPresence(entry);
        armAlarm(entry);
      }
    });
  } catch (err) {
    console.warn('[household-do] MQTT bridge skipped:', err instanceof Error ? err.message : String(err));
  }
}

server.listen(PORT, HOST, () => {
  console.log(`[household-do] listening on http://${HOST}:${PORT}`);
  void startMqttBridge();
});
