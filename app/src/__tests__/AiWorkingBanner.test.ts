import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AiWorkingBanner } from '../ui/components/ai/AiWorkingBanner.js';
import { AiStatusChip } from '../ui/components/ai/AiStatusChip.js';

describe('AiWorkingBanner', () => {
  it('renders parent-visible AI working label and live region', () => {
    const html = renderToStaticMarkup(
      createElement(AiWorkingBanner, {
        title: "Building this week's quests",
        detail: 'Hang tight',
      })
    );
    expect(html).toContain('AI working');
    expect(html).toMatch(/Building this week(&#x27;|')s quests/);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-ai-live="0"');
  });

  it('compact variant still announces generating', () => {
    const html = renderToStaticMarkup(
      createElement(AiWorkingBanner, {
        variant: 'compact',
        title: 'AI creating look',
      })
    );
    expect(html).toContain('AI creating look');
    expect(html).toContain('aria-live="polite"');
  });
});

describe('AiStatusChip', () => {
  it('shows spinner label for generating', () => {
    const html = renderToStaticMarkup(createElement(AiStatusChip, { status: 'generating' }));
    expect(html).toContain('AI creating look');
  });
});
