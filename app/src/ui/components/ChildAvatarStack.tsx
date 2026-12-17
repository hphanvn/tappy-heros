/**
 * Compact overlapping faces — selected kid leads, tap to switch (max 4).
 */

import React, { useMemo } from 'react';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { MAX_HOUSEHOLD_CHILDREN } from '../../domain/entities/ChildProfile.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';
import { useT } from '../../i18n/index.js';

export interface ChildAvatarStackProps {
  childrenList: ChildProfile[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Soft cap — household MVP is 4. */
  maxKids?: number;
}

export const ChildAvatarStack: React.FC<ChildAvatarStackProps> = ({
  childrenList,
  selectedId,
  onSelect,
  maxKids = MAX_HOUSEHOLD_CHILDREN,
}) => {
  const t = useT();
  const capped = useMemo(
    () => childrenList.slice(0, Math.max(1, maxKids)),
    [childrenList, maxKids]
  );
  const ordered = useMemo(() => {
    const selected = capped.filter((c) => c.id === selectedId);
    const rest = capped.filter((c) => c.id !== selectedId);
    return [...selected, ...rest];
  }, [capped, selectedId]);

  if (ordered.length === 0) return null;

  return (
    <div
      className="flex items-center shrink-0 pl-0.5"
      role="tablist"
      aria-label={t('common.chooseChild')}
    >
      {ordered.map((c, i) => {
        const selected = c.id === selectedId;
        return (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={c.localNickname}
            title={c.localNickname}
            onClick={() => onSelect(c.id)}
            className={`forge-press relative rounded-full transition-[transform,box-shadow] duration-200 ease-soft ${
              i > 0 ? '-ml-2.5' : ''
            } ${selected ? 'z-20 scale-110' : 'hover:z-30 hover:scale-105'}`}
            style={{ zIndex: selected ? ordered.length + 1 : ordered.length - i }}
          >
            <ChildHeroAvatar
              heroSlug={c.activeHeroSlug}
              avatarDataUrl={c.avatarDataUrl}
              stage={1}
              fallbackLetter={c.localNickname.charAt(0)}
              className={`w-7 h-7 rounded-full shadow-forge text-xs ${
                selected
                  ? 'ring-2 ring-vibrant-mint ring-offset-1 ring-offset-[var(--cream-card)]'
                  : 'ring-2 ring-[var(--cream-card)]'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
};
