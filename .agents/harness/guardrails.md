# Guardrails — hard stops

## G1 — Hub glass path requires simulator e2e

**Whenever you change** hub firmware, coordinator, AppState, quest scheduling,
NFC, Nest/Executing UI, or household sync **consumption on the hub**, you MUST
run hub window simulator system-e2e before calling the work done.

`pio test -e native` alone is **insufficient** for multi-kid, due auto-wake,
NFC finish, or Executing cohort behavior.

Minimum bar:

1. Build sim: `cmake -S sim -B sim/build && cmake --build sim/build -j`
2. Start: `scripts/system-e2e/start-stack.sh` (or use `probe-suite.sh`)
3. Run suites covering the change (at least one NFC/quest path)
4. Multi-kid / cohort / shared `quest_id` → **`dual-quest` is required**
5. Stop: `scripts/system-e2e/stop-stack.sh`
6. Fix failures in the same PR

Why: the glass is a single-device multi-actor session. Second-child bugs often
pass native tests and fail only when MQTT + NFC inject hit the real coordinator
in the simulator.

## G2 — Suite routing (minimum Probe set)

Use `scripts/agent/suites-for-diff.sh` as SSOT. Summary:

| Change area | Must probe (at least) |
|-------------|------------------------|
| Pairing / claim / household sync ingest | `pair-sync` |
| Quest Band NFC wake / complete / hide | `nfc-lifecycle` |
| Empty assignee / quest disappear | `empty-fanout` |
| Multi-kid shared quest / cohort / I2–I5 | **`dual-quest`** |
| Quest CRUD desired-state | `quest-crud-sync` |
| Cap / edges / due-without-band | `quest-hub-edges` |
| QUEST_OUTCOME → Review UI | `quest-complete-review` |
| Weekend boss / reconcile | `gameplay-boss-reconcile` |
| Points / ledger PWA loop | `gameplay-pwa-loop` |
| Evolution sync / plates / budget / prefetch / NFC swap | matching `evo-*` |
| Collection screen | `hub-collection` |
| PWA onboard / smoke UI | `pwa-onboard-pair` / `pwa-smoke` |

When in doubt on hub quest/NFC: run `nfc-lifecycle` **and** (if multi-kid)
`dual-quest`.

## G3 — No false “done”

- Do **not** mark hub work complete on unit-only green.
- Do **not** skip `stop-stack.sh` (leaks Mosquitto / sim / Xvfb).
- Do **not** claim e2e passed without `artifacts/system-e2e/report-<suite>.*`.
- Do **not** use harness MQTT inject to fake PWA happy paths that the UI can
  perform (`pwa-onboard-pair` rule — see PWA_TEST_PLAN).

## G4 — Harness self-improvement

Edits to `AGENTS.md`, `.agents/harness/`, or domain skills must be
**Propose → Probe → Compose**’d against real suites (see harness README). No
evidence → no adopt.

## G5 — Secrets & keys

Do not commit real signing keys, MQTT cloud creds, or household PII. Local
Mosquitto for e2e only.

## G6 — Outcome, not ACK; no silent stubs; keep core Probe

OTA and sync have shipped **false greens**: mock/`ok:true` ACK before the hub
applied anything, or a sim stub that no-op’d while the suite (or agent) treated
the queue ACK as success. Same class of miss applies to pair, NFC, household
sync, and quest paths.

**Hard rules for core features:**

1. **Map → Probe** on every hub / PWA sync / glass change
   (`suites-for-diff.sh` then `probe-suite.sh` or `probe-core.sh`). Unit or
   mock-ACK green is not done.
2. **Assert the outcome, not the ACK alone** — glass/log proof that state
   applied (e.g. `quests=N` in hubTail, claim in log, Nest not Standby after
   sync, SimOta SUCCESS). Wire `ok:true` without hub evidence is insufficient.
   Pattern: `pair-sync` S2+S3 (`ack.ok && /quests=1/`), `ota-mqtt` OTA-MQTT-03.
3. **No silent stubs** on paths you claim work. If the simulator cannot perform
   the real seam, the suite must **FAIL** or the path must be marked
   out-of-scope explicitly — never green behind a no-op / always-false stub.
4. **Keep PR CI on the core set** in `.github/workflows/system-e2e.yml`
   (aligned with `scripts/agent/core-suites.txt` + `pwa-smoke` / `ota-mqtt`).
   Do not drop `pair-sync`, `nfc-lifecycle`, `empty-fanout`, `dual-quest`,
   `pair-unpair-mqtt`, or `quest-crud-sync` from the PR matrix without an
   explicit replacement that still covers the seam.

**Agent shortcut:** `scripts/agent/probe-core.sh` runs the non-PWA core set in
one shot.

## G7 — Anti-Test-Erosion & Invariant Protection (Never Break Legacy Contracts)

Agents must **never** break existing code or weaken tests to force a green result.

**Hard rules:**

1. **Test assertions are immutable contracts:** Never delete, comment out, or relax existing assertions in `test/`, `tests/`, `sim/tests/`, or `app/e2e/system/`. If a legacy test fails after your change, **your implementation is broken**, not the test. Fix the implementation to satisfy the contract.
2. **Fast Invariant Pre-flight (Tier 0):** Run `node scripts/agent/check-invariants.mjs` before running full builds or calling work complete. This sub-second gate detects test erosion, frozen domain/HAL mutations, and silent stub anti-patterns before wasting time on full stack runs.
3. **Optimized Tiered Verification (Dev Time Protection):**
   - **Tier 0 (<1s):** `node scripts/agent/check-invariants.mjs` (Diff sanity & anti-erosion).
   - **Tier 1 (<1m):** Unit tests for touched components only (`pio test -e native`, `npm test`).
   - **Tier 2 (1-2m):** Targeted probe on mapped suites (`scripts/agent/probe-suite.sh <mapped-suites>`). **Do not run the entire 90-minute e2e catalog for localized changes.**
4. **Frozen Core Seams:** Interfaces under `hub/include/domain/` and `hub/include/hal/` are frozen contracts. Backward compatibility is strictly required. Any changes must preserve existing public methods and semantics.
5. **Two-Iteration Rollback Rule:** If an invariant test fails after your fix, you have at most 2 targeted iterations to resolve the regression in your implementation. If still failing, revert with `git checkout -- <file>` rather than thrashing or weakening test suites.
