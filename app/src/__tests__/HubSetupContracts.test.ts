import { describe, it, expect } from 'vitest';
import {
  buildHubSetupTopic,
  normalizeNfcUid,
  parseHubNewBandScannedEvent,
  serializeBandAssignedPayload,
  HubNewBandScannedEvent,
  CloudBandAssignedEvent
} from '../domain/entities/HubSetupContracts.js';
import { MqttWebSocketAdapter } from '../adapters/mqtt/MqttWebSocketAdapter.js';

describe('HubSetupContracts', () => {
  const HOUSEHOLD_ID = 'hh-90210';
  const HUB_ID = 'HF-HUB-4A1B';

  it('builds canonical setup topic path', () => {
    const topic = buildHubSetupTopic(HOUSEHOLD_ID, HUB_ID);
    expect(topic).toBe('households/hh-90210/hubs/HF-HUB-4A1B/setup');
  });

  describe('normalizeNfcUid', () => {
    it('normalizes colon-separated lowercase 7-byte UID', () => {
      const normalized = normalizeNfcUid('04:a1:b2:c3:d4:e5:f6');
      expect(normalized).toBe('04A1B2C3D4E5F6');
    });

    it('normalizes space-separated 4-byte UID', () => {
      const normalized = normalizeNfcUid('04 a1 b2 c3');
      expect(normalized).toBe('04A1B2C3');
    });

    it('throws error for invalid/short UIDs', () => {
      expect(() => normalizeNfcUid('123')).toThrow(/Invalid NFC UID length/);
    });
  });

  describe('parseHubNewBandScannedEvent', () => {
    it('parses valid JSON string matching contract', () => {
      const rawJson = JSON.stringify({
        action: 'new_band_scanned',
        hub_id: 'HF-HUB-4A1B',
        household_id: 'hh-90210',
        uid: '04:A1:B2:C3:D4:E5:F6',
        tag_type: 'NTAG213',
        timestamp: '2026-09-07T20:15:30Z',
        rssi_dbm: -42
      });

      const event = parseHubNewBandScannedEvent(rawJson);
      expect(event).not.toBeNull();
      expect(event?.action).toBe('new_band_scanned');
      expect(event?.uid).toBe('04A1B2C3D4E5F6');
      expect(event?.hub_id).toBe('HF-HUB-4A1B');
      expect(event?.tag_type).toBe('NTAG213');
      expect(event?.rssi_dbm).toBe(-42);
    });

    it('parses valid Uint8Array buffer', () => {
      const rawJson = JSON.stringify({
        action: 'new_band_scanned',
        hub_id: 'HF-HUB-4A1B',
        household_id: 'hh-90210',
        uid: '04A1B2C3D4E5F6'
      });
      const buffer = new TextEncoder().encode(rawJson);

      const event = parseHubNewBandScannedEvent(buffer);
      expect(event).not.toBeNull();
      expect(event?.uid).toBe('04A1B2C3D4E5F6');
      expect(event?.tag_type).toBe('NTAG213'); // Defaults to NTAG213
    });

    it('returns null for non-setup or malformed events', () => {
      expect(parseHubNewBandScannedEvent('invalid-json')).toBeNull();
      expect(parseHubNewBandScannedEvent(JSON.stringify({ action: 'other_action' }))).toBeNull();
      expect(parseHubNewBandScannedEvent(JSON.stringify({ action: 'new_band_scanned' }))).toBeNull(); // Missing UID
    });
  });

  describe('serializeBandAssignedPayload', () => {
    it('serializes complete CloudBandAssignedEvent payload', () => {
      const payloadString = serializeBandAssignedPayload({
        hubId: 'HF-HUB-4A1B',
        householdId: 'hh-90210',
        uid: '04:a1:b2:c3:d4:e5:f6',
        childId: 'child-leo-1',
        nickname: 'Leo',
        color: 'dragon_crimson'
      });

      const parsed: CloudBandAssignedEvent = JSON.parse(payloadString);
      expect(parsed.action).toBe('band_assigned');
      expect(parsed.hub_id).toBe('HF-HUB-4A1B');
      expect(parsed.household_id).toBe('hh-90210');
      expect(parsed.uid).toBe('04A1B2C3D4E5F6');
      expect(parsed.child_id).toBe('child-leo-1');
      expect(parsed.nickname).toBe('Leo');
      expect(parsed.color).toBe('dragon_crimson');
      expect(parsed.status).toBe('ACTIVE');
      expect(parsed.assigned_at).toBeDefined();
    });
  });

  describe('MqttWebSocketAdapter Setup Simulation', () => {
    it('dispatches and catches simulated hardware tap on setup topic', async () => {
      const adapter = new MqttWebSocketAdapter();
      const topic = buildHubSetupTopic('hh-1', 'HF-HUB-1');
      const receivedEvents: HubNewBandScannedEvent[] = [];

      await adapter.subscribe(topic, (_t, payload) => {
        const event = parseHubNewBandScannedEvent(payload);
        if (event) receivedEvents.push(event);
      });

      const simulatedPacket = JSON.stringify({
        action: 'new_band_scanned',
        hub_id: 'HF-HUB-1',
        household_id: 'hh-1',
        uid: '04D9E8F7A6B5C4',
        tag_type: 'NTAG215',
        timestamp: new Date().toISOString()
      });

      adapter.simulateIncomingMessage(topic, simulatedPacket);

      expect(receivedEvents).toHaveLength(1);
      expect(receivedEvents[0].uid).toBe('04D9E8F7A6B5C4');
      expect(receivedEvents[0].tag_type).toBe('NTAG215');
    });

    it('replaces topic handlers instead of stacking (StrictMode-safe)', async () => {
      const adapter = new MqttWebSocketAdapter();
      const topic = 'households/hh-1/hubs/+/tasks/inbound';
      let first = 0;
      let second = 0;
      await adapter.subscribe(topic, () => {
        first += 1;
      });
      await adapter.subscribe(topic, () => {
        second += 1;
      });
      adapter.simulateIncomingMessage(
        'households/hh-1/hubs/HF-HUB-1/tasks/inbound',
        '{"action":"ping"}'
      );
      expect(first).toBe(0);
      expect(second).toBe(1);
      adapter.clearHandlers();
      adapter.simulateIncomingMessage(
        'households/hh-1/hubs/HF-HUB-1/tasks/inbound',
        '{"action":"ping"}'
      );
      expect(second).toBe(1);
    });
  });
});
