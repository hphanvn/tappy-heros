/**
 * Object store port for Evolution CDN assets (architecture §0.5.3).
 * Face ephemeral helpers are optional — never persist face in quest rows.
 */

export interface IObjectStore {
  readonly storeId: string;
  putPublicAsset(
    key: string,
    bytes: Uint8Array,
    contentType: string
  ): Promise<{ url: string }>;
  deleteAssets?(prefix: string): Promise<void>;
  putEphemeralFace?(jobId: string, bytes: Uint8Array, ttlSec: number): Promise<void>;
  deleteEphemeralFace?(jobId: string): Promise<void>;
}
