/**
 * Lightweight persistence for weekend boss (household KV).
 * Nest capsule loot keys retired with Printable Capsules.
 */

import type { WeekendBoss } from '../../domain/entities/HeroProgression.js';
import { normalizeWeekendBoss } from '../../domain/entities/HeroProgression.js';

const BOSS_KEY = 'tappyheroes.weekendBoss';

export function loadWeekendBoss(): WeekendBoss | null {
  try {
    const raw = localStorage.getItem(BOSS_KEY);
    if (!raw) return null;
    return normalizeWeekendBoss(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function persistWeekendBoss(boss: WeekendBoss | null): void {
  try {
    if (!boss) {
      localStorage.removeItem(BOSS_KEY);
      return;
    }
    localStorage.setItem(
      BOSS_KEY,
      JSON.stringify({
        id: boss.id,
        name: boss.name,
        episode_title: boss.episodeTitle,
        episode_tagline: boss.episodeTagline,
        hp: boss.hp,
        hp_max: boss.hpMax,
        combo_active: boss.comboActive,
        active_until: boss.activeUntil,
        ...(boss.comboQuestId ? { combo_quest_id: boss.comboQuestId } : {}),
        ...(boss.assigneeIds && boss.assigneeIds.length
          ? { assignee_ids: boss.assigneeIds }
          : {}),
        ...(boss.defeatedAt ? { defeated_at: boss.defeatedAt } : {}),
      })
    );
  } catch {
    /* ignore */
  }
}
