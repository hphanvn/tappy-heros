import { validateEvolutionManifest } from './schemas.js';
import type { ClassAssignment, EvolutionManifest } from './types.js';

export function buildEvolutionManifest(input: {
  assignment: ClassAssignment;
  manifestVersion: number;
  l1: { url: string; sha256: string; bytes: number };
  geared: { url: string; sha256: string; bytes: number };
  congratsWav?: { url: string; sha256: string; bytes: number };
  plate?: { w: number; h: number; cf: 'RGB565' | 'RGB565A8' };
  imageProviderId?: string;
}): EvolutionManifest {
  return validateEvolutionManifest({
    schemaVersion: 1,
    status: 'ready',
    classId: input.assignment.classId,
    classLabel: input.assignment.classLabel,
    manifestVersion: input.manifestVersion,
    congratsLine: input.assignment.congratsLine,
    plate: input.plate ?? { w: 160, h: 240, cf: 'RGB565A8' },
    assets: {
      l1: input.l1,
      geared: input.geared,
      ...(input.congratsWav
        ? {
            congratsWav: {
              ...input.congratsWav,
              sample_rate: 16000,
              channels: 1,
            },
          }
        : {}),
    },
    meta: {
      assigner: input.assignment.assigner,
      imageProviderId: input.imageProviderId,
      promptPackId: input.assignment.promptPackId,
    },
  });
}
