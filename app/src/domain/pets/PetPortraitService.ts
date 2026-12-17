/**
 * @file PetPortraitService.ts
 * @description Service to trigger and manage AI 2.5D portrait generation for Pet Companions.
 * Calls the provider-agnostic image gateway (Gemini/Muse) using 2.5D isometric Pixar/claymation
 * style prompts, converting the resulting raster into a browser-displayable data URL.
 */

import type { IImageGenProvider } from '../ports/IImageGenProvider.js';
import {
  getPetSpecies,
  buildPet25dPrompt,
  getPet25dDefaultArtwork,
  type PetSpeciesId,
  type PetPromptGenderStyle,
} from './PetCompanion.js';
import { rasterBytesToDataUrl } from '../evolution/previewDataUrl.js';
import { cutoutAdventureArtInPlace } from '../evolution/chromaKey.js';

/**
 * In browser environments, removes solid/gradient edge-connected backgrounds from
 * AI-generated 2.5D pet portraits so the pet renders as a floating 2.5D figurine on the stage.
 * Returns the original dataUrl untouched for SVG data URLs or non-browser test environments.
 */
export async function cutoutPetPortraitToTransparentDataUrl(dataUrl: string): Promise<string> {
  if (
    !dataUrl ||
    dataUrl.startsWith('data:image/svg+xml') ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined'
  ) {
    return dataUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 256;
        const h = img.naturalHeight || img.height || 256;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        cutoutAdventureArtInPlace(imageData.data, w, h);
        ctx.putImageData(imageData, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function generatePet25dPortrait(
  imageProvider: IImageGenProvider | null | undefined,
  speciesId: PetSpeciesId,
  options?: { gender?: PetPromptGenderStyle }
): Promise<string> {
  const species = getPetSpecies(speciesId);
  const defaultArtwork = getPet25dDefaultArtwork(speciesId);

  if (!imageProvider) {
    return defaultArtwork;
  }

  const prompt = buildPet25dPrompt(species.ai25dPromptBrief, {
    gender: options?.gender,
    speciesId,
  });

  try {
    const result = await imageProvider.generate({
      modelAlias: 'evo-face-25d',
      brief: prompt,
      stylePresetId: 'clay-25d',
      size: { w: 512, h: 512 },
      idempotencyKey: `pet_portrait_${speciesId}_${Date.now()}`,
      timeoutMs: 60_000,
    });

    const dataUrl = rasterBytesToDataUrl(result.pngOrWebp, result.mime);
    return dataUrl || defaultArtwork;
  } catch (err) {
    console.warn('[PetPortraitService] AI image gen unavailable or failed, using 2.5D artwork fallback:', err);
    return defaultArtwork;
  }
}

