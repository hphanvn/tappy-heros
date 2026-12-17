import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalBillingGate } from '../adapters/billing/LocalBillingGate.js';

const KEY = 'tappyheroes.entitlement.hh-1.AI_HERO_COACH';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const api: Storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: api,
    configurable: true,
    writable: true,
  });
}

describe('LocalBillingGate', () => {
  const original = (globalThis as { localStorage?: Storage }).localStorage;

  beforeEach(() => {
    installMemoryLocalStorage();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: original,
      configurable: true,
      writable: true,
    });
  });

  it('is inactive once renewsAt has passed', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ active: true, renewsAt: Date.now() - 1000, source: 'DEV' })
    );
    const gate = new LocalBillingGate();
    const status = await gate.getStatus('hh-1', 'AI_HERO_COACH');
    expect(status.active).toBe(false);
    expect(await gate.hasEntitlement('hh-1', 'AI_HERO_COACH')).toBe(false);
  });

  it('is active when renewsAt is in the future', async () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ active: true, renewsAt: Date.now() + 60_000, source: 'DEV' })
    );
    const gate = new LocalBillingGate();
    expect(await gate.hasEntitlement('hh-1', 'AI_HERO_COACH')).toBe(true);
  });

  it('is active without renewsAt when the record is active', async () => {
    localStorage.setItem(KEY, JSON.stringify({ active: true, source: 'DEV' }));
    const gate = new LocalBillingGate();
    expect(await gate.hasEntitlement('hh-1', 'AI_HERO_COACH')).toBe(true);
  });

  it('dev entitlement toggle grants then revokes', async () => {
    const gate = new LocalBillingGate();
    await gate.setDevEntitlement('hh-1', 'AI_HERO_COACH', true);
    expect(await gate.hasEntitlement('hh-1', 'AI_HERO_COACH')).toBe(true);
    await gate.setDevEntitlement('hh-1', 'AI_HERO_COACH', false);
    expect(await gate.hasEntitlement('hh-1', 'AI_HERO_COACH')).toBe(false);
  });
});
