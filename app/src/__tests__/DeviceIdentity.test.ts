import { describe, it, expect, beforeEach } from 'vitest';
import {
  detectDefaultDeviceName,
  getPhoneName,
  setPhoneName,
} from '../domain/entities/DeviceIdentity.js';
import { buildHubClaimPayload } from '../domain/entities/HubPairingContracts.js';
import { buildHouseholdStateSyncBody } from '../domain/services/HouseholdQuestSync.js';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const api = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: api,
    configurable: true,
  });
}

describe('DeviceIdentity & Phone Name', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
    localStorage.clear();
  });

  it('detects a default device name fallback', () => {
    const defaultName = detectDefaultDeviceName();
    expect(typeof defaultName).toBe('string');
    expect(defaultName.length).toBeGreaterThan(0);
  });

  it('allows saving and retrieving custom phone name', () => {
    setPhoneName("Jessica's iPhone");
    expect(getPhoneName()).toBe("Jessica's iPhone");

    setPhoneName('Dad Pixel 8');
    expect(getPhoneName()).toBe('Dad Pixel 8');

    setPhoneName('');
    expect(getPhoneName()).toBe(detectDefaultDeviceName());
  });

  it('includes phone_name in HUB_CLAIM payload', () => {
    setPhoneName("Jessica's iPhone");
    const claim = buildHubClaimPayload({
      hubId: 'HF-HUB-1',
      householdId: 'hh-1',
      clientId: 'pwa-12345',
      nonce: '123456',
    });

    expect(claim.phone_name).toBe("Jessica's iPhone");
  });

  it('includes phone_name in HouseholdStateSyncBody', () => {
    setPhoneName("Jessica's iPhone");
    const body = buildHouseholdStateSyncBody({
      children: [],
      tasks: [],
      executions: [],
      pointsForChild: () => 0,
    });

    expect(body.phone_name).toBe("Jessica's iPhone");
  });
});
