# Quest System Test Plan (Staff QA)

**Product:** Tappy Heroes / Hero Forge — Quests (chores) across Companion PWA ↔ MQTT ↔ Hub glass  
**Owner:** System E2E / QA  
**Scope:** Desired-state sync, assignment, hub runtime (NFC), QUEST_OUTCOME ingest, Review audit  
**Out of scope (separate plans):** Voice CDN upload fidelity, AI Coach probe authorship, OTA, band hardware RF  

## 1. Principles

1. **Desired state wins** — Hub RAM quest list is a full replace from `HOUSEHOLD_STATE_SYNC.children[].quests`. Empty `[]` is a wipe, not a no-op.
2. **Empty assignees = unassigned** — Never fan out to all kids (H5 / quest-disappear).
3. **Persist before ACK** — PWA must IDB-save `QUEST_OUTCOME` before publishing `QUEST_OUTCOME_ACK` (Review-empty-forever bug).
4. **Sync ≠ wake** — Household sync must not open Character Standby or start a band session.
5. **One glass truth** — Dashboard shows pending (incomplete) only; completed-today is hidden via `is_completed`.

## 2. Risk × Priority

| Risk | Why it hurts | Priority |
|---|---|---|
| Empty assignee fan-out / wipe | Quests vanish from glass | **P0** |
| ACK before persist | Review permanently empty; outbox cleared | **P0** |
| Sync opens Standby | False wake / wrong UX | **P0** |
| Dual-assignee race (empty / partial) | Sibling blocked or double credit | **P0** |
| Create → sync missing | Hub never shows new quest | **P0** |
| Edit not pushed | Stale name/points/time on glass | **P0** |
| Complete → Review gap | Parent cannot approve taps | **P0** |
| Timeout creates Review row | False completions | **P1** |
| Same-day double credit (Kid+NFC) | Economy break | **P1** |
| 12-quest cap overflow | Silent drop / crash | **P1** |
| Midnight auto-approve stale | Orphan pending forever / surprise approve | **P1** |
| Revoke without reconcile | Hub balance drift | **P2** |
| Voice note flag without blob | Fake “* message” on hub | **P2** |
| Long quest name (>32) | Truncation / parse issues | **P2** |

## 3. Automation map

| Suite id | Layer | Automates |
|---|---|---|
| `pair-sync` | Hub MQTT | Claim, first sync, sync≠Standby, sync while Loading |
| `nfc-lifecycle` | Hub sim | Band wake, glass tap, NFC complete, completed hide |
| `empty-fanout` | Hub MQTT | `quests:[]` wipe contract |
| `dual-quest` | Hub MQTT | Shared `quest_id` + `start_time` on two kids |
| `pwa-smoke` | PWA UI | Add child / open quest editor |
| `quest-crud-sync` | Hub MQTT | Create / edit / delete / assign / unassign / per-child clear |
| `quest-hub-edges` | Hub sim+MQTT | Cap, long name, due-without-band, completed flag, one-shot vs due |
| `quest-complete-review` | PWA+MQTT | Outcome ingest, Review approve/undo/approve-all, timeout, duplicate |

Unit coverage (Vitest / native) remains the source of truth for pure domain rules; this plan owns **cross-process contracts**.

---

## 4. Test case catalog

Status legend: **AUTO** = covered by a suite below · **UNIT** = unit/native only · **MANUAL** = needs human / device · **GAP** = designed, not yet automated

### 4.1 Create (Q-CREATE)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-CREATE-01 | New quest syncs to hub | Pair → `HOUSEHOLD_STATE_SYNC` with 1 quest on Leo | ACK `ok`; hub log `quests=1` | P0 | AUTO `quest-crud-sync` / `pair-sync` |
| Q-CREATE-02 | PWA Add quest | `/quests` → Add → name “Brush teeth” | Card visible; collapse triggers sync | P0 | AUTO `pwa-smoke` / `quest-complete-review` |
| Q-CREATE-03 | Default fields | Add with no edits | title default, 50 pts, 15m, reminder, weekdays, assignees = living kids | P1 | UNIT + MANUAL |
| Q-CREATE-04 | Multi-quest batch | Sync 3 distinct quests | `quests=3`; all ids present | P1 | AUTO `quest-crud-sync` |
| Q-CREATE-05 | Quest without children | Sync with `children: []` | PWA must skip publish (guard); hub unchanged | P0 | GAP (PWA) / MANUAL |
| Q-CREATE-06 | Voice note flag false until saved | Check Voice note without recording | `has_voice_note=false` on wire | P2 | MANUAL / GAP |

