# Product & Architecture Risk Audit (living)

**Product:** Tappy Heroes / Hero-Forge (hub firmware + companion PWA)  
**Maintainer:** Engineering  
**Last updated:** 2026-10-28  

Use this as the running risk register. When a finding is fixed, move it to **Resolved** with PR link and date. When new risks appear, add them under the right severity with an id (`C#` / `H#` / `M#` / `L#`). Do not delete history — mark status.

**Transport / Pair / OTA deep-dive:** [`transport-session-audit.md`](./transport-session-audit.md) (T-P0/P1/P2 ids).

Status values: `open` · `in_progress` · `resolved` · `accepted` · `wontfix`

---

## Critical

| ID | Status | Title | Who hurt | Notes / tracking |
|----|--------|-------|----------|------------------|
| C1 | resolved | Shared MQTT tenancy + open admin (`factory_reset` / reclaim without owner) | Parent / security | factory_reset owner-gated (PR). Shared hh-1 tenancy remains accepted residual → track as M8 if needed. SHOW_PAIR_QR reclaim intentional (nonce-gated). |
| C2 | resolved | Dual completion (legacy Kid Mode local award vs hub NFC) + unstable inbound idempotency | Parent + kid | Day-stable keys + idempotency; **Kid Mode later pruned** — NFC + parent Review remain |
| C3 | resolved | Points not multi-child / not persisted | Parent + kid | Per-child ledger map + IndexedDB save/load on child select |

## High

| ID | Status | Title | Who hurt | Notes / tracking |
|----|--------|-------|----------|------------------|
| H12 | in_progress | No Transport Session / HTTPS lease (bool pause + Pair force-clear) | Parent + kid | Root of Pair hang, OTA offline flapping, dual-TLS CDN fails. Audit: `transport-session-audit.md`. Plate pause landed #305; lease + `busy_ota` telemetry still open (T-P0-2, T-P1-1/2). |
| H13 | open | A2HS / tab `client_id` silos break claim + OTA Accept | Parent | Exclusive owner is per client_id; homescreen shortcut can mint a second id → already_paired / Offline. See T-P1-3. |
| H4 | resolved | Sibling band tap steals active quest UI | Kid | Hub ignores sibling band while active quest belongs to another child |
| H5 | resolved | “All kids” quests look concurrent but only one can complete | Kid + parent | Empty assignees = unassigned (not synced); new quests default to all kids; starter backfill |
| H6 | resolved | Weak parental gate (easy math) + short press-hold | Parent | 4-digit localStorage PIN + 2.5s press-hold |
| H7 | resolved | Per-channel config revision can stale-drop sync | Parent | Companion channel push reuses same configVersion after bump |
| H8 | resolved | Quest edits require manual Send | Parent + kid | 1.5s debounced auto-push after quest upsert/delete |
| H9 | resolved | MQTT credentials fail-open | Both / security | Hub refuses empty MQTT user; PWA fails closed in PROD / VITE_MQTT_REQUIRE_AUTH |
| H10 | resolved | Hub Online chip from any hh-1 telemetry while sync targets paired hub | Parent | Presence scoped to paired/selected hubId; foreign hub cannot keep chip green |
| H11 | resolved | Oversize HOUSEHOLD_STATE_SYNC → silent hub drop → ACK timeout while Online | Parent | PWA enforces 16 KiB hard budget before publish; hub drains full MQTT inbound depth + logs drops |

## Medium

