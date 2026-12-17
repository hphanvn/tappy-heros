import type { ChildCapabilityProfile, QuestPackResult } from '../coach/types.js';

export interface CoachEntitlementRecord {
  householdId: string;
  sku: 'AI_HERO_COACH';
  active: boolean;
  source: 'STRIPE' | 'PROMO' | 'DEV';
  renewsAt?: number;
  updatedAt: number;
}

export interface CoachPackRecord {
  id: string;
  householdId: string;
  childId: string;
  createdAt: number;
  approvedAt?: number;
  result: QuestPackResult;
}

export interface ICoachStore {
  saveProfile(profile: ChildCapabilityProfile): Promise<void>;
  getProfile(childId: string): Promise<ChildCapabilityProfile | null>;
  listProfiles(householdId: string): Promise<ChildCapabilityProfile[]>;

  saveEntitlement(record: CoachEntitlementRecord): Promise<void>;
  getEntitlement(householdId: string): Promise<CoachEntitlementRecord | null>;

  savePack(record: CoachPackRecord): Promise<void>;
  listPacks(childId: string): Promise<CoachPackRecord[]>;
}
