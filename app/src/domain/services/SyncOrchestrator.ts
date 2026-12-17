/**
 * @file SyncOrchestrator.ts
 * @description Owns desired-state pushes: revision bump, outbox, publish, ACK, drain.
 * @see docs/tech-design/sync_desired_reported_architecture.md
 */

import type { IMqttBrokerClient } from '../ports/IMqttBrokerClient.js';
import type { ISyncOutboxPort } from '../ports/ISyncOutboxPort.js';
import type { IConfigRevisionStore } from '../ports/IConfigRevisionStore.js';
import {
  SYNC_ACTIONS,
  newSyncRequestId,
  parseSyncAck,
  type SyncAckPayload,
  type SyncChannel,
  type SyncOutboxRecord,
  type SyncRequestPayload,
} from '../entities/SyncContracts.js';
import {
  buildDesiredEnvelope,
  buildHubCmdTopic,
  buildUnifiedDesiredEnvelope,
  contentHashHex,
  type UnifiedDesiredSections,
} from '../entities/HfmpContracts.js';
import {
  MQTT_HARD_BUDGET_BYTES,
  utf8ByteLength,
} from '../evolution/mqttBudget.js';

export interface SyncOrchestratorDeps {
  householdId: string;
  getHubId: () => string;
  mqtt: Pick<IMqttBrokerClient, 'publish'> & Partial<Pick<IMqttBrokerClient, 'isConnected'>>;
  outbox: ISyncOutboxPort;
  revisions: IConfigRevisionStore;
  ackTimeoutMs?: number;
  /** Stable PWA device id stamped on every desired-state envelope. */
  getClientId: () => string;
  /** Current monotonic fencing token from DO edit lock. */
  getLockEpoch?: () => number | undefined;
  /** Current friendly parent/phone display name. */
  getPhoneName?: () => string | undefined;
}

