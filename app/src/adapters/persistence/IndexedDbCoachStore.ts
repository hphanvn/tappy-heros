/**
 * AI Hero Coach persistence (separate DB from household cache).
 */

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ChildCapabilityProfile } from '../../domain/coach/types.js';
import type {
  CoachEntitlementRecord,
  CoachPackRecord,
  ICoachStore,
} from '../../domain/ports/ICoachStore.js';

interface CoachSchema extends DBSchema {
  coach_profiles: {
    key: string;
    value: ChildCapabilityProfile;
    indexes: { by_household: string };
  };
  coach_entitlements: {
    key: string;
    value: CoachEntitlementRecord;
  };
  coach_packs: {
    key: string;
    value: CoachPackRecord;
    indexes: { by_child: string };
  };
}

const DB_NAME = 'tappyheroes_coach_db';
const DB_VERSION = 1;

export class IndexedDbCoachStore implements ICoachStore {
  private dbPromise: Promise<IDBPDatabase<CoachSchema>> | null = null;

  private db(): Promise<IDBPDatabase<CoachSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<CoachSchema>(DB_NAME, DB_VERSION, {
        upgrade(database) {
          if (!database.objectStoreNames.contains('coach_profiles')) {
            const profiles = database.createObjectStore('coach_profiles', {
              keyPath: 'childId',
            });
            profiles.createIndex('by_household', 'householdId');
          }
          if (!database.objectStoreNames.contains('coach_entitlements')) {
            database.createObjectStore('coach_entitlements', { keyPath: 'householdId' });
          }
          if (!database.objectStoreNames.contains('coach_packs')) {
            const packs = database.createObjectStore('coach_packs', { keyPath: 'id' });
            packs.createIndex('by_child', 'childId');
          }
        },
      });
    }
    return this.dbPromise;
  }

  async saveProfile(profile: ChildCapabilityProfile): Promise<void> {
    await (await this.db()).put('coach_profiles', profile);
  }

  async getProfile(childId: string): Promise<ChildCapabilityProfile | null> {
    return (await (await this.db()).get('coach_profiles', childId)) ?? null;
  }

  async listProfiles(householdId: string): Promise<ChildCapabilityProfile[]> {
    return (await this.db()).getAllFromIndex('coach_profiles', 'by_household', householdId);
  }

  async saveEntitlement(record: CoachEntitlementRecord): Promise<void> {
    await (await this.db()).put('coach_entitlements', record);
  }

  async getEntitlement(householdId: string): Promise<CoachEntitlementRecord | null> {
    return (await (await this.db()).get('coach_entitlements', householdId)) ?? null;
  }

  async savePack(record: CoachPackRecord): Promise<void> {
    await (await this.db()).put('coach_packs', record);
  }

  async listPacks(childId: string): Promise<CoachPackRecord[]> {
    const rows = await (await this.db()).getAllFromIndex('coach_packs', 'by_child', childId);
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  }

  public async close(): Promise<void> {
    if (!this.dbPromise) return;
    try {
      const database = await this.dbPromise;
      database.close();
    } catch {
      /* ignore failed open during wipe */
    } finally {
      this.dbPromise = null;
    }
  }
}

/** In-memory store for unit tests (no IndexedDB). */
export class MemoryCoachStore implements ICoachStore {
  private profiles = new Map<string, ChildCapabilityProfile>();
  private entitlements = new Map<string, CoachEntitlementRecord>();
  private packs = new Map<string, CoachPackRecord>();

  async saveProfile(profile: ChildCapabilityProfile): Promise<void> {
    this.profiles.set(profile.childId, profile);
  }
  async getProfile(childId: string): Promise<ChildCapabilityProfile | null> {
    return this.profiles.get(childId) ?? null;
  }
  async listProfiles(householdId: string): Promise<ChildCapabilityProfile[]> {
    return [...this.profiles.values()].filter((p) => p.householdId === householdId);
  }
  async saveEntitlement(record: CoachEntitlementRecord): Promise<void> {
    this.entitlements.set(record.householdId, record);
  }
  async getEntitlement(householdId: string): Promise<CoachEntitlementRecord | null> {
    return this.entitlements.get(householdId) ?? null;
  }
  async savePack(record: CoachPackRecord): Promise<void> {
    this.packs.set(record.id, record);
  }
  async listPacks(childId: string): Promise<CoachPackRecord[]> {
    return [...this.packs.values()]
      .filter((p) => p.childId === childId)
      .sort((a, b) => b.createdAt - a.createdAt);
  }
}
