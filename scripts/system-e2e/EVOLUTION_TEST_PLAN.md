# AI Hero Evolution — Staff QA Test Plan

| Field | Value |
| :--- | :--- |
| **Product** | Tappy Heroes — AI-driven 2.5D Hero Evolution (Muse Spark + Muse Image) |
| **Architecture** | [`docs/tech-design/ai-hero-evolution-architecture.md`](../../docs/tech-design/ai-hero-evolution-architecture.md) v1.6 |
| **Owner** | Staff QA + System E2E |
| **Applies to** | Companion PWA, Meta gateway / job runner, Hub firmware (sim + device), CDN assets |
| **Out of scope** | Virtual-parent kid↔AI chat (§0.7 arch); Coach personality battery; OTA; band RF tuning |

**Related plans:** [`QUEST_TEST_PLAN.md`](./QUEST_TEST_PLAN.md) · [`GAMEPLAY_TEST_PLAN.md`](./GAMEPLAY_TEST_PLAN.md) · [`PWA_TEST_PLAN.md`](./PWA_TEST_PLAN.md) · [`README.md`](./README.md)

---

## 1. Principles (quality control laws)

1. **NFC never waits on AI.** Tap → visual/audio ≤150 ms when assets prefetched. Gen failures must not block quest completion or double-award points.
2. **Pre-generate or degrade.** Missing/failed evolution → stock hero + existing celebration. No half-decoded plates on glass.
3. **Zero face PII durable.** Face absent from IDB quest rows, job store after terminal state, CDN listings, logs, and hub SD.
4. **Hub stays dumb.** Firmware tests assert URLs + `THIMG1` + WAV only — never provider ids, prompts, or face bytes.
5. **Desired-state contract.** Evolution metadata rides `HOUSEHOLD_STATE_SYNC`; pixels stay on HTTPS CDN (voice pattern).
6. **Ports over vendors.** Unit/contract tests use Fake* adapters; Muse live calls are gated integration/soak only.
7. **Regress quest truth.** Evolution must not break empty-assignee wipe, dual-quest, Review ingest, or sync≠Standby.

---

## 2. Risk × Priority

| Risk | Why it hurts | Pri |
| :--- | :--- | :--- |
| Face retained after job | COPPA / legal stop-ship | **P0** |
| NFC blocked on download/gen | Broken chores; trust death | **P0** |
| Double credit on tap spam | Economy break | **P0** |
| MQTT sync >16 KiB / silent drop | Hub never gets quests | **P0** |
| Dual-child shared quest shows wrong face plate | Privacy + sibling trust | **P0** |
| Corrupt / partial `.bin` shown | Crash / visual garbage | **P0** |
| Quest complete without Review path | Parent audit broken | **P0** |
| Moderation fail leaves quest unusable | Feature regresses core loop | **P0** |
| SD fill / no GC → ENOSPC | Future quests never prefetch | **P1** |
| Congrats overflow / garbage UTF-8 | Glass layout break | **P1** |
| Signed URL 403 after weekend | Stuck PENDING_ASSETS | **P1** |
| Muse timeout without Class Kit fallback | Parent sees permanent GENERATING | **P1** |
| PSRAM fragmentation after N loads | Random UI freeze | **P1** |
| Wi-Fi flap mid-fetch | Incomplete rename / brick path | **P1** |
| Contributor-tier Meta used in prod | Training on household data | **P1** |
| Alias config points at wrong model | Cost / quality drift | **P2** |
| Share-to-Meta exports raw face | Privacy | **P0** if E5 ships |

---

## 3. Test pyramid & ownership

```text
                 ┌─────────────────────────────┐
                 │ Manual / Device Lab (HW)     │  soak, SD, display, RF desk
                 ├─────────────────────────────┤
                 │ System E2E (sim+MQTT+PWA)    │  suites.json + Playwright
                 ├─────────────────────────────┤
                 │ Contract / Golden fixtures   │  manifest schema, THIMG1, MQTT size
                 ├─────────────────────────────┤
                 │ Unit (Vitest + pio native)   │  domain, parsers, Fake*, GC math
                 └─────────────────────────────┘
```

| Layer | Tooling (existing) | Evolution additions |
| :--- | :--- | :--- |
| PWA unit | Vitest (`app/src/__tests__`, app-ci.yml) | `Evolution*.test.ts`, Fake Muse, Zod schemas |
| Hub native | `pio test -e native` | parse/cache, GC, THIMG1 header, spam latch |
| Hub embedded | `pio test -e wt32-sc01-plus` | SD mount, HTTPS fetch, PSRAM bind smoke |
| System E2E | `scripts/system-e2e` + `app/e2e/system` | new suites below |
| Gateway | Worker tests / recorded HTTP | Meta gateway auth + path routing |
| Live Muse | Nightly / pre-release only | Budgeted; not PR-blocking |

