import type {
  IImageGenProvider,
  ImageGenRequest,
  ImageGenResult,
} from '../../../domain/ports/IImageGenProvider.js';
import {
  classPlatePngBytes,
} from '../../../domain/evolution/previewDataUrl.js';
import type { EvolutionClassId } from '../../../domain/evolution/types.js';

/**
 * Class Kit fallback — never uses face reference.
 * Emits a real PNG “hero plate” so parents always see a look in the approval modal
 * (and the transcoder still builds hub THIMG1 from raster size).
 */
export class ClassKitAdapter implements IImageGenProvider {
  readonly providerId = 'classkit';

  async ping() {
    return { ok: true, detail: 'ClassKitAdapter' };
  }

  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    const started = Date.now();
    if (req.referenceFace) {
      // Explicitly ignore face for privacy-safe kit path
    }
    const classId = guessClassFromBrief(req.brief);
    const pngOrWebp = classPlatePngBytes(classId, req.size.w, req.size.h);
    return {
      pngOrWebp,
      mime: 'image/png',
      meta: {
        providerId: this.providerId,
        modelId: 'static-plates-v1',
        latencyMs: Math.max(1, Date.now() - started),
        requestId: req.idempotencyKey,
      },
    };
  }
}

function guessClassFromBrief(brief: string): EvolutionClassId {
  const b = brief.toLowerCase();
  if (b.includes('mage') || b.includes('spell') || b.includes('wizard')) return 'MAGE';
  if (b.includes('alchem') || b.includes('potion') || b.includes('brew')) return 'ALCHEMIST';
  return 'WARRIOR';
}
