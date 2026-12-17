/**
 * Phase A billing gate — localStorage / memory entitlement for AI_HERO_COACH.
 * Replace with Stripe-backed adapter in production.
 */

import type {
  BillingEntitlementStatus,
  CoachSku,
  IBillingGate,
} from '../../domain/ports/IBillingGate.js';

const storageKey = (householdId: string, sku: CoachSku) =>
  `tappyheroes.entitlement.${householdId}.${sku}`;

export class LocalBillingGate implements IBillingGate {
  async hasEntitlement(householdId: string, sku: CoachSku): Promise<boolean> {
    const status = await this.getStatus(householdId, sku);
    return status.active;
  }

  async getStatus(householdId: string, sku: CoachSku): Promise<BillingEntitlementStatus> {
    if (typeof localStorage === 'undefined') {
      return { sku, active: false, source: 'DEV' };
    }
    try {
      const raw = localStorage.getItem(storageKey(householdId, sku));
      if (!raw) return { sku, active: false, source: 'DEV' };
      const parsed = JSON.parse(raw) as { active?: boolean; renewsAt?: number; source?: string };
      const renewsAt = typeof parsed.renewsAt === 'number' ? parsed.renewsAt : undefined;
      return {
        sku,
        active: Boolean(parsed.active) && (renewsAt === undefined || renewsAt > Date.now()),
        renewsAt,
        source: (parsed.source as BillingEntitlementStatus['source']) || 'DEV',
      };
    } catch {
      return { sku, active: false, source: 'DEV' };
    }
  }

  async setDevEntitlement(householdId: string, sku: CoachSku, active: boolean): Promise<void> {
    if (typeof localStorage === 'undefined') return;
    const record: BillingEntitlementStatus = {
      sku,
      active,
      source: 'DEV',
      renewsAt: active ? Date.now() + 30 * 24 * 60 * 60 * 1000 : undefined,
    };
    localStorage.setItem(storageKey(householdId, sku), JSON.stringify(record));
  }
}
