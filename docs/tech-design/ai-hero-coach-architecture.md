# AI Hero Coach — Personality Learning + Adaptive Quest Design

| Field | Value |
| :--- | :--- |
| **Status** | Implemented (v0.2) — end-to-end Coach loop in PWA + optional LLM gateway |
| **Date** | 2026-09-27 |
| **Product** | Tappy Heroes companion PWA + ESP32-S3 Hero Hub |
| **SKU** | **AI Hero Coach** — add-on subscription (separate from base Premium) |
| **Audience** | Principal eng, AI eng, PWA/firmware, product, privacy |
| **Related** | [`ai-hero-coach-personality-quest-battery.md`](./ai-hero-coach-personality-quest-battery.md) (**Hero Mirror Week** probe sets), [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md), [`system-architecture.md`](../app-design/system-architecture.md), [`bplan.md`](../business-plan/bplan.md) |

---

## 0. Executive summary

**AI Hero Coach** combines two product ideas into one premium capability:

1. **Personality & capability model** — continuously learn each child’s strengths and weaknesses from real quest behavior (and optional parent signals), with calibrated confidence.
2. **Adaptive curriculum** — generate quest packs that *train weaknesses* and *amplify strengths*, narrated by the child’s hero persona, then shipped through the existing desired-state sync path to the hub.

**Non-negotiables**

| Principle | Implication |
| :--- | :--- |
| Hub stays dumb & delightful | No LLM on ESP32. NFC latency unchanged. Hub only receives ordinary `HOUSEHOLD_STATE_SYNC` + voice CDN URLs. |
| PWA remains config authority | AI proposes; parent approves; SyncOrchestrator publishes. Same ACK rules as today. |
| Provider-agnostic AI | All model calls go through an **LLM Port** + **Provider Adapters**. Swap OpenAI / Anthropic / Gemini / local / self-hosted without rewriting domain logic. |
| COPPA / kid-safe | Free-form generative text never hits the hub unreviewed. Kid-facing copy is templated or parent-approved. Profile owned by parent account. |
| Explainable | Every trait score and every generated quest cites evidence parents can audit. |
| Graceful degradation | Without subscription or offline: product works exactly as today. Coach is additive. |

---

## 1. Product definition

### 1.1 What parents buy

| Entitlement | Description |
| :--- | :--- |
| `AI_HERO_COACH` | Per-household add-on. Unlocks Coach tab, weekly profiles, quest pack generation, hero coaching lines. |
| Base Premium (existing) | Unrelated catalog / skins; Coach can require Premium *or* stand alone — product choice. Recommend: **Coach is independent SKU** so free users can upsell into AI without forcing full Premium. |

Suggested packaging: **AI Hero Coach — $6–9/mo** or annual. Seat = household (all children), not per-child (simpler Stripe + fairness).

### 1.2 Parent-facing loop (one screen story)

```text
Observe taps/approvals/revokes
        │
        ▼
Weekly (or on-demand) "Coach Insight"
  • Trait radar + confidence
  • Evidence bullets ("Morning tidy revoked 3×")
  • Suggested focus: train Initiative, lean into Care
        │
        ▼
Parent taps "Build this week's quests"
        │
        ▼
Draft Quest Pack (reviewable)
  • 60% growth quests (weak traits)
  • 40% confidence quests (strong traits)
  • Hero voice lines + optional voice-note scripts
        │
        ▼
Parent Approve → normal Sync to Hub
```

### 1.3 Kid-facing experience

- Same hub UX: tap band → quest → celebration.
- Optional: hero line on loading / quest start (“Today we train Initiative — three toys away”).
- **Never** show trait names like “weakness” on the hub. Frame as **hero training**.

---

## 2. Architecture overview

### 2.1 Logical planes

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ PARENT APP (PWA) — config authority                                      │
│  UI: Coach Tab / Insight / Pack Review                                   │
│  Domain: PersonalityModel · CurriculumPlanner · EntitlementGate          │
│  Ports:  ILlmProvider · IEmbeddingProvider · ICoachStore · IBillingGate  │
│  Adapters: OpenAI | Anthropic | Gemini | Ollama | Mock                   │
│            IndexedDB CoachStore · Stripe Entitlement · SyncOrchestrator  │
└─────────────┬───────────────────────────────┬───────────────────────────┘
              │ MQTT desired state            │ HTTPS (optional cloud)
              ▼                               ▼
