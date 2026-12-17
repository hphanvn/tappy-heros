import { afterEach, describe, expect, it } from 'vitest';
import {
  clearAppLog,
  getAppLogEntries,
  pushAppLog,
  pushAppLogBatch,
  subscribeAppLog,
} from '../lib/appEventLog.js';

describe('appEventLog', () => {
  afterEach(() => {
    clearAppLog();
  });

  it('prepends entries and notifies subscribers', () => {
    let ticks = 0;
    const unsub = subscribeAppLog(() => {
      ticks += 1;
    });
    pushAppLog('Refreshing tomorrow’s adventure outfit…');
    pushAppLog('second', 'warn');
    expect(getAppLogEntries()).toHaveLength(2);
    expect(getAppLogEntries()[0]?.message).toBe('second');
    expect(getAppLogEntries()[0]?.level).toBe('warn');
    expect(getAppLogEntries()[0]?.source).toBe('pwa');
    expect(getAppLogEntries()[1]?.message).toMatch(/adventure outfit/);
    expect(ticks).toBe(2);
    clearAppLog();
    expect(getAppLogEntries()).toHaveLength(0);
    expect(ticks).toBe(3);
    unsub();
  });

  it('ignores blank messages', () => {
    pushAppLog('   ');
    expect(getAppLogEntries()).toHaveLength(0);
  });

  it('tags hub batches and keeps newest at top', () => {
    pushAppLogBatch(['oldest hub', 'newest hub'], 'debug', 'hub');
    const entries = getAppLogEntries();
    expect(entries).toHaveLength(2);
    expect(entries[0]?.message).toBe('newest hub');
    expect(entries[0]?.source).toBe('hub');
    expect(entries[1]?.message).toBe('oldest hub');
  });
});
