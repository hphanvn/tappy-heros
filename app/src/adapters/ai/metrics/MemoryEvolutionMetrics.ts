import type {
  EvolutionMetricEvent,
  IEvolutionMetrics,
} from '../../../domain/ports/IEvolutionMetrics.js';

/** In-memory metrics sink for tests + local Funnel inspection. */
export class MemoryEvolutionMetrics implements IEvolutionMetrics {
  readonly sinkId = 'memory-metrics';
  readonly events: EvolutionMetricEvent[] = [];

  record(event: EvolutionMetricEvent): void {
    this.events.push(event);
  }

  count(name: EvolutionMetricEvent['name']): number {
    return this.events.filter((e) => e.name === name).length;
  }

  clear(): void {
    this.events.length = 0;
  }
}
