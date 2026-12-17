# Offline 3D Pet Database Builder

Generates and maintains the pre-built 3D `.glb` pet catalog so phones load animated 3D companions instantly at `$0` runtime AI cost.

## 1. Starter Animated Claymorphic Catalog ($0, instant)

Populates `app/public/pets/catalog/v1/` with animated `.glb` models (`Idle`, `HappyHop`) and `catalog.json` for the 20 flagship species:

```bash
node scripts/pets/generate-3d-pet-catalog.mjs --mode=starter
```

## 2. Upgrade Individual Species via Blender `.glb` Exports

Drop `<speciesId>.glb` files (e.g., `pocket_dragon.glb`, `cyber_pup.glb`) into a folder and merge them into `catalog.json`:

```bash
node scripts/pets/generate-3d-pet-catalog.mjs --import-glb=./custom-glbs --species=pocket_dragon,cyber_pup
```

## 3. Upgrade Individual Species via Offline AI (Gemini 2D → Meshy/Tripo 3D)

```bash
GATEWAY_BASE_URL="https://gemini-gateway.your.workers.dev/v1" \
GATEWAY_TOKEN="<token>" \
node scripts/pets/generate-3d-pet-catalog.mjs --mode=ai --species=pocket_dragon
```

## 4. Publish to Cloudflare R2 (`https://cdn.kiddoji.com/pets/v1/`)

Requires `scripts/cdn/voice-upload-worker.js` deployed with `PUT /pets/v1/*`:

```bash
UPLOAD_URL="https://upload.kiddoji.com" \
UPLOAD_TOKEN="<token>" \
CDN_PUBLIC_BASE="https://cdn.kiddoji.com" \
node scripts/pets/generate-3d-pet-catalog.mjs --mode=starter --upload
```

Then set `VITE_PET3D_CATALOG_URL=https://cdn.kiddoji.com/pets/v1/catalog.json` in `app/.env` (optional — PWA automatically falls back to `/pets/catalog/v1/catalog.json`).
