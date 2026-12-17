import type { EvoTtsAlias } from '../evolution/types.js';

export interface ITtsProvider {
  readonly providerId: string;
  synthesize(req: {
    modelAlias: EvoTtsAlias;
    text: string;
    locale: string;
    idempotencyKey: string;
  }): Promise<{ wav16kMono: Uint8Array; meta: { providerId: string; modelId: string } }>;
}
