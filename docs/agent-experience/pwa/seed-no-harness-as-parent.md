# Do not harness-fake PWA happy paths the UI can perform

| Field | Value |
|-------|-------|
| **Date (UTC)** | 20261020 |
| **Domain** | pwa |
| **Suites (evidence)** | pwa-onboard-pair, pwa-smoke, quest-complete-review |
| **Status** | adopted |

## Situation

Companion PWA e2e for Pair, Add child, Add quest, Approve.

## Failure mode (what went wrong)

Suites call `publishHousehold` / seed full IDB to skip UI, then regress real
onboarding/clicks while “e2e” stays green.

## Contrast / evidence

`scripts/system-e2e/PWA_TEST_PLAN.md`: no harness-as-parent for happy paths.
Harness MQTT allowed only as inject the UI cannot do (or hub-side asserts).

## Adopted change

Prefer Playwright UI flows (`pwa-onboard-pair`, etc.). Use MQTT helpers for
hub-only contracts or negative/edge injects documented in the plan.

## Lesson (reusable)

If a parent can click it, the suite should click it.

## Do not inherit blindly

Hub-only suites without PWA may still `publishHousehold` — that is the
desired-state injector for glass probes, not a PWA UX substitute.
