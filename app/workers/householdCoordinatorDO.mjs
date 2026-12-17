/**
 * @file householdCoordinatorDO.mjs
 * @description Cloudflare Workers Free-Plan SQLite Durable Object for Hero-Forge.
 *
 * Free-tier safeguards:
 * - SQLite backend (`new_sqlite_classes` in wrangler.jsonc) — works on $0/mo Workers Free plan
 * - Primary-key-only schema (zero secondary indexes multiplying SQLite write counters)
 * - WebSocket Hibernation API (`ctx.acceptWebSocket` + `setWebSocketAutoResponse('ping','pong')`)
 * - Zero `setInterval` loops inside the DO — uses `ctx.storage.setAlarm()` only while locked
 */

import { DurableObject } from 'cloudflare:workers';
import { HouseholdCoordinatorCore } from './householdCoordinatorCore.mjs';

function createSqliteDoStorage(storage) {
  const sql = storage.sql;
  return {
    runTransaction(fn) {
      return storage.transactionSync(fn);
    },
    getMeta() {
      const row = sql.exec(
        `SELECT hub_id, household_id, household_gen, state_rev, lock_epoch, updated_at,
                pair_epoch, claim_verifier, seat0_hash, hub_cmd_key, recovery_hash,
                seat_rev, hub_seats_synced, last_revocation_reason
         FROM household_meta WHERE id = 1`
      ).toArray()[0];
      if (!row) return null;
      return {
        hubId: row.hub_id,
        householdId: row.household_id,
        householdGen: row.household_gen,
        stateRev: row.state_rev,
        lockEpoch: row.lock_epoch,
        updatedAt: row.updated_at,
        pairEpoch: row.pair_epoch || '',
        claimVerifier: row.claim_verifier || '',
        seat0Hash: row.seat0_hash || '',
        hubCmdKey: row.hub_cmd_key || '',
        recoveryHash: row.recovery_hash || '',
        seatRev: row.seat_rev ?? 0,
        hubSeatsSynced: row.hub_seats_synced ?? 1,
        lastRevocationReason: row.last_revocation_reason || '',
      };
    },
    setMeta(m) {
      sql.exec(
        `INSERT INTO household_meta (
           id, hub_id, household_id, household_gen, state_rev, lock_epoch, updated_at,
           pair_epoch, claim_verifier, seat0_hash, hub_cmd_key, recovery_hash,
           seat_rev, hub_seats_synced, last_revocation_reason
         )
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           hub_id = excluded.hub_id,
           household_id = excluded.household_id,
           household_gen = excluded.household_gen,
           state_rev = excluded.state_rev,
           lock_epoch = excluded.lock_epoch,
           updated_at = excluded.updated_at,
           pair_epoch = excluded.pair_epoch,
           claim_verifier = excluded.claim_verifier,
           seat0_hash = excluded.seat0_hash,
           hub_cmd_key = excluded.hub_cmd_key,
           recovery_hash = excluded.recovery_hash,
           seat_rev = excluded.seat_rev,
           hub_seats_synced = excluded.hub_seats_synced,
           last_revocation_reason = excluded.last_revocation_reason`,
        m.hubId,
        m.householdId,
        m.householdGen,
        m.stateRev,
        m.lockEpoch,
        m.updatedAt,
        m.pairEpoch || '',
        m.claimVerifier || '',
        m.seat0Hash || '',
        m.hubCmdKey || '',
        m.recoveryHash || '',
        m.seatRev ?? 0,
        m.hubSeatsSynced ?? 1,
        m.lastRevocationReason || ''
      );
    },
    listSeats() {
      return sql
        .exec(
          'SELECT seat, parent_id, display_name, role, token_hash, hub_synced, joined_at FROM parent_seats ORDER BY seat ASC'
        )
        .toArray()
        .map((r) => ({
          seat: r.seat,
          parentId: r.parent_id,
          displayName: r.display_name,
          role: r.role,
          tokenHash: r.token_hash,
          hubSynced: r.hub_synced,
          joinedAt: r.joined_at,
        }));
    },
    getSeat(seat) {
      const r = sql
        .exec(
          'SELECT seat, parent_id, display_name, role, token_hash, hub_synced, joined_at FROM parent_seats WHERE seat = ?',
          seat
        )
        .toArray()[0];
      return r
        ? {
            seat: r.seat,
            parentId: r.parent_id,
            displayName: r.display_name,
            role: r.role,
            tokenHash: r.token_hash,
            hubSynced: r.hub_synced,
            joinedAt: r.joined_at,
          }
        : null;
    },
    getSeatByParentId(parentId) {
      const r = sql
        .exec(
          'SELECT seat, parent_id, display_name, role, token_hash, hub_synced, joined_at FROM parent_seats WHERE parent_id = ?',
          parentId
        )
        .toArray()[0];
      return r
        ? {
            seat: r.seat,
            parentId: r.parent_id,
            displayName: r.display_name,
            role: r.role,
            tokenHash: r.token_hash,
            hubSynced: r.hub_synced,
            joinedAt: r.joined_at,
          }
        : null;
    },
    upsertSeat(s) {
      sql.exec(
        `INSERT INTO parent_seats (seat, parent_id, display_name, role, token_hash, hub_synced, joined_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(seat) DO UPDATE SET
           parent_id = excluded.parent_id,
           display_name = excluded.display_name,
           role = excluded.role,
           token_hash = excluded.token_hash,
           hub_synced = excluded.hub_synced,
           joined_at = excluded.joined_at`,
        s.seat,
        s.parentId,
        s.displayName,
        s.role,
        s.tokenHash,
        s.hubSynced ? 1 : 0,
        s.joinedAt
      );
    },
    deleteSeat(seat) {
      sql.exec('DELETE FROM parent_seats WHERE seat = ?', seat);
    },
    getEditLock() {
      const r = sql
        .exec(
          'SELECT holder_parent_id, holder_session_id, holder_seat, lock_epoch, acquired_at, expires_at, max_idle_until, reason FROM edit_lock WHERE id = 1'
        )
        .toArray()[0];
      if (!r) {
        return {
          holderParentId: null,
          holderSessionId: null,
          holderSeat: null,
          lockEpoch: 0,
          acquiredAt: null,
          expiresAt: null,
          maxIdleUntil: null,
          reason: null,
        };
      }
      return {
        holderParentId: r.holder_parent_id,
        holderSessionId: r.holder_session_id,
        holderSeat: r.holder_seat,
        lockEpoch: r.lock_epoch,
        acquiredAt: r.acquired_at,
        expiresAt: r.expires_at,
        maxIdleUntil: r.max_idle_until,
        reason: r.reason,
      };
    },
    setEditLock(l) {
      sql.exec(
        `INSERT INTO edit_lock (id, holder_parent_id, holder_session_id, holder_seat, lock_epoch, acquired_at, expires_at, max_idle_until, reason)
         VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           holder_parent_id = excluded.holder_parent_id,
           holder_session_id = excluded.holder_session_id,
           holder_seat = excluded.holder_seat,
           lock_epoch = excluded.lock_epoch,
           acquired_at = excluded.acquired_at,
           expires_at = excluded.expires_at,
           max_idle_until = excluded.max_idle_until,
           reason = excluded.reason`,
        l.holderParentId,
        l.holderSessionId,
        l.holderSeat,
        l.lockEpoch,
        l.acquiredAt,
        l.expiresAt,
        l.maxIdleUntil,
        l.reason
      );
    },
    getInvite(nonce) {
      const r = sql
        .exec(
          'SELECT nonce, target_seat, created_by_parent_id, expires_at FROM invites WHERE nonce = ?',
          nonce
        )
        .toArray()[0];
      return r
        ? {
            nonce: r.nonce,
            targetSeat: r.target_seat,
            createdByParentId: r.created_by_parent_id,
            expiresAt: r.expires_at,
          }
        : null;
    },
    setInvite(inv) {
      sql.exec(
        `INSERT INTO invites (nonce, target_seat, created_by_parent_id, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(nonce) DO UPDATE SET
           target_seat = excluded.target_seat,
           created_by_parent_id = excluded.created_by_parent_id,
           expires_at = excluded.expires_at`,
        inv.nonce,
        inv.targetSeat,
        inv.createdByParentId,
        inv.expiresAt
      );
    },
    deleteInvite(nonce) {
      sql.exec('DELETE FROM invites WHERE nonce = ?', nonce);
    },
    clearInvites() {
      sql.exec('DELETE FROM invites');
    },
    pruneExpiredInvites(now) {
      sql.exec('DELETE FROM invites WHERE expires_at <= ?', now);
    },
    getEntity(type, id) {
      const r = sql
        .exec(
          'SELECT entity_type, entity_id, payload_json, rev, updated_at, updated_by_parent_id FROM household_entities WHERE entity_type = ? AND entity_id = ?',
          type,
          id
        )
        .toArray()[0];
      return r
        ? {
            entityType: r.entity_type,
            entityId: r.entity_id,
            payload: JSON.parse(r.payload_json),
            rev: r.rev,
            updatedAt: r.updated_at,
            updatedByParentId: r.updated_by_parent_id,
          }
        : null;
    },
    listEntities(type) {
      const rows = type
        ? sql
            .exec(
              'SELECT entity_type, entity_id, payload_json, rev, updated_at, updated_by_parent_id FROM household_entities WHERE entity_type = ?',
              type
            )
            .toArray()
        : sql
            .exec(
              'SELECT entity_type, entity_id, payload_json, rev, updated_at, updated_by_parent_id FROM household_entities'
            )
            .toArray();
      return rows.map((r) => ({
        entityType: r.entity_type,
        entityId: r.entity_id,
        payload: JSON.parse(r.payload_json),
        rev: r.rev,
        updatedAt: r.updated_at,
        updatedByParentId: r.updated_by_parent_id,
      }));
    },
    upsertEntity(row) {
      sql.exec(
        `INSERT INTO household_entities (entity_type, entity_id, payload_json, rev, updated_at, updated_by_parent_id)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(entity_type, entity_id) DO UPDATE SET
           payload_json = excluded.payload_json,
           rev = excluded.rev,
           updated_at = excluded.updated_at,
           updated_by_parent_id = excluded.updated_by_parent_id`,
        row.entityType,
        row.entityId,
        JSON.stringify(row.payload),
        row.rev,
        row.updatedAt,
        row.updatedByParentId ?? null
      );
    },
    deleteEntity(type, id) {
      sql.exec(
        'DELETE FROM household_entities WHERE entity_type = ? AND entity_id = ?',
        type,
        id
      );
    },
    clearEntities() {
      sql.exec('DELETE FROM household_entities');
    },
    appendRevLog(entry) {
      sql.exec(
        `INSERT INTO rev_log (rev, op_type, actor_parent_id, lock_epoch, delta_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(rev) DO UPDATE SET
           op_type = excluded.op_type,
           actor_parent_id = excluded.actor_parent_id,
           lock_epoch = excluded.lock_epoch,
           delta_json = excluded.delta_json,
           created_at = excluded.created_at`,
        entry.rev,
        entry.opType,
        entry.actorParentId,
        entry.lockEpoch,
        JSON.stringify(entry.delta),
        entry.createdAt
      );
    },
    getRevLogsSince(sinceRev) {
      return sql
        .exec(
          'SELECT rev, op_type, actor_parent_id, lock_epoch, delta_json, created_at FROM rev_log WHERE rev > ? ORDER BY rev ASC',
          sinceRev
        )
        .toArray()
        .map((r) => ({
          rev: r.rev,
          opType: r.op_type,
          actorParentId: r.actor_parent_id,
          lockEpoch: r.lock_epoch,
          delta: JSON.parse(r.delta_json),
          createdAt: r.created_at,
        }));
    },
    pruneRevLogsBefore(minRev) {
      sql.exec('DELETE FROM rev_log WHERE rev < ?', minRev);
    },
    clearRevLog() {
      sql.exec('DELETE FROM rev_log');
    },
    getProcessedOutcome(eventId) {
      const r = sql
        .exec(
          'SELECT event_id, record_id, child_id, task_id, applied_rev, processed_at FROM processed_outcomes WHERE event_id = ?',
          eventId
        )
        .toArray()[0];
      return r
        ? {
            eventId: r.event_id,
            recordId: r.record_id,
            childId: r.child_id,
            taskId: r.task_id,
            appliedRev: r.applied_rev,
            processedAt: r.processed_at,
          }
        : null;
    },
    insertProcessedOutcome(row) {
      sql.exec(
        `INSERT OR IGNORE INTO processed_outcomes (event_id, record_id, child_id, task_id, applied_rev, processed_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        row.eventId,
        row.recordId,
        row.childId,
        row.taskId,
        row.appliedRev,
        row.processedAt
      );
    },
    clearProcessedOutcomes() {
      sql.exec('DELETE FROM processed_outcomes');
    },
    listTokens(parentId) {
      const rows = parentId
        ? sql
            .exec(
              'SELECT token_hash, seat, parent_id, device_label, created_at FROM parent_tokens WHERE parent_id = ? ORDER BY created_at ASC',
              parentId
            )
            .toArray()
        : sql
            .exec(
              'SELECT token_hash, seat, parent_id, device_label, created_at FROM parent_tokens ORDER BY created_at ASC'
            )
            .toArray();
      return rows.map((r) => ({
        tokenHash: r.token_hash,
        seat: r.seat,
        parentId: r.parent_id,
        deviceLabel: r.device_label,
        createdAt: r.created_at,
      }));
    },
    getTokenByHash(tokenHash) {
      const r = sql
        .exec(
          'SELECT token_hash, seat, parent_id, device_label, created_at FROM parent_tokens WHERE token_hash = ?',
          tokenHash
        )
        .toArray()[0];
      return r
        ? {
            tokenHash: r.token_hash,
            seat: r.seat,
            parentId: r.parent_id,
            deviceLabel: r.device_label,
            createdAt: r.created_at,
          }
        : null;
    },
    upsertToken(row) {
      sql.exec(
        `INSERT INTO parent_tokens (token_hash, seat, parent_id, device_label, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(token_hash) DO UPDATE SET
           seat = excluded.seat,
           parent_id = excluded.parent_id,
           device_label = excluded.device_label,
           created_at = excluded.created_at`,
        row.tokenHash,
        row.seat,
        row.parentId,
        row.deviceLabel || '',
        row.createdAt
      );
    },
    deleteToken(tokenHash) {
      sql.exec('DELETE FROM parent_tokens WHERE token_hash = ?', tokenHash);
    },
    deleteTokensForParent(parentId) {
      sql.exec('DELETE FROM parent_tokens WHERE parent_id = ?', parentId);
    },
    clearTokens() {
      sql.exec('DELETE FROM parent_tokens');
    },
    getLinkCode(code) {
      const r = sql
        .exec('SELECT code, seat, parent_id, expires_at FROM link_codes WHERE code = ?', code)
        .toArray()[0];
      return r
        ? { code: r.code, seat: r.seat, parentId: r.parent_id, expiresAt: r.expires_at }
        : null;
    },
    setLinkCode(row) {
      sql.exec(
        `INSERT INTO link_codes (code, seat, parent_id, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           seat = excluded.seat,
           parent_id = excluded.parent_id,
           expires_at = excluded.expires_at`,
        row.code,
        row.seat,
        row.parentId,
        row.expiresAt
      );
    },
    deleteLinkCode(code) {
      sql.exec('DELETE FROM link_codes WHERE code = ?', code);
    },
    pruneExpiredLinkCodes(now) {
      sql.exec('DELETE FROM link_codes WHERE expires_at <= ?', now);
    },
    clearLinkCodes() {
      sql.exec('DELETE FROM link_codes');
    },
  };
}

function jsonResp(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

export class HouseholdCoordinatorDO extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;

    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS household_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          hub_id TEXT NOT NULL,
          household_id TEXT NOT NULL,
          household_gen INTEGER NOT NULL DEFAULT 1,
          state_rev INTEGER NOT NULL DEFAULT 0,
          lock_epoch INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS parent_seats (
          seat INTEGER PRIMARY KEY CHECK (seat IN (0, 1)),
          parent_id TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          role TEXT NOT NULL CHECK (role IN ('primary', 'coparent')),
          token_hash TEXT NOT NULL,
          hub_synced INTEGER NOT NULL DEFAULT 0,
          joined_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS edit_lock (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          holder_parent_id TEXT,
          holder_session_id TEXT,
          holder_seat INTEGER,
          lock_epoch INTEGER NOT NULL DEFAULT 0,
          acquired_at INTEGER,
          expires_at INTEGER,
          max_idle_until INTEGER,
          reason TEXT
        );
        CREATE TABLE IF NOT EXISTS invites (
          nonce TEXT PRIMARY KEY,
          target_seat INTEGER NOT NULL CHECK (target_seat = 1),
          created_by_parent_id TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS household_entities (
          entity_type TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          payload_json TEXT NOT NULL,
          rev INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          updated_by_parent_id TEXT,
          PRIMARY KEY (entity_type, entity_id)
        );
        CREATE TABLE IF NOT EXISTS rev_log (
          rev INTEGER PRIMARY KEY,
          op_type TEXT NOT NULL,
          actor_parent_id TEXT NOT NULL,
          lock_epoch INTEGER NOT NULL,
          delta_json TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS processed_outcomes (
          event_id TEXT PRIMARY KEY,
          record_id INTEGER NOT NULL,
          child_id TEXT NOT NULL,
          task_id TEXT NOT NULL,
          applied_rev INTEGER NOT NULL,
          processed_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS parent_tokens (
          token_hash TEXT PRIMARY KEY,
          seat INTEGER NOT NULL CHECK (seat IN (0, 1)),
          parent_id TEXT NOT NULL,
          device_label TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS link_codes (
          code TEXT PRIMARY KEY,
          seat INTEGER NOT NULL CHECK (seat IN (0, 1)),
          parent_id TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        );
      `);
      // Idempotent additive column migrations for pre-v2 DO SQLite instances.
      const addCols = [
        "ALTER TABLE household_meta ADD COLUMN pair_epoch TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE household_meta ADD COLUMN claim_verifier TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE household_meta ADD COLUMN seat0_hash TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE household_meta ADD COLUMN hub_cmd_key TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE household_meta ADD COLUMN recovery_hash TEXT NOT NULL DEFAULT ''",
        'ALTER TABLE household_meta ADD COLUMN seat_rev INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE household_meta ADD COLUMN hub_seats_synced INTEGER NOT NULL DEFAULT 1',
        "ALTER TABLE household_meta ADD COLUMN last_revocation_reason TEXT NOT NULL DEFAULT ''",
      ];
      for (const ddl of addCols) {
        try {
          ctx.storage.sql.exec(ddl);
        } catch {
          /* column already exists */
        }
      }
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    });

    this.core = new HouseholdCoordinatorCore({
      storage: createSqliteDoStorage(ctx.storage),
    });
  }

  _syncSessionsFromHibernation(excludeWs = null) {
    const active = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      if (typeof ws.readyState === 'number' && ws.readyState !== 1) continue;
      const att = ws.deserializeAttachment();
      if (att?.sessionId && att?.parentId) {
        active.push(att);
      }
    }
    this.core.syncActiveSessions(active);
  }

  async _armAlarmIfNeeded() {
    const next = this.core.nextAlarmAt();
    if (next) {
      await this.ctx.storage.setAlarm(next);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  _broadcast(msg, filterFn = null, excludeWs = null) {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === excludeWs) continue;
      if (typeof ws.readyState === 'number' && ws.readyState !== 1) continue;
      const att = ws.deserializeAttachment();
      if (filterFn && !filterFn(att, ws)) continue;
      try {
        ws.send(raw);
      } catch {
        /* closed socket */
      }
    }
  }

  _broadcastPresence(excludeWs = null) {
    this._syncSessionsFromHibernation(excludeWs);
    this._broadcast(
      {
        type: 'PRESENCE_UPDATE',
        presence: this.core.getPresenceSummary(),
      },
      null,
      excludeWs
    );
  }

  _revokeSocketsForParents(parentIds, reason) {
    if (!parentIds || parentIds.length === 0) return;
    const target = new Set(parentIds);
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att && target.has(att.parentId)) {
        try {
          ws.send(JSON.stringify({ type: 'SEAT_REVOKED', reason }));
          ws.close(4001, reason || 'seat_revoked');
        } catch {
          /* ignore */
        }
      }
    }
  }

  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    this._syncSessionsFromHibernation();
    const url = new URL(request.url);
    const subPath = url.pathname.replace(/^\/api\/household\/[^/]+/, '') || '/';

    if (subPath === '/ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResp({ ok: false, reason: 'websocket_required' }, 426);
      }
      const token =
        url.searchParams.get('token') || request.headers.get('Authorization') || '';
      const sessionId = (url.searchParams.get('sessionId') || '').trim();
      const auth = this.core.authenticate(token);
      if (!auth || !sessionId) {
        return jsonResp({ ok: false, reason: 'unauthorized' }, 401);
      }

      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const attachment = {
        parentId: auth.parentId,
        seat: auth.seat,
        sessionId,
        connectedAt: Date.now(),
      };
      this.ctx.acceptWebSocket(server, [`seat:${auth.seat}`, `parent:${auth.parentId}`]);
      server.serializeAttachment(attachment);

      this.core.connectSession({ parentId: auth.parentId, sessionId });
      const snap = this.core.getSnapshot();
      try {
        server.send(
          JSON.stringify({
            type: 'STATE_SNAPSHOT',
            seat: auth.seat,
            parentId: auth.parentId,
            sessionId,
            ...snap,
          })
        );
      } catch {
        /* ignore */
      }
      this._broadcastPresence();
      await this._armAlarmIfNeeded();

      return new Response(null, { status: 101, webSocket: client });
    }

    let body = {};
    if (request.method === 'POST') {
      try {
        body = await request.json();
      } catch {
        return jsonResp({ ok: false, reason: 'invalid_json' }, 400);
      }
    }

    if (request.method === 'GET' && subPath === '/session-status') {
      const res = this.core.getSessionStatus({
        bearerToken: request.headers.get('Authorization') || '',
        pairEpoch: url.searchParams.get('pairEpoch') || '',
      });
      return jsonResp(res, res.status || (res.ok ? 200 : 401));
    }

    if (request.method === 'POST' && subPath === '/internal/hub-event') {
      const secret = this.env?.EMQX_WEBHOOK_SECRET;
      if (secret && request.headers.get('X-Internal-Webhook-Secret') !== secret) {
        return jsonResp({ ok: false, reason: 'unauthorized' }, 401);
      }
      const hubIdMatch = url.pathname.match(/^\/api\/household\/([^/]+)/);
      const hubId = body.hubId || body.hub_id || (hubIdMatch ? decodeURIComponent(hubIdMatch[1]) : '');
      const res = this.core.applyHubStateEvent({
        hubId,
        state: body.state,
        paired: body.paired,
        pairEpoch: body.pairEpoch || body.pair_epoch || '',
        claimVerifier: body.claimVerifier || body.claim_verifier || '',
        seat0Hash: body.seat0Hash || body.seat0_hash || '',
      });
      if (res.ok && Array.isArray(res.revokedParentIds) && res.revokedParentIds.length > 0) {
        this._revokeSocketsForParents(res.revokedParentIds, res.reason || 'hub_reset');
        this._broadcastPresence();
        await this._armAlarmIfNeeded();
      }
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/bootstrap') {
      const authHeader = request.headers.get('Authorization') || '';
      const hubIdMatch = url.pathname.match(/^\/api\/household\/([^/]+)/);
      const hubId = body.hubId || (hubIdMatch ? decodeURIComponent(hubIdMatch[1]) : '');
      const res = this.core.bootstrapPrimary({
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
        requireHubAttestation: Boolean(this.env?.EMQX_WEBHOOK_SECRET),
      });
      if (res.ok && Array.isArray(res.revokedParentIds) && res.revokedParentIds.length > 0) {
        this._revokeSocketsForParents(res.revokedParentIds, 'reclaimed');
        this._broadcastPresence();
        await this._armAlarmIfNeeded();
      }
      return jsonResp(res, res.status || (res.ok ? 200 : 400));
    }

    if (request.method === 'POST' && subPath === '/tokens/redeem') {
      const res = this.core.redeemSurfaceLink({
        code: body.code,
        deviceLabel: body.deviceLabel || 'Home Screen App',
      });
      if (res.ok) this._broadcastPresence();
      return jsonResp(res, res.status || (res.ok ? 200 : 400));
    }

    if (request.method === 'POST' && subPath === '/join') {
      const authHeader = request.headers.get('Authorization') || '';
      const res = this.core.joinCoParent({
        inviteNonce: body.inviteNonce || body.nonce,
        parentId: body.parentId,
        displayName: body.displayName,
        householdGen: body.householdGen || 0,
        pairEpoch: body.pairEpoch || body.pair_epoch || '',
        bearerToken: authHeader.replace(/^Bearer\s+/i, '').trim() || body.authToken || null,
      });
      if (res.ok) {
        this._broadcastPresence();
      }
      return jsonResp(res, res.status || (res.ok ? 200 : 400));
    }

    // Authenticated endpoints
    const auth = this.core.authenticate(request.headers.get('Authorization') || '');
    if (!auth) {
      return jsonResp({ ok: false, reason: 'unauthorized' }, 401);
    }

    if (request.method === 'GET' && subPath === '/snapshot') {
      return jsonResp({ ok: true, seat: auth.seat, ...this.core.getSnapshot() });
    }

    if (request.method === 'GET' && subPath === '/events') {
      const since = Number(url.searchParams.get('since') || '0');
      return jsonResp({ ok: true, ...this.core.getEventsSince(since) });
    }

    if (request.method === 'POST' && subPath === '/invites') {
      const res = this.core.createInvite({
        actorParentId: auth.parentId,
        ttlMs: body.ttlMs,
      });
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/recovery-code') {
      const res = this.core.generateRecoveryCode({
        actorParentId: auth.parentId,
      });
      if (res.ok) this._broadcastPresence();
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/tokens/link') {
      const res = this.core.createSurfaceLink({
        actorParentId: auth.parentId,
        ttlMs: body.ttlMs,
      });
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/unpair-all') {
      const res = this.core.unpairAll({
        actorParentId: auth.parentId,
      });
      if (res.ok) {
        this._revokeSocketsForParents(res.revokedParentIds, 'unpaired');
        this._broadcastPresence();
        await this._armAlarmIfNeeded();
      }
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/enroll-physical') {
      const res = this.core.enrollPhysicalCoParent({
        actorParentId: auth.parentId,
        coParentId: body.coParentId,
        displayName: body.displayName,
      });
      if (res.ok) this._broadcastPresence();
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/seat/hub-synced') {
      this.core.markSeat1HubSynced(body.seatRev);
      this._broadcastPresence();
      return jsonResp({ ok: true });
    }

    if (request.method === 'POST' && subPath === '/seat/name') {
      const res = this.core.updateSeatName({
        parentId: auth.parentId,
        displayName: body.displayName,
      });
      if (res.ok) this._broadcastPresence();
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/seat/remove') {
      const res = this.core.leaveOrRemoveSeat({
        actorParentId: auth.parentId,
        targetSeat: body.targetSeat,
        transferPrimary: Boolean(body.transferPrimary),
      });
      if (res.ok) {
        this._revokeSocketsForParents(res.revokedParentIds, res.reason);
        if (res.reason === 'primary_transferred') {
          const revokedSet = new Set(res.revokedParentIds || []);
          const snap = this.core.getSnapshot();
          for (const ws of this.ctx.getWebSockets()) {
            const att = ws.deserializeAttachment();
            if (!att || revokedSet.has(att.parentId) || att.seat !== 1) continue;
            const updatedAtt = { ...att, seat: 0 };
            ws.serializeAttachment(updatedAtt);
            try {
              ws.send(
                JSON.stringify({
                  type: 'STATE_SNAPSHOT',
                  seat: 0,
                  parentId: updatedAtt.parentId,
                  sessionId: updatedAtt.sessionId,
                  ...snap,
                })
              );
            } catch {
              /* ignore */
            }
          }
        }
        this._broadcastPresence();
        await this._armAlarmIfNeeded();
      }
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/lock/acquire') {
      const res = this.core.acquireLock({
        parentId: auth.parentId,
        sessionId: body.sessionId,
        reason: body.reason,
      });
      await this._armAlarmIfNeeded();
      if (res.ok || res.expiredEvt) this._broadcastPresence();
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/lock/heartbeat') {
      const res = this.core.heartbeatLock({
        parentId: auth.parentId,
        sessionId: body.sessionId,
        lockEpoch: body.lockEpoch,
      });
      await this._armAlarmIfNeeded();
      if (!res.ok && res.expiredEvt) this._broadcastPresence();
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/lock/release') {
      const res = this.core.releaseLock({
        parentId: auth.parentId,
        sessionId: body.sessionId,
        lockEpoch: body.lockEpoch,
      });
      await this._armAlarmIfNeeded();
      if (res.ok) this._broadcastPresence();
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/lock/takeover') {
      const res = this.core.takeoverLock({
        parentId: auth.parentId,
        sessionId: body.sessionId,
        reason: body.reason,
      });
      await this._armAlarmIfNeeded();
      if (res.ok) {
        if (res.revokedHolder) {
          this._broadcast(
            { type: 'LOCK_REVOKED', ...res.revokedHolder },
            (att) => att?.sessionId === res.revokedHolder.sessionId
          );
        }
        this._broadcastPresence();
      }
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/commit') {
      const res = this.core.commitOp({
        parentId: auth.parentId,
        sessionId: body.sessionId,
        lockEpoch: body.lockEpoch,
        baseStateRev: body.baseStateRev,
        op: body.op,
      });
      await this._armAlarmIfNeeded();
      if (res.ok) {
        this._broadcast({
          type: 'STATE_PATCH',
          stateRev: res.stateRev,
          lockEpoch: res.lockEpoch,
          actorParentId: auth.parentId,
          delta: res.delta,
        });
      }
      return jsonResp(res, res.status || 200);
    }

    if (request.method === 'POST' && subPath === '/outcome') {
      const res = this.core.ingestHubOutcome({
        actorParentId: auth.parentId,
        ...body,
      });
      if (res.ok && !res.duplicate && res.delta) {
        this._broadcast({
          type: 'STATE_PATCH',
          stateRev: res.stateRev,
          lockEpoch: res.lockEpoch,
          actorParentId: auth.parentId,
          delta: res.delta,
          petEvent: res.petEvent || null,
        });
      }
      return jsonResp(res, res.status || 200);
    }

    return jsonResp({ ok: false, reason: 'not_found' }, 404);
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string') return;
    if (message === 'ping') {
      try {
        ws.send('pong');
      } catch {
        /* ignore */
      }
      return;
    }
    this._syncSessionsFromHibernation();
    const att = ws.deserializeAttachment();
    if (!att?.parentId || !att?.sessionId) return;

    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return;
    }
    const reqId = msg.reqId || null;
    const reply = (payload) => {
      try {
        ws.send(JSON.stringify({ ...payload, ...(reqId ? { reqId } : {}) }));
      } catch {
        /* ignore */
      }
    };

    switch (msg.type) {
      case 'PING':
        reply({ type: 'PONG', ts: Date.now() });
        break;
      case 'LOCK_ACQUIRE': {
        const res = this.core.acquireLock({
          parentId: att.parentId,
          sessionId: att.sessionId,
          reason: msg.reason,
        });
        await this._armAlarmIfNeeded();
        reply({ type: 'LOCK_RESULT', ...res });
        if (res.ok || res.expiredEvt) this._broadcastPresence();
        break;
      }
      case 'LOCK_HEARTBEAT': {
        const res = this.core.heartbeatLock({
          parentId: att.parentId,
          sessionId: att.sessionId,
          lockEpoch: msg.lockEpoch,
        });
        await this._armAlarmIfNeeded();
        reply({ type: 'LOCK_HEARTBEAT_RESULT', ...res });
        if (!res.ok && res.expiredEvt) this._broadcastPresence();
        break;
      }
      case 'LOCK_RELEASE': {
        const res = this.core.releaseLock({
          parentId: att.parentId,
          sessionId: att.sessionId,
          lockEpoch: msg.lockEpoch,
        });
        await this._armAlarmIfNeeded();
        reply({ type: 'LOCK_RELEASE_RESULT', ...res });
        if (res.ok) this._broadcastPresence();
        break;
      }
      case 'LOCK_TAKEOVER': {
        const res = this.core.takeoverLock({
          parentId: att.parentId,
          sessionId: att.sessionId,
          reason: msg.reason,
        });
        await this._armAlarmIfNeeded();
        reply({ type: 'LOCK_RESULT', ...res });
        if (res.ok) {
          if (res.revokedHolder) {
            this._broadcast(
              { type: 'LOCK_REVOKED', ...res.revokedHolder },
              (a) => a?.sessionId === res.revokedHolder.sessionId
            );
          }
          this._broadcastPresence();
        }
        break;
      }
      case 'COMMIT_OP': {
        const res = this.core.commitOp({
          parentId: att.parentId,
          sessionId: att.sessionId,
          lockEpoch: msg.lockEpoch,
          baseStateRev: msg.baseStateRev,
          op: msg.op,
        });
        await this._armAlarmIfNeeded();
        reply({ type: 'COMMIT_RESULT', ...res });
        if (res.ok) {
          this._broadcast({
            type: 'STATE_PATCH',
            stateRev: res.stateRev,
            lockEpoch: res.lockEpoch,
            actorParentId: att.parentId,
            delta: res.delta,
          });
        }
        break;
      }
      case 'INGEST_HUB_OUTCOME': {
        const res = this.core.ingestHubOutcome({
          actorParentId: att.parentId,
          ...msg.outcome,
        });
        reply({ type: 'OUTCOME_RESULT', ...res });
        if (res.ok && !res.duplicate && res.delta) {
          this._broadcast({
            type: 'STATE_PATCH',
            stateRev: res.stateRev,
            lockEpoch: res.lockEpoch,
            actorParentId: att.parentId,
            delta: res.delta,
            petEvent: res.petEvent || null,
          });
        }
        break;
      }
      case 'SYNC_SINCE': {
        const res = this.core.getEventsSince(msg.sinceRev || 0);
        if (res.needsSnapshot) {
          reply({ type: 'STATE_SNAPSHOT', ...this.core.getSnapshot() });
        } else {
          reply({ type: 'SYNC_EVENTS', ...res });
        }
        break;
      }
      default:
        reply({ type: 'ERROR', reason: 'unknown_message_type' });
    }
  }

  async webSocketClose(ws) {
    this._syncSessionsFromHibernation(ws);
    const att = ws.deserializeAttachment();
    if (att?.parentId && att?.sessionId) {
      this.core.disconnectSession({ parentId: att.parentId, sessionId: att.sessionId });
      await this._armAlarmIfNeeded();
      this._broadcastPresence(ws);
    }
  }

  async webSocketError(ws) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    this._syncSessionsFromHibernation();
    const res = this.core.checkAlarm();
    await this._armAlarmIfNeeded();
    if (res.expiredEvt) {
      this._broadcastPresence();
    }
  }
}
