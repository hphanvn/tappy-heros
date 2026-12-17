/**
 * Hero buddy stage (display/sync art only) + Messy Monster weekend boss helpers.
 * Stage thresholds must match hub/include/domain/HeroProgression.h
 *
 * Nest Egg/Box capsules retired — Muse Evolution owns quest celebration art.
 * Cosmetics gacha / evolve-as-gameplay were removed — see game-play-design.md §9.
 */

export type HeroStage = 1 | 2 | 3 | 4 | 5;

/** Inclusive lower bounds for stages 1..5 (points). Used for Standby buddy art only. */
export const HERO_STAGE_THRESHOLDS = [0, 2000, 10000, 30000, 60000] as const;

export const HERO_STAGE_TITLES = [
  'Hatchling',
  'Sparks',
  'Ember',
  'Flame',
  'Majestic',
] as const;

/** Minimum reward points for a weekend combo quest (boss HP floor). */
export const COMBO_QUEST_MIN_POINTS = 5000;
export const BOSS_BASE_HP = COMBO_QUEST_MIN_POINTS;

export interface StageProgress {
  stage: HeroStage;
  title: string;
  nextStage: HeroStage | null;
  pointsNeeded: number;
  /** 0..1 progress within current stage band (1 at max stage). */
  progress01: number;
}

export interface WeekendBoss {
  id: string;
  /** Always the returning villain identity. */
  name: string;
  /** Weekly episode title — keeps one boss fresh without new species. */
  episodeTitle: string;
  /** Short kid-facing tagline for the week's mess. */
  episodeTagline: string;
  hp: number;
  hpMax: number;
  /**
   * Legacy wire field. Combo-quest model: unused for 2× damage.
   * Kept so older hubs still parse sync JSON.
   */
  comboActive: boolean;
  /** ISO-ish local end string for display / sync */
  activeUntil: string;
  /** Quest that spawned this boss (reward points = hpMax). */
  comboQuestId?: string;
  /** Living assignees at spawn — defeat when every id has completed the combo quest. */
  assigneeIds?: string[];
  /** Set when HP first hits 0 this weekend. */
  defeatedAt?: string;
}

/**
 * Weekly episode roster (same Messy Monster face).
 * Index is derived from ISO week id so each weekend feels like a new mission.
 */
export const MESSY_MONSTER_EPISODES = [
  {
    title: 'vs Laundry Mountain',
    tagline: 'He buried the clean clothes under sock hills!',
  },
  {
    title: 'vs Bedtime Books',
    tagline: 'He hid every story under the bed!',
  },
  {
    title: 'vs Muddy Quest Bands',
    tagline: 'He splashed mud on the hero bands!',
  },
  {
    title: 'vs Snack Crumb Storm',
    tagline: 'Crumbs everywhere — crunch crunch chaos!',
  },
  {
    title: 'vs Toothpaste Volcano',
    tagline: 'Foamy eruption in the sink fortress!',
  },
  {
    title: 'vs Toy Tornado',
    tagline: 'Toys spun into a whirlwind mess!',
  },
  {
    title: 'vs Backpack Black Hole',
    tagline: 'Homework vanished into his gooey tummy!',
  },
  {
    title: 'vs Dish Mountain',
    tagline: 'Plates stacked higher than a dragon!',
  },
] as const;

export function heroStageFromPoints(points: number): HeroStage {
  const p = Number.isFinite(points) ? Math.max(0, Math.floor(points)) : 0;
  let stage: HeroStage = 1;
  for (let i = HERO_STAGE_THRESHOLDS.length - 1; i >= 0; i--) {
    if (p >= HERO_STAGE_THRESHOLDS[i]) {
      stage = (i + 1) as HeroStage;
      break;
    }
  }
  return stage;
}

export function stageTitle(stage: number): string {
  const s = Math.min(5, Math.max(1, Math.floor(stage))) as HeroStage;
  return HERO_STAGE_TITLES[s - 1];
}

export function pointsToNextStage(points: number): StageProgress {
  const stage = heroStageFromPoints(points);
  const title = stageTitle(stage);
  if (stage >= 5) {
    return { stage: 5, title, nextStage: null, pointsNeeded: 0, progress01: 1 };
  }
  const thresholds: number[] = [...HERO_STAGE_THRESHOLDS];
  const lo = thresholds[stage - 1] ?? 0;
  const hi = thresholds[stage] ?? lo + 1;
  const span = Math.max(1, hi - lo);
  const into = Math.max(0, Math.min(span, points - lo));
  return {
    stage,
    title,
    nextStage: (stage + 1) as HeroStage,
    pointsNeeded: Math.max(0, hi - points),
    progress01: into / span,
  };
}

