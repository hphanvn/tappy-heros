import { describe, it, expect, vi } from 'vitest';
import { FakeLlmAdapter } from '../adapters/ai/FakeLlmAdapter.js';
import { FakeImageGenAdapter } from '../adapters/ai/image/FakeImageGenAdapter.js';
import { ClassKitAdapter } from '../adapters/ai/image/ClassKitAdapter.js';
import { ImageGenRouter } from '../adapters/ai/image/ImageGenRouter.js';
import { MemoryEvolutionMetrics } from '../adapters/ai/metrics/MemoryEvolutionMetrics.js';
import { FakeModerationAdapter } from '../adapters/ai/moderation/FakeModerationAdapter.js';
import { FakeTtsAdapter } from '../adapters/ai/tts/FakeTtsAdapter.js';
import { SyntheticThimg1Transcoder } from '../adapters/ai/transcode/SyntheticThimg1Transcoder.js';
import { normalizeTaskDefinition } from '../domain/entities/ChoreTask.js';
import {
  EvolutionOrchestrator,
  EvolutionService,
  buildShareWinPayload,
  resolveDefaultImageAlias,
  runSafetyGate,
  type TaskEvolutionState,
} from '../domain/evolution/index.js';

describe('Evolution E4 — moderation, metrics, share, kill-switch', () => {
  it('SafetyGate blocks face and allows kit-only recovery path', async () => {
    const mod = new FakeModerationAdapter();
    mod.blockNextImage = true;
    const gate = await runSafetyGate({
      moderation: mod,
      faceBytes: new Uint8Array([9, 9, 9]),
      questTitle: 'Clean room',
    });
    expect(gate.ok).toBe(false);
    if (!gate.ok) expect(gate.stage).toBe('face');
  });

  it('moderation face block → Class Kit READY + metrics', async () => {
    const metrics = new MemoryEvolutionMetrics();
    const mod = new FakeModerationAdapter();
    mod.blockNextImage = true;
    const orch = new EvolutionOrchestrator({
      llm: new FakeLlmAdapter(),
      image: new ImageGenRouter([new FakeImageGenAdapter(), new ClassKitAdapter()]),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
      moderation: mod,
      metrics,
    });
    const { manifest } = await orch.run({
      jobId: 'job-mod',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Clean room',
      faceBytes: new Uint8Array([1, 2, 3]),
      imageAlias: 'evo-face-25d',
      idempotencyKey: 'idem-mod',
    });
    expect(manifest.status).toBe('ready');
    expect(manifest.meta?.imageProviderId).toBe('classkit');
    expect(metrics.count('evo.moderation.blocked')).toBe(1);
    expect(metrics.count('evo.job.ready')).toBe(1);
    const ready = metrics.events.find((e) => e.name === 'evo.job.ready');
    expect(ready && ready.name === 'evo.job.ready' && ready.usedKitFallback).toBe(true);
  });

  it('approve/reject emit metrics', async () => {
    const metrics = new MemoryEvolutionMetrics();
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
      metrics,
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = vi.fn((_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    });
    let task = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'task-e4',
        householdId: 'hh-1',
        category: 'RESPONSIBILITY',
        title: 'Make bed',
        assignedChildIds: ['child-leo'],
        basePoints: 20,
      }),
      patchChild
    );
    await vi.waitFor(() => {
      expect(states.get('child-leo')?.status).toBe('awaiting_approval');
    });
    task = normalizeTaskDefinition({
      ...task,
      evolutionByChildId: { 'child-leo': states.get('child-leo')! },
    });
    task = svc.approve(task, 'child-leo', patchChild);
    expect(task.evolutionByChildId?.['child-leo']?.status).toBe('ready');
    expect(metrics.count('evo.approve')).toBe(1);

    // Reject path on a fresh awaiting state
    const awaiting = states.get('child-leo')!;
    const rejected = svc.reject(
      normalizeTaskDefinition({
        ...task,
        evolutionByChildId: {
          'child-leo': { ...awaiting, status: 'awaiting_approval' },
        },
      }),
      'child-leo',
      patchChild
    );
    expect(rejected.evolutionByChildId?.['child-leo']?.status).toBe('rejected');
    expect(metrics.count('evo.reject')).toBe(1);
  });

  it('buildShareWinPayload is Geared-only and refuses face paths', () => {
    const ok = buildShareWinPayload({
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Clean room',
      childNickname: 'Leo',
      evolution: {
        status: 'ready',
        updatedAt: 1,
        congratsLine: 'Nice work!',
        classLabel: 'Warrior',
        manifest: {
          schemaVersion: 1,
          status: 'ready',
          classId: 'WARRIOR',
          classLabel: 'Warrior',
          manifestVersion: 1,
          congratsLine: 'Nice work!',
          plate: { w: 160, h: 240, cf: 'RGB565' },
          assets: {
            l1: { url: 'https://cdn.kiddoji.com/evo/l1.bin', sha256: 'a', bytes: 1 },
            geared: { url: 'https://cdn.kiddoji.com/evo/geared.bin', sha256: 'b', bytes: 1 },
          },
        },
      },
    });
    expect(ok?.kind).toBe('geared');
    expect(ok?.url).toContain('geared.bin');
    expect(ok?.url).not.toMatch(/face/i);

    const face = buildShareWinPayload({
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Clean room',
      evolution: {
        status: 'ready',
        updatedAt: 1,
        manifest: {
          schemaVersion: 1,
          status: 'ready',
          classId: 'WARRIOR',
          classLabel: 'W',
          manifestVersion: 1,
          congratsLine: 'Ok',
          plate: { w: 160, h: 240, cf: 'RGB565' },
          assets: {
            l1: { url: 'https://cdn.kiddoji.com/evo/l1.bin', sha256: 'a', bytes: 1 },
            geared: {
              url: 'https://cdn.kiddoji.com/ephemeral/faces/raw.png',
              sha256: 'b',
              bytes: 1,
            },
          },
        },
      },
    });
    expect(face).toBeNull();
  });

  it('resolveDefaultImageAlias is Muse-primary; kill-switch forces kit-only', () => {
    expect(resolveDefaultImageAlias({})).toBe('evo-face-25d');
    expect(resolveDefaultImageAlias({ VITE_EVOLUTION_KIT_ONLY: '1' })).toBe('evo-kit-only');
    expect(resolveDefaultImageAlias({ EVOLUTION_KIT_ONLY: 'true' })).toBe('evo-kit-only');
  });
});
