/**
 * Google Gemini image adapter behind IImageGenProvider.
 * Calls workers/gemini-gateway POST /v1/images/generations — PWA never holds GEMINI_API_KEY.
 * With a kid face photo, gateway does identity-preserving role transform (knight / scholar / …).
 */

import type {
  IImageGenProvider,
  ImageGenRequest,
  ImageGenResult,
} from '../../../domain/ports/IImageGenProvider.js';
import { beginAiTraffic } from '../aiTraffic.js';
import { normalizeCoachLlmBaseUrl } from '../OpenAiCompatibleAdapter.js';
import { GEMINI_MODELS } from '../geminiModels.js';
import {
  base64ToBytes,
  bytesToBase64,
  detectRasterMime,
} from '../../../domain/evolution/previewDataUrl.js';
import { isImageQuotaError } from '../../../domain/evolution/imageGenErrors.js';
import { evoDebug } from '../../../domain/evolution/evoDebug.js';
import { buildGeminiImagePrompt } from '../../../domain/evolution/prompts.js';

export interface GeminiImageConfig {
  baseUrl: string;
  apiKey: string;
  modelId?: string;
  timeoutMs?: number;
}

function readViteEnv(key: string): string {
  if (typeof import.meta === 'undefined') return '';
  const v = (import.meta.env as Record<string, unknown> | undefined)?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

export function geminiImageConfigFromEnv(
  env?: Record<string, string | undefined>
): GeminiImageConfig | null {
  const getVal = (key: string): string => {
    if (env) return String(env[key] ?? '').trim();
    return readViteEnv(key);
  };
  const baseUrl =
    getVal('VITE_GEMINI_IMAGE_BASE_URL') ||
    (getVal('VITE_COACH_LLM_PROVIDER').toLowerCase() === 'gemini'
      ? getVal('VITE_COACH_LLM_BASE_URL')
      : '');
  const apiKey =
    getVal('VITE_GEMINI_IMAGE_API_KEY') ||
    (getVal('VITE_COACH_LLM_PROVIDER').toLowerCase() === 'gemini'
      ? getVal('VITE_COACH_LLM_API_KEY')
      : '');
  if (!baseUrl || !apiKey) return null;
  return {
    baseUrl: normalizeCoachLlmBaseUrl(baseUrl),
    apiKey,
    modelId: GEMINI_MODELS.image,
    timeoutMs: 90_000,
  };
}

/** @deprecated Prefer buildGeminiImagePrompt from domain/evolution/prompts.ts */
export function translateGeminiImagePrompt(
  brief: string,
  stylePresetId: string,
  opts?: { hasFace?: boolean; hasReferencePlate?: boolean }
): string {
  return buildGeminiImagePrompt(brief, stylePresetId, opts);
}

export class GeminiImageAdapter implements IImageGenProvider {
  readonly providerId = 'gemini-image';

  constructor(
    private readonly config: GeminiImageConfig | null,
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis)
  ) {}

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    if (!this.config) return { ok: false, detail: 'gemini_image_not_configured' };
    return {
      ok: true,
      detail: `GeminiImageAdapter:${this.config.modelId ?? GEMINI_MODELS.image}`,
    };
  }

  async generate(req: ImageGenRequest): Promise<ImageGenResult> {
    const started = Date.now();
    if (req.modelAlias === 'evo-kit-only') {
      throw new Error('gemini_image_skips_kit_alias');
    }
    if (!this.config) {
      evoDebug('gemini.config.missing');
      throw new Error('gemini_image_not_configured');
    }

    const modelId = this.config.modelId ?? GEMINI_MODELS.image;
    const hasPlate = Boolean(req.referencePlate?.bytes?.byteLength);
    const hasFace = !hasPlate && Boolean(req.referenceFace?.bytes?.byteLength);
    const prompt = translateGeminiImagePrompt(req.brief, req.stylePresetId, {
      hasFace,
      hasReferencePlate: hasPlate,
    });
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      req.timeoutMs ?? this.config.timeoutMs ?? 90_000
    );

    const endTraffic = beginAiTraffic('image', modelId);
    try {
      const body: Record<string, unknown> = {
        model: modelId,
        prompt,
        // Hub plate only (default 160×240). Gateway maps to Gemini’s cheapest
        // supported tier for that aspect — do not upscale for parent preview.
        size: `${Math.max(1, req.size.w)}x${Math.max(1, req.size.h)}`,
      };
      if (hasPlate && req.referencePlate) {
        body.image = bytesToBase64(req.referencePlate.bytes);
        body.mime = req.referencePlate.mime || 'image/png';
      } else if (hasFace && req.referenceFace) {
        body.image = bytesToBase64(req.referenceFace.bytes);
        body.mime = req.referenceFace.mime || 'image/jpeg';
      }

      const endpoint = `${this.config.baseUrl}/images/generations`;
      evoDebug('gemini.fetch', {
        endpoint,
        model: modelId,
        size: body.size,
        hasFace,
        hasPlate,
        faceBytes: req.referenceFace?.bytes?.byteLength ?? 0,
        promptChars: prompt.length,
      });

      const res = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        evoDebug('gemini.http.error', {
          status: res.status,
          detail: detail.slice(0, 240),
        });
        if (isImageQuotaError(res.status, detail)) {
          throw new Error('gemini_image_quota');
        }
        throw new Error(`gemini_image_http_${res.status}`);
      }

      const json = (await res.json()) as {
        data?: Array<{ b64_json?: string; mime?: string }>;
      };
      const b64 = json.data?.[0]?.b64_json;
      if (!b64) {
        evoDebug('gemini.empty_response', { keys: Object.keys(json ?? {}) });
        throw new Error('gemini_image_empty_response');
      }
      // Chunked decode — Safari struggles with Uint8Array.from(atob(multi‑MB)).
      const bin = base64ToBytes(b64);
      const reported = String(json.data?.[0]?.mime ?? '').toLowerCase();
      const mime =
        reported === 'image/jpeg' ||
        reported === 'image/jpg' ||
        reported === 'image/webp' ||
        reported === 'image/png'
          ? reported === 'image/jpg'
            ? 'image/jpeg'
            : reported
          : detectRasterMime(bin) ?? 'image/png';
      evoDebug('gemini.decode.ok', {
        reportedMime: reported || null,
        mime,
        bytes: bin.byteLength,
        b64Chars: b64.length,
        magic: [...bin.slice(0, 4)],
      });
      endTraffic(true);
      return {
        pngOrWebp: bin,
        mime,
        meta: {
          providerId: this.providerId,
          modelId,
          latencyMs: Math.max(1, Date.now() - started),
          requestId: req.idempotencyKey,
        },
      };
    } catch (e) {
      evoDebug('gemini.fail', {
        error: e instanceof Error ? e.message : 'gemini_image_failed',
      });
      endTraffic(false, e instanceof Error ? e.message : 'gemini_image_failed');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
}
