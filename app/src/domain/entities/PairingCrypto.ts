/**
 * @file PairingCrypto.ts
 * @description Synchronous FIPS 180-4 SHA-256 + HMAC-SHA256 primitives for Pairing v2.
 *
 * Formulas match `hub/include/app/PairingCrypto.h` and
 * `app/workers/householdCoordinatorCore.mjs` byte-for-byte.
 */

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

export function sha256BytesSync(input: string | Uint8Array): Uint8Array {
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
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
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

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function sha256HexSync(input: string | Uint8Array): string {
  return bytesToHex(sha256BytesSync(input));
}

export function hmacSha256HexSync(keyStr: string, msgStr: string): string {
  const enc = new TextEncoder();
  let keyBytes: Uint8Array = enc.encode(String(keyStr ?? ''));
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

export function constTimeEqual(a: string, b: string): boolean {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (sa.length !== sb.length || sa.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

export function generateRandomHex(byteLen = 16): string {
  const buf = new Uint8Array(byteLen);
  globalThis.crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

export function generatePairEpoch(): string {
  return `ep_${generateRandomHex(16)}`;
}

export function deriveHubCmdKey(pairSecret: string, hubId: string, pairEpoch: string): string {
  const sec = String(pairSecret || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  return hmacSha256HexSync(sec, `hf-cmd:${hub}:${ep}`);
}

export function computeClaimProof(
  pairSecret: string,
  hubId: string,
  pairEpoch: string,
  clientId: string
): string {
  const sec = String(pairSecret || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  const cid = String(clientId || '').trim();
  return hmacSha256HexSync(sec, `hf-claim:${hub}:${ep}:${cid}`);
}

export function deriveClaimVerifier(hubCmdKey: string): string {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  return sha256HexSync(`verify:${k}`);
}

export function computeSeatHash(parentId: string): string {
  return sha256HexSync(String(parentId || '').trim()).slice(0, 16);
}

export function computeHubAttestation(
  hubCmdKey: string,
  hubId: string,
  pairEpoch: string,
  clientId: string,
  requestId: string
): string {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  const cid = String(clientId || '').trim();
  const rid = String(requestId || '').trim();
  return hmacSha256HexSync(k, `hf-ack:${hub}:${ep}:${cid}:${rid}`).slice(0, 32);
}

export function computeCommandSig(
  hubCmdKey: string,
  hubId: string,
  pairEpoch: string,
  action: string,
  requestId: string,
  clientId: string
): string {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(pairEpoch || '').trim();
  const act = String(action || '').trim().toUpperCase();
  const rid = String(requestId || '').trim();
  const cid = String(clientId || '').trim();
  return hmacSha256HexSync(k, `hf-sig:${hub}:${ep}:${act}:${rid}:${cid}`).slice(0, 32);
}

export function computeRevocationSig(
  hubCmdKey: string,
  hubId: string,
  revokedPairEpoch: string
): string {
  const k = String(hubCmdKey || '').trim().toLowerCase();
  const hub = String(hubId || '').trim().toUpperCase();
  const ep = String(revokedPairEpoch || '').trim();
  return hmacSha256HexSync(k, `hf-revoke:${hub}:${ep}`).slice(0, 32);
}

export function normalizeRecoveryCode(code: string): string {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(hubId: string, code: string): string {
  const hub = String(hubId || '').trim().toUpperCase();
  const norm = normalizeRecoveryCode(code);
  if (!norm) return '';
  return sha256HexSync(`hf-rec:${hub}:${norm}`);
}

export function formatRecoveryCode(raw: string): string {
  const norm = normalizeRecoveryCode(raw).replace(/^KDJ/, '').slice(0, 12);
  if (norm.length < 12) return norm ? `KDJ-${norm}` : '';
  return `KDJ-${norm.slice(0, 4)}-${norm.slice(4, 8)}-${norm.slice(8, 12)}`;
}
