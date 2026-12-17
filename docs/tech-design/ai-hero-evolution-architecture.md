# AI-Driven 2.5D Hero Evolution — Production Architecture

| Field | Value |
| :--- | :--- |
| **Status** | **Side-path SSOT (v1.7)** — Muse plate/WAV pipeline still in-tree; **not** the kid Collection reward. Live reward: [`pet-companion-gameplay.md`](./pet-companion-gameplay.md) |
| **Date** | 2026-11-11 |
| **Product** | Tappy Heroes Companion PWA + ESP32-S3 Hero Hub (WT32-SC01 Plus) |
| **Audience** | Firmware (C++/FreeRTOS), PWA/TS, cloud/AI eng, privacy |
| **Related** | [`pet-companion-gameplay.md`](./pet-companion-gameplay.md), [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md), [`ai-hero-coach-architecture.md`](./ai-hero-coach-architecture.md) (§5 ports), [`mqtt_traffic_scale_audit.md`](./mqtt_traffic_scale_audit.md), [`system-architecture.md`](../app-design/system-architecture.md), **QA:** [`EVOLUTION_TEST_PLAN.md`](../../scripts/system-e2e/EVOLUTION_TEST_PLAN.md) |

> **Product rule (2026-11):** Hub **Collection** binds Pet Arena `pet_collection` only. Completed Muse/adventure-art quest L1s must **not** appear as Collection plates. Celebration glass prefers the active pet companion.

---

## 0. Executive verdict (read this first)

**Do not invent a parallel control plane.** Hero Evolution rides the existing SSOT stack:

| Plane | Authority | Protocol | Carries |
| :--- | :--- | :--- | :--- |
| Config / quest / evolution metadata | PWA → Hub | MQTT QoS 1 `HOUSEHOLD_STATE_SYNC` | Manifest pointers, class, copy, readiness flags |
| Binary art + audio | CDN (R2) → Hub | HTTPS GET | Pre-baked RGB565 `.bin` + short WAV |
| Long AI jobs | Web App → Job API → workers | REST (async) | Face→asset pipeline; **never** on the NFC path |
| Completions | Hub → PWA | MQTT QoS 1 outcomes | Same as today; evolution is a *display* transition |

**Non-negotiables that already match product constraints**

1. **Pre-generate on Quest create.** NFC tap only swaps pre-fetched local assets + plays local/CDN-cached WAV. No inference on tap.
2. **Zero face PII in durable stores.** Face stays in browser RAM (or a single ephemeral upload blob with TTL ≤ job lifetime). DB/CDN store only stylized game art.
3. **Hub stays thin & online.** No offline asset fallback beyond “show stock hero + loading chip until ready.” Wi-Fi required.
4. **MQTT never carries pixels.** Broker buffer is 16 KiB (`Esp32MqttCloudAdapter`). Images follow the voice pattern: URL on MQTT, bytes over HTTPS.
5. **LVGL today has `LV_USE_PNG 0`.** Runtime JPEG/PNG decode is a trap. Backend **must** emit RGB565 (optionally +A8) `lv_img_dsc`-compatible blobs. Do not enable lodepng “for convenience.”
6. **AI is ports-only; Muse is the default adapter.** Domain never imports vendor SDKs. Production aliases resolve to **Meta Muse Spark + Muse Image** (§0.6). Same contract discipline as Coach `ILlmProvider`.

---

## 0.5 Principal architect review — decoupling & flexibility

### 0.5.1 Coupling audit of v1.0 (what was too rigid)

| Smell in v1.0 draft | Risk | Fix in v1.1 |
| :--- | :--- | :--- |
| Narrative treated Muse as optional glue (IP-Adapter era) | Misses Meta Model API / Facebook ecosystem path | **Default = Muse Image + Muse Spark** (§0.6); still behind ports |
| Schema example hard-coded OpenAI model ids | Fights Meta-default strategy; Coach solved aliases | Domain asks `evo-class-fast` → default `muse-spark-1.3` |
| Job API implied as “Vercel-shaped” | Hosting lock-in | Job API is a **port surface** (`IEvolutionJobService`); deploy on Vercel, CF Workers, Fly, or k8s |
| CDN assumed R2-only | Storage lock-in | `IObjectStore` (R2 / S3 / GCS adapters) |
| TTS implied bundled with image worker | Can’t mute audio or swap voice vendor | Optional `ITtsProvider`; silence / stock WAV allowed |
| Class enum + prompts baked into worker code | Product can’t A/B copy or add RANGER without redeploy | Versioned **prompt packs** + `ClassCatalog` config |
| Hub knew about “AI” failure modes | Firmware churn when providers change | Hub only sees `evolution.status` + URLs; provider meta stays in job store / PWA |

**Stability rule:** The only contracts that may be slow to change are (1) hub `THIMG1` + WAV, (2) MQTT `evolution` manifest fields, (3) port interfaces. Everything else is an adapter or config.

### 0.5.2 Hexagonal planes (reuse Coach, extend for multimodal)

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ EVOLUTION DOMAIN (no vendor imports)                                      │
│  ClassAssigner · EvolutionOrchestrator · ManifestBuilder · SafetyGate     │
│  RulesClassAssigner (deterministic fallback)                              │
└───────────────┬──────────────────────────────────────────────────────────┘
                │ depends on ports only
    ┌───────────┼───────────┬─────────────┬─────────────┬────────────────┐
    ▼           ▼           ▼             ▼             ▼                ▼
ILlmProvider  IImageGen   ITtsProvider  IAssetTrans-  IObjectStore   IJobQueue
(reuse Coach) Provider                  coder         IModeration    IEvolution
                                                          Provider   JobStore
    ▲           ▲           ▲             ▲             ▲                ▲
MetaSpark*  MuseImage*  StockWav*     Sharp/libvips  R2Adapter     Inngest*
(OpenAI*)   ClassKit*   ElevenLabs*   Canvas/WASM    S3Adapter     CF Queue*
(Anthropic*) (Fal*)     FakeTts       FakeTranscoder FakeStore     MemoryQ*
FakeLlm     FakeImage
(* = adapters. **Bold defaults in §0.6:** Meta Spark + Muse Image. Others are fallbacks.)
```

**Reuse, don’t fork:** Evolution class-assignment **must** call the same `ILlmProvider` / `LlmRouter` / `OpenAiCompatibleAdapter` stack as Coach (`app/src/domain/ports/ILlmProvider.ts`). Add new **aliases** (`evo-class-fast`, `evo-class-strong`); do not create `IEvolutionLlm`.

### 0.5.3 Port contracts (provider-agnostic)

```ts
/** Logical aliases — NEVER vendor model ids in domain code */
export type EvoLlmAlias = 'evo-class-fast' | 'evo-class-strong' | 'evo-class-local';
export type EvoImageAlias = 'evo-face-25d' | 'evo-face-fast' | 'evo-kit-only';
export type EvoTtsAlias = 'evo-congrats' | 'evo-silent';

