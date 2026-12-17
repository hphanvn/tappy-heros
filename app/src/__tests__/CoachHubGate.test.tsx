import React from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { CoachTab } from '../ui/coach/CoachTab.js';
import { I18nProvider } from '../i18n/index.js';
import { en } from '../i18n/locales/en.js';
import type { IBillingGate } from '../domain/ports/IBillingGate.js';
import type { ICoachStore } from '../domain/ports/ICoachStore.js';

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

const gate = { hasEntitlement: async () => false } as unknown as IBillingGate;
const store = {
  getProfile: async () => null,
  listPacks: async () => [],
} as unknown as ICoachStore;

function renderCoach(hubReady: boolean) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/coach']}>
      <I18nProvider>
        <Routes>
          <Route
            path="/coach"
            element={
              <CoachTab
                householdId="hh"
                childrenList={[kid]}
                tasks={[]}
                executions={[]}
                billingGate={gate}
                coachStore={store}
                onApplyPackDrafts={() => {}}
                onStartMirrorWeek={() => {}}
                hubReady={hubReady}
              />
            }
          />
          <Route path="/hub" element={<div data-page="hub">hub</div>} />
        </Routes>
      </I18nProvider>
    </MemoryRouter>
  );
}

describe('Coach tab gating (COACH-07)', () => {
  beforeEach(() => installMemoryLocalStorage());

  it('stays on Coach with the hub offline — planning is gated on entitlement only', () => {
    const html = renderCoach(false);
    expect(html).not.toContain('data-page="hub"');
    expect(html).toContain(en.coach.weekFocus);
    expect(html).toContain(en.coach.unlock);
  });

  it('shows a gentle hub-offline note on the send step instead of redirecting', () => {
    const offline = renderCoach(false);
    expect(offline).toContain('Your hub is offline right now');
    const online = renderCoach(true);
    expect(online).not.toContain('Your hub is offline right now');
  });
});
