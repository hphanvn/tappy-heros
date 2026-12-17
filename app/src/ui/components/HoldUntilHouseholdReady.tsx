import type { ReactNode } from 'react';
import { useT } from '../../i18n/index.js';

/**
 * Hold gated routes until IndexedDB household hydrate finishes.
 * Without this, reload on /progress|/quests|/children/… sees empty lists for one
 * paint and `<Navigate to="/home">` kicks the parent off the page they refreshed.
 */
export function HoldUntilHouseholdReady({
  ready,
  children,
}: {
  ready: boolean;
  children: ReactNode;
}) {
  const t = useT();
  if (!ready) {
    return (
      <div
        className="flex items-center justify-center py-20"
        aria-busy="true"
        aria-label={t('common.loading')}
      >
        <div
          className="w-8 h-8 rounded-full border-2 border-vibrant-mint/25 border-t-vibrant-mint animate-spin"
          aria-hidden
        />
      </div>
    );
  }
  return <>{children}</>;
}
