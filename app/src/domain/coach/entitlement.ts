import type { IBillingGate } from '../ports/IBillingGate.js';

export const COACH_SKU = 'AI_HERO_COACH' as const;

export class EntitlementRequiredError extends Error {
  constructor(message = 'AI Hero Coach subscription required') {
    super(message);
    this.name = 'EntitlementRequiredError';
  }
}

export async function assertCoachEntitlement(
  gate: IBillingGate,
  householdId: string
): Promise<void> {
  const ok = await gate.hasEntitlement(householdId, COACH_SKU);
  if (!ok) throw new EntitlementRequiredError();
}
