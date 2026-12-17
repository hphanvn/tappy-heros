import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  PAIRING_HANDOFF_STORAGE_KEY,
  buildPairingStartUrl,
  clearPairingHandoff,
  keepPairingParamsInAddressBar,
  readPairingHandoff,
  savePairingHandoff,
} from '../adapters/pwa/pairingHandoff.js';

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

function installFakeWindow(path = '/home') {
  let href = `https://app.kiddoji.com${path}`;
  const location = {
    get href() {
      return href;
    },
    get origin() {
      return 'https://app.kiddoji.com';
    },
    get pathname() {
      return new URL(href).pathname;
    },
    get search() {
      return new URL(href).search;
    },
    get hash() {
      return new URL(href).hash;
    },
  };
  const history = {
    replaceState: (_state: unknown, _title: string, url?: string) => {
      if (typeof url === 'string') {
        href = url.startsWith('http') ? url : `https://app.kiddoji.com${url}`;
      }
    },
  };
  const head = { appendChild: () => undefined };
  const documentFake = {
    head,
    querySelector: () => null,
    createElement: () => ({
      rel: '',
      href: '',
      dataset: {} as Record<string, string>,
      getAttribute: () => null,
      setAttribute: () => undefined,
    }),
  };
  Object.defineProperty(globalThis, 'window', {
    value: { location, history, document: documentFake },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'document', {
    value: documentFake,
    configurable: true,
  });
  return () => href;
}

describe('pairingHandoff', () => {
  let readHref: () => string;

  beforeEach(() => {
    installMemoryLocalStorage();
    readHref = installFakeWindow('/home');
  });

  afterEach(() => {
    clearPairingHandoff();
  });

  it('persists hub id + nonce and restores them', () => {
    savePairingHandoff('hf-hub-abc123', 'nonce99');
    const handoff = readPairingHandoff();
    expect(handoff?.hubId).toBe('HF-HUB-ABC123');
    expect(handoff?.nonce).toBe('nonce99');
    expect(localStorage.getItem(PAIRING_HANDOFF_STORAGE_KEY)).toBeTruthy();
  });

  it('keeps Pair params in the address bar for Add to Home Screen', () => {
    keepPairingParamsInAddressBar('HF-HUB-1', 'abcd12');
    const url = new URL(readHref());
    expect(url.searchParams.get('hub_id')).toBe('HF-HUB-1');
    expect(url.searchParams.get('nonce')).toBe('abcd12');
  });

  it('builds a start_url that carries the Pair handoff', () => {
    expect(buildPairingStartUrl('HF-HUB-9', 'zz', 'https://app.kiddoji.com')).toBe(
      'https://app.kiddoji.com/home?hub_id=HF-HUB-9&nonce=zz&v=1'
    );
  });

  it('clears the handoff after claim', () => {
    savePairingHandoff('HF-HUB-1', 'n1');
    clearPairingHandoff();
    expect(readPairingHandoff()).toBeNull();
  });
});
