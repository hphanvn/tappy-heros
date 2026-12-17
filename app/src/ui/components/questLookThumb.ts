/**
 * Quests-page adventure-art look thumb — browser-safe src resolution.
 * Hub geared plates are THIMG1 `.bin` and must never be used as <img src>.
 */

import { classPlateDataUrl } from '../../domain/evolution/previewDataUrl.js';
import { previewCdnUrlFromGearedUrl } from '../../domain/evolution/rehydratePreview.js';
import type {
  EvolutionClassId,
  TaskEvolutionUiStatus,
} from '../../domain/evolution/types.js';

export function isBrowserImageUrl(url: string | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('data:image/')) return true;
  if (url.startsWith('blob:')) return true;
  // Hub THIMG1 plates are .bin — browsers cannot render them as <img>.
  if (/\.bin(\?|$)/i.test(url)) return false;
  return /^https?:\/\//i.test(url);
}

export function resolveQuestLookThumbSrc(opts: {
  status: TaskEvolutionUiStatus;
  previewDataUrl?: string;
  seedPreviewDataUrl?: string;
  gearedUrl?: string;
  classId?: EvolutionClassId | string;
}): { src?: string; showSpinner: boolean } {
  const siblingPreview = opts.gearedUrl
    ? previewCdnUrlFromGearedUrl(opts.gearedUrl) ?? undefined
    : undefined;
  const browserSrc =
    (opts.previewDataUrl && isBrowserImageUrl(opts.previewDataUrl)
      ? opts.previewDataUrl
      : undefined) ??
    (opts.seedPreviewDataUrl && isBrowserImageUrl(opts.seedPreviewDataUrl)
      ? opts.seedPreviewDataUrl
      : undefined) ??
    (siblingPreview && isBrowserImageUrl(siblingPreview) ? siblingPreview : undefined) ??
    (opts.gearedUrl && isBrowserImageUrl(opts.gearedUrl) ? opts.gearedUrl : undefined);

  if (browserSrc) {
    return { src: browserSrc, showSpinner: false };
  }

  // Still baking — spinner is intentional until a preview exists.
  if (opts.status === 'generating') {
    return { src: undefined, showSpinner: true };
  }

  // awaiting_approval / ready without a parent raster (stripped by companion MQTT,
  // or only .bin URLs on the manifest) → ClassKit silhouette, never endless spin.
  // App also rehydrates from CDN geared.bin in the background.
  return { src: classPlateDataUrl(opts.classId), showSpinner: false };
}
