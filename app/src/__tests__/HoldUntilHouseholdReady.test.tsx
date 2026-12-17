import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HoldUntilHouseholdReady } from '../ui/components/HoldUntilHouseholdReady.js';

describe('HoldUntilHouseholdReady route gating', () => {
  it('holds gated routes while household data is still hydrating (no home bounce)', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/progress']}>
        <Routes>
          <Route path="/home" element={<div data-page="home">home</div>} />
          <Route
            path="/progress"
            element={
              <HoldUntilHouseholdReady ready={false}>
                <Navigate to="/home" replace />
              </HoldUntilHouseholdReady>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).not.toContain('data-page="home"');
  });

  it('renders the destination page once hydrated when data exists', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/progress']}>
        <Routes>
          <Route path="/home" element={<div data-page="home">home</div>} />
          <Route
            path="/progress"
            element={
              <HoldUntilHouseholdReady ready={true}>
                <div data-page="progress">progress</div>
              </HoldUntilHouseholdReady>
            }
          />
        </Routes>
      </MemoryRouter>
    );
    expect(html).toContain('data-page="progress"');
    expect(html).not.toContain('data-page="home"');
  });
});
