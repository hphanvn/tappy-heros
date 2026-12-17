/**
 * Build / runtime environment flags for the companion PWA.
 * Vite: import.meta.env.DEV is true when mode !== 'production'.
 * Default `npm run build` uses `--mode development` (dev) until we cut release builds.
 */
export type AppBuildMode = 'development' | 'production';

export const APP_MODE = (import.meta.env.MODE || 'development') as AppBuildMode;

/** True for Vite dev server and `vite build --mode development`. */
export const IS_DEV =
  import.meta.env.DEV === true ||
  import.meta.env.MODE !== 'production' ||
  import.meta.env.VITE_TH_BUILD === 'dev';

/** True only for production/release builds. */
export const IS_RELEASE = !IS_DEV;

export const BUILD_NAME = IS_DEV ? 'DEV' : 'RELEASE';

/**
 * Companion PWA version string (CalVer YYYYMMDD.HHMM.BUILD#), e.g. `20261029.2205.105`
 * Injected at build time via `VITE_APP_VERSION` in vite.config.ts.
 */
export const APP_VERSION =
  ((import.meta.env.VITE_APP_VERSION as string | undefined)?.trim()) || '20261029.0000.1';