/** Domain result after ClassAssigner + Zod validation */
export interface ClassAssignment {
  classId: 'WARRIOR' | 'MAGE' | 'ALCHEMIST'; // extend via ClassCatalog, not hardcode forever
  classLabel: string;       // ≤16
  gearMotif: string;        // ≤80
  environmentBefore: string;
  environmentAfter: string;
  congratsLine: string;     // ≤36
  imageBriefL1: string;     // provider-neutral brief (NOT Midjourney syntax)
  imageBriefGeared: string;
  promptPackId: string;
  assigner: 'LLM' | 'RULES';
  llmMeta?: { providerId: string; modelId: string; requestId: string };
}

export interface ImageGenRequest {
  modelAlias: EvoImageAlias;
  /** Provider-neutral brief from ClassAssignment; adapter translates to vendor prompt */
  brief: string;
  stylePresetId: string;          // e.g. tappy_25d_v1 — maps to LoRA/IP weights in adapter config
  referenceFace?: { bytes: Uint8Array; mime: string }; // ephemeral; never logged
  size: { w: number; h: number };
  idempotencyKey: string;
  timeoutMs?: number;
}

export interface ImageGenResult {
  pngOrWebp: Uint8Array;          // intermediate; NOT hub format
  mime: 'image/png' | 'image/webp';
  meta: { providerId: string; modelId: string; latencyMs: number; requestId: string };
  moderation?: { flagged: boolean; labels?: string[] };
}

export interface IImageGenProvider {
  readonly providerId: string;
  generate(req: ImageGenRequest): Promise<ImageGenResult>;
  ping(): Promise<{ ok: boolean; detail?: string }>;
}

export interface ITtsProvider {
  readonly providerId: string;
  synthesize(req: {
    modelAlias: EvoTtsAlias;
    text: string;                 // already length-clamped
    locale: string;
    idempotencyKey: string;
  }): Promise<{ wav16kMono: Uint8Array; meta: { providerId: string; modelId: string } }>;
}

export interface IAssetTranscoder {
  /** Pure function boundary: stylized raster → hub THIMG1 */
  toThimg1(input: Uint8Array, opts: { w: number; h: number; cf: 'RGB565' | 'RGB565A8' }): Promise<Uint8Array>;
}

export interface IObjectStore {
  putEphemeralFace(jobId: string, bytes: Uint8Array, ttlSec: number): Promise<void>;
  deleteEphemeralFace(jobId: string): Promise<void>;
  putPublicAsset(key: string, bytes: Uint8Array, contentType: string): Promise<{ url: string }>;
  deleteAssets(prefix: string): Promise<void>;
}

export interface IModerationProvider {
  checkImage?(bytes: Uint8Array): Promise<{ allowed: boolean; reason?: string }>;
  checkText?(text: string): Promise<{ allowed: boolean; reason?: string }>;
}

export interface IJobQueue {
  enqueue(job: EvolutionJobPayload): Promise<{ jobId: string }>;
}

export interface IEvolutionJobStore {
  create(job: EvolutionJobRecord): Promise<void>;
  update(jobId: string, patch: Partial<EvolutionJobRecord>): Promise<void>;
  get(jobId: string): Promise<EvolutionJobRecord | null>;
}
```

### 0.5.4 Model alias routing (the flexibility knob)

Config / remote config — **not code**. **Canonical production defaults are Meta Muse — see §0.6.**  
Alternate vendors remain valid adapters; they are not the shipped default.

Swap any LLM/image model by editing alias config. Domain still requests `evo-class-fast` / `evo-face-25d`. `LlmRouter` (existing) + `ImageGenRouter` + `TtsRouter` implement fallback chains on timeout / 429 / schema fail / moderation.

### 0.5.5 Prompt packs ≠ provider prompts

| Layer | Owns | Swappable without |
| :--- | :--- | :--- |
| **Domain brief** | `ClassAssignment.imageBrief*` — English, kid-safe, style-agnostic | Changing image vendor |
| **Prompt pack** | System templates, few-shots, JSON schema id, safety rails (`prompt_packs/evo_class_v1.json`) | Redeploying adapters |
| **Adapter translation** | Maps brief + `stylePresetId` → Muse Image edit prompt + reference packing | Touching domain or hub |

**Anti-pattern:** Storing Muse/Midjourney weight syntax in the LLM JSON schema. LLM emits **briefs**; `MuseImageAdapter` emits Meta prompts + reference images.

### 0.5.6 Pipeline as composable stages (not a monolith worker)

```text
EvolutionOrchestrator.run(job):
  1. SafetyGate.face?          → IModerationProvider (optional)
  2. ClassAssigner.assign()    → ILlmProvider | RulesClassAssigner
  3. ImageGen.l1 + geared      → IImageGenProvider (parallel OK)
  4. Transcode                 → IAssetTranscoder (always local/CPU; never vendor)
  5. Tts?                      → ITtsProvider | skip
  6. Publish                   → IObjectStore
  7. ManifestBuilder           → EvolutionManifest (hub contract)
  8. finally purge face        → IObjectStore.deleteEphemeralFace
```

Each stage has a seam: unit-test with `Fake*` adapters; soak-test with real providers behind the same ports. Stages 3–5 may run on a GPU worker while 1–2 stay on a cheap Node isolate — **queue payload carries domain DTOs only**, not SDK clients.

### 0.5.7 What must stay coupled (intentionally)

These are **stable product contracts**, not vendor lock-in:

| Contract | Why coupled |
| :--- | :--- |
| Hub `THIMG1` + 16 kHz mono WAV | Hardware / LVGL reality |
| MQTT `evolution` block shape | Hub firmware flash cycle is expensive |
| `classId` enum published to hub | Firmware may switch copy/color; keep small closed set or send only strings |
| Zero face PII rule | Legal, not technical preference |
| Pre-generate before NFC | Latency physics |

### 0.5.8 Flexibility acceptance tests (CI)

- [ ] `FakeLlmAdapter` + `FakeImageGen` + `FakeTts` produce a valid `EvolutionManifest` (schema test).
- [ ] Swap `evo-class-fast` config from OpenAI → Anthropic without domain file changes (router config test).
- [ ] Swap `evo-face-25d` → `evo-kit-only` yields READY manifest hub will accept.
- [ ] LLM schema validation failure → `RulesClassAssigner` path still READY.
- [ ] Hub firmware tests parse manifest with unknown `providerId` fields **ignored** (forward-compat).

### 0.6 Recommended production defaults — Meta Muse (Facebook ecosystem)

**Decision:** Ship Evolution on **Meta Model API** as the default. Ports stay; defaults are Muse.

| Role | Alias | Default concrete model | Why this fits Tappy Heroes |
| :--- | :--- | :--- | :--- |
| Class assign + briefs | `evo-class-fast` | **`muse-spark-1.3`** | Structured output + kid-safe JSON; same vendor as image; Chat Completions compatible with existing `OpenAiCompatibleAdapter` via `base_url=https://api.meta.ai/v1` |
| Class repair / hard cases | `evo-class-strong` | **`muse-spark-1.3`** (reasoning effort elevated) | One model family; avoid second billable LLM unless Spark fails schema twice |
| Face → 2.5D L1 / Geared | `evo-face-25d` | **`muse-image-1.0`** | Official Meta image model; multi-reference compose/edit replaces classic IP-Adapter; Content Seal provenance; path into IG/WhatsApp/Facebook Meta AI + future Advantage+ creative |
| Image fallback | `evo-kit-only` | static Class Kit plates | Always works offline of Meta; COPPA-safe |
| Class fallback | `rules` | `RulesClassAssigner` | No network |
| Congrats audio (v1) | `evo-congrats` | stock WAV / existing TTS adapter | Muse Voice Transcribe is **STT only** — not a TTS source |

