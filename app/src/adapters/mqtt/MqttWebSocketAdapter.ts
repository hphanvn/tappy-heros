/// <reference types="vite/client" />
/**
 * @file MqttWebSocketAdapter.ts
 * @description Concrete implementation of IMqttBrokerClient using MQTT over WebSockets (WSS).
 * Connects the companion PWA to the EMQX / IoT broker for bidirectional Hub synchronization.
 */

import mqtt, { MqttClient } from 'mqtt';
import { IMqttBrokerClient } from '../../domain/ports/IMqttBrokerClient.js';

export type ConnectionStateListener = (connected: boolean) => void;

export interface MqttWillMessage {
  topic: string;
  payload: string;
  qos: 0 | 1;
  retain: boolean;
}

/**
 * Returns true when a broker-retained MQTT message must be ignored because it
 * carries transient hub telemetry, events, or setup scans (e.g. a stale Build #124
 * telemetry packet cached on the broker from an older session).
 * Only `/pairing`, `/companion/state`, and `/parents/[01]/presence` legitimately use MQTT retain.
 */
export function shouldIgnoreRetainedBrokerTopic(topic: string, retain?: boolean): boolean {
  if (!retain) return false;
  const clean = (topic ?? '').trim();
  if (!clean) return false;
  if (
    clean.endsWith('/pairing') ||
    clean.endsWith('/companion/state') ||
    /\/parents\/[01]\/presence$/.test(clean)
  ) {
    return false;
  }
  return (
    clean.endsWith('/telemetry') ||
    clean.endsWith('/evt') ||
    clean.endsWith('/tasks/inbound') ||
    clean.endsWith('/admin') ||
    clean.endsWith('/setup')
  );
}

export class MqttWebSocketAdapter implements IMqttBrokerClient {
  private client: MqttClient | null = null;
  private connected: boolean = false;
  private brokerUrl: string;
  /** Last JWT (or empty for env auth) so forceReconnect keeps credentials. */
  private lastJwtToken: string = '';
  /** Optional MQTT Last Will & Testament for parent seat online presence. */
  private willMessage: MqttWillMessage | null = null;
  /** One handler per topic pattern (replace on re-subscribe — never stack). */
  private topicHandlers: Map<string, (topic: string, payload: Uint8Array) => void> = new Map();
  private listeners: Set<ConnectionStateListener> = new Set();

  public setWill(will: MqttWillMessage | null): void {
    this.willMessage = will ? { ...will } : null;
  }

  public async reconnectWithWill(will: MqttWillMessage | null): Promise<void> {
    this.setWill(will);
    await this.forceReconnect();
  }

  private static normalizeBrokerUrl(url?: string): string {
    const raw = (url ?? '').trim();
    if (!raw || raw.includes('broker.emqx.io')) {
      return 'wss://your-broker.emqxsl.com:8084/mqtt';
    }
    return raw;
  }

  constructor(brokerUrl?: string) {
    this.brokerUrl = MqttWebSocketAdapter.normalizeBrokerUrl(
      brokerUrl || import.meta.env.VITE_MQTT_BROKER_URL
    );
  }

  public onConnectionChange(listener: ConnectionStateListener): () => void {
    this.listeners.add(listener);
    listener(this.connected);
    return () => this.listeners.delete(listener);
  }

  private notifyListeners(connected: boolean): void {
    this.connected = connected;
    for (const listener of this.listeners) {
      listener(connected);
    }
  }

