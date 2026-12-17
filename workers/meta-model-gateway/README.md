# Meta Model Gateway (Hero Evolution + Coach)

Tiny path-routing proxy so the PWA never holds `META_MODEL_API_KEY`.

| Path | Upstream |
| :--- | :--- |
| `/v1/chat/completions` | Meta → `muse-spark-1.3` (class assign) |
| `/v1/images/edits` | Meta → `muse-image-1.0` |
| `/v1/images/generations` | Meta → `muse-image-1.0` |

## Env

| Variable | Purpose |
| :--- | :--- |
| `META_UPSTREAM_BASE` | OpenAI-compatible Meta API base (no trailing slash issues) |
| `META_MODEL_API_KEY` | Server-only Meta secret |
| `META_GATEWAY_TOKEN` | Shared bearer the PWA sends |

## Run (Wrangler)

```bash
cd workers/meta-model-gateway
wrangler dev
```

Point the PWA at:

```bash
VITE_COACH_LLM_BASE_URL=http://127.0.0.1:8787/v1
VITE_COACH_LLM_API_KEY=dev-meta-token
VITE_META_IMAGE_BASE_URL=http://127.0.0.1:8787/v1
VITE_META_IMAGE_API_KEY=dev-meta-token
```

Without these, Evolution uses Rules class assign + ClassKit plates (offline-safe).
