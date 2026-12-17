/**
 * @file householdCoordinatorCore.mjs
 * @description Runtime-agnostic linearizable household coordinator for Hero-Forge.
 *
 * Runs identically inside:
 * - Cloudflare Free SQLite Durable Object (`householdCoordinatorDO.mjs`)
 * - Local Node.js dev/E2E server (`scripts/system-e2e/local-household-do.mjs`)
 * - Unit tests (`HouseholdCoordinatorCore.test.ts`)
 *
 * Enforces:
 * - 1 household, strictly max 2 parent seats (Seat 0 primary + Seat 1 co-parent)
 * - Linearizable single-writer edit lock with 60s sliding TTL, 120s max idle, 10s disconnect grace
 * - Monotonic `lock_epoch` fencing tokens & `state_rev` CAS
 * - Complete household entity storage (children, pets, tasks, bands, executions, ledgers,
 *   milestones, weekend boss, AI coach, household settings)
 * - Idempotent atomic NFC outcome ingestion with deterministic pet progression
 * - Deterministic Hub Bridge Leader & per-seat presence owner election
 */

import { PET_CATALOG_INDEX } from './petCatalogIndex.mjs';

export const MAX_PARENT_SEATS = 2;
export const EDIT_LOCK_TTL_MS = 60_000;
export const EDIT_LOCK_MAX_IDLE_MS = 120_000;
export const EDIT_LOCK_DISCONNECT_GRACE_MS = 10_000;
export const DEFAULT_INVITE_TTL_MS = 600_000;
export const REV_LOG_RETENTION = 500;
export const TOTAL_HOUSEHOLD_ECONOMY = 100_000;
export const MAX_APPLIED_PET_COMPLETION_KEYS = 64;

export const VALID_ENTITY_TYPES = new Set([
  'child',
  'task',
  'band',
  'execution',
  'ledger',
  'milestone',
  'boss',
  'coach_profile',
  'coach_pack',
  'coach_focus',
  'coach_insight',
  'settings',
]);

// --- Pure JS FIPS 180-4 SHA-256 (synchronous, zero dependencies) ---
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256BytesSync(input) {
  const bytes =
    input instanceof Uint8Array ? input : new TextEncoder().encode(String(input ?? ''));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function sha256HexSync(input) {
  return bytesToHex(sha256BytesSync(input));
}

export function hmacSha256HexSync(keyStr, msgStr) {
  const enc = new TextEncoder();
  let keyBytes = enc.encode(String(keyStr ?? ''));
  if (keyBytes.length > 64) {
    keyBytes = sha256BytesSync(keyBytes);
  }
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i++) {
    const b = i < keyBytes.length ? keyBytes[i] : 0;
    ipad[i] = b ^ 0x36;
    opad[i] = b ^ 0x5c;
  }
  const msgBytes = enc.encode(String(msgStr ?? ''));
  const innerIn = new Uint8Array(64 + msgBytes.length);
  innerIn.set(ipad, 0);
  innerIn.set(msgBytes, 64);
  const innerHash = sha256BytesSync(innerIn);

  const outerIn = new Uint8Array(64 + 32);
  outerIn.set(opad, 0);
  outerIn.set(innerHash, 64);
  return bytesToHex(sha256BytesSync(outerIn));
}

