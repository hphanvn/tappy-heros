import React, { useEffect, useState } from 'react';
import { X, Unlink2 } from 'lucide-react';
import { useT } from '../../i18n/index.js';

interface UnpairCodeModalProps {
  isOpen: boolean;
  busy?: boolean;
  error?: string | null;
  onSubmit: (code: string) => void;
  onCancel: () => void;
}

/**
 * In-app sheet for entering the on-glass hub unpair code.
 * Replaces window.prompt so parents can retry / cancel cleanly on mobile PWA.
 */
export const UnpairCodeModal: React.FC<UnpairCodeModalProps> = ({
  isOpen,
  busy = false,
  error = null,
  onSubmit,
  onCancel,
}) => {
  const t = useT();
  const [code, setCode] = useState('');

  useEffect(() => {
    if (isOpen) {
      setCode('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const trimmed = code.trim().replace(/\s+/g, '');
  const canSubmit = /^\d{4}$/.test(trimmed) && !busy;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(trimmed);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-cream-ink/40 backdrop-blur-sm p-4 animate-in fade-in">
      <div className="w-full max-w-sm rounded-squircle bg-cream-card border-b-4 border-cream-border p-6 relative">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="absolute top-4 right-4 text-cream-inkSoft hover:text-cream-ink transition-colors disabled:opacity-50"
          aria-label={t('unpair.cancelAria')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 rounded-2xl bg-cream-butter text-vibrant-sun">
            <Unlink2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-extrabold text-lg text-cream-ink">{t('unpair.title')}</h3>
            <p className="text-xs text-cream-inkSoft">{t('unpair.subtitle')}</p>
          </div>
        </div>

        <p className="text-sm text-cream-inkSoft mb-4">
          {t('unpair.body')}
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="one-time-code"
            maxLength={4}
            value={code}
            disabled={busy}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
            placeholder="••••"
            className="w-full text-center text-3xl font-mono font-bold tracking-[0.4em] rounded-2xl bg-cream-butter border border-cream-border px-4 py-3 text-cream-ink focus:outline-none focus:ring-2 focus:ring-vibrant-mint"
            aria-label={t('unpair.inputAria')}
            autoFocus
          />

          {error && (
            <p className="text-xs font-semibold text-vibrant-coral text-center" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full p-3.5 rounded-2xl bg-vibrant-mint text-white font-extrabold text-sm active:scale-[0.98] transition-transform disabled:opacity-40"
          >
            {busy ? t('unpair.checking') : t('unpair.confirm')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="w-full p-3 rounded-2xl bg-cream-card ring-1 ring-black/10 text-cream-inkSoft font-bold text-xs disabled:opacity-50"
          >
            {t('common.cancel')}
          </button>
        </form>
      </div>
    </div>
  );
};