type AckWaiter = {
  requestId: string;
  resolve: (ack: SyncAckPayload) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

const textEncoder = new TextEncoder();

/** Hub rejected desired-state; carries ACK so callers can catch up past applied_config_version. */
export class SyncRejectedError extends Error {
  readonly ack: SyncAckPayload;

  constructor(ack: SyncAckPayload) {
    const reason = ack.reason ? ` (${ack.reason})` : '';
    const hint =
      ack.reason === 'already_paired'
        ? ' This hub is paired to another phone (or an old install) — More → Show Pair QR on hub, then scan it; or Factory Reset.'
        : ack.reason === 'not_paired'
          ? ' Pair this phone to the hub before syncing.'
          : ack.reason === 'stale_version'
            ? ' Hub has a newer config — revision will catch up and retry.'
            : ack.reason === 'stale_lock_epoch'
              ? ' A newer parent edit superseded this sync.'
              : '';
    super(`Hub rejected sync request_id=${ack.request_id}${reason}.${hint}`);
    this.name = 'SyncRejectedError';
    this.ack = ack;
  }
}

export class SyncOrchestrator {
  private readonly ackTimeoutMs: number;
  private readonly pendingAcks = new Map<string, AckWaiter>();
  private draining = false;
  /** Last hub applied_config_version from ACK / handshake / SYNC_REQUEST. */
  private lastHubAppliedVersion = 0;
  /** Last content-hash ACK'd by hub — skip republish when SSOT unchanged. */
  private lastAckedContentHash: string | null = null;

  constructor(private readonly deps: SyncOrchestratorDeps) {
    this.ackTimeoutMs = deps.ackTimeoutMs ?? 15_000;
  }

  public getConfigVersion(): Promise<number> {
    return this.deps.revisions.getConfigVersion();
  }

  public bumpRevision(): Promise<number> {
    return this.deps.revisions.bumpConfigVersion();
  }

  /** Remember hub applied revision so the next push cannot +1 from a lagging local store. */
  public noteHubAppliedVersion(applied: number | undefined): void {
    if (typeof applied !== 'number' || !Number.isFinite(applied) || applied < 0) return;
    if (applied > this.lastHubAppliedVersion) {
      this.lastHubAppliedVersion = Math.floor(applied);
    }
  }

  /**
   * Ensure the wire config_version is at least hub applied (and local store).
   * Hub accepts equal versions; lagging phones must jump up so empty fan-out /
   * deletes are not stale-rejected forever (PWA is SSOT for quests).
   */
  public async ensurePublishableConfigVersion(requested?: number): Promise<number> {
    const local = await this.deps.revisions.getConfigVersion();
    const base = typeof requested === 'number' && Number.isFinite(requested) ? requested : local;
    const target = Math.max(base, local, this.lastHubAppliedVersion);
    if (target !== local) {
      return this.deps.revisions.setConfigVersion(target);
    }
    return target;
  }

  public async handleSyncRequest(
    request: SyncRequestPayload,
    push: (opts: { expectAck: boolean; configVersion: number; force?: boolean }) => Promise<void>
  ): Promise<boolean> {
    const local = await this.deps.revisions.getConfigVersion();
    const applied = request.applied_config_version ?? 0;
    this.noteHubAppliedVersion(applied);
    // Hub RAM empty this boot, or post-reclaim snapshot demand. Always push with force=true
    // so an in-memory lastAckedContentHash from before the hub rebooted never suppresses
    // the snapshot push (which also carries Evolution L1/Geared CDN URLs for Collection).
    if (request.needs_snapshot || local < applied) {
      const version = await this.ensurePublishableConfigVersion(Math.max(local, applied));
      await push({ expectAck: true, configVersion: version, force: true });
      return true;
    }
    if (local === 0 && applied === 0) {
      await push({ expectAck: true, configVersion: local, force: true });
      return true;
    }
    if (local > applied) {
      await push({ expectAck: true, configVersion: local, force: true });
      return true;
    }
    return false;
  }

  public onInboundMessage(raw: unknown): void {
    const ack = parseSyncAck(raw);
    if (!ack) return;
    this.noteHubAppliedVersion(ack.applied_config_version);
    const waiter = this.pendingAcks.get(ack.request_id);
    if (!waiter) return;
    clearTimeout(waiter.timer);
    this.pendingAcks.delete(ack.request_id);
    if (ack.ok) waiter.resolve(ack);
    else waiter.reject(new SyncRejectedError(ack));
  }

  public waitForAck(requestId: string): Promise<SyncAckPayload> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(requestId);
        reject(new Error(`Hub did not acknowledge sync in time (request_id=${requestId}).`));
      }, this.ackTimeoutMs);
      this.pendingAcks.set(requestId, { requestId, resolve, reject, timer });
    });
  }

  /**
   * Phase 2: one MQTT publish for household and/or bands sections (same rev).
   * Skips publish when content-hash matches last ACK'd SSOT and hub rev is current.
   */
  public async publishUnifiedDesired(opts: {
    sections: UnifiedDesiredSections;
    expectAck: boolean;
    configVersion: number;
    /** Force publish even when hash matches (explicit parent Sync). */
    force?: boolean;
    _staleRetried?: boolean;
    _requestId?: string;
  }): Promise<SyncAckPayload | null> {
    const hash = contentHashHex(opts.sections);
    const configVersion = await this.ensurePublishableConfigVersion(opts.configVersion);
    if (
      !opts.force &&
      !opts._staleRetried &&
      this.lastAckedContentHash === hash &&
      this.lastHubAppliedVersion >= configVersion
    ) {
      console.info('[Sync] SSOT content-hash match — skip unified desired publish', {
        hash,
        configVersion,
      });
      return {
        action: SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC_ACK,
        request_id: opts._requestId ?? 'hash_short_circuit',
        applied_config_version: this.lastHubAppliedVersion,
        ok: true,
        reason: 'already_in_sync',
      };
    }

    const requestId = opts._requestId ?? newSyncRequestId();
    const hubId = this.deps.getHubId();
    const envelope = buildUnifiedDesiredEnvelope({
      sections: opts.sections,
      requestId,
      configVersion,
      expectAck: opts.expectAck,
      householdId: this.deps.householdId,
      hubId,
      clientId: this.deps.getClientId(),
      hash,
      lockEpoch: this.deps.getLockEpoch?.(),
      phoneName: this.deps.getPhoneName?.(),
    });
    return this.publishEnvelope({
      channel: 'unified',
      envelope,
      requestId,
      configVersion,
      expectAck: opts.expectAck,
      contentHash: hash,
      allowStaleRetry: !opts._staleRetried,
      onStaleRetry: (nextVersion) =>
        this.publishUnifiedDesired({
          sections: opts.sections,
          expectAck: opts.expectAck,
          configVersion: nextVersion,
          force: true,
          _staleRetried: true,
        }),
    });
  }

  public async publishDesired(opts: {
    channel: SyncChannel;
    body: Record<string, unknown>;
    expectAck: boolean;
    configVersion: number;
    /** Internal: already retried after stale_version — do not loop. */
    _staleRetried?: boolean;
  }): Promise<SyncAckPayload | null> {
    const hubId = this.deps.getHubId();
    // Jump past a lagging local revision / known hub applied so deletes and empty
    // fan-out are not forever stale-rejected (PWA is SSOT for quests).
    const configVersion = await this.ensurePublishableConfigVersion(opts.configVersion);
    const requestId =
      typeof opts.body.request_id === 'string' && !opts._staleRetried
        ? opts.body.request_id
        : newSyncRequestId();
    const action =
      opts.channel === 'bands'
        ? SYNC_ACTIONS.BAND_REGISTRY_SYNC
        : SYNC_ACTIONS.HOUSEHOLD_STATE_SYNC;

    const envelope = buildDesiredEnvelope({
      body: opts.body,
      action,
      requestId,
      configVersion,
      expectAck: opts.expectAck,
      householdId: this.deps.householdId,
      hubId,
      clientId: this.deps.getClientId(),
      lockEpoch: this.deps.getLockEpoch?.(),
      phoneName: this.deps.getPhoneName?.(),
    });
    return this.publishEnvelope({
      channel: opts.channel === 'bands' ? 'bands' : 'household',
      envelope,
      requestId,
      configVersion,
      expectAck: opts.expectAck,
      allowStaleRetry: !opts._staleRetried,
      onStaleRetry: (nextVersion) => {
        const bodyWithoutId = { ...opts.body };
        delete bodyWithoutId.request_id;
        return this.publishDesired({
          channel: opts.channel,
          body: bodyWithoutId,
          expectAck: opts.expectAck,
          configVersion: nextVersion,
          _staleRetried: true,
        });
      },
    });
  }

  private async publishEnvelope(opts: {
    channel: SyncChannel;
    envelope: Record<string, unknown>;
    requestId: string;
    configVersion: number;
    expectAck: boolean;
    contentHash?: string;
    allowStaleRetry: boolean;
    onStaleRetry: (nextVersion: number) => Promise<SyncAckPayload | null>;
  }): Promise<SyncAckPayload | null> {
    const hubId = this.deps.getHubId();
    // HFMP Phase 3: all desired / sync cmds prefer `/cmd` (hub still aliases legacy topics).
    const topic = buildHubCmdTopic(this.deps.householdId, hubId);
    const payloadJson = JSON.stringify(opts.envelope);
    const payloadBytes = utf8ByteLength(payloadJson);
    // Hub RX buffer is 16 KiB — oversize publishes are silently dropped on device
    // (no ACK) while telemetry still keeps the PWA "Online". Fail closed with a
    // clear error instead of a 15s timeout that looks like a connection bug.
    if (payloadBytes > MQTT_HARD_BUDGET_BYTES) {
      throw new Error(
        `Household sync payload too large for the hub (${payloadBytes} > ${MQTT_HARD_BUDGET_BYTES} bytes). ` +
          'Remove some quests or approve fewer adventure-art looks, then try Sync to Hub again.'
      );
    }

    const requestId = opts.requestId;
    const configVersion = opts.configVersion;
    const record: SyncOutboxRecord = {
      idempotencyKey: requestId,
      channel: opts.channel,
      configVersion,
      topic,
      payloadJson,
      createdAt: Date.now(),
      attempts: 0,
    };
    await this.deps.outbox.enqueue(record);

    // Brief reconnect wait — mqtt.js often emits close/reconnect right after a
    // successful HUB_CLAIM, which previously threw "Hub is offline" while the
    // Online chip (claim ACK) was still green.
    if (this.deps.mqtt.isConnected && !(await this.waitUntilMqttConnected(2500))) {
      await this.deps.outbox.markAttempt(requestId, 'offline');
      if (opts.expectAck) {
        throw new Error('Cloud broker disconnected — desired state queued in outbox');
      }
      return null;
    }

    const ackPromise = opts.expectAck ? this.waitForAck(requestId) : null;
    try {
      await this.deps.mqtt.publish(topic, textEncoder.encode(payloadJson), 1);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // One more reconnect attempt when publish races a socket blip.
      if (/not connected/i.test(message) && (await this.waitUntilMqttConnected(2500))) {
        try {
          await this.deps.mqtt.publish(topic, textEncoder.encode(payloadJson), 1);
        } catch (retryErr) {
          const retryMessage = retryErr instanceof Error ? retryErr.message : String(retryErr);
          await this.deps.outbox.markAttempt(requestId, retryMessage);
          const waiter = this.pendingAcks.get(requestId);
          if (waiter) {
            clearTimeout(waiter.timer);
            this.pendingAcks.delete(requestId);
          }
          throw retryErr instanceof Error ? retryErr : new Error(retryMessage);
        }
      } else {
        await this.deps.outbox.markAttempt(requestId, message);
        const waiter = this.pendingAcks.get(requestId);
        if (waiter) {
          clearTimeout(waiter.timer);
          this.pendingAcks.delete(requestId);
        }
        throw err instanceof Error ? err : new Error(message);
      }
    }

    if (!ackPromise) {
      if (opts.contentHash) this.lastAckedContentHash = opts.contentHash;
      await this.deps.outbox.acknowledge(requestId);
      return null;
    }

    try {
      const ack = await ackPromise;
      this.noteHubAppliedVersion(ack.applied_config_version);
      if (opts.contentHash) this.lastAckedContentHash = opts.contentHash;
      await this.deps.outbox.acknowledge(requestId);
      return ack;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await this.deps.outbox.markAttempt(requestId, message);

      // Fatal ownership rejection: clear entire outbox so an un-paired phone stops flooding the hub.
      if (
        err instanceof SyncRejectedError &&
        (err.ack.reason === 'already_paired' ||
          err.ack.reason === 'not_owner' ||
          err.ack.reason === 'not_paired')
      ) {
        console.warn('[Sync] Fatal ownership rejection — clearing local outbox queue', {
          reason: err.ack.reason,
          requestId,
        });
        await this.clearOutbox();
        throw err;
      }

      if (err instanceof SyncRejectedError && err.ack.reason === 'stale_lock_epoch') {
        console.info('[Sync] Stale lock_epoch superseded — dropping obsolete outbox entry', {
          requestId,
        });
        await this.deps.outbox.acknowledge(requestId);
        throw err;
      }

      // Stale wire revision: drop the dead outbox row, jump past hub applied, republish once.
      if (
        opts.allowStaleRetry &&
        err instanceof SyncRejectedError &&
        err.ack.reason === 'stale_version'
      ) {
        this.noteHubAppliedVersion(err.ack.applied_config_version);
        await this.deps.outbox.acknowledge(requestId);
        const nextVersion = await this.ensurePublishableConfigVersion(
          err.ack.applied_config_version ?? this.lastHubAppliedVersion
        );
        console.info(
          '[Sync] stale_version — republishing desired state at config_version=%d',
          nextVersion
        );
        return opts.onStaleRetry(nextVersion);
      }

      throw err;
    }
  }

  /**
   * Poll until the broker socket reports connected, or timeout.
   * Returns true when connected (or when isConnected is not provided).
   *
   * Must invoke isConnected as a method on the mqtt deps object — extracting the
   * function unbound breaks class adapters (MqttWebSocketAdapter) that read
   * `this.client` (Safari: "undefined is not an object (evaluating 'this.client')").
   */
  private async waitUntilMqttConnected(timeoutMs: number): Promise<boolean> {
    const mqtt = this.deps.mqtt;
    if (typeof mqtt.isConnected !== 'function') return true;
    const isUp = () => Boolean(mqtt.isConnected!.call(mqtt));
    if (isUp()) return true;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      await new Promise((r) => setTimeout(r, 100));
      if (isUp()) return true;
    }
    return isUp();
  }

  public async clearOutbox(): Promise<void> {
    if (typeof this.deps.outbox.clear === 'function') {
      try {
        await this.deps.outbox.clear();
      } catch (err) {
        console.warn('[Sync] Failed to clear outbox', err);
      }
    }
  }

  public async drainOutbox(): Promise<number> {
    if (this.draining) return 0;
    if (this.deps.mqtt.isConnected && !(await this.waitUntilMqttConnected(2500))) return 0;
    this.draining = true;
    let drained = 0;
    try {
      for (const row of await this.deps.outbox.peekAll()) {
        try {
          await this.deps.mqtt.publish(row.topic, textEncoder.encode(row.payloadJson), 1);
          const parsed = JSON.parse(row.payloadJson) as {
            expect_ack?: boolean;
            request_id?: string;
          };
          if (parsed.expect_ack && parsed.request_id) {
            await this.waitForAck(parsed.request_id);
          }
          await this.deps.outbox.acknowledge(row.idempotencyKey);
          drained += 1;
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await this.deps.outbox.markAttempt(row.idempotencyKey, message);
          if (
            err instanceof SyncRejectedError &&
            (err.ack.reason === 'already_paired' ||
              err.ack.reason === 'not_owner' ||
              err.ack.reason === 'not_paired')
          ) {
            console.warn(
              '[Sync] Fatal ownership rejection during drain — clearing entire outbox and halting',
              { reason: err.ack.reason }
            );
            await this.clearOutbox();
            break;
          }
          // Keep draining remaining rows — one bad publish must not block the queue.
          continue;
        }
      }
    } finally {
      this.draining = false;
    }
    return drained;
  }
}
