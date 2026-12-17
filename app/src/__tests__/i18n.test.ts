import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { formatMessage, getMessageByPath, interpolate } from '../i18n/format.js';
import { messagesByLocale } from '../i18n/catalog.js';
import { en } from '../i18n/locales/en.js';
import { vi } from '../i18n/locales/vi.js';
import {
  DEFAULT_LOCALE,
  LOCALE_PREF_KEY,
  applyDocumentLocale,
  isAppLocale,
  readLocale,
  writeLocale,
} from '../i18n/preference.js';
import { aiOutputLanguageClause } from '../i18n/aiLocale.js';

describe('i18n format', () => {
  it('resolves dotted paths', () => {
    expect(getMessageByPath(en as never, 'nav.today')).toBe('Today');
    expect(getMessageByPath(vi as never, 'nav.today')).toBe('Hôm nay');
  });

  it('interpolates vars and falls back to English', () => {
    expect(interpolate('Hello {name}', { name: 'Stephen' })).toBe('Hello Stephen');
    expect(
      formatMessage(messagesByLocale.vi, messagesByLocale.en, 'progress.heroScore', {
        name: 'An',
      })
    ).toBe('An · Điểm Anh hùng');
    expect(
      formatMessage(messagesByLocale.vi, messagesByLocale.en, 'missing.key')
    ).toBe('missing.key');
  });

  it('keeps en and vi catalogs structurally aligned', () => {
    const walk = (node: unknown, path: string, out: string[]) => {
      if (typeof node === 'string') {
        out.push(path);
        return;
      }
      if (node && typeof node === 'object') {
        for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
          walk(v, path ? `${path}.${k}` : k, out);
        }
      }
    };
    const enKeys: string[] = [];
    const viKeys: string[] = [];
    walk(en, '', enKeys);
    walk(vi, '', viKeys);
    expect(viKeys.sort()).toEqual(enKeys.sort());
  });
});

describe('i18n preference', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        store.set(k, String(v));
      },
      removeItem: (k) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    };
  });

  afterEach(() => {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  });

  it('defaults to English and persists Vietnamese', () => {
    expect(readLocale()).toBe(DEFAULT_LOCALE);
    writeLocale('vi');
    expect(store.get(LOCALE_PREF_KEY)).toBe('vi');
    expect(readLocale()).toBe('vi');
    expect(isAppLocale('fr')).toBe(false);
  });

  it('applyDocumentLocale is a no-op without document', () => {
    expect(() => applyDocumentLocale('vi')).not.toThrow();
  });
});

describe('AI locale clause', () => {
  it('requires Vietnamese prose when locale is vi', () => {
    const clause = aiOutputLanguageClause('vi');
    expect(clause).toMatch(/Vietnamese/i);
    expect(clause).toMatch(/Tiếng Việt/);
    expect(clause).toMatch(/JSON keys/);
  });

  it('requires English prose when locale is en', () => {
    expect(aiOutputLanguageClause('en')).toMatch(/English/);
  });
});
