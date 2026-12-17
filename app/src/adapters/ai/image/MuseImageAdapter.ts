/**
 * Meta Muse Image adapter (muse-image-1.0) behind IImageGenProvider.
 * Requires a server-side gateway — PWA never holds META_MODEL_API_KEY.
 * Primary path for `evo-face-25d` (arch §0.6). Without face / gateway,
 * ImageGenRouter falls through to Class Kit (`evo-kit-only`).
 */

import type {
  IImageGenProvider,
  ImageGenRequest,
  ImageGenResult,
} from '../../../domain/ports/IImageGenProvider.js';
import { beginAiTraffic } from '../aiTraffic.js';
import { isGeminiLlmProvider } from '../geminiModels.js';
import { normalizeCoachLlmBaseUrl } from '../OpenAiCompatibleAdapter.js';
import { buildMuseImagePrompt } from '../../../domain/evolution/prompts.js';

export interface MuseImageConfig {
  baseUrl: string;
  apiKey: string;
  /** Upstream model id — Standard tier only (never *-contributor for household traffic). */
  modelId?: string;
  timeoutMs?: number;
}

function readViteEnv(
  key: string,
  env?: Record<string, string | undefined>
): string {
  if (env) return String(env[key] ?? '').trim();
  if (typeof import.meta === 'undefined') return '';
  const v = (import.meta.env as Record<string, unknown> | undefined)?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

export function museImageConfigFromEnv(
  env?: Record<string, string | undefined>
): MuseImageConfig | null {
  const explicitBase = readViteEnv('VITE_META_IMAGE_BASE_URL', env);
  const explicitKey = readViteEnv('VITE_META_IMAGE_API_KEY', env);
  // When Coach is on Gemini, do not reuse that gateway as Muse — /images/edits
  // hits the same Gemini image quota and doubles 429 burn on every Try another.
  if (!explicitBase && isGeminiLlmProvider(env)) return null;
  const baseUrl = explicitBase || readViteEnv('VITE_COACH_LLM_BASE_URL', env);
  const apiKey = explicitKey || readViteEnv('VITE_COACH_LLM_API_KEY', env);
  if (!baseUrl || !apiKey) return null;
  return {
    // Only remaps the known-bad PWA host; leaves Meta image URLs alone.
    baseUrl: normalizeCoachLlmBaseUrl(baseUrl),
    apiKey,
    modelId: 'muse-image-1.0',
    timeoutMs: 45_000,
  };
}

/** Translate provider-agnostic brief → Meta prompt (sourced from prompts.ts). */
export function translateMusePrompt(brief: string, stylePresetId: string): string {
  return buildMuseImagePrompt(brief, stylePresetId);
}

export class MuseImageAdapter implements IImageGenProvider {
  readonly providerId = 'muse-image';

  constructor(
    private readonly config: MuseImageConfig | null,
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis)
  ) {}

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    if (!this.config) return { ok: false, detail: 'muse_image_not_configured' };
    return { ok: true, detail: `MuseImageAdapter:${this.config.modelId ?? 'muse-image-1.0'}` };
  }

  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    const started = Date.now();
    if (req.modelAlias === 'evo-kit-only') {
      throw new Error('muse_image_skips_kit_alias');
    }
    if (!this.config) {
      throw new Error('muse_image_not_configured');
    }
    // Face edits are the Muse Image contract for L1 identity; without face → ClassKit fallback.
    if (!req.referenceFace?.bytes?.byteLength) {
      throw new Error('muse_image_requires_face');
    }

    const modelId = this.config.modelId ?? 'muse-image-1.0';
    const prompt = translateMusePrompt(req.brief, req.stylePresetId);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      req.timeoutMs ?? this.config.timeoutMs ?? 45_000
    );

    const endTraffic = beginAiTraffic('image', modelId);
    try {
      const faceCopy = new Uint8Array(req.referenceFace.bytes.byteLength);
      faceCopy.set(req.referenceFace.bytes);

      const form = new FormData();
      form.set('model', modelId);
      form.set('prompt', prompt);
      form.set('size', `${req.size.w}x${req.size.h}`);
      form.set(
        'image',
        new Blob([faceCopy.buffer], {
          type: req.referenceFace.mime || 'image/jpeg',
        }),
        'face.jpg'
      );

      const res = await this.fetchImpl(`${this.config.baseUrl}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
        body: form,
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`muse_image_http_${res.status}`);
      }

      const json = (await res.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const b64 = json.data?.[0]?.b64_json;
      if (!b64) {
        throw new Error('muse_image_empty_response');
      }
      const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      endTraffic(true);
      return {
        pngOrWebp: bin,
        mime: 'image/png',
        meta: {
          providerId: this.providerId,
          modelId,
          latencyMs: Math.max(1, Date.now() - started),
          requestId: req.idempotencyKey,
        },
      };
    } catch (e) {
      endTraffic(false, e instanceof Error ? e.message : 'muse_image_failed');
      throw e;
    } finally {
      clearTimeout(timer);
      // Do not retain face reference beyond this stack frame (COPPA).
    }
  }
}
