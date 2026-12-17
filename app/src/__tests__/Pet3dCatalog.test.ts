import React from 'react';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { inspectGlb } from '../../../scripts/pets/glbBuilder.mjs';
import { FLAGSHIP_PET_SPECS } from '../../../scripts/pets/generate-3d-pet-catalog.mjs';
import uploadWorker from '../../../scripts/cdn/voice-upload-worker.js';
import {
  getCatalogManifestUrls,
  loadPet3dCatalog,
  resetPet3dCatalogCache,
  resolveCatalogEntryForSpecies,
} from '../domain/pets/Pet3dCatalog.js';
import { PET_3D_ACCESSORIES } from '../domain/pets/Pet3dAccessories.js';
import { craftPet3dAndHubPlate } from '../domain/pets/Pet3dService.js';
import {
  createAiQuestPet,
  deduplicatePetCollection,
} from '../domain/pets/PetCompanion.js';
import type { IModel3dGenProvider } from '../domain/ports/IModel3dGenProvider.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import type { TaskDefinition } from '../domain/entities/ChoreTask.js';
import { buildHouseholdStateSyncBody } from '../domain/services/HouseholdQuestSync.js';
import { PetCompanionArena } from '../ui/components/PetCompanionArena.js';
import { I18nProvider } from '../i18n/I18nProvider.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..', '..');

