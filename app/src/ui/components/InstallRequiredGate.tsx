import React, { useEffect, useRef, useState } from 'react';
import { Download, Globe, Home, Share, Smartphone, X } from 'lucide-react';
import {
  ClientPlatform,
  InstallPromptManager,
  hasChosenBrowserMode,
  isStandaloneDisplay,
  rememberBrowserModeChoice,
  requiresHomescreenInstallBeforePair,
} from '../../adapters/pwa/installPrompt.js';
import { readPairingHandoff, savePairingHandoff } from '../../adapters/pwa/pairingHandoff.js';
import { getOrCreateDeviceClientId } from '../../domain/entities/HubPairingContracts.js';
import { IosInstallModal } from './IosInstallModal.js';
import { rich, useT } from '../../i18n/index.js';

interface InstallRequiredGateProps {
  isOpen: boolean;
  onInstalledReady: () => void;
  onCancel: () => void;
}

/**
 * Choice modal before Pair on mobile Safari/Chrome: parents can either Add to Home Screen
 * OR continue directly in the browser — both stay 100% synchronized automatically.
 */
export const InstallRequiredGate: React.FC<InstallRequiredGateProps> = ({
  isOpen,
  onInstalledReady,
  onCancel,
}) => {
  const t = useT();
  const [promptManager] = useState(() => new InstallPromptManager());
  const [platform, setPlatform] = useState<ClientPlatform>('desktop');
  const [canPrompt, setCanPrompt] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const autoPromptedRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    // Re-publish handoff (including clientId) so manifest start_url carries identity before install.
    const handoff = readPairingHandoff();
    if (handoff?.hubId) {
      savePairingHandoff(handoff.hubId, handoff.nonce, {
        clientId: getOrCreateDeviceClientId(),
      });
    }

    const detected = promptManager.detectPlatform();
    setPlatform(detected);
    if (
      !requiresHomescreenInstallBeforePair(detected) ||
      isStandaloneDisplay() ||
      hasChosenBrowserMode()
    ) {
      onInstalledReady();
      return;
    }
    promptManager.onPromptAvailable(setCanPrompt);
  }, [isOpen, onInstalledReady, promptManager]);

  useEffect(() => {
    if (!isOpen) return;
    const recheck = () => {
      if (isStandaloneDisplay()) onInstalledReady();
    };
    window.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    window.addEventListener('appinstalled', recheck);
    return () => {
      window.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
      window.removeEventListener('appinstalled', recheck);
    };
  }, [isOpen, onInstalledReady]);

  // Best-effort auto-install on Android/Chrome (browsers block silent install on iOS).
  useEffect(() => {
    if (!isOpen || !canPrompt || platform !== 'android_chrome') return;
    if (autoPromptedRef.current) return;
    autoPromptedRef.current = true;
    void (async () => {
      setBusy(true);
      try {
        const accepted = await promptManager.triggerInstall();
        if (accepted || isStandaloneDisplay()) onInstalledReady();
      } finally {
        setBusy(false);
      }
    })();
  }, [isOpen, canPrompt, platform, promptManager, onInstalledReady]);

  if (!isOpen) return null;
  if (!requiresHomescreenInstallBeforePair(platform)) return null;

  const handleInstall = async () => {
    if (platform === 'ios_safari') {
      setIosGuideOpen(true);
      return;
    }
    if (canPrompt) {
      setBusy(true);
      try {
        const accepted = await promptManager.triggerInstall();
        if (accepted || isStandaloneDisplay()) onInstalledReady();
      } finally {
        setBusy(false);
      }
      return;
    }
    setIosGuideOpen(true);
  };

  const handleContinueInBrowser = () => {
    rememberBrowserModeChoice();
    onInstalledReady();
  };

  return (
    <>
      <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-4">
        <div
          className="w-full max-w-md rounded-[1.75rem] forge-chrome shadow-forge-lift p-5 space-y-4 relative animate-forge-rise"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-gate-title"
        >
          <button
            type="button"
            onClick={onCancel}
            className="absolute top-3.5 right-3.5 p-2 rounded-xl text-cream-inkSoft hover:bg-cream-lavender/70"
            aria-label={t('common.cancel')}
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-start gap-3 pr-8">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint">
              <Smartphone className="w-6 h-6" aria-hidden />
            </span>
            <div>
              <p className="ui-section text-vibrant-mint mb-1">{t('install.gateEyebrow')}</p>
              <h2 id="install-gate-title" className="ui-title leading-tight">
                {t('install.gateTitle')}
              </h2>
              <p className="ui-subhead mt-2">
                {t('install.gateBody')}
              </p>
            </div>
          </div>

          {platform === 'ios_safari' ? (
            <ol className="space-y-2.5 rounded-2xl bg-cream-lavender/40 p-4 text-base text-cream-ink">
              <li className="flex gap-2.5">
                <Share className="w-4 h-4 mt-0.5 shrink-0 text-vibrant-sky" aria-hidden />
                <span>
                  {rich(t('install.gateIosStep1'), {
                    share: <strong className="font-extrabold">{t('install.share')}</strong>,
                  })}
                </span>
              </li>
              <li className="flex gap-2.5">
                <Home className="w-4 h-4 mt-0.5 shrink-0 text-vibrant-mint" aria-hidden />
                <span>
                  {rich(t('install.gateIosStep2'), {
                    addToHome: <strong className="font-extrabold">{t('install.addToHomeScreen')}</strong>,
                  })}
                </span>
              </li>
            </ol>
          ) : (
            <p className="ui-subhead rounded-2xl bg-cream-lavender/40 p-4">
              {busy
                ? t('install.promptOpen')
                : t('install.gateAndroidBody')}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleInstall()}
              className="forge-press forge-btn-solid w-full inline-flex items-center justify-center gap-2 py-3 text-base font-extrabold disabled:opacity-60"
            >
              {platform === 'ios_safari' ? (
                <Share className="w-4 h-4" aria-hidden />
              ) : (
                <Download className="w-4 h-4" aria-hidden />
              )}
              {platform === 'ios_safari'
                ? t('install.showHowToAdd')
                : busy
                  ? t('install.installing')
                  : t('install.installHomeApp')}
            </button>
            <button
              type="button"
              onClick={handleContinueInBrowser}
              className="forge-press forge-btn-Ghost w-full inline-flex items-center justify-center gap-2 py-3 text-base font-bold text-cream-ink"
            >
              <Globe className="w-4 h-4 text-vibrant-sky" aria-hidden />
              {isStandaloneDisplay() ? t('common.continue') : t('install.continueInBrowser')}
            </button>
          </div>
        </div>
      </div>

      <IosInstallModal isOpen={iosGuideOpen} onClose={() => setIosGuideOpen(false)} />
    </>
  );
};

