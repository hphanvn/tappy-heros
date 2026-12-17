# Tappy Heroes: bug register and optimised design

| | |
| --- | --- |
| **Status** | **Proposal. Not canon.** Nothing here overrides `docs/tech-design/` until the owner approves the decisions in [07](./07-decisions.md). |
| **Written** | 2026-11-13, against `master` |
| **Scope** | Hub firmware, parent app, Pet Arena, Hub Collection, pet talk, AI Coach, personality, cloud |
| **Changes product code?** | No. Documentation only. |

**Principle:** keep every feature. Pet Arena, Hub Collection, talking to the pet, AI quest art, AI Coach, Hero Mirror Week, and the personality profile are the product. Nothing here removes or replaces them. The work is to fix what breaks them and to connect them so each feeds the others.

---

## 1. The short version

**The features are strong, but bugs hide them.**

| Feature | What the design promises | What happens today |
| --- | --- | --- |
| Pet Arena | Train one pet through three skills and a special, then a new friend joins | Almost every quest with art replaces the active pet, so no pet is trained (PET-01). The same tap can advance a pet twice (PET-02). |
| Pet talk | Say a command and the pet performs the skill | The mic always goes to chat, never to skills (TALK-01). "Fire truck", "scissors for craft", and "my fish died" are blocked as unsafe (TALK-02). Recognition is fixed to English (TALK-04). |
| Hub Collection | Exactly the Arena pets | The hub never downloads the real images. It draws generated stand-ins (COL-01), caches them forever (COL-02), and merges pets of the same species (COL-04). |
| Personality | Hero Mirror Week measures traits | Mirror Week is never offered in the app (COACH-01). Review pre-ticks every checklist item (COACH-03). Start latency is measured at completion (COACH-04). |
| AI Coach | Plans quests that train the right trait | Applied Coach quests lose their training goal, so Coach never learns from them (COACH-02). Coach is hidden when the hub is offline (COACH-07). |
| Every tap | Reaches the app once | A full outbox deletes unsent taps (SYNC-01). Ids restart after reset, so new taps are discarded as duplicates (SYNC-02). Every outcome is published twice (SYNC-03). |

There are 40 bugs in total, with evidence, effect, fix, and test for each: [01 — Bug register](./01-bug-register.md).

**The optimised design connects the features into one loop:**

> Your pet is born from what you do, learns who you are, and lives with you.

- **At the tap:** the hub shows the child's real pet eating, gearing up in the quest's AI look, speaking its line, and announcing the skill just learned with the words to say ("Say 'spin, Pip!'").
- **In Arena:** the child says the words and the pet performs the skill. The pet remembers today's quests and the child's superpower.
- **On the hub:** each child's pet is on the Home screen, breathing and bouncing, with the next quest in a bubble. Collection shows the real pack with the active pet in the spotlight.
- **Personality:** Hero Mirror Week becomes the pet's first week with the child, ending in a superpower reveal for the child and a full profile for the parent.
- **Coach:** its quests keep their training goal, its hero lines become the pet's voice on the hub, and parents get a weekly brief.

Details: [03 — Optimised design](./03-optimised-design.md).

---

## 2. Reading order

| # | Document | Read it for |
| --- | --- | --- |
| 01 | [Bug register](./01-bug-register.md) | 40 bugs with evidence, effect, fix, and test |
| 02 | [Design audit](./02-design-audit.md) | What is strong, where the experience falls short, platform and security |
| 03 | [Optimised design](./03-optimised-design.md) | The connected loop: pets, Arena, talk, hub, Collection, Coach, personality, app |
| 04 | [Architecture and contracts](./04-architecture-and-contracts.md) | Ownership, wire additions, exactly-once taps, Collection pipeline, pet memory, security |
| 06 | [Roadmap and work packages](./06-roadmap-work-packages.md) | Phased packages with acceptance criteria, suites, parallel groups, first ten moves |
| 07 | [Decisions](./07-decisions.md) | Fourteen decisions and open questions for the owner |

Screenshots from the audit runs are in [`evidence/`](./evidence/).

**Owner:** read this page, then [07](./07-decisions.md). The first open question there matters most: whether a new pet on every ready-art quest is intended.
**Orchestrating agent:** work from [06](./06-roadmap-work-packages.md).
**Implementing agent:** read your package, the bugs it lists in [01](./01-bug-register.md), and the rules in [06 §1.2](./06-roadmap-work-packages.md#12-rules-every-implementing-agent-follows).

---

## 3. How confident to be

| Part | Basis | Confidence |
| --- | --- | --- |
| High-severity bugs | Re-read at the cited lines by me, several also reproduced by script in a delegated audit | High |
| Other bugs | Delegated audits that read the full path, tagged [S] | Medium to high |
| Baseline | Five suites (`nfc-lifecycle`, `hub-collection`, `dual-quest`, `pwa-onboard-pair`, `pwa-smoke`) passed on untouched `master` | High. The `hub-collection` pass hides COL-01 because the simulator's stand-in always succeeds. |
| Hardware behaviour | No device available | Not measured. Plate animation and Collection memory need a device spike. |
| Prices, AI cost, metric targets | No cost or sales data in the repository | Hypotheses |
| Regulations, competitors | Public sources on 2026-11-13 | Re-verify. Legal items need counsel and a test lab. |

---

## 4. Rules this proposal respects

- No product code, test, or harness file was changed.
- Existing tests are frozen contracts. The two documented contracts proposed for change (I2's art gate, the boot gate) stay as they are until the owner approves D-02 and D-09.
- Frozen seams (`hub/include/domain/`, `hub/include/hal/`) receive additions only.
- Every hub package names the simulator suites that must pass and asserts outcomes on the glass.
