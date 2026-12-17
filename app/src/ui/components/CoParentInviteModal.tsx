import React, { useEffect, useState } from 'react';
import { Check, Copy, QrCode, RefreshCw, Users, X } from 'lucide-react';
import { useT } from '../../i18n/index.js';

interface CoParentInviteModalProps {
  isOpen: boolean;
  onClose: () => void;
  hubId: string;
  householdGen: number;
  pairEpoch?: string;
  inviteNonce: string;
  expiresAt: number | null;
  busy?: boolean;
  error?: string | null;
  onRefreshInvite?: () => void | Promise<void>;
  onShowHubQr?: () => void | Promise<void>;
}

export const CoParentInviteModal: React.FC<CoParentInviteModalProps> = ({
  isOpen,
  onClose,
  hubId,
  householdGen,
  pairEpoch = '',
  inviteNonce,
  expiresAt,
  busy = false,
  error = null,
  onRefreshInvite,
  onShowHubQr,
}) => {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const [hubQrSent, setHubQrSent] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      setHubQrSent(false);
      return;
    }
    setNowMs(Date.now());
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isOpen]);

  if (!isOpen) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://app.kiddoji.com';
  const inviteUrl = inviteNonce
    ? `${origin}/setup?hub_id=${encodeURIComponent(hubId)}&nonce=${encodeURIComponent(inviteNonce)}&mode=coparent&hh_gen=${householdGen}${pairEpoch ? `#h=${encodeURIComponent(hubId)}&e=${encodeURIComponent(pairEpoch)}&i=${encodeURIComponent(inviteNonce)}` : ''}`
    : '';

  const remMs = expiresAt ? Math.max(0, expiresAt - nowMs) : 0;
  const mins = Math.floor(remMs / 60_000);
  const secs = Math.floor((remMs % 60_000) / 1000);
  const expired = Boolean(expiresAt && remMs <= 0);

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard?.writeText(inviteUrl);
    } catch {
      /* fallback in headless contexts */
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleHubQr = async () => {
    if (!onShowHubQr) return;
    await onShowHubQr();
    setHubQrSent(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-md p-4 animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={t('coparent.title')}
    >
      <div className="w-full max-w-md rounded-3xl bg-cream-card ring-1 ring-black/5 shadow-xl overflow-hidden flex flex-col">
        <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-cream-mint text-vibrant-mint flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" aria-hidden />
            </div>
            <div className="min-w-0">
              <h2 className="ui-headline truncate">{t('coparent.title')}</h2>
              <p className="ui-footnote mt-0.5 truncate">{t('coparent.subtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-cream-inkSoft hover:text-cream-ink hover:bg-cream transition-colors shrink-0"
            aria-label={t('common.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-4">
          {error ? (
            <p className="text-xs font-semibold text-vibrant-coral bg-cream-peach/60 rounded-2xl p-3">
              {error}
            </p>
          ) : null}

          <div className="rounded-2xl bg-cream p-3.5 ring-1 ring-black/5 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-cream-inkSoft">
              {t('coparent.codeLabel')}
            </p>
            <div className="flex items-center justify-between gap-2 font-mono text-sm">
              <span className="text-cream-ink font-semibold" data-testid="coparent-invite-hub-id">
                {hubId}
              </span>
              <span
                className="px-2.5 py-1 rounded-xl bg-cream-mint text-vibrant-mint font-extrabold tracking-widest"
                data-testid="coparent-invite-nonce"
              >
                {inviteNonce || '------'}
              </span>
            </div>
            <p className={`text-xs font-medium ${expired ? 'text-vibrant-coral' : 'text-cream-inkSoft'}`}>
              {expired ? t('coparent.expired') : t('coparent.expiresIn', { mins, secs })}
            </p>
          </div>

          {inviteUrl ? (
            <div className="rounded-2xl bg-cream p-3.5 ring-1 ring-black/5 space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-cream-inkSoft">
                {t('coparent.linkLabel')}
              </p>
              <input
                type="text"
                readOnly
                value={inviteUrl}
                data-testid="coparent-invite-url"
                onFocus={(e) => e.currentTarget.select()}
                className="w-full px-3 py-2 text-xs font-mono bg-cream-card rounded-xl border border-cream-border text-cream-ink"
              />
              <button
                type="button"
                data-testid="copy-coparent-link"
                onClick={handleCopy}
                className="forge-press w-full py-2.5 rounded-xl bg-vibrant-mint text-white font-bold text-xs flex items-center justify-center gap-1.5"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? t('coparent.copied') : t('coparent.copyLink')}</span>
              </button>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            {onShowHubQr ? (
              <button
                type="button"
                data-testid="show-coparent-hub-qr"
                disabled={busy || !inviteNonce}
                onClick={handleHubQr}
                className="forge-press w-full py-2.5 rounded-xl bg-cream-sky text-vibrant-sky font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <QrCode className="w-4 h-4" aria-hidden />
                <span>{t('coparent.showHubQr')}</span>
              </button>
            ) : null}
            {hubQrSent ? (
              <p className="text-xs text-vibrant-mint font-semibold text-center">
                {t('coparent.hubQrSent')}
              </p>
            ) : null}

            {onRefreshInvite ? (
              <button
                type="button"
                disabled={busy}
                onClick={onRefreshInvite}
                className="w-full py-2 rounded-xl text-xs font-semibold text-cream-inkSoft hover:text-cream-ink flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                <span>{t('coparent.refresh')}</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