export function constTimeEqual(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (sa.length !== sb.length || sa.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export function deriveHubCmdKey(pairSecret, hubId, pairEpoch) {
  const sec = String(pairSecret || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  return hmacSha256HexSync(sec, `hf-cmd:${hub}:${ep}`);
}

export function computeClaimProof(pairSecret, hubId, pairEpoch, clientId) {
  const sec = String(pairSecret || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  const cid = String(clientId || '').trim();
  return hmacSha256HexSync(sec, `hf-claim:${hub}:${ep}:${cid}`);
}

export function deriveClaimVerifier(hubCmdKey) {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  return sha256HexSync(`verify:${k}`);
}

export function computeSeatHash(parentId) {
  return sha256HexSync(String(parentId || '').trim()).slice(0, 16);
}

export function computeHubAttestation(hubCmdKey, hubId, pairEpoch, clientId, requestId) {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  const cid = String(clientId || '').trim();
  const rid = String(requestId || '').trim();
  return hmacSha256HexSync(k, `hf-ack:${hub}:${ep}:${cid}:${rid}`).slice(0, 32);
}

export function computeCommandSig(hubCmdKey, hubId, pairEpoch, action, requestId, clientId) {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  const act = String(action || '').trim().toUpperCase();
  const rid = String(requestId || '').trim();
  const cid = String(clientId || '').trim();
  return hmacSha256HexSync(k, `hf-sig:${hub}:${ep}:${act}:${rid}:${cid}`).slice(0, 32);
}

export function computeRevocationSig(hubCmdKey, hubId, revokedPairEpoch) {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(revokedPairEpoch || '').trim();
  return hmacSha256HexSync(k, `hf-revoke:${hub}:${ep}`).slice(0, 32);
}

export function normalizeRecoveryCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(hubId, code) {
  const hub = String(hubId || '').trim().toUpperCase();
  const norm = normalizeRecoveryCode(code);
  if (!norm) return '';
  return sha256HexSync(`hf-rec:${hub}:${norm}`);
}

export function formatRecoveryCode(raw) {
  const norm = normalizeRecoveryCode(raw).replace(/^KDJ/, '').slice(0, 12);
  if (norm.length < 12) return norm ? `KDJ-${norm}` : '';
  return `KDJ-${norm.slice(0, 4)}-${norm.slice(4, 8)}-${norm.slice(8, 12)}`;
}

export function defaultRandomHex(byteLen = 16) {
  const buf = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    out += buf[i].toString(16).padStart(2, '0');
  }
  return out;
}

/** Deterministic PRNG in [0, 1) seeded from a hex digest / string. */
export function deterministicFloatFromSeed(seed) {
  const hex = /^[0-9a-f]{8,}$/i.test(String(seed)) ? String(seed) : sha256HexSync(String(seed));
  const u32 = parseInt(hex.slice(0, 8), 16) >>> 0;
  return u32 / 0x100000000;
}

function cloneJson(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function sanitizeDisplayName(raw, fallback) {
  const s = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return (s || fallback).slice(0, 32);
}

// --- In-memory storage backend (for Node server + unit tests) ---
export function createMemoryHouseholdStorage() {
  let meta = null;
  const seats = new Map();
  let editLock = {
    holderParentId: null,
    holderSessionId: null,
    holderSeat: null,
    lockEpoch: 0,
    acquiredAt: null,
    expiresAt: null,
    maxIdleUntil: null,
    reason: null,
  };
  const invites = new Map();
  const entities = new Map();
  let revLog = [];
  const processedOutcomes = new Map();
  const tokens = new Map();
  const linkCodes = new Map();

  const keyFor = (type, id) => `${type}\u0000${id}`;

  return {
    runTransaction(fn) {
      return fn();
    },
    getMeta() {
      return meta ? { ...meta } : null;
    },
    setMeta(next) {
      meta = { ...next };
    },
    listSeats() {
      return Array.from(seats.values())
        .sort((a, b) => a.seat - b.seat)
        .map((s) => ({ ...s }));
    },
    getSeat(seat) {
      const s = seats.get(seat);
      return s ? { ...s } : null;
    },
    getSeatByParentId(parentId) {
      for (const s of seats.values()) {
        if (s.parentId === parentId) return { ...s };
      }
      return null;
    },
    upsertSeat(seatObj) {
      seats.set(seatObj.seat, { ...seatObj });
    },
    deleteSeat(seat) {
      seats.delete(seat);
    },
    getEditLock() {
      return { ...editLock };
    },
    setEditLock(next) {
      editLock = { ...next };
    },
    getInvite(nonce) {
      const inv = invites.get(nonce);
      return inv ? { ...inv } : null;
    },
    setInvite(inv) {
      invites.set(inv.nonce, { ...inv });
    },
    deleteInvite(nonce) {
      invites.delete(nonce);
    },
    clearInvites() {
      invites.clear();
    },
    pruneExpiredInvites(now) {
      for (const [k, v] of invites.entries()) {
        if (v.expiresAt <= now) invites.delete(k);
      }
    },
    getEntity(type, id) {
      const row = entities.get(keyFor(type, id));
      return row ? { ...row, payload: cloneJson(row.payload) } : null;
    },
    listEntities(type) {
      const out = [];
      for (const row of entities.values()) {
        if (!type || row.entityType === type) {
          out.push({ ...row, payload: cloneJson(row.payload) });
        }
      }
      return out;
    },
    upsertEntity(row) {
      entities.set(keyFor(row.entityType, row.entityId), {
        entityType: row.entityType,
        entityId: row.entityId,
        payload: cloneJson(row.payload),
        rev: row.rev,
        updatedAt: row.updatedAt,
        updatedByParentId: row.updatedByParentId ?? null,
      });
    },
    deleteEntity(type, id) {
      entities.delete(keyFor(type, id));
    },
    clearEntities() {
      entities.clear();
    },
    appendRevLog(entry) {
      revLog.push({ ...entry, delta: cloneJson(entry.delta) });
    },
    getRevLogsSince(sinceRev) {
      return revLog
        .filter((r) => r.rev > sinceRev)
        .sort((a, b) => a.rev - b.rev)
        .map((r) => ({ ...r, delta: cloneJson(r.delta) }));
    },
    pruneRevLogsBefore(minRev) {
      revLog = revLog.filter((r) => r.rev >= minRev);
    },
    clearRevLog() {
      revLog = [];
    },
    getProcessedOutcome(eventId) {
      const row = processedOutcomes.get(eventId);
      return row ? { ...row } : null;
    },
    insertProcessedOutcome(row) {
      processedOutcomes.set(row.eventId, { ...row });
    },
    clearProcessedOutcomes() {
      processedOutcomes.clear();
    },
    listTokens(parentId) {
      const all = Array.from(tokens.values())
        .filter((t) => !parentId || t.parentId === parentId)
        .sort((a, b) => a.createdAt - b.createdAt);
      return all.map((t) => ({ ...t }));
    },
    getTokenByHash(tokenHash) {
      const row = tokens.get(tokenHash);
      return row ? { ...row } : null;
    },
    upsertToken(row) {
      tokens.set(row.tokenHash, { ...row });
    },
    deleteToken(tokenHash) {
      tokens.delete(tokenHash);
    },
    deleteTokensForParent(parentId) {
      for (const [k, v] of tokens.entries()) {
        if (v.parentId === parentId) tokens.delete(k);
      }
    },
    clearTokens() {
      tokens.clear();
    },
    getLinkCode(code) {
      const row = linkCodes.get(code);
      return row ? { ...row } : null;
    },
    setLinkCode(row) {
      linkCodes.set(row.code, { ...row });
    },
    deleteLinkCode(code) {
      linkCodes.delete(code);
    },
    pruneExpiredLinkCodes(now) {
      for (const [k, v] of linkCodes.entries()) {
        if (v.expiresAt <= now) linkCodes.delete(k);
      }
    },
    clearLinkCodes() {
      linkCodes.clear();
    },
  };
}

// --- Deterministic Pet & Gameplay Helpers (mirrors PetCompanion.ts / GameplayService.ts) ---
const PET_SPECIES_BY_ID = new Map(PET_CATALOG_INDEX.map((s) => [s.speciesId, s]));

function getPetSpeciesMeta(speciesId) {
  return PET_SPECIES_BY_ID.get(speciesId) || PET_CATALOG_INDEX[0];
}

function isRealPetPlateUrl(url) {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!u || u.includes('hub.local')) return false;
  return u.startsWith('https://') || u.startsWith('http://');
}

function isAiQuestPet(pet) {
  return Boolean(pet && isRealPetPlateUrl(pet.l1Url));
}

function makeDeterministicPetId(speciesId, nowMs, seedStr) {
  const clean = String(speciesId || 'cyber_pup')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const suffix = sha256HexSync(`${seedStr}:${speciesId}`).slice(0, 6);
  return `pet_${clean}_${nowMs}_${suffix}`;
}

function ensurePetIdDeterministic(pet, fallbackSeed) {
  if (pet && typeof pet.id === 'string' && pet.id.trim()) return pet;
  const adoptedAt = pet?.adoptedAt ?? Date.now();
  return {
    ...pet,
    id: makeDeterministicPetId(pet?.speciesId || 'cyber_pup', adoptedAt, fallbackSeed || `${adoptedAt}`),
  };
}

function deduplicatePetCollectionDeterministic(list, fallbackSeed) {
  const byId = new Map();
  const idByQuest = new Map();
  for (const raw of list || []) {
    if (!raw) continue;
    const item = ensurePetIdDeterministic(raw, fallbackSeed);
    const id = item.id;
    const questOwner = item.sourceQuestId ? idByQuest.get(item.sourceQuestId) : undefined;
    const existingKey = byId.has(id) ? id : questOwner;
    const existing = existingKey ? byId.get(existingKey) : undefined;
    if (!existing || !existingKey) {
      byId.set(id, item);
      if (item.sourceQuestId) idByQuest.set(item.sourceQuestId, id);
      continue;
    }
    byId.set(existingKey, {
      ...existing,
      ...item,
      id: existing.id,
      portraitDataUrl: item.portraitDataUrl || existing.portraitDataUrl,
      portraitStatus:
        item.portraitStatus === 'ready' ? 'ready' : existing.portraitStatus || item.portraitStatus,
      customNickname: item.customNickname || existing.customNickname,
      questsCompletedWithPet: Math.max(
        existing.questsCompletedWithPet ?? 1,
        item.questsCompletedWithPet ?? 1
      ),
      unlockedBasicSkillIds: Array.from(
        new Set([...(existing.unlockedBasicSkillIds || []), ...(item.unlockedBasicSkillIds || [])])
      ),
      specialSkillUnlocked: Boolean(existing.specialSkillUnlocked || item.specialSkillUnlocked),
      specialSkillQuestProgress: Math.max(
        existing.specialSkillQuestProgress ?? 0,
        item.specialSkillQuestProgress ?? 0
      ),
    });
  }
  return Array.from(byId.values());
}

function resolveSpeciesIdForAiQuestPet({ classLabel, l1Url, preferredSpeciesId, sourceQuestId }) {
  const label = (classLabel || '').trim().toLowerCase();
  if (label) {
    const byName = PET_CATALOG_INDEX.find(
      (s) =>
        s.name.toLowerCase() === label ||
        s.title.toLowerCase() === label ||
        s.speciesId.replace(/_/g, ' ') === label
    );
    if (byName) return byName.speciesId;
  }
  const url = (l1Url || '').toLowerCase();
  for (const s of PET_CATALOG_INDEX) {
    if (url.includes(`/${s.speciesId}/`) || url.includes(`_${s.speciesId}_`)) {
      return s.speciesId;
    }
  }
  const seed = sourceQuestId || label || l1Url || '';
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    return PET_CATALOG_INDEX[hash % PET_CATALOG_INDEX.length].speciesId;
  }
  if (preferredSpeciesId && PET_SPECIES_BY_ID.has(preferredSpeciesId)) {
    return preferredSpeciesId;
  }
  return PET_CATALOG_INDEX[0].speciesId;
}

function advanceAiPetDeterministic({ currentPet, petCollection, seedStr }) {
  const existingCollection = deduplicatePetCollectionDeterministic(petCollection || [], seedStr);
  const currentRaw = currentPet ? ensurePetIdDeterministic(currentPet, seedStr) : undefined;
  const aiCollection = existingCollection.filter(isAiQuestPet);
  const aiCurrent =
    currentRaw && isAiQuestPet(currentRaw)
      ? currentRaw
      : aiCollection.reduce(
          (newest, p) => (!newest || (p.adoptedAt ?? 0) > (newest.adoptedAt ?? 0) ? p : newest),
          undefined
        );
  if (!aiCurrent) {
    return { activePet: undefined, petCollection: aiCollection };
  }
  const species = getPetSpeciesMeta(aiCurrent.speciesId);
  const unlockedBasic = [...(aiCurrent.unlockedBasicSkillIds || [])];
  const allBasicUnlocked = species.basicSkillIds.every((id) => unlockedBasic.includes(id));
  if (allBasicUnlocked && aiCurrent.specialSkillUnlocked) {
    const deduped = aiCollection.some((p) => p.id === aiCurrent.id)
      ? aiCollection
      : deduplicatePetCollectionDeterministic([...aiCollection, aiCurrent], seedStr);
    return { activePet: aiCurrent, petCollection: deduped };
  }

  const pet = {
    ...aiCurrent,
    unlockedBasicSkillIds: unlockedBasic,
    questsCompletedWithPet: (aiCurrent.questsCompletedWithPet ?? 0) + 1,
  };
  const nextLockedBasic = species.basicSkillIds.find((id) => !pet.unlockedBasicSkillIds.includes(id));
  if (nextLockedBasic) {
    pet.unlockedBasicSkillIds.push(nextLockedBasic);
  } else {
    const nextProg = Math.min(species.specialSkillQuests, (pet.specialSkillQuestProgress ?? 0) + 1);
    pet.specialSkillQuestProgress = nextProg;
    if (nextProg >= species.specialSkillQuests) {
      pet.specialSkillUnlocked = true;
    }
  }
  const nextCollection = deduplicatePetCollectionDeterministic([...aiCollection, pet], seedStr);
  return { activePet: pet, petCollection: nextCollection };
}

function mintAiQuestPetDeterministic({
  petCollection,
  speciesId,
  sourceQuestId,
  l1Url,
  l1Sha256,
  l1Bytes,
  gearedUrl,
  nowMs,
  seedStr,
}) {
  const existing = deduplicatePetCollectionDeterministic(petCollection || [], seedStr);
  const prior = existing.find((p) => p.sourceQuestId === sourceQuestId);
  const species = getPetSpeciesMeta(speciesId);
  const firstSkill = species.basicSkillIds[0];
  const sha = typeof l1Sha256 === 'string' ? l1Sha256.trim().toLowerCase() : '';
  const pet = {
    id: prior?.id || makeDeterministicPetId(speciesId, prior?.adoptedAt ?? nowMs, seedStr),
    speciesId,
    adoptedAt: prior?.adoptedAt ?? nowMs,
    questsCompletedWithPet: prior?.questsCompletedWithPet ?? 1,
    unlockedBasicSkillIds: prior?.unlockedBasicSkillIds
      ? [...prior.unlockedBasicSkillIds]
      : firstSkill
        ? [firstSkill]
        : [],
    specialSkillQuestProgress: prior?.specialSkillQuestProgress ?? 0,
    specialSkillUnlocked: Boolean(prior?.specialSkillUnlocked),
    ...(prior?.customNickname ? { customNickname: prior.customNickname } : {}),
    sourceQuestId,
    l1Url: l1Url.trim(),
    ...(sha && /^[0-9a-f]{64}$/.test(sha) ? { l1Sha256: sha } : {}),
    ...(typeof l1Bytes === 'number' && l1Bytes > 0 ? { l1Bytes } : {}),
    ...(gearedUrl?.trim() ? { gearedUrl: gearedUrl.trim() } : {}),
    portraitStatus: 'idle',
  };
  const without = existing.filter((p) => p.sourceQuestId !== sourceQuestId && p.id !== pet.id);
  const cleaned = without.filter(isAiQuestPet);
  return {
    activePet: pet,
    petCollection: deduplicatePetCollectionDeterministic([...cleaned, pet], seedStr),
    isNew: !prior,
  };
}

function localDayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export class HouseholdCoordinatorCore {
  constructor(opts) {
    if (!opts?.storage) throw new Error('HouseholdCoordinatorCore requires storage');
    this.storage = opts.storage;
    this.now = opts.now ?? (() => Date.now());
    this.randomHex = opts.randomHex ?? defaultRandomHex;
    this.sha256Hex = opts.sha256Hex ?? sha256HexSync;
    /** Runtime active sessions: Map<sessionId, { sessionId, parentId, seat, connectedAt }> */
    this.sessions = new Map();
  }

  /** Replace runtime session set (used on DO wake-up from WebSocket Hibernation). */
  syncActiveSessions(activeList) {
    this.sessions.clear();
    for (const s of activeList || []) {
      if (!s?.sessionId || !s?.parentId) continue;
      this.sessions.set(s.sessionId, {
        sessionId: s.sessionId,
        parentId: s.parentId,
        seat: Number(s.seat),
        connectedAt: Number(s.connectedAt) || this.now(),
      });
    }
  }

  _ensureMeta(hubId = '', householdId = 'hh-1', householdGen = 1) {
    let meta = this.storage.getMeta();
    if (!meta) {
      meta = {
        hubId: String(hubId || '').trim().toUpperCase(),
        householdId: householdId || 'hh-1',
        householdGen: Math.max(1, Math.floor(householdGen || 1)),
        stateRev: 0,
        lockEpoch: 0,
        updatedAt: this.now(),
        pairEpoch: '',
        claimVerifier: '',
        seat0Hash: '',
        hubCmdKey: '',
        recoveryHash: '',
        seatRev: 0,
        hubSeatsSynced: 1,
        lastRevocationReason: '',
      };
      this.storage.setMeta(meta);
    }
    return {
      pairEpoch: '',
      claimVerifier: '',
      seat0Hash: '',
      hubCmdKey: '',
      recoveryHash: '',
      seatRev: 0,
      hubSeatsSynced: 1,
      lastRevocationReason: '',
      ...meta,
    };
  }

  _clearHouseholdEntitiesAndLogs(clearRecovery = true, meta = null) {
    this.storage.clearEntities();
    this.storage.clearRevLog();
    this.storage.clearProcessedOutcomes();
    if (clearRecovery && meta) {
      meta.recoveryHash = '';
    }
  }

  _issueTokenForSeat(seatNum, parentId, deviceLabel, now) {
    const authToken = `tok_${this.randomHex(24)}`;
    const tokenHash = this.sha256Hex(authToken);
    if (typeof this.storage.listTokens === 'function' && typeof this.storage.upsertToken === 'function') {
      const existing = this.storage.listTokens(parentId);
      while (existing.length >= 3) {
        const oldest = existing.shift();
        if (oldest) this.storage.deleteToken?.(oldest.tokenHash);
      }
      this.storage.upsertToken({
        tokenHash,
        seat: seatNum,
        parentId,
        deviceLabel: sanitizeDisplayName(deviceLabel, 'Phone'),
        createdAt: now,
      });
    }
    return { authToken, tokenHash };
  }

  _revokeSeatsAndTokens(revokedParentIds) {
    const target = new Set(revokedParentIds || []);
    for (const pid of target) {
      this.storage.deleteTokensForParent?.(pid);
    }
    for (const [sid, s] of this.sessions.entries()) {
      if (target.has(s.parentId)) this.sessions.delete(sid);
    }
  }

  _expireLockIfNeeded(now) {
    const lock = this.storage.getEditLock();
    if (!lock.holderParentId) return null;
    if (lock.expiresAt !== null && now >= lock.expiresAt) {
      const cleared = {
        holderParentId: null,
        holderSessionId: null,
        holderSeat: null,
        lockEpoch: lock.lockEpoch,
        acquiredAt: null,
        expiresAt: null,
        maxIdleUntil: null,
        reason: null,
      };
      this.storage.setEditLock(cleared);
      return { type: 'LOCK_RELEASED', reason: 'expired', previousHolderParentId: lock.holderParentId, lockEpoch: lock.lockEpoch };
    }
    return null;
  }

  _selectLeaders(seats, editLock) {
    const allSessions = Array.from(this.sessions.values()).sort(
      (a, b) => b.connectedAt - a.connectedAt
    );
    let hubRelaySessionId = null;
    if (
      editLock.holderSessionId &&
      this.sessions.has(editLock.holderSessionId)
    ) {
      hubRelaySessionId = editLock.holderSessionId;
    } else {
      const seat0 = allSessions.find((s) => s.seat === 0);
      const seat1 = allSessions.find((s) => s.seat === 1);
      hubRelaySessionId = (seat0 || seat1)?.sessionId || null;
    }

    const seatPresenceOwner = new Map();
    for (const seat of seats) {
      const newestForSeat = allSessions.find((s) => s.seat === seat.seat);
      if (newestForSeat) {
        seatPresenceOwner.set(seat.seat, newestForSeat.sessionId);
      }
    }
    return { hubRelaySessionId, seatPresenceOwner };
  }

  getPresenceSummary(now = this.now()) {
    const meta = this.storage.getMeta();
    if (!meta) {
      return {
        hubId: '',
        householdId: 'hh-1',
        householdGen: 1,
        pairEpoch: '',
        seatRev: 0,
        hubSeatsSynced: true,
        hasRecoveryCode: false,
        stateRev: 0,
        lockEpoch: 0,
        hubRelaySessionId: null,
        lock: {
          locked: false,
          holderParentId: null,
          holderSessionId: null,
          holderSeat: null,
          holderDisplayName: null,
          lockEpoch: 0,
          expiresAt: null,
          reason: null,
        },
        seats: [],
      };
    }
    const seats = this.storage.listSeats();
    const editLock = this.storage.getEditLock();
    const lockActive = Boolean(
      editLock.holderParentId && (editLock.expiresAt === null || now < editLock.expiresAt)
    );
    const { hubRelaySessionId, seatPresenceOwner } = this._selectLeaders(seats, editLock);
    const holderSeatObj = lockActive
      ? seats.find((s) => s.parentId === editLock.holderParentId)
      : null;

    return {
      hubId: meta.hubId,
      householdId: meta.householdId,
      householdGen: meta.householdGen,
      pairEpoch: meta.pairEpoch || '',
      seatRev: meta.seatRev ?? 0,
      hubSeatsSynced: meta.hubSeatsSynced !== 0,
      hasRecoveryCode: Boolean(meta.recoveryHash),
      stateRev: meta.stateRev,
      lockEpoch: meta.lockEpoch,
      hubRelaySessionId,
      lock: {
        locked: lockActive,
        holderParentId: lockActive ? editLock.holderParentId : null,
        holderSessionId: lockActive ? editLock.holderSessionId : null,
        holderSeat: lockActive ? editLock.holderSeat : null,
        holderDisplayName: holderSeatObj?.displayName ?? null,
        lockEpoch: editLock.lockEpoch,
        expiresAt: lockActive ? editLock.expiresAt : null,
        reason: lockActive ? editLock.reason : null,
      },
      seats: seats.map((s) => {
        const count = Array.from(this.sessions.values()).filter(
          (ses) => ses.parentId === s.parentId
        ).length;
        return {
          seat: s.seat,
          parentId: s.parentId,
          displayName: s.displayName,
          role: s.role,
          hubSynced: Boolean(s.hubSynced),
          online: count > 0,
          editing: Boolean(lockActive && editLock.holderParentId === s.parentId),
          sessionCount: count,
          presenceOwnerSessionId: seatPresenceOwner.get(s.seat) || null,
        };
      }),
    };
  }

  getSnapshot(now = this.now()) {
    return this.storage.runTransaction(() => {
      this._expireLockIfNeeded(now);
      const meta = this.storage.getMeta();
      const entities = this.storage.listEntities();
      const safeMeta = meta
        ? {
            hubId: meta.hubId,
            householdId: meta.householdId,
            householdGen: meta.householdGen,
            pairEpoch: meta.pairEpoch || '',
            seatRev: meta.seatRev ?? 0,
            hubSeatsSynced: meta.hubSeatsSynced !== 0,
            hasRecoveryCode: Boolean(meta.recoveryHash),
            stateRev: meta.stateRev,
            lockEpoch: meta.lockEpoch,
            updatedAt: meta.updatedAt,
          }
        : {
            hubId: '',
            householdId: 'hh-1',
            householdGen: 1,
            pairEpoch: '',
            seatRev: 0,
            hubSeatsSynced: true,
            hasRecoveryCode: false,
            stateRev: 0,
            lockEpoch: 0,
            updatedAt: now,
          };
      return {
        meta: safeMeta,
        presence: this.getPresenceSummary(now),
        entities,
      };
    });
  }

  getEventsSince(sinceRev) {
    const rev = Number.isFinite(Number(sinceRev)) ? Math.max(0, Math.floor(Number(sinceRev))) : 0;
    const meta = this.storage.getMeta();
    const currentRev = meta?.stateRev ?? 0;
    const logs = this.storage.getRevLogsSince(rev);
    // If client fell too far behind pruned log, require full snapshot
    const oldestAvailable = logs.length > 0 ? logs[0].rev : currentRev + 1;
    const needsSnapshot = rev < currentRev && (logs.length === 0 || rev + 1 < oldestAvailable);
    return {
      currentRev,
      needsSnapshot,
      events: needsSnapshot ? [] : logs,
    };
  }

  authenticate(bearerToken) {
    if (!bearerToken || typeof bearerToken !== 'string') return null;
    const clean = bearerToken.replace(/^Bearer\s+/i, '').trim();
    if (!clean) return null;
    const hash = this.sha256Hex(clean);
    let found = null;
    const tokRow = this.storage.getTokenByHash?.(hash);
    if (tokRow) {
      const seat = this.storage.getSeatByParentId(tokRow.parentId);
      if (seat) found = seat;
    }
    if (!found) {
      const seats = this.storage.listSeats();
      found = seats.find((s) => s.tokenHash === hash) || null;
    }
    if (!found) return null;
    const meta = this.storage.getMeta();
    return {
      seat: found.seat,
      parentId: found.parentId,
      displayName: found.displayName,
      role: found.role,
      householdGen: meta?.householdGen ?? 1,
      pairEpoch: meta?.pairEpoch ?? '',
      hubCmdKey: meta?.hubCmdKey ?? '',
    };
  }

  getSessionStatus({ bearerToken, pairEpoch = '' }) {
    const meta = this.storage.getMeta();
    const auth = this.authenticate(bearerToken);
    const cleanEpoch = typeof pairEpoch === 'string' ? pairEpoch.trim() : '';
    if (!auth) {
      return {
        ok: false,
        status: 401,
        valid: false,
        reason: meta?.lastRevocationReason || 'seat_revoked',
        pairEpoch: meta?.pairEpoch || '',
        householdGen: meta?.householdGen ?? 1,
      };
    }
    if (cleanEpoch && meta?.pairEpoch && cleanEpoch !== meta.pairEpoch) {
      return {
        ok: false,
        status: 401,
        valid: false,
        reason: meta.lastRevocationReason || 'epoch_mismatch',
        pairEpoch: meta.pairEpoch,
        householdGen: meta.householdGen ?? 1,
      };
    }
    return {
      ok: true,
      status: 200,
      valid: true,
      seat: auth.seat,
      parentId: auth.parentId,
      displayName: auth.displayName,
      pairEpoch: meta?.pairEpoch || '',
      householdGen: meta?.householdGen ?? 1,
      hubCmdKey: meta?.hubCmdKey || '',
    };
  }

  /**
   * Authoritative hub pairing state transition relayed by EMQX Webhook / local Mosquitto bridge.
   */
  applyHubStateEvent({
    hubId,
    state,
    paired,
    pairEpoch = '',
    claimVerifier = '',
    seat0Hash = '',
  }) {
    const now = this.now();
    const cleanEpoch = typeof pairEpoch === 'string' ? pairEpoch.trim() : '';
    const cleanVerifier = typeof claimVerifier === 'string' ? claimVerifier.trim().toLowerCase() : '';
    const cleanSeat0Hash = typeof seat0Hash === 'string' ? seat0Hash.trim().toLowerCase() : '';
    const isUnpaired = state === 'unpaired' || (state !== 'paired' && paired === false);

    return this.storage.runTransaction(() => {
      const meta = this._ensureMeta(hubId);
      if (hubId && !meta.hubId) {
        meta.hubId = String(hubId).trim().toUpperCase();
      }

      if (isUnpaired) {
        const seats = this.storage.listSeats();
        if (cleanEpoch && meta.pairEpoch === cleanEpoch && seats.length === 0) {
          this.storage.setMeta(meta);
          return {
            ok: true,
            status: 200,
            action: 'noop',
            pairEpoch: meta.pairEpoch,
            revokedParentIds: [],
          };
        }
        const revokedParentIds = seats.map((s) => s.parentId);
        for (const s of seats) this.storage.deleteSeat(s.seat);
        this.storage.clearTokens?.();
        this.storage.clearInvites();
        this.storage.clearLinkCodes?.();
        this._revokeSeatsAndTokens(revokedParentIds);
        // Preserve entities ONLY if the owner explicitly armed a Household Recovery Code;
        // zero seats exist so entities remain inaccessible unless Recovery Code matches on /bootstrap.
        if (!meta.recoveryHash) {
          this._clearHouseholdEntitiesAndLogs(true, meta);
          meta.stateRev = 0;
        }
        meta.pairEpoch = cleanEpoch || meta.pairEpoch;
        meta.claimVerifier = '';
        meta.seat0Hash = '';
        meta.hubCmdKey = '';
        meta.seatRev = 0;
        meta.hubSeatsSynced = 1;
        meta.lastRevocationReason = 'hub_reset';
        meta.householdGen += 1;
        meta.lockEpoch = 0;
        meta.updatedAt = now;
        this.storage.setMeta(meta);
        this.storage.setEditLock({
          holderParentId: null,
          holderSessionId: null,
          holderSeat: null,
          lockEpoch: 0,
          acquiredAt: null,
          expiresAt: null,
          maxIdleUntil: null,
          reason: null,
        });
        return {
          ok: true,
          status: 200,
          action: 'reset',
          reason: 'hub_reset',
          pairEpoch: meta.pairEpoch,
          householdGen: meta.householdGen,
          revokedParentIds,
          presence: this.getPresenceSummary(now),
        };
      }

      // Paired state attestation from hub (carries claim_verifier + seat0_hash for /bootstrap check).
      if (cleanEpoch) meta.pairEpoch = cleanEpoch;
      if (cleanVerifier) meta.claimVerifier = cleanVerifier;
      if (cleanSeat0Hash) meta.seat0Hash = cleanSeat0Hash;
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      return {
        ok: true,
        status: 200,
        action: 'attested',
        pairEpoch: meta.pairEpoch,
        revokedParentIds: [],
      };
    });
  }

  /**
   * Seat 0 bootstrap (first pair, or reclaim on physical Pair QR, or idempotent recovery).
   */
  bootstrapPrimary({
    hubId,
    householdId = 'hh-1',
    householdGen = 1,
    parentId,
    displayName = 'Companion Phone',
    initialSnapshot = null,
    reclaim = false,
    resetEntities = false,
    verifiedClaim = false,
    bearerToken = null,
    pairEpoch = '',
    hubCmdKey = '',
    recoveryCode = '',
    requireHubAttestation = false,
  }) {
    const pid = typeof parentId === 'string' ? parentId.trim() : '';
    if (!pid) {
      return { ok: false, status: 400, reason: 'missing_parent_id' };
    }
    const cleanEpoch = typeof pairEpoch === 'string' ? pairEpoch.trim() : '';
    const cleanCmdKey = typeof hubCmdKey === 'string' ? hubCmdKey.trim().toLowerCase() : '';
    const cleanRecovery = typeof recoveryCode === 'string' ? recoveryCode.trim() : '';
    const now = this.now();

    return this.storage.runTransaction(() => {
      const meta = this._ensureMeta(hubId, householdId, householdGen);
      if (hubId && !meta.hubId) {
        meta.hubId = String(hubId).trim().toUpperCase();
        this.storage.setMeta(meta);
      }

      // Cryptographic Hub Attestation Check:
      // Whenever the Hub has published claimVerifier (via EMQX/Mosquitto bridge) OR the worker requires
      // attestation for a v2 claim, verify sha256("verify:" + hubCmdKey) === meta.claimVerifier.
      const mustVerifyProof = Boolean(meta.claimVerifier) || Boolean(requireHubAttestation && cleanEpoch);
      if (mustVerifyProof) {
        if (!meta.claimVerifier || (cleanEpoch && meta.pairEpoch && cleanEpoch !== meta.pairEpoch)) {
          return {
            ok: false,
            status: 409,
            reason: 'awaiting_hub_attestation',
            retryAfterMs: 300,
          };
        }
        if (!cleanCmdKey || deriveClaimVerifier(cleanCmdKey) !== meta.claimVerifier) {
          return { ok: false, status: 403, reason: 'invalid_claim_proof' };
        }
        if (meta.seat0Hash && computeSeatHash(pid) !== meta.seat0Hash) {
          return { ok: false, status: 403, reason: 'invalid_claim_proof' };
        }
      }

      const seat0 = this.storage.getSeat(0);
      const cleanName = sanitizeDisplayName(displayName, 'Companion Phone');

      const recoveryMatches = Boolean(
        cleanRecovery &&
          meta.recoveryHash &&
          hashRecoveryCode(meta.hubId || hubId, cleanRecovery) === meta.recoveryHash
      );
      if (cleanRecovery && meta.recoveryHash && !recoveryMatches) {
        return { ok: false, status: 403, reason: 'invalid_recovery_code' };
      }

      if (!seat0) {
        // Zero-leak guarantee: if stale recovery-sealed entities survived a hub reset and the
        // new claim does NOT present the valid Recovery Code, wipe them before creating Seat 0.
        if (!recoveryMatches && (this.storage.listEntities().length > 0 || meta.recoveryHash)) {
          this._clearHouseholdEntitiesAndLogs(true, meta);
          meta.stateRev = 0;
        }
        const { authToken, tokenHash } = this._issueTokenForSeat(0, pid, cleanName, now);
        this.storage.upsertSeat({
          seat: 0,
          parentId: pid,
          displayName: cleanName,
          role: 'primary',
          tokenHash,
          hubSynced: 1,
          joinedAt: now,
        });
        if (cleanEpoch) meta.pairEpoch = cleanEpoch;
        if (cleanCmdKey) meta.hubCmdKey = cleanCmdKey;
        meta.lastRevocationReason = '';
        meta.seatRev = 0;
        meta.hubSeatsSynced = 1;
        if (householdGen && householdGen > meta.householdGen) {
          meta.householdGen = Math.floor(householdGen);
        }
        if (initialSnapshot && meta.stateRev === 0) {
          this._applySnapshotEntities(initialSnapshot, pid, 1, now);
          meta.stateRev = 1;
        } else if (meta.stateRev === 0) {
          meta.stateRev = 1;
        }
        meta.updatedAt = now;
        this.storage.setMeta(meta);
        return {
          ok: true,
          status: 200,
          seat: 0,
          parentId: pid,
          displayName: cleanName,
          authToken,
          householdGen: meta.householdGen,
          pairEpoch: meta.pairEpoch || '',
          hubCmdKey: meta.hubCmdKey || '',
          hasRecoveryCode: Boolean(meta.recoveryHash),
          recovered: recoveryMatches,
          snapshot: this.getSnapshot(now),
        };
      }

      const epochChanged = Boolean(cleanEpoch && meta.pairEpoch && cleanEpoch !== meta.pairEpoch);
      if (seat0.parentId === pid && !epochChanged) {
        const authByTokenTable = bearerToken && this.storage.getTokenByHash?.(this.sha256Hex(bearerToken));
        const authMatch =
          Boolean(authByTokenTable && authByTokenTable.parentId === pid) ||
          Boolean(bearerToken && this.sha256Hex(bearerToken) === seat0.tokenHash);
        if (!authMatch && !verifiedClaim && !reclaim && !cleanCmdKey) {
          return { ok: false, status: 401, reason: 'auth_required' };
        }
        let issuedToken = null;
        if (!authMatch && (verifiedClaim || reclaim || cleanCmdKey)) {
          const issued = this._issueTokenForSeat(0, pid, cleanName, now);
          issuedToken = issued.authToken;
          seat0.tokenHash = issued.tokenHash;
        }
        if (cleanCmdKey) meta.hubCmdKey = cleanCmdKey;
        if (cleanEpoch) meta.pairEpoch = cleanEpoch;
        meta.lastRevocationReason = '';
        seat0.displayName = cleanName;
        this.storage.upsertSeat(seat0);
        if (initialSnapshot && meta.stateRev <= 1 && this.storage.listEntities().length === 0) {
          meta.stateRev += 1;
          this._applySnapshotEntities(initialSnapshot, pid, meta.stateRev, now);
        }
        meta.updatedAt = now;
        this.storage.setMeta(meta);
        return {
          ok: true,
          status: 200,
          seat: 0,
          parentId: pid,
          displayName: cleanName,
          ...(issuedToken ? { authToken: issuedToken } : {}),
          householdGen: meta.householdGen,
          pairEpoch: meta.pairEpoch || '',
          hubCmdKey: meta.hubCmdKey || '',
          hasRecoveryCode: Boolean(meta.recoveryHash),
          snapshot: this.getSnapshot(now),
        };
      }

      if (!reclaim && !epochChanged) {
        return { ok: false, status: 409, reason: 'already_paired' };
      }

      // Physical Pair QR reclaim replaces Seat 0, removes Seat 1, revokes prior tokens, and rotates fencing.
      const prevSeats = this.storage.listSeats();
      const revokedParentIds = prevSeats
        .map((s) => s.parentId)
        .filter((id) => Boolean(id) && id !== pid);
      if (this.storage.getSeat(1)) {
        this.storage.deleteSeat(1);
      }
      this.storage.clearInvites();
      this.storage.clearLinkCodes?.();
      this._revokeSeatsAndTokens(prevSeats.map((s) => s.parentId));

      const { authToken, tokenHash } = this._issueTokenForSeat(0, pid, cleanName, now);
      this.storage.upsertSeat({
        seat: 0,
        parentId: pid,
        displayName: cleanName,
        role: 'primary',
        tokenHash,
        hubSynced: 1,
        joinedAt: now,
      });
      meta.lockEpoch += 1;
      // Zero-leak hard rule: wipe entities unless explicit legacy resetEntities=false w/o v2 OR valid Recovery Code.
      const shouldWipeEntities = recoveryMatches ? false : Boolean(resetEntities || cleanEpoch || cleanCmdKey);
      if (shouldWipeEntities) {
        this._clearHouseholdEntitiesAndLogs(true, meta);
        meta.stateRev = 0;
        if (initialSnapshot) {
          this._applySnapshotEntities(initialSnapshot, pid, 1, now, false);
          meta.stateRev = 1;
        }
        meta.householdGen = Math.max(meta.householdGen + 1, Math.floor(householdGen || 1));
      } else if (householdGen && householdGen > meta.householdGen) {
        meta.householdGen = Math.floor(householdGen);
      }
      if (cleanEpoch) meta.pairEpoch = cleanEpoch;
      if (cleanCmdKey) meta.hubCmdKey = cleanCmdKey;
      meta.lastRevocationReason = '';
      meta.seatRev = 0;
      meta.hubSeatsSynced = 1;
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      this.storage.setEditLock({
        holderParentId: null,
        holderSessionId: null,
        holderSeat: null,
        lockEpoch: meta.lockEpoch,
        acquiredAt: null,
        expiresAt: null,
        maxIdleUntil: null,
        reason: null,
      });
      return {
        ok: true,
        status: 200,
        seat: 0,
        reclaimed: true,
        recovered: recoveryMatches,
        revokedParentIds,
        parentId: pid,
        displayName: cleanName,
        authToken,
        householdGen: meta.householdGen,
        pairEpoch: meta.pairEpoch || '',
        hubCmdKey: meta.hubCmdKey || '',
        hasRecoveryCode: Boolean(meta.recoveryHash),
        snapshot: this.getSnapshot(now),
      };
    });
  }

  createInvite({ actorParentId, ttlMs = DEFAULT_INVITE_TTL_MS }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const seat0 = this.storage.getSeat(0);
      if (!meta || !seat0) {
        return { ok: false, status: 404, reason: 'not_paired' };
      }
      if (seat0.parentId !== actorParentId) {
        return { ok: false, status: 403, reason: 'not_primary' };
      }
      if (this.storage.getSeat(1)) {
        return { ok: false, status: 409, reason: 'household_full' };
      }
      this.storage.pruneExpiredInvites(now);
      this.storage.clearInvites();
      const nonce = this.randomHex(3); // 6 hex chars — matches Hub m_coparentNonce
      const boundedTtl = Math.max(30_000, Math.min(3_600_000, Math.floor(ttlMs || DEFAULT_INVITE_TTL_MS)));
      const expiresAt = now + boundedTtl;
      this.storage.setInvite({
        nonce,
        targetSeat: 1,
        createdByParentId: actorParentId,
        expiresAt,
      });
      return {
        ok: true,
        status: 200,
        inviteNonce: nonce,
        expiresAt,
        householdGen: meta.householdGen,
        pairEpoch: meta.pairEpoch || '',
        hubId: meta.hubId,
      };
    });
  }

  joinCoParent({
    inviteNonce,
    parentId,
    displayName = 'Co-Parent',
    householdGen = 0,
    pairEpoch = '',
    bearerToken = null,
  }) {
    const pid = typeof parentId === 'string' ? parentId.trim() : '';
    const nonce = typeof inviteNonce === 'string' ? inviteNonce.trim().toLowerCase() : '';
    const cleanEpoch = typeof pairEpoch === 'string' ? pairEpoch.trim() : '';
    if (!pid) return { ok: false, status: 400, reason: 'missing_parent_id' };
    const now = this.now();

    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const seat0 = this.storage.getSeat(0);
      if (!meta || !seat0) {
        return { ok: false, status: 404, reason: 'not_paired' };
      }
      if (cleanEpoch && meta.pairEpoch && cleanEpoch !== meta.pairEpoch) {
        return { ok: false, status: 409, reason: 'epoch_mismatch' };
      }
      if (householdGen && Number(householdGen) !== meta.householdGen) {
        return { ok: false, status: 409, reason: 'stale_household_gen' };
      }
      if (seat0.parentId === pid) {
        return { ok: false, status: 409, reason: 'already_primary' };
      }

      const existingSeat1 = this.storage.getSeat(1);
      if (existingSeat1) {
        if (
          existingSeat1.parentId === pid &&
          bearerToken &&
          (this.sha256Hex(bearerToken) === existingSeat1.tokenHash ||
            this.storage.getTokenByHash?.(this.sha256Hex(bearerToken))?.parentId === pid)
        ) {
          return {
            ok: true,
            status: 200,
            seat: 1,
            parentId: pid,
            displayName: existingSeat1.displayName,
            householdGen: meta.householdGen,
            pairEpoch: meta.pairEpoch || '',
            hubCmdKey: meta.hubCmdKey || '',
            snapshot: this.getSnapshot(now),
          };
        }
        return { ok: false, status: 409, reason: 'household_full' };
      }

      this.storage.pruneExpiredInvites(now);
      const invite = nonce ? this.storage.getInvite(nonce) : null;
      if (!invite || invite.expiresAt <= now) {
        return { ok: false, status: 403, reason: 'invalid_nonce' };
      }

      this.storage.deleteInvite(nonce);
      const cleanName = sanitizeDisplayName(displayName, 'Co-Parent');
      const { authToken, tokenHash } = this._issueTokenForSeat(1, pid, cleanName, now);
      this.storage.upsertSeat({
        seat: 1,
        parentId: pid,
        displayName: cleanName,
        role: 'coparent',
        tokenHash,
        hubSynced: 0,
        joinedAt: now,
      });
      meta.seatRev = (meta.seatRev ?? 0) + 1;
      meta.hubSeatsSynced = 0;
      meta.updatedAt = now;
      this.storage.setMeta(meta);

      return {
        ok: true,
        status: 200,
        seat: 1,
        parentId: pid,
        displayName: cleanName,
        authToken,
        householdGen: meta.householdGen,
        pairEpoch: meta.pairEpoch || '',
        hubCmdKey: meta.hubCmdKey || '',
        seatRev: meta.seatRev,
        snapshot: this.getSnapshot(now),
      };
    });
  }

  /**
   * Primary-authenticated enrollment when Seat 1 joined physically at the Hub QR
   * via a Hub-minted nonce while Primary was online (or reconnects).
   */
  enrollPhysicalCoParent({ actorParentId, coParentId, displayName = 'Co-Parent' }) {
    const pid = typeof coParentId === 'string' ? coParentId.trim() : '';
    if (!pid) return { ok: false, status: 400, reason: 'missing_parent_id' };
    const now = this.now();
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const seat0 = this.storage.getSeat(0);
      if (!meta || !seat0) return { ok: false, status: 404, reason: 'not_paired' };
      if (seat0.parentId !== actorParentId) return { ok: false, status: 403, reason: 'not_primary' };
      if (pid === seat0.parentId) return { ok: false, status: 409, reason: 'already_primary' };
      const existingSeat1 = this.storage.getSeat(1);
      if (existingSeat1 && existingSeat1.parentId !== pid) {
        return { ok: false, status: 409, reason: 'household_full' };
      }
      const cleanName = sanitizeDisplayName(displayName, 'Co-Parent');
      const { authToken, tokenHash } = this._issueTokenForSeat(1, pid, cleanName, now);
      this.storage.upsertSeat({
        seat: 1,
        parentId: pid,
        displayName: cleanName,
        role: 'coparent',
        tokenHash,
        hubSynced: 1,
        joinedAt: existingSeat1?.joinedAt ?? now,
      });
      meta.seatRev = (meta.seatRev ?? 0) + 1;
      meta.hubSeatsSynced = 1;
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      return {
        ok: true,
        status: 200,
        seat: 1,
        parentId: pid,
        displayName: cleanName,
        authToken,
        householdGen: meta.householdGen,
        pairEpoch: meta.pairEpoch || '',
        hubCmdKey: meta.hubCmdKey || '',
      };
    });
  }

  markSeat1HubSynced(ackedSeatRev = null) {
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const seat1 = this.storage.getSeat(1);
      if (seat1) {
        seat1.hubSynced = 1;
        this.storage.upsertSeat(seat1);
      }
      if (meta && (ackedSeatRev === null || ackedSeatRev === undefined || Number(ackedSeatRev) >= (meta.seatRev ?? 0))) {
        meta.hubSeatsSynced = 1;
        this.storage.setMeta(meta);
      }
      return Boolean(seat1 || meta);
    });
  }

  generateRecoveryCode({ actorParentId }) {
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const seat0 = this.storage.getSeat(0);
      if (!meta || !seat0) return { ok: false, status: 404, reason: 'not_paired' };
      if (seat0.parentId !== actorParentId) return { ok: false, status: 403, reason: 'not_primary' };
      const rawBytes = this.randomHex(6).toUpperCase();
      // Map hex -> safe alphanumeric string (12 chars)
      const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let chars = '';
      for (let i = 0; i < 12; i++) {
        const byte = parseInt(rawBytes.slice(i % 6 * 2, (i % 6) * 2 + 2), 16) ^ (i * 17);
        chars += alphabet[byte % alphabet.length];
      }
      const code = formatRecoveryCode(chars);
      meta.recoveryHash = hashRecoveryCode(meta.hubId, code);
      meta.updatedAt = this.now();
      this.storage.setMeta(meta);
      return {
        ok: true,
        status: 200,
        recoveryCode: code,
        hasRecoveryCode: true,
        presence: this.getPresenceSummary(),
      };
    });
  }

  createSurfaceLink({ actorParentId, ttlMs = 60_000 }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const actor = this.storage.getSeatByParentId(actorParentId);
      if (!meta || !actor) return { ok: false, status: 403, reason: 'seat_not_found' };
      this.storage.pruneExpiredLinkCodes?.(now);
      const code = this.randomHex(4).toUpperCase(); // 8-char single-use link code
      const bounded = Math.max(15_000, Math.min(300_000, Math.floor(ttlMs || 60_000)));
      const expiresAt = now + bounded;
      this.storage.setLinkCode?.({
        code,
        seat: actor.seat,
        parentId: actor.parentId,
        expiresAt,
      });
      return {
        ok: true,
        status: 200,
        code,
        expiresAt,
        hubId: meta.hubId,
        pairEpoch: meta.pairEpoch || '',
      };
    });
  }

  redeemSurfaceLink({ code, deviceLabel = 'Home Screen App' }) {
    const clean = typeof code === 'string' ? code.trim().toUpperCase() : '';
    if (!clean) return { ok: false, status: 400, reason: 'missing_code' };
    const now = this.now();
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      if (!meta) return { ok: false, status: 404, reason: 'not_paired' };
      this.storage.pruneExpiredLinkCodes?.(now);
      const link = this.storage.getLinkCode?.(clean);
      if (!link || link.expiresAt <= now) {
        return { ok: false, status: 403, reason: 'invalid_link_code' };
      }
      this.storage.deleteLinkCode?.(clean);
      const seat = this.storage.getSeatByParentId(link.parentId);
      if (!seat) return { ok: false, status: 404, reason: 'seat_not_found' };
      const { authToken } = this._issueTokenForSeat(seat.seat, seat.parentId, deviceLabel, now);
      return {
        ok: true,
        status: 200,
        seat: seat.seat,
        parentId: seat.parentId,
        displayName: seat.displayName,
        authToken,
        householdGen: meta.householdGen,
        pairEpoch: meta.pairEpoch || '',
        hubCmdKey: meta.hubCmdKey || '',
        snapshot: this.getSnapshot(now),
      };
    });
  }

  unpairAll({ actorParentId }) {
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const actor = this.storage.getSeatByParentId(actorParentId);
      if (!meta || !actor) {
        return { ok: false, status: 403, reason: 'seat_not_found' };
      }
      if (actor.seat !== 0) {
        return { ok: false, status: 403, reason: 'not_primary' };
      }
      const tombstone =
        meta.pairEpoch && meta.hubCmdKey
          ? {
              hub_id: meta.hubId,
              revoked_pair_epoch: meta.pairEpoch,
              sig: computeRevocationSig(meta.hubCmdKey, meta.hubId, meta.pairEpoch),
            }
          : null;
      const out = this.resetHouseholdGeneration({
        newHouseholdGen: meta.householdGen + 1,
        revocationReason: 'unpaired',
      });
      return {
        ...out,
        reason: 'unpaired',
        revocationTombstone: tombstone,
      };
    });
  }

  updateSeatName({ parentId, displayName }) {
    const clean = sanitizeDisplayName(displayName, '');
    if (!clean) return { ok: false, status: 400, reason: 'empty_name' };
    return this.storage.runTransaction(() => {
      const seat = this.storage.getSeatByParentId(parentId);
      if (!seat) return { ok: false, status: 404, reason: 'seat_not_found' };
      seat.displayName = clean;
      this.storage.upsertSeat(seat);
      return { ok: true, status: 200, seat: seat.seat, displayName: clean, presence: this.getPresenceSummary() };
    });
  }

  connectSession({ parentId, sessionId }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const seat = this.storage.getSeatByParentId(parentId);
      if (!seat) return { ok: false, status: 403, reason: 'seat_not_found' };
      this._expireLockIfNeeded(now);
      this.sessions.set(sessionId, {
        sessionId,
        parentId,
        seat: seat.seat,
        connectedAt: now,
      });
      const lock = this.storage.getEditLock();
      // If holder reconnected within 10s grace window, restore full 60s TTL.
      if (lock.holderParentId === parentId && lock.holderSessionId === sessionId && lock.expiresAt !== null) {
        const nextExp = Math.min(now + EDIT_LOCK_TTL_MS, lock.maxIdleUntil ?? now + EDIT_LOCK_MAX_IDLE_MS);
        if (nextExp > lock.expiresAt) {
          lock.expiresAt = nextExp;
          this.storage.setEditLock(lock);
        }
      }
      return {
        ok: true,
        presence: this.getPresenceSummary(now),
      };
    });
  }

  disconnectSession({ parentId, sessionId }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      this.sessions.delete(sessionId);
      let graceArmedUntil = null;
      const lock = this.storage.getEditLock();
      if (lock.holderParentId === parentId && lock.holderSessionId === sessionId) {
        const graceExpiry = now + EDIT_LOCK_DISCONNECT_GRACE_MS;
        lock.expiresAt = lock.expiresAt ? Math.min(lock.expiresAt, graceExpiry) : graceExpiry;
        this.storage.setEditLock(lock);
        graceArmedUntil = lock.expiresAt;
      }
      return {
        ok: true,
        graceArmedUntil,
        presence: this.getPresenceSummary(now),
      };
    });
  }

  acquireLock({ parentId, sessionId, reason = 'edit' }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const seat = this.storage.getSeatByParentId(parentId);
      if (!seat) return { ok: false, status: 403, reason: 'seat_not_found' };
      const meta = this.storage.getMeta();
      if (!meta) return { ok: false, status: 404, reason: 'not_paired' };

      const expiredEvt = this._expireLockIfNeeded(now);
      const lock = this.storage.getEditLock();

      if (lock.holderParentId) {
        if (lock.holderParentId === parentId && lock.holderSessionId === sessionId) {
          const maxIdle = lock.maxIdleUntil ?? lock.acquiredAt + EDIT_LOCK_MAX_IDLE_MS;
          if (now >= maxIdle) {
            // Re-acquiring past max idle bumps epoch so stale requests cannot linger.
            meta.lockEpoch += 1;
            this.storage.setMeta(meta);
            const next = {
              holderParentId: parentId,
              holderSessionId: sessionId,
              holderSeat: seat.seat,
              lockEpoch: meta.lockEpoch,
              acquiredAt: now,
              expiresAt: now + EDIT_LOCK_TTL_MS,
              maxIdleUntil: now + EDIT_LOCK_MAX_IDLE_MS,
              reason: String(reason || 'edit').slice(0, 64),
            };
            this.storage.setEditLock(next);
            return {
              ok: true,
              status: 200,
              lockEpoch: next.lockEpoch,
              expiresAt: next.expiresAt,
              stateRev: meta.stateRev,
              presence: this.getPresenceSummary(now),
              expiredEvt,
            };
          }
          lock.expiresAt = Math.min(now + EDIT_LOCK_TTL_MS, maxIdle);
          lock.reason = String(reason || lock.reason || 'edit').slice(0, 64);
          this.storage.setEditLock(lock);
          return {
            ok: true,
            status: 200,
            lockEpoch: lock.lockEpoch,
            expiresAt: lock.expiresAt,
            stateRev: meta.stateRev,
            presence: this.getPresenceSummary(now),
            expiredEvt,
          };
        }
        const holderSeat = this.storage.getSeatByParentId(lock.holderParentId);
        return {
          ok: false,
          status: 409,
          reason: 'lock_held_by_peer',
          holderParentId: lock.holderParentId,
          holderSeat: lock.holderSeat,
          holderDisplayName: holderSeat?.displayName || 'Co-Parent',
          lockEpoch: lock.lockEpoch,
          expiresAt: lock.expiresAt,
          presence: this.getPresenceSummary(now),
        };
      }

      meta.lockEpoch += 1;
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      const granted = {
        holderParentId: parentId,
        holderSessionId: sessionId,
        holderSeat: seat.seat,
        lockEpoch: meta.lockEpoch,
        acquiredAt: now,
        expiresAt: now + EDIT_LOCK_TTL_MS,
        maxIdleUntil: now + EDIT_LOCK_MAX_IDLE_MS,
        reason: String(reason || 'edit').slice(0, 64),
      };
      this.storage.setEditLock(granted);
      return {
        ok: true,
        status: 200,
        lockEpoch: granted.lockEpoch,
        expiresAt: granted.expiresAt,
        stateRev: meta.stateRev,
        presence: this.getPresenceSummary(now),
        expiredEvt,
      };
    });
  }

  heartbeatLock({ parentId, sessionId, lockEpoch }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const expiredEvt = this._expireLockIfNeeded(now);
      const lock = this.storage.getEditLock();
      if (
        !lock.holderParentId ||
        lock.holderParentId !== parentId ||
        lock.holderSessionId !== sessionId ||
        Number(lockEpoch) !== lock.lockEpoch
      ) {
        return { ok: false, status: 409, reason: 'not_lock_holder', expiredEvt };
      }
      const maxIdle = lock.maxIdleUntil ?? lock.acquiredAt + EDIT_LOCK_MAX_IDLE_MS;
      if (now >= maxIdle) {
        return { ok: false, status: 409, reason: 'max_idle_reached', expiredEvt };
      }
      lock.expiresAt = Math.min(now + EDIT_LOCK_TTL_MS, maxIdle);
      this.storage.setEditLock(lock);
      return {
        ok: true,
        status: 200,
        lockEpoch: lock.lockEpoch,
        expiresAt: lock.expiresAt,
      };
    });
  }

  releaseLock({ parentId, sessionId, lockEpoch }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const lock = this.storage.getEditLock();
      if (!lock.holderParentId) {
        return { ok: true, status: 200, alreadyReleased: true, presence: this.getPresenceSummary(now) };
      }
      if (
        lock.holderParentId !== parentId ||
        lock.holderSessionId !== sessionId ||
        (lockEpoch !== undefined && Number(lockEpoch) !== lock.lockEpoch)
      ) {
        return { ok: false, status: 403, reason: 'not_lock_holder' };
      }
      this.storage.setEditLock({
        holderParentId: null,
        holderSessionId: null,
        holderSeat: null,
        lockEpoch: lock.lockEpoch,
        acquiredAt: null,
        expiresAt: null,
        maxIdleUntil: null,
        reason: null,
      });
      return { ok: true, status: 200, lockEpoch: lock.lockEpoch, presence: this.getPresenceSummary(now) };
    });
  }

  takeoverLock({ parentId, sessionId, reason = 'takeover' }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const seat = this.storage.getSeatByParentId(parentId);
      if (!seat) return { ok: false, status: 403, reason: 'seat_not_found' };
      const meta = this.storage.getMeta();
      if (!meta) return { ok: false, status: 404, reason: 'not_paired' };

      const prev = this.storage.getEditLock();
      meta.lockEpoch += 1;
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      const next = {
        holderParentId: parentId,
        holderSessionId: sessionId,
        holderSeat: seat.seat,
        lockEpoch: meta.lockEpoch,
        acquiredAt: now,
        expiresAt: now + EDIT_LOCK_TTL_MS,
        maxIdleUntil: now + EDIT_LOCK_MAX_IDLE_MS,
        reason: String(reason || 'takeover').slice(0, 64),
      };
      this.storage.setEditLock(next);

      return {
        ok: true,
        status: 200,
        lockEpoch: next.lockEpoch,
        expiresAt: next.expiresAt,
        stateRev: meta.stateRev,
        revokedHolder:
          prev.holderParentId && (prev.holderParentId !== parentId || prev.holderSessionId !== sessionId)
            ? {
                parentId: prev.holderParentId,
                sessionId: prev.holderSessionId,
                byDisplayName: seat.displayName,
                newLockEpoch: next.lockEpoch,
              }
            : null,
        presence: this.getPresenceSummary(now),
      };
    });
  }

  checkAlarm(now = this.now()) {
    return this.storage.runTransaction(() => {
      this.storage.pruneExpiredInvites(now);
      const evt = this._expireLockIfNeeded(now);
      return {
        expiredEvt: evt,
        presence: this.getPresenceSummary(now),
      };
    });
  }

  nextAlarmAt(now = this.now()) {
    const lock = this.storage.getEditLock();
    if (lock.holderParentId && lock.expiresAt && lock.expiresAt > now) {
      return lock.expiresAt;
    }
    return null;
  }

  commitOp({ parentId, sessionId, lockEpoch, baseStateRev, op }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const seat = this.storage.getSeatByParentId(parentId);
      if (!seat) return { ok: false, status: 403, reason: 'seat_not_found' };
      const meta = this.storage.getMeta();
      if (!meta) return { ok: false, status: 404, reason: 'not_paired' };

      const expiredEvt = this._expireLockIfNeeded(now);
      const lock = this.storage.getEditLock();

      if (!lock.holderParentId || lock.holderParentId !== parentId || lock.holderSessionId !== sessionId) {
        return {
          ok: false,
          status: 403,
          reason: 'not_lock_holder',
          lockEpoch: meta.lockEpoch,
          stateRev: meta.stateRev,
          expiredEvt,
        };
      }
      if (Number(lockEpoch) !== lock.lockEpoch) {
        return {
          ok: false,
          status: 409,
          reason: 'stale_lock_epoch',
          lockEpoch: lock.lockEpoch,
          stateRev: meta.stateRev,
        };
      }
      if (Number(baseStateRev) !== meta.stateRev) {
        return {
          ok: false,
          status: 409,
          reason: 'stale_state_rev',
          lockEpoch: lock.lockEpoch,
          stateRev: meta.stateRev,
        };
      }

      const delta = { upserts: [], deletes: [] };
      const nextRev = meta.stateRev + 1;

      const applySingleOp = (single) => {
        if (!single || typeof single !== 'object') {
          throw new Error('invalid_op');
        }
        if (single.type === 'UPSERT_ENTITY') {
          if (!VALID_ENTITY_TYPES.has(single.entityType) || !single.entityId) {
            throw new Error('invalid_entity');
          }
          const row = {
            entityType: single.entityType,
            entityId: String(single.entityId),
            payload: cloneJson(single.payload),
            rev: nextRev,
            updatedAt: now,
            updatedByParentId: parentId,
          };
          this.storage.upsertEntity(row);
          delta.upserts.push(row);
        } else if (single.type === 'DELETE_ENTITY') {
          if (!VALID_ENTITY_TYPES.has(single.entityType) || !single.entityId) {
            throw new Error('invalid_entity');
          }
          this.storage.deleteEntity(single.entityType, String(single.entityId));
          delta.deletes.push({ entityType: single.entityType, entityId: String(single.entityId) });
        } else if (single.type === 'REPLACE_SNAPSHOT') {
          const applied = this._applySnapshotEntities(single.snapshot, parentId, nextRev, now, true);
          delta.upserts.push(...applied.upserts);
          delta.deletes.push(...applied.deletes);
        } else {
          throw new Error('unsupported_op_type');
        }
      };

      try {
        if (op?.type === 'BATCH' && Array.isArray(op.ops)) {
          for (const sub of op.ops) applySingleOp(sub);
        } else {
          applySingleOp(op);
        }
      } catch (err) {
        return { ok: false, status: 400, reason: err instanceof Error ? err.message : 'bad_op' };
      }

      meta.stateRev = nextRev;
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      // Slide edit lock TTL forward on successful write
      const maxIdle = lock.maxIdleUntil ?? lock.acquiredAt + EDIT_LOCK_MAX_IDLE_MS;
      lock.expiresAt = Math.min(now + EDIT_LOCK_TTL_MS, maxIdle);
      this.storage.setEditLock(lock);

      const logEntry = {
        rev: nextRev,
        opType: op.type,
        actorParentId: parentId,
        lockEpoch: lock.lockEpoch,
        delta,
        createdAt: now,
      };
      this.storage.appendRevLog(logEntry);
      if (nextRev > REV_LOG_RETENTION) {
        this.storage.pruneRevLogsBefore(nextRev - REV_LOG_RETENTION);
      }

      return {
        ok: true,
        status: 200,
        stateRev: nextRev,
        lockEpoch: lock.lockEpoch,
        expiresAt: lock.expiresAt,
        delta,
        event: logEntry,
      };
    });
  }

  _applySnapshotEntities(snapshot, parentId, rev, now, diffDeletes = false) {
    const desired = [];
    if (!snapshot || typeof snapshot !== 'object') {
      return { upserts: [], deletes: [] };
    }
    const pushIf = (entityType, entityId, payload) => {
      if (!entityId || payload === undefined || payload === null) return;
      desired.push({
        entityType,
        entityId: String(entityId),
        payload: cloneJson(payload),
        rev,
        updatedAt: now,
        updatedByParentId: parentId,
      });
    };

    for (const c of snapshot.children || []) {
      if (c?.id) pushIf('child', c.id, c);
    }
    for (const t of snapshot.tasks || []) {
      if (t?.id) pushIf('task', t.id, t);
    }
    for (const b of snapshot.bands || []) {
      if (b?.uid) pushIf('band', b.uid, b);
    }
    for (const e of snapshot.executions || []) {
      if (e?.executionId) pushIf('execution', e.executionId, e);
    }
    for (const l of snapshot.ledgers || []) {
      if (l?.childId) pushIf('ledger', l.childId, l);
    }
    for (const [childId, rows] of Object.entries(snapshot.milestonesByChildId || {})) {
      if (childId && Array.isArray(rows)) {
        pushIf('milestone', childId, { childId, rows });
      }
    }
    if (snapshot.weekendBoss) {
      pushIf('boss', 'current', snapshot.weekendBoss);
    }
    for (const cp of snapshot.coachProfiles || []) {
      if (cp?.childId) pushIf('coach_profile', cp.childId, cp);
    }
    for (const pk of snapshot.coachPacks || []) {
      const pkId = pk?.id || pk?.packId;
      if (pkId) pushIf('coach_pack', pkId, pk);
    }
    for (const [childId, focus] of Object.entries(snapshot.coachFocusByChildId || {})) {
      if (childId && focus) pushIf('coach_focus', childId, focus);
    }
    for (const [childId, insight] of Object.entries(snapshot.coachInsightByChildId || {})) {
      if (childId && insight) pushIf('coach_insight', childId, insight);
    }
    if (snapshot.settings) {
      pushIf('settings', 'household', snapshot.settings);
    }

    const deletes = [];
    if (diffDeletes) {
      const keep = new Set(desired.map((d) => `${d.entityType}:${d.entityId}`));
      for (const old of this.storage.listEntities()) {
        if (!keep.has(`${old.entityType}:${old.entityId}`)) {
          this.storage.deleteEntity(old.entityType, old.entityId);
          deletes.push({ entityType: old.entityType, entityId: old.entityId });
        }
      }
    }
    for (const row of desired) {
      this.storage.upsertEntity(row);
    }
    return { upserts: desired, deletes };
  }

  /**
   * Additive atomic Hub NFC outcome ingestion.
   * Safe to run even when a parent holds an edit lock on another entity —
   * increments state_rev atomically and broadcasts delta to both parents.
   */
  ingestHubOutcome({
    actorParentId,
    eventId,
    recordId = 0,
    hubId = '',
    childId,
    taskId,
    pointsAwarded = 50,
    timestamp = 0,
    outcome = 'completed',
    status = 'COMPLETED',
  }) {
    const cleanEventId = String(eventId || (recordId > 0 ? `evt-qout-${recordId}` : '')).trim();
    if (!cleanEventId || !childId || !taskId) {
      return { ok: false, status: 400, reason: 'missing_outcome_fields' };
    }
    const now = this.now();

    return this.storage.runTransaction(() => {
      const seat = this.storage.getSeatByParentId(actorParentId);
      if (!seat) return { ok: false, status: 403, reason: 'seat_not_found' };
      const meta = this.storage.getMeta();
      if (!meta) return { ok: false, status: 404, reason: 'not_paired' };

      const existingProcessed = this.storage.getProcessedOutcome(cleanEventId);
      if (existingProcessed) {
        return {
          ok: true,
          status: 200,
          duplicate: true,
          ackHub: true,
          stateRev: meta.stateRev,
          lockEpoch: meta.lockEpoch,
          appliedRev: existingProcessed.appliedRev,
        };
      }

      if (outcome === 'timeout' || status === 'UNDONE') {
        this.storage.insertProcessedOutcome({
          eventId: cleanEventId,
          recordId: Number(recordId) || 0,
          childId,
          taskId,
          appliedRev: meta.stateRev,
          processedAt: now,
        });
        return {
          ok: true,
          status: 200,
          duplicate: false,
          timedOut: true,
          ackHub: true,
          stateRev: meta.stateRev,
          lockEpoch: meta.lockEpoch,
        };
      }

      const completedAt =
        typeof timestamp === 'number' && timestamp > 0
          ? timestamp > 1e12
            ? Math.floor(timestamp)
            : Math.floor(timestamp * 1000)
          : now;
      const pts = Math.max(1, Math.min(TOTAL_HOUSEHOLD_ECONOMY, Math.floor(Number(pointsAwarded) || 50)));
      const nextRev = meta.stateRev + 1;
      const delta = { upserts: [], deletes: [] };

      const taskRow = this.storage.getEntity('task', taskId);
      const taskTitle = taskRow?.payload?.title || undefined;

      // 1. Execution record
      const idempotencyKey = `hub_evt_${cleanEventId}`;
      const execPayload = {
        executionId: cleanEventId,
        taskId,
        childId,
        hubId: hubId || meta.hubId,
        status: 'PENDING_APPROVAL',
        pointsAwarded: pts,
        completedAt,
        idempotencyKey,
        ...(taskTitle ? { taskTitle } : {}),
      };
      const execRow = {
        entityType: 'execution',
        entityId: cleanEventId,
        payload: execPayload,
        rev: nextRev,
        updatedAt: now,
        updatedByParentId: actorParentId,
      };
      this.storage.upsertEntity(execRow);
      delta.upserts.push(execRow);

      // 2. Closed-economy ledger credit
      const existingLedgerRow = this.storage.getEntity('ledger', childId);
      const prevLedger = existingLedgerRow?.payload || {
        childId,
        householdId: meta.householdId,
        childBalance: 0,
        parentBalance: TOTAL_HOUSEHOLD_ECONOMY,
        cycleIndex: 1,
        seenIdempotencyKeys: [],
        updatedAt: now,
      };
      const seenKeys = Array.isArray(prevLedger.seenIdempotencyKeys)
        ? [...prevLedger.seenIdempotencyKeys]
        : [];
      const dayStableKey = `${childId}_${taskId}_${localDayKey(completedAt)}`;
      let nextChildBal = Number(prevLedger.childBalance) || 0;
      let nextParentBal =
        typeof prevLedger.parentBalance === 'number'
          ? prevLedger.parentBalance
          : TOTAL_HOUSEHOLD_ECONOMY - nextChildBal;
      let nextCycle = Number(prevLedger.cycleIndex) || 1;

      if (!seenKeys.includes(idempotencyKey) && !seenKeys.includes(dayStableKey)) {
        const credit = Math.min(nextParentBal, pts);
        nextParentBal -= credit;
        nextChildBal += credit;
        if (nextParentBal <= 0) {
          nextChildBal = 0;
          nextParentBal = TOTAL_HOUSEHOLD_ECONOMY;
          nextCycle += 1;
        }
        seenKeys.push(idempotencyKey, dayStableKey);
      }
      const nextLedgerPayload = {
        childId,
        householdId: meta.householdId,
        childBalance: nextChildBal,
        parentBalance: nextParentBal,
        cycleIndex: nextCycle,
        seenIdempotencyKeys: seenKeys.slice(-128),
        updatedAt: now,
      };
      const ledgerRow = {
        entityType: 'ledger',
        entityId: childId,
        payload: nextLedgerPayload,
        rev: nextRev,
        updatedAt: now,
        updatedByParentId: actorParentId,
      };
      this.storage.upsertEntity(ledgerRow);
      delta.upserts.push(ledgerRow);

      // 3. Deterministic Pet Progression + AI Pet Minting
      const childRow = this.storage.getEntity('child', childId);
      let petEvent = null;
      if (childRow?.payload) {
        const child = { ...childRow.payload };
        const appliedKeys = Array.isArray(child.appliedPetCompletionKeys)
          ? [...child.appliedPetCompletionKeys]
          : [];
        const seedStr = this.sha256Hex(cleanEventId);
        if (!appliedKeys.includes(dayStableKey) && !appliedKeys.includes(idempotencyKey)) {
          const progressed = advanceAiPetDeterministic({
            currentPet: child.petCompanion,
            petCollection: child.petCollection,
            seedStr,
          });
          if (progressed.activePet) {
            child.petCompanion = progressed.activePet;
            child.petCollection = progressed.petCollection;
            child.activePetId = progressed.activePet.id;
          }
          const evo = taskRow?.payload?.evolutionByChildId?.[childId];
          const l1Asset = evo?.manifest?.assets?.l1;
          const l1Url = l1Asset?.url;
          const gearedUrl = evo?.manifest?.assets?.geared?.url;
          if (evo?.status === 'ready' && isRealPetPlateUrl(l1Url)) {
            const speciesId = resolveSpeciesIdForAiQuestPet({
              classLabel: evo.classLabel || evo.manifest?.classLabel,
              l1Url,
              preferredSpeciesId: child.petCompanion?.speciesId,
              sourceQuestId: taskId,
            });
            const minted = mintAiQuestPetDeterministic({
              petCollection: child.petCollection,
              speciesId,
              sourceQuestId: taskId,
              l1Url,
              l1Sha256: l1Asset?.sha256,
              l1Bytes: l1Asset?.bytes,
              gearedUrl,
              nowMs: completedAt,
              seedStr,
            });
            child.petCompanion = minted.activePet;
            child.petCollection = minted.petCollection;
            child.activePetId = minted.activePet.id;
            petEvent = { type: 'pet_adopted', speciesId };
          }
          child.appliedPetCompletionKeys = [...appliedKeys, dayStableKey].slice(
            -MAX_APPLIED_PET_COMPLETION_KEYS
          );
          const nextChildRow = {
            entityType: 'child',
            entityId: childId,
            payload: child,
            rev: nextRev,
            updatedAt: now,
            updatedByParentId: actorParentId,
          };
          this.storage.upsertEntity(nextChildRow);
          delta.upserts.push(nextChildRow);
        }
      }

      // 4. Weekend Boss combo-quest tick
      const bossRow = this.storage.getEntity('boss', 'current');
      if (bossRow?.payload && !bossRow.payload.defeatedAt && bossRow.payload.hp > 0) {
        const boss = bossRow.payload;
        if (boss.comboQuestId === taskId) {
          const allExecs = this.storage.listEntities('execution').map((r) => r.payload);
          const assignees =
            Array.isArray(boss.assigneeIds) && boss.assigneeIds.length > 0
              ? boss.assigneeIds
              : [childId];
          const done = new Set(
            allExecs
              .filter((e) => e.status !== 'REVOKED' && e.taskId === taskId && assignees.includes(e.childId))
              .map((e) => e.childId)
          );
          done.add(childId);
          const remaining = assignees.filter((id) => !done.has(id)).length;
          const n = Math.max(1, assignees.length);
          const nextHp =
            remaining === 0 ? 0 : Math.max(1, Math.round(((boss.hpMax || 5000) * remaining) / n));
          const justDefeated = remaining === 0;
          const nextBoss = {
            ...boss,
            hp: nextHp,
            ...(justDefeated ? { defeatedAt: new Date(completedAt).toISOString() } : {}),
          };
          const nextBossRow = {
            entityType: 'boss',
            entityId: 'current',
            payload: nextBoss,
            rev: nextRev,
            updatedAt: now,
            updatedByParentId: actorParentId,
          };
          this.storage.upsertEntity(nextBossRow);
          delta.upserts.push(nextBossRow);
        }
      }

      this.storage.insertProcessedOutcome({
        eventId: cleanEventId,
        recordId: Number(recordId) || 0,
        childId,
        taskId,
        appliedRev: nextRev,
        processedAt: now,
      });

      meta.stateRev = nextRev;
      meta.updatedAt = now;
      this.storage.setMeta(meta);

      const logEntry = {
        rev: nextRev,
        opType: 'HUB_OUTCOME',
        actorParentId,
        lockEpoch: meta.lockEpoch,
        delta,
        createdAt: now,
      };
      this.storage.appendRevLog(logEntry);
      if (nextRev > REV_LOG_RETENTION) {
        this.storage.pruneRevLogsBefore(nextRev - REV_LOG_RETENTION);
      }

      return {
        ok: true,
        status: 200,
        duplicate: false,
        ackHub: true,
        stateRev: nextRev,
        lockEpoch: meta.lockEpoch,
        delta,
        event: logEntry,
        ...(petEvent ? { petEvent } : {}),
      };
    });
  }

  leaveOrRemoveSeat({ actorParentId, targetSeat, transferPrimary = false }) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const meta = this.storage.getMeta();
      const actor = this.storage.getSeatByParentId(actorParentId);
      if (!meta || !actor) {
        return { ok: false, status: 403, reason: 'seat_not_found' };
      }

      // Remove/Leave Seat 1 (Co-Parent): allowed by Seat 1 (self-leave) or Seat 0 (remove).
      if (Number(targetSeat) === 1) {
        const seat1 = this.storage.getSeat(1);
        if (!seat1) {
          return { ok: true, status: 200, reason: 'already_removed', revokedParentIds: [] };
        }
        if (actor.seat !== 0 && actor.seat !== 1) {
          return { ok: false, status: 403, reason: 'forbidden' };
        }
        this.storage.deleteSeat(1);
        this.storage.deleteTokensForParent?.(seat1.parentId);
        meta.seatRev = (meta.seatRev ?? 0) + 1;
        meta.hubSeatsSynced = 0;
        // Release edit lock if Seat 1 held it
        const lock = this.storage.getEditLock();
        if (lock.holderParentId === seat1.parentId) {
          meta.lockEpoch += 1;
          this.storage.setEditLock({
            holderParentId: null,
            holderSessionId: null,
            holderSeat: null,
            lockEpoch: meta.lockEpoch,
            acquiredAt: null,
            expiresAt: null,
            maxIdleUntil: null,
            reason: null,
          });
        }
        meta.updatedAt = now;
        this.storage.setMeta(meta);
        for (const [sid, s] of this.sessions.entries()) {
          if (s.parentId === seat1.parentId) this.sessions.delete(sid);
        }
        return {
          ok: true,
          status: 200,
          reason: 'coparent_removed',
          revokedParentIds: [seat1.parentId],
          seatRev: meta.seatRev,
          presence: this.getPresenceSummary(now),
        };
      }

      // Seat 0 primary action: either transfer Seat 1 -> Seat 0 or full unpair.
      if (actor.seat !== 0) {
        return { ok: false, status: 403, reason: 'not_primary' };
      }
      const seat0 = this.storage.getSeat(0);
      const seat1 = this.storage.getSeat(1);

      if (transferPrimary && seat1) {
        this.storage.deleteSeat(1);
        this.storage.deleteTokensForParent?.(seat0.parentId);
        // Update Seat 1 token entries to reflect promoted seat 0
        for (const tok of this.storage.listTokens?.(seat1.parentId) || []) {
          this.storage.upsertToken?.({ ...tok, seat: 0 });
        }
        this.storage.upsertSeat({
          ...seat1,
          seat: 0,
          role: 'primary',
        });
        meta.lockEpoch += 1;
        meta.seatRev = (meta.seatRev ?? 0) + 1;
        meta.hubSeatsSynced = 0;
        meta.seat0Hash = computeSeatHash(seat1.parentId);
        meta.updatedAt = now;
        this.storage.setMeta(meta);
        this.storage.setEditLock({
          holderParentId: null,
          holderSessionId: null,
          holderSeat: null,
          lockEpoch: meta.lockEpoch,
          acquiredAt: null,
          expiresAt: null,
          maxIdleUntil: null,
          reason: null,
        });
        for (const [sid, s] of this.sessions.entries()) {
          if (s.parentId === seat0.parentId) this.sessions.delete(sid);
          else if (s.parentId === seat1.parentId) s.seat = 0;
        }
        return {
          ok: true,
          status: 200,
          reason: 'primary_transferred',
          revokedParentIds: [seat0.parentId],
          seatRev: meta.seatRev,
          presence: this.getPresenceSummary(now),
        };
      }

      // Full household unpair / reset
      return this.resetHouseholdGeneration({
        newHouseholdGen: meta.householdGen + 1,
        revocationReason: 'unpaired',
      });
    });
  }

  resetHouseholdGeneration({ newHouseholdGen, revocationReason = 'released' } = {}) {
    const now = this.now();
    return this.storage.runTransaction(() => {
      const meta = this._ensureMeta();
      const seats = this.storage.listSeats();
      const revokedParentIds = seats.map((s) => s.parentId);
      for (const s of seats) this.storage.deleteSeat(s.seat);
      this.storage.clearTokens?.();
      this.storage.clearInvites();
      this.storage.clearLinkCodes?.();
      this._clearHouseholdEntitiesAndLogs(true, meta);
      this.sessions.clear();
      meta.householdGen =
        newHouseholdGen && newHouseholdGen > meta.householdGen
          ? Math.floor(newHouseholdGen)
          : meta.householdGen + 1;
      meta.stateRev = 0;
      meta.lockEpoch = 0;
      meta.seatRev = 0;
      meta.hubSeatsSynced = 1;
      meta.claimVerifier = '';
      meta.seat0Hash = '';
      meta.hubCmdKey = '';
      meta.lastRevocationReason = revocationReason || 'released';
      meta.updatedAt = now;
      this.storage.setMeta(meta);
      this.storage.setEditLock({
        holderParentId: null,
        holderSessionId: null,
        holderSeat: null,
        lockEpoch: 0,
        acquiredAt: null,
        expiresAt: null,
        maxIdleUntil: null,
        reason: null,
      });
      return {
        ok: true,
        status: 200,
        reason: 'released',
        householdGen: meta.householdGen,
        revokedParentIds,
        presence: this.getPresenceSummary(now),
      };
    });
  }
}
