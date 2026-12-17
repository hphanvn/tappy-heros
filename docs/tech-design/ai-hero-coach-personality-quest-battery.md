# AI Hero Coach — Personality Reveal Quest Battery

| Field | Value |
| :--- | :--- |
| **Status** | Proposed (v0.1) — pedagogical & measurement design |
| **Date** | 2026-09-27 |
| **Product** | Tappy Heroes / AI Hero Coach add-on |
| **Audience** | Child educators, product, AI eng, PWA eng |
| **Parent doc** | [`ai-hero-coach-architecture.md`](./ai-hero-coach-architecture.md) |
| **Authorship stance** | Senior ECE practitioner lens + child developmental / personality psychology (temperament & self-regulation). **Not a clinical diagnostic instrument.** |

---

## 0. Why random quests are a weak personality signal

Everyday chores are **confounded**:

| Confound | Effect on “random quest” data |
| :--- | :--- |
| Parent scaffolding | Child “succeeds” because adult did half the work |
| Interest / novelty | One fun quest looks like high Courage |
| Time-of-day / fatigue | Morning failure ≠ low Responsibility |
| Sibling comparison pressure | Cooperation scores get noisy |
| Quest difficulty mismatch | Hard academic task looks like low Focus |
| Reward chasing | High points quests inflate Consistency falsely |

**Conclusion:** Passive behavioral data is valuable as a *prior updater*, but **accurate profiles need a structured assessment battery** — short, playful, age-scaled quests where:

1. Each quest is **designed to probe 1–2 traits**.
2. Success criteria are **operationalized** (what parent marks / what hub timestamps mean).
3. Difficulty and duration are **controlled**.
4. The same battery can be **re-run** (test–retest) after 4–6 weeks.

This document defines that battery: **Hero Mirror Weeks**.

---

## 1. Scientific frame (what we are actually measuring)

We deliberately avoid labeling kids with adult Big-Five clinical language in the product UI. Internally, constructs map to well-studied child domains:

| Product trait | Developmental construct (research-adjacent) | Observable in home |
| :--- | :--- | :--- |
| `INITIATIVE` | Approach / surgency; activation control | Starts without long delay after cue |
| `CONSISTENCY` | Effortful control; habit adherence | Repeats across days under same cue |
| `FOCUS` | Attentional persistence; task completion | Stays with one job to done-state |
| `CARE` | Empathic / nurturing orientation; orderliness toward living things & body | Gentle, complete care tasks |
| `RESPONSIBILITY` | Conscientiousness / ownership after commitment | Claims → finishes; low “said done, wasn’t” |
| `COURAGE` | Novelty approach; tolerance of mild challenge | Tries new / slightly hard tasks |
| `COOPERATION` | Affiliative compliance; turn-taking | Shares spotlight; follows “your turn / my turn” |

**Ethical boundary**

- This is a **psychoeducational profile for coaching**, not ADHD / autism / anxiety diagnosis.
- Language to parents: “learning style & habit strengths,” never “disorder.”
- Low scores = **training targets**, not character judgments.
- Parent remains the validity check (revoke / approve is ground truth for honesty).

---

## 2. Measurement principles (make it easily measurable)

### 2.1 Every probe quest has a scorecard

For each assessment quest we define:

| Field | Purpose |
| :--- | :--- |
| `probeId` | Stable id, e.g. `PROBE_INIT_01` |
| `primaryTrait` / `secondaryTrait?` | What it loads on |
| `ageBrackets` | Who it is valid for |
| `durationMinutes` | Controlled window |
| `points` | Flat / low variance (avoid reward bias) |
| `hubSignals` | Auto: start latency, complete vs timeout |
| `parentChecklist` | 2–4 binary items at approve time (required for battery) |
| `scoringRule` | Maps signals → trait evidence weight |

### 2.2 Preferred metrics (high signal, low burden)

| Metric | Source | Why it is good |
| :--- | :--- | :--- |
| **Start latency** | Hub: `tap_time - start_time` | Clean Initiative signal |
| **Completion within window** | Hub outcome | Focus / follow-through |
| **Parent approve vs revoke** | PWA audit | Responsibility / honesty |
| **Checklist fidelity** | Parent 3-tap checklist | Care / quality without photos (v1) |
| **Day-2 / Day-3 repeat** | Same probe variant | Consistency without weeks of waiting |
| **Novelty flag** | First exposure to probe family | Courage |

