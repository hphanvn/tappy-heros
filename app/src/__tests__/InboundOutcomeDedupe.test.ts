import { describe, it, expect } from 'vitest';
import {
  hubOutcomeEventId,
  hubOutcomeIdempotencyKey,
  InboundOutcomeDedupe,
  legacyHubOutcomeKeys,
} from '../domain/services/InboundOutcomeDedupe.js';
import {
  buildSyncHandshakeRequest,
  parseSyncHandshakeResponse,
} from '../domain/entities/SyncContracts.js';

describe('SYNC-03: one outcome on two topics is processed once', () => {
  it('drops the second copy and lets a failed ingest retry', () => {
    const d = new InboundOutcomeDedupe();
    expect(d.tryBegin('evt-qout-hub1-ab12cd34-7')).toBe(true);
    expect(d.tryBegin('evt-qout-hub1-ab12cd34-7')).toBe(false);
    d.release('evt-qout-hub1-ab12cd34-7');
    expect(d.tryBegin('evt-qout-hub1-ab12cd34-7')).toBe(true);
    expect(d.tryBegin(undefined)).toBe(true);
    expect(d.tryBegin(undefined)).toBe(true);
  });

  it('stays bounded', () => {
    const d = new InboundOutcomeDedupe(4);
    for (let i = 0; i < 10; i++) d.tryBegin(`e${i}`);
    expect(d.tryBegin('e0')).toBe(true);
    expect(d.tryBegin('e9')).toBe(false);
  });
});

describe('SYNC-04: live and handshake paths share one key', () => {
  it('uses the hub event id when present', () => {
    const live = hubOutcomeEventId({ eventId: 'evt-qout-hub1-ab12cd34-7', recordId: 7 });
    const replay = hubOutcomeEventId({ eventId: 'evt-qout-hub1-ab12cd34-7', recordId: 7 });
    expect(live).toBe(replay);
    expect(hubOutcomeIdempotencyKey(live!)).toBe('inbound_evt-qout-hub1-ab12cd34-7');
  });

  it('derives the old live id from record_id for older hubs', () => {
    expect(hubOutcomeEventId({ recordId: 7 })).toBe('evt-qout-7');
    expect(hubOutcomeEventId({ recordId: '7' })).toBe('evt-qout-7');
    expect(hubOutcomeEventId({ recordId: 0 })).toBeUndefined();
    expect(legacyHubOutcomeKeys(7)).toEqual(['inbound_rec_7']);
  });
});

describe('SYNC-05: handshake paging', () => {
  it('parses more, the cursor, and per-record event ids', () => {
    const parsed = parseSyncHandshakeResponse({
      action: 'SYNC_HANDSHAKE_RESPONSE',
      request_id: 'r1',
      applied_config_version: 3,
      latest_record_id: 40,
      more: true,
      next_after_record_id: 12,
      pending_records: [
        { record_id: 12, child_id: 'c', task_id: 't', points_awarded: 50, timestamp: 1, event_id: 'evt-qout-hub1-ab12cd34-12' },
      ],
    });
    expect(parsed?.more).toBe(true);
    expect(parsed?.next_after_record_id).toBe(12);
    expect(parsed?.pending_records[0].event_id).toBe('evt-qout-hub1-ab12cd34-12');
  });

  it('older hubs without paging parse as a single page', () => {
    const parsed = parseSyncHandshakeResponse({
      action: 'SYNC_HANDSHAKE_RESPONSE',
      request_id: 'r1',
      latest_record_id: 2,
      pending_records: [{ record_id: 2, child_id: 'c', task_id: 't' }],
    });
    expect(parsed?.more).toBeUndefined();
    expect(parsed?.next_after_record_id).toBeUndefined();
  });

  it('sends after_record_id only for a follow-up page', () => {
    const first = buildSyncHandshakeRequest({ pwaConfigVersion: 1, requestId: 'a' });
    expect(first.after_record_id).toBeUndefined();
    const next = buildSyncHandshakeRequest({ pwaConfigVersion: 1, requestId: 'b', afterRecordId: 12 });
    expect(next.after_record_id).toBe(12);
  });
});