/** Stable day key YYYY-MM-DD in local TZ. */
export function localDayKey(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** ISO week id like 2026-W38 (local calendar). */
export function isoWeekId(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  // Thursday-based ISO week
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** Stable episode index from week id (same week → same mission). */
export function messyMonsterEpisodeIndex(weekId: string): number {
  let h = 0;
  for (let i = 0; i < weekId.length; i++) {
    h = (h * 31 + weekId.charCodeAt(i)) >>> 0;
  }
  return h % MESSY_MONSTER_EPISODES.length;
}

export function messyMonsterEpisodeForWeek(weekId: string): (typeof MESSY_MONSTER_EPISODES)[number] {
  return MESSY_MONSTER_EPISODES[messyMonsterEpisodeIndex(weekId)]!;
}

export interface ComboQuestCandidate {
  id: string;
  basePoints: number;
  assignedChildIds: string[];
}

/** True when a quest qualifies as the weekend combo fight. */
export function isComboQuest(
  task: ComboQuestCandidate,
  livingChildIds: Iterable<string>
): boolean {
  if (task.basePoints < COMBO_QUEST_MIN_POINTS) return false;
  const living = livingChildIds instanceof Set ? livingChildIds : new Set(livingChildIds);
  let n = 0;
  const seen = new Set<string>();
  for (const id of task.assignedChildIds) {
    if (!living.has(id) || seen.has(id)) continue;
    seen.add(id);
    n++;
  }
  return n >= 2;
}

/** Prefer highest-point qualifying quest (parent's biggest weekend chore). */
export function findComboQuest(
  tasks: ComboQuestCandidate[],
  livingChildIds: Iterable<string>
): ComboQuestCandidate | null {
  let best: ComboQuestCandidate | null = null;
  for (const t of tasks) {
    if (!isComboQuest(t, livingChildIds)) continue;
    if (!best || t.basePoints > best.basePoints) best = t;
  }
  return best;
}

export function livingAssigneesForQuest(
  task: ComboQuestCandidate,
  livingChildIds: Iterable<string>
): string[] {
  const living = livingChildIds instanceof Set ? livingChildIds : new Set(livingChildIds);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of task.assignedChildIds) {
    if (!living.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Spawn Messy Monster from a combo quest (HP = quest points). */
export function createMessyMonsterFromComboQuest(opts: {
  weekId: string;
  questId: string;
  questPoints: number;
  assigneeIds: string[];
  nowMs?: number;
}): WeekendBoss {
  const nowMs = opts.nowMs ?? Date.now();
  const end = new Date(nowMs);
  const day = end.getDay();
  const daysUntilSunday = day === 0 ? 0 : 7 - day;
  end.setDate(end.getDate() + daysUntilSunday);
  end.setHours(23, 59, 59, 999);
  const episode = messyMonsterEpisodeForWeek(opts.weekId);
  const hpMax = Math.max(COMBO_QUEST_MIN_POINTS, Math.floor(opts.questPoints));
  return {
    id: `messy-${opts.weekId}`,
    name: 'Messy Monster',
    episodeTitle: episode.title,
    episodeTagline: episode.tagline,
    hp: hpMax,
    hpMax,
    comboActive: false,
    activeUntil: end.toISOString(),
    comboQuestId: opts.questId,
    assigneeIds: [...opts.assigneeIds],
  };
}

/** Fri 18:00+ local, or Sat / Sun → weekend boss window. */
export function isWeekendBossWindow(nowMs: number = Date.now()): boolean {
  const d = new Date(nowMs);
  const day = d.getDay();
  if (day === 6 || day === 0) return true;
  if (day === 5 && d.getHours() >= 18) return true;
  return false;
}

export function isBossDefeated(boss: WeekendBoss): boolean {
  return boss.hp <= 0 || Boolean(boss.defeatedAt);
}

/**
 * After a combo-quest complete: tick HP by assignees remaining; defeat when all done.
 */
export function applyComboQuestProgress(opts: {
  boss: WeekendBoss;
  completedChildId: string;
  /** Child ids that have a non-revoked completion of the combo quest (incl. this one). */
  completedAssigneeIds: string[];
  nowMs?: number;
}): { boss: WeekendBoss; justDefeated: boolean } {
  const nowMs = opts.nowMs ?? Date.now();
  const boss = opts.boss;
  if (isBossDefeated(boss)) return { boss, justDefeated: false };
  const assignees =
    boss.assigneeIds && boss.assigneeIds.length > 0
      ? boss.assigneeIds
      : [opts.completedChildId];
  const done = new Set(opts.completedAssigneeIds.filter((id) => assignees.includes(id)));
  // Ensure current completer counts even if executions lag.
  done.add(opts.completedChildId);
  const remaining = assignees.filter((id) => !done.has(id)).length;
  const n = Math.max(1, assignees.length);
  const nextHp =
    remaining === 0 ? 0 : Math.max(1, Math.round((boss.hpMax * remaining) / n));
  const justDefeated = remaining === 0 && boss.hp > 0;
  return {
    boss: {
      ...boss,
      hp: nextHp,
      ...(justDefeated ? { defeatedAt: new Date(nowMs).toISOString() } : {}),
    },
    justDefeated,
  };
}

export function normalizeWeekendBoss(raw: unknown, nowMs: number = Date.now()): WeekendBoss | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' ? o.id : '';
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim() : 'Messy Monster';
  const weekId = id.startsWith('messy-') ? id.slice('messy-'.length) : isoWeekId(nowMs);
  const episodeFallback = messyMonsterEpisodeForWeek(weekId);
  const episodeTitle =
    typeof o.episode_title === 'string' && o.episode_title.trim()
      ? o.episode_title.trim()
      : typeof o.episodeTitle === 'string' && o.episodeTitle.trim()
        ? o.episodeTitle.trim()
        : episodeFallback.title;
  const episodeTagline =
    typeof o.episode_tagline === 'string' && o.episode_tagline.trim()
      ? o.episode_tagline.trim()
      : typeof o.episodeTagline === 'string' && o.episodeTagline.trim()
        ? o.episodeTagline.trim()
        : episodeFallback.tagline;
  const defaultHpMax = COMBO_QUEST_MIN_POINTS;
  const hpMax =
    typeof o.hp_max === 'number' && o.hp_max > 0
      ? Math.floor(o.hp_max)
      : typeof o.hpMax === 'number' && o.hpMax > 0
        ? Math.floor(o.hpMax)
        : defaultHpMax;
  let hp =
    typeof o.hp === 'number' && Number.isFinite(o.hp) ? Math.floor(o.hp) : hpMax;
  hp = Math.max(0, Math.min(hpMax, hp));
  const comboActive = Boolean(o.combo_active ?? o.comboActive);
  const activeUntil =
    typeof o.active_until === 'string'
      ? o.active_until
      : typeof o.activeUntil === 'string'
        ? o.activeUntil
        : new Date(nowMs).toISOString();
  const defeatedAtRaw = o.defeated_at ?? o.defeatedAt;
  const defeatedAt =
    typeof defeatedAtRaw === 'string' && defeatedAtRaw.trim()
      ? defeatedAtRaw.trim()
      : hp <= 0
        ? new Date(nowMs).toISOString()
        : undefined;
  const comboQuestIdRaw = o.combo_quest_id ?? o.comboQuestId;
  const comboQuestId =
    typeof comboQuestIdRaw === 'string' && comboQuestIdRaw.trim()
      ? comboQuestIdRaw.trim()
      : undefined;
  let assigneeIds: string[] | undefined;
  const assigneesRaw = o.assignee_ids ?? o.assigneeIds;
  if (Array.isArray(assigneesRaw)) {
    assigneeIds = assigneesRaw.filter((x): x is string => typeof x === 'string' && x.length > 0);
  }
  if (!id) return null;
  const untilMs = Date.parse(activeUntil);
  if (Number.isFinite(untilMs) && untilMs + 86400000 < nowMs) return null;
  return {
    id,
    name,
    episodeTitle,
    episodeTagline,
    hp,
    hpMax,
    comboActive,
    activeUntil,
    ...(comboQuestId ? { comboQuestId } : {}),
    ...(assigneeIds && assigneeIds.length ? { assigneeIds } : {}),
    ...(defeatedAt ? { defeatedAt } : {}),
  };
}
