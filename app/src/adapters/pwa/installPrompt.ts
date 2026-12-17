/**
 * @file installPrompt.ts
 * @description Storeless PWA installation onboarding engine.
 * Detects iOS Safari, Android, and Desktop environments to guide users to install
 * the PWA locally without App Store / Google Play dependencies.
 */

export type ClientPlatform = 'ios_safari' | 'android_chrome' | 'desktop' | 'standalone_installed';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export class InstallPromptManager {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private onPromptAvailableListener: ((canPrompt: boolean) => void) | null = null;

  constructor() {
    this.initListeners();
  }

  private initListeners(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('beforeinstallprompt', (e: Event) => {
      e.preventDefault();
      this.deferredPrompt = e as BeforeInstallPromptEvent;
      if (this.onPromptAvailableListener) {
        this.onPromptAvailableListener(true);
      }
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      if (this.onPromptAvailableListener) {
        this.onPromptAvailableListener(false);
      }
    });
  }

  public detectPlatform(): ClientPlatform {
    if (typeof window === 'undefined') return 'desktop';

    if (isStandaloneDisplay()) {
      return 'standalone_installed';
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isAndroid = /android/.test(ua);

    if (isIos) {
      return 'ios_safari';
    }
    if (isAndroid) {
      return 'android_chrome';
    }
    return 'desktop';
  }

  /** True when Pair should prompt for Add to Home Screen or Browser choice (mobile browser tab). */
  public mustInstallBeforePair(): boolean {
    if (hasChosenBrowserMode()) return false;
    return requiresHomescreenInstallBeforePair(this.detectPlatform());
  }

  public onPromptAvailable(callback: (canPrompt: boolean) => void): void {
    this.onPromptAvailableListener = callback;
    if (this.deferredPrompt) {
      callback(true);
    }
  }

  public async triggerInstall(): Promise<boolean> {
    return this.triggerAndroidInstall();
  }

  public async triggerAndroidInstall(): Promise<boolean> {
    if (!this.deferredPrompt) return false;
    
    await this.deferredPrompt.prompt();
    const choice = await this.deferredPrompt.userChoice;
    this.deferredPrompt = null;

    if (this.onPromptAvailableListener) {
      this.onPromptAvailableListener(false);
    }

    return choice.outcome === 'accepted';
  }
}

export const BROWSER_MODE_CHOICE_STORAGE_KEY = 'tappyheroes.browserModeChoice';

/** True when the user explicitly chose to continue using the mobile browser. */
export function hasChosenBrowserMode(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(BROWSER_MODE_CHOICE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persist that the user chose to continue in the mobile browser. */
export function rememberBrowserModeChoice(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(BROWSER_MODE_CHOICE_STORAGE_KEY, '1');
    }
  } catch {
    /* ignore */
  }
}

/** Standalone / homescreen PWA (iOS `navigator.standalone` or display-mode). */
export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

/**
 * Mobile browser tabs prompt the user to either Add to Home Screen or continue in
 * the browser (both stay 100% synced via companion state sync).
 * Desktop stays ungated.
 */
export function requiresHomescreenInstallBeforePair(platform: ClientPlatform): boolean {
  return platform === 'ios_safari' || platform === 'android_chrome';
}