┌──────────────────────────┐    ┌─────────────────────────────────────────┐
│ HERO HUB (ESP32)         │    │ COACH CLOUD (Phase 2+)                    │
│ AppState + NVS           │    │ Event warehouse · Feature store           │
│ HOUSEHOLD_STATE_SYNC only│    │ LLM gateway (keys off device)             │
│ No AI runtime            │    │ Entitlement verify · Audit log            │
└──────────────────────────┘    └─────────────────────────────────────────┘
```

### 2.2 Hexagonal (ports & adapters) — AI isolation

Domain never imports vendor SDKs.

```text
                    ┌──────────────────────┐
                    │  CurriculumPlanner   │
                    │  PersonalityEngine   │
                    └──────────┬───────────┘
                               │ depends on
              ┌────────────────┼────────────────┐
              ▼                ▼                ▼
      ILlmProvider    IEmbeddingProvider   ICoachStore
              ▲                ▲                ▲
      ┌───────┴──────┐ ┌───────┴──────┐ ┌──────┴───────┐
      │OpenAiAdapter │ │VoyageAdapter │ │IdbCoachStore │
      │AnthropicAdap.│ │OpenAiEmbed   │ │CloudCoachApi │
      │GeminiAdapter │ │LocalEmbed    │ │              │
      │OllamaAdapter │ │              │ │              │
      │FakeLlmAdapter│ │              │ │              │
      └──────────────┘ └──────────────┘ └──────────────┘
```

**Contract stability rule:** change providers by registering a new adapter + config. Prompt packs, JSON schemas, and domain types stay stable.

### 2.3 Phasing (smooth integration)

| Phase | Scope | Why |
| :--- | :--- | :--- |
| **A — Local Coach** | Feature extraction + trait scoring + rule/LLM pack gen entirely in PWA; `FakeLlm` + one real provider behind port; IDB only | Ships value without new backend; validates UX |
| **B — Cloud Gateway** | Move LLM calls + secret keys to Worker/API; PWA sends `CoachInferenceRequest`, gets `CoachInferenceResult` | Key safety, rate limits, multi-device |
| **C — Durable learning** | Event warehouse (completions/revokes), cross-reinstall profiles, A/B prompts | Accuracy + retention |
| **D — Multimodal** | Optional photo proof / voice transcript (parent-gated) | Higher-signal weakness detection |

Hub firmware changes in Phases A–C: **none required** beyond existing sync. Phase D may add optional proof metadata fields later.

---

## 3. Personality & capability model

### 3.1 Design stance: capability traits, not pop psychology

We do **not** claim clinical personality diagnosis. We model **observable life-skill capabilities** that map to quest design.

**Core trait vector** (v1 — fixed enum for stability; extensible via versioned schema):

| Trait ID | Kid-safe label | What high means | Primary signals |
| :--- | :--- | :--- | :--- |
| `INITIATIVE` | Starting strong | Starts quests near `start_time`, low timeout | latency-to-start, timeout rate |
| `CONSISTENCY` | Showing up | Streak / weekday adherence | completion rate, skip gaps |
| `FOCUS` | Finishing what you start | Completes within estimate window | mid-quest abandon, duration vs estimate |
| `CARE` | Looking after things/people | High success on `HYGIENE` / care-like titles | category success, parent bonus |
| `RESPONSIBILITY` | Owning the job | Low revoke rate after claim | revoke rate, `PENDING→REVOKED` |
| `COURAGE` | Trying hard things | Completes stretch / new categories | first-time category success, boss attempts |
| `COOPERATION` | Sibling fairness | Low conflict when dual-quest | sibling overlap fails (Phase C) |

Optional parent-declared tags (not model-inferred): `MORNING_HARD`, `SCREEN_PULL`, `PET_LOVING`, etc. These are **priors** that bias curriculum, not trait scores.

### 3.2 Score representation

```ts
/** Domain types — provider-agnostic */
export type TraitId =
  | 'INITIATIVE' | 'CONSISTENCY' | 'FOCUS'
  | 'CARE' | 'RESPONSIBILITY' | 'COURAGE' | 'COOPERATION';

