# 03 — Optimised design

**Status:** Proposal. Keeps every existing feature: AI pets from quests, Pet Arena, talking to the pet, Hub Collection, AI Coach, Hero Mirror Week and the personality profile. Nothing here replaces them. It fixes what blocks them ([01](./01-bug-register.md)) and connects them so each one makes the others stronger.
**Read first:** [02 — Design audit](./02-design-audit.md)
**Contracts:** [04 — Architecture and contracts](./04-architecture-and-contracts.md)

---

## 1. The idea

> **Your pet is born from what you do, learns who you are, and lives with you.**

Today the features sit side by side: quests make pets, Arena is a phone screen, Collection is a hub menu, Coach is a parent tab. The optimised design runs them as **one loop**, where every band tap shows up in the pet, everything the pet learns shows up on the hub, and what Coach learns about the child shows up in how the pet talks and looks.

```mermaid
flowchart LR
  Q["Quest on hub<br/>(Coach picked it)"] --> T["Band tap"]
  T --> C["Hub celebration<br/>your pet eats, gears up,<br/>shows the new skill"]
  C --> A["Pet Arena<br/>say the command,<br/>pet performs it"]
  A --> M["Pet remembers<br/>your day and your<br/>superpowers"]
  T --> P["Personality engine<br/>learns from the quest"]
  P --> K["Coach plans<br/>next quests + pet lines"]
  K --> Q
  M --> H["Hub Home<br/>pet greets you<br/>with today's line"]
  H --> Q
```

Five principles:

1. **The pet is the interface.** On the hub and in the app, the child's pet is the first thing they see and the one who talks to them.
2. **Everything earned is seen at once.** A tap's result appears on the hub within a second, and a new skill is performed, not toasted.
3. **The hub teaches, the Arena plays.** The hub shows the child what they unlocked and the words to say. Arena is where they say it.
4. **Personality becomes character.** Coach measures traits for the parent. The child experiences them as their pet discovering their superpowers.
5. **Never lose a tap.** A band tap is recorded exactly once, whatever the network does.

---

## 2. A day with the optimised product

**07:00.** The hub lights up. Mia's fox pet, Pip, is on the Home screen, bouncing. A bubble shows a toothbrush, and the hub plays Pip's line from Coach: "Strong starters brush first! Ready?"