### 2.3 Parent checklist UX (critical)

At audit for battery quests, replace free-text with **2–4 yes/no chips**:

Example (`PROBE_CARE_01` — Water the plant):

- [ ] Soil is damp (not skipped)
- [ ] No spill left on floor
- [ ] Child did it mostly alone

Each “yes” = +evidence for Care; “mostly alone” also supports Initiative.

**Burden target:** &lt; 8 seconds for parent.

### 2.4 Sampling plan (accuracy without endless data)

| Phase | Duration | Quests | Goal |
| :--- | :--- | :--- | :--- |
| **Mirror Week A** | 7 days | 14 probes (2/day) | Baseline profile, medium confidence |
| **Life data** | Ongoing | Normal family quests | Prior updates (lower weight) |
| **Mirror Week B** | Days 28–35 | 10 probes (retest subset) | Stability / change after coaching |

Weighting in `PersonalityEngine`:

```text
trait_score ≈ 0.65 * battery_evidence + 0.25 * life_quest_evidence + 0.10 * parent_priors
```

Battery evidence dominates until `life_n` is large — solves “random chore noise.”

---

## 3. Battery structure — “Hero Mirror Week”

### 3.1 Daily rhythm (kid-facing)

Two short quests/day, hero-framed as **training trials**, not tests:

- **Morning probe** (Initiative / Consistency / Care)
- **Afternoon/evening probe** (Focus / Responsibility / Courage / Cooperation)

Total kid time: ~5–12 minutes/day. Points kept modest and equalized.

### 3.2 Coverage matrix (minimum for a valid profile)

| Trait | Min independent probes in Week A | Retest in Week B |
| :--- | :---: | :---: |
| INITIATIVE | 3 | 2 |
| CONSISTENCY | 3 (includes repeats) | 2 |
| FOCUS | 3 | 2 |
| CARE | 3 | 2 |
| RESPONSIBILITY | 3 | 2 |
| COURAGE | 2 | 1 |
| COOPERATION | 2 (needs sibling **or** parent role-play) | 1 |

Single-child homes: Cooperation probes use **parent as partner** (“Hero and Sidekick” turns) — still measurable.

---

## 4. Quest sets by age bracket

Titles are kid-facing. `probeId` is stable for analytics. Durations are windows, not “must take this long.”

### 4.1 EARLY_3_5 (ages 3–5) — concrete, body-based, short

| probeId | Title | Primary | Secondary | Window | Parent checklist (Y/N) | Auto signals |
| :--- | :--- | :--- | :--- | ---: | :--- | :--- |
| `PROBE_INIT_E1` | Race the chime: shoes in the box | INITIATIVE | — | 5 | Shoes fully in box; mostly alone | start latency |
| `PROBE_INIT_E2` | Hero wake-up: put cup in sink | INITIATIVE | CARE | 5 | Cup in sink; no major spill | start latency |
| `PROBE_CONS_E1` | Same job again: shoes in the box (Day+1) | CONSISTENCY | INITIATIVE | 5 | Same as E1 | day-over-day complete |
| `PROBE_CONS_E2` | Same job again: cup in sink (Day+2) | CONSISTENCY | — | 5 | Same as E2 | streak bit |
| `PROBE_FOCUS_E1` | Finish the puzzle island (6–8 piece) | FOCUS | — | 8 | Puzzle complete; stayed at table | complete vs timeout |
| `PROBE_FOCUS_E2` | Sort 6 blocks by color | FOCUS | — | 6 | All 6 sorted correctly | complete vs timeout |
| `PROBE_CARE_E1` | Soft hands: wipe table with cloth | CARE | FOCUS | 6 | Table visibly wiped; cloth returned | approve/revoke |
| `PROBE_CARE_E2` | Feed the stuffie (pretend meal) | CARE | — | 5 | Child completed sequence parent set | checklist count |
| `PROBE_CARE_E3` | Gentle water: one cup for plant/pet (supervised) | CARE | RESPONSIBILITY | 6 | Water given safely; no flood | approve/revoke |
| `PROBE_RESP_E1` | Bring your band to the hub yourself | RESPONSIBILITY | INITIATIVE | 5 | Child brought band unprompted after cue | start latency |
| `PROBE_RESP_E2` | Put dirty socks in hamper (own) | RESPONSIBILITY | — | 5 | Socks in hamper | approve/revoke |
| `PROBE_COUR_E1` | Try a new taste: one bite hero challenge | COURAGE | — | 5 | Tried the bite (success ≠ liked) | first-exposure flag |
| `PROBE_COUR_E2` | Ask for help with words (practice phrase) | COURAGE | COOPERATION | 5 | Used words vs meltdown only | parent Y/N |
| `PROBE_COOP_E1` | Pass the cloth: your wipe / grown-up wipe | COOPERATION | CARE | 6 | Took turns 2× | checklist |
| `PROBE_COOP_E2` | Two-hero toy clean-up (3 toys each) | COOPERATION | FOCUS | 8 | Each did their 3 | sibling/parent roles |

