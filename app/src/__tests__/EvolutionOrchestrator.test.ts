import { describe, it, expect } from 'vitest';
import { FakeLlmAdapter } from '../adapters/ai/FakeLlmAdapter.js';
import { FakeImageGenAdapter } from '../adapters/ai/image/FakeImageGenAdapter.js';
import { ClassKitAdapter } from '../adapters/ai/image/ClassKitAdapter.js';
import { ImageGenRouter } from '../adapters/ai/image/ImageGenRouter.js';
import { FakeTtsAdapter } from '../adapters/ai/tts/FakeTtsAdapter.js';
import { SyntheticThimg1Transcoder } from '../adapters/ai/transcode/SyntheticThimg1Transcoder.js';
import {
  EvolutionOrchestrator,
  MemoryEvolutionJobStore,
  toEvolutionSyncWire,
  validateThimg1,
  parseClassAssignmentJson,
  MAX_CONGRATS_LINE,
  assignmentFromReservedClassLabel,
} from '../domain/evolution/index.js';

function buildOrchestrator(opts?: {
  llm?: FakeLlmAdapter | null;
  imageFail?: boolean;
  useKitRouter?: boolean;
  store?: MemoryEvolutionJobStore;
}) {
  const llm = opts?.llm === null ? null : opts?.llm ?? new FakeLlmAdapter();
  const fakeImage = new FakeImageGenAdapter();
  if (opts?.imageFail) fakeImage.failNext = true;
  const image = opts?.useKitRouter
    ? new ImageGenRouter([fakeImage, new ClassKitAdapter()])
    : fakeImage;
  return new EvolutionOrchestrator({
    llm,
    image,
    tts: new FakeTtsAdapter(),
    transcoder: new SyntheticThimg1Transcoder(),
    jobStore: opts?.store,
    cdnBaseUrl: 'https://cdn.kiddoji.com/evo/test/child/quest/v1',
  });
}