export interface TraitScore {
  traitId: TraitId;
  /** 0..1 capability estimate */
  score: number;
  /** 0..1 statistical / model confidence */
  confidence: number;
  /** human evidence for parent UI */
  evidence: EvidenceItem[];
  /** rising | stable | falling over lookback */
  trend: 'RISING' | 'STABLE' | 'FALLING';
  updatedAt: number; // epoch ms
}

export interface EvidenceItem {
  kind: 'COMPLETION' | 'REVOKE' | 'TIMEOUT' | 'STREAK' | 'CATEGORY' | 'PARENT_NOTE';
  summary: string;       // parent-readable, no kid shame
  weight: number;        // contribution to score
  refs: string[];        // executionIds / taskIds
}

export interface ChildCapabilityProfile {
  schemaVersion: 1;
  childId: string;
  householdId: string;
  ageBracket: 'EARLY_3_5' | 'PRIMARY_6_8' | 'PRETEEN_9_12';
  lookbackDays: number;
  traits: TraitScore[];
  /** ranked for curriculum */
  strengths: TraitId[];   // top confident highs
  growthAreas: TraitId[]; // lowest confident scores
  parentPriors: string[];
  modelMeta: {
    featureExtractorVersion: string;
    inferenceMode: 'RULES' | 'LLM_ASSISTED' | 'HYBRID';
    providerId?: string;   // e.g. 'openai:gpt-4.1-mini'
    promptPackId?: string;
  };
}
```

### 3.3 Accuracy strategy (how we learn “as accurately as possible”)

Accuracy = **calibrated traits that predict future completion/revoke**, not poetic personality copy.

**Layer 0 — Structured personality battery (Coach onboarding, preferred)**  
Do **not** rely on random family chores for the first confident profile. Run **Hero Mirror Week**: educator-designed probe quests with fixed windows, equalized points, parent micro-checklists, and deliberate Day+1/+2 repeats. See [`ai-hero-coach-personality-quest-battery.md`](./ai-hero-coach-personality-quest-battery.md).

Default evidence mix once the battery completes:

```text
trait ≈ 0.65 * battery_evidence + 0.25 * life_quest_evidence + 0.10 * parent_priors
```

Life quests still help (more data is better) but at lower weight until \(n\) is large — this avoids confounding from parent scaffolding, uneven difficulty, and reward chasing.

**Layer 1 — Deterministic feature extraction (always on)**  
Pure functions over `TaskExecution`, quest defs, timestamps, and battery `probeId` metadata. No LLM. Reproducible, testable, COPPA-safe.

**Feature examples** (per child, lookback \(W\) days, default 21):

| Feature | Formula sketch |
| :--- | :--- |
| `completion_rate` | approved / (approved+timeout+revoked+skipped) |
| `on_time_start_rate` | starts within \(T\) min of `start_time` |
| `revoke_rate` | revoked / approved_claimed |
| `category_success[c]` | success rate by `TaskDefinition.category` |
| `streak_max` / `streak_current` | consecutive scheduled days hit |
| `duration_ratio` | actual window usage / `estimateDurationMinutes` |
| `novelty_success` | success on first exposure to category/title cluster |
| `time_of_day_affinity` | completion by morning/afternoon/evening buckets |

**Layer 2 — Bayesian / EWMA trait update (default scoring)**  
Each trait has a prior by `ageBracket`. Observations update posterior with evidence weight. Confidence rises with \(n\) and stabilizes. Prevents one bad Monday from rewriting identity.

**Layer 3 — LLM-assisted interpretation (Coach SKU, optional)**  
LLM receives **features + evidence snippets + parent priors**, returns:

- refined `growthAreas` / `strengths` ordering
- parent-facing narrative
- curriculum goals for next pack

LLM does **not** invent raw scores from vibes when Layer 1/2 have data. Prompt contract: *adjust rankings within confidence bands; never contradict high-confidence evidence.*

**Layer 4 — Feedback loop (accuracy flywheel)**  
After pack approval:

- Store `CoachPackOutcome`: predicted focus traits vs actual completion/revoke over the pack window.
- Retrain priors / prompt packs offline (Phase C). Offline evaluation: trait→next-week completion AUC / Brier score.

### 3.4 Cold start

| Situation | Behavior |
| :--- | :--- |
| New Coach subscriber | Optional 6-question parent prior (2 min) → **Start Hero Mirror Week** (14 age-scaled probes, 2/day). Radar unlocks at Day 7 with medium confidence. |
| Battery incomplete / skipped | Ask parent 4–6 priors. Traits stay low confidence; curriculum uses priors + age templates only. |
| Battery done + life data growing | Battery-dominant weights (§3.3); life quests refine; LLM narrates within confidence bands. |
| Week B retest (Day 28–35) | Isomorphic probe variants measure stability vs coaching lift. |

---

## 4. Adaptive quest design (curriculum)

### 4.1 Policy

Default mix for a weekly pack (tunable):

| Bucket | Share | Intent |
| :--- | :--- | :--- |
| Growth | ~60% | Scaffold weakness → progressive challenge |
| Strength | ~40% | Confidence / identity / stretch mastery |
| Family constraints | hard filters | age, existing catalog prefs, max quests/child (≤12 hub), quiet hours |

**Scaffolding ladder for a growth trait** (example `INITIATIVE`):

1. Micro-quest (2–3 min, high certainty of success)  
2. Same skill + slightly earlier start  
3. Combine with a strength category (Care + Initiative)  
4. Stretch / weekend boss only after confidence rises  

**Anti-shame rule:** growth quests use strength framing in kid copy (“Hero training: quick start”) never “fix your weakness.”

### 4.2 Generation contract (provider-agnostic)

```ts
export interface QuestPackRequest {
  schemaVersion: 1;
  child: {
    childId: string;
    name: string;
    ageBracket: string;
    heroSlug: string;
    heroStage: number;
  };
  profile: ChildCapabilityProfile;
  householdConstraints: {
    maxQuests: number;          // ≤12
    bannedCategories?: string[];
    existingTaskIds: string[];
    timezone: string;
    weekStartEpoch: number;
  };
  policy: {
    growthShare: number;        // 0.6
    strengthShare: number;      // 0.4
    tone: 'ENCOURAGING' | 'PLAYFUL' | 'CALM';
  };
}

