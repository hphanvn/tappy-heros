import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { buildMirrorWeekATasks } from '../domain/coach/probeToTask.js';
import { canStartMirrorWeek, mirrorWeekProgress } from '../domain/coach/mirrorWeek.js';
import {
  localDayStartMs,
  type TaskDefinition,
  type TaskExecution,
} from '../domain/entities/ChoreTask.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { CoachTab, MirrorWeekCard } from '../ui/coach/CoachTab.js';
import { I18nProvider } from '../i18n/index.js';
import { en } from '../i18n/locales/en.js';
import { vi } from '../i18n/locales/vi.js';
import type { IBillingGate } from '../domain/ports/IBillingGate.js';
import type { ICoachStore } from '../domain/ports/ICoachStore.js';

const START = new Date(2026, 9, 14, 6, 0).getTime();
const HOUR = 3600_000;
const DAY = 24 * HOUR;

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, String(v)),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    },
    configurable: true,
    writable: true,
  });
}

function weekTasks(childId = 'kid'): TaskDefinition[] {
  return buildMirrorWeekATasks({
    householdId: 'hh',
    childId,
    ageBracket: 'PRIMARY_6_8',
    startMs: START,
  });
}

function approvedOn(task: TaskDefinition, status: TaskExecution['status'] = 'APPROVED'): TaskExecution {
  return {
    executionId: `e-${task.id}`,
    taskId: task.id,
    childId: 'kid',
    status,
    pointsAwarded: task.basePoints,
    completedAt: localDayStartMs(task.scheduledDate!) + 18 * HOUR,
    idempotencyKey: `k-${task.id}`,
  };
}

describe('Hero Mirror Week progress (COACH-01)', () => {
  it('no Mirror Week yet → no progress and can start', () => {
    expect(mirrorWeekProgress('kid', [], [], START)).toBeNull();
    expect(canStartMirrorWeek('kid', [], [], START)).toBe(true);
  });

  it('tracks done / review / upcoming probes through the week', () => {
    const tasks = weekTasks();
    const sorted = [...tasks].sort(
      (a, b) => a.scheduledDate!.localeCompare(b.scheduledDate!) || a.reminderTime.localeCompare(b.reminderTime)
    );
    const executions = [approvedOn(sorted[0]!), approvedOn(sorted[1]!), approvedOn(sorted[2]!, 'PENDING_APPROVAL')];
    const now = localDayStartMs(sorted[2]!.scheduledDate!) + 20 * HOUR;
    const p = mirrorWeekProgress('kid', tasks, executions, now)!;
    expect(p.total).toBe(14);
    expect(p.doneCount).toBe(2);
    expect(p.reviewCount).toBe(1);
    expect(p.active).toBe(true);
    expect(p.probes.filter((x) => x.status === 'upcoming').length).toBeGreaterThan(0);
    expect(canStartMirrorWeek('kid', tasks, executions, now)).toBe(false);
  });

  it('a finished week no longer blocks a new one; other kids are independent', () => {
    const tasks = weekTasks();
    const executions = tasks.map((t) => approvedOn(t));
    const after = START + 10 * DAY;
    const p = mirrorWeekProgress('kid', tasks, executions, after)!;
    expect(p.doneCount).toBe(14);
    expect(p.active).toBe(false);
    expect(canStartMirrorWeek('kid', tasks, executions, after)).toBe(true);
    expect(canStartMirrorWeek('sib', tasks, executions, START)).toBe(true);
  });

  it('missed probes count as missed after the grace day', () => {
    const tasks = weekTasks();
    const p = mirrorWeekProgress('kid', tasks, [], START + 12 * DAY)!;
    expect(p.missedCount).toBe(14);
    expect(p.active).toBe(false);
  });
});

describe('MirrorWeekCard / CoachTab (COACH-01)', () => {
  beforeEach(() => installMemoryLocalStorage());

  const render = (node: React.ReactNode) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <I18nProvider>{node}</I18nProvider>
      </MemoryRouter>
    );

  it('offers Start Hero Mirror Week when none is running', () => {
    const html = render(
      <MirrorWeekCard
        childName="Leo"
        progress={null}
        entitled
        hubReady
        busy={false}
        starting={false}
        onStart={() => {}}
      />
    );
    expect(html).toContain(en.coach.mirror.title);
    expect(html).toContain(en.coach.mirror.start);
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""/);
  });

  it('shows progress and hides the start button while a week runs', () => {
    const tasks = weekTasks();
    const executions = [approvedOn(tasks[0]!)];
    const progress = mirrorWeekProgress('kid', tasks, executions, START + HOUR)!;
    const html = render(
      <MirrorWeekCard
        childName="Leo"
        progress={progress}
        entitled
        hubReady
        busy={false}
        starting={false}
        onStart={() => {}}
      />
    );
    expect(html).toContain('data-mirror-week="active"');
    expect(html).toContain('1 of 14 trials done');
    expect(html).toContain('data-probe-status="done"');
    expect(html).not.toContain(en.coach.mirror.start);
  });

  it('gently explains hub-offline instead of starting', () => {
    const html = render(
      <MirrorWeekCard
        childName="Leo"
        progress={null}
        entitled
        hubReady={false}
        busy={false}
        starting={false}
        onStart={() => {}}
      />
    );
    expect(html).toContain('Your hub is offline right now');
    expect(html).toMatch(/<button[^>]*\sdisabled=""/);
  });

  it('every Mirror Week string is localised in vi', () => {
    for (const key of Object.keys(en.coach.mirror) as Array<keyof typeof en.coach.mirror>) {
      expect(vi.coach.mirror[key]).toBeTruthy();
      if (key !== 'dates') expect(vi.coach.mirror[key]).not.toBe(en.coach.mirror[key]);
    }
    expect(vi.coach.hubOfflineSend).not.toBe(en.coach.hubOfflineSend);
  });

  it('Coach tab renders the Mirror Week card for the selected child', () => {
    const kid = new ChildProfile({
      id: 'kid',
      householdId: 'hh',
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: 1,
    });
    const gate = { hasEntitlement: async () => true, getStatus: async () => ({ sku: 'AI_HERO_COACH', active: true, source: 'DEV' }) } as unknown as IBillingGate;
    const store = {
      getProfile: async () => null,
      listPacks: async () => [],
    } as unknown as ICoachStore;
    const html = render(
      <CoachTab
        householdId="hh"
        childrenList={[kid]}
        tasks={[]}
        executions={[]}
        billingGate={gate}
        coachStore={store}
        onStartMirrorWeek={() => {}}
      />
    );
    expect(html).toContain('coach-mirror-heading');
    expect(html).toContain(en.coach.mirror.start);
  });
});
