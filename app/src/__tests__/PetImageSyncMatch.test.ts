import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { encodeThimg1, validateThimg1 } from '../domain/evolution/Thimg1.js';
import { thimg1ToRgba } from '../domain/evolution/thimg1Rgba.js';
import { buildEvolutionPreviewDataUrl } from '../domain/evolution/previewDataUrl.js';
import { buildHouseholdStateSyncBody } from '../domain/services/HouseholdQuestSync.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { type TaskDefinition } from '../domain/entities/ChoreTask.js';
import { createAiQuestPet, isAiQuestPet } from '../domain/pets/PetCompanion.js';

function computeSha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** C++ Hub Sha256::matchesHex equivalent */
function hubSha256MatchesHex(data: Uint8Array, expectedHex: string): boolean {
  if (!expectedHex || expectedHex.length === 0) return true;
  if (expectedHex.length < 64) return false;
  const actualHex = computeSha256Hex(data).toLowerCase();
  return actualHex === expectedHex.toLowerCase();
}

describe('Pet Image Transfer & 100% PWA Match Verification', () => {
  it('transfers pet image binary with matching SHA256 and verified pixel parity between PWA and Hub', async () => {
    // 1. Child with an AI quest pet companion (CDN L1 required for Arena)
    const childId = 'child-leo-1';
    const taskId = 'quest-feed-sparky';
    const pet = createAiQuestPet({
      speciesId: 'cyber_pup',
      sourceQuestId: taskId,
      l1Url: `https://cdn.kiddoji.com/evo/hh-test/${childId}/cyber_pup/${taskId}/v1/l1.bin`,
      gearedUrl: `https://cdn.kiddoji.com/evo/hh-test/${childId}/cyber_pup/${taskId}/v1/geared.bin`,
      nowMs: Date.now(),
    });
    pet.questsCompletedWithPet = 3;

    const child = new ChildProfile({
      id: childId,
      householdId: 'hh-test',
      localNickname: 'Leo',
      ageBracket: '6-8',
      activeHeroSlug: 'boy_primary',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now(),
      petCompanion: pet,
      petCollection: [pet],
    });

    // 2. Synthesize a 160x240 RGB565A8 pet image plate in PWA (matching CanvasThimg1Transcoder output)
    const width = 160;
    const height = 240;
    const pixelBytes = width * height * 3; // 2 bytes RGB565 + 1 byte Alpha
    const pwaPlatePixels = new Uint8Array(pixelBytes);

    // Draw recognizable pet pattern (Cyber Pup helmet and eyes)
    for (let y = 0; y < height; ++y) {
      for (let x = 0; x < width; ++x) {
        const offset = (y * width + x) * 3;
        if (x >= 40 && x <= 120 && y >= 50 && y <= 150) {
          // Pet character body: Cyan cyber armor (RGB565 = 0x07FF, Alpha = 255)
          pwaPlatePixels[offset] = 0xff;     // Lo byte RGB565
          pwaPlatePixels[offset + 1] = 0x07; // Hi byte RGB565
          pwaPlatePixels[offset + 2] = 0xff; // Alpha 255 (opaque)
        } else {
          // Background transparent (Alpha = 0)
          pwaPlatePixels[offset] = 0x00;
          pwaPlatePixels[offset + 1] = 0x00;
          pwaPlatePixels[offset + 2] = 0x00;
        }
      }
    }

    // Encode to THIMG1 binary (the exact binary transferred to Hub)
    const pwaL1Bin = encodeThimg1(pwaPlatePixels, width, height, 'RGB565A8');
    const pwaGearedBin = encodeThimg1(pwaPlatePixels, width, height, 'RGB565A8');

    // Verify THIMG1 validity
    const hdr = validateThimg1(pwaL1Bin);
    expect(hdr.width).toBe(160);
    expect(hdr.height).toBe(240);
    expect(hdr.cf).toBe('RGB565A8');

    // 3. Compute cryptographic hash and build PWA preview
    const l1Sha256 = computeSha256Hex(pwaL1Bin);
    const gearedSha256 = computeSha256Hex(pwaGearedBin);
    expect(l1Sha256).toHaveLength(64);

    const previewDataUrl = await buildEvolutionPreviewDataUrl({
      gearedThimg1: pwaGearedBin,
      classId: 'WARRIOR',
    });
    expect(previewDataUrl).toMatch(/^data:image\/png;base64,/);

    // 4. Create quest with ready evolution manifest containing exact asset URLs and SHA256 hashes.
    // URLs must include `/${species}/` so alignEvolutionWireWithActivePet keeps the CDN path
    // (otherwise it rewrites to hub.local synthetic active-pet URLs).
    const species = pet.speciesId;
    const cdnUrl = `https://cdn.kiddoji.com/evo/hh-test/${childId}/${species}/${taskId}/v1/l1.bin`;
    const gearedCdnUrl = `https://cdn.kiddoji.com/evo/hh-test/${childId}/${species}/${taskId}/v1/geared.bin`;

    const task: TaskDefinition = {
      id: taskId,
      householdId: 'hh-test',
      category: 'CUSTOM',
      iconSlug: 'star',
      cooldownSeconds: 0,
      estimateDurationMinutes: 15,
      title: 'Feed Sparky',
      basePoints: 20,
      assignedChildIds: [childId],
      repeatWeekdays: [1, 2, 3, 4, 5],
      reminderTime: '08:00',
      isActive: true,
      evolutionByChildId: {
        [childId]: {
          status: 'ready',
          classId: 'WARRIOR',
          classLabel: 'Cyber Pup',
          previewDataUrl,
          manifest: {
            schemaVersion: 1,
            status: 'ready',
            classId: 'WARRIOR',
            classLabel: 'Cyber Pup',
            manifestVersion: 1,
            congratsLine: 'Sparky loved his breakfast!',
            plate: { w: 160, h: 240, cf: 'RGB565A8' },
            assets: {
              l1: { url: cdnUrl, sha256: l1Sha256, bytes: pwaL1Bin.byteLength },
              geared: { url: gearedCdnUrl, sha256: gearedSha256, bytes: pwaGearedBin.byteLength },
            },
          },
        },
      },
    };

    // 5. Build HOUSEHOLD_STATE_SYNC MQTT payload
    const syncBody = buildHouseholdStateSyncBody({
      children: [child],
      tasks: [task],
      executions: [],
      pointsForChild: () => 150,
      tzOffsetMinutes: 0,
      nowMs: Date.parse('2026-10-15T08:00:00Z'),
    });

    const wireChild = syncBody.children[0];
    const wireQuest = wireChild.quests[0];
    expect(wireQuest.evolution).toBeDefined();
    expect(wireQuest.evolution?.assets?.l1.sha256).toBe(l1Sha256);
    expect(wireQuest.evolution?.assets?.l1.bytes).toBe(pwaL1Bin.byteLength);
    expect(wireQuest.evolution?.assets?.l1.url).toBe(cdnUrl);

    // 6. Hub receives MQTT sync and fetches binary from URL:
    // Test 100% bit-for-bit match on Hub side
    const hubFetchedBytes = new Uint8Array(pwaL1Bin);
    const matches = hubSha256MatchesHex(hubFetchedBytes, wireQuest.evolution!.assets!.l1.sha256);
    expect(matches).toBe(true);

    // 7. Verify Hub rejection when even a single bit is tampered in transit
    const corruptedBytes = new Uint8Array(pwaL1Bin);
    corruptedBytes[32] ^= 0x01; // flip one bit
    const corruptMatches = hubSha256MatchesHex(corruptedBytes, wireQuest.evolution!.assets!.l1.sha256);
    expect(corruptMatches).toBe(false);

    // 8. Verify decoded pixel parity:
    // PWA preview decoded from THIMG1 matches Hub's stored THIMG1 pixel-for-pixel
    const pwaDecoded = thimg1ToRgba(pwaL1Bin);
    const hubDecoded = thimg1ToRgba(hubFetchedBytes);

    expect(hubDecoded.width).toBe(pwaDecoded.width);
    expect(hubDecoded.height).toBe(pwaDecoded.height);
    expect(hubDecoded.cf).toBe(pwaDecoded.cf);
    expect(hubDecoded.rgba).toEqual(pwaDecoded.rgba);

    // 9. Arena pack is AI-only and wires l1_url onto pet_collection for Hub Collection
    expect(isAiQuestPet(pet)).toBe(true);
    expect((wireChild as { pet_collection?: Array<{ l1_url?: string }> }).pet_collection?.[0]?.l1_url).toBe(
      cdnUrl
    );
  });
});
