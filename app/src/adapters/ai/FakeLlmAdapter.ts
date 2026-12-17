/**
 * Deterministic LLM stub for tests and offline Coach / Evolution.
 */

import type {
  ILlmProvider,
  LlmCompletionRequest,
  LlmCompletionResult,
  LlmModelAlias,
} from '../../domain/ports/ILlmProvider.js';

export class FakeLlmAdapter implements ILlmProvider {
  readonly providerId = 'mock';
  /** When set, complete() throws once then clears (repair → Rules path). */
  failNext = false;
  /** Force invalid JSON schema payload for Evolution class assign. */
  returnInvalidEvoClass = false;
  lastAlias: LlmModelAlias | null = null;

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    return { ok: true, detail: 'FakeLlmAdapter' };
  }

  async complete(req: LlmCompletionRequest): Promise<LlmCompletionResult> {
    const started = Date.now();
    this.lastAlias = req.modelAlias;

    if (this.failNext) {
      this.failNext = false;
      throw new Error('fake llm failure');
    }

    let payload: unknown;
    if (String(req.modelAlias).startsWith('evo-class')) {
      if (this.returnInvalidEvoClass) {
        payload = { class_id: 'NOT_A_CLASS', congrats_line: 'x' };
      } else {
        payload = {
          class_id: 'WARRIOR',
          class_label: 'Knight',
          gear_motif: 'glowing feather-duster sword and pot-lid shield',
          environment_before: 'messy playroom',
          environment_after: 'tidy playroom',
          congrats_line: 'Featherblade ready!',
          image_brief_l1: '2.5D kid hero casual clothes messy playroom face-preserving',
          image_brief_geared: '2.5D kid hero knight feather-duster sword tidy playroom',
        };
      }
    } else {
      payload = {
        ok: true,
        echoAlias: req.modelAlias,
        note: 'Use RulesCurriculumPlanner for real packs in Phase A',
      };
    }

    return {
      text: JSON.stringify(payload),
      json: payload,
      meta: {
        providerId: this.providerId,
        modelId: 'fake-coach-v1',
        latencyMs: Math.max(1, Date.now() - started),
        requestId: req.idempotencyKey,
      },
    };
  }
}