**Why Muse Image over a generic diffusion host**

1. **Facebook ecosystem:** Parent share / Meta AI / Instagram Stories / WhatsApp creative surfaces; later Advantage+ creative for acquisition creatives from the same asset pipeline.
2. **Face-preserving loop without IP-Adapter glue:** Use `POST https://api.meta.ai/v1/images/edits` with the ephemeral face as a reference `image` + style brief (and optional second reference for “same hero, geared”). Multi-turn Responses API can lock identity across L1 → Geared via `previous_response_id`.
3. **One API key / one bill:** `MODEL_API_KEY` covers Spark + Image behind `MetaModelGateway`.
4. **Kid-product optics:** Content Seal watermark aids provenance if parents redistribute art; still never store the real face.

**Default alias config (commit this as `evolution.providers.default.json`):**

```json
{
  "meta": {
    "baseUrl": "https://api.meta.ai/v1",
    "apiKeyEnv": "META_MODEL_API_KEY"
  },
  "aliases": {
    "evo-class-fast":   { "provider": "meta", "model": "muse-spark-1.3" },
    "evo-class-strong": { "provider": "meta", "model": "muse-spark-1.3" },
    "evo-class-local":  { "provider": "openai-compatible", "model": "gpt-4o-mini", "note": "Coach-parity emergency fallback" },
    "evo-face-25d":     { "provider": "meta-muse-image", "model": "muse-image-1.0" },
    "evo-face-fast":    { "provider": "meta-muse-image", "model": "muse-image-1.0" },
    "evo-kit-only":     { "provider": "classkit", "model": "static-plates-v1" },
    "evo-congrats":     { "provider": "stock", "model": "congrats-templates-v1" },
    "evo-silent":       { "provider": "stock", "model": "silent-200ms" }
  },
  "fallbackChains": {
    "class": ["evo-class-fast", "evo-class-local", "rules"],
    "image": ["evo-face-25d", "evo-kit-only"],
    "tts":   ["evo-congrats", "evo-silent"]
  }
}
```

**`MuseImageAdapter` (primary `IImageGenProvider`) — integration sketch**

```text
generate(L1):
  POST /v1/images/edits
    model: muse-image-1.0
    image: face (ephemeral)
    prompt: adapter.translate(briefL1, stylePreset=tappy_25d_v1)
  → PNG bytes → IAssetTranscoder → THIMG1

generate(Geared):
  Prefer Responses API turn 2 with previous_response_id from L1
  OR /v1/images/edits with [face, l1_png] references + geared brief
  → identity-consistent plate
```

Do **not** name this adapter `MuseIpAdapter` — Muse Image’s reference compose/edit API is the contract; IP-Adapter was the old diffusion pattern.

**Meta gateway:** Extend the Coach gateway pattern (`workers/coach-gateway`) into `workers/meta-model-gateway` (or one gateway with path routing):

| Path | Upstream |
| :--- | :--- |
| `/v1/chat/completions` | Meta → `muse-spark-1.3` (class) |
| `/v1/images/edits` + `/v1/images/generations` | Meta → `muse-image-1.0` |
| Secrets | `META_MODEL_API_KEY` server-only; PWA/hub never hold it |

**Privacy note for Meta Contributor tier:** Use **Standard** tier (`muse-spark-1.3`, not `*-contributor`) for any traffic that may include quest titles tied to a household. Face images never go to Spark — only to Muse Image edits, then purge.

**Facebook ecosystem follow-ons (post-MVP, same assets):**

| Phase | Use of Muse outputs |
| :--- | :--- |
| E3 | Hub + PWA only |
| E5 | Parent “Share win” → Instagram/WhatsApp story export of **Geared** plate (no face raw) |
| E6 | Advantage+ creative from anonymized Class Kit / opted-in share assets |

### 0.7 Explicitly out of scope — “Virtual parent AI” that talks with the kid on the Hub

**Product idea:** A conversational AI on the Hub that acts like a parent / babysitter and talks with the child (open mic → STT → LLM → TTS).

**Architect verdict: do not add to Hero Evolution scope. Do not put open kid↔AI dialogue on the ESP32 Hub.**

| Reason | Detail |
| :--- | :--- |
| **Contradicts hub contract** | Coach + this doc: hub stays dumb; no LLM on device; kid-facing copy is templated or parent-approved ([`ai-hero-coach-architecture.md`](./ai-hero-coach-architecture.md)) |
| **Hardware** | Hub is I2S **out** today (MAX98357A). Mic is “future / unused” on the PCB brief — conversation needs mic, VAD, uplink, and a privacy UX we do not have |
| **Latency** | Live talk is multi-second STT+LLM+TTS; NFC/evolution path must stay ≤150 ms visual. Mixing them invites “wait for AI” regressions |
| **COPPA / trust** | Free-form generative speech to a child is a different compliance class than pre-approved congrats lines. “Virtual parent” framing is especially sensitive (implies replacing a caregiver) |
| **Product identity** | Kid UX is hero/nest/NFC — not a chatbot ([`hub-kid-ux.md`](./hub-kid-ux.md)). The companion is the **hero**, parents stay in the PWA |

**What we *do* want (already in this plan / Coach) — “alive hub” without open dialogue:**

```text
Parent voice notes (human)     → CDN WAV → Hub play on quest
Hero / Coach lines (templated) → optional TTS at job time → CDN WAV
Evolution congrats_line + WAV  → pre-generated with Geared plate
```

All utterances are **bound to a quest/event**, pre-fetched, parent-visible in PWA before sync when AI-authored. No mic loop. No turn-taking conversation.

**If we revisit later (separate RFC, not Evolution E0–E4):**

| Option | Where | Notes |
| :--- | :--- | :--- |
| **A — Hero Companion Lines v2** | Hub | More pre-baked event lines (wake, almost-done, miss). Still no mic. Lowest risk. |
| **B — Parent Practice Assistant** | PWA only | Muse Spark helps *parents* phrase encouragement; they record or approve; hub plays WAV. |
| **C — Constrained push-to-talk** | Hub + cloud | Requires mic HW, parental gate, allow-list intents, transcript to parent, hard latency/cost budget. New product SKU — not a side feature of Evolution. |

**Rule:** Ideas that need a microphone or free-form LLM replies to children get their own architecture doc and legal review. They must not block Muse Evolution shipping.

---

## 1. End-to-End Data Flow Architecture

