import { describe, it, expect, beforeEach } from 'vitest';
import { QuestBand } from '../domain/entities/QuestBand.js';
import { ChildProfile } from '../domain/entities/ChildProfile.js';
import { QuestBandManager } from '../domain/services/QuestBandManager.js';

describe('QuestBand Domain Entity & Tap-to-Assign Model', () => {
  const householdId = 'hh-7788';
  let childLeo: ChildProfile;
  let childMaya: ChildProfile;

  beforeEach(() => {
    childLeo = new ChildProfile({
      id: 'child-leo-uuid',
      householdId,
      localNickname: 'Leo',
      ageBracket: 'PRIMARY_6_8',
      activeHeroSlug: 'dragon',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now()
    });

    childMaya = new ChildProfile({
      id: 'child-maya-uuid',
      householdId,
      localNickname: 'Maya',
      ageBracket: 'EARLY_3_5',
      activeHeroSlug: 'phoenix',
      activeCostumeId: 0,
      currentCycleIndex: 1,
      createdAt: Date.now()
    });
  });

  describe('QuestBand Entity', () => {
    it('normalizes UIDs with colons, dashes, and lowercase hex', () => {
      const band = new QuestBand({
        uid: '04:a1:b2:c3:d4:e5:f6',
        householdId,
        childId: null,
        serialCode: 'KF-1234',
        color: 'dragon_crimson',
        isActive: true,
        assignedAt: null,
        createdAt: Date.now()
      });

      expect(band.uid).toBe('04A1B2C3D4E5F6');
      expect(band.serialCode).toBe('KF-1234');
      expect(band.isAssigned).toBe(false);
    });

    it('accepts a real-world 4-byte (8-hex) NFC UID', () => {
      const band = new QuestBand({
        uid: '50ca845c',
        householdId,
        childId: null,
        serialCode: 'KF-5678',
        color: 'dragon_crimson',
        isActive: true,
        assignedAt: null,
        createdAt: Date.now()
      });

      expect(band.uid).toBe('50CA845C');
      expect(band.isAssigned).toBe(false);
    });

    it('rejects invalid UIDs that are not 4-byte or 7-byte hex', () => {
      expect(() => new QuestBand({
        uid: '04A1B2', // Too short (3 bytes)
        householdId,
        childId: null,
        serialCode: 'KF-1',
        color: 'blue',
        isActive: true,
        assignedAt: null,
        createdAt: Date.now()
      })).toThrow(/Invalid NFC UID format/);

      expect(() => new QuestBand({
        uid: '04A1B2C3D4E5ZZ', // Invalid non-hex characters
        householdId,
        childId: null,
        serialCode: 'KF-2',
        color: 'blue',
        isActive: true,
        assignedAt: null,
        createdAt: Date.now()
      })).toThrow(/Invalid NFC UID format/);
    });

    it('assigns to a child, unassigns, and reassigns cleanly', () => {
      const band = new QuestBand({
        uid: '04A1B2C3D4E5F6',
        householdId,
        childId: null,
        serialCode: 'KF-8899',
        color: 'emerald_forest',
        isActive: true,
        assignedAt: null,
        createdAt: Date.now()
      });

      band.assignToChild(childLeo.id);
      expect(band.isAssigned).toBe(true);
      expect(band.childId).toBe(childLeo.id);
      expect(band.assignedAt).toBeGreaterThan(0);

      // Reassign to Maya ("Oops, wrong kid")
      band.reassign(childMaya.id);
      expect(band.childId).toBe(childMaya.id);

      // Unassign
      band.unassign();
      expect(band.isAssigned).toBe(false);
      expect(band.childId).toBeNull();
      expect(band.assignedAt).toBeNull();
    });
  });

  describe('QuestBandManager Application Service', () => {
    it('executes the complete Tap-to-Assign onboarding flow', () => {
      const manager = new QuestBandManager();

      // Parent taps Leo's new red band
      const band1 = manager.tapToAssign('04:11:22:33:44:55:66', childLeo, 'dragon_crimson');
      expect(band1.uid).toBe('04112233445566');
      expect(band1.childId).toBe(childLeo.id);
      expect(band1.color).toBe('dragon_crimson');

      // Parent taps Maya's new green band
      const band2 = manager.tapToAssign('04:AA:BB:CC:DD:EE:FF', childMaya, 'emerald_forest');
      expect(band2.uid).toBe('04AABBCCDDEEFF');
      expect(band2.childId).toBe(childMaya.id);

      expect(manager.getAllBands()).toHaveLength(2);
      expect(manager.getBandsForChild(childLeo.id)).toHaveLength(1);
      expect(manager.getBandsForChild(childMaya.id)).toHaveLength(1);
    });

    it('handles "Oops, Wrong Kid" instant reassignment', () => {
      const manager = new QuestBandManager();
      manager.tapToAssign('04:11:22:33:44:55:66', childLeo, 'dragon_crimson');

      // Reassign to Maya with single action
      const reassigned = manager.reassignBand('04112233445566', childMaya);
      expect(reassigned.childId).toBe(childMaya.id);

      // Check child listings updated
      expect(manager.getBandsForChild(childLeo.id)).toHaveLength(0);
      expect(manager.getBandsForChild(childMaya.id)).toHaveLength(1);
    });

    it('supports manual serial code fallback assignment', () => {
      const preProvisionedBand = new QuestBand({
        uid: '04998877665544',
        householdId,
        childId: null,
        serialCode: 'BAND-77',
        color: 'phoenix_gold',
        isActive: true,
        assignedAt: null,
        createdAt: Date.now()
      });

      const manager = new QuestBandManager([preProvisionedBand]);

      // Parent on desktop types "BAND-77"
      const assigned = manager.assignBySerialCode('band-77', childLeo);
      expect(assigned.childId).toBe(childLeo.id);
      expect(assigned.uid).toBe('04998877665544');

      expect(() => manager.assignBySerialCode('NONEXISTENT', childLeo)).toThrow(
        /BAND_NOT_FOUND/
      );
    });

    it('removes bands for a deleted child from the registry', () => {
      const manager = new QuestBandManager();
      manager.tapToAssign('04:11:22:33:44:55:66', childLeo, 'dragon_crimson');
      manager.tapToAssign('04:AA:BB:CC:DD:EE:FF', childMaya, 'emerald_forest');

      const removed = manager.removeBandsForChild(childLeo.id);
      expect(removed).toEqual(['04112233445566']);
      expect(manager.getAllBands()).toHaveLength(1);
      expect(manager.getBand('04112233445566')).toBeUndefined();
      expect(manager.getBandsForChild(childMaya.id)).toHaveLength(1);
    });

    it('hydrates bands from persistence without inventing assignments', () => {
      const stored = new QuestBand({
        uid: '04112233445566',
        householdId,
        childId: childLeo.id,
        serialCode: 'KF-1111',
        color: 'dragon_crimson',
        isActive: true,
        assignedAt: Date.now(),
        createdAt: Date.now()
      });
      const manager = new QuestBandManager();
      manager.hydrate([stored]);
      expect(manager.getAllBands()).toHaveLength(1);
      expect(manager.getBand('04112233445566')?.childId).toBe(childLeo.id);
    });

    it('emits is_active:false tombstones for unassigned bands so hubs drop deleted bindings', () => {
      const manager = new QuestBandManager();
      manager.tapToAssign('04:11:22:33:44:55:66', childLeo, 'dragon_crimson');
      manager.unassignBand('04112233445566');

      const payload = manager.generateHubSyncPayload([childLeo, childMaya]);
      expect(payload.bands).toHaveLength(1);
      expect(payload.bands[0]).toMatchObject({
        nfc_uid: '04112233445566',
        child_id: '',
        is_active: false,
      });
    });

    it('generates the authoritative MQTT sync payload for the ESP32-S3 Hero Hub', () => {
      const manager = new QuestBandManager();
      manager.tapToAssign('04:11:22:33:44:55:66', childLeo, 'dragon_crimson');
      manager.tapToAssign('04:AA:BB:CC:DD:EE:FF', childMaya, 'emerald_forest');

      const childrenMap = new Map<string, ChildProfile>([
        [childLeo.id, childLeo],
        [childMaya.id, childMaya]
      ]);

      const mqttPayload = manager.generateHubSyncPayload(childrenMap);

      expect(mqttPayload.action).toBe('BAND_REGISTRY_SYNC');
      expect(mqttPayload.version).toBeGreaterThanOrEqual(1);
      expect(mqttPayload.timestamp).toBeGreaterThan(0);
      expect(mqttPayload.bands).toHaveLength(2);

      const leoEntry = mqttPayload.bands.find(b => b.nfc_uid === '04112233445566');
      expect(leoEntry).toBeDefined();
      expect(leoEntry?.local_nickname).toBe('Leo');
      expect(leoEntry?.child_id).toBe(childLeo.id);
      expect(leoEntry?.color).toBe('dragon_crimson');
      expect(leoEntry?.is_active).toBe(true);

      const mayaEntry = mqttPayload.bands.find(b => b.nfc_uid === '04AABBCCDDEEFF');
      expect(mayaEntry).toBeDefined();
      expect(mayaEntry?.local_nickname).toBe('Maya');
      expect(mayaEntry?.color).toBe('emerald_forest');
    });
  });
});