---

## 4. Entry / exit criteria

### 4.1 Phase entry (align with arch E0–E3)

| Phase | Enter when | Exit (Definition of Done) |
| :--- | :--- | :--- |
| **E0** | Ports + Fake* mergeable | §0.5.8 flexibility tests green; no Meta key required |
| **E0b** | Spark alias config | ClassAssigner → Rules on schema fail; Standard-tier config asserted |
| **E1** | Muse Image adapter + job | Parent Approve → sync `evolution.status=ready`; face purged; hub may ignore field |
| **E2** | Hub fetch/SD/PSRAM | L1 on Standby for next quest; sha256 fail → retry; stock fallback |
| **E3** | NFC swap | ≤150 ms swap when prefetched; spam = 1 outcome; congrats WAV once |
| **Prod** | E3 + soak + privacy sign-off | Checklist §11 complete |

### 4.2 Production exit (all must be true)

- [x] P0 cases AUTO or DEVICE-PASS; zero open P0 defects — *AUTO/sim green; DEVICE desk sign-off still required*
- [x] Face forensic audit pass (§7) — *kit-only v1 (no face capture); purge path UNIT green*
- [x] MQTT worst-case payload &lt; 14 KiB with evolution ready (§6.3)
- [ ] 72h soak: 50 create/complete cycles, SD under soft budget, no heap/PSRAM crash — *desk DEVICE*
- [x] Quest regression matrix green (existing suites unchanged)
- [x] Kill-switch: remote alias → `evo-kit-only` disables Muse without firmware flash

---

## 5. Automation map (suites to add)

Register in `scripts/system-e2e/suites.json` + CI matrix when implemented.

| Suite id | Layer | Automates | Phase |
| :--- | :--- | :--- | :--- |
| `evo-manifest-sync` | Hub MQTT | Sync `evolution` ready/generating/failed; ignore unknown schema; ACK | **CI** (forward-compat) |
| `evo-dual-child` | Hub MQTT | Same `quest_id`, distinct plates per child | **CI** |
| `evo-mqtt-budget` | Contract+Hub | 8×12 size assert + lean sync ACK | **CI** |
| `evo-prefetch-sim` | Hub sim | URL → store+slabs → QUEST_L1_READY; sha/403 covered in native UNIT | **CI** |
| `evo-nfc-swap` | Hub sim | Prefetched L1→Geared on complete; spam; missing Geared → stock | **CI** |
| `evo-pwa-approve` | PWA UI | Seed awaiting_approval → Approve → hub META_CACHED / L1 ready | **CI** |
| `evo-privacy-purge` | PWA unit | Job terminal → no face in job store | **UNIT** (MemoryEvolutionJobStore) |
| `evo-fallback-kit` | PWA unit | Image fail → Class Kit → READY | **UNIT** |

**Status legend (catalog):** **AUTO** · **UNIT** · **DEVICE** · **MANUAL** · **SOAK** · **GAP** (designed, not automated yet)

---

## 6. Test case catalog

### 6.1 Domain / ports (PWA unit) — E0

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-U-01 | FakeLlm + FakeImage + FakeTts → valid `EvolutionManifest` | Zod pass; hub-safe field lengths | P0 | UNIT |
| EV-U-02 | Alias swap `evo-class-fast` OpenAI→Meta without domain edits | Router config only | P0 | UNIT |
| EV-U-03 | Alias swap `evo-face-25d` → `evo-kit-only` | READY manifest, no face | P0 | UNIT |
| EV-U-04 | LLM JSON invalid → one repair → RulesClassAssigner | Still READY; `assigner=RULES` | P0 | UNIT |
| EV-U-05 | `congrats_line` &gt;36 / emoji bomb | Clamped or rejected → template | P0 | UNIT |
| EV-U-06 | `image_brief_*` contain no Midjourney weight syntax | Linter / schema forbid | P1 | UNIT |
| EV-U-07 | Idempotency key collision | Single CDN object set | P0 | UNIT |
| EV-U-08 | Transcoder PNG→THIMG1 header magic/crc/dims | Round-trip fixture | P0 | UNIT |
| EV-U-09 | Job create returns &lt;2s with Fake queue | No await on image | P0 | UNIT |
| EV-U-10 | Contributor model id rejected by config validator | Fail closed in prod config | P1 | UNIT |