### 1.1 Sequence (Create Quest → NFC Level-Up)

```text
PARENT PWA                         JOB API / WORKERS              CDN (R2)              MQTT BROKER              HUB (ESP32-S3)
    │                                      │                         │                       │                        │
    │ 1. Parent picks child + photo (RAM)  │                         │                       │                        │
    │    + quest title/points/schedule     │                         │                       │                        │
    │─────────────────────────────────────►│                         │                       │                        │
    │  POST /v1/evolution/jobs             │                         │                       │                        │
    │  (multipart: face blob OR            │                         │                       │                        │
    │   client stylized plates — §1.3)     │                         │                       │                        │
    │◄─────────────────────────────────────│                         │                       │                        │
    │  202 { job_id, status:queued }       │                         │                       │                        │
    │                                      │                         │                       │                        │
    │ 2. Persist quest in IDB immediately  │                         │                       │                        │
    │    evolution.status = GENERATING     │                         │                       │                        │
    │    (quest is usable; hub shows L1    │                         │                       │                        │
    │     when assets ready OR stock)      │                         │                       │                        │
    │                                      │                         │                       │                        │
    │                                      │ 3. Orchestrator stages: │                       │                        │
    │                                      │  ClassAssigner→ILlm     │                       │                        │
    │                                      │  ImageGen→IImageGen     │                       │                        │
    │                                      │  Transcode→IAssetTrans  │                       │                        │
    │                                      │  Tts?→ITtsProvider      │                       │                        │
    │                                      │────────────────────────►│                       │                        │
    │                                      │  PUT assets (private)   │                       │                        │
    │                                      │◄────────────────────────│                       │                        │
    │                                      │  signed URLs            │                       │                        │
    │◄──── webhook / poll job COMPLETE ────│                         │                       │                        │
    │                                      │                         │                       │                        │
    │ 6. Wipe face from RAM (+ revoke      │                         │                       │                        │
    │    ephemeral upload if used)         │                         │                       │                        │
    │ 7. Attach EvolutionManifest to quest │                         │                       │                        │
    │    evolution.status = READY          │                         │                       │                        │
    │ 8. Bump config_version               │                         │                       │                        │
    │──────────────────────────────────────┼─────────────────────────┼──────────────────────►│                        │
    │  HOUSEHOLD_STATE_SYNC (QoS 1)        │                         │                       │───────────────────────►│
    │  expect_ack + request_id              │                         │                       │                        │
    │                                      │                         │                       │                        │ 9. ACK
    │◄─────────────────────────────────────┼─────────────────────────┼───────────────────────│◄───────────────────────│
    │                                      │                         │                       │                        │
    │                                      │                         │◄──────────────────────│ 10. HTTPS GET L1.bin   │
    │                                      │                         │   (background task)   │     + geared.bin       │
    │                                      │                         │───────────────────────►│     + congrats.wav     │
    │                                      │                         │                       │ 11. Write SD/LittleFS  │
    │                                      │                         │                       │     mark local READY   │
    │                                      │                         │                       │ 12. Show L1 character  │
    │                                      │                         │                       │     (quest pending)    │
    │                                      │                         │                       │                        │
    │                                      │                         │                       │ 13. NFC IRQ (band)     │
    │                                      │                         │                       │     ≤50ms UI swap to   │
    │                                      │                         │                       │     geared frame + WAV │
    │                                      │                         │                       │ 14. QUEST_OUTCOME      │
    │◄─────────────────────────────────────┼─────────────────────────┼───────────────────────│◄───────────────────────│
```

### 1.2 Protocol choices (do not renegotiate casually)

| Hop | Protocol | Why |
| :--- | :--- | :--- |
| PWA ↔ Hub desired state | **MQTT** (existing topics) | Already SSOT; ACK/`config_version`; do not introduce REST polling from hub |
| PWA ↔ Job API | **HTTPS REST** (async 202) | Long AI work; fits Vercel/Workers/queue |
| Worker ↔ providers via ports | HTTPS (inside adapters) | Secrets server-side; domain never sees vendor URLs |
| Hub ↔ CDN assets | **HTTPS GET** | Same pattern as `HttpWavStreamer` / OTA |
| Hub ↔ PWA completions | MQTT QoS 1 outcomes | Unchanged |

**REST is not used for hub command & control.** If product language says “Vercel backend,” that backend owns **jobs + asset publish + optional durable quest mirrors**. The hub still only speaks MQTT + HTTPS CDN.

### 1.3 Face privacy split (two allowed pipelines)

**Preferred A — Browser-side generation (strongest privacy):**

1. PWA holds face in `ArrayBuffer` / `ImageBitmap` only.
2. PWA calls **whatever `IImageGenProvider` the client router is configured for** through a short-lived edge proxy (`Cache-Control: no-store`); proxy discards face after response.
3. PWA uploads **only stylized PNG/WebP** to Job API for `IAssetTranscoder` → CDN publish.
4. Face buffer zeroed (`fill(0)` + drop refs) after step 2.

**Allowed B — Server-side generation (simpler ops, stricter TTL):**

1. PWA `POST` face to Job API → object store key `ephemeral/faces/{job_id}` with **lifecycle rule delete ≤ 15 minutes** and no public ACL.
2. Worker reads face → generates → deletes face object in `finally`.
3. DB row stores `face_purged_at`; never stores face bytes or face URL after purge.

Either way: **PostgreSQL / IndexedDB quest rows store zero face URLs.** Only `asset_urls` for game art.

### 1.4 Hub runtime state machine (evolution-specific)

```text
QUEST_PENDING_ASSETS  → background fetch; show stock hero + “Preparing adventure…”
QUEST_L1_READY        → display L1 RGB565 from SD/PSRAM cache
QUEST_COMPLETE_LOCAL  → on NFC: atomic swap to GEARED buffer (already resident)
EVOLUTION_PLAYING     → geared still + congrats line + WAV (no legacy fire VFX)
EVOLUTION_DONE        → back to Loading/Standby per existing session rules
```

**Critical:** Both L1 and GEARED blobs must be on-device **before** the band can complete that quest for the evolution UX. If GEARED missing at tap time → complete quest with stock celebration (today’s path); never block NFC on download.

### 1.5 MQTT payload shape (delta inside existing sync)

Do **not** invent `HERO_EVOLUTION_PUSH`. Extend each quest object inside `HOUSEHOLD_STATE_SYNC`.

**Canonical wire (matches §4.3 and shipped `EvolutionSyncWire` / hub `EvolutionSync.h`):**

```json
"evolution": {
  "schema_version": 1,
  "status": "ready",
  "class_id": "WARRIOR",
  "class_label": "Knight",
  "manifest_version": 3,
  "congrats_line": "Sparkle Shield unlocked!",
  "plate": { "w": 160, "h": 240, "cf": "RGB565A8" },
  "assets": {
    "l1": {
      "url": "https://cdn.kiddoji.com/evo/.../l1.bin",
      "sha256": "a1b2...ff",
      "bytes": 115200
    },
    "geared": {
      "url": "https://cdn.kiddoji.com/evo/.../geared.bin",
      "sha256": "c3d4...00",
      "bytes": 115200
    },
    "congrats_wav": {
      "url": "https://cdn.kiddoji.com/evo/.../congrats.wav",
      "sha256": "e5f6...11",
      "bytes": 64000,
      "sample_rate": 16000,
      "channels": 1
    }
  }
}
```