**07:04.** Mia taps her band. Pip eats a treat, then flashes into its **Geared** look (the quest's AI art), and the congratulation line plays. A banner rolls in: **"Pip learned Tail Spin! Say 'spin, Pip!' in Pet Arena."** The skill icon pops onto Pip's plate.

**07:05.** Her brother Leo's turtle is in the other half of the screen, waiting for "shoes on".

**17:30.** After school, Mia asks for the phone. In Pet Arena she says "spin, Pip!", and Pip does the tail spin on the skeletal rig. She tells Pip about a fire truck at school. Pip answers about the fire truck (the filter no longer blocks it), and adds "You brushed your teeth super fast this morning!"

**Sunday.** Mia's Hero Mirror Week ends. Pip "discovers her superpower": **Brave Explorer**. Her Collection plate gets a superpower badge and a new Geared look. Her parent sees the personality radar with evidence and one recommended focus for next week. Coach builds a quest pack for it with one tap.

Every part of that day already exists in the code base, or nearly. Making it real is mostly fixing [01](./01-bug-register.md) and wiring outputs to inputs.

---

## 3. Pets: born from quests, trained over time

### 3.1 Keep the canon loop, make it actually happen

The canon rules stay exactly as written in `pet-companion-gameplay.md`:

| Step | Rule |
| --- | --- |
| Hatch | First completed quest with ready art adopts a pet with its first basic skill |
| Train | Each further quest unlocks the next basic skill (three in total) |
| Special | Three more quests charge the unique special skill |
| New friend | The quest after full mastery adopts a new pet into the pack. Old pets are kept. |

**Change:** only the code, to match canon (PET-01). While the active pet is still learning, a new quest's AI art becomes that quest's **Geared look for the active pet** (the evolution pipeline already generates a Geared plate per quest), instead of a new pet. A child therefore sees their pet gear up for each kind of quest, and the pack grows only with mastered friends.

### 3.2 Skill moments

When a skill unlocks:

| Where | What happens |
| --- | --- |
| Hub, at the tap | Banner with the skill name and the command words. The plate gets the skill icon. The pet's congratulation voice line plays. |
| Arena, next open | The pet performs the new skill once, unprompted, and says "Say '...' and I'll do it again!" |
| Arena, special charging | A charge meter on the pet's stage fills one notch per quest. At full, the special plays with the biggest effect in the rig. |

Today the unlock happens during ingest in the app and shows as a toast, often hours later. The app stays the owner of pet progress. To make the moment instant, the app tells the hub in advance what the next quest will unlock: `pet_companion.next_unlock` carries the skill name, command words, and icon (see [04 §3](./04-architecture-and-contracts.md#3-wire-changes)). The rules are deterministic, so the hub can show "Pip learned Tail Spin!" at the tap. When the app ingests the outcome it applies the same unlock and sends the next `next_unlock`. If the hub's preview and the app ever disagree, the app's state wins on the next sync.

### 3.3 Pack size

The hub stores 16 pets per child. Proposed: keep 16 on the shelf, and when a 17th friend arrives, the oldest mastered pet moves to a **Hall of Heroes** list in Arena (still owned, still talkable, not on the hub shelf). The active pet is always on the shelf. Owner decision D-06.

---

## 4. Pet Arena and talking to the pet

### 4.1 Voice that works

1. **Commands first.** Every transcript is checked against the pet's skills before chat (TALK-01). Unlocked: perform. Locked: the pet says which quest teaches it. Not a command: chat.
2. **Keywords that mean something.** Stopwords removed, longest match wins (TALK-03).
3. **Speaks the child's language.** Recognition follows the app locale. All Arena text in `en` and `vi` (TALK-04).
4. **A filter that understands children.** Intent-based safety rules instead of single words, and a warm feelings path for sad or scared children (TALK-02).

### 4.2 Pet memory

The pet remembers, inside a household-private context sent with each chat turn:

| Memory | Example the pet can use |
| --- | --- |
| Today's completed quests | "You made your bed and brushed your teeth!" |
| Skills unlocked, special progress | "Two more quests and I'll show you my special move." |
| Superpowers (strengths from personality) | "You're a Brave Explorer, remember?" |
| Coach focus for this week | "This week we're practising starting strong." |
| Last three conversation topics | "How was the fire truck?" |

No weaknesses, scores, or growth areas are ever given to the pet. The pet only speaks about strengths and effort.

Memory is assembled by the app from data it already has. It is bounded (about 600 tokens), and the parent can clear it.

### 4.3 The pet's voice everywhere

The congratulation text-to-speech that the evolution pipeline already produces becomes the pet's voice. Coach's `heroLine` per quest (COACH-02) is turned into a short voice line with the same voice, so on the hub the pet speaks the line when the quest is due. Same pet, same voice, on both screens.

---

## 5. Hub: the pet's home

### 5.1 Home screen shows the pets

The household board keeps its job, showing every child's next quest at a glance, but each child's tile becomes their **active pet's plate** with the next quest's icon in a bubble. Pairing badge and firmware stamp move to a hidden diagnostics view.

```text
+--------------------------------------------------------------+
|  7:02                                                        |
|     +-----------+                      +-----------+         |
|     | Pip (fox) |  (toothbrush) now    | Shelly    |  (shoes)|
|     |  plate    |                      |  (turtle) |  7:30   |
|     +-----------+                      +-----------+         |
|     == Mia ==   * * o  Tail Spin next  == Leo ==   * o o     |
+--------------------------------------------------------------+
```

The three dots under each pet are the active pet's skill progress toward the next unlock.

### 5.2 Pets that move, without GIF support

`LV_USE_GIF` is off, and a full animation format is a large change. A living plate is possible with LVGL's existing image transforms on the one plate already downloaded:

| Motion | How | When |
| --- | --- | --- |
| Breathing | `lv_img` zoom 256 → 262 → 256 on a 2.4 s ease loop | Always, on Home and Collection |
| Bounce | Y offset with an overshoot curve | Quest due, tap received |
| Wiggle | Angle ±4° | Greeting, petting |
| Squash and stretch | Zoom on one axis via two stacked images, or a short zoom pulse | Eating |
| Sparkle | Small particle sprites from firmware | Skill unlock, special |

A later step uses the **multi-layer mode of `petSkeletalRig.ts`**: the art pipeline already describes segmenting a pet into head, torso, and limbs. If the hub receives two or three layers (head and body), it can nod and tilt the head independently. This is a spike (WP-3.4) because each extra layer costs memory.

### 5.3 Celebration

Replaces the 2.0–3.5 s static card. Starts at the NFC read with no network needed.

| Time | What happens |
| --- | --- |
| 0.0 s | Tap chime. Active pet plate drops in with a bounce. |
| 0.3 s | Treat flies to the pet. Squash-and-stretch eat. |
| 1.0 s | Geared plate swap (if this quest has art) with a flash, congratulation voice line. |
| 2.0 s | Skill banner if this quest unlocks one, with the command words. |
| 3.5–5 s | Back to Home, or to the next due quest. |

A sibling's tap during a celebration is processed at once and plays in their own pane (invariants I3 and I5 unchanged).

### 5.4 Collection: the pack, alive

Keeps its definition: exactly the Arena pack.

- **Real art** (COL-01, COL-02, COL-05). The pets on the hub are the pets in Arena.
- **Active pet in the spotlight** on open (COL-06), breathing.
- **One plate per pet**, not per species (COL-04).
- **Waking-up pedestal** while a plate downloads, then it pops in (COL-07).
- **Skill icons** on each plate. A full ring of icons for mastered pets.
- **Superpower badge** on the active pet after Mirror Week.
- **Pet parade:** tapping the band while Collection is open makes the active pet bounce and play its voice line. Tapping another plate zooms it (as today).

### 5.5 Routines

Parents think in sequences. Add `routine_id` and `step_index` to quests (additive, [04 §3](./04-architecture-and-contracts.md#3-wire-changes)). On the hub a routine shows its steps as a strip of icons above the pet. Each tap ticks one step and the pet reacts. Completion, cohort, and outbox behaviour are unchanged, because each step is a quest.

### 5.6 Small kids

- A picture-icon library (about 80 icons) replaces the single star on quick templates.
- A per-child **gentle mode** hides the countdown and replaces the "missed" toast with the pet saying "Let's try later!". The outcome sent to the app is unchanged.
- Quiet hours become a parent setting instead of hard-coded 22:00–06:00.

### 5.7 Works when the internet is down

After a restart with cached household state and no network, the hub shows Home and accepts taps for due quests, and queues outcomes. Today it ignores taps until Wi-Fi, broker, NTP, and first sync are all ready. Owner decision D-09.

---

## 6. AI Coach and personality

### 6.1 Make the measurement real

Fix COACH-01 to COACH-06 first. Without them the radar is noise and Coach plans from nothing.

### 6.2 Hero Mirror Week as the pet's adventure

Mirror Week becomes the first week of every new pet's life:

- **Framing for the child:** "Pip is new and wants to learn about you!" Each probe quest has a pet line (from the battery's probe script).
- **Spread across the week**, two probes a day, by age bracket (COACH-08).
- **Review that measures.** The checklist starts unanswered, with three large buttons per item: Yes, Partly, Not yet (COACH-03).
- **The reveal.** On day 7 the child sees their **superpower** on the hub and in Arena: the top strength as a named badge ("Brave Explorer", "Kind Helper", "Steady Builder"), with a matching Geared look generated for the active pet. The child never sees a score or a growth area.
- **The parent sees** the radar with confidence per trait, three pieces of evidence ("Started 4 of 5 quests within a minute"), and one recommended focus.

### 6.3 Coach that closes the loop

| Today | Optimised |
| --- | --- |
| Pack applied as plain quests (COACH-02) | Each Coach quest keeps its training goal and hero line, so completing it updates the profile |
| Hero line dropped | Becomes the pet's voice line on the hub at due time and in Arena |
| Gated on hub online (COACH-07) | Always available. Only "send to hub" waits for the hub. |
| Profile never decays (COACH-06) | Recent weeks count more. Parent priors shift the starting point as designed. |
| No weekly summary | **Weekly brief:** radar change, three wins, one focus, one-tap "plan next week" |
| Art unrelated to traits | The quest's art brief includes the training goal, so a courage quest gives the pet a courage look |

### 6.4 Siblings

When two or more children are in the household, Coach can propose one **cooperation quest** a week, assigned to both, using the existing shared-quest cohort. Both pets appear together in the shared Doing pane. Results go to both profiles. No comparison between siblings is ever shown.

---

## 7. Parent app

Kept: Today, Quests, Kids, More, Pet Arena, Coach, Review, Progress.

| Area | Optimisation |
| --- | --- |
| Setup | Five steps: account, find hub, add child, tap band (no UID shown), "try a quest now". Quests can be created before the hub arrives. |
| Accounts | Household belongs to an account. Second parent by invite. Data survives a lost phone. See [04 §2](./04-architecture-and-contracts.md#2-household-service). |
| Consent | One clear screen for "Let my child talk to their pet" and "Use a photo for pet art", each switchable later in More. Required by COPPA for these features, and it lets parents say yes with confidence. |
| Today | Each child's active pet, today's quests, items to review, the latest skill unlocked. |
| Review | One-swipe approve, checklist with three answers, evidence feeds personality. |
| Rewards | Parents define their own rewards. The Amazon affiliate tiers are optional and off by default (D-08). |
| Look | Light theme option. Pets shown animated with the existing rig. One toast at a time. |
| Share | "Share Pip's new look" exports the Geared plate as an image, as the evolution design already proposes (E5). |

---

## 8. What a child sees: before and after

| Moment | Today | Optimised |
| --- | --- | --- |
| Walk past the hub | Text board, or dark screen | Their pet breathing, with the next quest in a bubble |
| Quest due | Text and ring | Pet bounces and says Coach's line in its own voice |
| Tap | Static card, 2 s | Pet eats, gears up, voice line, skill banner with the command |
| Open Arena | A pet that may have changed since this morning | The same pet, performing the skill it just learned |
| Say a command | Chat reply | The skill |
| Talk about the day | Often blocked by the filter | Pet remembers today's quests and the child's superpower |
| Open Collection | Generated stand-ins | Their real pets, active one in the spotlight, skill icons |
| End of first week | Nothing | Superpower reveal and a new look |

---

## 9. How we will know it works

Measured from events the app and service already receive, aggregated per household. No third-party analytics SDK.

| Metric | Definition | Starting target |
| --- | --- | --- |
| **North star** | Quests completed by band tap per active child per week | Set from beta baseline |
| **Activation** | New households where a child hatches a pet within the first day | 80% |
| **Training loop** | Children whose active pet reaches all three basic skills within 14 days | 60% |
| **Voice play** | Children who use a voice command in Arena in week 2 | 50% |
| **Personality loop** | New households that finish Hero Mirror Week | 50% |
| **Coach use** | Plus households that apply a Coach pack in a month | 60% |
| **Week-4 retention** | Households with 3 or more active days in week 4 | 60% |
| **Plus conversion** | Households on Plus at day 45 | Set from pilot |
| **Lost taps** | Hub taps with no matching ingest after 24 hours | 0 |

Targets are hypotheses to replace with beta data. "Lost taps" is a correctness metric and should be zero after the fixes in [01](./01-bug-register.md).
