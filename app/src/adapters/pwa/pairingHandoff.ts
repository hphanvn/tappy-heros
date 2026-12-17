/**
 * Survive Add to Home Screen without losing hub_id / claim nonce.
 *
 * Browsers cannot fully auto-install a PWA (iOS has no API; Android can only
 * prompt). The real trap is install capturing a bare start_url after we strip
 * Pair QR params — Safari↔standalone storage can also be siloed.
 *
 * Fix: durable handoff in localStorage + keep query params in the address bar
 * + rewrite the Web Manifest start_url so the home-screen icon relaunches with
 * hub_id/nonce already in the URL.
 */

export const PAIRING_HANDOFF_STORAGE_KEY = 'tappyheroes.pairingHandoff';

/** Drop handoffs older than this (nonce TTL is ~10 min on hub; keep local longer). */
const HANDOFF_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type PairingHandoff = {
  hubId: string;
  nonce: string;
  savedAt: number;
  clientId?: string;
};

export function savePairingHandoff(
  hubId: string,
  nonce = '',
  opts?: { clientId?: string }
): PairingHandoff | null {
  const id = hubId.trim().toUpperCase();
  if (!id) return null;
  const handoff: PairingHandoff = {
    hubId: id,
    nonce: nonce.trim(),
    savedAt: Date.now(),
    ...(opts?.clientId ? { clientId: opts.clientId.trim() } : {}),
  };
  try {
    localStorage.setItem(PAIRING_HANDOFF_STORAGE_KEY, JSON.stringify(handoff));
  } catch {
    /* private mode — still try URL + manifest */
  }
  keepPairingParamsInAddressBar(handoff.hubId, handoff.nonce, opts);
  syncHomescreenManifestStartUrl(handoff.hubId, handoff.nonce, opts);
  return handoff;
}

export function readPairingHandoff(): PairingHandoff | null {
  try {
    const raw = localStorage.getItem(PAIRING_HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PairingHandoff>;
    const hubId = typeof parsed.hubId === 'string' ? parsed.hubId.trim().toUpperCase() : '';
    if (!hubId) return null;
    const savedAt = typeof parsed.savedAt === 'number' ? parsed.savedAt : 0;
    if (savedAt && Date.now() - savedAt > HANDOFF_MAX_AGE_MS) {
      clearPairingHandoff();
      return null;
    }
    const clientId = typeof parsed.clientId === 'string' ? parsed.clientId.trim() : '';
    return {
      hubId,
      nonce: typeof parsed.nonce === 'string' ? parsed.nonce.trim() : '',
      savedAt,
      ...(clientId ? { clientId } : {}),
    };
  } catch {
    return null;
  }
}

export function clearPairingHandoff(): void {
  try {
    localStorage.removeItem(PAIRING_HANDOFF_STORAGE_KEY);
  } catch {
    /* ignore */
  }
  restoreDefaultManifestLink();
}

/**
 * Keep hub_id (+ nonce) in the visible URL until claim succeeds so iOS
 * "Add to Home Screen" bookmarks a launch URL that still carries the Pair intent.
 */
export function keepPairingParamsInAddressBar(
  hubId: string,
  nonce = '',
  opts?: { clientId?: string }
): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  const id = hubId.trim().toUpperCase();
  if (!id) return;
  try {
    const url = new URL(window.location.href);
    if (url.pathname.endsWith('/setup')) url.pathname = '/home';
    url.searchParams.set('hub_id', id);
    if (nonce.trim()) url.searchParams.set('nonce', nonce.trim());
    else url.searchParams.delete('nonce');
    if (opts?.clientId?.trim()) {
      url.searchParams.set('client_id', opts.clientId.trim());
    }
    url.searchParams.delete('token');
    url.searchParams.delete('hubId');
    url.searchParams.delete('setup');
    url.searchParams.set('v', '1');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  } catch {
    /* ignore */
  }
}

/** Absolute start_url with Pair params for Chrome/Android/iOS install. */
export function buildPairingStartUrl(
  hubId: string,
  nonce = '',
  origin = '',
  opts?: { clientId?: string; paired?: boolean }
): string {
  const base = origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const clientParam = opts?.clientId?.trim()
    ? `&client_id=${encodeURIComponent(opts.clientId.trim())}`
    : '';
  const pairedParam = opts?.paired ? '&paired=1' : '';
  const path = `/home?hub_id=${encodeURIComponent(hubId.trim().toUpperCase())}${
    nonce.trim() ? `&nonce=${encodeURIComponent(nonce.trim())}` : ''
  }${clientParam}${pairedParam}&v=1`;
  if (!base) return path;
  return new URL(path, base).href;
}

const DEFAULT_MANIFEST_HREF_ATTR = 'data-th-default-manifest';

/**
 * Point <link rel="manifest"> at a blob whose start_url includes the Pair handoff
 * (or active paired identity so a later "Add to Home Screen" inherits hubId + clientId).
 * Icons stay same-origin absolute paths so Chrome still accepts the install.
 */
export function syncHomescreenManifestStartUrl(
  hubId: string,
  nonce = '',
  opts?: { clientId?: string; paired?: boolean }
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  const id = hubId.trim().toUpperCase();
  if (!id) return;

  let link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'manifest';
    document.head.appendChild(link);
  }
  if (!link.getAttribute(DEFAULT_MANIFEST_HREF_ATTR) && link.href) {
    link.setAttribute(DEFAULT_MANIFEST_HREF_ATTR, link.getAttribute('href') || link.href);
  }

  const origin = window.location.origin;
  const start_url = buildPairingStartUrl(id, nonce, origin, opts);
  const manifest = {
    name: 'Tappy Heroes',
    short_name: 'Tappy Heroes',
    description: 'Parent companion for the Hero Hub and Quest Bands.',
    theme_color: '#F4F5F7',
    background_color: '#F4F5F7',
    display: 'standalone',
    orientation: 'portrait',
    scope: `${origin}/`,
    start_url,
    icons: [
      { src: `${origin}/icons/icon-192x192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${origin}/icons/icon-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: `${origin}/icons/icon-512x512-maskable.png`,
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };

  const prevBlob = link.dataset.handoffBlob;
  if (prevBlob) {
    try {
      URL.revokeObjectURL(prevBlob);
    } catch {
      /* ignore */
    }
  }
  const blob = new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' });
  const blobUrl = URL.createObjectURL(blob);
  link.dataset.handoffBlob = blobUrl;
  link.href = blobUrl;
}

/**
 * Retired: dynamic `blob:` manifest rewriting previously baked `client_id` & `paired=1`
 * into Home Screen icons and caused wiped phones to auto-re-pair stale identities.
 * Static manifest `start_url: '/home'` + Multi-Surface Link replaces it.
 */
export function syncPairedCompanionManifest(_hubId: string, _clientId: string): void {
  restoreDefaultManifestLink();
}

export function restoreDefaultManifestLink(): void {
  if (typeof document === 'undefined') return;
  const link = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!link) return;
  const prevBlob = link.dataset.handoffBlob;
  if (prevBlob) {
    try {
      URL.revokeObjectURL(prevBlob);
    } catch {
      /* ignore */
    }
    delete link.dataset.handoffBlob;
  }
  const original = link.getAttribute(DEFAULT_MANIFEST_HREF_ATTR);
  if (original) link.href = original;
}