Hub treats missing / `generating` / `failed` / `rejected` as “no evolution art” and keeps stock hero stages.  
Do **not** use the retired flat sketch (`l1_rgb565_url`, nested `copy{}`) — parsers expect nested `assets.l1|geared|congrats_wav`.

---

## 2. Bottleneck & Drawback Analysis

### 2.1 Serverless timeouts (10–20s image gen vs 10–60s function limits)

**Trap:** Awaiting any image provider inside a short-lived HTTP handler (Vercel Hobby ~10s, many Workers CPU limits). Hosting choice is orthogonal; **async via `IJobQueue` is mandatory**.

**Architecture (mandatory async, host-agnostic):**

```text
POST /v1/evolution/jobs     → IEvolutionJobStore.create → IJobQueue.enqueue → 202
Consumer (any host)         → EvolutionOrchestrator.run (2–5 min budget)
                              adapters dial vendors; domain stays pure
Job status                  → GET /v1/evolution/jobs/:id  OR  webhook → PWA
                              (hub never polls jobs)
```

| Mitigation | Detail |
| :--- | :--- |
| **Never await gen in the create-quest HTTP request** | Create quest in IDB first; job is side-effect |
| **Idempotent `job_id = hash(household, child, quest, face_hash, prompt_pack_id)`** | Retries do not spawn duplicate CDN objects |
| **Two-phase assets** | Generate L1 first → mark `partial_ready` → hub can show pending art while GEARED still baking |
| **Provider timeout + alias fallback** | Soft cancel per attempt; `ImageGenRouter` walks `fallbackChains.image` → Class Kit |
| **Do not bind queue to one cloud** | `IJobQueue` adapter: Inngest, CF Queue, SQS, or in-process for tests |
| **PWA visibility** | If tab suspended mid-poll, resume via job status on `visibilitychange` + handshake |

**Hidden trap:** Parent closes tab after Create. `IEvolutionJobStore` must be durable; pure client-only gen without a job record strands hubs.

### 2.2 ESP32-S3 memory & rendering

**Ground truth from this repo:**

- Panel: ST7796, LVGL `LV_COLOR_DEPTH 16` (RGB565), landscape logical 480×320.
- Current heroes: compile-time `lv_img_dsc_t` (~146×220), not SD-loaded.
- `LV_USE_PNG 0` — PNG path not available.
- PSRAM present (8MB Quad); heap is scarce; MQTT parse already deferred off `mqtt_task`.
- Voice streaming uses 4 KiB windows — image fetch must be similarly chunked.

**Recommendation: backend pre-converts to RGB565 (yes).**

| Option | Verdict |
| :--- | :--- |
| Ship PNG/JPEG to hub, decode on device | **Reject for v1.** CPU spikes, RAM for decoder, LVGL PNG off, stutter risk during NFC celebration |
| Ship raw RGB565 / RGB565A8 `.bin` with tiny header | **Accept.** `memcpy` into PSRAM → bind `lv_img_dsc_t` |
| Ship QOI / custom RLE | Optional v1.1 if SD space hurts; decode cost must stay &lt;5ms for full frame |

**Binary container (proposed `THIMG1`):**

```text
magic[4] = 'T','H','I','1'
width:u16, height:u16
cf:u8          // LV_IMG_CF_TRUE_COLOR or TRUE_COLOR_ALPHA
reserved:u8
payload_crc32:u32
payload: width*height*(2 or 3) bytes  // RGB565 or RGB565+A8
```

Target size for character plate ~160×240 RGB565 ≈ **76 KiB**; with A8 ≈ **115 KiB**. Two frames (L1+GEARED) ≈ **150–230 KiB** per quest — fine on SD; keep **at most one full-screen layer** decoded in PSRAM at a time if you also animate VFX.

**Streaming to PSRAM / TFT:**

1. FreeRTOS task `t_evo_fetch` (Core 0, low priority): HTTPS GET → write SD file; verify sha256.
2. On quest focus / Standby for that child: `mmap`/read into PSRAM buffer `evo_l1_buf`, build `lv_img_dsc_t` pointing at PSRAM (not stack).
3. Prefetch GEARED into second PSRAM slot **before** quest is completable, or pin both while quest is next-up.
4. On NFC complete: **pointer swap** on `lv_img` src (L1→GEARED) + kick existing celebration `lv_animimg` + I2S WAV. No decode on the hot path.
5. Never `lv_img_set_src` from `t_nfc_scan`. Post `UiCommand` to coordinator/UI core (same discipline as today).

**Stutter traps:**

- Do not run HTTPS + LVGL flush on same tight loop without yielding.
- Cap concurrent downloads to **1** (Wi-Fi + TLS stack is the real bottleneck).
- Reject assets &gt; `bytes_*` declared or &gt; 300 KiB absolute.

### 2.3 SD card wear & storage GC

Assume Class 10 microSD, FAT/LittleFS over SDSPI (pins CS=41, MOSI=40, CLK=39, MISO=38 already in `HardwarePinout.h`).

**Budget (pragmatic):**

| Constraint | Value |
| :--- | :--- |
| Max evolution asset set per quest | 2 images + 1 wav ≤ ~400 KiB |
| Max retained quests with art | 12 (matches hub quest cap pressure) × kids |
| Soft SD budget for `/evo` | 32 MiB |
| Wear leveling | Prefer rewrite-in-place avoidance; delete whole quest dir |

**Directory layout:**

```text
/evo/{child_id}/{quest_id}/v{manifest_version}/l1.bin
/evo/{child_id}/{quest_id}/v{manifest_version}/geared.bin
/evo/{child_id}/{quest_id}/v{manifest_version}/congrats.wav
/evo/index.json   // compact LRU metadata (or NVS blob)
```

**GC algorithm (silent, FreeRTOS timer every 6h + on download failure ENOSPC):**

1. Build set `referenced` = all `quest_id`s in current `AppState` with `evolution.status == ready|partial`.
2. Delete any `/evo/.../quest_id` **not** in `referenced` (completed + removed from sync, or orphaned versions).
3. For each quest, keep only highest `manifest_version`; delete older `v*`.
4. If free space &lt; 4 MiB: LRU-evict completed quests first (by `completed_at` / last display time), then oldest pending beyond “next 3 quests per child.”
5. Never GC assets for the **currently displayed** quest or in-flight download target.
6. Log GC stats; no parent UI.

**Wear mitigation:** Write files once per manifest_version; do not rewrite `index.json` every tap — update NVS counters instead. Prefer deleting directories after quest leaves desired state rather than truncate-in-place.

**If SD missing/fail:** Evolution disabled; stock hero path. Do not crash boot.

---

