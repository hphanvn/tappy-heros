/**
 * @file HfmpDiagLog.test.ts — remote hub diag stream contracts
 */
import { describe, expect, it } from 'vitest';
import {
  HFMP_KINDS,
  HFMP_MODES,
  HFMP_SCHEMA,
  buildDiagSubscribeEnvelope,
  parseDiagLogEvent,
} from '../domain/entities/HfmpContracts.js';

describe('HFMP diag log', () => {
  it('builds owner diag_subscribe enable envelope', () => {
    const env = buildDiagSubscribeEnvelope({
      requestId: 'diag_abc',
      householdId: 'hh-1',
      hubId: 'HF-HUB-1',
      clientId: 'pwa_1',
      enabled: true,
      ttlSec: 120,
    });
    expect(env.schema).toBe(HFMP_SCHEMA);
    expect(env.mode).toBe(HFMP_MODES.NORMAL);
    expect(env.kind).toBe(HFMP_KINDS.DIAG_SUBSCRIBE);
    expect(env.action).toBe('DIAG_LOG_SUBSCRIBE');
    expect(env.enabled).toBe(true);
    expect(env.ttl_sec).toBe(120);
    expect(env.hub_id).toBe('HF-HUB-1');
  });

  it('parses diag_log batches and rejects empty', () => {
    expect(
      parseDiagLogEvent({
        schema: HFMP_SCHEMA,
        kind: HFMP_KINDS.DIAG_LOG,
        action: 'DIAG_LOG',
        lines: ['[System] boot', '  ', 'ready'],
      })
    ).toEqual({ lines: ['[System] boot', 'ready'] });

    expect(parseDiagLogEvent({ kind: HFMP_KINDS.DIAG_LOG, lines: [] })).toBeNull();
    expect(parseDiagLogEvent({ action: 'QUEST_OUTCOME', lines: ['x'] })).toBeNull();
  });
});
