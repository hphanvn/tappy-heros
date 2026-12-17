/**
 * @file DoHouseholdSessionAdapter.ts
 * @description HTTP + WebSocket client for Cloudflare Free SQLite Durable Object
 * (`HouseholdCoordinatorDO`) and local Node E2E mock (`local-household-do.mjs`).
 */

import type {
  CommitResult,
  DoCredentials,
  HouseholdCommitOp,
  HouseholdPresence,
  HouseholdSnapshotPayload,
  HouseholdSnapshotResponse,
  IHouseholdSessionPort,
  LockAcquireResult,
  LockRevokedEvent,
  OutcomeIngestResult,
  StatePatchEvent,
} from '../../domain/ports/IHouseholdSessionPort.js';

export type SnapshotListener = (snapshot: HouseholdSnapshotResponse & { seat?: number }) => void;
export type PatchListener = (patch: StatePatchEvent) => void;
export type PresenceListener = (presence: HouseholdPresence) => void;
export type LockRevokedListener = (evt: LockRevokedEvent) => void;
export type SeatRevokedListener = (reason: string) => void;
export type ConnectionListener = (connected: boolean) => void;

type PendingRpc = {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

function makeSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ses_${crypto.randomUUID().slice(0, 12)}`;
  }
  return `ses_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export class DoHouseholdSessionAdapter implements IHouseholdSessionPort {
  private readonly sessionId: string = makeSessionId();
  private readonly apiBase: string;
  private credentials: DoCredentials | null = null;
  private ws: WebSocket | null = null;
  private connected = false;
  private closedManually = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pendingRpcs = new Map<string, PendingRpc>();
  private reqCounter = 0;

  private presence: HouseholdPresence | null = null;
  private stateRev = 0;
  private lockEpoch = 0;

  private snapshotListeners = new Set<SnapshotListener>();
  private patchListeners = new Set<PatchListener>();
  private presenceListeners = new Set<PresenceListener>();
  private lockRevokedListeners = new Set<LockRevokedListener>();
  private seatRevokedListeners = new Set<SeatRevokedListener>();
  private connectionListeners = new Set<ConnectionListener>();

  constructor(apiBase?: string) {
    const envBase =
      typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_HOUSEHOLD_API_BASE as string | undefined) : undefined;
    this.apiBase = (apiBase ?? envBase ?? '').replace(/\/$/, '');
  }

  public getSession(): DoCredentials | null {
    return this.credentials;
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getPresence(): HouseholdPresence | null {
    return this.presence;
  }

  public getStateRev(): number {
    return this.stateRev;
  }

  public getLockEpoch(): number {
    return this.lockEpoch;
  }

  public isConnected(): boolean {
    return this.connected && this.ws?.readyState === WebSocket.OPEN;
  }

  public isBridgeLeader(): boolean {
    if (!this.presence) return false;
    return this.presence.hubRelaySessionId === this.sessionId;
  }

  public isSeatPresenceOwner(): boolean {
    if (!this.presence || !this.credentials) return false;
    const mine = this.presence.seats.find((s) => s.parentId === this.credentials!.parentId);
    return Boolean(mine && mine.presenceOwnerSessionId === this.sessionId);
  }

  public onSnapshot(cb: SnapshotListener): () => void {
    this.snapshotListeners.add(cb);
    return () => this.snapshotListeners.delete(cb);
  }

  public onPatch(cb: PatchListener): () => void {
    this.patchListeners.add(cb);
    return () => this.patchListeners.delete(cb);
  }

  public onPresence(cb: PresenceListener): () => void {
    this.presenceListeners.add(cb);
    if (this.presence) cb(this.presence);
    return () => this.presenceListeners.delete(cb);
  }

  public onLockRevoked(cb: LockRevokedListener): () => void {
    this.lockRevokedListeners.add(cb);
    return () => this.lockRevokedListeners.delete(cb);
  }

  public onSeatRevoked(cb: SeatRevokedListener): () => void {
    this.seatRevokedListeners.add(cb);
    return () => this.seatRevokedListeners.delete(cb);
  }

  public onConnectionChange(cb: ConnectionListener): () => void {
    this.connectionListeners.add(cb);
    cb(this.isConnected());
    return () => this.connectionListeners.delete(cb);
  }

  private setConnected(next: boolean): void {
    if (this.connected === next) return;
    this.connected = next;
    for (const cb of this.connectionListeners) cb(next);
  }

  private endpointUrl(hubId: string, subPath: string): string {
    return `${this.apiBase}/api/household/${encodeURIComponent(hubId.trim().toUpperCase())}${subPath}`;
  }

  private wsEndpointUrl(creds: DoCredentials): string {
    let baseOrigin = '';
    if (this.apiBase.startsWith('https://')) {
      baseOrigin = `wss://${this.apiBase.slice(8)}`;
    } else if (this.apiBase.startsWith('http://')) {
      baseOrigin = `ws://${this.apiBase.slice(7)}`;
    } else if (typeof window !== 'undefined' && window.location) {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      baseOrigin = `${proto}//${window.location.host}${this.apiBase}`;
    } else {
      baseOrigin = 'ws://127.0.0.1:8788';
    }
    const qs = new URLSearchParams({
      token: creds.authToken,
      sessionId: this.sessionId,
    });
    return `${baseOrigin}/api/household/${encodeURIComponent(creds.hubId.trim().toUpperCase())}/ws?${qs.toString()}`;
  }

  private async httpJson<T = any>(
    hubId: string,
    subPath: string,
    opts: { method?: 'GET' | 'POST'; body?: unknown; authToken?: string } = {}
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = opts.authToken ?? this.credentials?.authToken;
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(this.endpointUrl(hubId, subPath), {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    });
    const text = await res.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Invalid JSON from coordinator (${res.status})`);
    }
    return json as T;
  }

  // --- HTTP Lifecycle APIs ---

  public async bootstrapPrimary(opts: {
    hubId: string;
    householdId: string;
    householdGen?: number;
    parentId: string;
    displayName: string;
    initialSnapshot?: HouseholdSnapshotPayload | null;
    reclaim?: boolean;
    resetEntities?: boolean;
    verifiedClaim?: boolean;
    authToken?: string;
    pairEpoch?: string;
    hubCmdKey?: string;
    recoveryCode?: string;
  }): Promise<{
    ok: boolean;
    status?: number;
    seat?: 0 | 1;
    parentId?: string;
    displayName?: string;
    authToken?: string;
    householdGen?: number;
    pairEpoch?: string;
    hubCmdKey?: string;
    hasRecoveryCode?: boolean;
    recovered?: boolean;
    reason?: string;
    snapshot?: HouseholdSnapshotResponse;
  }> {
    let out: any = { ok: false, reason: 'unknown' };
    for (let attempt = 0; attempt < 8; attempt++) {
      out = await this.httpJson<any>(opts.hubId, '/bootstrap', {
        method: 'POST',
        authToken: opts.authToken,
        body: {
          hubId: opts.hubId,
          householdId: opts.householdId,
          householdGen: opts.householdGen ?? 1,
          parentId: opts.parentId,
          displayName: opts.displayName,
          initialSnapshot: opts.initialSnapshot ?? null,
          reclaim: Boolean(opts.reclaim),
          resetEntities: Boolean(opts.resetEntities),
          verifiedClaim: Boolean(opts.verifiedClaim),
          ...(opts.authToken ? { authToken: opts.authToken } : {}),
          ...(opts.pairEpoch ? { pairEpoch: opts.pairEpoch } : {}),
          ...(opts.hubCmdKey ? { hubCmdKey: opts.hubCmdKey } : {}),
          ...(opts.recoveryCode ? { recoveryCode: opts.recoveryCode } : {}),
        },
      });
      if (out.reason !== 'awaiting_hub_attestation') break;
      const waitMs = Math.max(150, Math.min(1000, Number(out.retryAfterMs) || 300));
      await new Promise((r) => setTimeout(r, waitMs));
    }
    if (out.ok && out.snapshot) {
      this.ingestSnapshotMeta(out.snapshot);
    }
    return out;
  }

  public async checkSessionStatus(opts?: {
    hubId?: string;
    authToken?: string;
    pairEpoch?: string;
  }): Promise<{
    ok: boolean;
    status?: number;
    valid?: boolean;
    reason?: string;
    pairEpoch?: string;
    householdGen?: number;
    seat?: 0 | 1;
    hubCmdKey?: string;
  }> {
    const hubId = opts?.hubId ?? this.credentials?.hubId;
    const token = opts?.authToken ?? this.credentials?.authToken;
    const ep = opts?.pairEpoch ?? this.credentials?.pairEpoch ?? '';
    if (!hubId || !token) return { ok: false, status: 401, valid: false, reason: 'not_paired' };
    const qs = ep ? `?pairEpoch=${encodeURIComponent(ep)}` : '';
    return this.httpJson(hubId, `/session-status${qs}`, {
      method: 'GET',
      authToken: token,
    });
  }

  public async generateRecoveryCode(): Promise<{
    ok: boolean;
    recoveryCode?: string;
    reason?: string;
  }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    const out = await this.httpJson<any>(this.credentials.hubId, '/recovery-code', {
      method: 'POST',
      body: {},
    });
    return out;
  }

  public async createSurfaceLink(ttlMs = 60_000): Promise<{
    ok: boolean;
    code?: string;
    expiresAt?: number;
    reason?: string;
  }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    return this.httpJson(this.credentials.hubId, '/tokens/link', {
      method: 'POST',
      body: { ttlMs },
    });
  }

  public async redeemSurfaceLink(
    hubId: string,
    code: string,
    deviceLabel = 'Home Screen App'
  ): Promise<{
    ok: boolean;
    seat?: 0 | 1;
    parentId?: string;
    displayName?: string;
    authToken?: string;
    householdId?: string;
    householdGen?: number;
    pairEpoch?: string;
    hubCmdKey?: string;
    snapshot?: HouseholdSnapshotResponse;
    reason?: string;
  }> {
    const out = await this.httpJson<any>(hubId, '/tokens/redeem', {
      method: 'POST',
      body: { code, deviceLabel },
    });
    if (out.ok && out.snapshot) {
      this.ingestSnapshotMeta(out.snapshot);
    }
    return out;
  }

  public async unpairAll(): Promise<{
    ok: boolean;
    reason?: string;
    householdGen?: number;
    pairEpoch?: string;
  }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    return this.httpJson(this.credentials.hubId, '/unpair-all', {
      method: 'POST',
      body: {},
    });
  }

  public async createInvite(ttlMs = 600_000): Promise<{
    ok: boolean;
    inviteNonce?: string;
    expiresAt?: number;
    householdGen?: number;
    hubId?: string;
    reason?: string;
  }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    return this.httpJson(this.credentials.hubId, '/invites', {
      method: 'POST',
      body: { ttlMs },
    });
  }

  public async joinCoParent(opts: {
    hubId: string;
    householdId: string;
    inviteNonce: string;
    parentId: string;
    displayName: string;
    householdGen?: number;
    pairEpoch?: string;
    authToken?: string;
  }): Promise<{
    ok: boolean;
    seat?: 1;
    parentId?: string;
    displayName?: string;
    authToken?: string;
    householdGen?: number;
    pairEpoch?: string;
    hubCmdKey?: string;
    reason?: string;
    snapshot?: HouseholdSnapshotResponse;
  }> {
    const out = await this.httpJson<any>(opts.hubId, '/join', {
      method: 'POST',
      authToken: opts.authToken,
      body: {
        inviteNonce: opts.inviteNonce,
        parentId: opts.parentId,
        displayName: opts.displayName,
        householdGen: opts.householdGen ?? 0,
        ...(opts.pairEpoch ? { pairEpoch: opts.pairEpoch } : {}),
        ...(opts.authToken ? { authToken: opts.authToken } : {}),
      },
    });
    if (out.ok && out.snapshot) {
      this.ingestSnapshotMeta(out.snapshot);
    }
    return out;
  }

  public async enrollPhysicalCoParent(opts: {
    coParentId: string;
    displayName: string;
  }): Promise<{ ok: boolean; authToken?: string; reason?: string }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    return this.httpJson(this.credentials.hubId, '/enroll-physical', {
      method: 'POST',
      body: opts,
    });
  }

  public async markSeat1HubSynced(seatRev?: number): Promise<boolean> {
    if (!this.credentials) return false;
    const out = await this.httpJson<{ ok: boolean }>(this.credentials.hubId, '/seat/hub-synced', {
      method: 'POST',
      body: typeof seatRev === 'number' ? { seatRev } : {},
    });
    return Boolean(out.ok);
  }

  public async updateSeatName(displayName: string): Promise<{ ok: boolean; reason?: string }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    const out = await this.httpJson<any>(this.credentials.hubId, '/seat/name', {
      method: 'POST',
      body: { displayName },
    });
    if (out.ok) {
      this.credentials = { ...this.credentials, displayName: out.displayName || displayName };
      if (out.presence) this.updatePresence(out.presence);
    }
    return out;
  }

  public async leaveOrRemoveSeat(opts: {
    targetSeat: 0 | 1;
    transferPrimary?: boolean;
  }): Promise<{ ok: boolean; reason?: string }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    const out = await this.httpJson<any>(this.credentials.hubId, '/seat/remove', {
      method: 'POST',
      body: {
        targetSeat: opts.targetSeat,
        transferPrimary: Boolean(opts.transferPrimary),
      },
    });
    if (out.ok && out.presence) {
      this.updatePresence(out.presence);
    }
    return out;
  }

  // --- WebSocket Connection & Hibernation Keepalive ---

  public async connect(creds: DoCredentials): Promise<void> {
    this.credentials = { ...creds, hubId: creds.hubId.trim().toUpperCase() };
    this.closedManually = false;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.openSocket(this.credentials);
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    this.failPendingRpcs('disconnected');
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.close(1000, 'client_disconnect');
      } catch {
        /* ignore */
      }
    }
    this.setConnected(false);
    this.presence = null;
    this.credentials = null;
  }

  private openSocket(creds: DoCredentials): Promise<void> {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      try {
        this.ws.close(1000, 'replaced');
      } catch {
        /* ignore */
      }
      this.ws = null;
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(this.wsEndpointUrl(creds));
      this.ws = ws;

      const connectTimeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            ws.close(4000, 'connect_timeout');
          } catch {
            /* ignore */
          }
          reject(new Error('DO WebSocket connect timed out'));
        }
      }, 6000);

      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        this.reconnectAttempts = 0;
        this.setConnected(true);
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => {
          if (this.ws === ws && ws.readyState === WebSocket.OPEN) {
            try {
              ws.send('ping');
            } catch {
              /* ignore */
            }
          }
        }, 25_000);

        if (this.stateRev > 0) {
          try {
            ws.send(JSON.stringify({ type: 'SYNC_SINCE', sinceRev: this.stateRev }));
          } catch {
            /* ignore */
          }
        }
        if (!settled) {
          settled = true;
          clearTimeout(connectTimeout);
          resolve();
        }
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        if (typeof ev.data !== 'string' || ev.data === 'pong') return;
        this.handleWsMessage(ev.data);
      });

      ws.addEventListener('close', (ev) => {
        if (this.ws !== ws) return;
        this.ws = null;
        if (this.pingTimer) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        this.setConnected(false);
        this.failPendingRpcs('socket_closed');
        if (!settled) {
          settled = true;
          clearTimeout(connectTimeout);
          reject(new Error(`DO WebSocket closed (${ev.code})`));
        }
        if (!this.closedManually && this.credentials) {
          if (ev.code === 4001) {
            this.closedManually = true;
            for (const cb of this.seatRevokedListeners) cb('seat_revoked');
          } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
            // Probe /session-status: HTTP 401 on WS handshake surfaces as close code 1006.
            // Stop reconnecting immediately if our token or pairEpoch was revoked.
            void this.checkSessionStatus()
              .then((st) => {
                if (this.closedManually || !this.credentials) return;
                if (st.status === 401 || st.valid === false) {
                  this.closedManually = true;
                  const reason = st.reason || 'seat_revoked';
                  for (const cb of this.seatRevokedListeners) cb(reason);
                  return;
                }
                this.scheduleReconnect();
              })
              .catch(() => {
                if (!this.closedManually && this.credentials) {
                  this.scheduleReconnect();
                }
              });
          } else {
            this.scheduleReconnect();
          }
        }
      });

      ws.addEventListener('error', () => {
        /* close event handles state and reconnect */
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.closedManually || !this.credentials) return;
    const delayMs = Math.min(15_000, 1000 * Math.pow(2, Math.min(4, this.reconnectAttempts)));
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closedManually || !this.credentials) return;
      void this.openSocket(this.credentials).catch(() => {
        this.scheduleReconnect();
      });
    }, delayMs);
  }

  private ingestSnapshotMeta(snap: HouseholdSnapshotResponse & { seat?: number }): void {
    if (typeof snap.meta?.stateRev === 'number') {
      this.stateRev = snap.meta.stateRev;
    }
    if (typeof snap.meta?.lockEpoch === 'number') {
      this.lockEpoch = snap.meta.lockEpoch;
    }
    if (this.credentials && (snap.seat === 0 || snap.seat === 1)) {
      this.credentials = { ...this.credentials, seat: snap.seat };
    }
    if (snap.presence) {
      this.updatePresence(snap.presence);
    }
  }

  private updatePresence(next: HouseholdPresence): void {
    this.presence = next;
    if (typeof next.stateRev === 'number' && next.stateRev > this.stateRev) {
      this.stateRev = next.stateRev;
    }
    if (typeof next.lockEpoch === 'number' && next.lockEpoch > this.lockEpoch) {
      this.lockEpoch = next.lockEpoch;
    }
    for (const cb of this.presenceListeners) cb(next);
  }

  private handleWsMessage(raw: string): void {
    let msg: any;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.reqId && this.pendingRpcs.has(msg.reqId)) {
      const rpc = this.pendingRpcs.get(msg.reqId)!;
      this.pendingRpcs.delete(msg.reqId);
      clearTimeout(rpc.timer);
      rpc.resolve(msg);
      // Let presence/epoch updates on the RPC response propagate below too if applicable.
    }

    switch (msg.type) {
      case 'STATE_SNAPSHOT': {
        this.ingestSnapshotMeta(msg);
        for (const cb of this.snapshotListeners) cb(msg);
        break;
      }
      case 'STATE_PATCH': {
        if (typeof msg.stateRev === 'number' && msg.stateRev > this.stateRev) {
          this.stateRev = msg.stateRev;
        }
        if (typeof msg.lockEpoch === 'number' && msg.lockEpoch > this.lockEpoch) {
          this.lockEpoch = msg.lockEpoch;
        }
        for (const cb of this.patchListeners) cb(msg as StatePatchEvent);
        break;
      }
      case 'SYNC_EVENTS': {
        const events = Array.isArray(msg.events) ? msg.events : [];
        for (const evt of events) {
          if (typeof evt.rev === 'number' && evt.rev > this.stateRev) {
            this.stateRev = evt.rev;
          }
          if (typeof evt.lockEpoch === 'number' && evt.lockEpoch > this.lockEpoch) {
            this.lockEpoch = evt.lockEpoch;
          }
          const patch: StatePatchEvent = {
            type: 'STATE_PATCH',
            stateRev: evt.rev,
            lockEpoch: evt.lockEpoch,
            actorParentId: evt.actorParentId,
            delta: evt.delta,
          };
          for (const cb of this.patchListeners) cb(patch);
        }
        break;
      }
      case 'PRESENCE_UPDATE': {
        if (msg.presence) this.updatePresence(msg.presence);
        break;
      }
      case 'LOCK_REVOKED': {
        if (typeof msg.newLockEpoch === 'number' && msg.newLockEpoch > this.lockEpoch) {
          this.lockEpoch = msg.newLockEpoch;
        }
        for (const cb of this.lockRevokedListeners) cb(msg as LockRevokedEvent);
        break;
      }
      case 'SEAT_REVOKED': {
        const reason = typeof msg.reason === 'string' ? msg.reason : 'seat_revoked';
        this.closedManually = true;
        for (const cb of this.seatRevokedListeners) cb(reason);
        break;
      }
      case 'LOCK_RESULT':
      case 'LOCK_RELEASE_RESULT':
      case 'COMMIT_RESULT':
      case 'OUTCOME_RESULT': {
        if (msg.presence) this.updatePresence(msg.presence);
        if (typeof msg.lockEpoch === 'number' && msg.lockEpoch > this.lockEpoch) {
          this.lockEpoch = msg.lockEpoch;
        }
        if (typeof msg.stateRev === 'number' && msg.stateRev > this.stateRev) {
          this.stateRev = msg.stateRev;
        }
        break;
      }
      default:
        break;
    }
  }

  private failPendingRpcs(reason: string): void {
    for (const [id, rpc] of this.pendingRpcs.entries()) {
      clearTimeout(rpc.timer);
      rpc.reject(new Error(reason));
      this.pendingRpcs.delete(id);
    }
  }

  private sendWsRpc<T = any>(payload: Record<string, unknown>, timeoutMs = 5000): Promise<T> {
    if (!this.isConnected() || !this.ws) {
      return Promise.reject(new Error('ws_not_connected'));
    }
    const reqId = `r_${++this.reqCounter}_${Date.now().toString(36)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRpcs.delete(reqId);
        reject(new Error('ws_rpc_timeout'));
      }, timeoutMs);
      this.pendingRpcs.set(reqId, { resolve, reject, timer });
      try {
        this.ws!.send(JSON.stringify({ ...payload, reqId }));
      } catch (err) {
        clearTimeout(timer);
        this.pendingRpcs.delete(reqId);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  // --- Linearizable Operations (WS first, HTTP fallback) ---

  public async acquireLock(reason = 'edit'): Promise<LockAcquireResult> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    try {
      return await this.sendWsRpc<LockAcquireResult>({ type: 'LOCK_ACQUIRE', reason });
    } catch {
      const out = await this.httpJson<LockAcquireResult>(this.credentials.hubId, '/lock/acquire', {
        method: 'POST',
        body: { sessionId: this.sessionId, reason },
      });
      if (out.presence) this.updatePresence(out.presence);
      if (typeof out.lockEpoch === 'number' && out.lockEpoch > this.lockEpoch) {
        this.lockEpoch = out.lockEpoch;
      }
      return out;
    }
  }

  public async heartbeatLock(
    lockEpoch?: number
  ): Promise<{ ok: boolean; reason?: string; lockEpoch?: number }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    const ep = lockEpoch ?? this.lockEpoch;
    try {
      return await this.sendWsRpc({ type: 'LOCK_HEARTBEAT', lockEpoch: ep });
    } catch {
      return this.httpJson(this.credentials.hubId, '/lock/heartbeat', {
        method: 'POST',
        body: { sessionId: this.sessionId, lockEpoch: ep },
      });
    }
  }

  public async releaseLock(lockEpoch?: number): Promise<{ ok: boolean; reason?: string }> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    const ep = lockEpoch ?? this.lockEpoch;
    try {
      return await this.sendWsRpc({ type: 'LOCK_RELEASE', lockEpoch: ep });
    } catch {
      const out = await this.httpJson<any>(this.credentials.hubId, '/lock/release', {
        method: 'POST',
        body: { sessionId: this.sessionId, lockEpoch: ep },
      });
      if (out.presence) this.updatePresence(out.presence);
      return out;
    }
  }

  public async takeoverLock(reason = 'takeover'): Promise<LockAcquireResult> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    try {
      return await this.sendWsRpc<LockAcquireResult>({ type: 'LOCK_TAKEOVER', reason });
    } catch {
      const out = await this.httpJson<LockAcquireResult>(this.credentials.hubId, '/lock/takeover', {
        method: 'POST',
        body: { sessionId: this.sessionId, reason },
      });
      if (out.presence) this.updatePresence(out.presence);
      if (typeof out.lockEpoch === 'number' && out.lockEpoch > this.lockEpoch) {
        this.lockEpoch = out.lockEpoch;
      }
      return out;
    }
  }

  public async commitOp(
    op: HouseholdCommitOp,
    baseStateRev?: number,
    lockEpoch?: number
  ): Promise<CommitResult> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    const rev = baseStateRev ?? this.stateRev;
    const ep = lockEpoch ?? this.lockEpoch;
    try {
      return await this.sendWsRpc<CommitResult>({
        type: 'COMMIT_OP',
        op,
        baseStateRev: rev,
        lockEpoch: ep,
      });
    } catch {
      const out = await this.httpJson<CommitResult>(this.credentials.hubId, '/commit', {
        method: 'POST',
        body: { sessionId: this.sessionId, op, baseStateRev: rev, lockEpoch: ep },
      });
      if (typeof out.stateRev === 'number' && out.stateRev > this.stateRev) {
        this.stateRev = out.stateRev;
      }
      if (typeof out.lockEpoch === 'number' && out.lockEpoch > this.lockEpoch) {
        this.lockEpoch = out.lockEpoch;
      }
      return out;
    }
  }

  public async ingestHubOutcome(outcome: {
    eventId: string;
    recordId?: number;
    hubId?: string;
    childId: string;
    taskId: string;
    pointsAwarded?: number;
    timestamp?: number;
    outcome?: string;
    status?: string;
  }): Promise<OutcomeIngestResult> {
    if (!this.credentials) return { ok: false, reason: 'not_paired' };
    try {
      return await this.sendWsRpc<OutcomeIngestResult>({
        type: 'INGEST_HUB_OUTCOME',
        outcome,
      });
    } catch {
      const out = await this.httpJson<OutcomeIngestResult>(this.credentials.hubId, '/outcome', {
        method: 'POST',
        body: outcome,
      });
      if (typeof out.stateRev === 'number' && out.stateRev > this.stateRev) {
        this.stateRev = out.stateRev;
      }
      return out;
    }
  }
}