### 4.2 Edit (Q-EDIT)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-EDIT-01 | Rename + points | Sync v1 Brush/15 → v2 Floss/25 | ACK ok; later sync carries new name/points | P0 | AUTO `quest-crud-sync` |
| Q-EDIT-02 | Change start_time / estimate | Move from future → due (`start_time` past, short estimate) | Hub accepts; due path usable for NFC | P0 | AUTO `quest-crud-sync` / `nfc-lifecycle` |
| Q-EDIT-03 | Change repeat mask | Weekdays 127 → weekdays-only | Wire `repeat_weekdays` updates | P1 | AUTO `quest-crud-sync` |
| Q-EDIT-04 | PWA collapse syncs | Expand → edit title → collapse | Toast / hub sync ACK; glass shows new title after NFC wake | P0 | AUTO `quest-complete-review` |
| Q-EDIT-05 | Points clamp | Set 0 / 999999 | Clamped to 1…economy max | P1 | UNIT |
| Q-EDIT-06 | Estimate clamp | Set 0 / 999 | Clamped 1…240 | P1 | UNIT |

### 4.3 Delete (Q-DEL)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-DEL-01 | Clear all quests for child | Sync `quests: []` for Leo | `quests=0`; glass pending empty | P0 | AUTO `empty-fanout` / `quest-crud-sync` |
| Q-DEL-02 | PWA Remove quest | Remove confirm → auto-push | Quest gone from list + hub | P0 | GAP (extend `quest-complete-review`) |
| Q-DEL-03 | Delete one of many | Sync 2 quests → sync 1 remaining | Hub shows remaining only | P1 | AUTO `quest-crud-sync` |
| Q-DEL-04 | Delete child scrubs assignees | Remove Mia; Leo-only quests remain | No orphan Mia assignee; hub Mia gone | P1 | UNIT + MANUAL |

### 4.4 Assignment (Q-ASN)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-ASN-01 | Single assignee | Quest only on Leo | Mia `quests` empty or omitted; Leo `quests=1` | P0 | AUTO `quest-crud-sync` |
| Q-ASN-02 | Dual assignee | Same `quest_id` + `start_time` on Leo+Mia | ACK; hub applied 2 children | P0 | AUTO `dual-quest` / `quest-crud-sync` |
| Q-ASN-03 | Unassign one sibling | Dual → remove from Mia only | Leo still has quest; Mia `quests=0` | P0 | AUTO `quest-crud-sync` |
| Q-ASN-04 | Empty assignees wipe | `assignedChildIds=[]` → omitted everywhere → `[]` | Glass cleared (disappear contract) | P0 | AUTO `empty-fanout` |
| Q-ASN-05 | L1 backfill | Empty assignees when kids exist | PWA fills all living kids + auto-push | P1 | UNIT / GAP E2E |
| Q-ASN-06 | Dual NFC cohort | Due shared quest; Leo then Mia band | Shared Executing; both outcomes; window closes; dual→solo keeps original deadline | P0 | AUTO `dual-quest` |
| Q-ASN-06b2 | Mid-window rolled sync | After Leo NFC, sync with tomorrow `start_time` | Cohort stays; Mia can still NFC-finish | P0 | AUTO `dual-quest` |
| Q-ASN-06b | Asymmetric art | Leo art `ready`, Mia no evolution | Only Leo has the quest on wire; Mia joins after Approve + sync | P0 | AUTO `dual-quest` |
| Q-ASN-06c | Glass re-anchor | Mid-Executing sync omits Leo’s row | Hub re-anchors to Mia; Mia NFC-finishes | P0 | AUTO `dual-quest` |
| Q-ASN-07 | H4 sibling NFC ignored | Leo-only active; Mia band tap | Ignored / no steal | P1 | AUTO `dual-quest` |
| Q-ASN-08 | Unrelated dual NFC | Different quest_ids due together; Mia then Leo band | Split panes; first tapper congrats first; both outcomes | P0 | AUTO `dual-quest` |

