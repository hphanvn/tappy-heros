import React from 'react';
import { ChevronDown } from 'lucide-react';
import { useT } from '../../i18n/index.js';

interface ExpandableDetailProps {
  /** Short label — e.g. "Why?" / "Details" / "How it works" */
  label?: string;
  children: React.ReactNode;
  className?: string;
  defaultOpen?: boolean;
}

/**
 * iOS-style disclosure for secondary copy.
 * Keep screens sparse: put explanations here, not in the first viewport.
 */
export const ExpandableDetail: React.FC<ExpandableDetailProps> = ({
  label,
  children,
  className = '',
  defaultOpen = false,
}) => {
  const t = useT();
  return (
  <details
    className={`group rounded-2xl bg-cream-lavender/50 open:bg-cream-lavender/70 ${className}`}
    open={defaultOpen || undefined}
  >
    <summary className="forge-press list-none cursor-pointer select-none flex items-center justify-between gap-2 px-3.5 py-3 text-base font-semibold text-vibrant-mint [&::-webkit-details-marker]:hidden">
      <span>{label ?? t('common.details')}</span>
      <ChevronDown
        className="w-4 h-4 shrink-0 text-cream-inkSoft transition-transform duration-200 group-open:rotate-180"
        aria-hidden
      />
    </summary>
    <div className="px-3.5 pb-3.5 text-sm text-cream-inkSoft leading-relaxed space-y-2">
      {children}
    </div>
  </details>
  );
};
