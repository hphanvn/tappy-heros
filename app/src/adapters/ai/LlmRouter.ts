/**
 * Routes model aliases across providers with ordered fallbacks.
 */

import type {
  ILlmProvider,
  LlmCompletionRequest,
  LlmCompletionResult,
} from '../../domain/ports/ILlmProvider.js';

export class LlmRouter implements ILlmProvider {
  readonly providerId = 'router';

  constructor(private readonly providers: ILlmProvider[]) {
    if (providers.length === 0) {
      throw new Error('LlmRouter requires at least one provider');
    }
  }

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    for (const p of this.providers) {
      const r = await p.ping();
      if (r.ok) return { ok: true, detail: `${p.providerId}: ${r.detail ?? 'ok'}` };
    }
    return { ok: false, detail: 'All providers failed ping' };
  }

  async complete(req: LlmCompletionRequest): Promise<LlmCompletionResult> {
    let lastError: unknown;
    for (const p of this.providers) {
      try {
        const ping = await p.ping();
        if (!ping.ok) continue;
        return await p.complete(req);
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('All LLM providers failed');
  }
}
