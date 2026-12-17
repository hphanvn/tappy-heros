import { QuestBand } from '../domain/entities/QuestBand.js';

export type BandLinkChildRef = {
  id: string;
  localNickname: string;
  questBandUid?: string;
};

export type BandScanDecision =
  | { ok: true; uid: string }
  | { ok: false; reason: 'missing_uid' | 'already_linked'; ownerName?: string };

/**
 * Decide whether a hub `new_band_scanned` UID can be linked to `listeningChildId`.
 * Rejects UIDs already bound to a different child so a second-kid setup cannot
 * silently steal (or loop on) the first kid’s band.
 */
export function decideBandLinkScan(opts: {
  scannedUid: string | null | undefined;
  listeningChildId: string;
  children: BandLinkChildRef[];
}): BandScanDecision {
  const raw = opts.scannedUid?.trim();
  if (!raw) return { ok: false, reason: 'missing_uid' };

  let uid: string;
  try {
    uid = QuestBand.normalizeUid(raw);
  } catch {
    return { ok: false, reason: 'missing_uid' };
  }
  if (!QuestBand.isValidUid(uid)) {
    return { ok: false, reason: 'missing_uid' };
  }

  const owner = opts.children.find((c) => {
    if (c.id === opts.listeningChildId) return false;
    if (!c.questBandUid) return false;
    try {
      return QuestBand.normalizeUid(c.questBandUid) === uid;
    } catch {
      return false;
    }
  });

  if (owner) {
    return { ok: false, reason: 'already_linked', ownerName: owner.localNickname };
  }

  return { ok: true, uid };
}
