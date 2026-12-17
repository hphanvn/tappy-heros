# Page override — Pet Arena (`/pets`) + Hub Collection

Overrides `MASTER.md` for the live kid-reward surfaces.

## Product constraints

- Companion PWA parent chrome stays cream/forge (adult calm).
- Pet Arena shares **Auto Day / Night `KidTheme.h` parity** with the Hub:
  - **Day ("Sunny Meadow"):** sky `#CBEBFF` → `#FFF8EB`, meadow `#C6F0D8` / `#A7E8C3`, sunshine `#FBBF24`, high-contrast dark slate ink `#0F172A`.
  - **Night ("Cozy Starlight"):** sky `#0F172E` → `#1E294D`, warm amber `#FBBF24`, mint `#34D399`, sky `#38BDF8`.
  - Includes a kid-facing Sun/Moon manual toggle (`pet-arena-theme-toggle`) alongside initial automatic time-of-day resolution (`ThemePreference.ts`).
- Claymorphism (from MASTER) applies as **chunky soft 3D chrome** (thick borders, double shadows, soft press) — no parent-beige chrome inside the Arena.

## Full 3D on Phone → 2.5D on Hub architecture

- **Pre-Generated 3D Catalog Database (Default, Instant & `$0` AI):** 20 flagship animated glTF 2.0 `.glb` species (`Idle` + `HappyHop` keyframe animations) served from `VITE_PET3D_CATALOG_URL` (`https://cdn.kiddoji.com/pets/v1/catalog.json`) with automatic fallback to bundled `/pets/catalog/v1/catalog.json` (generated/upgraded via `scripts/pets/generate-3d-pet-catalog.mjs`). Live Cloudflare Worker Image-to-3D (`POST /v1/models3d/generations`, `Meshy v1` / `Tripo v3`) remains available on demand for non-catalog or custom pets.
- **Modular 3D Dress-Up (`Pet3dAccessories.ts`):** Kids snap claymorphic 3D hats, shades, capes, and bow ties directly onto any 3D pet at `$0` AI cost. Accessories attach inside `petContent` so tapping **Snap 2.5D** renders the customized outfit directly into the Hub plate.
- **Phone PWA (`/pets`):** Interactive Three.js 3D Toybox Diorama stage (`Pet3dWorldStage.tsx`) supporting full `.glb` models, volumetric 3D clay standee fallback when a pet has 2.5D portrait art only, and SSR/non-WebGL image fallback without clip-path ghosting or dev badges.
- **2.5D Hub Conversion (`WebGl3dToThimg1Snapshotter.ts`):** Offscreen WebGL captures the live or newly crafted 3D model (with equipped 3D accessory) at hero camera framing and transcodes it into `160×240 RGB565A8 THIMG1` (`l1.bin` / `geared.bin` + `preview.png`), updating the existing `l1_url` / `geared_url` / `l1_sha256` / `l1_bytes` fields in `HOUSEHOLD_STATE_SYNC`. Heavy `.glb` URLs (`model3dUrl`) and PWA dress-up IDs (`equippedAccessoryId`) never travel over MQTT.

## Graphic quality bar (PixelFX-inspired)

- Hard palette ramps + additive light (`PetArenaPixelCanvas.tsx`), zero raw emoji particle strings or raw emoji action-tile icons (custom claymorphic SVGs in `PetArenaIcons.tsx`).
- Ambient meadow/starlight particles on stage; pointer-positioned heart/star bursts on rub and Best Friends Fiesta confetti ribbons at 100% Happy Hearts.
- Hub: pedestal wells + gem circle particles (no ASCII `<3` / `*`).
- Respect `prefers-reduced-motion` and pause WebGL RAF loop when `document.hidden` is true.

## Play UX (Direct Touch Care loop)

- **Direct Touch Care:**
  - **Rub-to-pet:** Gently rub anywhere on the buddy for pointer-positioned PixelFX hearts, purr wiggle, throttled purr/chime SFX, and `+8` Happy Hearts.
  - **Boop-to-hop:** Quick tap bounces the buddy with giggle feedback and `+6` Happy Hearts.
  - **Follow-finger gaze & 360° orbit:** Buddy subtly tracks finger position; dragging outside the buddy orbits smoothly around the 3D toybox diorama (double-tap resets camera).
  - **Happy Hearts (`joyScore` 0–100):** Positive warmth meter triggers a **Best Friends Fiesta** sparkle-confetti celebration at 100%.
- **Secondary play & voice:** Play / My Pets gamepad tabs; custom claymorphic action tiles (Treat, Cuddle, Sing, Flip, Clap, Bow); Showtime 4-move routine; mic talk & wake word.
- Name + Level + Happy Hearts HUD only — hide technical pet IDs from kids (keep testids / `sr-only` labels).
- Pack = buddy chooser (“Pick this buddy”) with `3D` badge when a `.glb` model is ready; empty states invite a quest hatch (AI quest pets only).

## Sources

- [ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) — Three.js + claymorphism + kids product reasoning
- [pixelfx](https://github.com/patch-gg/pixelfx) — effect craft (light buffer, punch, secondary motion)