### 4.2 PRIMARY_6_8 (ages 6–8) — multi-step, mild independence

| probeId | Title | Primary | Secondary | Window | Parent checklist | Auto signals |
| :--- | :--- | :--- | :--- | ---: | :--- | :--- |
| `PROBE_INIT_P1` | Start-without-nag: make bed (pull-up) | INITIATIVE | RESPONSIBILITY | 8 | Bed made to house standard; ≤1 reminder | start latency |
| `PROBE_INIT_P2` | Timer start: backpack by door | INITIATIVE | — | 6 | Backpack at door before timer end | start latency |
| `PROBE_CONS_P1` | Bed again tomorrow (same standard) | CONSISTENCY | — | 8 | Same as P1 | repeat success |
| `PROBE_CONS_P2` | Teeth before screens (3 evenings) | CONSISTENCY | CARE | 5×3 | Done before screen each night | 3-day vector |
| `PROBE_FOCUS_P1` | Reading island: 8 quiet minutes | FOCUS | — | 10 | Stayed with book; page moved forward | complete vs timeout |
| `PROBE_FOCUS_P2` | Build brief: 12-block tower spec | FOCUS | COURAGE | 10 | Met height/spec; rebuilt if fell once | complete |
| `PROBE_CARE_P1` | Pack lunch napkin + fruit | CARE | RESPONSIBILITY | 8 | Both items packed | checklist |
| `PROBE_CARE_P2` | Pet/plant care card (follow 3 steps) | CARE | FOCUS | 8 | All 3 steps done | checklist count |
| `PROBE_CARE_P3` | Bathroom reset: sink wipe + towel hang | CARE | — | 8 | Sink + towel | approve/revoke |
| `PROBE_RESP_P1` | Homework folder in backpack (photo-free) | RESPONSIBILITY | INITIATIVE | 6 | Folder present | approve/revoke |
| `PROBE_RESP_P2` | Truth trial: mark done only if done | RESPONSIBILITY | — | 5 | Parent verifies spot check | **revoke = key signal** |
| `PROBE_COUR_P1` | New skill card: tie / button / pour | COURAGE | FOCUS | 10 | Attempted full try (≥1 min effort) | novelty |
| `PROBE_COUR_P2` | Speak-up: order own simple request at table | COURAGE | — | 5 | Child voiced request | parent Y/N |
| `PROBE_COOP_P1` | Twin quest: clear 4 items each | COOPERATION | — | 10 | Fair split; no sabotage | dual outcome |
| `PROBE_COOP_P2` | Helper hero: assist sibling/parent 1 step | COOPERATION | CARE | 6 | Help completed kindly | checklist |

### 4.3 PRETEEN_9_12 (ages 9–12) — autonomy, planning, social courage

