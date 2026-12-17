/**
 * @file QuestBandManager.ts
 * @description Domain & Application Service orchestrating the Disney-style "Tap-to-Assign"
 * model for managing multiple Quest Bands in a household, including MQTT Hub synchronization.
 */

import { QuestBand } from '../entities/QuestBand.js';
import { ChildProfile } from '../entities/ChildProfile.js';

export interface HubSyncBandEntry {
  nfc_uid: string;
  child_id: string;
  local_nickname: string;
  color: string;
  is_active: boolean;
}

export interface HubBandSyncPayload {
  action: 'BAND_REGISTRY_SYNC';
  version: number;
  timestamp: number;
  bands: HubSyncBandEntry[];
}

export class QuestBandManager {
  private bands: Map<string, QuestBand> = new Map(); // Keyed by normalized 14-char UID
  private syncVersion: number = 1;

  constructor(initialBands: QuestBand[] = []) {
    for (const band of initialBands) {
      this.bands.set(band.uid, band);
    }
  }

  /** Replace in-memory registry from persistence (e.g. IndexedDB restore). */
  public hydrate(bands: QuestBand[]): void {
    this.bands.clear();
    for (const band of bands) {
      this.bands.set(band.uid, band);
    }
    this.syncVersion++;
  }

  /**
   * Registers a new band via the Tap-to-Assign flow.
   */
  public tapToAssign(
    rawUid: string,
    child: ChildProfile,
    color: string = 'dragon_crimson',
    serialCode?: string
  ): QuestBand {
    const normalizedUid = QuestBand.normalizeUid(rawUid);
    const existing = this.bands.get(normalizedUid);

    if (existing) {
      existing.reassign(child.id);
      this.syncVersion++;
      return existing;
    }

    const fallbackSerial = serialCode || `KF-${normalizedUid.slice(-4)}`;
    const newBand = new QuestBand({
      uid: normalizedUid,
      householdId: child.householdId,
      childId: child.id,
      serialCode: fallbackSerial,
      color,
      isActive: true,
      assignedAt: Date.now(),
      createdAt: Date.now()
    });

    this.bands.set(normalizedUid, newBand);
    this.syncVersion++;
    return newBand;
  }

  /**
   * Assigns a band via manual serial code fallback (no phone NFC).
   */
  public assignBySerialCode(
    serialCode: string,
    child: ChildProfile,
    color?: string
  ): QuestBand {
    const normalizedSerial = serialCode.toUpperCase().trim();
    for (const band of this.bands.values()) {
      if (band.serialCode === normalizedSerial) {
        band.reassign(child.id, color);
        this.syncVersion++;
        return band;
      }
    }
    throw new Error(`BAND_NOT_FOUND: No band found matching serial code '${serialCode}'`);
  }

  /**
   * Reassigns an existing band to a different child ("Oops, wrong kid" flow).
   */
  public reassignBand(rawUid: string, newChild: ChildProfile): QuestBand {
    const normalizedUid = QuestBand.normalizeUid(rawUid);
    const band = this.bands.get(normalizedUid);
    if (!band) {
      throw new Error(`BAND_NOT_FOUND: No Quest Band registered with UID '${rawUid}'`);
    }

    band.reassign(newChild.id);
    this.syncVersion++;
    return band;
  }

  /**
   * Unassigns a band from a child, placing it into the unlinked pool.
   */
  public unassignBand(rawUid: string): QuestBand {
    const normalizedUid = QuestBand.normalizeUid(rawUid);
    const band = this.bands.get(normalizedUid);
    if (!band) {
      throw new Error(`BAND_NOT_FOUND: No Quest Band registered with UID '${rawUid}'`);
    }

    band.unassign();
    this.syncVersion++;
    return band;
  }

  /**
   * Removes a band from the in-memory registry (and should be deleted from persistence).
   * Used when a child profile is removed and its band must leave the household.
   */
  public removeBand(rawUid: string): QuestBand | undefined {
    const normalizedUid = QuestBand.normalizeUid(rawUid);
    const band = this.bands.get(normalizedUid);
    if (!band) return undefined;
    this.bands.delete(normalizedUid);
    this.syncVersion++;
    return band;
  }

  /**
   * Unlinks every band tied to a child, then removes those bands from the registry.
   * Returns the UIDs that were removed so persistence can delete them.
   */
  public removeBandsForChild(childId: string): string[] {
    const removedUids: string[] = [];
    for (const band of Array.from(this.bands.values())) {
      if (band.childId === childId) {
        this.bands.delete(band.uid);
        removedUids.push(band.uid);
      }
    }
    if (removedUids.length > 0) {
      this.syncVersion++;
    }
    return removedUids;
  }

  public getBand(rawUid: string): QuestBand | undefined {
    return this.bands.get(QuestBand.normalizeUid(rawUid));
  }

  public getAllBands(): QuestBand[] {
    return Array.from(this.bands.values());
  }

  public getBandsForChild(childId: string): QuestBand[] {
    return Array.from(this.bands.values()).filter(b => b.childId === childId && b.isActive);
  }

  /**
   * Generates the authoritative MQTT payload to synchronize the ESP32-S3 Hero Hub's
   * local NVS/SQLite band registry.
   */
  public generateHubSyncPayload(children: Map<string, ChildProfile> | ChildProfile[]): HubBandSyncPayload {
    const childrenMap = Array.isArray(children)
      ? new Map(children.map(c => [c.id, c]))
      : children;
    const syncEntries: HubSyncBandEntry[] = [];

    for (const band of this.bands.values()) {
      if (band.childId && band.isActive) {
        const child = childrenMap.get(band.childId);
        syncEntries.push({
          nfc_uid: band.uid,
          child_id: band.childId,
          local_nickname: child ? child.localNickname : 'Hero',
          color: band.color,
          is_active: true
        });
      } else {
        // Tombstone: merge-only hubs need an explicit is_active:false to drop a deleted
        // child's tag binding. Authoritative (clear+replace) hubs ignore leftovers on the
        // next remaining-only sync.
        syncEntries.push({
          nfc_uid: band.uid,
          child_id: '',
          local_nickname: 'Unassigned',
          color: band.color,
          is_active: false
        });
      }
    }

    return {
      action: 'BAND_REGISTRY_SYNC',
      version: this.syncVersion,
      timestamp: Math.floor(Date.now() / 1000),
      bands: syncEntries
    };
  }
}
