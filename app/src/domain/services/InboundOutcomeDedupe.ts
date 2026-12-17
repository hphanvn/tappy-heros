/**
 * One hub band tap can reach the app several times: on `/evt` and the legacy
 * `tasks/inbound` topic, and again in a handshake replay. Every path must agree
 * on one key and process each outcome once.
 */

/** Event id the hub uses on live publishes; older hubs send only `record_id`. */
export function hubOutcomeEventId(opts: { eventId?: unknown; recordId?: unknown }): string | undefined {
  if (typeof opts.eventId === 'string' && opts.eventId.trim()) return opts.eventId.trim();
  const rec = typeof opts.recordId === 'number' ? opts.recordId : Number(opts.recordId);
  if (Number.isFinite(rec) && rec > 0) return `evt-qout-${rec}`;
  return undefined;
}

/** Ledger / execution idempotency key shared by live ingest and handshake replay. */
export function hubOutcomeIdempotencyKey(eventId: string): string {
  return `inbound_${eventId}`;
}

/** Keys earlier app versions stored for the same record (kept so old rows still dedupe). */
export function legacyHubOutcomeKeys(recordId: unknown): string[] {
  const rec = typeof recordId === 'number' ? recordId : Number(recordId);
  return Number.isFinite(rec) && rec > 0 ? [`inbound_rec_${rec}`] : [];
}

/**
 * Bounded set of outcome event ids that are being ingested or were ingested.
 * A failed ingest releases its id so the hub's retry is processed.
 */
export class InboundOutcomeDedupe {
  private readonly seen = new Set<string>();

  constructor(private readonly capacity = 256) {}

  /** True when the caller should process this event; false for a duplicate copy. */
  tryBegin(eventId: string | undefined): boolean {
    if (!eventId) return true;
    if (this.seen.has(eventId)) return false;
    this.seen.add(eventId);
    if (this.seen.size > this.capacity) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return true;
  }

  release(eventId: string | undefined): void {
    if (eventId) this.seen.delete(eventId);
  }
}
