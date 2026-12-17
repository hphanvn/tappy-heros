/**
 * Day / night appearance driven by local phone time (auto) or a manual override.
 * Night window: 19:00–06:59 local. Day: 07:00–18:59.
 */

export const THEME_PREF_KEY = 'tappyheroes.themeMode';

export type ThemeMode = 'auto' | 'day' | 'night';
export type ResolvedTheme = 'day' | 'night';

/** Inclusive start hour (0–23) for night; exclusive end is NIGHT_END_HOUR. */
export const NIGHT_START_HOUR = 19;
export const NIGHT_END_HOUR = 7;

export function isNightAtLocalHour(hour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  return h >= NIGHT_START_HOUR || h < NIGHT_END_HOUR;
}

export function resolveTheme(mode: ThemeMode, now: Date = new Date()): ResolvedTheme {
  if (mode === 'day') return 'day';
  if (mode === 'night') return 'night';
  return isNightAtLocalHour(now.getHours()) ? 'night' : 'day';
}

export function readThemeMode(): ThemeMode {
  if (typeof localStorage === 'undefined') return 'auto';
  const raw = localStorage.getItem(THEME_PREF_KEY);
  if (raw === 'day' || raw === 'night' || raw === 'auto') return raw;
  return 'auto';
}

export function writeThemeMode(mode: ThemeMode): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(THEME_PREF_KEY, mode);
}

export function themeColorFor(resolved: ResolvedTheme): string {
  return resolved === 'night' ? '#12171E' : '#F4F5F7';
}

/** Apply resolved theme to <html> and meta theme-color. */
export function applyResolvedTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', resolved === 'night');
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved === 'night' ? 'dark' : 'light';

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', themeColorFor(resolved));

  const status = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
  if (status) {
    status.setAttribute('content', resolved === 'night' ? 'black-translucent' : 'default');
  }
}

/** Sync DOM from stored preference + current local clock. */
export function syncThemeFromPreference(now: Date = new Date()): ResolvedTheme {
  const resolved = resolveTheme(readThemeMode(), now);
  applyResolvedTheme(resolved);
  return resolved;
}

/** Milliseconds until the next day↔night boundary (07:00 or 19:00 local). */
export function msUntilNextThemeBoundary(now: Date = new Date()): number {
  const next = new Date(now.getTime());
  const hour = now.getHours();
  if (isNightAtLocalHour(hour)) {
    // Next day starts at NIGHT_END_HOUR
    if (hour < NIGHT_END_HOUR) {
      next.setHours(NIGHT_END_HOUR, 0, 0, 0);
    } else {
      next.setDate(next.getDate() + 1);
      next.setHours(NIGHT_END_HOUR, 0, 0, 0);
    }
  } else {
    next.setHours(NIGHT_START_HOUR, 0, 0, 0);
  }
  const ms = next.getTime() - now.getTime();
  return ms > 0 ? ms : 60_000;
}
