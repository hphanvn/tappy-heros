import { describe, expect, it } from 'vitest';
import { buildClearHouseholdReport } from '../domain/services/ClearHouseholdReport.js';

describe('buildClearHouseholdReport', () => {
  it('records phone inventory and hub cleared status', () => {
    const report = buildClearHouseholdReport({
      kidNames: ['Leo', 'Tôm'],
      questCount: 3,
      bandCount: 2,
      wasPaired: true,
      hub: { status: 'cleared', configVersion: 12 },
    });
    expect(report.phone).toEqual({
      kidsRemoved: 2,
      kidNames: ['Leo', 'Tôm'],
      questsRemoved: 3,
      bandsRemoved: 2,
      pairingCleared: true,
    });
    expect(report.hub).toEqual({ status: 'cleared', configVersion: 12 });
    expect(report.finishedAt).toBeGreaterThan(0);
  });

  it('marks unpaired phones as hub skipped_unpaired', () => {
    const report = buildClearHouseholdReport({
      kidNames: [],
      questCount: 0,
      bandCount: 0,
      wasPaired: false,
      hub: { status: 'skipped_unpaired' },
    });
    expect(report.phone.pairingCleared).toBe(false);
    expect(report.hub.status).toBe('skipped_unpaired');
  });
});
