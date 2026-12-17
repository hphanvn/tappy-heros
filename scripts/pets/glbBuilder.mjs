/**
 * Pure-Node glTF 2.0 binary (.glb) procedural builder & inspector (zero browser/WebGL deps).
 * Generates compact, valid, animated 3D toybox pet GLBs loadable by THREE.GLTFLoader.
 */

import { TextDecoder } from 'node:util';

export const GLTF_MAGIC = 0x46546c67; // 'glTF'
export const GLTF_JSON_CHUNK = 0x4e4f534a; // 'JSON'
export const GLTF_BIN_CHUNK = 0x004e4942; // 'BIN\0'

/**
 * Convert #RRGGBB hex string to linear RGB triple [r, g, b] as required by glTF PBR materials.
 */
export function hexToLinearRgb(hex) {
  const clean = String(hex || '#ffffff').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, 'f').slice(0, 6);
  const toLin = (byteVal) => {
    const s = byteVal / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return [toLin(r), toLin(g), toLin(b)];
}

/** Euler rotation around an axis [ax, ay, az] by angle radians → normalized [x, y, z, w]. */
export function axisAngleQuat(ax, ay, az, angleRad) {
  const len = Math.hypot(ax, ay, az) || 1;
  const half = angleRad * 0.5;
  const s = Math.sin(half) / len;
  return [ax * s, ay * s, az * s, Math.cos(half)];
}

