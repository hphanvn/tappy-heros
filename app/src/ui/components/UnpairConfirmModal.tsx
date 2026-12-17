import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Unlink2, X } from 'lucide-react';
import { useT } from '../../i18n/index.js';

const HOLD_DURATION_MS = 2000;

interface UnpairConfirmModalProps {
  isOpen: boolean;
  hubId: string;
  hubOnline: boolean;
  isPrimarySeat: boolean;
  hasCoParent: boolean;
  coParentName?: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: (opts: { transferPrimary: boolean }) => void | Promise<void>;
  onCancel: () => void;
}

export const UnpairConfirmModal: React.FC<UnpairConfirmModalProps> = ({
  isOpen,
  hubId,
  hubOnline,
  isPrimarySeat,
  hasCoParent,
  coParentName,
  busy = false,
  error = null,
  onConfirm,
  onCancel,
}) => {
  const t = useT();
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const [transferPrimary, setTransferPrimary] = useState(false);
  const holdStartRef = useRef<number | null>(null);
  const firedRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setProgress(0);
      setHolding(false);
      setTransferPrimary(false);
      holdStartRef.current = null;
      firedRef.current = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      return;
    }
  }, [isOpen]);

  useEffect(() => {
    if (!holding || busy) return;
    let active = true;
    const step = () => {
      if (!active || holdStartRef.current === null) return;
      const elapsed = Date.now() - holdStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / HOLD_DURATION_MS) * 100));
      setProgress(pct);
      if (elapsed >= HOLD_DURATION_MS && !firedRef.current) {
        firedRef.current = true;
        setHolding(false);
        void onConfirm({ transferPrimary: isPrimarySeat && hasCoParent && transferPrimary });
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
    return () => {
      active = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [holding, busy, onConfirm, isPrimarySeat, hasCoParent, transferPrimary]);

  if (!isOpen) return null;

  const startHold = () => {
    if (busy || firedRef.current) return;
    holdStartRef.current = Date.now();
    setHolding(true);
  };

  const cancelHold = () => {
    if (firedRef.current) return;
    holdStartRef.current = null;
    setHolding(false);
    setProgress(0);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-cream-ink/40 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in">
      <div className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-squircle bg-cream-card border-b-4 border-cream-border p-6 relative space-y-4">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="absolute top-4 right-4 text-cream-inkSoft hover:text-cream-ink transition-colors disabled:opacity-50"
          aria-label={t('unpair.cancel')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-red-100 text-vibrant-coral">
            <Unlink2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-extrabold text-lg text-cream-ink">
              {isPrimarySeat ? t('unpair.holdTitle') : t('family.leaveHouseholdTitle')}
            </h3>
            <p className="text-xs text-cream-inkSoft">{hubId}</p>
          </div>
        </div>

        <p className="text-sm text-cream-inkSoft leading-relaxed">
          {isPrimarySeat ? t('unpair.holdBody') : t('family.leaveHouseholdBody')}
        </p>

        {!hubOnline ? (
          <div className="flex items-start gap-2 rounded-2xl bg-cream-butter border border-cream-border p-3 text-xs text-cream-inkSoft">
            <AlertTriangle className="w-4 h-4 text-vibrant-sun shrink-0 mt-0.5" />
            <span>{t('unpair.offlineNote')}</span>
          </div>
        ) : null}

        {isPrimarySeat && hasCoParent ? (
          <label className="flex items-start gap-2.5 rounded-2xl bg-cream-butter/70 border border-cream-border p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={transferPrimary}
              onChange={(e) => setTransferPrimary(e.target.checked)}
              disabled={busy}
              className="mt-0.5 accent-vibrant-mint"
            />
            <span className="text-xs text-cream-ink font-semibold">
              {t('unpair.transferPrimaryOption', {
                name: coParentName || t('family.coparentDefault'),
              })}
            </span>
          </label>
        ) : null}

        {error ? (
          <p className="text-xs font-semibold text-vibrant-coral text-center" role="alert">
            {error}
          </p>
        ) : null}

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            data-testid="unpair-hold-btn"
            disabled={busy}
            onPointerDown={startHold}
            onPointerUp={cancelHold}
            onPointerLeave={cancelHold}
            onPointerCancel={cancelHold}
            onKeyDown={(e) => {
              if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
                e.preventDefault();
                startHold();
              }
            }}
            onKeyUp={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                cancelHold();
              }
            }}
            className="relative overflow-hidden w-full p-3.5 rounded-2xl bg-red-50 border-2 border-vibrant-coral text-vibrant-coral font-extrabold text-sm select-none touch-none disabled:opacity-50"
          >
            <span
              className="absolute inset-y-0 left-0 bg-vibrant-coral/25 transition-none pointer-events-none"
              style={{ width: `${progress}%` }}
            />
            <span className="relative z-10">
              {busy
                ? t('unpair.working')
                : holding
                  ? t('unpair.holdingProgress', { pct: progress })
                  : t('unpair.holdButton')}
            </span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="w-full p-3 rounded-2xl bg-cream-card ring-1 ring-black/10 text-cream-inkSoft font-bold text-xs disabled:opacity-50"
          >
            {t('unpair.cancel')}
          </button>
        </div>
      </div>
    </div>
  );
};
