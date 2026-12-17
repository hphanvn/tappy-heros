/**
 * DI factory — Muse Image primary + optional Gemini image + Class Kit fallback (arch §0.6).
 * Meta / Gemini LLM when VITE_COACH_* env present; else RulesClassAssigner.
 */

import { FakeLlmAdapter } from '../../adapters/ai/FakeLlmAdapter.js';
import { LlmRouter } from '../../adapters/ai/LlmRouter.js';
import {
  coachLlmConfigFromEnv,
  OpenAiCompatibleAdapter,
} from '../../adapters/ai/OpenAiCompatibleAdapter.js';
import { ClassKitAdapter } from '../../adapters/ai/image/ClassKitAdapter.js';
import {
  GeminiImageAdapter,
  geminiImageConfigFromEnv,
} from '../../adapters/ai/image/GeminiImageAdapter.js';
import { ImageGenRouter } from '../../adapters/ai/image/ImageGenRouter.js';
import {
  MuseImageAdapter,
  museImageConfigFromEnv,
} from '../../adapters/ai/image/MuseImageAdapter.js';
import { MemoryEvolutionMetrics } from '../../adapters/ai/metrics/MemoryEvolutionMetrics.js';
import { FakeModerationAdapter } from '../../adapters/ai/moderation/FakeModerationAdapter.js';
import {
  httpCdnObjectStoreFromEnv,
} from '../../adapters/ai/storage/HttpCdnObjectStore.js';
import { MemoryObjectStore } from '../../adapters/ai/storage/MemoryObjectStore.js';
import { StockCongratsTtsAdapter } from '../../adapters/ai/tts/StockCongratsTtsAdapter.js';
import { CanvasThimg1Transcoder } from '../../adapters/ai/transcode/CanvasThimg1Transcoder.js';
import type { IEvolutionMetrics } from '../ports/IEvolutionMetrics.js';
import type { ILlmProvider } from '../ports/ILlmProvider.js';
import type { IModerationProvider } from '../ports/IModerationProvider.js';
import type { IObjectStore } from '../ports/IObjectStore.js';
import { EvolutionService } from './EvolutionService.js';
import {
  assertProductionSafeProviderConfig,
  loadDefaultEvolutionProviderConfig,
  resolveDefaultImageAlias,
} from './providerConfig.js';

function createEvolutionLlm(): ILlmProvider | null {
  const cfg = coachLlmConfigFromEnv();
  const fake = new FakeLlmAdapter();
  if (!cfg) {
    // null → RulesClassAssigner only (deterministic, offline-safe)
    return null;
  }
  // aliasModels come from coachLlmConfigFromEnv (Gemini when VITE_COACH_LLM_PROVIDER=gemini)
  return new LlmRouter([new OpenAiCompatibleAdapter(cfg), fake]);
}

export interface CreateEvolutionServiceOptions {
  moderation?: IModerationProvider | null;
  metrics?: IEvolutionMetrics | null;
}

export function createEvolutionService(
  opts: CreateEvolutionServiceOptions = {}
): EvolutionService {
  const providerCfg = loadDefaultEvolutionProviderConfig();
  assertProductionSafeProviderConfig(providerCfg);

  // Gemini (face→role when avatar present) → Muse → ClassKit.
  // No FakeImage in production — it silently “succeeds” with stub art.
  const muse = new MuseImageAdapter(museImageConfigFromEnv());
  const geminiImage = new GeminiImageAdapter(geminiImageConfigFromEnv());
  const image = new ImageGenRouter(
    [geminiImage, muse, new ClassKitAdapter()],
    ['evo-face-25d', 'evo-kit-only']
  );

  // Prefer real R2 CDN when voice/evo upload env is set — hub HTTPS-GETs these URLs.
  // Offline / unit tests keep MemoryObjectStore (fake cdn.kiddoji.com host, bytes in RAM).
  const cdnStore = httpCdnObjectStoreFromEnv();
  const objectStore: IObjectStore = cdnStore ?? new MemoryObjectStore();
  const cdnBaseUrl = cdnStore
    ? (import.meta.env.VITE_EVO_CDN_PUBLIC_BASE as string | undefined)?.trim() ||
      (import.meta.env.VITE_VOICE_CDN_PUBLIC_BASE as string | undefined)?.trim() ||
      'https://cdn.kiddoji.com'
    : undefined;

  return new EvolutionService({
    llm: createEvolutionLlm(),
    image,
    // Stock cheer WAVs ("Good job!", "Well done!", …) — not free-form generative speech.
    tts: new StockCongratsTtsAdapter(),
    // Canvas decodes Muse/Gemini PNG→THIMG1; falls back to synthetic without DOM.
    transcoder: new CanvasThimg1Transcoder(),
    moderation: opts.moderation ?? new FakeModerationAdapter(),
    metrics: opts.metrics ?? new MemoryEvolutionMetrics(),
    objectStore,
    defaultImageAlias: resolveDefaultImageAlias(),
    cdnBaseUrl,
  });
}
