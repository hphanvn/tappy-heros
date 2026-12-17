# AI Provider Integration Guide (Tappy Heroes)

| Field | Value |
| :--- | :--- |
| **Status** | How-to (ops + eng) |
| **Audience** | Founder, PWA eng, anyone wiring real AI into Evolution / Coach |
| **Canon** | [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) · [`ai-hero-coach-architecture.md`](./ai-hero-coach-architecture.md) |
| **Updated** | 2026-10-15 (Gemini gateway wired) |

This guide explains **how AI is wired today**, why you do **not** paste a raw API token into the phone UI, and how to plug in **Meta Muse (default)**, **Google Gemini**, or work with **Cursor** to ship adapters — without breaking hub contracts.

---

## 1. What “AI in the project” means

There are **two parent-facing AI surfaces**. The hub never calls vendors directly.

| Surface | What AI does | Parent sees | Hub sees |
| :--- | :--- | :--- | :--- |
| **AI Quest Evolution** | Class assign + L1/Geared adventure plates + optional congrats WAV | Adventure art inbox → Approve | After Approve: `evolution.status=ready` + HTTPS asset URLs → prefetch → Geared on complete |
| **AI Hero Coach** | Personality / quest pack suggestions | More → AI Hero Coach | Nothing (quests sync like normal) |

Without gateway env vars, both fall back to **offline-safe stubs**:

- Evolution: **Rules** class assign + **ClassKit** placeholder plates  
- Coach: **Rules** curriculum planner  

That is why “Adventure art” can appear but look empty / weird / never show a real character on glass.

---

## 2. Security rule (non-negotiable)

```text
❌ Never put META_MODEL_API_KEY / GEMINI_API_KEY / OPENAI_API_KEY in the PWA bundle
❌ Never add an “API token” field in the parent app UI for production keys

✅ PWA holds only a gateway bearer (VITE_*_API_KEY) that unlocks YOUR worker
✅ Real provider secrets live in Cloudflare Worker secrets / server env
```

Ports keep domain clean:

| Port | File | Used by |
| :--- | :--- | :--- |
| `ILlmProvider` | `app/src/domain/ports/ILlmProvider.ts` | Coach + Evolution class assign |
| `IImageGenProvider` | `app/src/domain/ports/IImageGenProvider.ts` | Evolution L1 / Geared |
| `IObjectStore` | `app/src/domain/ports/IObjectStore.ts` | Publish plates to CDN (today often `MemoryObjectStore`) |

DI factory: `app/src/domain/evolution/createEvolutionRuntime.ts`.

---

## 3. End-to-end flow (Evolution)

```text
1. Parent creates quest + assigns child
2. Parent opens Quests → expands card → collapses card
      → EvolutionService.beginForTask()  (generating)
3. Orchestrator:
      ClassAssigner → ILlmProvider (or Rules)
      ImageGen L1 + Geared → IImageGenProvider (Muse → ClassKit → Fake)
      Transcode → THIMG1; optional TTS WAV
      ObjectStore.put → public HTTPS URLs
4. Status → awaiting_approval  (parent Inbox / “Approve art”)
5. Parent Approve → status ready + HOUSEHOLD_STATE_SYNC with nested evolution.assets
6. Hub HTTPS-fetches L1 + Geared (real CDN only — device no longer paints synthetic noise)
7. Kid NFC complete → Geared plate + congrats line on celebration
```

**You will not see a real AI character on the hub until steps 4–6 succeed with real URLs.**

---

## 4. Quick start — Meta Muse (default product path)

### 4.1 Files already in the repo

| Piece | Path |
| :--- | :--- |
| Muse image adapter | `app/src/adapters/ai/image/MuseImageAdapter.ts` |
| OpenAI-compatible LLM | `app/src/adapters/ai/OpenAiCompatibleAdapter.ts` |
| Meta gateway worker | `workers/meta-model-gateway/` |
| Coach-only gateway | `workers/coach-gateway/` |
| Env template | `app/.env.example` |

### 4.2 Run the Meta gateway locally

