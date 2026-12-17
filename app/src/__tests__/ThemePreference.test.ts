/**
 * @file ThemePreference.test.ts
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  THEME_PREF_KEY,
  isNightAtLocalHour,
  resolveTheme,
  readThemeMode,
  writeThemeMode,
  msUntilNextThemeBoundary,
  NIGHT_START_HOUR,
  NIGHT_END_HOUR,
} from '../domain/entities/ThemePreference.js';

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
    writable: true,
  });
}

describe('ThemePreference', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('treats 19:00–06:59 as night and 07:00–18:59 as day', () => {
    expect(isNightAtLocalHour(19)).toBe(true);
    expect(isNightAtLocalHour(23)).toBe(true);
    expect(isNightAtLocalHour(0)).toBe(true);
    expect(isNightAtLocalHour(6)).toBe(true);
    expect(isNightAtLocalHour(7)).toBe(false);
    expect(isNightAtLocalHour(12)).toBe(false);
    expect(isNightAtLocalHour(18)).toBe(false);
  });

  it('resolves auto from local clock; day/night override clock', () => {
    const noon = new Date(2026, 8, 20, 12, 0, 0);
    const evening = new Date(2026, 8, 20, 20, 0, 0);
    expect(resolveTheme('auto', noon)).toBe('day');
    expect(resolveTheme('auto', evening)).toBe('night');
    expect(resolveTheme('day', evening)).toBe('day');
    expect(resolveTheme('night', noon)).toBe('night');
  });

  it('persists theme mode preference', () => {
    expect(readThemeMode()).toBe('auto');
    writeThemeMode('night');
    expect(localStorage.getItem(THEME_PREF_KEY)).toBe('night');
    expect(readThemeMode()).toBe('night');
    writeThemeMode('day');
    expect(readThemeMode()).toBe('day');
  });

  it('schedules the next 7 AM / 7 PM boundary', () => {
    const afternoon = new Date(2026, 8, 20, 14, 0, 0);
    const untilNight = msUntilNextThemeBoundary(afternoon);
    const expectedNight = new Date(2026, 8, 20, NIGHT_START_HOUR, 0, 0).getTime() - afternoon.getTime();
    expect(untilNight).toBe(expectedNight);

    const late = new Date(2026, 8, 20, 22, 0, 0);
    const untilMorning = msUntilNextThemeBoundary(late);
    const expectedMorning =
      new Date(2026, 8, 21, NIGHT_END_HOUR, 0, 0).getTime() - late.getTime();
    expect(untilMorning).toBe(expectedMorning);
  });
});
