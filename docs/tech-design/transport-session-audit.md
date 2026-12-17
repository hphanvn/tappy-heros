# Transport Session Audit — Pair / MQTT / OTA / CDN

| Field | Value |
| :--- | :--- |
| **Status** | Living audit — HttpsLease + live telemetry retain=0 + busy_reason landed (connection reliability) |
| **Date** | 2026-11-15 |
| **Audience** | Hub firmware, Companion PWA, system-e2e |
| **Scope** | Communication reliability: MQTTS session, Pair/Forget, OTA, Voice/Evolution CDN HTTPS, A2HS `client_id` |
| **Related** | [`hub-pairing-workflow.md`](./hub-pairing-workflow.md), [`mqtt_protocol_vnext.md`](./mqtt_protocol_vnext.md), [`sync_desired_reported_architecture.md`](./sync_desired_reported_architecture.md), [`product-risk-audit.md`](./product-risk-audit.md) |
| **PR** | [#305](https://github.com/hphanvn/Hero-Forge/pull/305) |

---

## 1. Verdict

Recent Pair / OTA / voice regressions are **not independent bugs**. They are symptoms of one missing abstraction:

> **There is no Transport Session.** The hub treats MQTTS as a sticky always-on socket, then tears it down with a boolean whenever a second TLS client needs DRAM — without a lease, reason, nesting, or a presence contract the PWA can trust.

Until we introduce an explicit session (modes + HTTPS lease + busy telemetry), every new CDN caller (voice → evolution congrats → evolution plates → future coach assets) will re-introduce the same failure class under a new symptom name.

---

## 2. Current architecture (as shipped)

```text
                    ┌──────────────────────────────────────────┐
                    │  Esp32MqttCloudAdapter                   │
                    │  m_brokerPausedForHttps : bool           │
                    │  kHttpsPauseWatchdogMs  = 10 min         │
                    │  ensureMqttBrokerRunning() clears pause  │
                    └───────────────┬──────────────────────────┘
                                    │ pause / resume / force-clear
         ┌──────────────────────────┼──────────────────────────┐
         │                          │                          │
   OTA (manifest+bin)        Voice CDN WAV              Evo congrats WAV
   drainPendingOtaUpdate     playVoicePromptOrCue       drainPendingEvolutionCongrats
         │                          │                          │
         └──────────┬───────────────┴──────────┬───────────────┘
                    │                          │
                    │                   Evo plate prefetch  ← WAS missing pause (P0)
                    │                   prefetchEvolutionAssetsUnlocked
                    │                          │
                    ▼                          ▼
            WiFiClientSecure + HTTPClient (second mbedtls session)
```

**PWA presence today**

| Signal | Source | Problem |
| :--- | :--- | :--- |
| `hubPresence` online/offline/connecting | Last telemetry within 90s | Goes offline during intentional MQTT pause |
| `hubOtaInFlight` + 5 min grace | Local after Accept | Phone-local only; no hub `busy_ota` |
| Pair wait | Telemetry for this `hub_id` within 120s | Fights SoftAP→MQTT race; Pair kick clears CDN pause |

---

## 3. Findings

### P0 — Critical

| ID | Finding | Evidence | User symptom |
| :--- | :--- | :--- | :--- |
| **T-P0-1** | Evolution **plate** HTTPS prefetch did not pause MQTTS | `prefetchEvolutionAssetsUnlocked` → `httpsEvolutionFetch` with no `pauseBrokerForHeavyHttps`; voice + OTA + congrats WAV already pause | Adventure Art / L1 plates fail with HTTP -1; Nest stays stock; intermittent “sync worked but art missing” |
| **T-P0-2** | ~~HTTPS pause is a **bool**, not a lease~~ **Mitigated** | `m_httpsLeaseReason` + `m_httpsLeaseBudgetMs`; Pair kick respects budget unless `preemptHttpsLease`; busy beat before teardown | Residual: nested same-reason leases still single-slot |

### P1 — High

| ID | Finding | Evidence | User symptom |
| :--- | :--- | :--- | :--- |
| **T-P1-1** | ~~Pair force-clears HTTPS pause~~ **Mitigated** | Periodic Pair kick uses `ensureMqttBrokerRunning(false)`; explicit Forget/Pair remint uses `preemptHttpsLease=true` | — |
| **T-P1-2** | ~~No hub busy transport on telemetry~~ **Mitigated** | Heartbeat includes `transport.mode` / `busy_reason`; PWA arms grace via `hubBusyUntilRef` | Phone-local OTA grace still a floor until fully retired |
| **T-P1-3** | A2HS / tab **`client_id` silos** | Browser tab mint vs installed start_url / handoff; claim is exclusive per `client_id` | “Already paired” after Add to Home; firmware Accept from wrong identity; Offline chip on homescreen shortcut |
| **T-P1-4** | OTA presence is **optimistic UX**, not a protocol | `HUB_OTA_PRESENCE_GRACE_MS` in `App.tsx`; hub silent on MQTT during binary flash | Accept → nothing visible on glass until overlay; phone flapping if grace ends early |

### P2 — Medium / design debt

| ID | Finding | Notes |
| :--- | :--- | :--- |
| **T-P2-1** | Pause callers are copy-paste | OTA, voice, congrats, (now) evo plates — each invents guard style |
| **T-P2-2** | Watchdog is a blunt instrument | 10m covers OTA but masks abandoned leases; Pair bypasses it entirely |
| **T-P2-3** | HFMP “mode” exists on paper only | [`mqtt_protocol_vnext.md`](./mqtt_protocol_vnext.md) modes (`pair`/`sync`/`ota`/`normal`) not reflected in hub transport FSM or telemetry |
| **T-P2-4** | Presence ≠ ownership ≠ content | Pairing workflow layers A/B/C are correct in docs; runtime collapses them into “is MQTT up?” |

---

## 4. Target: Transport Session

### 4.1 Modes (hub SSOT)

```text
normal  →  https_lease(reason)  →  normal
                 │
                 ├─ voice_cdn | evo_prefetch | evo_congrats | ota_manifest | ota_binary
                 │
pair_await  (unpaired QR; may kick MQTT but MUST NOT steal an active https_lease
             except Forget / factory)
```

### 4.2 `HttpsLease` (replace the bool)

```cpp
struct HttpsLease {
  const char* reason;      // "ota_binary" | "voice_cdn" | "evo_prefetch" | ...
  uint32_t    startedAtMs;
  uint32_t    budgetMs;    // voice: 60s; evo: 90s; ota_binary: 10m
};
// acquire(reason, budget) → pause MQTTS if not already held by same reason
// release(reason)        → resume only if this reason still owns the lease
// Pair ensureMqtt        → may start MQTT only when !lease.active
//                         OR lease.reason allows pair_preempt (Forget only)
```

### 4.3 Telemetry contract (PWA must stop guessing)

Extend QoS0 heartbeat:

```json
{
  "device_id": "...",
  "firmware_version": "...",
  "transport": {
    "mode": "https_lease",
    "busy_reason": "ota_binary",
    "lease_age_ms": 42000
  }
}
```

PWA mapping:

| `transport.mode` / `busy_reason` | Chip |
| :--- | :--- |
| `https_lease` + `ota_*` | **Updating** (not Offline) |
| `https_lease` + `voice_*` / `evo_*` | keep last presence; do not arm offline timer |
| `pair_await` | Connecting / Pair wait |
| `normal` + fresh beat | Online |

Deprecate phone-local `hubOtaInFlight` once hub emits `busy_reason`.

### 4.4 A2HS identity

Invariant: **one durable `client_id` per install**, written into:

1. IndexedDB / localStorage before first claim  
2. Pairing handoff + rewritten manifest `start_url`  
3. Deep-link `client_id=` on every Pair QR  

Never mint a second id when the homescreen launches the same install. Tab → A2HS must adopt the handoff id (already partially done; close remaining gaps and e2e them).

---

## 5. Ordered remediation (do not skip)

| Step | Change | Why first |
| :---: | :--- | :--- |
| **1** | Pause MQTT around evolution **plate** HTTPS (this PR) | Stops active dual-TLS production miss; matches voice/OTA |
| **2** | Introduce `HttpsLease` (reason + budget + non-preemptible except Forget) | Kills bool races; Pair kick stops stealing OTA/CDN |
| **3** | Emit `transport.busy_reason` on telemetry (`busy_ota`, …) | Replaces PWA grace hacks with hub truth |
| **4** | PWA presence reads lease/busy; shrink/remove `HUB_OTA_PRESENCE_GRACE_MS` | Chip says Updating for the right reason |
| **5** | Fold into HFMP TransportSession / mode enum | Single mental model with [`mqtt_protocol_vnext.md`](./mqtt_protocol_vnext.md) |

Do **not** open five parallel PRs that each tweak timeouts. That is how we got 45s → 10m watchdog and 90s → 5m OTA grace without a contract.

---

## 6. Verification bar

| Layer | Required |
| :--- | :--- |
| Unit | Native: every HTTPS path asserts `pauseBrokerCount == resumeBrokerCount` and ≥1 pause (voice already; evo plates added) |
| Unit | Lease: Pair kick while `ota_binary` lease held does **not** clear pause |
| System-e2e | Map via `suites-for-diff.sh`; Pair + OTA + evo paths must assert glass/PWA **outcomes**, not MQTT ACK alone (G6) |
| Manual | A2HS → Accept firmware → chip **Updating** → glass OTA overlay → online after reboot |

---

## 7. Resolved on the path to this audit

| Item | PR |
| :--- | :--- |
| Voice CDN dual-TLS (pause around WAV) | #302 |
| Pair hang after Forget (ensureMqtt + 20s CONNECT grace) | #304 |
| OTA watchdog 45s→10m + PWA Updating chip / 5m grace | #305 |
| Evolution plate HTTPS pause (T-P0-1) | #305 (this audit landing) |

---

## 8. Decision record

**Accepted residual until Step 2–4 land:** Pair may still force-clear pause (T-P1-1); PWA still uses local OTA grace (T-P1-2/4). Those are documented debt, not unknown unknowns.

**Non-goal for this audit:** multi-parent co-own, Bluetooth provisioning, changing EMQX tenancy (see M10 in product-risk-audit).