| ID | Status | Title | Who hurt | Notes / tracking |
|----|--------|-------|----------|------------------|
| M1 | resolved | Midnight auto-approve silently settles pending taps | Parent | Review toggle + toast/push on settle |
| M2 | resolved | Voice CDN optional + single hub URL slot | Kid | Per-quest 8-slot URL cache; sync carries `voice_cdn_url`; fail loudly if upload missing; `client_id` on `audio/prompt` |
| M3 | superseded | Due-quest glass wake without band session | Kid | Was “enqueue only” (#73). Product now **auto-wakes Doing** (#165); NFC still completes. |
| M4 | resolved | Home / Kid / Milestones disagree on points display | Both | Per-child PointLedger SOT; hub AppState.currentPoints only; HeroProfile.totalPoints deprecated for coins |
| M5 | superseded | Kid Mode “who’s playing?” picker | Parent + kid | Built then **Kid Mode removed** — companion is parent-only |
| M6 | resolved | Anti-cheat engine present but bypassed on live path | Parent | Cooldown enforced when `publishCloud && cooldownSeconds > 0`; quest NFC stays one-shot |
| M7 | resolved | Outbox drain stops on first failure | Parent | `drainOutbox` continues after markAttempt |
| M8 | resolved | Hero stage regresses under weekend boss sync / UI steal | Kid | Points floor for stage; defer Dashboard during evolve; quest-exec must not cover Evolving |
| M9 | resolved | Sync ACK with empty quests (no ready Adventure Art) looks like “synced” | Parent | Explicit Sync toast explains Approve look required (I2 intentional omit) |
| M10 | open | Shared household MQTT tenancy (`hh-1`) + no per-hub ACL | Parent / security | Residual from C1; any client can see other hubs on tenant — mitigate via presence scoping; need per-device ACL before fleet |
| M11 | open | Full snapshot sync still O(kids × quests); no delta/patch | Scale | Soft 14 KiB / hard 16 KiB; compact evolution_cdn map exists but not auto-applied on publish |

## Low

| ID | Status | Title | Who hurt | Notes / tracking |
|----|--------|-------|----------|------------------|
| L1 | resolved | Starter quests with empty assignees | Parent | New quests default to all kids; empty lists backfill when kids exist + auto-push to hub |
| L2 | resolved | Hub offline heuristic (~3 min) feels slow | Parent | Offline after 90s (~1.5 missed 60s heartbeats) |
| L3 | resolved | Milestones / Stripe / affiliate stubs | Parent | Rewards tab labeled Preview; Stripe + affiliate CTAs hidden in pilot |
| L4 | resolved | Unpair glass stolen by NFC / backlight dims / `window.prompt` | Parent + kid | Fixed in #45 / #46 |

---

## Resolved

| ID | Resolved | PR | Summary |
|----|----------|-----|---------|
| M1 | 2026-09-20 | #73 | Midnight settle opt-out + toast/push notify |
| M3 | 2026-09-20 | #73 | Originally: due quests wait for band (no alarm wake). **Superseded** by #165 auto-wake Doing. |
| M5 | 2026-09-20 | #73 | Kid Mode “who’s playing?” picker |
| M6 | 2026-09-20 | #73 | Anti-cheat cooldown on publishCloud habit path |
| M7 | 2026-09-20 | #73 | Outbox drain continues after per-item failure |
| L1 | 2026-09-20 | #72 | Empty assignee backfill + auto-push; new quests default all kids |
| L2 | 2026-09-20 | #72 | Hub offline after 90s (was 3 min) |
| L3 | 2026-09-20 | #72 | Rewards preview-only; no Stripe/affiliate CTAs |
| L4 | 2026-09-13 | #45, #46 | Glass-code unpair, hold UI, modal, cancel, erase wipe |
| M8 | 2026-09-20 | #68 | Stage never below points-derived; evolve overlay held ~9s; quest-exec stays under celebration |
| C1 | 2026-09-13 | #47 | Owner-only factory_reset when hub paired |
| C2 | 2026-09-13 | #47 | Stable completion idempotency; no Kid+NFC double credit |
| C3 | 2026-09-13 | #47 | Per-child ledgers persisted in IndexedDB |
| H4 | 2026-09-13 | #47 | Sibling NFC ignored during another child's active quest |
| H5 | 2026-09-13 | #47 | Unassigned quests no longer fan out / steal completions |
| H6 | 2026-09-13 | #47 | Parent PIN gate + 2.5s hold |
| H7 | 2026-09-13 | #47 | Shared configVersion across household+bands pushes |
| H8 | 2026-09-13 | #47 | Debounced auto-push of desired state after quest edits |
| H9 | 2026-09-13 | #47 | MQTT credentials fail-closed (hub + PWA prod) |
| H10 | 2026-10-20 | sync-audit | Presence chip scoped to paired hubId (not wildcard hh-1 telemetry) |
| H11 | 2026-10-20 | sync-audit | MQTT 16 KiB budget enforced on PWA; hub inbound queue drain/drop logging |
| M9 | 2026-10-20 | sync-audit | Explicit Sync surfaces Adventure Art omit vs false “quests synced” |

---

## How to update this file

1. **New finding:** add a row under the severity table; pick next free id in that band.  
2. **Started work:** set `in_progress` and link the branch/PR in Notes.  
3. **Shipped:** set `resolved`, copy the row into **Resolved** with date + PR.  
4. **Won’t fix / accept:** set `accepted` or `wontfix` with a one-line rationale in Notes (never silent-delete).

Related design docs: `pet-companion-gameplay.md`, `po-live-log.md`, `hub-pairing-workflow.md`, `sync_desired_reported_architecture.md`, `app-parent-ux.md`, `hub-kid-ux.md`.