## 3. Edge Case Mitigation (First-Try Guarantee)

### 3.1 Wi-Fi drops after job starts, before hub receives assets

| Phase | Behavior |
| :--- | :--- |
| Job still running | Cloud finishes; CDN objects exist; PWA on resume polls job → attaches manifest → syncs |
| Sync published, hub offline | MQTT QoS 1 desired state retained / hub `SYNC_REQUEST` on reconnect pulls latest `config_version` |
| Sync applied, download incomplete | Hub keeps `QUEST_PENDING_ASSETS`; retries with exponential backoff (5s→5min); show stock art |
| Partial files | Write to `*.part` then atomic rename; sha256 fail → delete and retry |
| Parent edits quest during outage | New `manifest_version`; hub GC drops old version after successful new fetch |

**Rule:** Quest gameplay (NFC complete for points) must not hard-depend on evolution readiness. Evolution is progressive enhancement.

### 3.2 Child spams NFC 10× in 2 seconds

Extend existing band-session / anti-cheat patterns:

1. **Hardware debounce:** Ignore same UID within **800–1500 ms** in `t_nfc_scan` before enqueue.
2. **Session latch:** First accepted tap that completes quest sets `isCompleted` / outcome outbox; subsequent taps see completed quest → no second point grant (Add-Wins already protects sync races).
3. **UI latch:** `EVOLUTION_PLAYING` ignores further evolution triggers until animation + WAV end (or 4s max).
4. **No re-download on spam:** Asset pointers already loaded; spam must not restart HTTPS.
5. **Audio:** `I2sAudioAdapter` — stop+restart congrats WAV at most once per completion event.

### 3.3 LLM congrats / class label overflows TFT bounding box

Hub already clamps `questName` to **32 chars** (`kMaxQuestNameLen`). Evolution copy must be harsher:

| Field | Max chars (UTF-8 bytes) | Hub behavior |
| :--- | ---: | :--- |
| `congrats_line` | 36 | Truncate with ellipsis; prefer 2-line LVGL label with `LV_LABEL_LONG_DOT` |
| `class_label` | 16 | Hard truncate |
| Full flavor blurb | **Not sent to hub** | PWA-only |

**Server-side:** LLM JSON schema `maxLength`; post-validator regex strip emoji/RTL bombs; reject → template fallback `"Quest complete!"` / class from enum.

**Never** send unbounded free text to hub (same COPPA stance as AI Hero Coach).

### 3.4 Image API moderation false positive / provider failure

| Failure | Mitigation |
| :--- | :--- |
| Moderation block on face/chore prompt | Retry once with sanitized class template prompt (no chore nouns that trigger filters); if still blocked → **Class Kit Fallback** |
| Timeout / 5xx | Retry with jitter (max 2); then fallback |
| Partial L1 OK, GEARED fail | Ship L1 + stock celebration (buddy plate, no fire VFX) ; mark `partial_ready` |
| All AI fail | `evolution.status=failed`; hub uses existing hero stage art; parent toast “Adventure art unavailable — quest still works” |

**Class Kit Fallback:** Pre-authored RGB565 plates per `(base_hero_type × class_id)` without child’s face — stored on CDN once, referenced when personalization fails. Preserves class fantasy without PII pipeline.

### 3.5 Additional severe cases (required)

**5. Dual-assignee / shared quest**  
Same `quest_id` for Leo + Mia (existing dual-quest). Evolution manifests are **per (child_id, quest_id)**. Sync must nest evolution under each child quest entry, not once at household level. NFC of Leo never shows Mia’s face-plate.

**6. Manifest updated while child is mid-celebration**  
Hub ignores `manifest_version` bumps for the active `EVOLUTION_PLAYING` quest until scene exits; then reload.

**7. CDN URL expiry / signed URL clock skew**  
Prefer CDN tokens with ≥7-day validity **or** unguessable path + hub household ACL via Cloudflare Worker signed cookies refreshed in sync. Hub must treat 403 as “re-sync requested” (`SYNC_REQUEST`) rather than brick.

**8. PSRAM fragmentation after many loads**  
Allocate two fixed evolution slabs at boot (`heap_caps_malloc` PSRAM); never free/realloc per quest — only reload bytes into slabs.

**9. Content-safety / creepy face morph**  
Parent preview gate in PWA before `status=ready` sync (mirrors Coach “parent approves”). Optional: auto-approve after 30s if parent idle — product choice; default **require tap Approve** for v1 face features.

**9b. Recurring quest — daily outfit/gear refresh**  
After the first Approve, the PWA freezes that look as `seedPreviewDataUrl`. For `repeatWeekdays` quests, at **exactly T−1h** before the next occurrence start (`nextReminderUnixSeconds − 3600`), the PWA asks the image model for a **new outfit/gear variation of the seed plate** (same career/face identity). Daily results auto-promote to `ready` (bump `manifest_version` / CDN `v{N}`) and silent-sync so the hub can prefetch before due. One-shot quests never schedule this. Tab wake catch-up covers an overslept timer inside `[start−1h, start)`.

**10. Always-online violated (router dead at tap)**  
Constraint says no offline fallback for gen — but completion must still work from **already cached** SD assets. If GEARED not cached and Wi-Fi dead: stock celebration + queue outcome. Do not freeze UI.

---

## 4. Proposed Data Schemas

### 4.1 Web App → Backend: create evolution job

`POST /v1/evolution/jobs`  
`Content-Type: multipart/form-data` (pipeline B) or `application/json` (pipeline A with stylized uploads).

```json
{
  "schema_version": 1,
  "household_id": "hh-1",
  "client_id": "pwa_device_uuid",
  "child_id": "child_leo",
  "quest_id": "550e8400-e29b-41d4-a716-446655440000",
  "quest": {
    "title": "Clean the playroom",
    "category_hint": "chores_cleaning",
    "points": 50,
    "locale": "en-US"
  },
  "hero_context": {
    "hero_type": "dragon",
    "hero_stage": 2,
    "display_name": "Leo"
  },
  "art": {
    "pipeline": "server_face",
    "output": {
      "width": 160,
      "height": 240,
      "format": "THIMG1_RGB565A8"
    },
    "style_preset": "tappy_25d_v1",
    "aliases": {
      "class": "evo-class-fast",
      "image": "evo-face-25d",
      "tts": "evo-congrats"
    },
    "prompt_pack_id": "evo_class_v1"
  },
  "idempotency_key": "hh-1:child_leo:550e8400:face9f3c:evo_class_v1",
  "face_ephemeral_ttl_sec": 900
}
```

Multipart field `face` (image/jpeg|png, max 3 MiB) **only** when `art.pipeline = "server_face"`.  
When `art.pipeline = "client_stylized"`, body includes base64 or separate upload of `l1_source` / `geared_source` stylized stills (no face).

**Response `202`:**

```json
{
  "job_id": "evo_job_01J...",
  "status": "queued",
  "poll_url": "/v1/evolution/jobs/evo_job_01J...",
  "face_retention": "ephemeral_900s"
}
```

