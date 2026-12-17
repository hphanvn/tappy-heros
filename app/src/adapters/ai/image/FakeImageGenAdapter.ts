import type {
  IImageGenProvider,
  ImageGenRequest,
  ImageGenResult,
} from '../../../domain/ports/IImageGenProvider.js';

/** Deterministic PNG-like stub (not a real PNG — transcoder accepts synthetic). */
export class FakeImageGenAdapter implements IImageGenProvider {
  readonly providerId = 'fake-image';
  failNext = false;
  /** Permanent failure — exercises “all AI fail” after Class Kit attempts. */
  failAlways = false;
  lastRequest: ImageGenRequest | null = null;

  async ping() {
    return { ok: true, detail: 'FakeImageGenAdapter' };
  }

  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    this.lastRequest = req;
    if (this.failAlways) {
      throw new Error('fake image gen failed');
    }
    if (this.failNext) {
      this.failNext = false;
      throw new Error('fake image gen failed');
    }
    const started = Date.now();
    // Marker bytes — FakeAssetTranscoder synthesizes THIMG1 from size, not pixels.
    const pngOrWebp = new TextEncoder().encode(`FAKEIMG:${req.brief.slice(0, 32)}`);
    return {
      pngOrWebp,
      mime: 'image/png',
      meta: {
        providerId: this.providerId,
        modelId: 'fake-image-v1',
        latencyMs: Math.max(1, Date.now() - started),
        requestId: req.idempotencyKey,
      },
    };
  }
}
