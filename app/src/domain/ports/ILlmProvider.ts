/**
 * Provider-agnostic LLM port — domain never imports vendor SDKs.
 */

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmJsonSchema {
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
}

export type LlmModelAlias =
  | 'coach-fast'
  | 'coach-strong'
  | 'coach-local'
  | 'evo-class-fast'
  | 'evo-class-strong'
  | 'evo-class-local';

export interface LlmCompletionRequest {
  modelAlias: LlmModelAlias;
  messages: LlmMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  responseFormat?: { type: 'json_schema'; jsonSchema: LlmJsonSchema };
  idempotencyKey: string;
  timeoutMs?: number;
}

export interface LlmProviderCallMeta {
  providerId: string;
  modelId: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  requestId: string;
}

export interface LlmCompletionResult {
  text: string;
  json?: unknown;
  meta: LlmProviderCallMeta;
}

export interface ILlmProvider {
  readonly providerId: string;
  complete(req: LlmCompletionRequest): Promise<LlmCompletionResult>;
  ping(): Promise<{ ok: boolean; detail?: string }>;
}
