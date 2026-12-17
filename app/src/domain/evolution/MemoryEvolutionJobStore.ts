/**
 * In-memory job store for unit tests — models face purge invariants (EV-P-*).
 */

export type EvolutionJobStatus =
  | 'queued'
  | 'running'
  | 'ready'
  | 'failed'
  | 'rejected';

export interface EvolutionJobRecord {
  jobId: string;
  status: EvolutionJobStatus;
  householdId: string;
  childId: string;
  questId: string;
  faceBytes?: Uint8Array;
  facePurgedAt?: number;
  createdAt: number;
  updatedAt: number;
  manifestJson?: string;
  error?: string;
}

export class MemoryEvolutionJobStore {
  private jobs = new Map<string, EvolutionJobRecord>();

  create(job: EvolutionJobRecord): void {
    this.jobs.set(job.jobId, { ...job });
  }

  get(jobId: string): EvolutionJobRecord | null {
    const j = this.jobs.get(jobId);
    return j ? { ...j, faceBytes: j.faceBytes } : null;
  }

  update(jobId: string, patch: Partial<EvolutionJobRecord>): void {
    const cur = this.jobs.get(jobId);
    if (!cur) throw new Error(`unknown job ${jobId}`);
    this.jobs.set(jobId, { ...cur, ...patch, updatedAt: Date.now() });
  }

  /** Terminal path — always strip face (EV-P-01/02). */
  purgeFace(jobId: string): void {
    const cur = this.jobs.get(jobId);
    if (!cur) return;
    delete cur.faceBytes;
    cur.facePurgedAt = Date.now();
    cur.updatedAt = cur.facePurgedAt;
    this.jobs.set(jobId, cur);
  }

  listFaceRetainingJobs(): EvolutionJobRecord[] {
    return [...this.jobs.values()].filter((j) => j.faceBytes && j.faceBytes.byteLength > 0);
  }
}
