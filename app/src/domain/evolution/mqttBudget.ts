/**
 * MQTT payload budget helpers — EV-S-06.
 * Hub RX hard cap 16 KiB; soft practical ~12–14 KiB.
 */

import { toEvolutionSyncWire } from './schemas.js';
import type { EvolutionManifest } from './types.js';

export const MQTT_SOFT_BUDGET_BYTES = 14 * 1024;
export const MQTT_HARD_BUDGET_BYTES = 16 * 1024;

export function utf8ByteLength(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}

export function buildWorstCaseHouseholdSync(opts?: {
  kids?: number;
  questsPerKid?: number;
  manifest?: EvolutionManifest;
}): { json: string; bytes: number } {
  const kids = opts?.kids ?? 8;
  const questsPerKid = opts?.questsPerKid ?? 12;
  const sampleManifest =
    opts?.manifest ??
    ({
      schemaVersion: 1,
      status: 'ready',
      classId: 'WARRIOR',
      classLabel: 'Knight',
      manifestVersion: 3,
      congratsLine: 'Featherblade ready!',
      plate: { w: 160, h: 240, cf: 'RGB565A8' },
      assets: {
        l1: {
          url: 'https://cdn.kiddoji.com/evo/hh-1/child_xx/quest_yy/v3/l1.bin',
          sha256: 'a'.repeat(64),
          bytes: 115214,
        },
        geared: {
          url: 'https://cdn.kiddoji.com/evo/hh-1/child_xx/quest_yy/v3/geared.bin',
          sha256: 'b'.repeat(64),
          bytes: 115214,
        },
        congratsWav: {
          url: 'https://cdn.kiddoji.com/evo/hh-1/child_xx/quest_yy/v3/congrats.wav',
          sha256: 'c'.repeat(64),
          bytes: 64000,
          sample_rate: 16000,
          channels: 1,
        },
      },
    } satisfies EvolutionManifest);

  const evo = toEvolutionSyncWire(sampleManifest);
  const children = [];
  for (let k = 0; k < kids; k++) {
    const quests = [];
    for (let q = 0; q < questsPerKid; q++) {
      quests.push({
        quest_id: `550e8400-e29b-41d4-a716-${String(k).padStart(4, '0')}${String(q).padStart(8, '0')}`,
        quest_name: `Quest ${k}-${q}`.slice(0, 32),
        points: 50,
        start_time: 1728000000 + q,
        repeat_weekdays: 0,
        tz_offset_minutes: -420,
        estimate_duration_minutes: 15,
        has_voice_note: false,
        is_completed: false,
        evolution: {
          ...evo,
          assets: evo.assets
            ? {
                l1: {
                  ...evo.assets.l1,
                  url: `https://cdn.kiddoji.com/evo/hh-1/c${k}/q${q}/v3/l1.bin`,
                },
                geared: {
                  ...evo.assets.geared,
                  url: `https://cdn.kiddoji.com/evo/hh-1/c${k}/q${q}/v3/geared.bin`,
                },
                congrats_wav: evo.assets.congrats_wav
                  ? {
                      ...evo.assets.congrats_wav,
                      url: `https://cdn.kiddoji.com/evo/hh-1/c${k}/q${q}/v3/congrats.wav`,
                    }
                  : undefined,
              }
            : undefined,
        },
      });
    }
    children.push({
      child_id: `child_${k}`,
      name: `Kid${k}`,
      current_points: 100,
      next_reward_name: 'Mystery Reward',
      hero_type: 'dragon',
      hero_stage: 1,
      quests,
    });
  }

  const body = {
    action: 'HOUSEHOLD_STATE_SYNC',
    schema_version: 3,
    version: 3,
    config_version: 999,
    expect_ack: true,
    request_id: 'req_budget',
    children,
  };
  const json = JSON.stringify(body);
  return { json, bytes: utf8ByteLength(json) };
}

/**
 * Compact form: evolution URLs only for next N quests, or root map — used when
 * full nesting exceeds soft budget.
 */
export function buildCompactEvolutionUrlMap(
  entries: Array<{ questId: string; childId: string; l1: string; geared: string }>
): { json: string; bytes: number } {
  const map: Record<string, { l1: string; geared: string }> = {};
  for (const e of entries) {
    map[`${e.childId}:${e.questId}`] = { l1: e.l1, geared: e.geared };
  }
  const json = JSON.stringify({ evolution_cdn: map });
  return { json, bytes: utf8ByteLength(json) };
}