export interface GeneratedQuestDraft {
  clientDraftId: string;
  title: string;
  category: 'HYGIENE' | 'NUTRITION' | 'RESPONSIBILITY' | 'ACADEMIC' | 'CUSTOM';
  basePoints: number;
  estimateDurationMinutes: number;
  reminderTime?: string;        // HH:mm
  repeatWeekdays: number;       // existing bitmask
  trainingGoal: {
    primaryTrait: TraitId;
    mode: 'GROWTH' | 'STRENGTH';
    scaffoldLevel: 1 | 2 | 3 | 4;
  };
  heroLine: string;             // kid-safe, ≤120 chars
  parentRationale: string;      // why this quest
  voiceNoteScript?: string;     // optional parent record prompt
}

export interface QuestPackResult {
  schemaVersion: 1;
  requestId: string;
  drafts: GeneratedQuestDraft[];
  weeklyNarrativeForParent: string;
  providerMeta: ProviderCallMeta;
}
```

### 4.3 Apply path (smooth product integration)

```text
QuestPackResult
    │
    ▼
Parent Review UI (edit title/points/schedule, drop items)
    │
    ▼
Map drafts → TaskDefinition (+ optional voice upload)
    │
    ▼
Existing SyncOrchestrator.bumpRevision()
    │
    ▼
