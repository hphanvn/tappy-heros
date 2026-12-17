import React, { useState, useEffect } from 'react';
import { Download, X, Smartphone } from 'lucide-react';
import { InstallPromptManager, ClientPlatform } from '../../adapters/pwa/installPrompt.js';
import { IosInstallModal } from './IosInstallModal.js';
import { useT } from '../../i18n/index.js';

const DISMISS_KEY = 'tappyheroes.installBannerDismissed';

/**
 * Soft install nudge — never a harsh top strip.
 * Hidden on desktop unless the browser offered a real install prompt;
 * delayed so it doesn't steal the first viewport; dismiss persists.
 */
export const InstallBanner: React.FC = () => {
  const t = useT();
  const [promptManager] = useState(() => new InstallPromptManager());
  const [platform, setPlatform] = useState<ClientPlatform>('desktop');
  const [canPrompt, setCanPrompt] = useState(false);
  const [isDismissed, setIsDismissed] = useState(() => {
    try {
      return localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [ready, setReady] = useState(false);
  const [isIosModalOpen, setIsIosModalOpen] = useState(false);

  useEffect(() => {
    const detected = promptManager.detectPlatform();
    setPlatform(detected);

    promptManager.onPromptAvailable((available) => {
      setCanPrompt(available);
    });
  }, [promptManager]);

  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 2800);
    return () => window.clearTimeout(id);
  }, []);

  const dismiss = () => {
    setIsDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const isMobile = platform === 'ios_safari' || platform === 'android_chrome';
  const shouldShow =
    ready &&
    !isDismissed &&
    platform !== 'standalone_installed' &&
    (isMobile || canPrompt);

  if (!shouldShow) {
    return null;
  }

  const handleInstallClick = async () => {
    if (platform === 'ios_safari') {
      setIsIosModalOpen(true);
    } else if (canPrompt) {
      const accepted = await promptManager.triggerInstall();
      if (accepted) {
        dismiss();
      }
    } else {
      setIsIosModalOpen(true);
    }
  };

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[45] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]"
        role="region"
        aria-label={t('install.bannerRegion')}
      >
        <div className="pointer-events-auto max-w-md mx-auto animate-forge-rise forge-chrome rounded-[1.35rem] px-3.5 py-3 flex items-center gap-3 shadow-forge-lift">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint">
            <Smartphone className="w-5 h-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-cream-ink tracking-tight truncate">
              {t('install.bannerTitle')}
            </p>
            <p className="text-xs text-cream-inkSoft truncate">
              {t('install.bannerSub')}
            </p>
          </div>
          <button
            type="button"
            onClick={handleInstallClick}
            className="forge-press forge-btn-solid shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-extrabold"
          >
            <Download className="w-3.5 h-3.5" aria-hidden />
            {t('install.install')}
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="forge-press shrink-0 p-2 rounded-xl text-cream-inkSoft hover:bg-cream-lavender/70"
            aria-label={t('install.dismissAria')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <IosInstallModal
        isOpen={isIosModalOpen}
        onClose={() => setIsIosModalOpen(false)}
      />
    </>
  );
};
