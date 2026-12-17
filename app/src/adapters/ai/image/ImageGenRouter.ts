import type {
  IImageGenProvider,
  ImageGenRequest,
  ImageGenResult,
} from '../../../domain/ports/IImageGenProvider.js';
import type { EvoImageAlias } from '../../../domain/evolution/types.js';

export class ImageGenRouter implements IImageGenProvider {
  readonly providerId = 'image-router';

  constructor(
    private readonly providers: IImageGenProvider[],
    private readonly aliasFallback: EvoImageAlias[] = ['evo-face-25d', 'evo-kit-only']
  ) {
    if (providers.length === 0) throw new Error('ImageGenRouter needs providers');
  }

  async ping() {
    for (const p of this.providers) {
      const r = await p.ping();
      if (r.ok) return { ok: true, detail: `${p.providerId}: ok` };
    }
    return { ok: false, detail: 'all image providers down' };
  }

  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    const aliases = [req.modelAlias, ...this.aliasFallback.filter((a) => a !== req.modelAlias)];
    let lastError: unknown;
    for (const alias of aliases) {
      for (const p of this.providers) {
        // ClassKit only serves evo-kit-only; Fake serves all.
        if (p.providerId === 'classkit' && alias !== 'evo-kit-only') continue;
        if (p.providerId === 'fake-image' && alias === 'evo-kit-only') continue;
        try {
          return await p.generate({ ...req, modelAlias: alias });
        } catch (e) {
          lastError = e;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('image gen failed');
  }
}
