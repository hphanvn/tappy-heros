import { describe, it, expect } from 'vitest';
import { ChildProfile } from '../domain/entities/ChildProfile.js';

describe('ChildProfile Domain Entity', () => {
  it('instantiates successfully with zero-PII fields', () => {
    const profile = new ChildProfile({
      id: 'child-uuid-1',
      householdId: 'hh-uuid-1',
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: 1725580000000
    });

    expect(profile.id).toBe('child-uuid-1');
    expect(profile.householdId).toBe('hh-uuid-1');
    expect(profile.localNickname).toBe('Leo');
    expect(profile.ageBracket).toBe('PRIMARY_6_8');
    expect(profile.activeHeroSlug).toBe('dragon');
    expect(profile.activeCostumeId).toBe(0);
    expect(profile.currentCycleIndex).toBe(1);
  });

  it('rejects empty or whitespace-only nicknames', () => {
    expect(() => new ChildProfile({
      id: '1',
      householdId: '1',
      localNickname: '',
      ageBracket: 'EARLY_3_5',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now()
    })).toThrow(/must not be empty/);

    expect(() => new ChildProfile({
      id: '1',
      householdId: '1',
      localNickname: '   ',
      ageBracket: 'EARLY_3_5',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now()
    })).toThrow(/must not be empty/);
  });

  it('rejects nicknames longer than 32 characters', () => {
    expect(() => new ChildProfile({
      id: '1',
      householdId: '1',
      localNickname: 'A'.repeat(33),
      ageBracket: 'PRETEEN_9_12',
      activeHeroSlug: 'phoenix',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now()
    })).toThrow(/must not exceed 32 characters/);
  });

  it('allows updating active hero and costume id', () => {
    const profile = new ChildProfile({
      id: 'child-1',
      householdId: 'hh-1',
      localNickname: 'Sparky',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now()
    });

    profile.updateActiveHero('phoenix', 2);
    expect(profile.activeHeroSlug).toBe('phoenix');
    expect(profile.activeCostumeId).toBe(2);
  });

    it('exports frozen immutable JSON representation', () => {
    const profile = new ChildProfile({
      id: 'child-1',
      householdId: 'hh-1',
      localNickname: 'Mia',
      ageBracket: 'EARLY_3_5',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: 1000
    });

    const json = profile.toJSON();
    expect(Object.isFrozen(json)).toBe(true);
    expect(json.localNickname).toBe('Mia');
  });

  it('normalizes and persists questBandUid on the child JSON', () => {
    const profile = new ChildProfile({
      id: 'child-1',
      householdId: 'hh-1',
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now(),
      questBandUid: '04:a1:b2:c3:d4:e5:f6'
    });

    expect(profile.questBandUid).toBe('04A1B2C3D4E5F6');
    expect(profile.toJSON().questBandUid).toBe('04A1B2C3D4E5F6');

    profile.assignQuestBand('aabbccdd');
    expect(profile.questBandUid).toBe('AABBCCDD');
  });

  it('clears questBandUid while keeping the profile', () => {
    const profile = new ChildProfile({
      id: 'child-1',
      householdId: 'hh-1',
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now(),
      questBandUid: '04A1B2C3D4E5F6'
    });

    profile.clearQuestBand();
    expect(profile.questBandUid).toBeUndefined();
    expect(profile.toJSON().questBandUid).toBeUndefined();
    expect(profile.localNickname).toBe('Leo');
  });

  it('rejects invalid Quest Band UIDs', () => {
    expect(() => new ChildProfile({
      id: '1',
      householdId: '1',
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now(),
      questBandUid: 'short'
    })).toThrow(/Invalid Quest Band UID/);
  });
});
