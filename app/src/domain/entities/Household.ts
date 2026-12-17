/**
 * @file Household.ts
 * @description Pure TypeScript Domain Entity representing the tenant namespace boundary.
 * Completely pseudonymous with zero parent PII.
 */

export type SubscriptionTier = 'FREE_TIER' | 'PREMIUM_MONTHLY' | 'PREMIUM_ANNUAL';

export interface HouseholdProps {
  id: string; // UUIDv4
  displayName: string; // e.g. "The Phan Family"
  parentEmailHash: string; // SHA-256 for lookup without plain text storage
  stripeCustomerId?: string;
  subscriptionTier: SubscriptionTier;
  subscriptionStatus: string;
  createdAt: number;
}

export class Household {
  private props: HouseholdProps;

  constructor(props: HouseholdProps) {
    if (!props.displayName || props.displayName.trim().length === 0) {
      throw new Error("Household display name cannot be empty");
    }
    this.props = { ...props };
  }

  public get id(): string { return this.props.id; }
  public get displayName(): string { return this.props.displayName; }
  public get subscriptionTier(): SubscriptionTier { return this.props.subscriptionTier; }
  public get isPremium(): boolean {
    return this.props.subscriptionTier !== 'FREE_TIER' && this.props.subscriptionStatus === 'active';
  }

  public toJSON(): Readonly<HouseholdProps> {
    return Object.freeze({ ...this.props });
  }
}