HOUSEHOLD_STATE_SYNC → Hub  (unchanged wire format)
```

**Critical:** AI never bypasses parent authority or writes hub state directly.

### 4.4 Hero personality layer (idea 5 narration)

Separate from trait scores:

| Concern | Owner |
| :--- | :--- |
| Capability traits | PersonalityEngine (data) |
| Hero voice / lore | HeroPersonaPack (content) keyed by `activeHeroSlug` + stage |

Generation prompt includes persona pack excerpts so lines stay on-brand (dragon vs kitsune) without leaking free-form LLM into firmware assets.

---

## 5. Provider-agnostic AI platform

### 5.1 `ILlmProvider` port

```ts
export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmJsonSchema {
  name: string;
  schema: Record<string, unknown>; // JSON Schema
  strict?: boolean;
}

export interface LlmCompletionRequest {
  /** Logical model alias, NOT vendor id — resolved by adapter config */
  modelAlias: 'coach-fast' | 'coach-strong' | 'coach-local';
  messages: LlmMessage[];
  temperature?: number;
  maxOutputTokens?: number;
  /** Prefer structured outputs when adapter supports them */
  responseFormat?: { type: 'json_schema'; jsonSchema: LlmJsonSchema };
  idempotencyKey: string;
  timeoutMs?: number;
}

export interface ProviderCallMeta {
  providerId: string;      // 'openai' | 'anthropic' | 'gemini' | 'ollama' | 'mock'
  modelId: string;         // concrete model string
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  requestId: string;
}

export interface LlmCompletionResult {
  text: string;
  /** parsed when responseFormat requested and valid */
  json?: unknown;
  meta: ProviderCallMeta;
}

export interface ILlmProvider {
  readonly providerId: string;
  complete(req: LlmCompletionRequest): Promise<LlmCompletionResult>;
  /** health / entitlement of upstream */
  ping(): Promise<{ ok: boolean; detail?: string }>;
}
```

### 5.2 Model alias routing (flexibility knob)

Config (env / remote config), not code:

```json
{
  "aliases": {
    "coach-fast":   { "provider": "openai",    "model": "gpt-4.1-mini" },
    "coach-strong": { "provider": "anthropic", "model": "claude-sonnet-4-20250514" },
    "coach-local":  { "provider": "ollama",    "model": "llama3.1:8b" }
  },
  "fallbackChain": ["coach-fast", "coach-local", "mock"]
}
```

`LlmRouter` tries primary → fallbacks on timeout/429/schema fail. Domain only asks for `coach-fast`.

### 5.3 Prompt packs (versioned, swappable)

```text
prompt_packs/
  personality_v1.json
  quest_pack_v1.json
  hero_lines_dragon_v1.json
