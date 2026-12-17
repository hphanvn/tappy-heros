/**
 * @file IMqttBrokerClient.ts
 * @description Inverted port interface for real-time pub/sub hardware broker communication.
 */

export interface IMqttBrokerClient {
  /**
   * Connects to the authoritative MQTT broker using WSS over TLS with JWT auth.
   */
  connect(jwtToken: string): Promise<void>;

  /**
   * Gracefully disconnects the client session.
   */
  disconnect(): Promise<void>;

  /**
   * Subscribes to a topic pattern with a message handler.
   * Implementations should replace (not stack) handlers for the same topic.
   */
  subscribe(topic: string, handler: (topic: string, payload: Uint8Array) => void): Promise<void>;

  /**
   * Publishes a message payload to a topic with specified QoS and optional retain flag.
   */
  publish(topic: string, payload: Uint8Array, qos?: 0 | 1 | 2, retain?: boolean): Promise<void>;

  /**
   * Returns current active connection status.
   */
  isConnected(): boolean;

  /**
   * Optional: nudge a wedged socket after OS suspend (homescreen PWA resume).
   * No-op when already connected or no client exists yet.
   */
  ensureConnected?(): void;

  /**
   * Optional: tear down and recreate a zombie WebSocket while preserving topic handlers.
   */
  forceReconnect?(): Promise<void>;

  /**
   * Optional: drop all topic handlers (StrictMode / effect cleanup).
   */
  clearHandlers?(): void;
}