```bash
cd workers/meta-model-gateway

# One-time: put secrets (Wrangler)
# META_UPSTREAM_BASE = Meta OpenAI-compatible API base, e.g. https://api.meta.ai/v1
# META_MODEL_API_KEY  = Meta provider secret (server-only)
# META_GATEWAY_TOKEN  = shared bearer the PWA will send (e.g. dev-meta-token)

npx wrangler secret put META_MODEL_API_KEY
npx wrangler secret put META_GATEWAY_TOKEN

# Or for local .dev.vars (gitignored) — see Wrangler docs
# META_UPSTREAM_BASE=https://api.meta.ai/v1
# META_MODEL_API_KEY=...
# META_GATEWAY_TOKEN=dev-meta-token

npx wrangler dev
# listens on http://127.0.0.1:8787 by default
```

Gateway routes:

| PWA path | Upstream |
| :--- | :--- |
| `POST /v1/chat/completions` | Muse Spark (class assign) |
| `POST /v1/images/edits` | Muse Image |
| `POST /v1/images/generations` | Muse Image |

### 4.3 Point the PWA at the gateway

Create `app/.env.local` (gitignored; preferred) or extend `app/.env.development`:

```bash
VITE_TH_BUILD=dev

# LLM (class assign + Coach)
VITE_COACH_LLM_BASE_URL=http://127.0.0.1:8787/v1
VITE_COACH_LLM_API_KEY=dev-meta-token

# Image (Evolution plates)
VITE_META_IMAGE_BASE_URL=http://127.0.0.1:8787/v1
VITE_META_IMAGE_API_KEY=dev-meta-token
```

Restart Vite after any `VITE_*` change:

```bash
cd app && npm install && npm run dev
# or: npm run build && serve dist
```

### 4.4 Smoke test

1. Pair hub + add child + create an assigned quest.  
2. Quests → open card → **collapse** → chip **Art generating**.  
3. Today / Adventure art → **Approve**.  
4. Chip becomes **Art on hub**; Serial should log Evolution prefetch (not `stock path (no synthetic)`).  
5. Due quest → band complete → Geared plate on celebration.

### 4.5 Known gaps (read this)

| Gap | Effect | Next eng step |
| :--- | :--- | :--- |
| Muse path requires **face bytes**; PWA does not yet pass `avatarDataUrl` into `runChildJob` | Muse throws → router falls to ClassKit | Wire face capture into Evolution job |
| Runtime uses `MemoryObjectStore` + fake `cdn.kiddoji.com` URLs | Hub HTTPS 404 → stock path on device | Wire R2 `IObjectStore` + real public CDN base |
| ClassKit returns stub `CLASSKIT:…` bytes, not THIMG1 | Fine for UI status; **not** a pretty hub plate | Replace ClassKit with real CDN kit plates (§3.4) |

---

## 5. Integrate Google Gemini

Gemini is **not** the product default, but it fits the same ports. Prefer a **thin-client IoT proxy**: the **ESP32-S3 Hero Hub** captures hardware events (NFC Hero Band tap, button) and sends a lightweight payload to a serverless backend (**Cloudflare Workers**), which calls the Gemini API and returns compact JSON, downscaled LVGL sprite data, or I2S audio streams. Keeping the Gemini call on the backend protects the API key from firmware extraction and avoids heavy TLS/JSON parsing on the microcontroller.

### 5.1 Select the right Gemini models per subsystem