```

Each pack: system template, few-shot examples, JSON schema id, safety rails.  
Hot-swap packs without redeploying adapters. A/B via `promptPackId` in profile meta.

### 5.4 Structured output + validation gate

1. Adapter returns JSON (native schema or prompt-enforced).  
2. **Zod / JSON Schema validate** in domain.  
3. On failure: one repair pass (`coach-fast`) with validator errors; then fallback to **RulesCurriculumPlanner** (no LLM).  

Parents always get a pack; AI never hard-fails the UX.

### 5.5 Embedding port (optional Phase C)

```ts
export interface IEmbeddingProvider {
  embed(texts: string[], modelAlias: 'embed-default'): Promise<number[][]>;
}
```

Use for clustering similar quest titles, retrieving past successful scaffolds — not required for v1.

### 5.6 Secrets & where inference runs

| Phase | Keys live | Client sees |
| :--- | :--- | :--- |
| A (dev) | Local `.env` in Vite only for dogfood | Never ship production keys in PWA |
| B+ | Cloudflare Worker / API gateway | PWA sends household JWT + `CoachInferenceRequest` |

Production rule: **browser never holds provider API keys**.

---

## 6. Data plane & storage

### 6.1 What we already have (consume)

From PWA IndexedDB / domain:

- `ChildProfile` (age, hero, points, band)
- `TaskDefinition` (category, schedule, points, voice)
- `TaskExecution` (status APPROVED/REVOKED/…, timestamps, points)
- Audit revoke reasons (when present)

### 6.2 New stores (Coach SKU)

| Store | Contents | Sync |
| :--- | :--- | :--- |
| `coach_profiles` | `ChildCapabilityProfile` snapshots | Local; Phase C cloud mirror |
| `coach_features` | Latest feature vector per child | Local cache |
| `coach_packs` | Generated + approved packs, outcomes | Local + optional cloud |
| `coach_parent_priors` | Questionnaire / tags | Local |
| `coach_inference_log` | Provider meta, promptPackId, redacted I/O hash | Local; cloud for billing/debug |
| `coach_entitlement` | Cached `AI_HERO_COACH` flag + expiry | From Stripe / billing port |

### 6.3 Event completeness gap (accuracy)

Today ledger history is thin (balances, not full append-only). For serious learning:

**Phase A:** derive features from available `task_executions` only.  
**Phase C:** introduce `coach_events` append-only log:

```ts
{ eventId, childId, type, taskId, executionId, at, payload }
```

Mirror from sync/inbound handlers so reinstall + multi-device don’t erase personality.

### 6.4 Privacy / retention

- Default retention: 90 days raw events; profiles rolled up indefinitely while subscribed.  
- Export / delete with household factory reset + account delete.  
- Never send raw voice audio to LLM unless parent opts into transcription SKU.  
- Redact sibling surnames; send first name or nickname only if needed for hero lines.

---

## 7. Entitlements & monetization integration

### 7.1 Billing port

```ts
export interface IBillingGate {
  hasEntitlement(householdId: string, sku: 'AI_HERO_COACH'): Promise<boolean>;
  getStatus(householdId: string): Promise<{
    sku: string;
    active: boolean;
    renewsAt?: number;
    source: 'STRIPE' | 'PROMO' | 'DEV';
  }>;
}
```

Wire to existing `HouseholdProps.subscriptionTier` by extending:

```ts
subscriptionAddOns?: Array<'AI_HERO_COACH'>;
```

UI: Coach tab shows paywall CTA if gate false. Domain services no-op / return `EntitlementRequired`.

### 7.2 Fair use

Per household / day: N inference calls (e.g. 20). Enforced in cloud gateway (Phase B); soft limit in Phase A.

---

## 8. PWA UX integration (smooth)

### 8.1 Surfaces

| Surface | Behavior |
| :--- | :--- |
| **Children / profile** | “Coach insight” chip when SKU active; confidence badge |
| **New Coach tab** | Radar, evidence, Generate Pack CTA |
| **Quests** | “Suggested by Coach” badge on AI-origin tasks; keep manual edit |
| **Home audit** | Optional “Coach noticed 3 revokes on tidy” soft tip |
| **Hub** | Unchanged aside from content of synced quests / hero lines via existing voice/text fields |

### 8.2 Human-in-the-loop

All packs require explicit **Approve & Sync**. Diff view: new / changed / removed quests vs current week.

### 8.3 Offline

- Feature extraction works offline.  
- LLM generation queues until online (or uses last cached rules pack).  
- Hub sync unchanged.

---

## 9. Security, safety, compliance

| Risk | Control |
| :--- | :--- |
| Kid sees shame language | Template lint + deny-list (“lazy”, “bad”, “weak”); parent preview |
| Prompt injection via quest titles | Treat titles as untrusted data in prompts; sandwich + schema |
| Key exfiltration | Phase B gateway only |
| COPPA | Parent account owns data; no behavioral ads from Coach data; hub remains ad-free |
| Hallucinated quests unsafe | Age-bracket allowlists; ban medical/diet extremes; points clamped to economy rules |
| Overfitting / unfair sibling | Household fairness pass: don’t starve one child of strength quests |

---

## 10. Observability & model ops

- Structured log: `providerId`, `modelAlias`, `promptPackId`, latency, token $, schema_fail, fallback_used.  
- Product metrics: pack approval rate, edit distance, trait calibration (predicted vs actual), Coach churn.  
- Eval harness (CI): golden feature→profile fixtures; golden pack schema tests with `FakeLlmAdapter`.

---

## 11. Suggested package layout (code)

```text
app/src/domain/coach/
  PersonalityEngine.ts          # features → traits (rules)
  CurriculumPlanner.ts          # profile → QuestPackRequest orchestration
  RulesCurriculumPlanner.ts     # deterministic fallback
  LlmCurriculumPlanner.ts       # uses ILlmProvider
  HeroPersonaPack.ts
  types.ts                      # profiles, packs, evidence
  entitlement.ts

