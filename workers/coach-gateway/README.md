# AI Hero Coach LLM Gateway (Phase B)

Tiny OpenAI-compatible proxy so the PWA never holds raw provider API keys.

For Gemini-specific routes (NFC `quest-tap` + image generations), prefer
[`../gemini-gateway`](../gemini-gateway/). This worker still works as a plain
chat proxy pointed at Gemini’s OpenAI-compatible endpoint.

## Env

| Variable | Purpose |
| :--- | :--- |
| `COACH_UPSTREAM_BASE` | e.g. `https://api.openai.com/v1` or Gemini OpenAI-compat |
| `COACH_UPSTREAM_API_KEY` | Provider secret |
| `COACH_GATEWAY_TOKEN` | Shared bearer the PWA sends as `VITE_COACH_LLM_API_KEY` |

### Gemini via this gateway

```bash
COACH_UPSTREAM_BASE=https://generativelanguage.googleapis.com/v1beta/openai
COACH_UPSTREAM_API_KEY=<GEMINI_API_KEY>
COACH_GATEWAY_TOKEN=dev-gemini-token
```

PWA:

```bash
VITE_COACH_LLM_PROVIDER=gemini
VITE_COACH_LLM_BASE_URL=http://127.0.0.1:8787/v1
VITE_COACH_LLM_API_KEY=dev-gemini-token
```

## Run (Wrangler)

```bash
cd workers/coach-gateway
wrangler dev
```

Point the PWA at:

```bash
VITE_COACH_LLM_BASE_URL=http://127.0.0.1:8787/v1
VITE_COACH_LLM_API_KEY=dev-coach-token
```

Without this gateway, leave `VITE_COACH_LLM_*` unset — Coach uses the deterministic Rules planner.
