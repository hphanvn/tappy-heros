import { describe, it, expect } from 'vitest';
import { FakeLlmAdapter } from '../adapters/ai/FakeLlmAdapter.js';
import { ClassKitAdapter } from '../adapters/ai/image/ClassKitAdapter.js';
import { MemoryObjectStore } from '../adapters/ai/storage/MemoryObjectStore.js';
import { FakeTtsAdapter } from '../adapters/ai/tts/FakeTtsAdapter.js';
import { SyntheticThimg1Transcoder } from '../adapters/ai/transcode/SyntheticThimg1Transcoder.js';
import { EvolutionOrchestrator } from '../domain/evolution/index.js';

describe('Evolution object store publish', () => {
  it('publishes L1/Geared/WAV and uses returned CDN URLs in manifest', async () => {
    const objects = new MemoryObjectStore('https://cdn.test');
    const orch = new EvolutionOrchestrator({
      llm: new FakeLlmAdapter(),
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
      objectStore: objects,
    });
    const { manifest, previewDataUrl } = await orch.run({
      jobId: 'job-cdn',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Tidy',
      imageAlias: 'evo-kit-only',
      idempotencyKey: 'idem-cdn',
    });
    expect(manifest.assets.l1.url).toContain('https://cdn.test/evo/hh-1/c1/q1/v1/l1.bin');
    expect(manifest.assets.geared.url).toContain('geared.bin');
    expect(manifest.assets.congratsWav?.url).toContain('congrats.wav');
    expect(objects.get('evo/hh-1/c1/q1/v1/l1.bin')?.bytes.byteLength).toBeGreaterThan(100);
    expect(objects.get('evo/hh-1/c1/q1/v1/congrats.wav')?.contentType).toBe('audio/wav');
    // Parent look on CDN so homescreen can load it after companion MQTT strip.
    const previewObj =
      objects.get('evo/hh-1/c1/q1/v1/preview.png') ??
      objects.get('evo/hh-1/c1/q1/v1/preview.jpg');
    expect(previewObj?.bytes.byteLength).toBeGreaterThan(16);
    expect(previewDataUrl).toMatch(/^https:\/\/cdn\.test\/evo\/hh-1\/c1\/q1\/v1\/preview\.(png|jpg)$/);
  });
});
