/**
 * Gemini + 3D Pet Gateway — PWA / hub never hold provider API keys.
 * Workers Builds must deploy with
 *   `npx wrangler deploy -c workers/gemini-gateway/wrangler.jsonc`
 * (repo-root wrangler.jsonc is the PWA and points at ./app/dist).
 *
 * Paths:
 *   POST /v1/chat/completions          → Gemini OpenAI-compatible chat (Coach + Evolution class)
 *   POST /v1/quest-tap                 → Native generateContent + JSON schema (ESP32 NFC)
 *   POST /v1/quest-command             → Native generateContent + JSON schema (voice/text quest parser)
 *   POST /v1/images/generations        → Gemini image model (Evolution plates; multimodal face→role)
 *   POST /v1/models3d/generations      → Image-to-3D GLB task (Meshy v1 or Tripo v3)
 *   GET  /v1/models3d/tasks/:id        → Poll Image-to-3D task status
 *   GET  /v1/models3d/tasks/:id/glb    → Stream generated GLB binary (CORS-safe server proxy)
 */

export interface Env {
  GEMINI_API_KEY: string;
  GEMINI_GATEWAY_TOKEN: string;
  /** OpenAI-compat base, e.g. https://generativelanguage.googleapis.com/v1beta/openai */
  GEMINI_OPENAI_BASE?: string;
  /** Native API root, e.g. https://generativelanguage.googleapis.com/v1beta */
  GEMINI_API_BASE?: string;
  GEMINI_QUEST_MODEL?: string;
  GEMINI_IMAGE_MODEL?: string;
  /** Optional Image-to-3D backend ('meshy' | 'tripo') for full 3D Pet Arena models. */
  MODEL3D_PROVIDER?: string;
  MESHY_API_KEY?: string;
  MESHY_API_BASE?: string;
  MESHY_MODEL?: string;
  TRIPO_API_KEY?: string;
  TRIPO_API_BASE?: string;
  TRIPO_MODEL?: string;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

const DEFAULT_OPENAI_BASE =
  'https://generativelanguage.googleapis.com/v1beta/openai';
const DEFAULT_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_QUEST_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_IMAGE_MODEL = 'gemini-3.1-flash-lite-image';
const DEFAULT_MESHY_BASE = 'https://api.meshy.ai';
const DEFAULT_MESHY_MODEL = 'meshy-5';
const DEFAULT_TRIPO_BASE = 'https://openapi.tripo3d.ai/v3';
const DEFAULT_TRIPO_MODEL = 'v3.1-20260211';

const QUEST_SYSTEM =
  'You are the Quest Master inside Tappy Heroes, a screen-free gamified chore companion for kids. ' +
  'Keep questDialogue under 140 characters so it fits on a small pixel-art display and speaks in under 8 seconds. ' +
  'Always be enthusiastic, encouraging, and strictly child-safe.';

const QUEST_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    questDialogue: {
      type: 'string',
      description: 'Short celebratory message from the Hero',
    },
    xpAwarded: {
      type: 'integer',
      description: 'XP earned between 10 and 50',
    },
    shouldEvolve: {
      type: 'boolean',
      description: 'True if streak >= 5 and ready to evolve',
    },
    animationId: {
      type: 'string',
      enum: ['IDLE_HAPPY', 'LEVEL_UP', 'FIREWORKS', 'SLEEPY'],
    },
    ledHexColor: {
      type: 'string',
      description: '6-char hex color for Hero Hub RGB LEDs, e.g., 00FF88',
    },
  },
  required: [
    'questDialogue',
    'xpAwarded',
    'shouldEvolve',
    'animationId',
    'ledHexColor',
  ],
} as const;

const QUEST_COMMAND_SYSTEM =
  'You are the quest command assistant for parents in Tappy Heroes. ' +
  'Convert a parent’s spoken audio or typed request (English or Vietnamese) into structured quest actions. ' +
  'Allowed actions: create, edit, delete, toggle_active. ' +
  'Match children by nickname (or "both"/"everyone"/"all"/"cả hai"/"tất cả" -> all provided child IDs). ' +
  'For edit, delete, or toggle_active, match only against the provided existingQuests and set targetQuestId to the exact matching quest id. Never invent targetQuestId. ' +
  'Use HH:mm 24-hour format for reminderTime, weekday indices 0=Mon..6=Sun for repeatWeekdays ([] = once), and categories HYGIENE|NUTRITION|RESPONSIBILITY|ACADEMIC|CUSTOM. ' +
  'Always return concise parent-friendly transcript and summary text in the requested locale without shame language.';

