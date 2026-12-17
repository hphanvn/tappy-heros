/**
 * Map personality probes → TaskDefinition rows for SyncOrchestrator / Quests UI.
 */

import type { AgeBracket } from '../entities/ChildProfile.js';
import type { TaskDefinition, WeekdayIndex } from '../entities/ChoreTask.js';
import { localIsoDate, normalizeTaskDefinition } from '../entities/ChoreTask.js';
import { getMirrorWeekAProbes } from './batteries/mirrorWeekA.js';
import type { PersonalityProbe, TaskAssessmentMeta } from './types.js';

/** Stable task id so re-starting Mirror Week updates instead of duplicating. */
export function probeTaskId(childId: string, probeId: string): string {
  return `coach-${childId}-${probeId}`;
}

/** Battery rule: never more than two trials on one day. */
export const MIRROR_WEEK_PROBES_PER_DAY = 2;

export interface MirrorWeekSlot {
  probeId: string;
  /** Calendar days after the start day (0 = start day). */
  dayOffset: number;
  /** Local `YYYY-MM-DD` the probe runs on. */
  scheduledDate: string;
  /** 0=Mon … 6=Sun of `scheduledDate`. */
  weekday: WeekdayIndex;
}

function hhmmOf(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isMorning(reminderTime: string): boolean {
  return reminderTime < '12:00';
}

function dayAt(startMs: number, offset: number): Date {
  const d = new Date(startMs);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d;
}

/**
 * Spread a Mirror Week battery over seven distinct weekdays, two probes per weekday.
 *
 * Each probe keeps its catalog clock time and is pinned to one weekday, which is the
 * only day signal the hub `start_time` (nextReminderUnixSeconds) understands. The start
 * day's weekday is shared between "later today" (time still ahead) and "same weekday
 * next week" (time already passed) so every probe's next occurrence is its own day.
 * Consistency repeats (shared isomorphicGroup) land after their first trial.
 */
export function planMirrorWeekSchedule(
  probes: PersonalityProbe[],
  startMs: number = Date.now()
): MirrorWeekSlot[] {
  const nowHhmm = hhmmOf(startMs);
  const perOffset = new Map<number, PersonalityProbe[]>();
  const perWeekdayKey = new Map<number, number>();
  const placedOffset = new Map<string, number>();
  const groupOffset = new Map<string, number>();

  const eligible = (probe: PersonalityProbe, offset: number): boolean => {
    if (offset === 0) return probe.reminderTime > nowHhmm;
    if (offset === 7) return probe.reminderTime <= nowHhmm;
    return true;
  };

  for (const probe of probes) {
    const partner = probe.isomorphicGroup ? groupOffset.get(probe.isomorphicGroup) : undefined;
    let best: { offset: number; cost: number } | null = null;
    for (let offset = 0; offset <= 7; offset++) {
      if (!eligible(probe, offset)) continue;
      const key = offset % 7;
      if ((perWeekdayKey.get(key) ?? 0) >= MIRROR_WEEK_PROBES_PER_DAY) continue;
      const sameDay = perOffset.get(offset) ?? [];
      let cost = offset;
      if (sameDay.some((p) => isMorning(p.reminderTime) === isMorning(probe.reminderTime))) {
        cost += 20;
      }
      if (sameDay.some((p) => p.reminderTime === probe.reminderTime)) cost += 40;
      if (partner !== undefined) {
        const gap = offset - partner;
        if (gap <= 0) cost += 100;
        else if (gap > 2) cost += (gap - 2) * 5;
      }
      if (!best || cost < best.cost) best = { offset, cost };
    }
    if (!best) {
      throw new Error(`Mirror Week has no free day for ${probe.probeId}`);
    }
    const list = perOffset.get(best.offset) ?? [];
    list.push(probe);
    perOffset.set(best.offset, list);
    perWeekdayKey.set(best.offset % 7, (perWeekdayKey.get(best.offset % 7) ?? 0) + 1);
    placedOffset.set(probe.probeId, best.offset);
    if (probe.isomorphicGroup && partner === undefined) {
      groupOffset.set(probe.isomorphicGroup, best.offset);
    }
  }

  return probes.map((probe) => {
    const offset = placedOffset.get(probe.probeId)!;
    const day = dayAt(startMs, offset);
    return {
      probeId: probe.probeId,
      dayOffset: offset,
      scheduledDate: localIsoDate(day.getTime()),
      weekday: ((day.getDay() + 6) % 7) as WeekdayIndex,
    };
  });
}

export function buildMirrorWeekATasks(input: {
  householdId: string;
  childId: string;
  ageBracket: AgeBracket;
  /** Week start (defaults to now); probes are spread over the following days. */
  startMs?: number;
}): TaskDefinition[] {
  const probes = getMirrorWeekAProbes(input.ageBracket);
  const schedule = new Map(
    planMirrorWeekSchedule(probes, input.startMs ?? Date.now()).map((s) => [s.probeId, s])
  );
  return probes.map((probe) => {
    const slot = schedule.get(probe.probeId)!;
    const assessment: TaskAssessmentMeta = {
      probeId: probe.probeId,
      primaryTrait: probe.primaryTrait,
      secondaryTrait: probe.secondaryTrait,
      battery: probe.battery,
      checklist: probe.checklist,
      isomorphicGroup: probe.isomorphicGroup,
    };
    return normalizeTaskDefinition({
      id: probeTaskId(input.childId, probe.probeId),
      householdId: input.householdId,
      category: probe.category,
      title: probe.title,
      basePoints: probe.basePoints,
      cooldownSeconds: 0,
      estimateDurationMinutes: probe.estimateDurationMinutes,
      iconSlug: probe.iconSlug ?? 'star',
      isActive: true,
      reminderTime: probe.reminderTime,
      repeatWeekdays: [slot.weekday],
      scheduledDate: slot.scheduledDate,
      assignedChildIds: [input.childId],
      hasVoiceNote: false,
      assessment,
    });
  });
}
