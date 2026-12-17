import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadMilestonesForChild,
  persistMilestones,
  milestonesToPersistRows,
} from '../domain/coach/MilestonePersistence.js';
import { MilestoneReward } from '../domain/entities/MilestoneReward.js';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const api: Storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: api,
    configurable: true,
    writable: true,
  });
}

function claimTier(list: MilestoneReward[], tiers: number[]): MilestoneReward[] {
  return list.map((m) => {
    if (!tiers.includes(m.tier)) return m;
    m.claim();
    return new MilestoneReward({
      milestoneId: m.milestoneId,
      childId: m.childId,
      pointThreshold: m.pointThreshold,
      tier: m.tier,
      virtualReward: m.virtualReward,
      physicalRewardTitle: m.physicalRewardTitle,
      affiliateAsin: m.affiliateAsin,
      affiliateUrl: m.affiliateUrl,
      targetPriceCents: m.targetPriceCents,
      isClaimed: true,
      claimedAt: Date.now(),
    });
  });
}

function renameGift(
  list: MilestoneReward[],
  tier: number,
  title: string
): MilestoneReward[] {
  return list.map((m) => {
    if (m.tier !== tier) return m;
    m.updateAffiliateTarget(title, m.affiliateAsin, m.affiliateUrl, m.targetPriceCents);
    return new MilestoneReward({
      milestoneId: m.milestoneId,
      childId: m.childId,
      pointThreshold: m.pointThreshold,
      tier: m.tier,
      virtualReward: m.virtualReward,
      physicalRewardTitle: m.physicalRewardTitle,
      affiliateAsin: m.affiliateAsin,
      affiliateUrl: m.affiliateUrl,
      targetPriceCents: m.targetPriceCents,
      isClaimed: m.isClaimed,
      claimedAt: m.claimedAt,
    });
  });
}

describe('MilestonePersistence multi-kid', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('seeds independent default roads per child (unique milestone ids)', () => {
    const leo = loadMilestonesForChild('leo');
    const mia = loadMilestonesForChild('mia');
    expect(leo).toHaveLength(10);
    expect(mia).toHaveLength(10);
    expect(leo.every((m) => m.childId === 'leo')).toBe(true);
    expect(mia.every((m) => m.childId === 'mia')).toBe(true);
    expect(leo.map((m) => m.milestoneId)).not.toEqual(mia.map((m) => m.milestoneId));
    expect(leo[0]!.milestoneId).toBe('ms-leo-1');
    expect(mia[0]!.milestoneId).toBe('ms-mia-1');
  });

  it('keeps claims isolated: Leo claim does not mark Mia reached', () => {
    const leoClaimed = claimTier(loadMilestonesForChild('leo'), [1, 2]);
    persistMilestones('leo', leoClaimed);

    const leoReload = loadMilestonesForChild('leo');
    const miaReload = loadMilestonesForChild('mia');

    expect(leoReload.filter((m) => m.isClaimed).map((m) => m.tier)).toEqual([1, 2]);
    expect(miaReload.every((m) => !m.isClaimed)).toBe(true);
  });

  it('keeps gift renames isolated across siblings', () => {
    persistMilestones(
      'leo',
      renameGift(loadMilestonesForChild('leo'), 1, 'Leo custom LEGO')
    );
    persistMilestones(
      'mia',
      renameGift(loadMilestonesForChild('mia'), 1, 'Mia puzzle set')
    );

    expect(loadMilestonesForChild('leo')[0]!.physicalRewardTitle).toBe('Leo custom LEGO');
    expect(loadMilestonesForChild('mia')[0]!.physicalRewardTitle).toBe('Mia puzzle set');
  });

  it('supports four kids with independent overlay rows', () => {
    const ids = ['c1', 'c2', 'c3', 'c4'];
    for (const id of ids) {
      persistMilestones(id, claimTier(loadMilestonesForChild(id), [1]));
    }
    for (const id of ids) {
      const list = loadMilestonesForChild(id);
      expect(list[0]!.isClaimed).toBe(true);
      expect(list.slice(1).every((m) => !m.isClaimed)).toBe(true);
      expect(milestonesToPersistRows(list).filter((r) => r.isClaimed)).toHaveLength(1);
    }
  });
});
