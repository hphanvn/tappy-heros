import { describe, it, expect, vi } from 'vitest';
import { normalizeTaskDefinition } from '../domain/entities/ChoreTask.js';
import {
  EvolutionService,
  activeQuestPetsAreUniqueForChild,
  duplicateActiveQuestPetLabels,
  evolutionSyncFragmentForChild,
  usedClassLabelsForChild,
  type TaskEvolutionState,
} from '../domain/evolution/index.js';
import { FakeLlmAdapter } from '../adapters/ai/FakeLlmAdapter.js';
import { ClassKitAdapter } from '../adapters/ai/image/ClassKitAdapter.js';
import { FakeImageGenAdapter } from '../adapters/ai/image/FakeImageGenAdapter.js';
import { FakeTtsAdapter } from '../adapters/ai/tts/FakeTtsAdapter.js';
import { SyntheticThimg1Transcoder } from '../adapters/ai/transcode/SyntheticThimg1Transcoder.js';

function sampleTask() {
  return normalizeTaskDefinition({
    id: 'task-evo-1',
    householdId: 'hh-1',
    category: 'RESPONSIBILITY',
    title: 'Clean the playroom',
    assignedChildIds: ['child-leo', 'child-mia'],
    basePoints: 40,
  });
}

describe('EvolutionService + sync wire', () => {
  it('beginForTask marks generating then awaiting_approval per child', async () => {
    const svc = new EvolutionService({
      llm: null, // Rules path
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = vi.fn((taskId: string, childId: string, state: TaskEvolutionState) => {
      expect(taskId).toBe('task-evo-1');
      states.set(childId, state);
    });

    const begun = svc.beginForTask(sampleTask(), patchChild);
    expect(begun.evolutionByChildId?.['child-leo']?.status).toBe('generating');
    expect(begun.evolutionByChildId?.['child-mia']?.status).toBe('generating');

    await vi.waitFor(() => {
      expect(states.get('child-leo')?.status).toBe('awaiting_approval');
      expect(states.get('child-mia')?.status).toBe('awaiting_approval');
    });

    expect(['WARRIOR', 'MAGE', 'ALCHEMIST']).toContain(states.get('child-leo')?.classId);
    expect(states.get('child-leo')?.classLabel?.length).toBeGreaterThan(0);
    expect(states.get('child-leo')?.manifest?.assets.l1.url).toMatch(/^https:\/\//);
    expect(states.get('child-leo')?.previewDataUrl).toMatch(/^data:image\/png;base64,/);
    // Multi-kid quests: each assignee gets their own preview image.
    expect(states.get('child-mia')?.previewDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(states.get('child-mia')?.jobId).not.toBe(states.get('child-leo')?.jobId);
  });

  it('beginForTask starts art only for newly assigned kids (keeps ready looks)', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    let task = normalizeTaskDefinition({
      id: 'task-multi',
      title: 'Clean room',
      category: 'RESPONSIBILITY',
      assignedChildIds: ['child-leo'],
      evolutionByChildId: {
        'child-leo': {
          status: 'ready',
          jobId: 'old-leo',
          classLabel: 'Firefighter',
          updatedAt: 1,
          previewDataUrl: 'data:image/png;base64,aaa',
        },
      },
    });
    task = svc.beginForTask(
      normalizeTaskDefinition({
        ...task,
        assignedChildIds: ['child-leo', 'child-mia'],
      }),
      patchChild,
      { livingChildIds: ['child-leo', 'child-mia'] }
    );
    expect(task.evolutionByChildId?.['child-leo']?.status).toBe('ready');
    expect(task.evolutionByChildId?.['child-leo']?.jobId).toBe('old-leo');
    expect(task.evolutionByChildId?.['child-mia']?.status).toBe('generating');
    await vi.waitFor(() => expect(states.get('child-mia')?.status).toBe('awaiting_approval'));
    expect(states.get('child-mia')?.previewDataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('approve promotes to ready; sync fragment includes assets only then', async () => {
    const svc = new EvolutionService({
      llm: new FakeLlmAdapter(),
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    let task = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'task-1',
        title: 'Brush teeth',
        category: 'HYGIENE',
        assignedChildIds: ['child-leo'],
      }),
      patchChild
    );
    await vi.waitFor(() => expect(states.get('child-leo')?.status).toBe('awaiting_approval'));
    task = normalizeTaskDefinition({
      ...task,
      evolutionByChildId: { 'child-leo': states.get('child-leo')! },
    });

    // Pending looks stay local — no evolution fragment until parent approves.
    const pendingWire = evolutionSyncFragmentForChild(
      task.evolutionByChildId!['child-leo']
    );
    expect(pendingWire).toBeUndefined();

    task = svc.approve(task, 'child-leo', patchChild);
    expect(task.evolutionByChildId?.['child-leo']?.status).toBe('ready');
    const readyWire = evolutionSyncFragmentForChild(task.evolutionByChildId!['child-leo']);
    expect(readyWire?.status).toBe('ready');
    expect(readyWire?.assets?.l1.url).toMatch(/^https:\/\//);
    expect(readyWire?.assets?.geared.sha256.length).toBeGreaterThanOrEqual(16);
  });

  it('reject clears manifest from durable state', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    let task = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'task-2',
        title: 'Read',
        category: 'ACADEMIC',
        assignedChildIds: ['c1'],
      }),
      patchChild
    );
    await vi.waitFor(() => expect(states.get('c1')?.status).toBe('awaiting_approval'));
    task = normalizeTaskDefinition({
      ...task,
      evolutionByChildId: { c1: states.get('c1')! },
    });
    task = svc.reject(task, 'c1', patchChild);
    expect(task.evolutionByChildId?.c1?.status).toBe('rejected');
    expect(task.evolutionByChildId?.c1?.manifest).toBeUndefined();
    // Rejected art yields no evolution fragment — HouseholdQuestSync omits the quest row.
    expect(evolutionSyncFragmentForChild(task.evolutionByChildId?.c1)).toBeUndefined();

    // Collapsing / beginForTask again must not restart Muse after Reject.
    const again = svc.beginForTask(task, patchChild);
    expect(again.evolutionByChildId?.c1?.status).toBe('rejected');
  });

  it('regenerate restarts a job after awaiting_approval (Try another)', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    let task = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'task-regen',
        title: 'Make bed',
        category: 'RESPONSIBILITY',
        assignedChildIds: ['c1'],
      }),
      patchChild
    );
    await vi.waitFor(() => expect(states.get('c1')?.status).toBe('awaiting_approval'));
    task = normalizeTaskDefinition({
      ...task,
      evolutionByChildId: { c1: states.get('c1')! },
    });
    const firstJob = task.evolutionByChildId!.c1!.jobId;

    task = svc.regenerate(task, 'c1', patchChild);
    expect(task.evolutionByChildId?.c1?.status).toBe('generating');
    expect(task.evolutionByChildId?.c1?.jobId).not.toBe(firstJob);

    await vi.waitFor(() => expect(states.get('c1')?.status).toBe('awaiting_approval'));
    expect(states.get('c1')?.manifest?.assets.l1.url).toMatch(/^https:\/\//);
  });

  it('regenerate skips the previous classLabel when try-another runs', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    let task = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'task-no-repeat',
        title: 'Brush teeth',
        category: 'HYGIENE',
        assignedChildIds: ['c1'],
      }),
      patchChild
    );
    await vi.waitFor(() => expect(states.get('c1')?.status).toBe('awaiting_approval'));
    task = normalizeTaskDefinition({
      ...task,
      evolutionByChildId: { c1: states.get('c1')! },
    });
    const firstLabel = task.evolutionByChildId!.c1!.classLabel!;
    expect(firstLabel.length).toBeGreaterThan(0);

    task = svc.regenerate(task, 'c1', patchChild, {
      excludeClassLabels: usedClassLabelsForChild([task], 'c1'),
    });
    await vi.waitFor(() => expect(states.get('c1')?.status).toBe('awaiting_approval'));
    expect(states.get('c1')?.classLabel?.toLowerCase()).not.toBe(firstLabel.toLowerCase());
  });

  it('usedClassLabelsForChild collects unique labels across quests', () => {
    const labels = usedClassLabelsForChild(
      [
        {
          evolutionByChildId: {
            c1: { classLabel: 'Dentist' },
            c2: { classLabel: 'Chef' },
          },
        },
        {
          evolutionByChildId: {
            c1: { classLabel: 'Firefighter' },
          },
        },
        {
          evolutionByChildId: {
            c1: { classLabel: 'dentist' },
          },
        },
      ],
      'c1'
    );
    expect(labels).toEqual(['Dentist', 'Firefighter']);
  });

  it('beginForTask reserves a unique pet per active quest (not Arena Sunny)', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const statesA = new Map<string, TaskEvolutionState>();
    const statesB = new Map<string, TaskEvolutionState>();
    const patchA = (_t: string, childId: string, state: TaskEvolutionState) => {
      statesA.set(childId, state);
    };
    const patchB = (_t: string, childId: string, state: TaskEvolutionState) => {
      statesB.set(childId, state);
    };

    let taskA = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'quest-a',
        title: 'Brush teeth',
        category: 'HYGIENE',
        assignedChildIds: ['c1'],
      }),
      patchA,
      {
        excludeClassLabelsByChild: { c1: [] },
        // Same Arena pet for both quests — must NOT force both labels to Sunny.
        resolvePetSpecies: () => 'happy_quokka',
      }
    );
    expect(taskA.evolutionByChildId?.c1?.classLabel?.length).toBeGreaterThan(0);
    expect(taskA.evolutionByChildId?.c1?.classLabel?.toLowerCase()).not.toBe('sunny');

    await vi.waitFor(() => expect(statesA.get('c1')?.status).toBe('awaiting_approval'));
    taskA = normalizeTaskDefinition({
      ...taskA,
      evolutionByChildId: { c1: statesA.get('c1')! },
    });
    const labelA = taskA.evolutionByChildId!.c1!.classLabel!;

    const taskB = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'quest-b',
        title: 'Clean room',
        category: 'RESPONSIBILITY',
        assignedChildIds: ['c1'],
      }),
      patchB,
      {
        excludeClassLabelsByChild: { c1: usedClassLabelsForChild([taskA], 'c1') },
        resolvePetSpecies: () => 'happy_quokka',
      }
    );
    expect(taskB.evolutionByChildId?.c1?.classLabel?.toLowerCase()).not.toBe(
      labelA.toLowerCase()
    );
    await vi.waitFor(() => expect(statesB.get('c1')?.status).toBe('awaiting_approval'));
    expect(statesB.get('c1')?.classLabel?.toLowerCase()).not.toBe(labelA.toLowerCase());
    expect(
      activeQuestPetsAreUniqueForChild(
        [
          taskA,
          normalizeTaskDefinition({
            ...taskB,
            evolutionByChildId: { c1: statesB.get('c1')! },
          }),
        ],
        'c1'
      )
    ).toBe(true);
  });

  it('ensureUniqueActiveQuestPets regenerates duplicate Sunny labels', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (taskId: string, childId: string, state: TaskEvolutionState) => {
      states.set(`${taskId}:${childId}`, state);
    };
    const tasks = [
      normalizeTaskDefinition({
        id: 'q1',
        title: 'Brush',
        category: 'HYGIENE',
        assignedChildIds: ['c1'],
        evolutionByChildId: {
          c1: {
            status: 'ready',
            jobId: 'old1',
            classLabel: 'Sunny',
            updatedAt: 1,
            previewDataUrl: 'data:image/png;base64,aaa',
          },
        },
      }),
      normalizeTaskDefinition({
        id: 'q2',
        title: 'Tidy',
        category: 'RESPONSIBILITY',
        assignedChildIds: ['c1'],
        evolutionByChildId: {
          c1: {
            status: 'ready',
            jobId: 'old2',
            classLabel: 'Sunny',
            updatedAt: 2,
            previewDataUrl: 'data:image/png;base64,bbb',
          },
        },
      }),
    ];
    expect(duplicateActiveQuestPetLabels(tasks, 'c1')).toEqual(['Sunny']);
    expect(activeQuestPetsAreUniqueForChild(tasks, 'c1')).toBe(false);

    const healed = svc.ensureUniqueActiveQuestPets(tasks, 'c1', patchChild);
    expect(healed[0]?.evolutionByChildId?.c1?.classLabel).toBe('Sunny');
    expect(healed[1]?.evolutionByChildId?.c1?.status).toBe('generating');
    expect(healed[1]?.evolutionByChildId?.c1?.classLabel?.toLowerCase()).not.toBe('sunny');

    await vi.waitFor(() =>
      expect(states.get('q2:c1')?.status).toBe('awaiting_approval')
    );
    expect(states.get('q2:c1')?.classLabel?.toLowerCase()).not.toBe('sunny');
  });

  it('approve freezes seedPreviewDataUrl from the first approved look', async () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    let task = svc.beginForTask(
      normalizeTaskDefinition({
        id: 'task-seed',
        title: 'Brush teeth',
        category: 'HYGIENE',
        assignedChildIds: ['c1'],
        repeatWeekdays: [0, 1, 2, 3, 4],
      }),
      patchChild
    );
    await vi.waitFor(() => expect(states.get('c1')?.status).toBe('awaiting_approval'));
    task = normalizeTaskDefinition({
      ...task,
      evolutionByChildId: { c1: states.get('c1')! },
    });
    const firstPreview = task.evolutionByChildId!.c1!.previewDataUrl!;
    expect(firstPreview.startsWith('data:image/')).toBe(true);

    task = svc.approve(task, 'c1', patchChild);
    expect(task.evolutionByChildId?.c1?.seedPreviewDataUrl).toBe(firstPreview);
    expect(task.evolutionByChildId?.c1?.status).toBe('ready');
  });

  it('beginDailyOutfitVariation refreshes outfit from seed and auto-stays ready', async () => {
    const fake = new FakeImageGenAdapter();
    const svc = new EvolutionService({
      llm: null,
      image: fake,
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };

    // Tiny valid-looking PNG data URL (1×1) as seed plate.
    const seedPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    let task = normalizeTaskDefinition({
      id: 'task-daily',
      title: 'Brush teeth',
      category: 'HYGIENE',
      assignedChildIds: ['c1'],
      repeatWeekdays: [0, 1, 2, 3, 4],
      reminderTime: '08:00',
      evolutionByChildId: {
        c1: {
          status: 'ready',
          updatedAt: 1,
          classId: 'WARRIOR',
          classLabel: 'Firefighter',
          congratsLine: "You're a star Firefighter!",
          seedPreviewDataUrl: seedPng,
          previewDataUrl: seedPng,
          manifest: {
            schemaVersion: 1,
            status: 'ready',
            classId: 'WARRIOR',
            classLabel: 'Firefighter',
            manifestVersion: 1,
            congratsLine: "You're a star Firefighter!",
            plate: { w: 160, h: 240, cf: 'RGB565A8' },
            assets: {
              l1: { url: 'https://cdn.example/v1/l1.bin', sha256: 'aa', bytes: 10 },
              geared: { url: 'https://cdn.example/v1/g.bin', sha256: 'bb', bytes: 10 },
            },
          },
        },
      },
    });

    const forStartAt = Math.floor(Date.now() / 1000) + 3600;
    task = svc.beginDailyOutfitVariation(task, 'c1', patchChild, { forStartAt });
    expect(task.evolutionByChildId?.c1?.status).toBe('ready');
    expect(task.evolutionByChildId?.c1?.dailyOutfitPendingStartAt).toBe(forStartAt);
    expect(task.evolutionByChildId?.c1?.seedPreviewDataUrl).toBe(seedPng);

    await vi.waitFor(() => {
      const s = states.get('c1');
      expect(s?.dailyOutfitForStartAt).toBe(forStartAt);
      expect(s?.dailyOutfitPendingStartAt).toBeUndefined();
      expect(s?.status).toBe('ready');
    });

    const done = states.get('c1')!;
    expect(done.seedPreviewDataUrl).toBe(seedPng);
    expect(done.classLabel).toBe('Firefighter');
    expect(done.manifest?.manifestVersion).toBe(2);
    expect(done.manifest?.assets.l1.url).toMatch(/\/v2\//);
    expect(fake.lastRequest?.referencePlate?.bytes.byteLength).toBeGreaterThan(0);
    expect(fake.lastRequest?.brief.toLowerCase()).toMatch(/outfit|gear|costume/);

    // Idempotent — same start must not restart.
    const again = svc.beginDailyOutfitVariation(
      normalizeTaskDefinition({
        ...task,
        evolutionByChildId: { c1: done },
      }),
      'c1',
      patchChild,
      { forStartAt }
    );
    expect(again.evolutionByChildId?.c1?.dailyOutfitPendingStartAt).toBeUndefined();
    expect(again.evolutionByChildId?.c1?.manifest?.manifestVersion).toBe(2);
  });

  it('evolveQuestLook evolves look on quest completion with bumped manifestVersion and upgrade brief', async () => {
    const fake = new FakeImageGenAdapter();
    const svc = new EvolutionService({
      llm: null,
      image: fake,
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };

    const seedPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    let task = normalizeTaskDefinition({
      id: 'task-evolve',
      title: 'Tidy up bedroom',
      category: 'HOME',
      assignedChildIds: ['c1'],
      evolutionByChildId: {
        c1: {
          status: 'ready',
          updatedAt: 1,
          classId: 'WARRIOR',
          classLabel: 'Astronaut',
          congratsLine: "You're a star Astronaut!",
          seedPreviewDataUrl: seedPng,
          previewDataUrl: seedPng,
          manifest: {
            schemaVersion: 1,
            status: 'ready',
            classId: 'WARRIOR',
            classLabel: 'Astronaut',
            manifestVersion: 1,
            congratsLine: "You're a star Astronaut!",
            plate: { w: 160, h: 240, cf: 'RGB565A8' },
            assets: {
              l1: { url: 'https://cdn.example/v1/l1.bin', sha256: 'aa', bytes: 10 },
              geared: { url: 'https://cdn.example/v1/g.bin', sha256: 'bb', bytes: 10 },
            },
          },
        },
      },
    });

    task = svc.evolveQuestLook(task, 'c1', patchChild, { completionCount: 2 });
    expect(task.evolutionByChildId?.c1?.status).toBe('ready');

    await vi.waitFor(() => {
      const s = states.get('c1');
      expect(s?.manifest?.manifestVersion).toBe(2);
    });

    const done = states.get('c1')!;
    expect(done.manifest?.assets.l1.url).toMatch(/\/v2\//);
    expect(fake.lastRequest?.brief.toLowerCase()).toMatch(/evolve|upgrade|decorations|level 2/);
  });

  it('daily outfit failure still marks forStartAt so the scheduler does not retry-loop', async () => {
    const fake = new FakeImageGenAdapter();
    fake.failAlways = true;
    const svc = new EvolutionService({
      llm: null,
      image: fake,
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const states = new Map<string, TaskEvolutionState>();
    const patchChild = (_t: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    };
    const seedPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const task = normalizeTaskDefinition({
      id: 'task-daily-fail',
      title: 'Brush teeth',
      category: 'HYGIENE',
      assignedChildIds: ['c1'],
      repeatWeekdays: [0, 1, 2, 3, 4],
      reminderTime: '08:00',
      evolutionByChildId: {
        c1: {
          status: 'ready',
          updatedAt: 1,
          classId: 'WARRIOR',
          classLabel: 'Firefighter',
          seedPreviewDataUrl: seedPng,
          previewDataUrl: seedPng,
          manifest: {
            schemaVersion: 1,
            status: 'ready',
            classId: 'WARRIOR',
            classLabel: 'Firefighter',
            manifestVersion: 1,
            congratsLine: "You're a star Firefighter!",
            plate: { w: 160, h: 240, cf: 'RGB565A8' },
            assets: {
              l1: { url: 'https://cdn.example/v1/l1.bin', sha256: 'aa', bytes: 10 },
              geared: { url: 'https://cdn.example/v1/g.bin', sha256: 'bb', bytes: 10 },
            },
          },
        },
      },
    });
    const forStartAt = Math.floor(Date.now() / 1000) + 3600;
    svc.beginDailyOutfitVariation(task, 'c1', patchChild, { forStartAt });
    await vi.waitFor(() => {
      const s = states.get('c1');
      expect(s?.dailyOutfitForStartAt).toBe(forStartAt);
      expect(s?.dailyOutfitPendingStartAt).toBeUndefined();
      expect(s?.status).toBe('ready');
      expect(s?.error).toMatch(/fake image gen failed/i);
    });
    // Same start must not re-queue (shared-quest task churn used to toast-spam).
    const afterFail = states.get('c1')!;
    const again = svc.beginDailyOutfitVariation(
      normalizeTaskDefinition({
        ...task,
        evolutionByChildId: { c1: afterFail },
      }),
      'c1',
      patchChild,
      { forStartAt }
    );
    expect(again.evolutionByChildId?.c1?.dailyOutfitPendingStartAt).toBeUndefined();
    expect(again.evolutionByChildId?.c1?.dailyOutfitForStartAt).toBe(forStartAt);
  });

  it('beginDailyOutfitVariation is a no-op for one-shot quests', () => {
    const svc = new EvolutionService({
      llm: null,
      image: new ClassKitAdapter(),
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });
    const seedPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const task = normalizeTaskDefinition({
      id: 'once',
      title: 'Park day',
      assignedChildIds: ['c1'],
      repeatWeekdays: [],
      evolutionByChildId: {
        c1: {
          status: 'ready',
          updatedAt: 1,
          classId: 'MAGE',
          classLabel: 'Astronaut',
          seedPreviewDataUrl: seedPng,
          manifest: {
            schemaVersion: 1,
            status: 'ready',
            classId: 'MAGE',
            classLabel: 'Astronaut',
            manifestVersion: 1,
            congratsLine: 'Nice!',
            plate: { w: 160, h: 240, cf: 'RGB565A8' },
            assets: {
              l1: { url: 'https://cdn.example/l1.bin', sha256: 'a', bytes: 1 },
              geared: { url: 'https://cdn.example/g.bin', sha256: 'b', bytes: 1 },
            },
          },
        },
      },
    });
    const next = svc.beginDailyOutfitVariation(task, 'c1', vi.fn(), {
      forStartAt: Math.floor(Date.now() / 1000) + 3600,
    });
    expect(next.evolutionByChildId?.c1?.dailyOutfitPendingStartAt).toBeUndefined();
    expect(next.evolutionByChildId?.c1?.manifest?.manifestVersion).toBe(1);
  });

  it('beginForTask executes child jobs sequentially (one by one) to prevent overload', async () => {
    let activeGenerations = 0;
    let maxConcurrent = 0;

    class SerialTrackingImageAdapter extends FakeImageGenAdapter {
      override async generate(req: any) {
        activeGenerations++;
        maxConcurrent = Math.max(maxConcurrent, activeGenerations);
        await new Promise((resolve) => setTimeout(resolve, 30));
        const res = await super.generate(req);
        activeGenerations--;
        return res;
      }
    }

    const slowImageAdapter = new SerialTrackingImageAdapter();

    const svc = new EvolutionService({
      llm: null,
      image: slowImageAdapter,
      tts: new FakeTtsAdapter(),
      transcoder: new SyntheticThimg1Transcoder(),
    });

    const states = new Map<string, TaskEvolutionState>();
    const patchChild = vi.fn((_taskId: string, childId: string, state: TaskEvolutionState) => {
      states.set(childId, state);
    });

    const multiKidTask = normalizeTaskDefinition({
      id: 'task-serial',
      title: 'Make beds',
      category: 'RESPONSIBILITY',
      assignedChildIds: ['child-1', 'child-2', 'child-3'],
    });

    svc.beginForTask(multiKidTask, patchChild);

    await vi.waitFor(
      () => {
        expect(states.get('child-1')?.status).toBe('awaiting_approval');
        expect(states.get('child-2')?.status).toBe('awaiting_approval');
        expect(states.get('child-3')?.status).toBe('awaiting_approval');
      },
      { timeout: 3000 }
    );

    expect(maxConcurrent).toBe(1);
  });
});
