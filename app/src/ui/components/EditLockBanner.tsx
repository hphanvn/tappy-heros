import React from 'react';
import { Lock, ShieldAlert, Unlock, WifiOff } from 'lucide-react';
import type { EditLockStatus } from '../hooks/useEditLock.js';
import { useT } from '../../i18n/index.js';

interface EditLockBannerProps {
  sessionActive: boolean;
  status: EditLockStatus;
  holderDisplayName: string | null;
  onTakeover: () => void;
  onRelease: () => void;
  busy?: boolean;
}

export const EditLockBanner: React.FC<EditLockBannerProps> = ({
  sessionActive,
  status,
  holderDisplayName,
  onTakeover,
  onRelease,
  busy = false,
}) => {
  const t = useT();
  if (!sessionActive || status === 'free') return null;

  if (status === 'offline') {
    return (
      <div
        data-testid="edit-lock-offline"
        className="mx-auto max-w-2xl px-4 pt-2"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-cream-peach/80 border border-vibrant-coral/30 px-3.5 py-2 text-xs text-cream-ink shadow-forge">
          <div className="flex items-center gap-2 min-w-0">
            <WifiOff className="w-4 h-4 text-vibrant-coral shrink-0" aria-hidden />
            <span className="font-semibold truncate">{t('editLock.offlineReadOnly')}</span>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'peer') {
    const name = holderDisplayName || t('family.coparentFallback');
    return (
      <div
        data-testid="edit-lock-peer"
        className="mx-auto max-w-2xl px-4 pt-2"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-cream-butter border border-vibrant-sun/40 px-3.5 py-2 text-xs text-cream-ink shadow-forge">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert className="w-4 h-4 text-vibrant-sun shrink-0" aria-hidden />
            <span className="font-bold truncate">
              {t('editLock.peerEditing', { name })}
            </span>
          </div>
          <button
            type="button"
            data-testid="edit-lock-takeover"
            disabled={busy}
            onClick={onTakeover}
            className="forge-press shrink-0 px-3 py-1.5 rounded-xl bg-vibrant-sun text-white font-bold text-xs disabled:opacity-50"
          >
            {t('editLock.takeOver')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="edit-lock-self"
      className="mx-auto max-w-2xl px-4 pt-2"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-cream-mint/80 border border-vibrant-mint/35 px-3.5 py-1.5 text-xs text-cream-ink shadow-forge">
        <div className="flex items-center gap-2 min-w-0">
          <Lock className="w-3.5 h-3.5 text-vibrant-mint shrink-0" aria-hidden />
          <span className="font-semibold truncate">{t('editLock.selfEditing')}</span>
        </div>
        <button
          type="button"
          data-testid="edit-lock-release"
          disabled={busy}
          onClick={onRelease}
          className="forge-press inline-flex items-center gap-1 shrink-0 px-2.5 py-1 rounded-xl bg-cream-card text-vibrant-mint font-bold text-[11px] ring-1 ring-vibrant-mint/30 disabled:opacity-50"
        >
          <Unlock className="w-3 h-3" aria-hidden />
          {t('editLock.done')}
        </button>
      </div>
    </div>
  );
};
