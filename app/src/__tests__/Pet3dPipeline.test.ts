import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import worker from '../../../workers/gemini-gateway/src/index.js';
import { HttpCdnObjectStore } from '../adapters/ai/storage/HttpCdnObjectStore.js';
import {
  FakeModel3dAdapter,
  synthesizeMinimalGlbBytes,
} from '../adapters/ai/model3d/FakeModel3dAdapter.js';
import { rgbaPixelsToThimg1Plate } from '../adapters/ai/transcode/WebGl3dToThimg1Snapshotter.js';
import { THIMG1_HEADER_SIZE, validateThimg1 } from '../domain/evolution/Thimg1.js';
import { craftPet3dAndHubPlate } from '../domain/pets/Pet3dService.js';
import { createAiQuestPet } from '../domain/pets/PetCompanion.js';
import type { IObjectStore } from '../domain/ports/IObjectStore.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import type { TaskDefinition } from '../domain/entities/ChoreTask.js';
import { buildHouseholdStateSyncBody } from '../domain/services/HouseholdQuestSync.js';
import { PetArenaPage } from '../ui/components/PetArenaPage.js';
import { PetCompanionArena } from '../ui/components/PetCompanionArena.js';
import { I18nProvider } from '../i18n/I18nProvider.js';

describe('Full 3D Pet Pipeline, Gateway Proxy, 2.5D THIMG1 & Arena UI', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe('workers/gemini-gateway Image-to-3D routes', () => {
    const baseEnv = {
      GEMINI_API_KEY: 'unused-in-3d',
      GEMINI_GATEWAY_TOKEN: 'gw-3d-token',
    };

    it('rejects missing or wrong bearer token with 401 on POST /v1/models3d/generations', async () => {
      const res = await worker.fetch(
        new Request('https://gw/v1/models3d/generations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: 'data:image/png;base64,AA==' }),
        }),
        { ...baseEnv, MESHY_API_KEY: 'meshy-key' }
      );
      expect(res.status).toBe(401);
    });

    it('returns 501 model3d_not_configured when neither Meshy nor Tripo is configured', async () => {
      const res = await worker.fetch(
        new Request('https://gw/v1/models3d/generations', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer gw-3d-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ image: 'data:image/png;base64,AA==' }),
        }),
        baseEnv
      );
      expect(res.status).toBe(501);
      const body = (await res.json()) as { error?: string };
      expect(body.error).toBe('model3d_not_configured');
    });

    it('handles full Meshy v1 flow: create -> poll -> stream GLB', async () => {
      const glbBytes = synthesizeMinimalGlbBytes();
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === 'https://meshy.example/openapi/v1/image-to-3d') {
          return new Response(JSON.stringify({ result: 'meshy-task-42' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://meshy.example/openapi/v1/image-to-3d/meshy-task-42') {
          return new Response(
            JSON.stringify({
              id: 'meshy-task-42',
              status: 'SUCCEEDED',
              progress: 100,
              model_urls: { glb: 'https://assets.meshy.example/pet.glb' },
              thumbnail_url: 'https://assets.meshy.example/thumb.png',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url === 'https://assets.meshy.example/pet.glb') {
          const copy = new Uint8Array(glbBytes.byteLength);
          copy.set(glbBytes);
          return new Response(copy, {
            status: 200,
            headers: { 'Content-Type': 'model/gltf-binary' },
          });
        }
        return new Response('not found', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const env = {
        ...baseEnv,
        MODEL3D_PROVIDER: 'meshy',
        MESHY_API_KEY: 'meshy-test-secret',
        MESHY_API_BASE: 'https://meshy.example',
      };

      const createRes = await worker.fetch(
        new Request('https://gw/v1/models3d/generations', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer gw-3d-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ image: 'data:image/png;base64,iVBORw0KGgo=' }),
        }),
        env
      );
      expect(createRes.status).toBe(200);
      const created = (await createRes.json()) as {
        task_id: string;
        provider: string;
        status: string;
      };
      expect(created).toMatchObject({
        task_id: 'meshy-task-42',
        provider: 'meshy',
        status: 'pending',
      });

      const pollRes = await worker.fetch(
        new Request(
          'https://gw/v1/models3d/tasks/meshy-task-42?provider=meshy',
          {
            method: 'GET',
            headers: { Authorization: 'Bearer gw-3d-token' },
          }
        ),
        env
      );
      expect(pollRes.status).toBe(200);
      const polled = (await pollRes.json()) as {
        status: string;
        progress: number;
        glb_proxy_path: string;
      };
      expect(polled.status).toBe('succeeded');
      expect(polled.progress).toBe(100);
      expect(polled.glb_proxy_path).toBe(
        '/v1/models3d/tasks/meshy-task-42/glb?provider=meshy'
      );

      const glbRes = await worker.fetch(
        new Request(`https://gw${polled.glb_proxy_path}`, {
          method: 'GET',
          headers: { Authorization: 'Bearer gw-3d-token' },
        }),
        env
      );
      expect(glbRes.status).toBe(200);
      expect(glbRes.headers.get('Content-Type')).toBe('model/gltf-binary');
      const streamed = new Uint8Array(await glbRes.arrayBuffer());
      // Magic 'glTF'
      expect(String.fromCharCode(streamed[0]!, streamed[1]!, streamed[2]!, streamed[3]!)).toBe(
        'glTF'
      );
    });

    it('handles Tripo v3 multipart upload -> generation -> poll -> GLB stream', async () => {
      const glbBytes = synthesizeMinimalGlbBytes();
      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === 'https://tripo.example/v2/openapi/files') {
          expect(init?.method).toBe('POST');
          expect(init?.body).toBeInstanceOf(FormData);
          return new Response(
            JSON.stringify({ data: { file_token: 'tripo-file-99' } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url === 'https://tripo.example/v2/openapi/generation/image-to-model') {
          const parsed = JSON.parse(String(init?.body)) as { input?: string };
          expect(parsed.input).toBe('tripo-file-99');
          return new Response(
            JSON.stringify({ data: { task_id: 'tripo-task-77' } }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url === 'https://tripo.example/v2/openapi/task/tripo-task-77') {
          return new Response(
            JSON.stringify({
              data: {
                task_id: 'tripo-task-77',
                status: 'success',
                progress: 100,
                output: {
                  model_url: 'https://assets.tripo.example/model.glb',
                  rendered_image_url: 'https://assets.tripo.example/render.png',
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url === 'https://assets.tripo.example/model.glb') {
          const copy = new Uint8Array(glbBytes.byteLength);
          copy.set(glbBytes);
          return new Response(copy, {
            status: 200,
            headers: { 'Content-Type': 'model/gltf-binary' },
          });
        }
        return new Response('not found', { status: 404 });
      });
      vi.stubGlobal('fetch', fetchMock);

      const env = {
        ...baseEnv,
        MODEL3D_PROVIDER: 'tripo',
        TRIPO_API_KEY: 'tripo-test-secret',
        TRIPO_API_BASE: 'https://tripo.example/v2/openapi',
      };

      const createRes = await worker.fetch(
        new Request('https://gw/v1/models3d/generations', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer gw-3d-token',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            provider: 'tripo',
            image: 'data:image/png;base64,AAECAw==',
          }),
        }),
        env
      );
      expect(createRes.status).toBe(200);
      const created = (await createRes.json()) as { task_id: string; provider: string };
      expect(created.provider).toBe('tripo');
      expect(created.task_id).toBe('tripo-task-77');

      const glbRes = await worker.fetch(
        new Request(
          'https://gw/v1/models3d/tasks/tripo-task-77/glb?provider=tripo',
          {
            method: 'GET',
            headers: { Authorization: 'Bearer gw-3d-token' },
          }
        ),
        env
      );
      expect(glbRes.status).toBe(200);
      const streamed = new Uint8Array(await glbRes.arrayBuffer());
      expect(streamed.byteLength).toBe(glbBytes.byteLength);
    });
  });

  describe('HttpCdnObjectStore .glb allowance', () => {
    it('allows model.glb over 400 KB up to 12 MiB while rejecting oversized l1.bin', async () => {
      const fetchMock = vi.fn(async () =>
        new Response(
          JSON.stringify({ url: 'https://cdn.kiddoji.com/evo/hh-1/c-1/q-1/v1/model.glb' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
      vi.stubGlobal('fetch', fetchMock);

      const store = new HttpCdnObjectStore({
        uploadUrl: 'https://upload.example',
        uploadToken: 'token-1',
      });

      const bigGlb = new Uint8Array(512 * 1024);
      bigGlb[0] = 0x67;
      const uploaded = await store.putPublicAsset(
        'evo/hh-1/c-1/q-1/v1/model.glb',
        bigGlb,
        'model/gltf-binary'
      );
      expect(uploaded.url).toBe('https://cdn.kiddoji.com/evo/hh-1/c-1/q-1/v1/model.glb');

      const oversizedBin = new Uint8Array(512 * 1024);
      await expect(
        store.putPublicAsset(
          'evo/hh-1/c-1/q-1/v1/l1.bin',
          oversizedBin,
          'application/octet-stream'
        )
      ).rejects.toThrow(/CDN asset size/);
    });
  });

  describe('rgbaPixelsToThimg1Plate (2.5D THIMG1 encoder)', () => {
    it('flips WebGL bottom-up RGBA rows, validates THIMG1 CRC/dims, and hashes cleanly', async () => {
      const width = 160;
      const height = 240;
      const rgba = new Uint8Array(width * height * 4);

      // Top row in WebGL readPixels (y = 0) -> pure blue (alpha 100)
      rgba[0] = 0;
      rgba[1] = 0;
      rgba[2] = 255;
      rgba[3] = 100;

      // Bottom row in WebGL readPixels (y = 239) -> pure red (alpha 200)
      const bottomOff = (height - 1) * width * 4;
      rgba[bottomOff] = 255;
      rgba[bottomOff + 1] = 0;
      rgba[bottomOff + 2] = 0;
      rgba[bottomOff + 3] = 200;

      const plate = await rgbaPixelsToThimg1Plate(rgba, width, height, { flipY: true });
      const header = validateThimg1(plate.thimg1Bytes);
      expect(header.width).toBe(160);
      expect(header.height).toBe(240);
      expect(header.cf).toBe('RGB565A8');
      expect(plate.bytes).toBe(THIMG1_HEADER_SIZE + width * height * 3);
      expect(plate.sha256).toMatch(/^[a-f0-9]{64}$/);

      // After flipY, output pixel (0, 0) comes from bottom row (pure red 0xF800, alpha 200)
      const topRgb565 =
        plate.thimg1Bytes[THIMG1_HEADER_SIZE]! |
        (plate.thimg1Bytes[THIMG1_HEADER_SIZE + 1]! << 8);
      const topAlpha = plate.thimg1Bytes[THIMG1_HEADER_SIZE + 2]!;
      expect(topRgb565).toBe(0xf800);
      expect(topAlpha).toBe(200);

      // Output pixel (0, 239) comes from row 0 (pure blue 0x001F, alpha 100)
      const bottomOutOff = THIMG1_HEADER_SIZE + (height - 1) * width * 3;
      const botRgb565 =
        plate.thimg1Bytes[bottomOutOff]! | (plate.thimg1Bytes[bottomOutOff + 1]! << 8);
      const botAlpha = plate.thimg1Bytes[bottomOutOff + 2]!;
      expect(botRgb565).toBe(0x001f);
      expect(botAlpha).toBe(100);
    });
  });

  describe('craftPet3dAndHubPlate + MQTT sync separation', () => {
    it('uploads model.glb + 2.5D THIMG1 plates and excludes model3dUrl from HOUSEHOLD_STATE_SYNC', async () => {
      const storedKeys: Array<{ key: string; contentType: string; bytes: number }> = [];
      const memoryStore: IObjectStore = {
        storeId: 'memory-test-store',
        async putPublicAsset(key, bytes, contentType) {
          storedKeys.push({ key, contentType, bytes: bytes.byteLength });
          return { url: `https://cdn.kiddoji.com/${key}` };
        },
      };

      const pet = createAiQuestPet({
        speciesId: 'pocket_dragon',
        sourceQuestId: 'q-dragon',
        l1Url: 'https://cdn.kiddoji.com/evo/hh-1/child_1/q-dragon/v1/old-l1.bin',
        nowMs: 1000,
      });

      const fakeProvider = new FakeModel3dAdapter();
      const crafted = await craftPet3dAndHubPlate({
        pet,
        childId: 'child_1',
        householdId: 'hh-1',
        portraitDataUrl: 'data:image/png;base64,AA==',
        model3dProvider: fakeProvider,
        objectStore: memoryStore,
        pollIntervalMs: 1,
        snapshotGlb: async () => {
          const rgba = new Uint8Array(160 * 240 * 4).fill(255);
          const th = await rgbaPixelsToThimg1Plate(rgba, 160, 240);
          return {
            ...th,
            previewPngBytes: new Uint8Array([137, 80, 78, 71]),
            previewPngDataUrl: 'data:image/png;base64,iVBORw==',
          };
        },
      });

      expect(crafted.syncedToHub).toBe(true);
      expect(crafted.model3dUrl).toBe(
        'https://cdn.kiddoji.com/evo/hh-1/child_1/q-dragon/v1/model.glb'
      );
      expect(crafted.l1Url).toBe(
        'https://cdn.kiddoji.com/evo/hh-1/child_1/q-dragon/v1/l1.bin'
      );
      expect(crafted.gearedUrl).toBe(
        'https://cdn.kiddoji.com/evo/hh-1/child_1/q-dragon/v1/geared.bin'
      );
      expect(crafted.l1Sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(storedKeys.map((k) => k.key)).toEqual([
        'evo/hh-1/child_1/q-dragon/v1/model.glb',
        'evo/hh-1/child_1/q-dragon/v1/l1.bin',
        'evo/hh-1/child_1/q-dragon/v1/geared.bin',
        'evo/hh-1/child_1/q-dragon/v1/preview.png',
      ]);

      const upgradedPet = {
        ...pet,
        model3dUrl: crafted.model3dUrl,
        l1Url: crafted.l1Url,
        l1Sha256: crafted.l1Sha256,
        l1Bytes: crafted.l1Bytes,
        gearedUrl: crafted.gearedUrl,
      };

      const child = new ChildProfile({
        id: 'child_1',
        householdId: 'hh-1',
        name: 'Maya',
        localNickname: 'Maya',
        currentPoints: 50,
        activePetId: upgradedPet.id,
        petCompanion: upgradedPet,
        petCollection: [upgradedPet],
      });

      const task: TaskDefinition = {
        id: 'q-dragon',
        householdId: 'hh-1',
        category: 'HYGIENE',
        title: 'Brush Teeth',
        basePoints: 10,
        cooldownSeconds: 0,
        estimateDurationMinutes: 5,
        iconSlug: 'sparkles',
        isActive: true,
        reminderTime: '08:00',
        repeatWeekdays: [0, 1, 2, 3, 4],
        assignedChildIds: ['child_1'],
        hasVoiceNote: false,
        evolutionByChildId: {
          child_1: {
            status: 'ready',
            classId: 'WARRIOR',
            classLabel: 'Blaze',
            congratsLine: 'Go Blaze!',
            updatedAt: 1000,
            manifest: {
              schemaVersion: 1,
              status: 'ready',
              classId: 'WARRIOR',
              classLabel: 'Blaze',
              manifestVersion: 2,
              congratsLine: 'Go Blaze!',
              plate: { w: 160, h: 240, cf: 'RGB565A8' },
              assets: {
                l1: {
                  url: crafted.l1Url!,
                  sha256: crafted.l1Sha256!,
                  bytes: crafted.l1Bytes!,
                },
                geared: {
                  url: crafted.gearedUrl!,
                  sha256: crafted.l1Sha256!,
                  bytes: crafted.l1Bytes!,
                },
              },
            },
          },
        },
      };

      const syncBody = buildHouseholdStateSyncBody({
        children: [child],
        tasks: [task],
        executions: [],
        pointsForChild: () => 50,
        nowMs: 1_700_000_000_000,
      });
      const serialized = JSON.stringify(syncBody);
      expect(serialized).toContain('l1.bin');
      expect(serialized).toContain('geared.bin');
      expect(serialized).not.toContain('model.glb');
      expect(serialized).not.toContain('model3dUrl');
    });
  });

  describe('PetArenaPage & PetCompanionArena 3D + Day/Night SSR', () => {
    const basePet = createAiQuestPet({
      speciesId: 'cloud_kitty',
      sourceQuestId: 'q-kitty',
      l1Url: 'https://cdn.example/evo/cloud_kitty/q-kitty/l1.bin',
      portraitDataUrl: 'data:image/png;base64,AA==',
      nowMs: 1000,
    });

    it('renders 3D Toybox Diorama, Happy Hearts meter, Theme toggle & Make 3D action when canCraft3d is true', () => {
      const child = new ChildProfile({
        id: 'child_1',
        name: 'Maya',
        localNickname: 'Maya',
        currentPoints: 100,
        petCompanion: basePet,
        petCollection: [basePet],
      });

      const html = renderToStaticMarkup(
        React.createElement(
          I18nProvider,
          null,
          React.createElement(
            MemoryRouter,
            null,
            React.createElement(PetArenaPage, {
              childrenList: [child],
              selectedChildId: 'child_1',
              canCraft3d: true,
              onCraft3dPet: async () => {},
            })
          )
        )
      );

      expect(html).toContain('data-testid="pet-3d-stage"');
      expect(html).toContain('data-testid="pet-joy-meter"');
      expect(html).toContain('data-testid="pet-arena-theme-toggle"');
      expect(html).toContain('data-testid="pet-craft-3d-btn"');
      expect(html).toContain('data-stage-mode="3d-diorama"');
    });

    it('renders GLB 3D mode and Snap 2.5D action when model3dUrl and onSnap3dToHub are present', () => {
      const glbPet = {
        ...basePet,
        model3dUrl: 'https://cdn.kiddoji.com/evo/hh-1/c-1/q-1/v1/model.glb',
        model3dStatus: 'ready' as const,
      };
      const child = new ChildProfile({
        id: 'child_1',
        name: 'Maya',
        localNickname: 'Maya',
        currentPoints: 100,
        petCompanion: glbPet,
        petCollection: [glbPet],
      });

      const html = renderToStaticMarkup(
        React.createElement(
          I18nProvider,
          null,
          React.createElement(
            MemoryRouter,
            null,
            React.createElement(PetArenaPage, {
              childrenList: [child],
              selectedChildId: 'child_1',
              onSnap3dToHub: async () => {},
            })
          )
        )
      );

      expect(html).toContain('data-stage-mode="3d-glb"');
      expect(html).toContain('data-testid="pet-snap-hub-btn"');
    });

    it('renders PetCompanionArena cleanly in both Day and Night KidTheme modes', () => {
      const child = new ChildProfile({
        id: 'child_1',
        name: 'Maya',
        localNickname: 'Maya',
        currentPoints: 100,
        petCompanion: basePet,
        petCollection: [basePet],
      });

      const dayHtml = renderToStaticMarkup(
        React.createElement(
          I18nProvider,
          null,
          React.createElement(PetCompanionArena, {
            childrenList: [child],
            selectedChildId: 'child_1',
            themeMode: 'day',
          })
        )
      );
      const nightHtml = renderToStaticMarkup(
        React.createElement(
          I18nProvider,
          null,
          React.createElement(PetCompanionArena, {
            childrenList: [child],
            selectedChildId: 'child_1',
            themeMode: 'night',
          })
        )
      );

      expect(dayHtml).toContain('data-theme-mode="day"');
      expect(nightHtml).toContain('data-theme-mode="night"');
    });
  });
});
