/**
 * Tracks real AI HTTP round-trips (gateway fetch start → response).
 * UI banners subscribe so “AI working” only means a live request when inFlight > 0.
 */

export type AiTrafficKind = 'llm' | 'image' | 'tts';

export interface AiTrafficCall {
  id: string;
  kind: AiTrafficKind;
  /** Human label, e.g. model id or path */
  label: string;
  startedAt: number;
  /** Set when the round-trip finishes */
  endedAt?: number;
  ok?: boolean;
  latencyMs?: number;
  error?: string;
}

export interface AiTrafficSnapshot {
  inFlight: number;
  /** Newest active call, if any */
  active: AiTrafficCall | null;
  /** Last completed call (success or fail) */
  last: AiTrafficCall | null;
}

type Listener = (snap: AiTrafficSnapshot) => void;

const active = new Map<string, AiTrafficCall>();
let last: AiTrafficCall | null = null;
const listeners = new Set<Listener>();
let seq = 0;

function snapshot(): AiTrafficSnapshot {
  const list = [...active.values()].sort((a, b) => b.startedAt - a.startedAt);
  return {
    inFlight: active.size,
    active: list[0] ?? null,
    last,
  };
}

function emit(): void {
  const snap = snapshot();
  for (const fn of listeners) {
    try {
      fn(snap);
    } catch {
      /* ignore subscriber errors */
    }
  }
}

export function subscribeAiTraffic(fn: Listener): () => void {
  listeners.add(fn);
  fn(snapshot());
  return () => {
    listeners.delete(fn);
  };
}

export function getAiTrafficSnapshot(): AiTrafficSnapshot {
  return snapshot();
}

/** Begin a real network AI call. Returns end(ok, error?) to close it. */
export function beginAiTraffic(
  kind: AiTrafficKind,
  label: string
): (ok: boolean, error?: string) => void {
  const id = `ai_${Date.now().toString(36)}_${(++seq).toString(36)}`;
  const call: AiTrafficCall = {
    id,
    kind,
    label,
    startedAt: Date.now(),
  };
  active.set(id, call);
  emit();

  return (ok: boolean, error?: string) => {
    const cur = active.get(id);
    if (!cur) return;
    active.delete(id);
    const endedAt = Date.now();
    last = {
      ...cur,
      endedAt,
      ok,
      latencyMs: Math.max(1, endedAt - cur.startedAt),
      error,
    };
    emit();
  };
}

/** Test helper — clear traffic state. */
export function resetAiTrafficForTests(): void {
  active.clear();
  last = null;
  seq = 0;
  emit();
}
