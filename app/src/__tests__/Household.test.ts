import { describe, it, expect } from 'vitest';
import { Household } from '../domain/entities/Household.js';

describe('Household Domain Entity', () => {
  it('instantiates successfully with pseudonymous namespace', () => {
    const hh = new Household({
      id: 'hh-1',
      displayName: 'The Phan Family',
      parentEmailHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      subscriptionTier: 'FREE_TIER',
      subscriptionStatus: 'active',
      createdAt: Date.now()
    });

    expect(hh.id).toBe('hh-1');
    expect(hh.displayName).toBe('The Phan Family');
    expect(hh.subscriptionTier).toBe('FREE_TIER');
    expect(hh.isPremium).toBe(false);
  });

  it('rejects empty display names', () => {
    expect(() => new Household({
      id: 'hh-1',
      displayName: '',
      parentEmailHash: 'hash',
      subscriptionTier: 'FREE_TIER',
      subscriptionStatus: 'active',
      createdAt: Date.now()
    })).toThrow(/cannot be empty/);
  });

  it('correctly reports premium status for active subscription tiers', () => {
    const monthlyHh = new Household({
      id: 'hh-2',
      displayName: 'Dragon Clan',
      parentEmailHash: 'hash2',
      subscriptionTier: 'PREMIUM_MONTHLY',
      subscriptionStatus: 'active',
      createdAt: Date.now()
    });
    expect(monthlyHh.isPremium).toBe(true);

    const annualHh = new Household({
      id: 'hh-3',
      displayName: 'Phoenix Clan',
      parentEmailHash: 'hash3',
      subscriptionTier: 'PREMIUM_ANNUAL',
      subscriptionStatus: 'active',
      createdAt: Date.now()
    });
    expect(annualHh.isPremium).toBe(true);

    const pastDueHh = new Household({
      id: 'hh-4',
      displayName: 'Past Due Clan',
      parentEmailHash: 'hash4',
      subscriptionTier: 'PREMIUM_MONTHLY',
      subscriptionStatus: 'past_due',
      createdAt: Date.now()
    });
    expect(pastDueHh.isPremium).toBe(false);
  });
});

