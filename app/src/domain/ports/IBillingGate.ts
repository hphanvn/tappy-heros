export type CoachSku = 'AI_HERO_COACH';

export interface BillingEntitlementStatus {
  sku: CoachSku;
  active: boolean;
  renewsAt?: number;
  source: 'STRIPE' | 'PROMO' | 'DEV';
}

export interface IBillingGate {
  hasEntitlement(householdId: string, sku: CoachSku): Promise<boolean>;
  getStatus(householdId: string, sku: CoachSku): Promise<BillingEntitlementStatus>;
  /** Phase A / dogfood: toggle local entitlement without Stripe. */
  setDevEntitlement?(householdId: string, sku: CoachSku, active: boolean): Promise<void>;
}
