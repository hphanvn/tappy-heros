# 07 — Decision register

**Status:** All decisions are **Proposed**. The owner approves, amends, or rejects each one by editing its status line.

None of these removes or replaces an existing feature. Bug fixes in [01](./01-bug-register.md) that bring code back in line with canon need no decision. The decisions below are for changes to a documented contract, a new behaviour, or a business choice.

A package that depends on a decision stays behind its flag, default off, until the decision reads **Approved**. A decision that supersedes a documented contract also authorises retiring the listed assertion, in a dedicated commit that cites the decision id.

Status values: `Proposed`, `Approved`, `Approved with changes`, `Rejected`, `Deferred`.

---

## Summary

| ID | Decision | Changes a documented contract? | Unblocks |
| --- | --- | --- | --- |
| D-01 | Owner's features are protected | No, records intent | All |
| D-02 | Quests sync before their AI art is ready | Yes, I2 and `Q-ASN-06d` | WP-3.1 |
| D-03 | The hub previews the next unlock | No, additive | WP-3.2 |
| D-04 | Pets on the Home screen | No, extends the household board | WP-3.5 |
| D-05 | Every finished quest hatches its own pet (owner decision) | Updates canon text | WP-1.1 |
| D-06 | Pack of 16 on the hub, with a Hall of Heroes in Arena | Clarifies canon | WP-1.1, WP-1.5 |
| D-07 | Mirror Week framed as the pet's first week, superpower reveal for the child | No, extends | WP-2.2, WP-3.8 |
| D-08 | Amazon affiliate rewards off by default | No | — |
| D-09 | Hub accepts taps offline from cached state | Yes, boot gate | WP-3.11 |
| D-10 | Service as sync counterparty, running the same domain code | Yes, counterparty | WP-4.13 |
| D-11 | Plus subscription includes Coach, unlimited AI looks, pet memory | Replaces business plan streams | WP-5.7 |
| D-12 | Separate parental consents for pet talk and photo art | No | WP-4.9 |
| D-13 | Routines as ordered quests | No, additive | WP-3.9 |
| D-14 | Gentle mode for young children | No, additive | WP-3.10 |

---

## D-01 — Owner's features are protected

**Status:** Proposed

**Decision:** Pet Arena, Hub Collection as an exact mirror of the Arena pack, talking to the pet by voice and text, AI quest art, AI Coach, Hero Mirror Week, and the personality profile are core. Implementing agents fix and extend them and never remove, replace, or hide them.

**Why:** they are the product's identity and what no competitor has ([02 §7.2](./02-design-audit.md#72-where-tappy-heroes-is-different)).

## D-02 — Quests sync before their AI art is ready

**Status:** Proposed

**Decision:** an active, assigned quest goes to the hub at once. Its art and pet are attached when the art is ready. A quest completed before its art lands mints its pet when the art arrives, under the normal canon rules.

**Why:** today a slow or failed image provider means the quest never reaches the child, so they cannot earn the pet the art would create (SYNC-08). AI art stays exactly as it is; it just stops blocking the quest.

**Supersedes:** I2's "omit entire quest row when no ready fragment and no completion yet" in `multi-kid-household-architecture.md`, and e2e `Q-ASN-06d`.

## D-03 — The hub previews the next unlock

**Status:** Proposed

**Decision:** the app sends `next_unlock` with the active pet. The hub shows it at the tap. The app remains the only writer of pet progress and its state wins on the next sync.

**Why:** the unlock is the best moment in the product and today it happens off-screen, later, as a toast.

## D-04 — Pets on the Home screen

**Status:** Proposed

**Decision:** each child's tile on the household board shows their active pet plate with the next quest. Pairing badge and build stamp move to a hidden diagnostics view.

**Why:** the pet is the reason to walk over to the hub. Today it is only in Collection.

## D-05 — Every finished quest hatches its own pet

**Status:** Approved (owner, 2026-11-13)

**Decision:** each quest with AI art hatches its own pet, and that pet becomes the active one. The pet appears in Pet Arena and Hub Collection only after the child finishes that quest. Repeating the same quest keeps the same pet and does not announce a new one.

**Why:** the owner confirmed this is the intended loop. PET-01 is therefore a canon text update, not a code fix; `PetLoopBugFixes.test.ts` locks in the "only after the quest is finished" rule.

## D-06 — Pack of 16 on the hub, with a Hall of Heroes in Arena

**Status:** Proposed

**Decision:** the hub shelf holds the active pet and the 15 newest. Older mastered pets move to a Hall of Heroes list in Arena, still owned and talkable.

**Alternative:** raise the hub cap. Costs flash slots and sync size (COL-08).

## D-07 — Mirror Week as the pet's first week

**Status:** Proposed

**Decision:** Mirror Week is offered for every new household and framed for the child as "your pet wants to learn about you". At the end the child sees a superpower (their top strength) with a new Geared look. Parents see the full profile.

**Why:** the personality engine needs Mirror Week data (COACH-01), and children engage with a story far more than with a test.

## D-08 — Amazon affiliate rewards off by default

**Status:** Proposed

**Decision:** keep the affiliate catalogue as an optional parent setting for gift ideas, off by default, never shown to the child. Parent-defined rewards are the default.

**Why:** parents expect to choose rewards. Links in a child's milestones are a trust and advertising risk.

## D-09 — Hub accepts taps offline from cached state

**Status:** Proposed

**Decision:** a claimed hub with cached household state shows Home and accepts band taps without Wi-Fi, broker, NTP, or a fresh sync. Outcomes queue.

**Supersedes:** the four-condition boot gate in `AppState.h` and the tap rejection while it is closed.

## D-10 — Service as sync counterparty, running the same domain code

**Status:** Proposed

**Decision:** in Stage B, the service runs `GameplayService`, `PetCompanion`, `PersonalityEngine`, and the sync builder, and becomes the hub's counterparty. The rules do not change.

**Why:** pets unlock skills even when the phone is closed, and two parents see the same state.

**Supersedes:** "PWA is the counterparty" in `sync_desired_reported_architecture.md`.

## D-11 — Plus subscription

**Status:** Proposed

**Decision:** see [05 §5](./05-commercial-plan.md#5-plus). AI Coach, personality, unlimited AI looks, and pet memory are the subscription. Nothing earned is ever taken away when it lapses. No purchase prompts to children.

**Supersedes:** the revenue list in `docs/business-plan/bplan.md` (drops AdMob and the kid-facing pass).

## D-12 — Separate parental consents

**Status:** Proposed

**Decision:** one consent for pet talk (voice and text processed by AI), one for photo-based pet art. Both recorded with time and notice version, both revocable in More.

**Why:** required by COPPA for these features, and it lets the features ship.

## D-13 — Routines as ordered quests

**Status:** Proposed

**Decision:** `routine_id` and `step_index` on quests. Each step is a normal quest on the wire.

## D-14 — Gentle mode

**Status:** Proposed

**Decision:** per child, hide the countdown and replace "missed" wording on the hub. Outcomes unchanged.

---

## Open questions for the owner

1. Answered: a new pet on every quest is intended, shown in Hub Collection only after that quest is finished (D-05).
2. Should a child be able to change their active pet from the hub's Collection, or only in Arena?
3. Budget per household for AI per month, so the Plus allowance can be set.
4. Target landed cost and first market.
5. Which module is in the Rev B design: 8 MB or 16 MB flash, 2 MB or 8 MB PSRAM?
