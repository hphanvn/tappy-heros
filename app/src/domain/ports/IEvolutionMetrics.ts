/**
 * Evolution observability sink — alias mislabels / funnel metrics (E4).
 * Never carries face bytes or PII.
 */

export type EvolutionMetricEvent =
  | {
      name: 'evo.job.started';
      jobId: string;
      householdId: string;
      childId: string;
      questId: string;
      imageAlias: string;
    }
  | {
      name: 'evo.job.ready';
      jobId: string;
      latencyMs: number;
      assigner: 'LLM' | 'RULES';
      imageProviderId?: string;
      usedKitFallback?: boolean;
    }
  | {
      name: 'evo.job.failed';
      jobId: string;
      latencyMs: number;
      errorCode: string;
    }
  | {
      name: 'evo.moderation.blocked';
      jobId: string;
      stage: 'face' | 'text' | 'image';
      reason?: string;
    }
  | {
      name: 'evo.approve';
      jobId?: string;
      childId: string;
      questId: string;
    }
  | {
      name: 'evo.reject';
      jobId?: string;
      childId: string;
      questId: string;
    }
  | {
      name: 'evo.regenerate';
      jobId?: string;
      childId: string;
      questId: string;
    }
  | {
      name: 'evo.daily_outfit';
      jobId?: string;
      childId: string;
      questId: string;
    }
  | {
      name: 'evo.share.prepared';
      childId: string;
      questId: string;
      assetKind: 'geared';
    }
  | {
      name: 'evo.share.exported';
      childId: string;
      questId: string;
      channel: 'instagram' | 'whatsapp' | 'system';
    };

export interface IEvolutionMetrics {
  readonly sinkId: string;
  record(event: EvolutionMetricEvent): void;
}