describe('Pre-Generated 3D Pet Catalog Database, R2 Worker & 3D Dress-Up', () => {
  it('ships valid, animated <100KB .glb assets + matching SHA-256 catalog.json for all 20 flagship species', async () => {
    const catalogDir = path.join(APP_ROOT, 'public', 'pets', 'catalog', 'v1');
    const catalogRaw = await fs.readFile(path.join(catalogDir, 'catalog.json'), 'utf8');
    const manifest = JSON.parse(catalogRaw) as {
      schemaVersion: number;
      entries: Record<
        string,
        {
          speciesId: string;
          model3dUrl: string;
          model3dBytes: number;
          model3dSha256: string;
          animations: string[];
        }
      >;
    };

    expect(manifest.schemaVersion).toBe(1);
    expect(Object.keys(manifest.entries).length).toBeGreaterThanOrEqual(20);

    for (const spec of FLAGSHIP_PET_SPECS) {
      const entry = manifest.entries[spec.speciesId];
      expect(entry, `missing catalog entry for ${spec.speciesId}`).toBeDefined();
      expect(entry.model3dUrl).toBe(`/pets/catalog/v1/${spec.speciesId}/model.glb`);

      const glbPath = path.join(catalogDir, spec.speciesId, 'model.glb');
      const glbBytes = new Uint8Array(await fs.readFile(glbPath));
      expect(glbBytes.byteLength).toBe(entry.model3dBytes);
      expect(glbBytes.byteLength).toBeLessThan(100 * 1024);

      const sha = crypto.createHash('sha256').update(glbBytes).digest('hex');
      expect(sha).toBe(entry.model3dSha256);

      const info = inspectGlb(glbBytes);
      expect(info.version).toBe(2);
      expect(info.meshCount).toBeGreaterThanOrEqual(18);
      expect(info.animationNames).toContain('Idle');
      expect(info.animationNames).toContain('HappyHop');
    }
  });

  it('prefers remote R2 catalog URL when configured and falls back cleanly to local catalog on 404', async () => {
    resetPet3dCatalogCache();
    expect(
      getCatalogManifestUrls({ VITE_PET3D_CATALOG_URL: 'https://cdn.kiddoji.com/pets/v1/catalog.json' })
    ).toEqual([
      'https://cdn.kiddoji.com/pets/v1/catalog.json',
      '/pets/catalog/v1/catalog.json',
    ]);

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('https://cdn.kiddoji.com/')) {
        return new Response('not found', { status: 404 });
      }
      return new Response(
        JSON.stringify({
          schemaVersion: 1,
          entries: {
            cyber_pup: {
              speciesId: 'cyber_pup',
              model3dUrl: 'cyber_pup/model.glb',
            },
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const manifest = await loadPet3dCatalog({
      fetchImpl: fetchMock as unknown as typeof fetch,
      manifestUrls: [
        'https://cdn.kiddoji.com/pets/v1/catalog.json',
        '/pets/catalog/v1/catalog.json',
      ],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const pup = resolveCatalogEntryForSpecies(manifest, 'cyber_pup');
    expect(pup?.model3dUrl).toBe('/pets/catalog/v1/cyber_pup/model.glb');
  });

  it('short-circuits craftPet3dAndHubPlate to pre-generated catalog entry at $0 AI calls', async () => {
    const startSpy = vi.fn(async () => {
      throw new Error('should not call live AI');
    });
    const fakeProvider: IModel3dGenProvider = {
      providerId: 'mock',
      async ping() {
        return { ok: true };
      },
      startImageTo3d: startSpy,
      async pollTask() {
        throw new Error('should not poll');
      },
      async downloadGlb() {
        throw new Error('should not download');
      },
    };

    const pet = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: 'q-1',
      l1Url: 'https://cdn.kiddoji.com/evo/hh/c/q-1/v1/l1.bin',
      nowMs: 1000,
    });

    const res = await craftPet3dAndHubPlate({
      pet,
      childId: 'c1',
      householdId: 'hh-1',
      portraitDataUrl: 'data:image/png;base64,AA==',
      model3dProvider: fakeProvider,
      preGeneratedEntry: {
        speciesId: 'cyber_pup',
        model3dUrl: 'https://cdn.kiddoji.com/pets/v1/cyber_pup/model.glb',
        l1Url: 'https://cdn.kiddoji.com/pets/v1/cyber_pup/l1.bin',
      },
    });

    expect(startSpy).not.toHaveBeenCalled();
    expect(res.model3dUrl).toBe('https://cdn.kiddoji.com/pets/v1/cyber_pup/model.glb');
    expect(res.taskId).toBe('catalog_cyber_pup');
    expect(res.syncedToHub).toBe(true);
  });

  it('supports PUT /pets/v1/catalog.json and PUT /pets/v1/:speciesId/:file in CDN upload worker', async () => {
    const stored = new Map<string, { body: ArrayBuffer; contentType: string }>();
    const env = {
      UPLOAD_TOKEN: 'upload-secret',
      CDN_PUBLIC_BASE: 'https://cdn.kiddoji.com',
      VOICE_BUCKET: {
        async put(key: string, buf: ArrayBuffer, opts?: { httpMetadata?: { contentType?: string } }) {
          stored.set(key, {
            body: buf,
            contentType: opts?.httpMetadata?.contentType || 'application/octet-stream',
          });
        },
      },
    };

    const unauth = await uploadWorker.fetch(
      new Request('https://upload.example/pets/v1/catalog.json', {
        method: 'PUT',
        body: '{}',
      }),
      env
    );
    expect(unauth.status).toBe(401);

    const badFile = await uploadWorker.fetch(
      new Request('https://upload.example/pets/v1/cyber_pup/evil.exe', {
        method: 'PUT',
        headers: { Authorization: 'Bearer upload-secret' },
        body: 'nope',
      }),
      env
    );
    expect(badFile.status).toBe(400);

    const glbPut = await uploadWorker.fetch(
      new Request('https://upload.example/pets/v1/cyber_pup/model.glb', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer upload-secret',
          'Content-Type': 'model/gltf-binary',
        },
        body: new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]),
      }),
      env
    );
    expect(glbPut.status).toBe(200);
    const glbJson = (await glbPut.json()) as { url: string; key: string };
    expect(glbJson.url).toBe('https://cdn.kiddoji.com/pets/v1/cyber_pup/model.glb');
    expect(stored.get('pets/v1/cyber_pup/model.glb')?.contentType).toBe('model/gltf-binary');

    const manifestPut = await uploadWorker.fetch(
      new Request('https://upload.example/pets/v1/catalog.json', {
        method: 'PUT',
        headers: { Authorization: 'Bearer upload-secret' },
        body: JSON.stringify({ schemaVersion: 1, entries: {} }),
      }),
      env
    );
    expect(manifestPut.status).toBe(200);
    expect(stored.get('pets/v1/catalog.json')?.contentType).toBe('application/json');
  });

  it('preserves equippedAccessoryId across deduplication and omits it from MQTT sync wire', () => {
    const p1 = {
      ...createAiQuestPet({
        speciesId: 'pocket_dragon',
        sourceQuestId: 'q-dragon',
        l1Url: 'https://cdn.kiddoji.com/evo/hh-1/c-1/q-dragon/v1/l1.bin',
        nowMs: 1000,
      }),
      equippedAccessoryId: 'royal_crown' as const,
    };
    const p2 = createAiQuestPet({
      speciesId: 'pocket_dragon',
      sourceQuestId: 'q-dragon',
      l1Url: 'https://cdn.kiddoji.com/evo/hh-1/c-1/q-dragon/v1/l1.bin',
      nowMs: 2000,
    });
    const deduped = deduplicatePetCollection([p1, p2]);
    expect(deduped).toHaveLength(1);
    expect(deduped[0]?.equippedAccessoryId).toBe('royal_crown');

    const child = new ChildProfile({
      id: 'c-1',
      householdId: 'hh-1',
      name: 'Leo',
      localNickname: 'Leo',
      currentPoints: 20,
      activePetId: p1.id,
      petCompanion: p1,
      petCollection: [p1],
    });
    const task: TaskDefinition = {
      id: 'q-dragon',
      householdId: 'hh-1',
      category: 'HYGIENE',
      title: 'Brush',
      basePoints: 10,
      cooldownSeconds: 0,
      estimateDurationMinutes: 5,
      iconSlug: 'sparkles',
      isActive: true,
      reminderTime: '08:00',
      repeatWeekdays: [0, 1, 2],
      assignedChildIds: ['c-1'],
      hasVoiceNote: false,
    };
    const wire = JSON.stringify(
      buildHouseholdStateSyncBody({
        children: [child],
        tasks: [task],
        executions: [],
        pointsForChild: () => 20,
        nowMs: 1_700_000_000_000,
      })
    );
    expect(wire).not.toContain('equippedAccessoryId');
    expect(wire).not.toContain('royal_crown');
  });

  it('renders 3D Dress-Up accessory bar in both Day and Night KidTheme SSR modes', () => {
    const pet = {
      ...createAiQuestPet({
        speciesId: 'cloud_kitty',
        sourceQuestId: 'q-kitty',
        l1Url: 'https://cdn.kiddoji.com/evo/hh-1/c-1/q-kitty/v1/l1.bin',
        portraitDataUrl: 'data:image/png;base64,AA==',
        nowMs: 1000,
      }),
      equippedAccessoryId: 'wizard_hat' as const,
    };
    const child = new ChildProfile({
      id: 'c-1',
      name: 'Maya',
      localNickname: 'Maya',
      currentPoints: 50,
      petCompanion: pet,
      petCollection: [pet],
    });

    for (const mode of ['day', 'night'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(
          I18nProvider,
          null,
          React.createElement(PetCompanionArena, {
            childrenList: [child],
            selectedChildId: 'c-1',
            themeMode: mode,
          })
        )
      );
      expect(html).toContain('data-testid="pet-accessory-bar"');
      for (const acc of PET_3D_ACCESSORIES) {
        expect(html).toContain(`data-testid="pet-accessory-btn-${acc.id}"`);
      }
      expect(html).toContain('data-testid="pet-accessory-btn-wizard_hat" aria-pressed="true"');
    }
  });
});