| probeId | Title | Primary | Secondary | Window | Parent checklist | Auto signals |
| :--- | :--- | :--- | :--- | ---: | :--- | :--- |
| `PROBE_INIT_T1` | Self-start block: begin homework before prompt ends | INITIATIVE | FOCUS | 10 | Started within 3 min of cue | start latency |
| `PROBE_INIT_T2` | Morning autonomous: clothes chosen + worn | INITIATIVE | RESPONSIBILITY | 12 | Ready without chase | start latency |
| `PROBE_CONS_T1` | Three-day planner ticks (same slot) | CONSISTENCY | — | multi | Hit agreed slot 3/3 | streak |
| `PROBE_CONS_T2` | Device dock before bed (3 nights) | CONSISTENCY | RESPONSIBILITY | 5×3 | Docked on time | streak |
| `PROBE_FOCUS_T1` | Deep work: 15 min single-task (timer) | FOCUS | — | 18 | No multi-app hop (honor system + parent spot) | complete |
| `PROBE_FOCUS_T2` | Multi-step recipe/chore card (4 steps) | FOCUS | RESPONSIBILITY | 20 | All steps in order | checklist 4 |
| `PROBE_CARE_T1` | Family care: prep one shared item | CARE | COOPERATION | 15 | Item usable for family | approve |
| `PROBE_CARE_T2` | Room zone reset (defined zone photo-free) | CARE | FOCUS | 15 | Zone meets checklist 3 | checklist |
| `PROBE_RESP_T1` | Own deadline: deliver permission slip / message | RESPONSIBILITY | INITIATIVE | day | Delivered without parent rescue | approve/revoke |
| `PROBE_RESP_T2` | Budget honesty: points claim only if earned | RESPONSIBILITY | — | — | Spot-check truth | revoke rate |
| `PROBE_COUR_T1` | Stretch quest: harder variant of known chore | COURAGE | FOCUS | 20 | Attempted stretch path | novelty/stretch flag |
| `PROBE_COUR_T2` | Social brave: introduce / thank / ask teacher/coach (parent-verified) | COURAGE | — | day | Completed social ask | parent Y/N |
| `PROBE_COOP_T1` | Project split: plan + do shared task | COOPERATION | FOCUS | 25 | Fair plan written; both parts done | dual |
| `PROBE_COOP_T2` | Conflict repair script (if tension) or kindness rep | COOPERATION | CARE | 10 | Used repair / kindness action | parent Y/N |

---

## 5. Scoring rules (turn probes into trait numbers)

### 5.1 Per-probe evidence score \(e \in [0,1]\)

```text
e = 0.40 * hub_completion          # 1 if completed+approved, 0.3 if timeout, 0 if revoked
  + 0.25 * start_latency_score     # 1 if latency ≤ p50_age, 0 if ≥ window
  + 0.35 * checklist_ratio         # yes_count / checklist_len
```

Revoke on a Responsibility/Truth probe: force `e = 0` for RESPONSIBILITY and damp INITIATIVE by 0.1 (overclaim pattern).

### 5.2 Trait aggregation

For trait \(T\) with probes \(P_T\):

```text
raw_T = mean(e_p for p in P_T)
confidence_T = 1 - exp(-n_T / n0)    # n0≈4 for Week A
```

Require **n_T ≥ 2** before showing that trait on the radar (else “still learning”).

### 5.3 Consistency special case

Consistency probes are **deliberate repeats**. Score:

```text
consistency = mean(success on repeat days) 
            × stability( start_latency day1 vs day2 )
```

A child who nails Day 1 but misses the repeat is **not** high Consistency — classic random-quest false positive.

### 5.4 Cooperation special case

If no sibling:

- Use parent-partner probes only.
- Cap `COOPERATION` confidence at 0.6 until a real sibling dual-quest exists.

### 5.5 Mapping to strengths / growth areas

After Week A:

- **Strengths:** traits with `score ≥ 0.65` and `confidence ≥ 0.5`
- **Growth areas:** traits with `score ≤ 0.45` and `confidence ≥ 0.5`
- Mid / low confidence → “watchlist,” do not aggressively curriculum-punish

---

## 6. Anti-bias & fairness controls (educator requirements)

| Risk | Control |
| :--- | :--- |
| Cultural chore mismatch | Allow parent to swap **surface form** (plant vs pet vs table) keeping same `probeId` construct |
| Disability / developmental difference | Parent can mark probe `NOT_APPLICABLE`; do not score as failure |
| Over-testing | Max 2 battery quests/day; never stack with weekend boss |
| Teaching to the test | Week B uses **isomorphic variants** (same trait, new surface) |
| Parent harshness variance | Normalize checklist scores within-household; emphasize hub latency |
| Shame | Hero copy: “training trial”; results only in parent Coach tab |