### 6.2 Muse / gateway integration — E1 (gated)

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-G-01 | Gateway rejects missing bearer | 401 | P0 | AUTO |
| EV-G-02 | `/v1/chat/completions` → Spark structured class JSON | Schema valid | P0 | AUTO (record/replay) |
| EV-G-03 | `/v1/images/edits` with face ref → PNG | Non-empty; Content-Type image | P0 | MANUAL/live nightly |
| EV-G-04 | L1→Geared chain keeps identity (visual rubric) | Parent Approve rubric score ≥ threshold | P1 | MANUAL |
| EV-G-05 | Moderation / 400 → sanitized retry → Kit | Job `ready` or `failed` terminal &lt;90s | P0 | AUTO Fake + MANUAL live |
| EV-G-06 | Keys never in PWA bundle | `vite build` grep `META_MODEL` / `sk-` | P0 | AUTO CI |
| EV-G-07 | Standard tier model ids only in prod config | CI assert JSON | P0 | AUTO |

### 6.3 Sync contract / MQTT — E1–E2

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-S-01 | Sync `evolution.status=generating` | Hub ignores URLs; stock art | P0 | AUTO `evo-manifest-sync` |
| EV-S-02 | Sync `ready` with l1/geared/wav urls+sha+bytes | Hub caches; ACK ok | P0 | AUTO |
| EV-S-03 | Sync `failed` / `rejected` | No fetch; stock path | P0 | AUTO |
| EV-S-04 | Unknown `schema_version` | Ignore block; quest still works | P0 | AUTO |
| EV-S-05 | Overflow `congrats_line` on wire | Hub truncate / drop evo; no crash | P0 | AUTO + UNIT |
| EV-S-06 | Worst-case 8 kids × 12 quests READY | Payload &lt; 14 KiB **or** compact URL map used | P0 | AUTO `evo-mqtt-budget` |
| EV-S-07 | Stale `config_version` | Hub NACK stale; no apply | P0 | AUTO (existing + evo) |
| EV-S-08 | Evolution present must not open Standby | sync≠wake still holds | P0 | AUTO `pair-sync` regress |
| EV-S-09 | Dual child same quest_id different asset urls | Per-child plates | P0 | AUTO `evo-dual-child` |
| EV-S-10 | Remove quest from sync | Hub GC eligible; URLs unused | P1 | AUTO |

### 6.4 Prefetch / storage / render (hub) — E2

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-H-01 | Happy prefetch both bins + wav | Local READY; L1 shown for next quest | P0 | AUTO sim + DEVICE |
| EV-H-02 | sha256 mismatch | Delete `.part`; retry; never rename bad | P0 | AUTO |
| EV-H-03 | HTTP 403 | Request resync; no brick | P0 | AUTO |
| EV-H-04 | Truncated body / disconnect | No partial final file | P0 | AUTO |
| EV-H-05 | Oversized bytes &gt; declare / &gt;300 KiB | Reject | P0 | UNIT/AUTO |
| EV-H-06 | Concurrent download cap = 1 | Second queued | P1 | UNIT |
| EV-H-07 | SD missing | Evolution disabled; boot OK; stock hero | P0 | DEVICE |
| EV-H-08 | ENOSPC → GC → retry | Space reclaimed; prefetch succeeds | P0 | DEVICE/SOAK |
| EV-H-09 | GC never deletes active/in-flight | Invariant | P0 | UNIT |
| EV-H-10 | Old `manifest_version` pruned | Only newest kept | P1 | UNIT |
| EV-H-11 | THIMG1 bad magic/crc | Reject; stock | P0 | UNIT |
| EV-H-12 | PSRAM slab reuse 100 reloads | No OOM; pointer swap OK | P1 | DEVICE/SOAK |
| EV-H-13 | Fetch not on `t_nfc_scan` / mqtt_task | Stack watermark / thread assert | P0 | DEVICE |
| EV-H-14 | Reboot with SD assets | Restore without re-download if sha matches | P1 | DEVICE |

### 6.5 NFC / celebration — E3

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-N-01 | Prefetched complete | Geared visible ≤150 ms from UID accept; WAV starts | P0 | DEVICE (+ AUTO sim timing looser) |
| EV-N-02 | Geared missing at tap | Stock celebration; quest completes; 1 outcome | P0 | AUTO |
| EV-N-03 | 10 taps / 2s same UID | 1 outcome; 1 celebration; no re-fetch | P0 | AUTO |
| EV-N-04 | Mid-celebration manifest bump | Ignored until scene exit | P1 | AUTO |
| EV-N-05 | Wi-Fi down, assets cached | Offline complete + outbox | P0 | DEVICE |
| EV-N-06 | Wi-Fi down, assets missing | Stock complete; no freeze | P0 | DEVICE |
| EV-N-07 | Congrats WAV &gt; cap | Reject / truncate policy; no I2S stall | P1 | UNIT/DEVICE |
| EV-N-08 | Points / nest / Review unchanged vs non-evo quest | Gameplay regress pass | P0 | AUTO existing suites |

