# Gemini Gateway (Coach + Evolution + Hub NFC)

Proxies Google Gemini so the PWA and ESP32-S3 Hero Hub never hold `GEMINI_API_KEY`.

| Path | Purpose |
| :--- | :--- |
| `POST /v1/chat/completions` | OpenAI-compatible chat → Gemini (Coach + Evolution class-assign) |
| `POST /v1/quest-tap` | Structured JSON for NFC Hero Band taps (hub thin-client) |
| `POST /v1/images/generations` | Gemini image model → OpenAI-shaped `{ data: [{ b64_json }] }` |
| `POST /v1/models3d/generations` | Image-to-3D GLB task via Meshy v1 or Tripo v3 |
| `GET /v1/models3d/tasks/:id` | Poll normalized Image-to-3D task status & progress |
| `GET /v1/models3d/tasks/:id/glb` | Stream generated `.glb` binary server-side |

## Env

| Variable | Purpose |
| :--- | :--- |
| `GEMINI_API_KEY` | **Secret** — Google AI Studio key |
| `GEMINI_GATEWAY_TOKEN` | **Secret** — bearer the PWA / hub send |
| `GEMINI_OPENAI_BASE` | Optional; default Gemini OpenAI-compat base |
| `GEMINI_API_BASE` | Optional; default native `v1beta` root |
| `GEMINI_QUEST_MODEL` | Optional; default `gemini-3.5-flash-lite` |
| `GEMINI_IMAGE_MODEL` | Optional; default `gemini-3.1-flash-lite-image` |
| `MODEL3D_PROVIDER` | Optional; `'meshy'` or `'tripo'` (defaults to whichever key is set) |
| `MESHY_API_KEY` | Optional **Secret** — Meshy Image-to-3D v1 key |
| `TRIPO_API_KEY` | Optional **Secret** — Tripo3D v3 API key |

## Deploy

Production auto-deploys via **Cloudflare Workers Builds** on `master` (same repo as the PWA).

The **repo-root** `wrangler.jsonc` is the PWA (`tappy-heroes` → `assets.directory = ./app/dist`).
If this Worker’s Deploy command is plain `npx wrangler deploy` with Root `/`, Wrangler
loads that file and fails with `app/dist` not found.

**Recommended (Root = repo root, explicit config):**

| Setting | Value |
| :--- | :--- |
| Worker name | `tappyheroes-gemini-gateway` |
| Root directory | `/` (repo root) |
| Build command | _(empty)_ |
| Deploy command (production) | `npx wrangler deploy -c workers/gemini-gateway/wrangler.jsonc` |
| Deploy command (preview) | `npx wrangler preview -c workers/gemini-gateway/wrangler.jsonc` |
| Watch paths (include) | `workers/gemini-gateway/**` |

`wrangler.jsonc` must include `"previews": {}` (or Preview-specific bindings) — required by
`npx wrangler preview` on PR branches.

**Alternative:** Root = `workers/gemini-gateway` and Deploy = `npx wrangler deploy` (no `-c`).

Repair scripts (need a user API token with **Workers Builds Configuration: Edit**):

- `.github/workflows/fix-workers-builds.yml` — patches **tappy-heroes** + **gemini-gateway**
- `.github/workflows/fix-gemini-gateway-builds.yml` — gemini-gateway only (legacy)

Manual one-shot: `cd workers/gemini-gateway && npx wrangler deploy`.

Image generation uses the Google AI Studio key’s **image quota**. A free-tier 429 makes the PWA fall back to the ClassKit placeholder — enable billing (or wait for reset) on that key.

Evolution requests hub plate size (`160x240`). The gateway maps that to Gemini `imageConfig` (`2:3` aspect; `0.5K` when the model supports it, else `1K` on Lite).

## Run (Wrangler)

```bash
cd workers/gemini-gateway
cp .dev.vars.example .dev.vars   # fill GEMINI_API_KEY
npx wrangler secret put GEMINI_API_KEY      # production
npx wrangler secret put GEMINI_GATEWAY_TOKEN
npx wrangler dev
# listens on http://127.0.0.1:8787 by default
```

## Point the PWA at Gemini

```bash
# app/.env.local
VITE_COACH_LLM_PROVIDER=gemini
VITE_COACH_LLM_BASE_URL=http://127.0.0.1:8787/v1
VITE_COACH_LLM_API_KEY=dev-gemini-token
# Optional: Evolution plates via Gemini images
VITE_GEMINI_IMAGE_BASE_URL=http://127.0.0.1:8787/v1
VITE_GEMINI_IMAGE_API_KEY=dev-gemini-token
```

`VITE_COACH_LLM_PROVIDER=gemini` switches Coach / Evolution class aliases to
`gemini-3.5-flash-lite` / `gemini-3.8-flash` (see `app/src/adapters/ai/geminiModels.ts`).

## Hub NFC quest-tap

```http
POST /v1/quest-tap
Authorization: Bearer <GEMINI_GATEWAY_TOKEN>
Content-Type: application/json

{
  "childName": "Leo",
  "heroName": "Ember",
  "heroStage": 2,
  "completedChore": "Brush Teeth",
  "currentStreak": 5
}
```

Response (fixed schema for `cJSON` / ArduinoJson):

```json
{
  "questDialogue": "…",
  "xpAwarded": 25,
  "shouldEvolve": true,
  "animationId": "LEVEL_UP",
  "ledHexColor": "00FF88"
}
```

Without this gateway, leave `VITE_COACH_LLM_*` unset — Coach / Evolution stay on Rules + ClassKit.
