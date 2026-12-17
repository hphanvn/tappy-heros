import { describe, expect, it } from 'vitest';
import * as tsCrypto from '../domain/entities/PairingCrypto.js';
import * as doCrypto from '../../workers/householdCoordinatorCore.mjs';

const VECTOR = {
  pairSecret: '0123456789abcdef0123456789abcdef',
  hubId: 'HF-HUB-V2TEST',
  pairEpoch: 'ep_1700000000_a1b2c3d4',
  clientId: 'pwa_parent_001',
  requestId: 'req_42',
  action: 'HUB_RELEASE',
};

const EXPECTED = {
  hubCmdKey: '79082f28920722923ac5b5949693713c535b7a18fbc963d6e28759769d23888a',
  claimProof: '08371de0f8266851108d18a463aa7863e031b47c34fdf743a073c500ea4a873e',
  claimVerifier: 'd815869c1237b54d2543c5cd092fee031bbea770adf4cc126dab19b03cd855dd',
  seatHash: '1ac302695bdd936b',
  hubAttestation: 'bf3f3094fa85d76dc9c00e67a10ce07d',
  commandSig: 'b3018f8cb940213e37b9f28f0c400150',
  revocationSig: '0ce84602e0656f818bdfad25e1764720',
};

describe('Pairing v2 crypto cross-runtime parity (TS PWA == DO JS == C++ golden vectors)', () => {
  it('matches golden SHA-256 and HMAC-SHA256 outputs identically across TS and DO MJS', () => {
    const tsCmdKey = tsCrypto.deriveHubCmdKey(VECTOR.pairSecret, VECTOR.hubId, VECTOR.pairEpoch);
    const doCmdKey = doCrypto.deriveHubCmdKey(VECTOR.pairSecret, VECTOR.hubId, VECTOR.pairEpoch);
    expect(tsCmdKey).toBe(EXPECTED.hubCmdKey);
    expect(doCmdKey).toBe(EXPECTED.hubCmdKey);

    const tsProof = tsCrypto.computeClaimProof(
      VECTOR.pairSecret,
      VECTOR.hubId,
      VECTOR.pairEpoch,
      VECTOR.clientId
    );
    const doProof = doCrypto.computeClaimProof(
      VECTOR.pairSecret,
      VECTOR.hubId,
      VECTOR.pairEpoch,
      VECTOR.clientId
    );
    expect(tsProof).toBe(EXPECTED.claimProof);
    expect(doProof).toBe(EXPECTED.claimProof);

    expect(tsCrypto.deriveClaimVerifier(tsCmdKey)).toBe(EXPECTED.claimVerifier);
    expect(doCrypto.deriveClaimVerifier(doCmdKey)).toBe(EXPECTED.claimVerifier);

    expect(tsCrypto.computeSeatHash(VECTOR.clientId)).toBe(EXPECTED.seatHash);
    expect(doCrypto.computeSeatHash(VECTOR.clientId)).toBe(EXPECTED.seatHash);

    const tsAttest = tsCrypto.computeHubAttestation(
      tsCmdKey,
      VECTOR.hubId,
      VECTOR.pairEpoch,
      VECTOR.clientId,
      VECTOR.requestId
    );
    const doAttest = doCrypto.computeHubAttestation(
      doCmdKey,
      VECTOR.hubId,
      VECTOR.pairEpoch,
      VECTOR.clientId,
      VECTOR.requestId
    );
    expect(tsAttest).toBe(EXPECTED.hubAttestation);
    expect(doAttest).toBe(EXPECTED.hubAttestation);

    const tsSig = tsCrypto.computeCommandSig(
      tsCmdKey,
      VECTOR.hubId,
      VECTOR.pairEpoch,
      VECTOR.action,
      VECTOR.requestId,
      VECTOR.clientId
    );
    const doSig = doCrypto.computeCommandSig(
      doCmdKey,
      VECTOR.hubId,
      VECTOR.pairEpoch,
      VECTOR.action,
      VECTOR.requestId,
      VECTOR.clientId
    );
    expect(tsSig).toBe(EXPECTED.commandSig);
    expect(doSig).toBe(EXPECTED.commandSig);

    expect(tsCrypto.computeRevocationSig(tsCmdKey, VECTOR.hubId, VECTOR.pairEpoch)).toBe(
      EXPECTED.revocationSig
    );
    expect(doCrypto.computeRevocationSig(doCmdKey, VECTOR.hubId, VECTOR.pairEpoch)).toBe(
      EXPECTED.revocationSig
    );
  });

  it('normalizes hubId case and formats KDJ recovery codes deterministically', () => {
    const lower = tsCrypto.deriveHubCmdKey(VECTOR.pairSecret, 'hf-hub-v2test', VECTOR.pairEpoch);
    expect(lower).toBe(EXPECTED.hubCmdKey);

    expect(tsCrypto.formatRecoveryCode('kdj abcd 1234 ef56')).toBe('KDJ-ABCD-1234-EF56');
    expect(tsCrypto.formatRecoveryCode('999988887777')).toBe('KDJ-9999-8888-7777');
    expect(doCrypto.formatRecoveryCode('abcd1234ef56')).toBe('KDJ-ABCD-1234-EF56');
  });
});
