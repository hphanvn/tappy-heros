import React, { useState } from 'react';
import { Check, Copy, KeyRound, X } from 'lucide-react';
import { formatRecoveryCode } from '../../domain/entities/PairingCrypto.js';
import { useT } from '../../i18n/index.js';

interface RecoveryCodeModalProps {
  isOpen: boolean;
  mode: 'view' | 'enter';
  recoveryCode?: string;
  hasExistingCode?: boolean;
  busy?: boolean;
  error?: string | null;
  onGenerate?: () => void | Promise<void>;
  onSubmitCode?: (code: string) => void | Promise<void>;
  onClose: () => void;
}

export const RecoveryCodeModal: React.FC<RecoveryCodeModalProps> = ({
  isOpen,
  mode,
  recoveryCode = '',
  hasExistingCode = false,
  busy = false,
  error = null,
  onGenerate,
  onSubmitCode,
  onClose,
}) => {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [inputCode, setInputCode] = useState('');

  if (!isOpen) return null;

  const handleCopy = async () => {
    if (!recoveryCode) return;
    try {
      await navigator.clipboard.writeText(recoveryCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center bg-cream-ink/40 backdrop-blur-sm p-4 animate-in fade-in">
      <div className="w-full max-w-sm rounded-squircle bg-cream-card border-b-4 border-cream-border p-6 relative space-y-4">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="absolute top-4 right-4 text-cream-inkSoft hover:text-cream-ink transition-colors disabled:opacity-50"
          aria-label={t('common.close')}
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-2xl bg-cream-butter text-vibrant-sun">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-extrabold text-base text-cream-ink">
              {mode === 'view' ? t('recovery.title') : t('recovery.enterTitle')}
            </h3>
            <p className="text-xs text-cream-inkSoft">
              {mode === 'view' ? t('recovery.subtitle') : t('recovery.enterSubtitle')}
            </p>
          </div>
        </div>

        {mode === 'view' ? (
          <div className="space-y-3">
            <p className="text-xs text-cream-inkSoft leading-relaxed">
              {t('recovery.description')}
            </p>
            {recoveryCode ? (
              <div className="rounded-2xl bg-cream-butter border border-cream-border p-4 text-center space-y-2">
                <div
                  data-testid="recovery-code-value"
                  className="font-mono text-lg font-extrabold tracking-wider text-cream-ink"
                >
                  {recoveryCode}
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-cream-card px-3 py-1.5 text-xs font-bold text-cream-ink ring-1 ring-black/10"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-vibrant-mint" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? t('common.copied') : t('common.copy')}</span>
                </button>
              </div>
            ) : (
              <p className="text-xs font-medium text-cream-inkSoft">
                {hasExistingCode ? t('recovery.alreadyArmedRotateHint') : t('recovery.notArmedHint')}
              </p>
            )}
            {onGenerate ? (
              <button
                type="button"
                data-testid="generate-recovery-code-btn"
                disabled={busy}
                onClick={() => void onGenerate()}
                className="w-full p-3.5 rounded-2xl bg-vibrant-mint text-white font-extrabold text-sm disabled:opacity-40"
              >
                {busy
                  ? t('common.working')
                  : recoveryCode || hasExistingCode
                    ? t('recovery.rotateBtn')
                    : t('recovery.generateBtn')}
              </button>
            ) : null}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!inputCode.trim() || !onSubmitCode) return;
              void onSubmitCode(formatRecoveryCode(inputCode));
            }}
            className="space-y-3"
          >
            <input
              type="text"
              data-testid="recovery-code-input"
              value={inputCode}
              onChange={(e) => setInputCode(e.target.value)}
              placeholder="KDJ-XXXX-XXXX-XXXX"
              className="w-full rounded-2xl bg-cream-butter border border-cream-border px-4 py-3 text-center font-mono text-sm font-bold uppercase tracking-wider text-cream-ink focus:outline-none focus:ring-2 focus:ring-vibrant-mint"
            />
            {error ? (
              <p className="text-xs font-semibold text-vibrant-coral text-center" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={busy || !inputCode.trim()}
              className="w-full p-3.5 rounded-2xl bg-vibrant-mint text-white font-extrabold text-sm disabled:opacity-40"
            >
              {busy ? t('common.working') : t('recovery.restoreBtn')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
