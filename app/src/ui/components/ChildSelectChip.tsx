/**
 * Compact kid picker chip — always shows the face photo when parents have one.
 */

import React from 'react';
import type { ChildProfile } from '../../domain/entities/ChildProfile.js';
import { ChildHeroAvatar } from './ChildHeroAvatar.js';

export interface ChildSelectChipProps {
  child: ChildProfile;
  selected?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  /** Accessible name override (defaults to nickname). */
  'aria-label'?: string;
  className?: string;
}

export const ChildSelectChip: React.FC<ChildSelectChipProps> = ({
  child,
  selected = false,
  disabled = false,
  onClick,
  'aria-label': ariaLabel,
  className = '',
}) => {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      aria-label={ariaLabel ?? child.localNickname}
      disabled={disabled}
      onClick={onClick}
      className={`forge-press shrink-0 inline-flex items-center gap-2 pl-1.5 pr-3 py-1.5 rounded-full text-sm font-extrabold transition-colors disabled:opacity-60 ${
        selected
          ? 'bg-cream-mint text-vibrant-mint ring-1 ring-vibrant-mint/40 shadow-forge'
          : 'bg-cream-lavender text-cream-inkSoft ring-1 ring-cream-border'
      } ${className}`}
    >
      <ChildHeroAvatar
        heroSlug={child.activeHeroSlug}
        avatarDataUrl={child.avatarDataUrl}
        stage={1}
        fallbackLetter={child.localNickname.charAt(0)}
        className="w-8 h-8 rounded-full"
        imgClassName="w-full h-full object-contain p-0.5"
      />
      <span className="truncate max-w-[7.5rem]">{child.localNickname}</span>
    </button>
  );
};
