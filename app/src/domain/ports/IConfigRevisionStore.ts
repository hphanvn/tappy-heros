/**
 * @file IConfigRevisionStore.ts
 * @description Persists the PWA-owned monotonic desired config_version.
 */

export interface IConfigRevisionStore {
  getConfigVersion(): Promise<number>;
  /** Increments and returns the new version. */
  bumpConfigVersion(): Promise<number>;
  /** Sets an absolute version (e.g. after hydrate). Returns the stored value. */
  setConfigVersion(version: number): Promise<number>;
}
