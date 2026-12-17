/**
 * Consistent AI / adventure-art status chip for quest cards and lists.
 */

import React from 'react';
import { AlertCircle, Check, Loader2, Sparkles, X } from 'lucide-react';
import type { TaskEvolutionUiStatus } from '../../../domain/evolution/types.js';
import { useT, type TranslateFn } from '../../../i18n/index.js';

export function evolutionChipLabel(status: TaskEvolutionUiStatus, t: TranslateFn): string | null {
  switch (status) {
    case 'generating':
      return t('ai.chipGenerating');
    case 'awaiting_approval':
      return t('ai.chipPending');
    case 'ready':
      return t('ai.chipReady');
    case 'failed':
      return t('ai.chipFailed');
    case 'rejected':
      return t('ai.chipRejected');
    default:
      return null;
  }
}

function tone(status: TaskEvolutionUiStatus): string {
  switch (status) {
    case 'awaiting_approval':
      return 'bg-vibrant-mint text-white';
    case 'generating':
      return 'bg-cream-sky text-vibrant-sky ring-1 ring-vibrant-sky/30';
    case 'ready':
      return 'bg-cream-mint text-vibrant-mint';
    case 'failed':
      return 'bg-cream-peach text-vibrant-coral';
    case 'rejected':
      return 'bg-cream text-cream-inkSoft';
    default:
      return 'bg-cream text-cream-inkSoft';
  }
}

function Icon({ status }: { status: TaskEvolutionUiStatus }) {
  switch (status) {
    case 'generating':
      return <Loader2 className="w-3 h-3 animate-spin" aria-hidden />;
    case 'awaiting_approval':
      return <Sparkles className="w-3 h-3" aria-hidden />;
    case 'ready':
      return <Check className="w-3 h-3" aria-hidden />;
    case 'failed':
      return <AlertCircle className="w-3 h-3" aria-hidden />;
    case 'rejected':
      return <X className="w-3 h-3" aria-hidden />;
    default:
      return null;
  }
}

export interface AiStatusChipProps {
  status: TaskEvolutionUiStatus;
  className?: string;
}

export const AiStatusChip: React.FC<AiStatusChipProps> = ({ status, className = '' }) => {
  const t = useT();
  const label = evolutionChipLabel(status, t);
  if (!label) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-lg text-xs font-extrabold ${tone(
        status
      )} ${className}`}
      aria-label={label}
    >
      <Icon status={status} />
      {label}
    </span>
  );
};
