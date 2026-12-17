import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  InstallPromptManager,
  requiresHomescreenInstallBeforePair,
  hasChosenBrowserMode,
  rememberBrowserModeChoice,
  BROWSER_MODE_CHOICE_STORAGE_KEY,
  type BeforeInstallPromptEvent,
} from '../adapters/pwa/installPrompt.js';

describe('InstallPromptManager', () => {
  let listeners: Record<string, ((e: any) => void)[]> = {};
  const originalWindow = (globalThis as any).window;
  const store = new Map<string, string>();

  beforeEach(() => {
    listeners = {};
    store.clear();
    const storageMock = {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, String(v));
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
      key: (i: number) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: storageMock,
      configurable: true,
      writable: true,
    });
    (globalThis as any).window = {
      localStorage: storageMock,
      addEventListener: vi.fn((event: string, handler: (e: any) => void) => {
        if (!listeners[event]) listeners[event] = [];
        listeners[event].push(handler);
      }),
      removeEventListener: vi.fn((event: string, handler: (e: any) => void) => {
        if (listeners[event]) {
          listeners[event] = listeners[event].filter((h) => h !== handler);
        }
      }),
      dispatchEvent: vi.fn((event: Event) => {
        if (listeners[event.type]) {
          listeners[event.type].forEach((h) => h(event));
        }
        return true;
      }),
      navigator: { userAgent: '' },
      matchMedia: vi.fn().mockReturnValue({ matches: false }),
    };
  });

  afterEach(() => {
    (globalThis as any).window = originalWindow;
    vi.restoreAllMocks();
  });

  function setUserAgent(ua: string) {
    (globalThis as any).window.navigator = {
      userAgent: ua,
      standalone: false,
    };
  }

  it('detects iOS Safari platform on iPhone and iPad', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1');
    const manager = new InstallPromptManager();
    expect(manager.detectPlatform()).toBe('ios_safari');
    expect(requiresHomescreenInstallBeforePair(manager.detectPlatform())).toBe(true);
    expect(manager.mustInstallBeforePair()).toBe(true);

    setUserAgent('Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1');
    expect(manager.detectPlatform()).toBe('ios_safari');
  });

  it('detects Android Chrome platform', () => {
    setUserAgent('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36');
    const manager = new InstallPromptManager();
    expect(manager.detectPlatform()).toBe('android_chrome');
    expect(requiresHomescreenInstallBeforePair(manager.detectPlatform())).toBe(true);
    expect(manager.mustInstallBeforePair()).toBe(true);
  });

  it('detects desktop browser platform', () => {
    setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36');
    const manager = new InstallPromptManager();
    expect(manager.detectPlatform()).toBe('desktop');
    expect(requiresHomescreenInstallBeforePair(manager.detectPlatform())).toBe(false);
    expect(manager.mustInstallBeforePair()).toBe(false);
  });

  it('detects standalone display mode when installed', () => {
    (globalThis as any).window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(display-mode: standalone)',
    }));

    const manager = new InstallPromptManager();
    expect(manager.detectPlatform()).toBe('standalone_installed');
    expect(requiresHomescreenInstallBeforePair(manager.detectPlatform())).toBe(false);
    expect(manager.mustInstallBeforePair()).toBe(false);
  });

  it('bypasses mustInstallBeforePair when user explicitly chooses browser mode', () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)');
    const manager = new InstallPromptManager();
    expect(manager.mustInstallBeforePair()).toBe(true);

    rememberBrowserModeChoice();
    expect(hasChosenBrowserMode()).toBe(true);
    expect(manager.mustInstallBeforePair()).toBe(false);
  });

  it('handles beforeinstallprompt event lifecycle and triggerInstall()', async () => {
    const manager = new InstallPromptManager();

    let promptAvailable = false;
    manager.onPromptAvailable((canPrompt) => {
      promptAvailable = canPrompt;
    });

    const mockPromptFn = vi.fn().mockResolvedValue(undefined);
    const mockChoice = Promise.resolve({ outcome: 'accepted' as const, platform: 'web' });
    const event = {
      type: 'beforeinstallprompt',
      preventDefault: vi.fn(),
      prompt: mockPromptFn,
      userChoice: mockChoice,
    } as unknown as BeforeInstallPromptEvent;

    (globalThis as any).window.dispatchEvent(event);

    expect(promptAvailable).toBe(true);

    const accepted = await manager.triggerInstall();
    expect(accepted).toBe(true);
    expect(mockPromptFn).toHaveBeenCalled();
  });

  it('resets deferredPrompt on appinstalled event', () => {
    const manager = new InstallPromptManager();
    let promptAvailable = false;
    manager.onPromptAvailable((canPrompt) => {
      promptAvailable = canPrompt;
    });

    const event = {
      type: 'beforeinstallprompt',
      preventDefault: vi.fn(),
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
    } as unknown as BeforeInstallPromptEvent;

    (globalThis as any).window.dispatchEvent(event);
    expect(promptAvailable).toBe(true);

    (globalThis as any).window.dispatchEvent({ type: 'appinstalled' } as Event);
    expect(promptAvailable).toBe(false);
  });
});