### 4.5 Sync contracts (Q-SYNC)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-SYNC-01 | ACK success | Publish with `expect_ack` | `HOUSEHOLD_STATE_SYNC_ACK` ok | P0 | AUTO many |
| Q-SYNC-02 | Sync does not Standby | Sync after claim, no NFC | No `showCharacterStandby` | P0 | AUTO `pair-sync` |
| Q-SYNC-03 | Sync while Loading | Key `l` then sync | Stays asleep; no band session | P0 | AUTO `pair-sync` |
| Q-SYNC-04 | Config version bump | v1 → v2 → v3 | Each ACK; hub applies latest | P1 | AUTO `quest-crud-sync` |
| Q-SYNC-05 | SYNC_REQUEST catch-up | Hub requests snapshot | PWA republishes desired state | P1 | GAP |
| Q-SYNC-06 | Alias fields | `task_id`/`name`/`base_points` | Hub parser accepts aliases | P2 | UNIT native |

### 4.6 Hub NFC / runtime (Q-NFC)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-NFC-01 | Band wake → Standby | Pair+sync → key `n` | `Quest Band matched child`; Standby shot | P0 | AUTO `nfc-lifecycle` |
| Q-NFC-02 | Glass tap → Dashboard | Click glass after Standby | Dashboard shot; pending quests | P0 | AUTO `nfc-lifecycle` |
| Q-NFC-03 | NFC complete | Due quest → `n` → `n` | `Quest outcome 'completed'` | P0 | AUTO `nfc-lifecycle` |
| Q-NFC-04 | Completed-today hidden | Sync `is_completed:true` → wake | Pending list excludes quest | P0 | AUTO `nfc-lifecycle` / `quest-hub-edges` |
| Q-NFC-05 | Due without band | Due sync, no NFC | `Due quest auto-wake` into Doing (not Standby); NFC still completes | P1 | AUTO `quest-hub-edges` |
| Q-NFC-06 | Loading glass no wake | Tap while Loading | Log: glass does not wake hero | P1 | MANUAL / GAP |
| Q-NFC-07 | Recurring roll after complete | NFC complete recurring | Hub rolls `startTime`; `isCompleted=false` | P1 | UNIT native / GAP E2E |
| Q-NFC-08 | One-shot stays completed | One-shot NFC complete | Stays completed / cleared appropriately | P1 | UNIT native / GAP E2E |

### 4.7 QUEST_OUTCOME ingest (Q-OUT)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-OUT-01 | Completed → Review pending | Publish inbound completed | PWA shows Waiting for you (1); title match | P0 | AUTO `quest-complete-review` |
| Q-OUT-02 | Persist-then-ACK | On completed ingest | Outbound `QUEST_OUTCOME_ACK` with `record_id` | P0 | AUTO `quest-complete-review` |
| Q-OUT-03 | Duplicate same day | Second identical completed | No second pending; still ACK | P0 | AUTO `quest-complete-review` |
| Q-OUT-04 | Timeout / UNDONE | `outcome=timeout` `status=UNDONE` | No Review row; ACK still sent | P0 | AUTO `quest-complete-review` |
| Q-OUT-05 | Persist failure no ACK | Force IDB failure | No ACK (hub retries) | P0 | UNIT / GAP |
| Q-OUT-06 | Hydrate race merge | MQTT pending then IDB hydrate empty | Pending survives (`mergeTaskExecutions`) | P0 | UNIT |
| Q-OUT-07 | ~~Kid Mode + NFC~~ | — | N/A — Kid Mode removed | — | dropped |

