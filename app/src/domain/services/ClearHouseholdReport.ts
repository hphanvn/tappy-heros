/**
 * Status report after More → Clear this phone’s app data (phone wipe + hub force empty sync).
 */

export type HubClearStatus = 'cleared' | 'failed' | 'skipped_offline' | 'skipped_unpaired';

export interface ClearHouseholdReport {
  phone: {
    kidsRemoved: number;
    kidNames: string[];
    questsRemoved: number;
    bandsRemoved: number;
    pairingCleared: boolean;
  };
  hub: {
    status: HubClearStatus;
    detail?: string;
    /** Config version used for the empty force-sync (when attempted). */
    configVersion?: number;
  };
  finishedAt: number;
}

export function buildClearHouseholdReport(input: {
  kidNames: string[];
  questCount: number;
  bandCount: number;
  wasPaired: boolean;
  hub: ClearHouseholdReport['hub'];
}): ClearHouseholdReport {
  return {
    phone: {
      kidsRemoved: input.kidNames.length,
      kidNames: [...input.kidNames],
      questsRemoved: input.questCount,
      bandsRemoved: input.bandCount,
      pairingCleared: input.wasPaired,
    },
    hub: { ...input.hub },
    finishedAt: Date.now(),
  };
}
