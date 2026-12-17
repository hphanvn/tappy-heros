/**
 * @file PointCalculationService.ts
 * @description Domain Service managing point ledger invariant checks, avatar level/tier
 * progression calculations, and habit consistency streak bonuses.
 */

import { PointLedger } from '../entities/PointLedger.js';

export interface LevelProgression {
  level: number;
  title: string;
  currentLevelPoints: number;
  pointsForNextLevel: number;
  progressPercent: number;
}

export class PointCalculationService {
  public static readonly POINTS_PER_LEVEL = 5000;

  /**
   * Verifies the closed-economy invariant: Child Balance + Parent Balance = 100,000 pts.
   */
  public static verifyEconomyInvariant(ledger: PointLedger): boolean {
    return (ledger.childBalance + ledger.parentBalance) === PointLedger.TOTAL_HOUSEHOLD_ECONOMY;
  }

  /**
   * Calculates the avatar RPG level and progression from child balance.
   */
  public static calculateLevel(childPoints: number): LevelProgression {
    const clampedPoints = Math.max(0, Math.min(PointLedger.TOTAL_HOUSEHOLD_ECONOMY, childPoints));
    const level = Math.floor(clampedPoints / this.POINTS_PER_LEVEL) + 1;
    const currentLevelPoints = clampedPoints % this.POINTS_PER_LEVEL;
    const pointsForNextLevel = this.POINTS_PER_LEVEL;
    const progressPercent = Math.min(100, Math.round((currentLevelPoints / pointsForNextLevel) * 100));

    const titles: Record<number, string> = {
      1: "Novice Recruit",
      2: "Flame Apprentice",
      3: "Shield Bearer",
      4: "Dragon Rider",
      5: "Quest Master",
      6: "Phoenix Guardian",
      7: "Cosmic Sentinel",
      8: "Ancient Warden",
      9: "Mythic Champion",
      10: "Grand Hero",
      15: "Celestial Sovereign",
      20: "Legend of the Forge"
    };

    const title = titles[level] || (level > 20 ? "Ascended Legend" : "Valiant Hero");

    return {
      level,
      title,
      currentLevelPoints,
      pointsForNextLevel,
      progressPercent
    };
  }

  /**
   * Computes streak bonus points based on consecutive completion days.
   */
  public static calculateStreakBonus(basePoints: number, streakDays: number): number {
    if (streakDays >= 14) return Math.round(basePoints * 0.50); // +50%
    if (streakDays >= 7)  return Math.round(basePoints * 0.25); // +25%
    if (streakDays >= 3)  return Math.round(basePoints * 0.10); // +10%
    return 0;
  }
}