### 4.2 Domain → `ILlmProvider`: silent class assignment

Domain builds an `LlmCompletionRequest` with a **logical alias**, never a vendor model id. Prompt text comes from `prompt_packs/evo_class_v1` (swappable). JSON field names are **briefs**, not vendor image prompts.

```ts
const req: LlmCompletionRequest = {
  modelAlias: 'evo-class-fast', // resolved by LlmRouter config → any provider
  temperature: 0.2,
  idempotencyKey: job.idempotencyKey + ':class',
  messages: promptPack.render({ quest, heroContext, classCatalog }),
  responseFormat: {
    type: 'json_schema',
    jsonSchema: {
      name: 'evo_class_assignment_v1',
      strict: true,
      schema: {
        type: 'object',
        additionalProperties: false,
        required: [
          'class_id', 'class_label', 'gear_motif',
          'environment_before', 'environment_after',
          'congrats_line', 'image_brief_l1', 'image_brief_geared'
        ],
        properties: {
          class_id: { enum: classCatalog.ids }, // from config, not hardcoded forever
          class_label: { type: 'string', maxLength: 16 },
          gear_motif: { type: 'string', maxLength: 80 },
          environment_before: { type: 'string', maxLength: 80 },
          environment_after: { type: 'string', maxLength: 80 },
          congrats_line: { type: 'string', maxLength: 36 },
          image_brief_l1: { type: 'string', maxLength: 600 },
          image_brief_geared: { type: 'string', maxLength: 600 }
        }
      }
    }
  }
};
const result = await llm.complete(req);
const assignment = ClassAssignmentSchema.parse(result.json); // Zod gate
```

**Wire shape of the LLM JSON (provider-neutral):**

```json
{
  "class_id": "WARRIOR",
  "class_label": "Knight",
  "gear_motif": "glowing feather-duster sword and pot-lid shield",
  "environment_before": "messy playroom, soft toys scattered",
  "environment_after": "tidy playroom, warm sunlight",
  "congrats_line": "Featherblade ready!",
  "image_brief_l1": "2.5D kid hero, casual clothes, messy playroom, face-preserving",
  "image_brief_geared": "same hero as knight, feather-duster sword, tidy playroom"
}
```

**Deterministic fallback** (`RulesClassAssigner`): `category_hint` → class table + canned briefs from `style_preset`. Used when LLM down, schema invalid after one repair pass, or alias chain exhausted.

**Adding a new LLM:** register adapter implementing `ILlmProvider` (or point `OpenAiCompatibleAdapter` at a compatible base URL) + map `evo-class-fast` in alias config. Zero domain/hub changes.

### 4.3 Finalized Manifest → ESP32-S3 Hub

Delivered **inside** `HOUSEHOLD_STATE_SYNC` (not a separate fat publish). Illustrative quest element:

```json
{
  "action": "HOUSEHOLD_STATE_SYNC",
  "config_version": 128,
  "expect_ack": true,
  "request_id": "req_sync_...",
  "household_id": "hh-1",
  "children": [
    {
      "child_id": "child_leo",
      "name": "Leo",
      "hero_type": "dragon",
      "hero_stage": 2,
      "quest_band_uid": "04AABBCCDD",
      "current_points": 1200,
      "quests": [
        {
          "quest_id": "550e8400-e29b-41d4-a716-446655440000",
          "name": "Clean playroom",
          "points": 50,
          "start_time": 1728000000,
          "is_completed": false,
          "estimate_duration_minutes": 15,
          "repeat_weekdays": 0,
          "tz_offset_minutes": -420,
          "evolution": {
            "schema_version": 1,
            "status": "ready",
            "class_id": "WARRIOR",
            "class_label": "Knight",
            "manifest_version": 3,
            "congrats_line": "Featherblade ready!",
            "plate": { "w": 160, "h": 240, "cf": "RGB565A8" },
            "assets": {
              "l1": {
                "url": "https://cdn.kiddoji.com/evo/hh-1/child_leo/550e8400/v3/l1.bin",
                "sha256": "a1b2...ff",
                "bytes": 115200
              },
              "geared": {
                "url": "https://cdn.kiddoji.com/evo/hh-1/child_leo/550e8400/v3/geared.bin",
                "sha256": "c3d4...00",
                "bytes": 115200
              },
              "congrats_wav": {
                "url": "https://cdn.kiddoji.com/evo/hh-1/child_leo/550e8400/v3/congrats.wav",
                "sha256": "e5f6...11",
                "bytes": 64000,
                "sample_rate": 16000,
                "channels": 1
              }
            }
          }
        }
      ]
    }
  ]
}
```

**Hub parse rules:**

- Unknown `evolution.schema_version` → ignore block.
- `status != ready` → ignore URLs.
- `name` still ≤32; `congrats_line` ≤36; drop evolution on overflow rather than corrupt RAM.
- Total sync JSON must remain within **~12 KiB practical / 16 KiB hard** MQTT RX — keep evolution compact (URLs + hashes only). If household grows too large, split voice CDN cache pattern: optional `evolution_cdn` map at root keyed by `quest_id` (same trick as voice note URL cache).

---

## 5. Implementation phasing (so firmware isn’t blocked on GPU)

| Phase | Deliverable | Hub impact | In-tree (2026-10-11) |
| :--- | :--- | :--- | :--- |
| **E0** | Ports + Fake adapters + schemas + `IAssetTranscoder` + Class Kit plates | None | **Yes** (`domain/evolution/*`, Fake*, Thimg1) — Class Kit still stub bytes until real plates |
| **E0b** | Alias config §0.6; Spark via OpenAI-compatible; `RulesClassAssigner` | None | **Yes** (`evolution.providers.default.json`) |
| **E1** | **`MuseImageAdapter`** + job + Approve → sync | Parse+ignore unknown fields | **Partial** — Muse adapter + Approve UI; durable `IJobQueue` / face capture still thin |
| **E2** | Hub HTTPS fetch → SD → PSRAM `lv_img_dsc` bind; L1 on Standby | Prefetch + GC | **Yes** (THIMG1, `SdEvolutionMirror`, HTTPS fetch path) |
| **E3** | NFC → pointer-swap GEARED + WAV; spam latches | Coordinator/UI | **Yes** (no legacy fire VFX) |
| **E4** | Metrics, moderation, Share surfaces | None | **Partial** — metrics/moderation ports; share chips |
| **E5** | Parent “Share win” / story export of **Geared** plate (no face raw) | None | **Yes** (`shareWin.ts`, `storyExport.ts`) |

**Rule:** E0 Fake* tests first; E1 is **Muse-first** (not “any image vendor”). Non-Meta adapters are optional insurance, not the critical path.

---

## 6. Suggested module layout (keeps adapters replaceable)

