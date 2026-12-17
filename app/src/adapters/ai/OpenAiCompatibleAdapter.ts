/**
 * OpenAI-compatible Chat Completions adapter (OpenAI, Azure, Gemini gateway, local proxies).
 * Prefer pointing VITE_COACH_LLM_BASE_URL at a server-side gateway in production.
 */

import type {
  ILlmProvider,
  LlmCompletionRequest,
  LlmCompletionResult,
  LlmModelAlias,
} from '../../domain/ports/ILlmProvider.js';
import { beginAiTraffic } from './aiTraffic.js';
import {
  DEFAULT_LLM_ALIAS_MODELS,
  resolveLlmAliasModels,
} from './geminiModels.js';

export interface OpenAiCompatibleConfig {
  baseUrl: string;
  apiKey: string;
  /** Map logical aliases → concrete model ids */
  aliasModels?: Partial<Record<LlmModelAlias, string>>;
  defaultModel?: string;
}

const DEFAULT_ALIAS: Record<LlmModelAlias, string> = DEFAULT_LLM_ALIAS_MODELS;

export class OpenAiCompatibleAdapter implements ILlmProvider {
  readonly providerId = 'openai-compatible';

  constructor(private readonly config: OpenAiCompatibleConfig) {}

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    if (!this.config.baseUrl || !this.config.apiKey) {
      return { ok: false, detail: 'Missing baseUrl or apiKey' };
    }
    return { ok: true, detail: this.config.baseUrl };
  }

  async complete(req: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const started = Date.now();
    const model =
      this.config.aliasModels?.[req.modelAlias] ||
      DEFAULT_ALIAS[req.modelAlias] ||
      this.config.defaultModel ||
      'gpt-4o-mini';

    const body: Record<string, unknown> = {
      model,
      messages: req.messages,
      temperature: req.temperature ?? 0.4,
      max_tokens: req.maxOutputTokens ?? 1200,
    };

    if (req.responseFormat?.type === 'json_schema') {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: req.responseFormat.jsonSchema.name,
          schema: req.responseFormat.jsonSchema.schema,
          strict: req.responseFormat.jsonSchema.strict ?? false,
        },
      };
    }

    const base = this.config.baseUrl.replace(/\/$/, '');
    const url = base.endsWith('/chat/completions')
      ? base
      : `${base}/chat/completions`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), req.timeoutMs ?? 30000);
    const endTraffic = beginAiTraffic('llm', model);
    let settled = false;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`LLM HTTP ${res.status}: ${errText.slice(0, 200)}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = data.choices?.[0]?.message?.content ?? '';
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
      settled = true;
      endTraffic(true);
      return {
        text,
        json,
        meta: {
          providerId: this.providerId,
          modelId: model,
          latencyMs: Math.max(1, Date.now() - started),
          inputTokens: data.usage?.prompt_tokens,
          outputTokens: data.usage?.completion_tokens,
          requestId: req.idempotencyKey,
        },
      };
    } catch (e) {
      if (!settled) endTraffic(false, e instanceof Error ? e.message : 'llm_failed');
      if (e instanceof Error) {
        const friendly = coachLlmNetworkErrorMessage(e);
        if (friendly !== e.message) throw new Error(friendly);
      }
      throw e;
    } finally {
      clearTimeout(timeout);
    }
  }
}

/**
 * Production misconfig: VITE_COACH_LLM_BASE_URL was set to the PWA Worker
 * (`tappy-heroes.<account>.workers.dev`) which has no /chat/completions → Safari
 * “Load failed”. Remap to the Gemini gateway on the same account subdomain.
 */
export function normalizeCoachLlmBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/$/, '');
  try {
    const u = new URL(trimmed);
    const m = /^tappy-heroes\.(.+)$/i.exec(u.hostname);
    if (m) {
      return `https://tappyheroes-gemini-gateway.${m[1]}/v1`;
    }
  } catch {
    /* keep original */
  }
  return trimmed;
}

/** Parent-friendly message for Safari/WebKit fetch failures. */
export function coachLlmNetworkErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const lower = raw.toLowerCase();
  if (
    lower === 'load failed' ||
    lower === 'failed to fetch' ||
    lower.includes('networkerror') ||
    lower.includes('network request failed')
  ) {
    return 'Can’t reach the AI gateway. Check VITE_COACH_LLM_BASE_URL points at tappyheroes-gemini-gateway (not tappy-heroes).';
  }
  return raw || 'AI request failed';
}

export function coachLlmConfigFromEnv(
  env?: Record<string, string | undefined>
): OpenAiCompatibleConfig | null {
  const read = (key: string): string => {
    if (env) return String(env[key] ?? '').trim();
    if (typeof import.meta === 'undefined') return '';
    const v = (import.meta.env as Record<string, unknown> | undefined)?.[key];
    return typeof v === 'string' ? v.trim() : '';
  };
  const baseUrlRaw = read('VITE_COACH_LLM_BASE_URL');
  const apiKey = read('VITE_COACH_LLM_API_KEY');
  if (!baseUrlRaw || !apiKey) return null;
  return {
    baseUrl: normalizeCoachLlmBaseUrl(baseUrlRaw),
    apiKey,
    aliasModels: resolveLlmAliasModels(env),
  };
}