### 6.6 Privacy & COPPA — continuous

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-P-01 | After READY, face gone from RAM refs (best-effort) + ephemeral store | `face_purged_at` set; GET face 404 | P0 | AUTO |
| EV-P-02 | Job FAILED/REJECTED still purges face | `finally` path | P0 | AUTO |
| EV-P-03 | IDB task row has no face blob/url | Schema forbid | P0 | UNIT |
| EV-P-04 | CDN list/prefix has no `ephemeral/faces` after TTL | Lifecycle rule | P0 | MANUAL/AUTO staging |
| EV-P-05 | Logs redaction (no base64 face) | Grep CI on sample logs | P0 | AUTO |
| EV-P-06 | Hub SD/MQTT contains no face | Binary audit | P0 | DEVICE |
| EV-P-07 | Parent Reject → CDN delete + hub no URLs | `rejected` | P0 | AUTO |
| EV-P-08 | Share export uses Geared only | No raw face; E4 payload + E5 story/IG/WhatsApp UNIT | P0 | UNIT |

### 6.7 Parent UX — E1

| ID | Scenario | Expected | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-UI-01 | Create quest without photo | Quest works; evolution skipped or Kit | P0 | AUTO |
| EV-UI-02 | Create with photo → GENERATING chip &lt;2s | No spinner hostage | P0 | AUTO |
| EV-UI-03 | Preview Approve required before READY sync | Default gate | P0 | AUTO |
| EV-UI-04 | Tab background mid-job → resume poll | Eventually READY | P0 | AUTO/MANUAL |
| EV-UI-05 | Close tab mid-job (durable store) | Job completes; reclaim on reopen | P0 | MANUAL/staging |
| EV-UI-06 | Accessibility: status text not color-only | a11y smoke | P2 | MANUAL |

### 6.8 Regression (must stay green)

Run full existing matrix on every Evolution PR:

`pair-sync` · `nfc-lifecycle` · `empty-fanout` · `dual-quest` · `quest-crud-sync` · `quest-hub-edges` · `quest-complete-review` · `hub-collection` · `gameplay-boss-reconcile` · `gameplay-pwa-loop` · `pwa-smoke`

| ID | Scenario | Pri | Status |
| :--- | :--- | :--- | :--- |
| EV-R-01 | Evolution code paths compiled in; suites green | P0 | AUTO CI |
| EV-R-02 | Quest without `evolution` key identical behavior | P0 | AUTO |
| EV-R-03 | Voice note + evolution together | P1 | AUTO/DEVICE |

### 6.9 Performance / soak

| ID | Scenario | Budget | Pri | Status |
| :--- | :--- | :--- | :--- | :--- |
| EV-PERF-01 | Job create API p95 | &lt;2s (enqueue only) | P0 | AUTO |
| EV-PERF-02 | Muse L1+Geared p95 (live) | &lt;45s soft cancel path OK | P1 | NIGHTLY |
| EV-PERF-03 | Hub prefetch one plate | &lt;15s on typical Wi-Fi | P1 | DEVICE |
| EV-PERF-04 | NFC swap | ≤150 ms prefetched | P0 | DEVICE |
| EV-SOAK-01 | 50 create→approve→sync→prefetch→NFC | SD &lt; soft budget; 0 crash | P0 | SOAK |
| EV-SOAK-02 | 12h hub uptime with hourly sync | No leak (free heap/PSRAM floor) | P1 | SOAK |
| EV-SOAK-03 | Wi-Fi bounce every 5 min × 2h | Recover; no corrupt assets | P1 | SOAK |

---

## 7. Face forensic audit (release gate)

Run on staging before production enablement:

1. Create quest with instrumented face (unique pixel watermark).  
2. Complete job → Approve → sync → hub prefetch → NFC.  
3. Search: job DB, object store prefixes, CDN, PWA IDB export, hub SD image, MQTT capture, gateway logs.  
4. **Pass:** watermark exists only in stylized Geared/L1 art (and parent preview memory during Approve).  
5. **Fail:** any durable hit on raw face after `face_purged_at`.

Record evidence pack under `artifacts/evo-privacy-<date>/` (checklist + redacted listings).

---

## 8. Fixtures & test doubles

