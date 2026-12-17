/**
 * Child nickname uniqueness — parents should not end up with identical kids
 * on the phone or the hub glass (hub full-replaces whatever the PWA sends).
 */

export function normalizeChildNickname(nickname: string): string {
  return nickname.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isDuplicateChildNickname(
  children: Array<{ id: string; localNickname: string }>,
  nickname: string,
  excludeId?: string
): boolean {
  const needle = normalizeChildNickname(nickname);
  if (!needle) return false;
  return children.some(
    (c) => c.id !== excludeId && normalizeChildNickname(c.localNickname) === needle
  );
}

type NicknameChild = {
  id: string;
  localNickname: string;
  questBandUid?: string;
};

/**
 * Prefer the profile that already has a Quest Band when collapsing duplicates.
 * Stable: when tied, keep the earlier entry (first-created / first in list).
 */
export function preferChildForDuplicateNickname<T extends NicknameChild>(a: T, b: T): T {
  const aBand = Boolean(a.questBandUid?.trim());
  const bBand = Boolean(b.questBandUid?.trim());
  if (aBand !== bBand) return aBand ? a : b;
  return a;
}

/**
 * Collapse case-insensitive duplicate nicknames to one child each.
 * Used before HOUSEHOLD_STATE_SYNC so the hub glass never paints two identical plates
 * from leftover IndexedDB twins created before create-time uniqueness landed.
 */
export function collapseDuplicateChildNicknames<T extends NicknameChild>(children: T[]): T[] {
  const out: T[] = [];
  for (const child of children) {
    const needle = normalizeChildNickname(child.localNickname);
    if (!needle) {
      out.push(child);
      continue;
    }
    const idx = out.findIndex((o) => normalizeChildNickname(o.localNickname) === needle);
    if (idx < 0) {
      out.push(child);
      continue;
    }
    out[idx] = preferChildForDuplicateNickname(out[idx]!, child);
  }
  return out;
}