const QUEST_COMMAND_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    transcript: {
      type: 'string',
      description: 'Clean transcript of what the parent said or typed.',
    },
    clarification: {
      type: 'string',
      description: 'Short helpful question if the command was unclear or matched no quest.',
    },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: {
            type: 'string',
            enum: ['create', 'edit', 'delete', 'toggle_active'],
          },
          targetQuestId: {
            type: 'string',
            description: 'Exact id from existingQuests for edit, delete, or toggle_active.',
          },
          title: {
            type: 'string',
            description: 'Short kid-friendly quest title.',
          },
          category: {
            type: 'string',
            enum: ['HYGIENE', 'NUTRITION', 'RESPONSIBILITY', 'ACADEMIC', 'CUSTOM'],
          },
          reminderTime: {
            type: 'string',
            description: '24-hour HH:mm time, e.g. 07:30 or 16:00.',
          },
          repeatWeekdays: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Sorted weekday indices 0=Mon..6=Sun; empty array means once.',
          },
          basePoints: {
            type: 'integer',
            description: 'Suggested quest points (e.g. 25-100).',
          },
          estimateDurationMinutes: {
            type: 'integer',
            description: 'Estimated minutes (1-240).',
          },
          assignedChildIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Exact child IDs from provided children.',
          },
          isActive: {
            type: 'boolean',
            description: 'Set false to pause or true to resume.',
          },
          summary: {
            type: 'string',
            description: 'Short 1-line summary for confirmation preview.',
          },
        },
        required: ['kind', 'summary'],
      },
    },
  },
  required: ['transcript', 'actions'],
} as const;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

function unauthorized(): Response {
  return json(401, { error: 'unauthorized' });
}

type RouteMatch =
  | { kind: 'chat' }
  | { kind: 'quest_tap' }
  | { kind: 'quest_command' }
  | { kind: 'images_generations' }
  | { kind: 'models3d_create' }
  | { kind: 'models3d_status'; taskId: string }
  | { kind: 'models3d_glb'; taskId: string };

function routePath(pathname: string, method: string): RouteMatch | null {
  if (method === 'POST') {
    if (pathname.endsWith('/chat/completions')) return { kind: 'chat' };
    if (pathname.endsWith('/quest-tap')) return { kind: 'quest_tap' };
    if (pathname.endsWith('/quest-command')) return { kind: 'quest_command' };
    // /images/edits accepted as alias — same multimodal transform path.
    if (
      pathname.endsWith('/images/generations') ||
      pathname.endsWith('/images/edits')
    ) {
      return { kind: 'images_generations' };
    }
    if (pathname.endsWith('/models3d/generations')) {
      return { kind: 'models3d_create' };
    }
    return null;
  }
  if (method === 'GET') {
    const glbMatch = /\/models3d\/tasks\/([^/]+)\/glb\/?$/.exec(pathname);
    if (glbMatch?.[1]) {
      return { kind: 'models3d_glb', taskId: decodeURIComponent(glbMatch[1]) };
    }
    const statusMatch = /\/models3d\/tasks\/([^/]+)\/?$/.exec(pathname);
    if (statusMatch?.[1]) {
      return {
        kind: 'models3d_status',
        taskId: decodeURIComponent(statusMatch[1]),
      };
    }
  }
  return null;
}

function bearerOk(request: Request, env: Env): boolean {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return Boolean(env.GEMINI_GATEWAY_TOKEN && token === env.GEMINI_GATEWAY_TOKEN);
}

async function proxyChatCompletions(request: Request, env: Env): Promise<Response> {
  const upstreamBase = (env.GEMINI_OPENAI_BASE || DEFAULT_OPENAI_BASE).replace(/\/$/, '');
  const upstream = await fetch(`${upstreamBase}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.GEMINI_API_KEY}`,
    },
    body: await request.text(),
  });
  const headers = new Headers(upstream.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.delete('Authorization');
  return new Response(upstream.body, { status: upstream.status, headers });
}

interface QuestTapBody {
  childName?: string;
  heroName?: string;
  heroStage?: number;
  completedChore?: string;
  currentStreak?: number;
}

