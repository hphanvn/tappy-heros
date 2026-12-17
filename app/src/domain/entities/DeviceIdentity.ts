/**
 * Companion PWA device identity & friendly phone name.
 * Used to display which phone is paired on the hub glass.
 */

const PHONE_NAME_STORAGE_KEY = 'tappyheroes_phone_name';

export function detectDefaultDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Companion Phone';
  const ua = navigator.userAgent || '';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) {
    const match = ua.match(/;\s*([^;]+)\s+Build\//);
    if (match && match[1]) {
      const model = match[1].trim();
      if (model.length > 0 && model.length <= 32) return model;
    }
    return 'Android Phone';
  }
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
  return 'Companion Phone';
}

export function getPhoneName(): string {
  try {
    const saved = localStorage.getItem(PHONE_NAME_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    /* private browsing / quota */
  }
  return detectDefaultDeviceName();
}

export function setPhoneName(name: string): void {
  try {
    const trimmed = name.trim();
    if (!trimmed) {
      localStorage.removeItem(PHONE_NAME_STORAGE_KEY);
    } else {
      localStorage.setItem(PHONE_NAME_STORAGE_KEY, trimmed);
    }
  } catch {
    /* private browsing / quota */
  }
}