Based on [Gemini Developer API pricing](https://aistudio.google.com/docs/pricing), split AI workloads across specialized models so each event only pays for the capability it needs:

| Tappy Heroes Subsystem | Recommended Model ID | Free Tier | Paid Tier Rate (USD) | Why It Fits |
| :--- | :--- | :--- | :--- | :--- |
| **Quest Dialogue & Chore State Evaluation** | `gemini-3.5-flash-lite` *(or `gemini-3.1-flash-lite`)* | Free | $0.25–$0.30 / 1M input · $1.50–$2.50 / 1M output | Ultra-low latency for NFC tap responses; ideal for strict JSON schemas back to the ESP32-S3. |
| **Complex Weekly Quest Scheduling / Parent Agent** | `gemini-3.8-flash` | Free | $0.75 / 1M input · $3.75 / 1M output *(through Dec 31, 2026)* | Stronger multi-step reasoning for chore difficulty, streaks, and behavioral nudges. |
| **Hero Hub Voice Feedback (I2S Audio)** | `gemini-3.8-flash-lite-tts` *(or `gemini-3.8-flash-tts`)* | Free | $0.50 / 1M text input · ~$0.0015 per 10s audio output | Expressive character voice clips streamed to the hub speaker over I2S. |
| **Hero Evolution & Custom Sprites** | `gemini-3.1-flash-lite-image` *(or `gemini-nano-banana-2.1`)* | Not available | ~$0.0336 per 1K image | `nano-banana-2.1` supports multi-turn character consistency so a hero evolves while keeping its core look. |

### 5.2 Step-by-step implementation

#### Step 1 — Generate and secure the API key

1. In Google AI Studio → **API keys** → **Create API key**.
2. Start on the **Free Tier** for development (`gemini-3.8-flash`, `gemini-3.5-flash-lite`, `gemini-3.8-flash-lite-tts`). Image generation (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-2.1`) requires the **Paid Tier**.
3. Store the key in backend env — never in ESP32-S3 firmware or the PWA bundle:

```bash
npx wrangler secret put GEMINI_API_KEY
```

#### Step 2 — Unified SDK & structured JSON on the backend

Install the current unified Google GenAI SDK ([`@google/genai`](https://ai.google.dev/gemini-api/docs/libraries)) — avoid the legacy `@google/generative-ai` package:

```bash
npm install @google/genai
```

When a child taps their **Hero Band** on the **Hero Hub**, the ESP32-S3 needs a predictable, fixed-size JSON payload it can parse with `cJSON` or `ArduinoJson`. Use `responseJsonSchema` and `systemInstruction` to lock the format and enforce child-safe tone:

```typescript
import { GoogleGenAI } from '@google/genai';

export interface Env {
  GEMINI_API_KEY: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });

    const { childName, heroName, heroStage, completedChore, currentStreak } =
      (await request.json()) as {
        childName: string;
        heroName: string;
        heroStage: number;
        completedChore: string;
        currentStreak: number;
      };

    const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents:
        `Child: ${childName} | Hero: ${heroName} (Stage ${heroStage}) | ` +
        `Completed Chore: "${completedChore}" | Streak: ${currentStreak} days.`,
      config: {
        systemInstruction:
          'You are the Quest Master inside Tappy Heroes, a screen-free gamified chore companion for kids. ' +
          'Keep questDialogue under 140 characters so it fits on a small pixel-art display and speaks in under 8 seconds. ' +
          'Always be enthusiastic, encouraging, and strictly child-safe.',
        temperature: 0.7,
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            questDialogue: { type: 'string', description: 'Short celebratory message from the Hero' },
            xpAwarded: { type: 'integer', description: 'XP earned between 10 and 50' },
            shouldEvolve: { type: 'boolean', description: 'True if streak >= 5 and ready to evolve' },
            animationId: { type: 'string', enum: ['IDLE_HAPPY', 'LEVEL_UP', 'FIREWORKS', 'SLEEPY'] },
            ledHexColor: { type: 'string', description: '6-char hex color for Hero Hub RGB LEDs, e.g., 00FF88' },
          },
          required: ['questDialogue', 'xpAwarded', 'shouldEvolve', 'animationId', 'ledHexColor'],
        },
      },
    });

    return new Response(response.text, {
      headers: { 'Content-Type': 'application/json' },
    });
  },
};
```

#### Step 3 — I2S voice synthesis and hero evolution sprites

Once core quest JSON works, chain two specialized backend calls before replying to the hub:

1. **Voice Feedback (`gemini-3.8-flash-lite-tts`):** Pass `questDialogue` into the TTS model. On the Worker, format output as raw 16-bit PCM (16 kHz or 24 kHz mono) so the ESP32-S3 can pipe the HTTP response stream into `i2s_channel_write()` without a heavy MP3/AAC decoder in RAM.
2. **2.5D / Pixel-Art Hero Evolution (`gemini-nano-banana-2.1` or `gemini-3.1-flash-lite-image`):** When `shouldEvolve` is `true`, enqueue an async job (e.g. Cloudflare Queues) with the previous stage’s reference image and a prompt for the new evolution. Resize the 1K result to display resolution and convert to an **LVGL-compatible RGB565** `.bin` the hub can fetch and cache to LittleFS/SPIFFS.

#### Step 4 — Connect the ESP32-S3 Hero Hub firmware

Keep AI completely decoupled inside the network service layer:

1. **Trigger on NFC Tap:** When the NFC task reads a Hero Band UID, push an event to a dedicated network FreeRTOS task (never block the LVGL UI loop).
2. **POST Compact State:** Send a small JSON body via `esp_http_client`, e.g. `{"childName":"Leo","heroName":"Ember","heroStage":2,"completedChore":"Brush Teeth","currentStreak":5}`.
3. **Render & Play:** Parse the 5-field JSON with `cJSON`, update the LVGL label and sprite state (`animationId`), set RGB LEDs to `ledHexColor`, and stream TTS audio over I2S.

#### Step 5 — Optimize production costs

- **Context Caching for static lore:** If system prompts include extensive world-building, evolution trees, or chore catalogs, enable **Context Caching** ($0.025–$0.03 per 1M tokens on Flash-Lite) so every NFC tap is not billed at full input rates.
- **Batch API for daily quest generation:** Overnight personalized quests do not need real-time latency; the **Batch API** cuts token costs by **50%**.
- **Cloudflare AI Gateway:** Place [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/) in front of Gemini for edge caching of repeated prompts, rate limiting per hub device ID, and spend caps.

### 5.3 Parent PWA / Evolution ports (same hexagonal shape)

Parent surfaces (Coach + Evolution class-assign) still go through `ILlmProvider` / `IImageGenProvider` — never call Gemini from the browser.

**Option A — `workers/gemini-gateway` (recommended; already in repo)**

1. Run the gateway:

```bash
cd workers/gemini-gateway
cp .dev.vars.example .dev.vars   # set GEMINI_API_KEY + GEMINI_GATEWAY_TOKEN
npx wrangler dev
```

2. PWA (`app/.env.local`):

```bash
VITE_COACH_LLM_PROVIDER=gemini
VITE_COACH_LLM_BASE_URL=http://127.0.0.1:8787/v1
VITE_COACH_LLM_API_KEY=dev-gemini-token
# Optional plates (Muse → Gemini → ClassKit fallback chain):
VITE_GEMINI_IMAGE_BASE_URL=http://127.0.0.1:8787/v1
VITE_GEMINI_IMAGE_API_KEY=dev-gemini-token
```

`VITE_COACH_LLM_PROVIDER=gemini` selects aliases in `app/src/adapters/ai/geminiModels.ts`
(`evo-class-fast` / `coach-fast` → `gemini-3.5-flash-lite`, strong → `gemini-3.8-flash`).

Gateway routes: `/v1/chat/completions`, `/v1/quest-tap` (NFC JSON), `/v1/images/generations`.

**Option B — Gemini via existing `coach-gateway` (chat only)**

```bash
COACH_UPSTREAM_BASE=https://generativelanguage.googleapis.com/v1beta/openai
COACH_UPSTREAM_API_KEY=<GEMINI_API_KEY>
COACH_GATEWAY_TOKEN=dev-gemini-token
```

Same PWA `VITE_COACH_LLM_PROVIDER=gemini` + base/bearer as above. No `quest-tap` / image routes.

**Gemini for Evolution plates (images)**

`GeminiImageAdapter` (`app/src/adapters/ai/image/GeminiImageAdapter.ts`) is registered in
`createEvolutionRuntime` after Muse and before ClassKit. It calls the gemini-gateway
`/v1/images/generations` route (model `gemini-3.1-flash-lite-image`). Return PNG/WebP;
existing transcoder converts for hub; publish via real `IObjectStore` so the hub can HTTPS-fetch.

### 5.4 Gemini checklist

- [ ] Gateway / Worker holds `GEMINI_API_KEY` (Wrangler secret)  
- [ ] PWA only has `VITE_*` gateway bearer + base URL  
- [ ] Hub firmware never embeds the provider key  
- [ ] Alias map uses real Gemini model ids (`gemini-3.5-flash-lite`, `gemini-3.8-flash`, …)  
- [ ] NFC tap path returns fixed JSON schema (`questDialogue`, `xpAwarded`, `shouldEvolve`, `animationId`, `ledHexColor`)  
- [ ] TTS downsampled to PCM for I2S; evolution sprites as LVGL RGB565 when enabled  
- [ ] Approve → sync still emits `schema_version: 1` nested `assets`  
- [ ] Hub prefetch logs OK (not CDN 404)

---


## 6. Working with Cursor on this AI stack

Cursor is the **IDE / agent** you use to change the repo — it is **not** a drop-in image/LLM vendor for the kid hub.

### 6.1 What Cursor is good for here

| Task | How |
| :--- | :--- |
| Implement a new adapter | Ask Cursor to scaffold `ILlmProvider` / `IImageGenProvider` + unit tests under `app/src/__tests__/` |
| Wire env + gateway | Point it at `workers/*-gateway/README.md` + `app/.env.example` |
| Hillclimb Evolution evals | Use repo eval / e2e suites (`scripts/system-e2e`, `evo-*` suites) |
| Debug “no art on hub” | Trace Approve → `syncWire.ts` → hub `[Evolution]` Serial |

### 6.2 What Cursor is **not**

- Not a substitute for `META_MODEL_API_KEY` / `GEMINI_API_KEY`  
- Not an OpenAI-compatible CDN the hub can `HTTPS GET` at quest time  
- Not something you paste into `VITE_META_IMAGE_API_KEY` for production kids  

### 6.3 Suggested Cursor prompts (copy/paste)

**Add Gemini LLM behind the gateway**

```text
Implement Gemini as an OpenAI-compatible upstream for workers/coach-gateway
(or a thin @google/genai Worker) and map evo-class-fast → gemini-3.5-flash-lite,
evo-class-strong → gemini-3.8-flash, coach-fast → gemini-3.5-flash-lite in
createEvolutionRuntime.ts. Do not put GEMINI_API_KEY in any VITE_ env or firmware.
Add a unit test that mocks fetch / generateContent.
```

**Gemini NFC tap Worker (structured JSON + optional TTS)**

```text
Add a Cloudflare Worker that accepts POST {childName, heroName, heroStage,
completedChore, currentStreak}, calls gemini-3.5-flash-lite with responseJsonSchema
for questDialogue/xpAwarded/shouldEvolve/animationId/ledHexColor, and optionally
chains gemini-3.8-flash-lite-tts to 16 kHz mono PCM for ESP32 I2S. Secret:
GEMINI_API_KEY via wrangler. No provider key on device.
```

**Wire face into Muse jobs**

```text
Pass child avatarDataUrl (as face bytes) into EvolutionService.runChildJob
when present, so MuseImageAdapter can run evo-face-25d instead of falling
to ClassKit. Keep face out of MQTT and durable quest rows after terminal.
```

**Real CDN for plates**

```text
Replace MemoryObjectStore in createEvolutionRuntime with an R2-backed
IObjectStore + VITE_/worker public CDN base so hub HTTPS prefetch succeeds
on device (no synthetic plates).
```

---

## 7. Env reference

### 7.1 PWA (`app/.env.local` / `.env.development`)

| Variable | Required for | Notes |
| :--- | :--- | :--- |
| `VITE_COACH_LLM_BASE_URL` | Coach + Evolution class assign | Gateway `/v1` base |
| `VITE_COACH_LLM_API_KEY` | Same | Gateway bearer (not provider key) |
| `VITE_META_IMAGE_BASE_URL` | Muse Evolution images | Falls back to coach base if unset |
| `VITE_META_IMAGE_API_KEY` | Muse Evolution images | Falls back to coach key if unset |
| `VITE_EVOLUTION_KIT_ONLY` | Force ClassKit | `1` / `true` kills Muse |

### 7.2 Meta gateway (`workers/meta-model-gateway`)

| Variable | Where |
| :--- | :--- |
| `META_UPSTREAM_BASE` | Meta OpenAI-compatible base |
| `META_MODEL_API_KEY` | **Secret** — Meta |
| `META_GATEWAY_TOKEN` | **Secret** — must match PWA `VITE_*_API_KEY` |

### 7.3 Coach gateway (`workers/coach-gateway`)

| Variable | Where |
| :--- | :--- |
| `COACH_UPSTREAM_BASE` | OpenAI / Gemini OpenAI-compat / etc. |
| `COACH_UPSTREAM_API_KEY` | **Secret** — provider |
| `COACH_GATEWAY_TOKEN` | **Secret** — matches `VITE_COACH_LLM_API_KEY` |

### 7.4 Gemini gateway (`workers/gemini-gateway`)

| Variable | Where |
| :--- | :--- |
| `GEMINI_API_KEY` | **Secret** — Google AI Studio key (Worker only; never firmware / PWA) |
| `GEMINI_GATEWAY_TOKEN` | **Secret** — must match PWA `VITE_COACH_LLM_API_KEY` / hub bearer |
| `VITE_COACH_LLM_PROVIDER` | PWA — set to `gemini` to select Gemini model aliases |
| `VITE_GEMINI_IMAGE_BASE_URL` | PWA — optional; defaults to coach base when provider is gemini |
| `VITE_GEMINI_IMAGE_API_KEY` | PWA — gateway bearer only |

---

## 8. Adding a brand-new provider (template)

1. **Decide port:** LLM → `ILlmProvider`; images → `IImageGenProvider`.  
2. **Never import vendor SDK in `domain/`.** Adapter lives under `app/src/adapters/ai/`.  
3. **Put secrets on a Worker** that speaks OpenAI-shaped HTTP to the PWA.  
4. **Register** in `createEvolutionRuntime.ts` (or Coach factory) **before** stub fallbacks.  
5. **Tests:** ping + one mocked `generate` / `complete` (see `MuseImageAdapter` / `MetaModelGateway` tests).  
6. **Hub contract unchanged:** only nested MQTT `evolution.assets` URLs + THIMG1 blobs.  
7. **Document** env vars in `app/.env.example` and this guide.

---

## 9. Production checklist

- [ ] Gateway deployed (Cloudflare Worker) with rotated secrets  
- [ ] PWA production build uses **HTTPS gateway URL** + short-lived / rotatable bearer  
- [ ] No provider keys in client bundle (`npm run build:release` + secrets guard tests)  
- [ ] Real `IObjectStore` (R2) + public CDN base reachable by hub  
- [ ] Face capture path for Muse (or accept kit-only product)  
- [ ] Congrats WAV hosted (or accept silent celebrate)  
- [ ] Field Serial: prefetch OK; complete shows Geared (not stock-only, not teal/gold noise)  
- [ ] Parent: collapse → Approve → **Art on hub** before kid plays  

---

## 10. Troubleshooting

| Symptom | Likely cause | Fix |
| :--- | :--- | :--- |
| No Adventure art chips | Quest never collapsed / no assignees | Collapse assigned quest card |
| Stuck on Art generating | Gateway down / bad bearer | Check Worker logs; `VITE_*` match `*_GATEWAY_TOKEN` |
| Approve works, hub stock only | CDN URL 404 / MemoryObjectStore | Wire R2; verify hub can GET URLs |
| Weird teal/gold plate | Old firmware synthetic fallback | Flash build with device synthetic ban (#165+) |
| Muse never runs | No face bytes / no `VITE_META_IMAGE_*` | Set env + face wire-up |
| ClassKit only forever | `VITE_EVOLUTION_KIT_ONLY=1` | Unset kill-switch |

---

## 11. Related files (bookmark)

```text
docs/tech-design/ai-hero-evolution-architecture.md
docs/tech-design/ai-hero-coach-architecture.md
app/src/domain/evolution/createEvolutionRuntime.ts
app/src/domain/evolution/syncWire.ts
app/src/adapters/ai/geminiModels.ts
app/src/adapters/ai/image/MuseImageAdapter.ts
app/src/adapters/ai/image/GeminiImageAdapter.ts
app/src/adapters/ai/image/ClassKitAdapter.ts
app/src/adapters/ai/OpenAiCompatibleAdapter.ts
workers/gemini-gateway/
workers/meta-model-gateway/
workers/coach-gateway/
app/.env.example
```

*End of guide — keep provider SDKs behind ports + gateways; hub stays thin.*
