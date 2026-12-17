import { describe, expect, it } from 'vitest';
import { decideBandLinkScan } from '../lib/bandLinkScan.js';

const leo = {
  id: 'leo',
  localNickname: 'Leo',
  questBandUid: '04A1B2C3D4E5F6',
};
const tom = {
  id: 'tom',
  localNickname: 'Tôm',
};

describe('decideBandLinkScan', () => {
  it('accepts a free UID for the listening child', () => {
    expect(
      decideBandLinkScan({
        scannedUid: '04:aa:bb:cc:dd:ee:ff',
        listeningChildId: tom.id,
        children: [leo, tom],
      })
    ).toEqual({ ok: true, uid: '04AABBCCDDEEFF' });
  });

  it('rejects a UID already linked to a sibling (second-kid unhappy path)', () => {
    expect(
      decideBandLinkScan({
        scannedUid: '04A1B2C3D4E5F6',
        listeningChildId: tom.id,
        children: [leo, tom],
      })
    ).toEqual({
      ok: false,
      reason: 'already_linked',
      ownerName: 'Leo',
    });
  });

  it('allows re-linking the same child’s existing UID (idle re-scan edge)', () => {
    const tomLinked = { ...tom, questBandUid: '04AABBCCDDEEFF' };
    expect(
      decideBandLinkScan({
        scannedUid: '04AABBCCDDEEFF',
        listeningChildId: tom.id,
        children: [leo, tomLinked],
      })
    ).toEqual({ ok: true, uid: '04AABBCCDDEEFF' });
  });

  it('rejects empty / invalid UIDs', () => {
    expect(
      decideBandLinkScan({
        scannedUid: '',
        listeningChildId: tom.id,
        children: [tom],
      })
    ).toEqual({ ok: false, reason: 'missing_uid' });
  });
});
