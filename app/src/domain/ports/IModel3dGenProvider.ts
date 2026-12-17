/**
 * Provider-agnostic Image-to-3D GLB generation port for Phone Pet Arena.
 * Gateway keeps vendor API keys (Meshy / Tripo) strictly server-side.
 */

export type Model3dProviderName = 'meshy' | 'tripo' | 'fake';
export type Model3dTaskState = 'pending' | 'running' | 'succeeded' | 'failed';

export interface Model3dGenRequest {
  /** Data URI or HTTPS URL of the 2.5D pet portrait. */
  image: string;
  prompt?: string;
  provider?: 'meshy' | 'tripo';
  timeoutMs?: number;
}

export interface Model3dTaskCreated {
  taskId: string;
  provider: Model3dProviderName;
  status: Model3dTaskState;
  progress: number;
}

export interface Model3dTaskStatus {
  taskId: string;
  provider: Model3dProviderName;
  status: Model3dTaskState;
  progress: number;
  glbProxyPath?: string;
  thumbnailUrl?: string;
  error?: string;
}

export interface IModel3dGenProvider {
  readonly providerId: string;
  ping(): Promise<{ ok: boolean; detail?: string }>;
  startImageTo3d(req: Model3dGenRequest): Promise<Model3dTaskCreated>;
  pollTask(
    taskId: string,
    provider?: Model3dProviderName
  ): Promise<Model3dTaskStatus>;
  downloadGlb(
    taskId: string,
    provider?: Model3dProviderName,
    glbProxyPath?: string
  ): Promise<Uint8Array>;
}