export function createEllipsoid(rx, ry, rz, wSeg = 14, hSeg = 10) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let iy = 0; iy <= hSeg; iy++) {
    const phi = (iy / hSeg) * Math.PI;
    const sp = Math.sin(phi);
    const cp = Math.cos(phi);
    for (let ix = 0; ix <= wSeg; ix++) {
      const theta = (ix / wSeg) * Math.PI * 2;
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      const ux = sp * st;
      const uy = cp;
      const uz = sp * ct;
      positions.push(ux * rx, uy * ry, uz * rz);
      const nx = ux / rx;
      const ny = uy / ry;
      const nz = uz / rz;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
    }
  }

  const stride = wSeg + 1;
  for (let iy = 0; iy < hSeg; iy++) {
    for (let ix = 0; ix < wSeg; ix++) {
      const p00 = iy * stride + ix;
      const p10 = p00 + 1;
      const p01 = (iy + 1) * stride + ix;
      const p11 = p01 + 1;
      if (iy !== 0) indices.push(p00, p01, p10);
      if (iy !== hSeg - 1) indices.push(p10, p01, p11);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

export function createSphere(radius, wSeg = 14, hSeg = 10) {
  return createEllipsoid(radius, radius, radius, wSeg, hSeg);
}

export function createCylinder(rTop, rBot, height, seg = 12) {
  const positions = [];
  const normals = [];
  const indices = [];
  const halfH = height * 0.5;
  const slope = (rBot - rTop) / (height || 1);

  for (let iy = 0; iy <= 1; iy++) {
    const y = iy === 0 ? halfH : -halfH;
    const r = iy === 0 ? rTop : rBot;
    for (let ix = 0; ix <= seg; ix++) {
      const th = (ix / seg) * Math.PI * 2;
      const st = Math.sin(th);
      const ct = Math.cos(th);
      positions.push(st * r, y, ct * r);
      const nLen = Math.hypot(st, slope, ct) || 1;
      normals.push(st / nLen, slope / nLen, ct / nLen);
    }
  }

  const stride = seg + 1;
  for (let ix = 0; ix < seg; ix++) {
    const p00 = ix;
    const p10 = ix + 1;
    const p01 = stride + ix;
    const p11 = stride + ix + 1;
    if (rTop > 0.0001) indices.push(p00, p01, p10);
    if (rBot > 0.0001) indices.push(p10, p01, p11);
  }

  // Bottom cap (+Y downward normal [0, -1, 0])
  if (rBot > 0.0001) {
    const centerIdx = positions.length / 3;
    positions.push(0, -halfH, 0);
    normals.push(0, -1, 0);
    const ringStart = positions.length / 3;
    for (let ix = 0; ix <= seg; ix++) {
      const th = (ix / seg) * Math.PI * 2;
      positions.push(Math.sin(th) * rBot, -halfH, Math.cos(th) * rBot);
      normals.push(0, -1, 0);
    }
    for (let ix = 0; ix < seg; ix++) {
      indices.push(centerIdx, ringStart + ix + 1, ringStart + ix);
    }
  }

  // Top cap (+Y normal [0, 1, 0])
  if (rTop > 0.0001) {
    const centerIdx = positions.length / 3;
    positions.push(0, halfH, 0);
    normals.push(0, 1, 0);
    const ringStart = positions.length / 3;
    for (let ix = 0; ix <= seg; ix++) {
      const th = (ix / seg) * Math.PI * 2;
      positions.push(Math.sin(th) * rTop, halfH, Math.cos(th) * rTop);
      normals.push(0, 1, 0);
    }
    for (let ix = 0; ix < seg; ix++) {
      indices.push(centerIdx, ringStart + ix, ringStart + ix + 1);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

export function createCone(radius, height, seg = 12) {
  return createCylinder(0, radius, height, seg);
}

export function createTorus(majorR, minorR, radialSeg = 10, tubularSeg = 14) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let j = 0; j <= radialSeg; j++) {
    const v = (j / radialSeg) * Math.PI * 2;
    const cv = Math.cos(v);
    const sv = Math.sin(v);
    for (let i = 0; i <= tubularSeg; i++) {
      const u = (i / tubularSeg) * Math.PI * 2;
      const cu = Math.cos(u);
      const su = Math.sin(u);
      const px = (majorR + minorR * cv) * su;
      const py = minorR * sv;
      const pz = (majorR + minorR * cv) * cu;
      positions.push(px, py, pz);
      const nx = cv * su;
      const ny = sv;
      const nz = cv * cu;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / nLen, ny / nLen, nz / nLen);
    }
  }

  const stride = tubularSeg + 1;
  for (let j = 0; j < radialSeg; j++) {
    for (let i = 0; i < tubularSeg; i++) {
      const a = stride * j + i;
      const b = stride * (j + 1) + i;
      const c = stride * (j + 1) + (i + 1);
      const d = stride * j + (i + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

export function createBox(w, h, d) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const faces = [
    // +Z
    { n: [0, 0, 1], c: [[-hw, hh, hd], [-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd]] },
    // -Z
    { n: [0, 0, -1], c: [[hw, hh, -hd], [hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd]] },
    // +X
    { n: [1, 0, 0], c: [[hw, hh, hd], [hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd]] },
    // -X
    { n: [-1, 0, 0], c: [[-hw, hh, -hd], [-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd]] },
    // +Y
    { n: [0, 1, 0], c: [[-hw, hh, -hd], [-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd]] },
    // -Y
    { n: [0, -1, 0], c: [[-hw, -hh, hd], [-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd]] },
  ];

  const positions = [];
  const normals = [];
  const indices = [];
  faces.forEach((f, fi) => {
    const base = fi * 4;
    for (const v of f.c) {
      positions.push(v[0], v[1], v[2]);
      normals.push(f.n[0], f.n[1], f.n[2]);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint16Array(indices),
  };
}

function computeVec3Bounds(arr) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < arr.length; i += 3) {
    const x = arr[i];
    const y = arr[i + 1];
    const z = arr[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

/**
 * Assemble a complete, valid glTF 2.0 `.glb` binary from hierarchical parts + keyframe animations.
 * @param {object} spec
 * @param {string} spec.name
 * @param {Array<object>} spec.nodes - Full node list starting at index 0 ('PetRoot')
 * @param {Array<object>} [spec.animations] - Optional glTF animation tracks referencing node indices
 */
export function buildAnimatedGlb(spec) {
  const binChunks = [];
  let byteOffset = 0;
  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const meshes = [];
  const matCache = new Map();

  const appendAlignedBytes = (typedArr, target) => {
    const raw = new Uint8Array(
      typedArr.buffer,
      typedArr.byteOffset,
      typedArr.byteLength
    );
    const pad = (4 - (raw.byteLength % 4)) % 4;
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.byteLength,
      ...(target ? { target } : {}),
    });
    binChunks.push(raw);
    if (pad > 0) {
      binChunks.push(new Uint8Array(pad));
    }
    byteOffset += raw.byteLength + pad;
    return viewIndex;
  };

  const getMaterialIdx = (colorHex, roughness = 0.42, metalness = 0.06, emissiveHex) => {
    const key = `${colorHex}|${roughness}|${metalness}|${emissiveHex || ''}`;
    if (matCache.has(key)) return matCache.get(key);
    const [r, g, b] = hexToLinearRgb(colorHex);
    const mat = {
      pbrMetallicRoughness: {
        baseColorFactor: [r, g, b, 1],
        roughnessFactor: roughness,
        metallicFactor: metalness,
      },
    };
    if (emissiveHex) {
      mat.emissiveFactor = hexToLinearRgb(emissiveHex);
    }
    const idx = materials.length;
    materials.push(mat);
    matCache.set(key, idx);
    return idx;
  };

  // Build child map for glTF node children arrays
  const gltfNodes = spec.nodes.map((n, idx) => {
    const out = { name: n.name || `Node_${idx}` };
    if (n.translation) out.translation = n.translation;
    if (n.rotation) out.rotation = n.rotation;
    if (n.scale) out.scale = n.scale;

    if (n.geometry) {
      const posView = appendAlignedBytes(n.geometry.positions, 34962);
      const normView = appendAlignedBytes(n.geometry.normals, 34962);
      const idxView = appendAlignedBytes(n.geometry.indices, 34963);
      const bounds = computeVec3Bounds(n.geometry.positions);

      const posAccessor = accessors.length;
      accessors.push({
        bufferView: posView,
        componentType: 5126, // FLOAT
        count: n.geometry.positions.length / 3,
        type: 'VEC3',
        min: bounds.min,
        max: bounds.max,
      });

      const normAccessor = accessors.length;
      accessors.push({
        bufferView: normView,
        componentType: 5126,
        count: n.geometry.normals.length / 3,
        type: 'VEC3',
      });

      const idxAccessor = accessors.length;
      accessors.push({
        bufferView: idxView,
        componentType: 5123, // UNSIGNED_SHORT
        count: n.geometry.indices.length,
        type: 'SCALAR',
      });

      const matIdx = getMaterialIdx(
        n.colorHex || '#ffffff',
        n.roughness ?? 0.42,
        n.metalness ?? 0.06,
        n.emissiveHex
      );

      const meshIdx = meshes.length;
      meshes.push({
        name: `${out.name}_mesh`,
        primitives: [
          {
            attributes: {
              POSITION: posAccessor,
              NORMAL: normAccessor,
            },
            indices: idxAccessor,
            material: matIdx,
          },
        ],
      });
      out.mesh = meshIdx;
    }

    return out;
  });

  spec.nodes.forEach((n, idx) => {
    if (idx === 0) return;
    const pIdx = typeof n.parentIndex === 'number' ? n.parentIndex : 0;
    const parent = gltfNodes[pIdx];
    if (parent) {
      if (!parent.children) parent.children = [];
      parent.children.push(idx);
    }
  });

  // Pack animations
  const gltfAnimations = (spec.animations || []).map((anim) => {
    const samplers = [];
    const channels = [];
    for (const tr of anim.tracks) {
      const times = new Float32Array(tr.times);
      const values = new Float32Array(tr.values);
      const timeView = appendAlignedBytes(times);
      const valView = appendAlignedBytes(values);

      const timeAccessor = accessors.length;
      accessors.push({
        bufferView: timeView,
        componentType: 5126,
        count: times.length,
        type: 'SCALAR',
        min: [times[0]],
        max: [times[times.length - 1]],
      });

      const valueType = tr.path === 'rotation' ? 'VEC4' : 'VEC3';
      const elemWidth = tr.path === 'rotation' ? 4 : 3;
      const valAccessor = accessors.length;
      accessors.push({
        bufferView: valView,
        componentType: 5126,
        count: values.length / elemWidth,
        type: valueType,
      });

      const samplerIdx = samplers.length;
      samplers.push({
        input: timeAccessor,
        interpolation: tr.interpolation || 'LINEAR',
        output: valAccessor,
      });
      channels.push({
        sampler: samplerIdx,
        target: {
          node: tr.nodeIndex,
          path: tr.path,
        },
      });
    }
    return {
      name: anim.name,
      samplers,
      channels,
    };
  });

  const gltfJsonObj = {
    asset: {
      version: '2.0',
      generator: `tappy-heroes-3d-catalog:${spec.name}`,
    },
    scene: 0,
    scenes: [{ name: `${spec.name}_scene`, nodes: [0] }],
    nodes: gltfNodes,
    meshes,
    materials,
    bufferViews,
    accessors,
    buffers: [{ byteLength: byteOffset }],
    ...(gltfAnimations.length > 0 ? { animations: gltfAnimations } : {}),
  };

  const jsonStr = JSON.stringify(gltfJsonObj);
  const rawJsonBytes = new TextEncoder().encode(jsonStr);
  const jsonPad = (4 - (rawJsonBytes.byteLength % 4)) % 4;
  const jsonChunkLen = rawJsonBytes.byteLength + jsonPad;
  const binChunkLen = byteOffset; // already 4-byte aligned

  const totalBytes = 12 + 8 + jsonChunkLen + 8 + binChunkLen;
  const outBuf = new ArrayBuffer(totalBytes);
  const view = new DataView(outBuf);
  const outBytes = new Uint8Array(outBuf);

  // Header
  view.setUint32(0, GLTF_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, totalBytes, true);

  // JSON chunk
  view.setUint32(12, jsonChunkLen, true);
  view.setUint32(16, GLTF_JSON_CHUNK, true);
  outBytes.set(rawJsonBytes, 20);
  for (let i = 0; i < jsonPad; i++) {
    outBytes[20 + rawJsonBytes.byteLength + i] = 0x20;
  }

  // BIN chunk
  const binHeaderOff = 20 + jsonChunkLen;
  view.setUint32(binHeaderOff, binChunkLen, true);
  view.setUint32(binHeaderOff + 4, GLTF_BIN_CHUNK, true);
  let cursor = binHeaderOff + 8;
  for (const chunk of binChunks) {
    outBytes.set(chunk, cursor);
    cursor += chunk.byteLength;
  }

  return outBytes;
}

/** Validate a `.glb` byte buffer against glTF 2.0 container headers & alignment. */
export function inspectGlb(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 20) {
    throw new Error('GLB buffer too short');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const totalLength = view.getUint32(8, true);
  if (magic !== GLTF_MAGIC) {
    throw new Error(`Invalid GLB magic 0x${magic.toString(16)}`);
  }
  if (version !== 2) {
    throw new Error(`Unsupported glTF version ${version}`);
  }
  if (totalLength !== bytes.byteLength) {
    throw new Error(`GLB length mismatch ${totalLength} !== ${bytes.byteLength}`);
  }
  const jsonLen = view.getUint32(12, true);
  const jsonType = view.getUint32(16, true);
  if (jsonType !== GLTF_JSON_CHUNK) {
    throw new Error('Missing JSON chunk in GLB');
  }
  const jsonText = new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen));
  const json = JSON.parse(jsonText);
  return {
    version,
    totalLength,
    meshCount: Array.isArray(json.meshes) ? json.meshes.length : 0,
    animationNames: Array.isArray(json.animations)
      ? json.animations.map((a) => a.name)
      : [],
    json,
  };
}
