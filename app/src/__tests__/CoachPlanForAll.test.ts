import { describe, expect, it } from 'vitest';
import { partitionKidsByFocusTopic } from '../ui/coach/CoachTab.js';
import { en } from '../i18n/locales/en.js';
import { vi } from '../i18n/locales/vi.js';

describe('Plan for all kids requires a focus topic like single-kid planning (COACH-10)', () => {
  const kids = [
    { id: 'a', localNickname: 'An' },
    { id: 'b', localNickname: 'Bao' },
    { id: 'c', localNickname: 'Chi' },
  ];

  it('skips kids without a topic and keeps the rest in order', () => {
    const topics: Record<string, string> = { a: 'Kindness', b: '   ', c: 'Reading' };
    const { ready, skipped } = partitionKidsByFocusTopic(kids, (id) => topics[id] ?? '');
    expect(ready.map((k) => k.id)).toEqual(['a', 'c']);
    expect(skipped.map((k) => k.id)).toEqual(['b']);
  });

  it('all skipped when nobody has a topic', () => {
    const { ready, skipped } = partitionKidsByFocusTopic(kids, () => '');
    expect(ready).toHaveLength(0);
    expect(skipped).toHaveLength(3);
  });

  it('skipped message names the kids in en and vi', () => {
    expect(en.coach.skippedNoTopic).toContain('{names}');
    expect(vi.coach.skippedNoTopic).toContain('{names}');
    expect(vi.coach.skippedNoTopic).not.toBe(en.coach.skippedNoTopic);
  });
});