async function handleQuestTap(request: Request, env: Env): Promise<Response> {
  let body: QuestTapBody;
  try {
    body = (await request.json()) as QuestTapBody;
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const childName = String(body.childName ?? '').trim();
  const heroName = String(body.heroName ?? '').trim();
  const completedChore = String(body.completedChore ?? '').trim();
  const heroStage = Number(body.heroStage ?? 0);
  const currentStreak = Number(body.currentStreak ?? 0);

  if (!childName || !heroName || !completedChore) {
    return json(400, { error: 'missing_fields' });
  }

  const apiBase = (env.GEMINI_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
  const model = env.GEMINI_QUEST_MODEL || DEFAULT_QUEST_MODEL;
  const userText =
    `Child: ${childName} | Hero: ${heroName} (Stage ${heroStage}) | ` +
    `Completed Chore: "${completedChore}" | Streak: ${currentStreak} days.`;

  const upstream = await fetch(`${apiBase}/models/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: QUEST_SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: userText }] }],
      generationConfig: {
        temperature: 0.7,
        responseMimeType: 'application/json',
        responseSchema: QUEST_RESPONSE_SCHEMA,
      },
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    return json(upstream.status, {
      error: 'gemini_upstream_error',
      detail: errText.slice(0, 400),
    });
  }

  const data = (await upstream.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!text) {
    return json(502, { error: 'empty_gemini_response' });
  }

  // Validate JSON shape before returning to the hub.
  try {
    JSON.parse(text);
  } catch {
    return json(502, { error: 'invalid_gemini_json', detail: text.slice(0, 200) });
  }

  return new Response(text, {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

interface QuestCommandChildContext {
  id?: string;
  name?: string;
}

interface QuestCommandQuestContext {
  id?: string;
  title?: string;
  reminderTime?: string;
  assignedChildIds?: string[];
  basePoints?: number;
  estimateDurationMinutes?: number;
  repeatWeekdays?: number[];
  isActive?: boolean;
}

interface QuestCommandBody {
  transcript?: string;
  audioBase64?: string;
  audioMime?: string;
  children?: QuestCommandChildContext[];
  existingQuests?: QuestCommandQuestContext[];
  locale?: string;
  maxPoints?: number;
}

const MAX_QUEST_AUDIO_B64_CHARS = 5_500_000;

async function handleQuestCommand(request: Request, env: Env): Promise<Response> {
  let body: QuestCommandBody;
  try {
    body = (await request.json()) as QuestCommandBody;
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const transcript = String(body.transcript ?? '').trim();
  const cleanAudio = String(body.audioBase64 ?? '')
    .replace(/^data:[^;]+;base64,/i, '')
    .trim();
  const cleanMime = String(body.audioMime ?? 'audio/wav').trim() || 'audio/wav';

  if (!transcript && !cleanAudio) {
    return json(400, { error: 'missing_input' });
  }
  if (cleanAudio.length > MAX_QUEST_AUDIO_B64_CHARS) {
    return json(413, { error: 'audio_too_large' });
  }

  const locale = String(body.locale ?? 'en').trim() === 'vi' ? 'vi' : 'en';
  const maxPoints =
    typeof body.maxPoints === 'number' && Number.isFinite(body.maxPoints) && body.maxPoints > 0
      ? Math.floor(body.maxPoints)
      : 100000;

  const children = Array.isArray(body.children)
    ? body.children.slice(0, 8).map((c) => ({
        id: String(c?.id ?? ''),
        name: String(c?.name ?? ''),
      }))
    : [];

  const existingQuests = Array.isArray(body.existingQuests)
    ? body.existingQuests.slice(0, 40).map((q) => ({
        id: String(q?.id ?? ''),
        title: String(q?.title ?? ''),
        reminderTime: String(q?.reminderTime ?? '08:00'),
        assignedChildIds: Array.isArray(q?.assignedChildIds) ? q.assignedChildIds : [],
        basePoints: typeof q?.basePoints === 'number' ? q.basePoints : 50,
        estimateDurationMinutes:
          typeof q?.estimateDurationMinutes === 'number' ? q.estimateDurationMinutes : 15,
        repeatWeekdays: Array.isArray(q?.repeatWeekdays) ? q.repeatWeekdays : [],
        isActive: q?.isActive !== false,
      }))
    : [];

  const contextLines = [
    `Locale: ${locale} (${locale === 'vi' ? 'Vietnamese' : 'English'})`,
    `Max points per quest: ${maxPoints}`,
    `Children: ${JSON.stringify(children)}`,
    `Existing quests: ${JSON.stringify(existingQuests)}`,
    transcript
      ? `Parent command: "${transcript}"`
      : 'Transcribe the attached parent audio into "transcript" and parse all requested quest actions.',
  ].join('\n');

  const parts: Array<Record<string, unknown>> = [];
  if (cleanAudio) {
    parts.push({
      inlineData: {
        mimeType: cleanMime,
        data: cleanAudio,
      },
    });
  }
  parts.push({ text: contextLines });

  const apiBase = (env.GEMINI_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
  const model = env.GEMINI_QUEST_MODEL || DEFAULT_QUEST_MODEL;

  const upstream = await fetch(`${apiBase}/models/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: QUEST_COMMAND_SYSTEM }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: QUEST_COMMAND_RESPONSE_SCHEMA,
      },
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    return json(upstream.status, {
      error: upstream.status === 429 ? 'gemini_quota_exceeded' : 'gemini_upstream_error',
      detail: errText.slice(0, 400),
    });
  }

  const data = (await upstream.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!text) {
    return json(502, { error: 'empty_gemini_response' });
  }

  try {
    JSON.parse(text);
  } catch {
    return json(502, { error: 'invalid_gemini_json', detail: text.slice(0, 200) });
  }

  return new Response(text, {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

interface ImageGenBody {
  prompt?: string;
  model?: string;
  size?: string;
  /** Optional kid face (base64, no data: prefix) for identity-preserving role transform. */
  image?: string;
  mime?: string;
}

/** Hub default plate; OpenAI-shaped `size` is `WxH`. */
function parseImageSizeWh(size?: string): { w: number; h: number } {
  const m = /^(\d+)\s*x\s*(\d+)$/i.exec(String(size ?? '').trim());
  if (!m) return { w: 160, h: 240 };
  return { w: Math.max(1, Number(m[1])), h: Math.max(1, Number(m[2])) };
}

const GEMINI_ASPECTS: Array<{ label: string; ratio: number }> = [
  { label: '1:1', ratio: 1 },
  { label: '2:3', ratio: 2 / 3 },
  { label: '3:2', ratio: 3 / 2 },
  { label: '3:4', ratio: 3 / 4 },
  { label: '4:3', ratio: 4 / 3 },
  { label: '4:5', ratio: 4 / 5 },
  { label: '5:4', ratio: 5 / 4 },
  { label: '9:16', ratio: 9 / 16 },
  { label: '16:9', ratio: 16 / 9 },
];

/** Nearest Gemini-supported aspect for the hub plate (160×240 → 2:3). */
function nearestGeminiAspect(w: number, h: number): string {
  const target = w / h;
  let best = GEMINI_ASPECTS[0]!;
  let bestDist = Infinity;
  for (const a of GEMINI_ASPECTS) {
    const dist = Math.abs(Math.log(a.ratio) - Math.log(target));
    if (dist < bestDist) {
      bestDist = dist;
      best = a;
    }
  }
  return best.label;
}

/**
 * Smallest Gemini imageSize tier that covers the requested plate.
 * Lite image models only support 1K; Flash Image supports 0.5K.
 */
function resolveGeminiImageSize(model: string, w: number, h: number): string {
  const liteOnly1K = /flash-lite-image|lite-image/i.test(model);
  if (liteOnly1K) return '1K';
  const longEdge = Math.max(w, h);
  if (longEdge <= 512) return '0.5K';
  if (longEdge <= 1024) return '1K';
  if (longEdge <= 2048) return '2K';
  return '4K';
}

async function handleImageGenerations(request: Request, env: Env): Promise<Response> {
  let body: ImageGenBody;
  try {
    body = (await request.json()) as ImageGenBody;
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const prompt = String(body.prompt ?? '').trim();
  if (!prompt) return json(400, { error: 'missing_prompt' });

  const apiBase = (env.GEMINI_API_BASE || DEFAULT_API_BASE).replace(/\/$/, '');
  const model = body.model || env.GEMINI_IMAGE_MODEL || DEFAULT_IMAGE_MODEL;
  const { w, h } = parseImageSizeWh(body.size);
  const aspectRatio = nearestGeminiAspect(w, h);
  const imageSize = resolveGeminiImageSize(model, w, h);

  const requestParts: Array<Record<string, unknown>> = [];
  const faceB64 = String(body.image ?? '')
    .replace(/^data:[^;]+;base64,/i, '')
    .trim();
  if (faceB64) {
    requestParts.push({
      inlineData: {
        mimeType: String(body.mime || 'image/jpeg').trim() || 'image/jpeg',
        data: faceB64,
      },
    });
  }
  requestParts.push({ text: prompt });

  const upstream = await fetch(`${apiBase}/models/${model}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: requestParts }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
        // REST imageConfig (aspect + size tier). Hub needs 160×240 → 2:3 @ 0.5K/1K.
        imageConfig: {
          aspectRatio,
          imageSize,
        },
      },
    }),
  });

  if (!upstream.ok) {
    const errText = await upstream.text().catch(() => '');
    // Preserve 429 so the PWA can show a quota toast instead of a silent ClassKit plate.
    return json(upstream.status, {
      error:
        upstream.status === 429
          ? 'gemini_image_quota'
          : 'gemini_image_upstream_error',
      detail: errText.slice(0, 400),
    });
  }

  const data = (await upstream.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ inlineData?: { mimeType?: string; data?: string }; text?: string }>;
      };
    }>;
  };

  const responseParts = data.candidates?.[0]?.content?.parts ?? [];
  const imagePart = responseParts.find((p) => p.inlineData?.data);
  if (!imagePart?.inlineData?.data) {
    return json(502, { error: 'empty_gemini_image' });
  }

  // OpenAI-shaped envelope so Muse-style clients / GeminiImageAdapter can share parsers.
  return json(200, {
    data: [
      {
        b64_json: imagePart.inlineData.data,
        mime: imagePart.inlineData.mimeType || 'image/png',
      },
    ],
    model,
  });
}

type Model3dProviderName = 'meshy' | 'tripo';
type NormalizedModel3dStatus = 'pending' | 'running' | 'succeeded' | 'failed';

interface Model3dCreateBody {
  image?: string;
  prompt?: string;
  provider?: string;
}

interface NormalizedTaskResult {
  taskId: string;
  provider: Model3dProviderName;
  status: NormalizedModel3dStatus;
  progress: number;
  glbUrl?: string;
  thumbnailUrl?: string;
  error?: string;
}

function resolveModel3dProvider(
  requested: string | undefined,
  env: Env
): Model3dProviderName | null {
  const req = String(requested ?? '').trim().toLowerCase();
  if (req === 'meshy' && env.MESHY_API_KEY) return 'meshy';
  if (req === 'tripo' && env.TRIPO_API_KEY) return 'tripo';
  const configured = String(env.MODEL3D_PROVIDER ?? '').trim().toLowerCase();
  if (configured === 'meshy' && env.MESHY_API_KEY) return 'meshy';
  if (configured === 'tripo' && env.TRIPO_API_KEY) return 'tripo';
  if (env.MESHY_API_KEY) return 'meshy';
  if (env.TRIPO_API_KEY) return 'tripo';
  return null;
}

async function imageInputToBlob(
  image: string
): Promise<{ blob: Blob; filename: string }> {
  if (image.startsWith('data:')) {
    const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/i.exec(image);
    if (!match) throw new Error('invalid_image_data_uri');
    const mime = (match[1] || 'image/png').trim().toLowerCase();
    const b64 = match[2] || '';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const ext = mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' : 'png';
    return { blob: new Blob([bytes], { type: mime }), filename: `pet.${ext}` };
  }
  const res = await fetch(image);
  if (!res.ok) {
    throw new Error(`image_fetch_failed_${res.status}`);
  }
  const blob = await res.blob();
  const ext = blob.type.includes('jpeg') ? 'jpg' : 'png';
  return { blob, filename: `pet.${ext}` };
}

function mapMeshyStatus(raw: string | undefined): NormalizedModel3dStatus {
  const s = String(raw ?? '').toUpperCase();
  if (s === 'SUCCEEDED') return 'succeeded';
  if (s === 'IN_PROGRESS') return 'running';
  if (s === 'FAILED' || s === 'EXPIRED') return 'failed';
  return 'pending';
}

function mapTripoStatus(raw: string | undefined): NormalizedModel3dStatus {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'success') return 'succeeded';
  if (s === 'running') return 'running';
  if (s === 'failed' || s === 'cancelled') return 'failed';
  return 'pending';
}

async function handleModel3dCreate(
  request: Request,
  env: Env
): Promise<Response> {
  let body: Model3dCreateBody;
  try {
    body = (await request.json()) as Model3dCreateBody;
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const image = String(body.image ?? '').trim();
  if (!image || (!image.startsWith('data:image/') && !image.startsWith('https://') && !image.startsWith('http://'))) {
    return json(400, { error: 'missing_or_invalid_image' });
  }

  const provider = resolveModel3dProvider(body.provider, env);
  if (!provider) {
    return json(501, { error: 'model3d_not_configured' });
  }

  if (provider === 'meshy') {
    const meshyBase = (env.MESHY_API_BASE || DEFAULT_MESHY_BASE).replace(/\/$/, '');
    const upstream = await fetch(`${meshyBase}/openapi/v1/image-to-3d`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.MESHY_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        image_url: image,
        ai_model: env.MESHY_MODEL || DEFAULT_MESHY_MODEL,
        target_formats: ['glb'],
        should_texture: true,
        enable_pbr: true,
      }),
    });
    if (!upstream.ok) {
      const detail = await upstream.text().catch(() => '');
      return json(upstream.status, {
        error: 'meshy_create_failed',
        detail: detail.slice(0, 400),
      });
    }
    const created = (await upstream.json()) as { result?: string; id?: string };
    const taskId = created.result || created.id || '';
    if (!taskId) {
      return json(502, { error: 'meshy_missing_task_id' });
    }
    return json(200, {
      task_id: taskId,
      provider,
      status: 'pending',
      progress: 0,
    });
  }

  // Tripo3D v3: upload image → create image-to-model task
  const tripoBase = (env.TRIPO_API_BASE || DEFAULT_TRIPO_BASE).replace(/\/$/, '');
  let blobInfo: { blob: Blob; filename: string };
  try {
    blobInfo = await imageInputToBlob(image);
  } catch (err) {
    return json(400, {
      error: err instanceof Error ? err.message : 'invalid_image',
    });
  }

  const form = new FormData();
  form.append('file', blobInfo.blob, blobInfo.filename);
  const uploadRes = await fetch(`${tripoBase}/files`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.TRIPO_API_KEY}`,
    },
    body: form,
  });
  if (!uploadRes.ok) {
    const detail = await uploadRes.text().catch(() => '');
    return json(uploadRes.status, {
      error: 'tripo_upload_failed',
      detail: detail.slice(0, 400),
    });
  }
  const uploadJson = (await uploadRes.json()) as {
    data?: { file_token?: string };
  };
  const fileToken = uploadJson.data?.file_token;
  if (!fileToken) {
    return json(502, { error: 'tripo_missing_file_token' });
  }

  const genRes = await fetch(`${tripoBase}/generation/image-to-model`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.TRIPO_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      input: fileToken,
      model: env.TRIPO_MODEL || DEFAULT_TRIPO_MODEL,
      texture: true,
      pbr: true,
    }),
  });
  if (!genRes.ok) {
    const detail = await genRes.text().catch(() => '');
    return json(genRes.status, {
      error: 'tripo_create_failed',
      detail: detail.slice(0, 400),
    });
  }
  const genJson = (await genRes.json()) as { data?: { task_id?: string } };
  const taskId = genJson.data?.task_id || '';
  if (!taskId) {
    return json(502, { error: 'tripo_missing_task_id' });
  }
  return json(200, {
    task_id: taskId,
    provider,
    status: 'pending',
    progress: 0,
  });
}

