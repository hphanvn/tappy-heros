/**
 * Quest title uniqueness helpers — parents should not end up with identical names.
 */

export function normalizeQuestTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isDuplicateQuestTitle(
  titles: Array<{ id: string; title: string }>,
  title: string,
  excludeId?: string
): boolean {
  const needle = normalizeQuestTitle(title);
  if (!needle) return false;
  return titles.some(
    (t) => t.id !== excludeId && normalizeQuestTitle(t.title) === needle
  );
}

/**
 * True when every coach draft title already exists on an active task for this child.
 * Used to disable “Add daily quest to Quests” so the same suggestion is not applied twice.
 */
export function coachDraftsAlreadyOnChild(
  childTasks: Array<{ id: string; title: string }>,
  drafts: Array<{ title: string }>
): boolean {
  if (!drafts.length) return false;
  return drafts.every((d) => isDuplicateQuestTitle(childTasks, d.title));
}

/** Next free title like "Brush teeth", "Brush teeth (2)", … */
export function uniqueQuestTitle(
  desired: string,
  titles: Array<{ id: string; title: string }>,
  excludeId?: string
): string {
  const base = desired.trim().replace(/\s+/g, ' ') || 'New quest';
  if (!isDuplicateQuestTitle(titles, base, excludeId)) return base;

  const stripped = base.replace(/\s+\(\d+\)$/, '');
  let n = 2;
  while (n < 100) {
    const candidate = `${stripped} (${n})`;
    if (!isDuplicateQuestTitle(titles, candidate, excludeId)) return candidate;
    n += 1;
  }
  return `${stripped} (${Date.now() % 10000})`;
}
