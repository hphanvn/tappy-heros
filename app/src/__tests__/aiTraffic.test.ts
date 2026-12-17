import { describe, expect, it, beforeEach } from 'vitest';
import {
  beginAiTraffic,
  getAiTrafficSnapshot,
  resetAiTrafficForTests,
  subscribeAiTraffic,
} from '../adapters/ai/aiTraffic.js';

describe('aiTraffic', () => {
  beforeEach(() => {
    resetAiTrafficForTests();
  });

  it('tracks in-flight until end(ok)', () => {
    const snaps: number[] = [];
    const unsub = subscribeAiTraffic((s) => snaps.push(s.inFlight));
    const end = beginAiTraffic('llm', 'gemini-3.5-flash-lite');
    expect(getAiTrafficSnapshot().inFlight).toBe(1);
    expect(getAiTrafficSnapshot().active?.label).toBe('gemini-3.5-flash-lite');
    end(true);
    expect(getAiTrafficSnapshot().inFlight).toBe(0);
    expect(getAiTrafficSnapshot().last?.ok).toBe(true);
    expect(getAiTrafficSnapshot().last?.latencyMs).toBeGreaterThan(0);
    unsub();
    expect(snaps[0]).toBe(0); // initial
    expect(snaps).toContain(1);
    expect(snaps[snaps.length - 1]).toBe(0);
  });

  it('records failure reason', () => {
    const end = beginAiTraffic('image', 'muse-image-1.0');
    end(false, 'HTTP 500');
    expect(getAiTrafficSnapshot().last?.ok).toBe(false);
    expect(getAiTrafficSnapshot().last?.error).toBe('HTTP 500');
  });
});