async function fetchModel3dStatus(
  provider: Model3dProviderName,
  taskId: string,
  env: Env
): Promise<{ ok: true; task: NormalizedTaskResult } | { ok: false; status: number; error: string; detail?: string }> {
  if (provider === 'meshy') {
    const meshyBase = (env.MESHY_API_BASE || DEFAULT_MESHY_BASE).replace(/\/$/, '');
    const res = await fetch(
      `${meshyBase}/openapi/v1/image-to-3d/${encodeURIComponent(taskId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${env.MESHY_API_KEY}` },
      }
    );
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: 'meshy_status_failed', detail: detail.slice(0, 400) };
    }
    const raw = (await res.json()) as {
      id?: string;
      status?: string;
      progress?: number;
      model_urls?: { glb?: string };
      thumbnail_url?: string;
      task_error?: { message?: string };
    };
    const status = mapMeshyStatus(raw.status);
    return {
      ok: true,
      task: {
        taskId: raw.id || taskId,
        provider: 'meshy',
        status,
        progress: typeof raw.progress === 'number' ? raw.progress : status === 'succeeded' ? 100 : 0,
        glbUrl: raw.model_urls?.glb,
        thumbnailUrl: raw.thumbnail_url,
        error: raw.task_error?.message,
      },
    };
  }

  const tripoBase = (env.TRIPO_API_BASE || DEFAULT_TRIPO_BASE).replace(/\/$/, '');
  const res = await fetch(`${tripoBase}/task/${encodeURIComponent(taskId)}`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${env.TRIPO_API_KEY}` },
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    return { ok: false, status: res.status, error: 'tripo_status_failed', detail: detail.slice(0, 400) };
  }
  const raw = (await res.json()) as {
    data?: {
      task_id?: string;
      status?: string;
      progress?: number;
      output?: { model_url?: string; rendered_image_url?: string };
      error?: string;
    };
  };
  const status = mapTripoStatus(raw.data?.status);
  return {
    ok: true,
    task: {
      taskId: raw.data?.task_id || taskId,
      provider: 'tripo',
      status,
      progress:
        typeof raw.data?.progress === 'number'
          ? raw.data.progress
          : status === 'succeeded'
            ? 100
            : 0,
      glbUrl: raw.data?.output?.model_url,
      thumbnailUrl: raw.data?.output?.rendered_image_url,
      error: raw.data?.error,
    },
  };
}

async function handleModel3dStatus(
  url: URL,
  taskId: string,
  env: Env
): Promise<Response> {
  const provider = resolveModel3dProvider(
    url.searchParams.get('provider') ?? undefined,
    env
  );
  if (!provider) {
    return json(501, { error: 'model3d_not_configured' });
  }
  const res = await fetchModel3dStatus(provider, taskId, env);
  if (!res.ok) {
    return json(res.status, { error: res.error, detail: res.detail });
  }
  const { task } = res;
  return json(200, {
    task_id: task.taskId,
    provider: task.provider,
    status: task.status,
    progress: task.progress,
    ...(task.status === 'succeeded' && task.glbUrl
      ? {
          glb_proxy_path: `/v1/models3d/tasks/${encodeURIComponent(task.taskId)}/glb?provider=${task.provider}`,
        }
      : {}),
    ...(task.thumbnailUrl ? { thumbnail_url: task.thumbnailUrl } : {}),
    ...(task.error ? { error: task.error } : {}),
  });
}

async function handleModel3dDownload(
  url: URL,
  taskId: string,
  env: Env
): Promise<Response> {
  const provider = resolveModel3dProvider(
    url.searchParams.get('provider') ?? undefined,
    env
  );
  if (!provider) {
    return json(501, { error: 'model3d_not_configured' });
  }
  const res = await fetchModel3dStatus(provider, taskId, env);
  if (!res.ok) {
    return json(res.status, { error: res.error, detail: res.detail });
  }
  const { task } = res;
  if (task.status !== 'succeeded' || !task.glbUrl || !task.glbUrl.startsWith('https://')) {
    return json(task.status === 'failed' ? 502 : 409, {
      error: 'glb_not_ready',
      status: task.status,
    });
  }
  const upstream = await fetch(task.glbUrl);
  if (!upstream.ok) {
    return json(502, {
      error: 'glb_fetch_failed',
      upstreamStatus: upstream.status,
    });
  }
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': 'model/gltf-binary',
      'Cache-Control': 'private, max-age=300',
      ...CORS,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS });
    }

    const url = new URL(request.url);
    const route = routePath(url.pathname, request.method);
    if (!route) {
      return json(404, { error: 'not_found' });
    }

    if (!bearerOk(request, env)) {
      return unauthorized();
    }

    if (route.kind === 'models3d_create') {
      return handleModel3dCreate(request, env);
    }
    if (route.kind === 'models3d_status') {
      return handleModel3dStatus(url, route.taskId, env);
    }
    if (route.kind === 'models3d_glb') {
      return handleModel3dDownload(url, route.taskId, env);
    }

    if (!env.GEMINI_API_KEY) {
      return json(500, { error: 'gateway_misconfigured' });
    }

    if (route.kind === 'chat') return proxyChatCompletions(request, env);
    if (route.kind === 'quest_tap') return handleQuestTap(request, env);
    if (route.kind === 'quest_command') return handleQuestCommand(request, env);
    return handleImageGenerations(request, env);
  },
};
