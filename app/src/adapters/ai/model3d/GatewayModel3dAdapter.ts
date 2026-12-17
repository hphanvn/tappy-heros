/**
 * Gateway-backed Image-to-3D adapter (Meshy v1 / Tripo v3 via workers/gemini-gateway).
 * Provider secrets stay exclusively on the Cloudflare Worker.
 */

import type {
  IModel3dGenProvider,
  Model3dGenRequest,
  Model3dProviderName,
  Model3dTaskCreated,
  Model3dTaskStatus,
} from '../../../domain/ports/IModel3dGenProvider.js';
import { beginAiTraffic } from '../aiTraffic.js';
import { normalizeCoachLlmBaseUrl } from '../OpenAiCompatibleAdapter.js';

export interface GatewayModel3dConfig {
  baseUrl: string;
  apiKey: string;
  preferredProvider?: 'meshy' | 'tripo';
  timeoutMs?: number;
}

function readViteEnv(key: string): string {
  if (typeof import.meta === 'undefined') return '';
  const v = (import.meta.env as Record<string, unknown> | undefined)?.[key];
  return typeof v === 'string' ? v.trim() : '';
}

export function model3dConfigFromEnv(
  env?: Record<string, string | undefined>
): GatewayModel3dConfig | null {
  const getVal = (key: string): string => {
    if (env) return String(env[key] ?? '').trim();
    return readViteEnv(key);
  };
  const baseUrl =
    getVal('VITE_MODEL3D_BASE_URL') ||
    getVal('VITE_GEMINI_IMAGE_BASE_URL') ||
    (getVal('VITE_COACH_LLM_PROVIDER').toLowerCase() === 'gemini'
      ? getVal('VITE_COACH_LLM_BASE_URL')
      : '');
  const apiKey =
    getVal('VITE_MODEL3D_API_KEY') ||
    getVal('VITE_GEMINI_IMAGE_API_KEY') ||
    (getVal('VITE_COACH_LLM_PROVIDER').toLowerCase() === 'gemini'
      ? getVal('VITE_COACH_LLM_API_KEY')
      : '');
  if (!baseUrl || !apiKey) return null;

  const pref = getVal('VITE_MODEL3D_PROVIDER').toLowerCase();
  const preferredProvider =
    pref === 'meshy' || pref === 'tripo' ? pref : undefined;

  return {
    baseUrl: normalizeCoachLlmBaseUrl(baseUrl),
    apiKey,
    preferredProvider,
    timeoutMs: 60_000,
  };
}

export class GatewayModel3dAdapter implements IModel3dGenProvider {
  readonly providerId = 'gateway-model3d';

  constructor(
    private readonly config: GatewayModel3dConfig | null,
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis)
  ) {}

  async ping(): Promise<{ ok: boolean; detail?: string }> {
    if (!this.config) {
      return { ok: false, detail: 'model3d_gateway_not_configured' };
    }
    return { ok: true, detail: `GatewayModel3dAdapter:${this.config.baseUrl}` };
  }

  async startImageTo3d(req: Model3dGenRequest): Promise<Model3dTaskCreated> {
    if (!this.config) {
      throw new Error('model3d_gateway_not_configured');
    }
    const endTraffic = beginAiTraffic('image', 'model3d-create');
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      req.timeoutMs ?? this.config.timeoutMs ?? 60_000
    );
    try {
      const endpoint = `${this.config.baseUrl}/models3d/generations`;
      const res = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          image: req.image,
          ...(req.prompt ? { prompt: req.prompt } : {}),
          ...(req.provider || this.config.preferredProvider
            ? { provider: req.provider || this.config.preferredProvider }
            : {}),
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        if (res.status === 501 || detail.includes('model3d_not_configured')) {
          throw new Error('model3d_not_configured');
        }
        throw new Error(`model3d_create_http_${res.status}`);
      }
      const data = (await res.json()) as {
        task_id?: string;
        provider?: Model3dProviderName;
        status?: Model3dTaskCreated['status'];
        progress?: number;
      };
      if (!data.task_id) {
        throw new Error('model3d_missing_task_id');
      }
      endTraffic(true);
      return {
        taskId: data.task_id,
        provider: data.provider || req.provider || 'meshy',
        status: data.status || 'pending',
        progress: typeof data.progress === 'number' ? data.progress : 0,
      };
    } catch (e) {
      endTraffic(false, e instanceof Error ? e.message : 'model3d_create_failed');
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  async pollTask(
    taskId: string,
    provider?: Model3dProviderName
  ): Promise<Model3dTaskStatus> {
    if (!this.config) {
      throw new Error('model3d_gateway_not_configured');
    }
    const qs =
      provider && provider !== 'fake'
        ? `?provider=${encodeURIComponent(provider)}`
        : '';
    const endpoint = `${this.config.baseUrl}/models3d/tasks/${encodeURIComponent(taskId)}${qs}`;
    const res = await this.fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${this.config.apiKey}`,
      },
    });
    if (!res.ok) {
      throw new Error(`model3d_poll_http_${res.status}`);
    }
    const data = (await res.json()) as {
      task_id?: string;
      provider?: Model3dProviderName;
      status?: Model3dTaskStatus['status'];
      progress?: number;
      glb_proxy_path?: string;
      thumbnail_url?: string;
      error?: string;
    };
    return {
      taskId: data.task_id || taskId,
      provider: data.provider || provider || 'meshy',
      status: data.status || 'pending',
      progress: typeof data.progress === 'number' ? data.progress : 0,
      glbProxyPath: data.glb_proxy_path,
      thumbnailUrl: data.thumbnail_url,
      error: data.error,
    };
  }

  async downloadGlb(
    taskId: string,
    provider?: Model3dProviderName,
    glbProxyPath?: string
  ): Promise<Uint8Array> {
    if (!this.config) {
      throw new Error('model3d_gateway_not_configured');
    }
    const endTraffic = beginAiTraffic('image', 'model3d-download');
    try {
      let endpoint: string;
      if (glbProxyPath && glbProxyPath.startsWith('http')) {
        endpoint = glbProxyPath;
      } else if (glbProxyPath && glbProxyPath.startsWith('/v1/')) {
        const root = this.config.baseUrl.replace(/\/v1$/, '');
        endpoint = `${root}${glbProxyPath}`;
      } else if (glbProxyPath && glbProxyPath.startsWith('/')) {
        endpoint = `${this.config.baseUrl}${glbProxyPath}`;
      } else {
        const qs =
          provider && provider !== 'fake'
            ? `?provider=${encodeURIComponent(provider)}`
            : '';
        endpoint = `${this.config.baseUrl}/models3d/tasks/${encodeURIComponent(taskId)}/glb${qs}`;
      }

      const res = await this.fetchImpl(endpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
        },
      });
      if (!res.ok) {
        throw new Error(`model3d_glb_http_${res.status}`);
      }
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.byteLength < 12) {
        throw new Error('model3d_glb_empty');
      }
      endTraffic(true);
      return bytes;
    } catch (e) {
      endTraffic(false, e instanceof Error ? e.message : 'model3d_glb_failed');
      throw e;
    }
  }
}
