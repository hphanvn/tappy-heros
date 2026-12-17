import React from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { PremiumHubGate } from '../ui/components/PremiumHubGate.js';

type GateProps = Omit<React.ComponentProps<typeof PremiumHubGate>, 'children'>;

function renderGate(props: GateProps) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <PremiumHubGate {...props}>
        <div>premium content</div>
      </PremiumHubGate>
    </MemoryRouter>
  );
}

describe('PremiumHubGate', () => {
  it('renders children when hub is ready', () => {
    const html = renderGate({
      hubReadyForPremium: true,
      isHubPaired: true,
      hubPresence: 'online',
      label: 'Hero Coach',
    });
    expect(html).toContain('premium content');
  });

  it('shows reconnecting UI while presence is connecting', () => {
    const html = renderGate({
      hubReadyForPremium: false,
      isHubPaired: true,
      hubPresence: 'connecting',
      label: 'Hero Coach',
    });
    expect(html).toContain('Reconnecting to your hub');
    expect(html).toContain('Hero Coach');
    expect(html).not.toContain('premium content');
  });

  it('redirects to /hub when unpaired or offline', () => {
    const offline = renderGate({
      hubReadyForPremium: false,
      isHubPaired: true,
      hubPresence: 'offline',
      label: 'Rewards',
    });
    // Navigate renders nothing useful in static markup; just ensure content is gated.
    expect(offline).not.toContain('premium content');
    expect(offline).not.toContain('Reconnecting');

    const unpaired = renderGate({
      hubReadyForPremium: false,
      isHubPaired: false,
      hubPresence: 'online',
      label: 'Rewards',
    });
    expect(unpaired).not.toContain('premium content');
  });
});