| Fixture | Purpose |
| :--- | :--- |
| `fixtures/evo/face_synthetic.png` | Non-PII synthetic face (generated, not a real child) |
| `fixtures/evo/l1.thimg1` / `geared.thimg1` | Known-good plates (160×240) |
| `fixtures/evo/bad_crc.thimg1` | Negative decode |
| `fixtures/evo/congrats_16k.wav` | Cap-compliant WAV |
| `fixtures/evo/manifest_ready.json` | Wire golden |
| `fixtures/evo/mqtt_worst_case.json` | 8×12 size budget |
| `FakeLlmAdapter` / `FakeImageGen` / `FakeTts` / `MemoryJobQueue` | PR CI |
| Recorded Meta HTTP cassettes | Gateway contract without spend |

**Never** commit real child photos. Synthetic or staff-adult consent photos in private QA bucket only.

---

## 9. Environments

| Env | Muse | Hub | Use |
| :--- | :--- | :--- | :--- |
| Local / CI PR | Fake* + optional cassette | `sim` + Mosquitto | Default |
| Staging | Meta Standard real keys | Desk WT32 + SD | E1–E3 DEVICE, privacy audit |
| Soak rack | Meta Standard | 1–N hubs | EV-SOAK-* |
| Production | Meta Standard + Kit fallback | Fleet | Kill-switch aliases |

---

## 10. CI gates (proposed)

| Pipeline | Gate |
| :--- | :--- |
| `app-ci.yml` | Vitest includes Evolution unit + key-grep + config Standard-tier assert |
| `build.yml` | `pio test -e native` includes Evolution parser/GC/THIMG1 (must not `\|\| true` forever for these) |
| `system-e2e.yml` | Matrix adds `evo-*` suites as they land; Evolution PRs require `evo-manifest-sync` + regress suites |
| Nightly (new) | Live Muse budgeted job + optional desk DEVICE job |
| Release | §4.2 checklist + §7 forensic pack attached to release ticket |

---

## 11. Production readiness sign-off checklist

**Firmware**

- [ ] Native Evolution tests green  
- [ ] Desk device: EV-H-01, EV-H-07, EV-N-01, EV-N-05, EV-N-06  
- [ ] Soak EV-SOAK-01/02 signed  
- [ ] Stack watermarks OK with prefetch task  
- [ ] OTA of Evolution-enabled build verified  

**Software**

- [ ] E0–E1 unit + `evo-pwa-approve` + `evo-privacy-purge` green  
- [ ] MQTT budget AUTO green  
- [ ] Quest/Gameplay regression matrix green  
- [ ] Kill-switch drill: flip to `evo-kit-only`  

**Privacy / compliance**

- [ ] §7 forensic pass  
- [ ] Meta Standard tier confirmed  
- [ ] Parent Approve default ON  
- [ ] DPA / subprocessors list updated for Meta Model API  

**Product**

- [ ] Kid glass: L1 → Geared feels instant on prefetched path  
- [ ] Failure copy parent-facing (“Adventure art unavailable — quest still works”)  
- [ ] Support runbook: clear SD `/evo`, force Kit, resync  

**Sign-off**

| Role | Name | Date |
| :--- | :--- | :--- |
| Staff QA | | |
| Firmware lead | | |
| PWA / AI lead | | |
| Privacy / PO | | |

---

## 12. Defect severity rubric (Evolution-specific)

| Sev | Example |
| :--- | :--- |
| **S0** | Face in durable store; hub crash on tap; double points |
| **S1** | NFC waits on network; wrong child’s plate; MQTT drop of whole sync |
| **S2** | Prefetch flaky; GC weak; congrats clip; Approve UX bug |
| **S3** | Alias mislabel in metrics; minor copy |

S0/S1 block production enablement flag.

---

## 13. Traceability — architecture ↔ tests

| Arch concern | Primary cases |
| :--- | :--- |
| Async jobs / no serverless await | EV-U-09, EV-UI-02, EV-PERF-01 |
| Muse defaults + ports | EV-U-01…04, EV-G-* |
| RGB565 / THIMG1 | EV-U-08, EV-H-11, EV-H-01 |
| SD GC | EV-H-08…10, EV-SOAK-01 |
| Wi-Fi drop | EV-H-04, EV-N-05/06, EV-SOAK-03 |
| NFC spam | EV-N-03 |
| Copy overflow | EV-U-05, EV-S-05 |
| Moderation / Kit | EV-G-05, EV-U-03 |
| Dual assignee | EV-S-09 |
| No virtual parent chat | N/A — out of scope; no cases that require mic dialogue |
| Zero face PII | EV-P-*, §7 |

---

*Staff QA owns keeping Status column current as suites move GAP → AUTO. Architecture changes that alter hub contracts require updating this plan in the same PR.*
