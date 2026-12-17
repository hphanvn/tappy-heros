# Docs index — Tappy Heroes / Hero-Forge

Start with [`ARCHITECTURE.md`](./ARCHITECTURE.md) for the end-to-end system overview. Canon specs follow below; historical/audit docs stay linked for context.

## Canon (ship against these)

| Doc | Job |
| :--- | :--- |
| [`tech-design/pet-companion-gameplay.md`](./tech-design/pet-companion-gameplay.md) | **Live kid reward** — pet hatch, Arena, Hub Collection sync |
| [`tech-design/game-play-design.md`](./tech-design/game-play-design.md) | Thin pointer to pet companion + retired Nest note |
| [`tech-design/quest-system-architecture.md`](./tech-design/quest-system-architecture.md) | Quest lifecycle SSOT (PWA ↔ hub) |
| [`tech-design/sync_desired_reported_architecture.md`](./tech-design/sync_desired_reported_architecture.md) | Desired/reported MQTT SSOT |
| [`tech-design/hub-kid-ux.md`](./tech-design/hub-kid-ux.md) | Hub glass kid journey |
| [`tech-design/app-parent-ux.md`](./tech-design/app-parent-ux.md) | Companion PWA parent IA |
| [`tech-design/multi-kid-household-architecture.md`](./tech-design/multi-kid-household-architecture.md) | Multi-kid / I2 art gate |
| [`tech-design/dual-quest-workflow.md`](./tech-design/dual-quest-workflow.md) | Shared quest_id cohort |
| [`tech-design/hub-pairing-workflow.md`](./tech-design/hub-pairing-workflow.md) | Pair / claim / wipe |
| [`tech-design/mqtt_protocol_vnext.md`](./tech-design/mqtt_protocol_vnext.md) | HFMP envelope design |
| [`AGENTS.md`](../AGENTS.md) · [`.agents/harness/`](../.agents/harness/) | Agent verify-before-done |

## Side paths (not Collection)

| Doc | Job |
| :--- | :--- |
| [`tech-design/ai-hero-evolution-architecture.md`](./tech-design/ai-hero-evolution-architecture.md) | Muse / adventure-art plate pipeline (optional celebration; **must not** populate Hub Collection) |
| [`tech-design/ai-hero-coach-architecture.md`](./tech-design/ai-hero-coach-architecture.md) | AI coach probes |
| [`tech-design/ai-provider-integration-guide.md`](./tech-design/ai-provider-integration-guide.md) | Provider wiring |

## Retired / archive

| Doc | Notes |
| :--- | :--- |
| [`tech-design/archive/nest-egg-gameplay-legacy.md`](./tech-design/archive/nest-egg-gameplay-legacy.md) | Nest Egg/Box + Power hatch — **do not implement** |
| [`tech-design/legacy-hero-assets-retirement.md`](./tech-design/legacy-hero-assets-retirement.md) | Creature picker + capsules removed from tree |
| [`tech-design/prune-kid-mode.md`](./tech-design/prune-kid-mode.md) | Phone Kid Mode removed — parent-only PWA |
| [`media/archive/`](../media/archive/) | Retired VFX / capsule art |

## Historical audits (keep; not gameplay SSOT)

`product-risk-audit.md` · `mqtt_traffic_scale_audit.md` · `transport-session-audit.md` · `code_walkthrough_reference.md`

## Proposals (not canon)

| Doc | Job |
| :--- | :--- |
| [`redesign/README.md`](./redesign/README.md) | Bug register and optimised design for Pet Arena, Hub Collection, pet talk, AI Coach, personality, hub, and app: work packages and decisions awaiting owner approval |

## App / security

| Area | Entry |
| :--- | :--- |
| System Architecture | [`ARCHITECTURE.md`](./ARCHITECTURE.md) |
| App design | [`app-design/frontend_design_architecture.md`](./app-design/frontend_design_architecture.md) · [`app-design/system-architecture.md`](./app-design/system-architecture.md) |
| Security | [`security/secure_boot_and_flash_encryption.md`](./security/secure_boot_and_flash_encryption.md) |
| Agent memory | [`agent-experience/INDEX.md`](./agent-experience/INDEX.md) |
