import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import {
  HouseholdCoordinatorCore,
  createMemoryHouseholdStorage,
  sha256HexSync,
  deriveHubCmdKey,
  deriveClaimVerifier,
  computeSeatHash,
  EDIT_LOCK_TTL_MS,
  EDIT_LOCK_DISCONNECT_GRACE_MS,
} from '../../workers/householdCoordinatorCore.mjs';
import { PET_CATALOG_INDEX } from '../../workers/petCatalogIndex.mjs';
import { PET_SPECIES_CATALOG } from '../domain/pets/PetSpeciesCatalog.js';

describe('HouseholdCoordinatorCore & petCatalogIndex', () => {
  it('sha256HexSync matches Node crypto SHA-256 across edge inputs', () => {
    for (const s of ['', 'abc', 'evt-qout-HF-HUB-01-aabbccdd-12', JSON.stringify({ a: 1, b: [true, 'Mom & Dad'] })]) {
      const expected = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
      expect(sha256HexSync(s)).toBe(expected);
    }
  });

  it('PET_CATALOG_INDEX matches PET_SPECIES_CATALOG 1:1', () => {
    expect(PET_CATALOG_INDEX.length).toBe(PET_SPECIES_CATALOG.length);
    for (let i = 0; i < PET_SPECIES_CATALOG.length; i++) {
      const full = PET_SPECIES_CATALOG[i]!;
      const idx = PET_CATALOG_INDEX[i]!;
      expect(idx.speciesId).toBe(full.speciesId);
      expect(idx.name).toBe(full.name);
      expect(idx.title).toBe(full.title);
      expect(idx.basicSkillIds).toEqual(full.basicSkills.map((b) => b.id));
      expect(idx.specialSkillQuests).toBe(full.specialSkill.questsRequired);
    }
  });

  it('enforces max 2 parent seats (Primary + Co-Parent) and rejects 3rd with household_full', () => {
    let clock = 1_700_000_000_000;
    const core = new HouseholdCoordinatorCore({
      storage: createMemoryHouseholdStorage(),
      now: () => clock,
    });

    const boot = core.bootstrapPrimary({
      hubId: 'HF-HUB-TEST01',
      householdId: 'hh-1',
      parentId: 'par_mom',
      displayName: 'Mom',
      initialSnapshot: {
        children: [{ id: 'c1', householdId: 'hh-1', localNickname: 'Leo', ageBracket: 'PRIMARY_6_8', activeHeroSlug: 'boy_6_8', activeCostumeId: 1, currentCycleIndex: 1, createdAt: clock }],
        tasks: [],
        bands: [],
        executions: [],
        ledgers: [],
        milestonesByChildId: {},
        weekendBoss: null,
      },
    });
    expect(boot.ok).toBe(true);
    expect(boot.seat).toBe(0);
    expect(boot.authToken).toBeTruthy();

    const inv1 = core.createInvite({ actorParentId: 'par_mom', ttlMs: 60_000 });
    expect(inv1.ok).toBe(true);

    // Wrong generation rejected
    const badGen = core.joinCoParent({
      inviteNonce: inv1.inviteNonce,
      parentId: 'par_dad',
      displayName: 'Dad',
      householdGen: 99,
    });
    expect(badGen.ok).toBe(false);
    expect(badGen.reason).toBe('stale_household_gen');

    // Co-parent joins Seat 1
    const joinDad = core.joinCoParent({
      inviteNonce: inv1.inviteNonce,
      parentId: 'par_dad',
      displayName: 'Dad',
      householdGen: 1,
    });
    expect(joinDad.ok).toBe(true);
    expect(joinDad.seat).toBe(1);
    expect(joinDad.authToken).toBeTruthy();
    expect(joinDad.snapshot.entities.some((e) => e.entityType === 'child' && e.entityId === 'c1')).toBe(true);

    // Replay same invite fails + 3rd parent blocked as household_full
    const thirdJoin = core.joinCoParent({
      inviteNonce: inv1.inviteNonce,
      parentId: 'par_grandma',
      displayName: 'Grandma',
      householdGen: 1,
    });
    expect(thirdJoin.ok).toBe(false);
    expect(thirdJoin.reason).toBe('household_full');

    const extraInvite = core.createInvite({ actorParentId: 'par_mom' });
    expect(extraInvite.ok).toBe(false);
    expect(extraInvite.reason).toBe('household_full');
  });

  it('enforces single-writer mutex, disconnect grace, takeover revocation, and lock_epoch/state_rev CAS', () => {
    let clock = 1_700_000_000_000;
    const core = new HouseholdCoordinatorCore({
      storage: createMemoryHouseholdStorage(),
      now: () => clock,
    });

    core.bootstrapPrimary({ hubId: 'HF-HUB-TEST01', parentId: 'par_mom', displayName: 'Mom' });
    const inv = core.createInvite({ actorParentId: 'par_mom' });
    core.joinCoParent({ inviteNonce: inv.inviteNonce, parentId: 'par_dad', displayName: 'Dad' });

    core.connectSession({ parentId: 'par_mom', sessionId: 'ses_mom_1' });
    core.connectSession({ parentId: 'par_dad', sessionId: 'ses_dad_1' });

    // Mom acquires lock
    const l1 = core.acquireLock({ parentId: 'par_mom', sessionId: 'ses_mom_1', reason: 'quest_edit' });
    expect(l1.ok).toBe(true);
    expect(l1.lockEpoch).toBe(1);

    // Dad blocked while Mom holds lock
    const dadTry = core.acquireLock({ parentId: 'par_dad', sessionId: 'ses_dad_1' });
    expect(dadTry.ok).toBe(false);
    expect(dadTry.reason).toBe('lock_held_by_peer');
    expect(dadTry.holderDisplayName).toBe('Mom');

    // Mom's second tab also blocked!
    core.connectSession({ parentId: 'par_mom', sessionId: 'ses_mom_2' });
    const momTab2 = core.acquireLock({ parentId: 'par_mom', sessionId: 'ses_mom_2' });
    expect(momTab2.ok).toBe(false);
    expect(momTab2.reason).toBe('lock_held_by_peer');

    // Mom commits op -> stateRev 1 -> 2
    const c1 = core.commitOp({
      parentId: 'par_mom',
      sessionId: 'ses_mom_1',
      lockEpoch: 1,
      baseStateRev: 1,
      op: {
        type: 'UPSERT_ENTITY',
        entityType: 'task',
        entityId: 'q1',
        payload: { id: 'q1', title: 'Brush teeth', basePoints: 50 },
      },
    });
    expect(c1.ok).toBe(true);
    expect(c1.stateRev).toBe(2);

    // Dad executes takeover -> epoch bumps to 2, Mom revoked
    const take = core.takeoverLock({ parentId: 'par_dad', sessionId: 'ses_dad_1' });
    expect(take.ok).toBe(true);
    expect(take.lockEpoch).toBe(2);
    expect(take.revokedHolder?.parentId).toBe('par_mom');
    expect(take.revokedHolder?.sessionId).toBe('ses_mom_1');

    // Mom's stale commit fails
    const staleMom = core.commitOp({
      parentId: 'par_mom',
      sessionId: 'ses_mom_1',
      lockEpoch: 1,
      baseStateRev: 2,
      op: { type: 'DELETE_ENTITY', entityType: 'task', entityId: 'q1' },
    });
    expect(staleMom.ok).toBe(false);
    expect(staleMom.reason).toBe('not_lock_holder');

    // Dad tries stale baseStateRev=1 -> fails CAS
    const staleRev = core.commitOp({
      parentId: 'par_dad',
      sessionId: 'ses_dad_1',
      lockEpoch: 2,
      baseStateRev: 1,
      op: { type: 'DELETE_ENTITY', entityType: 'task', entityId: 'q1' },
    });
    expect(staleRev.ok).toBe(false);
    expect(staleRev.reason).toBe('stale_state_rev');

    // Dad disconnects -> 10s grace expires lock on alarm
    core.disconnectSession({ parentId: 'par_dad', sessionId: 'ses_dad_1' });
    clock += EDIT_LOCK_DISCONNECT_GRACE_MS + 1;
    const alarm = core.checkAlarm(clock);
    expect(alarm.expiredEvt?.type).toBe('LOCK_RELEASED');
    expect(alarm.presence.lock.locked).toBe(false);

    // Re-acquire + normal TTL expiry
    const l3 = core.acquireLock({ parentId: 'par_mom', sessionId: 'ses_mom_1' });
    expect(l3.ok).toBe(true);
    clock += EDIT_LOCK_TTL_MS + 1;
    expect(core.checkAlarm(clock).expiredEvt?.type).toBe('LOCK_RELEASED');
  });

  it('deduplicates NFC outcomes atomically and yields deterministic identical pets', () => {
    const setupCore = () => {
      const clock = 1_700_000_000_000;
      const c = new HouseholdCoordinatorCore({
        storage: createMemoryHouseholdStorage(),
        now: () => clock,
      });
      c.bootstrapPrimary({
        hubId: 'HF-HUB-TEST01',
        parentId: 'par_mom',
        displayName: 'Mom',
        initialSnapshot: {
          children: [{ id: 'c1', householdId: 'hh-1', localNickname: 'Leo', ageBracket: 'PRIMARY_6_8', activeHeroSlug: 'boy_6_8', activeCostumeId: 1, currentCycleIndex: 1, createdAt: clock }],
          tasks: [
            {
              id: 'q1',
              title: 'Make bed',
              basePoints: 50,
              evolutionByChildId: {
                c1: {
                  status: 'ready',
                  classLabel: 'Pippin',
                  manifest: {
                    classLabel: 'Pippin',
                    assets: {
                      l1: { url: 'https://cdn.kiddoji.com/evo/hh-1/c1/q1/v1/l1.bin' },
                    },
                  },
                },
              },
            },
          ],
          bands: [],
          executions: [],
          ledgers: [],
          milestonesByChildId: {},
          weekendBoss: null,
        },
      });
      return c;
    };

    const coreA = setupCore();
    const coreB = setupCore();
    const outcome = {
      actorParentId: 'par_mom',
      eventId: 'evt-qout-HF-HUB-TEST01-1234abcd-1',
      recordId: 1,
      childId: 'c1',
      taskId: 'q1',
      pointsAwarded: 50,
      timestamp: 1_700_000_100,
    };

    const r1 = coreA.ingestHubOutcome(outcome);
    expect(r1.ok).toBe(true);
    expect(r1.duplicate).toBe(false);
    expect(r1.ackHub).toBe(true);

    // Duplicate replay ignored cleanly
    const rDup = coreA.ingestHubOutcome(outcome);
    expect(rDup.ok).toBe(true);
    expect(rDup.duplicate).toBe(true);

    // Second independent coordinator produces identical pet + ledger
    const rB = coreB.ingestHubOutcome(outcome);
    expect(rB.ok).toBe(true);

    const snapA = coreA.getSnapshot();
    const snapB = coreB.getSnapshot();
    const childA = snapA.entities.find((e) => e.entityType === 'child' && e.entityId === 'c1')?.payload;
    const childB = snapB.entities.find((e) => e.entityType === 'child' && e.entityId === 'c1')?.payload;
    expect(childA.petCompanion.id).toBe(childB.petCompanion.id);
    expect(childA.petCompanion.speciesId).toBe('cyber_pup');
    expect(childA.petCollection.length).toBe(1);
    const ledgerA = snapA.entities.find((e) => e.entityType === 'ledger' && e.entityId === 'c1')?.payload;
    expect(ledgerA.childBalance).toBe(50);
  });

  it('supports Seat 1 removal, Seat 1->0 primary transfer, and generation reset', () => {
    const core = new HouseholdCoordinatorCore({ storage: createMemoryHouseholdStorage() });
    core.bootstrapPrimary({ hubId: 'HF-HUB-TEST01', parentId: 'par_mom', displayName: 'Mom' });
    const inv = core.createInvite({ actorParentId: 'par_mom' });
    core.joinCoParent({ inviteNonce: inv.inviteNonce, parentId: 'par_dad', displayName: 'Dad' });

    // Seat 0 transfers primary to Dad
    const transfer = core.leaveOrRemoveSeat({
      actorParentId: 'par_mom',
      targetSeat: 0,
      transferPrimary: true,
    });
    expect(transfer.ok).toBe(true);
    expect(transfer.reason).toBe('primary_transferred');
    expect(transfer.revokedParentIds).toEqual(['par_mom']);
    expect(transfer.presence.seats.length).toBe(1);
    expect(transfer.presence.seats[0]?.parentId).toBe('par_dad');
    expect(transfer.presence.seats[0]?.seat).toBe(0);

    // Full reset bumps generation
    const reset = core.resetHouseholdGeneration();
    expect(reset.ok).toBe(true);
    expect(reset.householdGen).toBe(2);
    expect(reset.presence.seats.length).toBe(0);
  });

  it('requires hub attestation before bootstrap when requireHubAttestation is set, then succeeds after webhook event', () => {
    const core = new HouseholdCoordinatorCore({ storage: createMemoryHouseholdStorage() });
    const pairEpoch = 'ep_1700001000_abcd';
    const pairSecret = '00112233445566778899aabbccddeeff';
    const hubCmdKey = deriveHubCmdKey(pairSecret, 'HF-HUB-V201', pairEpoch);
    const claimVerifier = deriveClaimVerifier(hubCmdKey);

    const early = core.bootstrapPrimary({
      hubId: 'HF-HUB-V201',
      parentId: 'par_mom',
      displayName: 'Mom',
      pairEpoch,
      hubCmdKey,
      requireHubAttestation: true,
    });
    expect(early.ok).toBe(false);
    expect(early.status).toBe(409);
    expect(early.reason).toBe('awaiting_hub_attestation');

    const evt = core.applyHubStateEvent({
      hubId: 'HF-HUB-V201',
      state: 'paired',
      paired: true,
      pairEpoch,
      claimVerifier,
      seat0Hash: computeSeatHash('par_mom'),
    });
    expect(evt.ok).toBe(true);

    const boot = core.bootstrapPrimary({
      hubId: 'HF-HUB-V201',
      parentId: 'par_mom',
      displayName: 'Mom',
      pairEpoch,
      hubCmdKey,
      requireHubAttestation: true,
    });
    expect(boot.ok).toBe(true);
    expect(boot.status).toBe(200);
    expect(boot.pairEpoch).toBe(pairEpoch);
  });

  it('revokes sessions on hub_reset webhook and supports Recovery Code vs zero-leak reclaim', () => {
    let clock = 1_700_002_000_000;
    const core = new HouseholdCoordinatorCore({
      storage: createMemoryHouseholdStorage(),
      now: () => clock,
    });

    const b1 = core.bootstrapPrimary({
      hubId: 'HF-HUB-REC1',
      parentId: 'par_owner1',
      displayName: 'Owner1',
      pairEpoch: 'ep_1',
      hubCmdKey: 'a'.repeat(64),
      initialSnapshot: {
        children: [{ id: 'c_luna', householdId: 'hh-1', localNickname: 'Luna', ageBracket: 'PRIMARY_6_8', activeHeroSlug: 'girl_6_8', activeCostumeId: 1, currentCycleIndex: 1, createdAt: clock }],
        tasks: [],
        bands: [],
        executions: [],
        ledgers: [],
        milestonesByChildId: {},
        weekendBoss: null,
      },
    });
    expect(b1.ok).toBe(true);
    expect(core.getSessionStatus({ bearerToken: b1.authToken, pairEpoch: 'ep_1' }).valid).toBe(true);

    const genRc = core.generateRecoveryCode({ actorParentId: 'par_owner1' });
    expect(genRc.ok).toBe(true);
    expect(genRc.recoveryCode).toMatch(/^KDJ-/);

    // Hub factory reset webhook fires while phone still holds old token
    const resetEvt = core.applyHubStateEvent({
      hubId: 'HF-HUB-REC1',
      state: 'unpaired',
      paired: false,
      pairEpoch: 'ep_2_reset',
    });
    expect(resetEvt.ok).toBe(true);
    expect(core.getSessionStatus({ bearerToken: b1.authToken, pairEpoch: 'ep_1' }).valid).toBe(false);

    // Reclaim WITH wrong Recovery Code -> rejected (403)
    const wrongRc = core.bootstrapPrimary({
      hubId: 'HF-HUB-REC1',
      parentId: 'par_owner2',
      displayName: 'Owner2',
      pairEpoch: 'ep_2_reset',
      hubCmdKey: 'b'.repeat(64),
      recoveryCode: 'KDJ-0000-0000-0000',
    });
    expect(wrongRc.ok).toBe(false);
    expect(wrongRc.reason).toBe('invalid_recovery_code');

    // Reclaim WITH valid Recovery Code -> preserves Luna!
    const recovered = core.bootstrapPrimary({
      hubId: 'HF-HUB-REC1',
      parentId: 'par_owner2',
      displayName: 'ReinstalledMom',
      pairEpoch: 'ep_2_reset',
      hubCmdKey: 'b'.repeat(64),
      recoveryCode: genRc.recoveryCode,
    });
    expect(recovered.ok).toBe(true);
    expect(recovered.recovered).toBe(true);
    expect(
      recovered.snapshot?.entities.some((e: any) => e.entityType === 'child' && e.entityId === 'c_luna')
    ).toBe(true);

    // Now hub unpairs/resells WITHOUT Recovery Code on reclaim -> zero-leak wipes Luna!
    core.unpairAll({ actorParentId: 'par_owner2' });
    const zeroLeakReclaim = core.bootstrapPrimary({
      hubId: 'HF-HUB-REC1',
      parentId: 'par_buyer',
      displayName: 'Buyer',
      pairEpoch: 'ep_3_buyer',
      hubCmdKey: 'c'.repeat(64),
      reclaim: true,
    });
    expect(zeroLeakReclaim.ok).toBe(true);
    expect(zeroLeakReclaim.recovered).toBe(false);
    expect(zeroLeakReclaim.snapshot?.entities.length).toBe(0);
  });

  it('supports single-use Multi-Surface Link codes for Safari <-> Home Screen sync', () => {
    const core = new HouseholdCoordinatorCore({ storage: createMemoryHouseholdStorage() });
    const boot = core.bootstrapPrimary({
      hubId: 'HF-HUB-SURF1',
      parentId: 'par_safari',
      displayName: 'Mom',
      pairEpoch: 'ep_surf',
      hubCmdKey: 'd'.repeat(64),
    });
    expect(boot.ok).toBe(true);

    const link = core.createSurfaceLink({ actorParentId: 'par_safari', ttlMs: 60_000 });
    expect(link.ok).toBe(true);
    expect(link.code).toBeTruthy();

    const redeemed = core.redeemSurfaceLink({
      code: link.code!,
      deviceLabel: 'Standalone PWA',
    });
    expect(redeemed.ok).toBe(true);
    expect(redeemed.seat).toBe(0);
    expect(redeemed.parentId).toBe('par_safari');
    expect(redeemed.authToken).toBeTruthy();
    expect(redeemed.authToken).not.toBe(boot.authToken);
    expect(redeemed.pairEpoch).toBe('ep_surf');

    // Second redemption of same single-use code is rejected
    const replay = core.redeemSurfaceLink({
      code: link.code!,
      deviceLabel: 'Attacker',
    });
    expect(replay.ok).toBe(false);
    expect(replay.reason).toBe('invalid_link_code');
  });
});