### 4.8 Review / audit (Q-REV)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-REV-01 | Approve | Pending → Approve | Moves to Recent **Approved**; pending count 0 | P0 | AUTO `quest-complete-review` |
| Q-REV-02 | Approve all | 2 pending → Approve all | Both `AUTO_APPROVED` / Approved | P0 | AUTO `quest-complete-review` |
| Q-REV-03 | Undo + parental PIN | Undo → reason → setup/verify PIN | Recent **Undone**; staged undos UI | P0 | AUTO `quest-complete-review` |
| Q-REV-04 | Send undos to hub | After revoke → Send undos | `AUDIT_RECONCILIATION` publish | P1 | GAP |
| Q-REV-05 | Midnight toggle off | Uncheck Auto-approve at midnight | Copy explains pending stays; localStorage `0` | P1 | AUTO `quest-complete-review` |
| Q-REV-06 | Midnight auto-approve | Pending + clock past midnight | Rows → AUTO_APPROVED | P1 | UNIT / GAP E2E |
| Q-REV-07 | Stale prior-day catch-up | Old PENDING on open | Auto-settled when midnight AA on | P1 | UNIT |
| Q-REV-08 | Checklist approve (coach) | Probe quest + hubReady | Check & approve modal | P2 | MANUAL / GAP |
| Q-REV-09 | Revoke requires reason | Empty reason | Blocked | P1 | UNIT |

### 4.9 Edge / limits (Q-EDGE)

| ID | Scenario | Steps | Expected | Pri | Status |
|---|---|---|---|---|---|
| Q-EDGE-01 | 12-quest cap | Sync 12 then 13 | Hub keeps ≤12; no crash | P1 | AUTO `quest-hub-edges` |
| Q-EDGE-02 | Name > 32 chars | Sync 80-char name | Truncated/safe; ACK ok | P2 | AUTO `quest-hub-edges` |
| Q-EDGE-03 | Zero / negative points | Wire points 0 | Hub default or clamp; no crash | P2 | AUTO `quest-hub-edges` |
| Q-EDGE-04 | Missing quest_id | Omit id | Rejected/skipped; no crash | P1 | UNIT native / GAP |
| Q-EDGE-05 | Unknown child_id outcome | Outcome for missing child | Safe ignore / no crash | P1 | GAP |
| Q-EDGE-06 | Offline outbox replay | Complete offline → reconnect | Re-publish until ACK | P1 | UNIT native |
| Q-EDGE-07 | Concurrent sync versions | Rapid v1/v2/v3 | Last applied wins; ACKs correlate | P2 | GAP |
| Q-EDGE-08 | Tz offset boundaries | `tz_offset_minutes` ± | Accepted | P2 | UNIT |

---

## 5. Traceability (suite → cases)

| Suite | Case IDs |
|---|---|
| `pair-sync` | Q-CREATE-01, Q-SYNC-01..03 |
| `nfc-lifecycle` | Q-NFC-01..04, Q-EDIT-02 (due) |
| `empty-fanout` | Q-DEL-01, Q-ASN-04 |
| `dual-quest` | Q-ASN-02, Q-ASN-06, Q-ASN-07 |
| `pwa-smoke` | Q-CREATE-02 (smoke) |
| `quest-crud-sync` | Q-CREATE-01/04, Q-EDIT-01..03, Q-DEL-01/03, Q-ASN-01..03, Q-SYNC-04 |
| `quest-hub-edges` | Q-NFC-04/05, Q-EDGE-01..03 |
| `quest-complete-review` | Q-CREATE-02, Q-EDIT-04, Q-OUT-01..04, Q-REV-01..03/05 |

## 6. Entry / exit criteria

**Entry:** Hub sim binary built; Mosquitto up; for PWA suites Vite + Playwright Chromium.  
**Exit (per PR matrix):** All AUTO suites green; no new P0 GAP introduced without a tracked follow-up.  
**Release exit:** P0 AUTO green + P0 MANUAL dual-cohort (Q-ASN-06) signed off once per milestone.

## 7. How to extend

1. Add a case row here with ID + Pri + Status.  
2. Implement under `app/e2e/system/suites/<id>.mjs` (or extend an existing suite).  
3. Register in `suites.json` + `.github/workflows/system-e2e.yml` matrix.  
4. Flip Status from GAP → AUTO and update the traceability table.