  public async connect(jwtToken: string = ''): Promise<void> {
    // Already live — common when React Strict Mode remounts the MQTT effect.
    if (this.client?.connected || this.connected) return;

    // A prior connect/disconnect may still be winding down (Strict Mode). Drop it
    // before opening a new socket so the end() callback cannot null a newer client.
    if (this.client) {
      await this.disconnect();
    }

    this.lastJwtToken = jwtToken;
    const envUsername = import.meta.env.VITE_MQTT_USERNAME;
    const envPassword = import.meta.env.VITE_MQTT_PASSWORD;
    const hasJwt = Boolean(jwtToken);
    const hasEnvAuth = Boolean(envUsername && envPassword);
    // Fail closed: never connect anonymously in production (or when auth is required).
    const requireAuth =
      import.meta.env.PROD === true ||
      import.meta.env.VITE_MQTT_REQUIRE_AUTH === 'true' ||
      import.meta.env.VITE_MQTT_REQUIRE_AUTH === true;
    if (!hasJwt && !hasEnvAuth && requireAuth) {
      throw new Error(
        'MQTT credentials required (set VITE_MQTT_USERNAME / VITE_MQTT_PASSWORD, or pass a JWT)'
      );
    }
    if (!hasJwt && !hasEnvAuth) {
      console.warn(
        '[MQTT Adapter] Connecting without credentials — set VITE_MQTT_USERNAME/PASSWORD for production'
      );
    }

    return new Promise((resolve, reject) => {
      // Stable-enough client id per connect attempt; forceReconnect mints a fresh one
      // so brokers drop the zombie session quickly after mobile OS suspend.
      const clientId = `pwa_${Math.random().toString(16).substring(2, 10)}`;

      // No auto-reconnect on the *initial* attempt — App effect retries with backoff.
      // After resolve(), mqtt.js may still emit close/reconnect for SoftAP→home Wi‑Fi;
      // onConnectionChange keeps React in sync without re-subscribing handlers.
      const client = mqtt.connect(this.brokerUrl, {
        clientId,
        clean: true,
        connectTimeout: 10000,
        reconnectPeriod: 2000,
        // 20s PINGREQ stays under common mobile carrier / NAT idle timeouts (~30–60s).
        keepalive: 20,
        resubscribe: true,
        username: hasJwt ? 'jwt_auth' : (envUsername || undefined),
        password: hasJwt ? jwtToken : (envPassword || undefined),
        ...(this.willMessage ? { will: this.willMessage } : {}),
      });
      this.client = client;
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;

      const finishOk = () => {
        if (settled) return;
        settled = true;
        if (timeout !== undefined) clearTimeout(timeout);
        resolve();
      };
      const finishErr = (err: Error) => {
        if (settled) return;
        settled = true;
        if (timeout !== undefined) clearTimeout(timeout);
        // Tear down so a late connect cannot leave us subscribed-less with listeners up.
        if (this.client === client) {
          this.client = null;
          this.notifyListeners(false);
          try {
            client.end(true);
          } catch {
            /* ignore */
          }
        }
        reject(err);
      };

      timeout = setTimeout(() => {
        if (this.client === client && !this.connected) {
          finishErr(new Error('MQTT connect timed out'));
        }
      }, 8000);

      const onConnect = () => {
        // Ignore stale sockets if disconnect() replaced this.client.
        if (this.client !== client) return;
        this.notifyListeners(true);
        for (const topic of this.topicHandlers.keys()) {
          client.subscribe(topic, { qos: 1 });
        }
        finishOk();
      };

      client.on('connect', onConnect);

      client.on('message', (topic, payloadBuffer, packet) => {
        if (this.client !== client) return;
        const payload = new Uint8Array(payloadBuffer);
        // Never process empty retained-clear payloads
        if (payload.byteLength === 0) return;

        // Ignore stale broker-retained telemetry/event packets (prevents ghost Build #124 / false Online)
        if (shouldIgnoreRetainedBrokerTopic(topic, packet?.retain)) {
          if (topic.endsWith('/telemetry')) {
            try {
              // Purge the stale retained telemetry message from the broker permanently
              client.publish(topic, new Uint8Array(0) as unknown as Buffer, { qos: 0, retain: true });
            } catch {
              /* ignore purge errors */
            }
          }
          return;
        }

        for (const [pattern, handler] of this.topicHandlers.entries()) {
          if (this.matchesTopic(pattern, topic)) {
            handler(topic, payload);
          }
        }
      });

      client.on('close', () => {
        if (this.client !== client) return;
        this.notifyListeners(false);
      });

      client.on('error', (err) => {
        console.warn('[MQTT Adapter] Connection error:', err);
        if (this.client !== client) return;
        // Only fail the connect() promise before first successful open.
        // Later transport blips are surfaced via onConnectionChange / close.
        if (!settled) {
          finishErr(err instanceof Error ? err : new Error(String(err)));
        } else {
          this.notifyListeners(false);
        }
      });
    });
  }

