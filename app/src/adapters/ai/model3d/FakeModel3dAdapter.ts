/**
 * Deterministic Fake Image-to-3D provider for tests & offline simulations.
 * Produces a valid minimal GLB 2.0 binary header (`glTF` magic 0x46546C67).
 */

import type {
  IModel3dGenProvider,
  Model3dGenRequest,
  Model3dProviderName,
  Model3dTaskCreated,
  Model3dTaskStatus,
} from '../../../domain/ports/IModel3dGenProvider.js';

export function synthesizeMinimalGlbBytes(): Uint8Array {
  const json = JSON.stringify({
    asset: { version: '2.0', generator: 'tappy-heroes-fake-3d' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'PetHero' }],
  });
  const enc = new TextEncoder().encode(json);
  const padLen = (4 - (enc.byteLength % 4)) % 4;
  const chunkLen = enc.byteLength + padLen;
  const totalLen = 12 + 8 + chunkLen;
  const buf = new ArrayBuffer(totalLen);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // GLB header: magic 'glTF', version 2, totalLength
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalLen, true);
  // JSON chunk header
  view.setUint32(12, chunkLen, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(enc, 20);
  for (let i = 0; i < padLen; i++) {
    out[20 + enc.byteLength + i] = 0x20;
  }
  return out;
}

export class FakeModel3dAdapter implements IModel3dGenProvider {
  readonly providerId = 'fake-model3d';
  private pollCounts = new Map<string, number>();

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    return { ok: true, detail: 'FakeModel3dAdapter:ready' };
  }

  async startImageTo3d(_req: Model3dGenRequest): Promise<Model3dTaskCreated> {
    const taskId = `fake_3d_${Date.now().toString(36)}`;
    this.pollCounts.set(taskId, 0);
    return {
      taskId,
      provider: 'fake',
      status: 'pending',
      progress: 10,
    };
  }

  async pollTask(
    taskId: string,
    _provider?: Model3dProviderName
  ): Promise<Model3dTaskStatus> {
    const count = (this.pollCounts.get(taskId) ?? 0) + 1;
    this.pollCounts.set(taskId, count);
    if (count < 2) {
      return {
        taskId,
        provider: 'fake',
        status: 'running',
        progress: 55,
      };
    }
    return {
      taskId,
      provider: 'fake',
      status: 'succeeded',
      progress: 100,
      glbProxyPath: `/v1/models3d/tasks/${taskId}/glb?provider=fake`,
    };
  }

  async downloadGlb(
    _taskId: string,
    _provider?: Model3dProviderName,
    _glbProxyPath?: string
  ): Promise<Uint8Array> {
    return synthesizeMinimalGlbBytes();
  }
}