---

## 7. Product integration (how this ships in Tappy Heroes)

### 7.1 Catalog flags

Extend `TaskDefinition` (PWA) with optional:

```ts
assessment?: {
  probeId: string;
  primaryTrait: TraitId;
  secondaryTrait?: TraitId;
  battery: 'MIRROR_WEEK_A' | 'MIRROR_WEEK_B' | 'LIFE';
  checklist: Array<{ id: string; label: string }>;
  isomorphicGroup?: string; // links Week A ↔ Week B variants
};
```

Hub wire format can ignore `assessment` (PWA-only metadata) **or** pass through as opaque JSON later. Phase A: PWA-only is enough because scoring happens in Coach domain after audit.

### 7.2 Coach onboarding flow

```text
Subscribe AI_HERO_COACH
  → Age bracket select
  → Optional 6-question parent prior (2 min)
  → "Start Hero Mirror Week" → inject 14 probe quests via SyncOrchestrator
  → Parent completes checklists at audit
  → Day 7: profile unlock + first adaptive pack
```

### 7.3 Weight vs life data (engine)

```text
if battery_complete:
  use battery-dominant weights (§2.4)
else:
  degrade to life-quest inference with low confidence (current architecture default)
```

This is the key product promise: **accuracy from designed probes first**, more life data makes it better later.

---

## 8. Example: one child, end of Mirror Week A (illustrative)

**Maya, 7 (`PRIMARY_6_8`)**

| Trait | n | score | confidence | Read-out for parent |
| :--- | ---: | ---: | ---: | :--- |
| CARE | 3 | 0.82 | 0.55 | Strength — care tasks solid |
| INITIATIVE | 3 | 0.40 | 0.52 | Growth — slow to start without nag |
| FOCUS | 3 | 0.70 | 0.50 | Relative strength |
| CONSISTENCY | 3 | 0.48 | 0.50 | Watch — Day1 strong, repeats weaker |
| RESPONSIBILITY | 3 | 0.60 | 0.50 | Emerging |
| COURAGE | 2 | 0.55 | 0.40 | Still learning |
| COOPERATION | 2 | 0.75 | 0.45 | Promising (sibling helper) |

**Curriculum implication:** growth pack scaffolds Initiative (micro start quests before harder Care stretch); strength pack keeps Care spotlight so identity stays positive.

---

## 9. Validation plan (so we trust the battery)

| Study | Method | Pass bar |
| :--- | :--- | :--- |
| **Face validity** | 5 ECE reviewers rate probe→trait mapping | ≥80% agreement |
| **Parent burden** | Time checklist UX | median &lt; 10s |
| **Test–retest** | Week A vs Week B isomorphic | trait rank ρ ≥ 0.6 |
| **Predictive** | Battery traits → next 14 days life quest success | AUC / lift vs unscored baseline |
| **Sensitivity** | After 4 weeks Initiative coaching | Initiative score ↑ without Care ↓ |

---

## 10. Copy bank (kid-safe framing)

| Do say (hub / hero) | Don’t say |
| :--- | :--- |
| “Training trial for your hero path” | “Personality test” |
| “Let’s practice starting strong” | “You are bad at starting” |
| “Mirror Week — discover your powers” | “We are measuring your weaknesses” |
| Parent: “growth area: starting on time” | Parent: “lazy / defiant / ADHD” |

---

## 11. Implementation checklist (eng)

- [ ] Seed `probeId` catalog JSON per age bracket (this doc → `app/src/domain/coach/batteries/*.json`)
- [ ] Audit UI checklist chips when `assessment.checklist` present
- [ ] `PersonalityEngine` battery weight path (§2.4 / §5)
- [ ] Coach onboarding “Start Mirror Week” injects quests through existing sync
- [ ] Week B isomorphic scheduler
- [ ] Export anonymized probe metrics for validation (opt-in)

---

## 12. Summary

Random life quests are **noisy labels**. **Hero Mirror Week** is a short, age-scaled, educator-designed probe battery with explicit scorecards so each trait is measured by **controlled tasks + start latency + parent micro-checklists + deliberate repeats**. Life data then continuously refines the profile. That is how AI Hero Coach earns the right to claim “accurate enough to coach,” not merely “we watched some chores.”