app/src/domain/ports/
  ILlmProvider.ts
  IEmbeddingProvider.ts
  ICoachStore.ts
  IBillingGate.ts

app/src/adapters/ai/
  LlmRouter.ts
  OpenAiLlmAdapter.ts
  AnthropicLlmAdapter.ts
  GeminiLlmAdapter.ts
  OllamaLlmAdapter.ts
  FakeLlmAdapter.ts
  promptPacks/*.json

app/src/adapters/persistence/
  IndexedDbCoachStore.ts

app/src/ui/coach/
  CoachTab.tsx
  TraitRadar.tsx
  PackReviewSheet.tsx
  CoachPaywall.tsx
```

Hub: **no new packages** for Phase A–B.

Cloud (Phase B):

```text
workers/coach-gateway/
  src/index.ts          # auth, entitlement, rate limit, provider proxy
  src/providers/*
```

---

## 12. End-to-end sequence (Approve pack)

```text
Parent                PWA Domain              ILlmProvider           SyncOrchestrator         Hub
  │  Open Coach          │                        │                        │                    │
  │─────────────────────►│ extractFeatures        │                        │                    │
  │                      │ updateTraits (rules)   │                        │                    │
  │                      │ complete(coach-fast)   │                        │                    │
  │                      │───────────────────────►│                        │                    │
  │                      │◄────── QuestPackResult │                        │                    │
  │  Review / edit       │                        │                        │                    │
  │  Approve             │                        │                        │                    │
  │─────────────────────►│ persist TaskDefinitions│                        │                    │
  │                      │ bumpRevision + sync    │───────────────────────►│ HOUSEHOLD_STATE_SYNC│
  │                      │                        │                        │───────────────────►│
  │                      │                        │                        │◄────── ACK ────────│
```

---

## 13. Implementation roadmap (engineering)

| Milestone | Deliverable | Exit criteria |
| :--- | :--- | :--- |
| M1 | Ports + Fake + Rules planner + IDB profile | Unit tests; Coach tab dry-run without keys |
| M1b | Seed Mirror Week probe catalogs + audit checklists | All age brackets load; checklist &lt;10s UX |
| M2 | One production adapter via local proxy; prompt pack v1 | Golden schema tests; parent review UI |
| M3 | Entitlement gate + paywall stub | SKU flag blocks generate |
| M4 | Cloud gateway + key removal from client | Dogfood households |
| M5 | Battery scoring + outcome tracking + calibration | Test–retest ρ; trait→completion lift |
| M6 | Multi-provider router + fallbacks | Chaos: kill primary, pack still generates |

---

## 14. Open decisions (product)

1. Is Coach sold per-household or per-child? (**Recommend household.**)  
2. Must base Premium be owned first? (**Recommend no.**)  
3. Auto-apply packs vs always review? (**Recommend always review for v1.**)  
4. Allow LLM to create brand-new quest titles vs only remix catalog templates? (**Recommend hybrid: prefer catalog templates early for safety.**)

---

## 15. Success metrics

| Metric | Target direction |
| :--- | :--- |
| Pack approval rate | &gt; 60% with ≤2 edits |
| Growth-trait completion lift | +10–20% over 4 weeks vs control |
| Revoke rate on growth quests | Not higher than baseline (scaffolding works) |
| Coach retention M2 | Above base sub churn |
| Provider lock-in | Swap provider &lt; 1 eng-day (alias config only) |

---

## 16. Summary

**AI Hero Coach** is a **parent-approved curriculum brain** sitting beside the existing SyncOrchestrator — not a hub-side chatbot. Personality accuracy comes from a **structured Hero Mirror Week probe battery** (educator-designed, checklist-scored), then **life-quest refinement + Bayesian traits + optional LLM ranking**. Quest quality comes from **policy-constrained generation with deterministic fallback**. Flexibility comes from **ports, model aliases, prompt packs, and a cloud gateway** so any model/API can be plugged in without rewriting product logic.