describe('EvolutionOrchestrator (EV-U / EV-P)', () => {
  it('EV-U-01 FakeLlm + FakeImage + FakeTts → valid EvolutionManifest', async () => {
    const orch = buildOrchestrator();
    const { manifest, previewDataUrl } = await orch.run({
      jobId: 'job1',
      householdId: 'hh-1',
      childId: 'child-leo',
      questId: 'q1',
      questTitle: 'Clean the playroom',
      categoryHint: 'chores_cleaning',
      idempotencyKey: 'idem-1',
    });
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.status).toBe('ready');
    expect(manifest.classId).toBe('WARRIOR');
    expect(manifest.plate.cf).toBe('RGB565A8');
    expect(manifest.congratsLine.length).toBeLessThanOrEqual(MAX_CONGRATS_LINE);
    expect(manifest.assets.l1.url.startsWith('https://')).toBe(true);
    expect(previewDataUrl).toMatch(/^data:image\/png;base64,/);
    const wire = toEvolutionSyncWire(manifest);
    expect(wire.schema_version).toBe(1);
    expect(wire.assets?.l1.sha256.length).toBeGreaterThanOrEqual(16);
  });

  it('EV-U-03 image alias fallback to ClassKit yields READY and purges face', async () => {
    const face = new Uint8Array([1, 2, 3, 4]);
    const store = new MemoryEvolutionJobStore();
    const fake = new FakeImageGenAdapter();
    fake.failNext = true;
    const kitOrch = new EvolutionOrchestrator({
      llm: new FakeLlmAdapter(),
      image: new ImageGenRouter([fake, new ClassKitAdapter()]),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
      jobStore: store,
    });
    const { manifest } = await kitOrch.run({
      jobId: 'job-kit',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Read a book',
      categoryHint: 'reading',
      faceBytes: face,
      imageAlias: 'evo-face-25d',
      idempotencyKey: 'idem-kit',
    });
    expect(manifest.status).toBe('ready');
    expect(manifest.meta?.imageProviderId).toBe('classkit');
    expect(store.get('job-kit')?.faceBytes).toBeUndefined();
    expect(store.get('job-kit')?.facePurgedAt).toBeTypeOf('number');
  });

  it('EV-U-04 invalid LLM class JSON → RulesClassAssigner', async () => {
    const llm = new FakeLlmAdapter();
    llm.returnInvalidEvoClass = true;
    const orch = buildOrchestrator({ llm });
    const { manifest } = await orch.run({
      jobId: 'job-rules',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      idempotencyKey: 'idem-rules',
    });
    expect(manifest.meta?.assigner).toBe('RULES');
    expect(manifest.classId).toBe('ALCHEMIST');
  });

  it('parent custom character prompt overrides auto career briefs', async () => {
    const orch = buildOrchestrator({ llm: null });
    const { manifest } = await orch.run({
      jobId: 'job-parent',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      parentPrompt: 'a joyful ballet astronaut with sparkly boots',
      idempotencyKey: 'idem-parent',
    });
    expect(manifest.classLabel).toBe('Custom');
    expect(manifest.congratsLine).toMatch(/Love this look/i);
  });

  it('petSpeciesId does not force Arena Sunny as the quest pet label', async () => {
    const orch = buildOrchestrator({ llm: null });
    const { manifest } = await orch.run({
      jobId: 'job-no-sunny',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Brush teeth',
      categoryHint: 'hygiene',
      petSpeciesId: 'happy_quokka',
      reservedClassLabel: 'Bubble Otter',
      idempotencyKey: 'idem-no-sunny',
    });
    expect(manifest.classLabel).toBe('Bubble Otter');
    expect(manifest.classLabel.toLowerCase()).not.toBe('sunny');
  });

  it('assignmentFromReservedClassLabel honors the reserved unique pet', () => {
    const a = assignmentFromReservedClassLabel('Fluffy Corgi', 'Make bed', 'chores_cleaning');
    expect(a.classLabel).toBe('Fluffy Corgi');
    expect(a.assigner).toBe('RULES');
  });

  it('EV-U-05 congrats overflow / emoji clamped', () => {
    const long = '🎉'.repeat(40) + 'A'.repeat(80);
    const parsed = parseClassAssignmentJson(
      {
        class_id: 'MAGE',
        class_label: 'Scholar Extra Long Name',
        gear_motif: 'staff',
        environment_before: 'a',
        environment_after: 'b',
        congrats_line: long,
        image_brief_l1: 'brief l1',
        image_brief_geared: 'brief geared',
      },
      { promptPackId: 'evo_class_v1', assigner: 'LLM' }
    );
    expect(parsed.congratsLine.length).toBeLessThanOrEqual(MAX_CONGRATS_LINE);
    expect(parsed.classLabel.length).toBeLessThanOrEqual(16);
  });

  it('EV-U-06 rejects Midjourney weight syntax in briefs', () => {
    expect(() =>
      parseClassAssignmentJson(
        {
          class_id: 'WARRIOR',
          class_label: 'Knight',
          gear_motif: 'g',
          environment_before: 'a',
          environment_after: 'b',
          congrats_line: 'ok',
          image_brief_l1: 'hero --v 6 ::2',
          image_brief_geared: 'geared',
        },
        { promptPackId: 'evo_class_v1', assigner: 'LLM' }
      )
    ).toThrow(/vendor weight/);
  });

  it('EV-U-07 idempotency key reused → stable CDN path for same job inputs', async () => {
    const orch = buildOrchestrator();
    const input = {
      jobId: 'job-idem',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Tidy toys',
      idempotencyKey: 'same-key',
    };
    const { manifest: a } = await orch.run(input);
    const { manifest: b } = await orch.run({ ...input, jobId: 'job-idem-2' });
    expect(a.assets.l1.url).toBe(b.assets.l1.url);
  });

  it('EV-U-09 enqueue returns in <2s without awaiting Muse', async () => {
    const orch = buildOrchestrator();
    const t0 = Date.now();
    const { jobId, acceptedAt, run } = orch.enqueue({
      jobId: 'job-fast',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Make bed',
      idempotencyKey: 'fast',
    });
    const enqueueMs = Date.now() - t0;
    expect(jobId).toBe('job-fast');
    expect(acceptedAt).toBeGreaterThan(0);
    expect(enqueueMs).toBeLessThan(2000);
    const { manifest } = await run;
    expect(manifest.status).toBe('ready');
  });

  it('EV-P-01/02 face purged on READY and FAILED', async () => {
    const store = new MemoryEvolutionJobStore();
    const face = new Uint8Array([9, 9, 9]);
    const okOrch = buildOrchestrator({ store });
    await okOrch.run({
      jobId: 'p-ok',
      householdId: 'hh-1',
      childId: 'c1',
      questId: 'q1',
      questTitle: 'Quest',
      faceBytes: face,
      idempotencyKey: 'p1',
    });
    expect(store.get('p-ok')?.faceBytes).toBeUndefined();
    expect(store.listFaceRetainingJobs()).toHaveLength(0);

    const failImage = new FakeImageGenAdapter();
    failImage.failAlways = true;
    // No ClassKit in chain — kit retry still hits Fake → failed; face must purge.
    const failStore = new MemoryEvolutionJobStore();
    const failOrch = new EvolutionOrchestrator({
      llm: new FakeLlmAdapter(),
      image: failImage,
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
      jobStore: failStore,
    });
    await expect(
      failOrch.run({
        jobId: 'p-fail',
        householdId: 'hh-1',
        childId: 'c1',
        questId: 'q1',
        questTitle: 'Quest',
        faceBytes: new Uint8Array([1]),
        idempotencyKey: 'p2',
      })
    ).rejects.toThrow();
    expect(failStore.get('p-fail')?.faceBytes).toBeUndefined();
    expect(failStore.get('p-fail')?.status).toBe('failed');
    expect(failStore.get('p-fail')?.facePurgedAt).toBeTypeOf('number');
  });

  it('transcoder output validates as THIMG1', async () => {
    const t = new SyntheticThimg1Transcoder();
    const bin = await t.toThimg1(new Uint8Array([1]), { w: 16, h: 16, cf: 'RGB565' });
    const header = validateThimg1(bin);
    expect(header.width).toBe(16);
    expect(header.height).toBe(16);
  });
});
