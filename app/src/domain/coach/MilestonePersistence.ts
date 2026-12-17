/**
 * Local persistence for customized milestone rewards (claims + parent-defined items).
 * Survives reload; merges onto default tiers per child.
 */

import { MilestoneReward } from '../entities/MilestoneReward.js';

const PREFIX = 'tappyheroes.milestones.v2.';

export interface MilestonePersistRow {
  milestoneId: string;
  physicalRewardTitle: string;
  affiliateAsin?: string;
  affiliateUrl?: string;
  targetPriceCents?: number;
  isClaimed: boolean;
  claimedAt?: number;
}

export function loadMilestoneOverlays(childId: string): MilestonePersistRow[] {
  try {
    const raw = localStorage.getItem(PREFIX + childId);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as MilestonePersistRow[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveMilestoneOverlays(childId: string, rows: MilestonePersistRow[]): void {
  try {
    localStorage.setItem(PREFIX + childId, JSON.stringify(rows));
  } catch {
    /* quota */
  }
}

export function milestonesToPersistRows(list: MilestoneReward[]): MilestonePersistRow[] {
  return list.map((m) => ({
    milestoneId: m.milestoneId,
    physicalRewardTitle: m.physicalRewardTitle,
    affiliateAsin: m.affiliateAsin,
    affiliateUrl: m.affiliateUrl,
    targetPriceCents: m.targetPriceCents,
    isClaimed: m.isClaimed,
    claimedAt: m.claimedAt,
  }));
}

/** Defaults + saved parent edits / claims. */
export function loadMilestonesForChild(childId: string): MilestoneReward[] {
  const defaults = MilestoneReward.getDefaultMilestonesForChild(childId);
  const overlays = loadMilestoneOverlays(childId);
  if (overlays.length === 0) return defaults;
  const byId = new Map(overlays.map((o) => [o.milestoneId, o]));
  return defaults.map((m) => {
    const o = byId.get(m.milestoneId);
    if (!o) return m;
    return new MilestoneReward({
      milestoneId: m.milestoneId,
      childId: m.childId,
      pointThreshold: m.pointThreshold,
      tier: m.tier,
      virtualReward: m.virtualReward,
      physicalRewardTitle: o.physicalRewardTitle || m.physicalRewardTitle,
      affiliateAsin: o.affiliateAsin ?? m.affiliateAsin,
      affiliateUrl: o.affiliateUrl ?? m.affiliateUrl,
      targetPriceCents: o.targetPriceCents ?? m.targetPriceCents,
      isClaimed: Boolean(o.isClaimed),
      claimedAt: o.claimedAt,
    });
  });
}

export function persistMilestones(childId: string, list: MilestoneReward[]): void {
  saveMilestoneOverlays(childId, milestonesToPersistRows(list));
}
