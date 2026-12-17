/**
 * TEMP DEBUG — Adventure Art diagnostics for parents/devs on device.
 * Remove once image path is stable (search: TEMP EVO DEBUG).
 */

const MAX_LINES = 48;

export type EvoDebugListener = () => void;

const lines: string[] = [];
const listeners = new Set<EvoDebugListener>();

function emit() {
  if (typeof window !== 'undefined') {
    (window as Window & { __EVO_DEBUG__?: string[] }).__EVO_DEBUG__ = [...lines];
  }
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function safeJson(data: unknown): string {
  try {
    const s = JSON.stringify(data);
    return s.length > 280 ? `${s.slice(0, 280)}…` : s;
  } catch {
    return String(data);
  }
}

/** Append a timestamped debug line + console.log. */
export function evoDebug(msg: string, data?: unknown): void {
  const t = new Date().toISOString().slice(11, 19);
  const line =
    data === undefined ? `[${t}] ${msg}` : `[${t}] ${msg} ${safeJson(data)}`;
  lines.push(line);
  while (lines.length > MAX_LINES) lines.shift();
  // eslint-disable-next-line no-console
  console.log('[evo-debug]', msg, data ?? '');
  emit();
}

export function evoDebugClear(): void {
  lines.length = 0;
  emit();
}

export function evoDebugSnapshot(): string[] {
  return [...lines];
}

export function subscribeEvoDebug(fn: EvoDebugListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Summarize a data URL without dumping the payload. */
export function summarizeDataUrl(url: string | undefined | null): {
  kind: string;
  chars: number;
  mime?: string;
} {
  if (!url) return { kind: 'missing', chars: 0 };
  if (url.startsWith('data:')) {
    const m = /^data:([^;,]+)/i.exec(url);
    return { kind: 'data', chars: url.length, mime: m?.[1] };
  }
  if (url.startsWith('blob:')) return { kind: 'blob', chars: url.length };
  if (/\.bin(\?|$)/i.test(url)) return { kind: 'thimg1-bin', chars: url.length };
  return { kind: 'url', chars: url.length };
}
