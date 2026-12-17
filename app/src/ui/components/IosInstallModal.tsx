import React from 'react';
import { Share, PlusSquare, X, Bell, Zap, WifiOff } from 'lucide-react';
import { rich, useT } from '../../i18n/index.js';

interface IosInstallModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Always renders the night install aesthetic — day theme remaps mythic-* to light
 * surfaces, which made white title text unreadable. Keep this sheet OLED-dark.
 */
export const IosInstallModal: React.FC<IosInstallModalProps> = ({ isOpen, onClose }) => {
  const t = useT();
  if (!isOpen) return null;

  // Above InstallRequiredGate (z-60) — otherwise “Add to Home Screen” looked dead.
  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-in fade-in">
      <div
        className="w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-5 relative border"
        style={{
          background: 'linear-gradient(165deg, #1A2230 0%, #121821 55%, #0B0F17 100%)',
          borderColor: 'rgba(42, 53, 72, 0.95)',
          color: '#F4F7FB',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 rounded-full p-1.5 text-[#A8B4C8] hover:text-white hover:bg-white/5"
          aria-label={t('install.closeGuideAria')}
        >
          <X className="w-5 h-5" />
        </button>

        <div>
          <span
            className="text-xs font-bold px-2 py-0.5 rounded-full uppercase tracking-wider"
            style={{
              background: 'rgba(96, 165, 250, 0.18)',
              color: '#93C5FD',
              border: '1px solid rgba(96, 165, 250, 0.35)',
            }}
          >
            {t('install.iosGuideBadge')}
          </span>
          <h3 className="text-lg font-bold mt-2 tracking-tight" style={{ color: '#F4F7FB' }}>
            {t('install.iosGuideTitle')}
          </h3>
          <p className="text-xs mt-1.5 leading-relaxed" style={{ color: '#A8B4C8' }}>
            {t('install.iosGuideSub')}
          </p>
        </div>

        <div
          className="space-y-3 p-4 rounded-2xl border"
          style={{ background: 'rgba(22, 29, 42, 0.92)', borderColor: '#2A3548' }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
              style={{ background: 'rgba(96, 165, 250, 0.2)', color: '#60A5FA' }}
            >
              <Share className="w-4 h-4" />
            </div>
            <div className="text-xs">
              <strong className="block font-semibold" style={{ color: '#F4F7FB' }}>
                {t('install.iosStep1Title')}
              </strong>
              <p className="mt-0.5 leading-relaxed" style={{ color: '#A8B4C8' }}>
                {t('install.iosStep1Body')}
              </p>
            </div>
          </div>

          <div className="border-t pt-3 flex items-start gap-3" style={{ borderColor: '#2A3548' }}>
            <div
              className="w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 mt-0.5"
              style={{ background: 'rgba(251, 191, 36, 0.18)', color: '#FBBF24' }}
            >
              <PlusSquare className="w-4 h-4" />
            </div>
            <div className="text-xs">
              <strong className="block font-semibold" style={{ color: '#F4F7FB' }}>
                {t('install.iosStep2Title')}
              </strong>
              <p className="mt-0.5 leading-relaxed" style={{ color: '#A8B4C8' }}>
                {rich(t('install.iosStep2Body'), {
                  addToHome: <strong style={{ color: '#F4F7FB' }}>{t('install.addToHomeScreen')}</strong>,
                  add: <strong style={{ color: '#F4F7FB' }}>{t('install.addButton')}</strong>,
                })}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-2.5 text-xs" style={{ color: '#B4C0D4' }}>
          <div className="flex items-center gap-2.5">
            <Zap className="w-3.5 h-3.5 shrink-0" style={{ color: '#FBBF24' }} />
            <span>{t('install.perkLaunch')}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <Bell className="w-3.5 h-3.5 shrink-0" style={{ color: '#60A5FA' }} />
            <span>{t('install.perkPush')}</span>
          </div>
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-3.5 h-3.5 shrink-0" style={{ color: '#2DD4BF' }} />
            <span>{t('install.perkOffline')}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-2xl font-extrabold text-sm transition-opacity hover:opacity-95"
          style={{ background: '#F4F7FB', color: '#0B0F17' }}
        >
          {t('common.gotIt')}
        </button>
      </div>
    </div>
  );
};