```text
app/src/domain/evolution/
  ClassAssigner.ts              # ILlmProvider | RulesClassAssigner
  RulesClassAssigner.ts
  EvolutionOrchestrator.ts      # stage pipeline only
  ManifestBuilder.ts
  SafetyGate.ts
  prompt_packs/evo_class_v1.json
  schemas/ClassAssignment.ts    # Zod
  schemas/EvolutionManifest.ts

app/src/domain/ports/
  ILlmProvider.ts               # EXISTING — reuse
  IImageGenProvider.ts          # NEW
  ITtsProvider.ts               # NEW
  IAssetTranscoder.ts           # NEW
  IObjectStore.ts               # NEW
  IModerationProvider.ts        # NEW
  IJobQueue.ts / IEvolutionJobStore.ts

app/src/adapters/ai/
  LlmRouter.ts                  # EXISTING — add evo aliases
  OpenAiCompatibleAdapter.ts    # EXISTING
  FakeLlmAdapter.ts             # EXISTING
  image/MuseImageAdapter.ts     # DEFAULT — Meta muse-image-1.0
  image/ClassKitAdapter.ts      # fallback
  image/ImageGenRouter.ts
  image/FakeImageGenAdapter.ts
  tts/...

workers/meta-model-gateway/     # Spark chat + Muse Image proxy (keys server-side)
workers/evolution-runner/       # thin host: DI ports from env, call orchestrator
```

Hub remains ignorant of this tree: it only consumes MQTT manifest + CDN bytes.

---

## 7. Hidden traps checklist (pin on the sprint board)

1. **MQTT 16 KiB** — pixels never on broker; trim sync if many kids × evolution URLs.
2. **`LV_USE_PNG 0`** — do not “just enable PNG”; ship `THIMG1`.
3. **NFC task ≠ UI/decode/HTTP** — command queue only.
4. **Face in Postgres** — automatic COPPA failure; enforce lifecycle + code review gate.
5. **Awaiting image gen in short HTTP** — 202 + `IJobQueue` only.
6. **Dual-child shared quest** — per-child manifests.
7. **Signed URL expiry during weekend trip** — long TTL or refresh-on-sync.
8. **SD full mid-download** — GC then retry; never incomplete rename.
9. **Congrats TTS louder/longer than I2S buffer policy** — cap ~4s / 64–128 KiB WAV.
10. **Parent rejects preview** — `status=rejected` → no hub URLs; delete CDN objects.
11. **Vendor prompt syntax in LLM schema** — briefs only; adapters translate.
12. **Forking a second LLM port** — reuse Coach `ILlmProvider` / `LlmRouter`.
13. **Provider ids in hub firmware** — hub must not switch on `muse` vs others.
14. **Meta Contributor tier on kid traffic** — use Standard; never train on household prompts/faces.
15. **Calling Muse Image search tools with face uploads** — disable unnecessary web search for face jobs if API allows; keep prompts style-preset only.
16. **“Virtual parent” chatbot on hub** — out of scope (§0.7). Use pre-baked hero/parent WAVs only.

---

## 8. Acceptance criteria (definition of done)

- [ ] Quest create returns to parent UI in &lt;2s without waiting on any image provider.
- [ ] Face bytes absent from DB, IDB quest rows, CDN listings, and logs after job terminal state.
- [ ] Hub NFC→first geared frame visible ≤ **150 ms** from UID accept when assets prefetched (swap only).
- [ ] Wi-Fi loss during gen or fetch never bricks quest completion or double-awards points.
- [ ] 10 rapid taps → one outcome record, one celebration.
- [ ] SD `/evo` stays under soft budget via GC after 50 create/complete cycles in soak test.
- [ ] Moderation failure still yields playable quest with Class Kit Fallback or stock hero.
- [ ] §0.5.8 flexibility tests green: swap LLM + image aliases via config only.

---

---

## 9. Implementation status (v1.6 — supersedes 2026-10-10 “greenfield” audit)

Audit date: **2026-10-11** against current `master`.  
The v1.4 §9 “zero SD / no Muse / no job modules” snapshot is **retired** — do not re-estimate from it.

### 9.1 Shipped (keep; do not rebuild)

| Area | Location |
| :--- | :--- |
| Domain pipeline | `app/src/domain/evolution/*` (ClassAssigner, Rules, Orchestrator, ManifestBuilder, SafetyGate, schemas, mqttBudget, share/story) |
| Ports + Muse defaults | `IImageGenProvider`, `ITtsProvider`, `IAssetTranscoder`, `IObjectStore`, `IModerationProvider`; `evolution.providers.default.json` |
| Adapters | `MuseImageAdapter`, `ClassKitAdapter` (**stub plates**), ImageGenRouter, Fake*, `SyntheticThimg1Transcoder`, `MemoryObjectStore` |
| Hub media path | `EvolutionSync.h`, `EvolutionPrefetch`, `EvolutionAssetStore`, `Thimg1`, `SdEvolutionMirror`, HTTPS fetch, NFC Geared swap + congrats WAV |
| Workers | `workers/meta-model-gateway/` |
| QA | `scripts/system-e2e/EVOLUTION_TEST_PLAN.md` + `evo-*` suites |
| Celebration | Stock / Geared plate + WAV — **legacy fire VFX removed from hub** (frames archived under `media/archive/`) |

### 9.2 Remaining gaps (not “outdated” — still to build)

| Gap | Plan ref |
| :--- | :--- |
| Face capture / Pipeline A or B UX | §1.3, E1 |
| Durable `IJobQueue` + `workers/evolution-runner/` | §2.1, §6 |
| Real Class Kit THIMG1 plates on CDN (replace stub adapter) | §3.4, E0 |
| `prompt_packs/evo_class_v1.json` (file; pack id already referenced) | §0.5.5 |
| Production `IObjectStore` / Sharp|libvips transcoder / stock congrats WAVs | §0.5–0.6 |

### 9.3 Terminology (avoid collisions)

| Phrase | Means | Doc |
| :--- | :--- | :--- |
| **AI Quest Evolution** / Muse L1→Geared | This architecture — quest-scoped class plates + congrats WAV | This file |
| **Buddy stage morph** / points→stage 1…5 | **Retired** with Nest Egg / stage morph | [`legacy-hero-assets-retirement.md`](./legacy-hero-assets-retirement.md) · live standby = active pet or stock dragon |
| SoftAP **mating glass** | Pair/SoftAP UI latch (NFC suppressed) — **not** Evolution | Hub pairing |
| **Stock `hero_type` / `activeHeroSlug`** | Silent fallback standby (default `dragon`) when no pet synced — **not** a parent picker at Add Child. Live celebration / Collection prefer **active Pet Arena companion** ([`pet-companion-gameplay.md`](./pet-companion-gameplay.md)); Muse plates are optional side path only | This file §4.1; `AddChildModal` |

### 9.4 Hotspots (unchanged)

1. `TappyHeroesCoordinator.cpp` — prefetch/latch surgical only.  
2. MQTT size — measure 8 kids × many quests with evolution URLs.  
3. Face PII — never in IDB quest rows / durable job store after terminal.  
4. Do not enable `LV_USE_PNG` for Evolution convenience.

---

*End of architecture v1.6 — Muse-default via ports; nested MQTT `assets` SSOT; no kid↔AI chat on hub; revise `schema_version` rather than silent field renames.*
