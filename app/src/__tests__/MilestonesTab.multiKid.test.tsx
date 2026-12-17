/**
 * Rewards tab multi-kid coverage (max 4) — roster chips, deep link, empty state.
 */

import React from 'react';
import { describe, expect, it, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChildProfile, MAX_HOUSEHOLD_CHILDREN } from '../domain/entities/ChildProfile.js';
import { MilestonesTab } from '../ui/components/MilestonesTab.js';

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

function kid(id: string, name: string): ChildProfile {
  return new ChildProfile({
    id,
    householdId: 'hh-1',
    localNickname: name,
    ageBracket: 'PRIMARY_6_8',
    activeHeroSlug: 'dragon',
    activeCostumeId: 0,
    currentCycleIndex: 1,
    createdAt: 1,
  });
}

function renderRewards(
  childrenList: ChildProfile[],
  opts: {
    path?: string;
    preferredChildId?: string | null;
    pointsByChildId?: Record<string, number>;
  } = {}
) {
  const path = opts.path ?? '/rewards';
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/rewards"
          element={
            <MilestonesTab
              childrenList={childrenList}
              preferredChildId={opts.preferredChildId ?? null}
              pointsByChildId={opts.pointsByChildId}
            />
          }
        />
        <Route path="/children" element={<div data-page="children">kids</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('MilestonesTab multi-kid', () => {
  beforeEach(() => {
    installMemoryLocalStorage();
  });

  it('shows empty add-child state when roster is empty', () => {
    const html = renderRewards([]);
    expect(html).toContain('Add a child first');
    expect(html).toContain('Add child');
    expect(html).not.toContain('Cycle progress');
  });

  it('renders one kid without a choose-child chip row', () => {
    const html = renderRewards([kid('leo', 'Leo')], {
      pointsByChildId: { leo: 12500 },
    });
    expect(html).toContain('curvy road for Leo');
    expect(html).toContain('12,500');
    expect(html).not.toContain('aria-label="Choose child"');
    // Trail traveler is a circular kid face (buddy art), not the old stick runner.
    expect(html).toContain('reward-kid-face');
    expect(html).toMatch(/clipPath|clip-path/i);
  });

  it('uses the uploaded face photo on the trail when present', () => {
    const withFace = new ChildProfile({
      id: 'mia',
      householdId: 'hh-1',
      localNickname: 'Mia',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: 1,
      avatarDataUrl: 'data:image/png;base64,facephoto',
    });
    const html = renderRewards([withFace], { pointsByChildId: { mia: 0 } });
    expect(html).toContain('data:image/png;base64,facephoto');
    expect(html).toContain('reward-kid-face');
  });

  it('shows choose-child chips for 2–4 kids and prefers URL ?child=', () => {
    const kids = [
      kid('leo', 'Leo'),
      kid('mia', 'Mia'),
      kid('sam', 'Sam'),
      kid('ava', 'Ava'),
    ];
    const html = renderRewards(kids, {
      path: '/rewards?child=mia',
      preferredChildId: 'leo',
      pointsByChildId: { leo: 1000, mia: 42000, sam: 0, ava: 0 },
    });

    expect(html).toContain('aria-label="Choose child"');
    expect(html).toContain('curvy road for Mia');
    expect(html).toContain('42,000');
    expect(html).not.toContain('curvy road for Leo');
    // Chip labels for every roster kid
    for (const name of ['Leo', 'Mia', 'Sam', 'Ava']) {
      expect(html).toContain(name);
    }
  });

  it('falls back to preferredChildId when URL has no child', () => {
    const html = renderRewards([kid('leo', 'Leo'), kid('mia', 'Mia')], {
      preferredChildId: 'mia',
      pointsByChildId: { leo: 0, mia: 8000 },
    });
    expect(html).toContain('curvy road for Mia');
    expect(html).toContain('8,000');
  });

  it(`hard-caps the chip roster at ${MAX_HOUSEHOLD_CHILDREN} kids`, () => {
    const five = [1, 2, 3, 4, 5].map((n) => kid(`c${n}`, `Kid${n}`));
    const html = renderRewards(five, {
      preferredChildId: 'c1',
      pointsByChildId: Object.fromEntries(five.map((c) => [c.id, 0])),
    });
    expect(html).toContain('Kid1');
    expect(html).toContain('Kid4');
    expect(html).not.toContain('Kid5');
    expect(html).toContain('aria-label="Choose child"');
  });
});
