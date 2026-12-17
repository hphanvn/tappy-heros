# Tappy Heroes — Gameplay Design (canon pointer)

| Field | Value |
| :--- | :--- |
| **Status** | **Canon pointer** — Nest Egg/Box printable loop **retired** |
| **Updated** | 2026-11-11 |
| **Audience** | Founder, product, firmware, companion PWA |
| **Brand** | Tappy Heroes (never Kiddoji / Hero-Forge in parent-facing copy) |

## Live kid reward

**SSOT:** [`pet-companion-gameplay.md`](./pet-companion-gameplay.md)

> First quest hatches a cute pet. Quests unlock pet skills. Pet Arena (PWA) is the pack / voice surface. Hub Collection shows the **exact same pack**. Career / adventure-art characters are **not** the Collection shelf.

| Surface | Role |
| :--- | :--- |
| Hero Hub | Standby active pet · Collection = Pet Arena pack · Quest Band completes |
| Companion PWA | Parent-only quests + Review · Pet Arena for companion play |
| Sync | PWA owns `pet_companion` + `pet_collection` → `HOUSEHOLD_STATE_SYNC` → hub display-only |

## Still true (household product)

These are **not** competing reward systems:

- Quest Band NFC completion + parent Review for points
- Weekend Messy Monster / combo quest (team win beat on hub)
- Closed-economy points ledger on the PWA

## Retired

| Idea | Where it lives now |
| :--- | :--- |
| Nest Egg / Treasure Box / Power hatch / 3D printables | [`archive/nest-egg-gameplay-legacy.md`](./archive/nest-egg-gameplay-legacy.md) |
| Phone Kid Mode | [`prune-kid-mode.md`](./prune-kid-mode.md) |
| Multi-creature parent picker | [`legacy-hero-assets-retirement.md`](./legacy-hero-assets-retirement.md) |

## Related canon

| Doc | Job |
| :--- | :--- |
| [`hub-kid-ux.md`](./hub-kid-ux.md) | Glass journey + Collection |
| [`app-parent-ux.md`](./app-parent-ux.md) | Parent PWA IA |
| [`quest-system-architecture.md`](./quest-system-architecture.md) | Quest lifecycle SSOT |
| [`ai-hero-evolution-architecture.md`](./ai-hero-evolution-architecture.md) | Optional Muse plate pipeline (celebration side path — **not** Collection) |
