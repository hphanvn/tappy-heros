# Prune phone Kid Mode — parent-only companion

| Field | Value |
| :--- | :--- |
| **Status** | Done |
| **Updated** | 2026-11-11 |
| **Decision** | Companion PWA is **parent-only**. Kid play = Hero Hub + Quest Band (+ Pet Arena pack view on phone is parent-hosted, not a Kid Mode complete path). |

## Why

Canon gameplay ([`pet-companion-gameplay.md`](./pet-companion-gameplay.md) · [`game-play-design.md`](./game-play-design.md)) assigns kid fantasy to the hub Collection / Band. An in-app Kid Mode was a second kid home plus a third completion path (NFC + Kid tap + parent), with parental-gate / picker / e2e cost.

## Removed

- `KidQuestScreen`, `KidPlayerPickerModal`, `QuestCard`, `PressHoldLock`
- `isKidMode` / tap-complete / picker wiring in `App.tsx`
- Kid button from `AppLayout`
- `canvas-confetti` dependency (Kid Mode celebration only)

## Kept

- Hub NFC → Review pending (authoritative kid complete)
- Parent Review Approve / Undo / reconcile
- Day-stable idempotency keys for NFC duplicates
- Parental gate for destructive / sensitive parent actions

## Do not reintroduce

Without an explicit product decision, do not add a phone Kid Mode or “Tap to complete” child surface. If a no-hardware demo is needed later, prefer a **parent-gated simulator**, not a parallel kid product.
