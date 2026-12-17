import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { normalizeTaskDefinition, type TaskDefinition } from '../domain/entities/ChoreTask.js';
import { QuestsPage } from '../ui/components/QuestsPage.js';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const api: Storage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, String(v));
    },
    removeItem: (k) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: api,
    configurable: true,
    writable: true,
  });
}

function makeChild(id: string, name: string, band = '04AABBCCDDEE01'): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh-1',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 1,
    createdAt: 1,
    questBandUid: band,
  });
}

describe('QuestsPage redesign', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  const leo = makeChild('c-leo', 'Leo', '04AABBCCDDEE01');
  const mia = makeChild('c-mia', 'Mia', '04AABBCCDDEE02');

  const tasks: TaskDefinition[] = [
    normalizeTaskDefinition({
      id: 'q-morn',
      householdId: 'hh-1',
      title: 'Brush teeth',
      reminderTime: '07:30',
      basePoints: 40,
      estimateDurationMinutes: 10,
      assignedChildIds: ['c-leo'],
      repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
    }),
    normalizeTaskDefinition({
      id: 'q-aft',
      householdId: 'hh-1',
      title: 'Homework time',
      reminderTime: '16:00',
      basePoints: 60,
      estimateDurationMinutes: 20,
      assignedChildIds: ['c-mia'],
      repeatWeekdays: [0, 1, 2, 3, 4],
      isActive: false,
    }),
    normalizeTaskDefinition({
      id: 'q-eve',
      householdId: 'hh-1',
      title: 'Read a book',
      reminderTime: '19:30',
      basePoints: 50,
      estimateDurationMinutes: 15,
      assignedChildIds: ['c-leo', 'c-mia'],
      repeatWeekdays: [0, 1, 2, 3, 4, 5, 6],
      evolutionByChildId: {
        'c-leo': { status: 'awaiting_approval', updatedAt: 10 },
      },
    }),
  ];

  const renderPage = (overrideTasks: TaskDefinition[] = tasks, kids: ChildProfile[] = [leo, mia]) =>
    renderToStaticMarkup(
      <MemoryRouter initialEntries={['/quests']}>
        <QuestsPage
          tasks={overrideTasks}
          executions={[]}
          childrenList={kids}
          householdId="hh-1"
          onUpsertTask={() => {}}
          onDeleteTask={() => {}}
          onSyncTasksToHub={() => {}}
          onOpenAdventureArt={() => {}}
          parentPointsRemainingForTask={() => 50000}
        />
      </MemoryRouter>
    );

  it('renders quick command bar and persistent quick templates even with existing quests and 2+ kids', () => {
    const html = renderPage();
    expect(html).toContain('Say or type a quest command');
    expect(html).toContain('Brush teeth');
    expect(html).toContain('Pack school bag');
    expect(html).toContain('Practice instrument');
  });

  it('renders kid filter pills for multi-kid households', () => {
    const html = renderPage();
    expect(html).toContain('role="tablist"');
    expect(html).toContain('All');
    expect(html).toContain('Leo');
    expect(html).toContain('Mia');
  });

  it('groups quests into Morning, Afternoon, and Evening sections', () => {
    const html = renderPage();
    expect(html).toContain('Morning');
    expect(html).toContain('Afternoon');
    expect(html).toContain('Evening');
    expect(html).toContain('7:30 AM');
    expect(html).toContain('4:00 PM');
    expect(html).toContain('7:30 PM');
  });

  it('shows Paused badge for inactive tasks and Review look button for awaiting adventure art', () => {
    const html = renderPage();
    expect(html).toContain('Paused');
    expect(html).toContain('data-testid="review-look-btn"');
    expect(html).toContain('Review look');
  });

  it('renders single-kid list cleanly without kid filter bar', () => {
    const html = renderPage([tasks[0]!], [leo]);
    expect(html).not.toContain('role="tablist"');
    expect(html).toContain('Morning');
    expect(html).toContain('Brush teeth');
  });
});