  public async disconnect(): Promise<void> {
    const client = this.client;
    if (!client) return;
    // Detach immediately so an in-flight connect() can open a fresh socket without
    // the prior end() callback clearing the new this.client reference.
    this.client = null;
    this.notifyListeners(false);
    await new Promise<void>((resolve) => {
      try {
        client.end(true, () => resolve());
      } catch {
        resolve();
      }
      // mqtt.js sometimes omits the end callback in browser builds.
      setTimeout(() => resolve(), 500);
    });
  }

  /** Drop all topic handlers (call on effect cleanup so StrictMode cannot stack). */
  public clearHandlers(): void {
    this.topicHandlers.clear();
  }

  public async subscribe(
    topic: string,
    handler: (topic: string, payload: Uint8Array) => void
  ): Promise<void> {
    // Replace — never push — so reconnect / StrictMode remount cannot double-fire.
    this.topicHandlers.set(topic, handler);

    if (this.client && this.connected) {
      await new Promise<void>((resolve, reject) => {
        this.client!.subscribe(topic, { qos: 1 }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  }

  public async publish(
    topic: string,
    payload: Uint8Array | string,
    qos: 0 | 1 | 2 = 1,
    retain: boolean = false
  ): Promise<void> {
    if (!this.client || !this.connected) {
      throw new Error(`Cannot publish to '${topic}': MQTT client is not connected`);
    }

    // mqtt.js's browser build accepts a plain Uint8Array at runtime — only its Node-oriented
    // type declarations demand Buffer, which doesn't exist as a global in the browser. Cast
    // past the type check rather than polyfilling/importing Buffer just to satisfy tsc.
    return new Promise<void>((resolve, reject) => {
      this.client!.publish(topic, payload as string | Buffer, { qos, retain }, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  public isConnected(): boolean {
    // Prefer mqtt.js live socket state — our `connected` flag can lag a reconnect
    // tick behind `client.connected` (or the reverse after a spurious close).
    if (this.client) {
      return Boolean(this.client.connected);
    }
    return this.connected;
  }

  /**
   * After iOS/Android freeze the WSS, mqtt.js can sit half-dead until nudged.
   * Prefer reconnect() over tearing down handlers/subscriptions, or connect() if
   * no client instance is active.
   */
  public ensureConnected(): void {
    const client = this.client;
    if (!client) {
      void this.connect().catch((err) => {
        console.warn('[MQTT Adapter] ensureConnected/connect failed', err);
      });
      return;
    }
    if (client.connected) return;
    try {
      client.reconnect();
    } catch (err) {
      console.warn('[MQTT Adapter] ensureConnected/reconnect failed', err);
    }
  }

  /**
   * Cleanly tears down and recreates the WebSocket connection while preserving
   * all registered topicHandlers and connection state listeners. Used to recover
   * from iOS/Android background-suspended "zombie" sockets that still report connected.
   */
  public async forceReconnect(): Promise<void> {
    try {
      await this.disconnect();
      await this.connect(this.lastJwtToken);
    } catch (err) {
      console.warn('[MQTT Adapter] forceReconnect failed', err);
    }
  }

  /**
   * Dispatches a simulated incoming message across registered topic handlers.
   * Useful for unit testing and offline UI interaction.
   */
  public simulateIncomingMessage(topic: string, payload: Uint8Array | string): void {
    const rawPayload = typeof payload === 'string'
      ? new TextEncoder().encode(payload)
      : payload;

    for (const [pattern, handler] of this.topicHandlers.entries()) {
      if (this.matchesTopic(pattern, topic)) {
        handler(topic, rawPayload);
      }
    }
  }

  private matchesTopic(pattern: string, topic: string): boolean {
    if (pattern === topic || pattern === '#') return true;
    const patternParts = pattern.split('/');
    const topicParts = topic.split('/');

    for (let i = 0; i < patternParts.length; i++) {
      if (patternParts[i] === '#') return true;
      if (patternParts[i] !== '+' && patternParts[i] !== topicParts[i]) {
        return false;
      }
    }
    return patternParts.length === topicParts.length;
  }
}
