/**
 * @file MilestoneReward.ts
 * @description Pure TypeScript Domain Entity managing the 10,000-point milestone reward tiers
 * and physical commerce affiliate targets (10k to 100k points).
 */

export interface MilestoneRewardProps {
  milestoneId: string;
  childId: string;
  pointThreshold: number; // Must be multiple of 10000 between 10000 and 100000
  tier: number; // 1 to 10
  virtualReward: string;
  physicalRewardTitle: string;
  affiliateAsin?: string;
  affiliateUrl?: string;
  targetPriceCents?: number;
  isClaimed: boolean;
  claimedAt?: number;
}

export class MilestoneReward {
  private props: MilestoneRewardProps;

  constructor(props: MilestoneRewardProps) {
    if (props.pointThreshold % 10000 !== 0 || props.pointThreshold < 10000 || props.pointThreshold > 100000) {
      throw new Error(`Invalid milestone threshold: ${props.pointThreshold}. Must be a multiple of 10,000 up to 100,000.`);
    }
    if (props.tier < 1 || props.tier > 10) {
      throw new Error(`Invalid tier: ${props.tier}. Must be between 1 and 10.`);
    }
    this.props = { ...props };
  }

  public get milestoneId(): string { return this.props.milestoneId; }
  public get childId(): string { return this.props.childId; }
  public get pointThreshold(): number { return this.props.pointThreshold; }
  public get tier(): number { return this.props.tier; }
  public get virtualReward(): string { return this.props.virtualReward; }
  public get physicalRewardTitle(): string { return this.props.physicalRewardTitle; }
  public get affiliateAsin(): string | undefined { return this.props.affiliateAsin; }
  public get affiliateUrl(): string | undefined { return this.props.affiliateUrl; }
  public get targetPriceCents(): number | undefined { return this.props.targetPriceCents; }
  public get isClaimed(): boolean { return this.props.isClaimed; }
  public get claimedAt(): number | undefined { return this.props.claimedAt; }

  public isUnlocked(childPoints: number): boolean {
    return childPoints >= this.props.pointThreshold;
  }

  public claim(): void {
    if (this.props.isClaimed) {
      throw new Error("Milestone reward has already been claimed");
    }
    this.props.isClaimed = true;
    this.props.claimedAt = Date.now();
  }

  public updateAffiliateTarget(title: string, asin?: string, url?: string, priceCents?: number): void {
    this.props.physicalRewardTitle = title;
    this.props.affiliateAsin = asin;
    this.props.affiliateUrl = url;
    this.props.targetPriceCents = priceCents;
  }

  public static getDefaultMilestonesForChild(childId: string): MilestoneReward[] {
    // Lazy import avoided — catalog stays in coach package; inline to keep entity pure.
    // Titles/ASINs must stay in sync with RewardCatalog.TIER_GIFTS.
    const defaults: Array<{
      tier: number;
      threshold: number;
      virtual: string;
      physical: string;
      asin: string;
      priceCents: number;
    }> = [
      { tier: 1, threshold: 10000, virtual: 'Quest cheer badge', physical: 'Melissa & Doug Favorite Things Scratch Art Notes', asin: 'B000CBSNKQ', priceCents: 999 },
      { tier: 2, threshold: 20000, virtual: 'Quest streak stamp', physical: 'National Geographic Kids First Big Book of Why', asin: 'B00A2HD40U', priceCents: 1499 },
      { tier: 3, threshold: 30000, virtual: 'Adventure art theme pack', physical: 'National Geographic Mega Science Kit', asin: 'B08CJ6B7XX', priceCents: 2499 },
      { tier: 4, threshold: 40000, virtual: 'Weekend raid badge pack', physical: 'Ticket to Ride — First Journey board game', asin: 'B01LXCS9YQ', priceCents: 2999 },
      { tier: 5, threshold: 50000, virtual: 'Adventure celebration', physical: 'LEGO Classic Large Creative Brick Box 10698', asin: 'B00NHQF65S', priceCents: 4999 },
      { tier: 6, threshold: 60000, virtual: 'Shelf-worthy hero badge', physical: 'Osmo Genius Starter Kit for iPad', asin: 'B01B1VCISQ', priceCents: 5999 },
      { tier: 7, threshold: 70000, virtual: 'Mythic quest chime', physical: 'Adjustable kids inline skates', asin: 'B07G5J5L7M', priceCents: 4500 },
      { tier: 8, threshold: 80000, virtual: 'Weekend raid banner', physical: 'Makeblock mBot robot kit', asin: 'B07PP5W7HT', priceCents: 7500 },
      { tier: 9, threshold: 90000, virtual: 'Diamond quest title', physical: 'Donner soprano ukulele beginner kit', asin: 'B07Q9MCLRZ', priceCents: 8500 },
      { tier: 10, threshold: 100000, virtual: 'Grand Champion crown', physical: 'LEGO City police adventure set', asin: 'B09SW1BJ4K', priceCents: 15000 },
    ];

    return defaults.map((d) => new MilestoneReward({
      milestoneId: `ms-${childId}-${d.tier}`,
      childId,
      pointThreshold: d.threshold,
      tier: d.tier,
      virtualReward: d.virtual,
      physicalRewardTitle: d.physical,
      affiliateAsin: d.asin,
      affiliateUrl: `https://www.amazon.com/dp/${d.asin}?tag=kidoji-20`,
      targetPriceCents: d.priceCents,
      isClaimed: false,
    }));
  }
}
