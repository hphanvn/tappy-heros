import { describe, it, expect } from 'vitest';
import {
  MQTT_HARD_BUDGET_BYTES,
  MQTT_SOFT_BUDGET_BYTES,
  buildCompactEvolutionUrlMap,
  buildWorstCaseHouseholdSync,
} from '../domain/evolution/mqttBudget.js';

describe('Evolution MQTT budget (EV-S-06)', () => {
  it('documents full 8×12 nested evolution exceeds soft budget', () => {
    const full = buildWorstCaseHouseholdSync({ kids: 8, questsPerKid: 12 });
    // Guardrail: if someone shrinks URLs enough to fit, still assert hard cap awareness.
    expect(full.bytes).toBeGreaterThan(MQTT_SOFT_BUDGET_BYTES);
    expect(full.bytes).toBeLessThan(MQTT_HARD_BUDGET_BYTES * 8); // sanity
  });

  it('compact evolution_cdn map for next quests stays under soft budget', () => {
    const entries = [];
    for (let k = 0; k < 8; k++) {
      for (let q = 0; q < 3; q++) {
        entries.push({
          childId: `c${k}`,
          questId: `q${q}`,
          l1: `https://cdn.kiddoji.com/e/c${k}/q${q}/l1.bin`,
          geared: `https://cdn.kiddoji.com/e/c${k}/q${q}/g.bin`,
        });
      }
    }
    const compact = buildCompactEvolutionUrlMap(entries);
    // Household without per-quest nesting — map alone must be tiny.
    expect(compact.bytes).toBeLessThan(8 * 1024);

    // Typical sync: base household ~5KiB + compact map
    const baseKids = {
      action: 'HOUSEHOLD_STATE_SYNC',
      children: Array.from({ length: 8 }, (_, k) => ({
        child_id: `c${k}`,
        name: `Kid${k}`,
        quests: Array.from({ length: 12 }, (__, q) => ({
          quest_id: `q${k}_${q}`,
          quest_name: `Quest ${q}`,
          points: 10,
          start_time: 1,
          is_completed: false,
        })),
      })),
      evolution_cdn: JSON.parse(compact.json).evolution_cdn,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(baseKids)).byteLength;
    expect(bytes).toBeLessThan(MQTT_SOFT_BUDGET_BYTES);
  });
});
