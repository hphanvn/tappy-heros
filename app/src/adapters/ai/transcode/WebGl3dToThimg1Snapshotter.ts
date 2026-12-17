/**
 * Converts a live Three.js 3D pet mesh (or GLB binary) into a hub-native
 * 160×240 RGB565A8 THIMG1 2.5D sprite plate + crisp PNG preview.
 */

import type * as THREE from 'three';
import { encodeThimg1, validateThimg1 } from '../../../domain/evolution/Thimg1.js';
import { base64ToBytes } from '../../../domain/evolution/previewDataUrl.js';

export interface Hub25dPlateSnapshot {
  thimg1Bytes: Uint8Array;
  width: number;
  height: number;
  sha256: string;
  bytes: number;
}

export interface Hub25dSnapshotBundle extends Hub25dPlateSnapshot {
  previewPngDataUrl: string;
  previewPngBytes: Uint8Array;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await crypto.subtle.digest('SHA-256', copy);
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let h = 0;
  for (let i = 0; i < bytes.length; i++) {
    h = (h * 33 + bytes[i]!) >>> 0;
  }
  return h.toString(16).padStart(16, '0') + 'f'.repeat(48);
}

/**
 * Pure RGBA → 2.5D THIMG1 (`RGB565A8`) encoder.
 * WebGL `readPixels` returns bottom-up rows, so pass `flipY: true` for WebGL captures.
 */
export async function rgbaPixelsToThimg1Plate(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  opts?: { flipY?: boolean }
): Promise<Hub25dPlateSnapshot> {
  const expectedLen = width * height * 4;
  if (rgba.byteLength < expectedLen) {
    throw new Error(`RGBA buffer too small: ${rgba.byteLength} < ${expectedLen}`);
  }
  const flipY = opts?.flipY === true;
  const out = new Uint8Array(width * height * 3);

  for (let y = 0; y < height; y++) {
    const srcY = flipY ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const srcOff = (srcY * width + x) * 4;
      const dstOff = (y * width + x) * 3;
      const r = rgba[srcOff]! >> 3;
      const g = rgba[srcOff + 1]! >> 2;
      const b = rgba[srcOff + 2]! >> 3;
      const rgb565 = (r << 11) | (g << 5) | b;
      out[dstOff] = rgb565 & 0xff;
      out[dstOff + 1] = (rgb565 >> 8) & 0xff;
      out[dstOff + 2] = rgba[srcOff + 3]!;
    }
  }

  const thimg1Bytes = encodeThimg1(out, width, height, 'RGB565A8');
  validateThimg1(thimg1Bytes);
  const sha256 = await computeSha256Hex(thimg1Bytes);
  return {
    thimg1Bytes,
    width,
    height,
    sha256,
    bytes: thimg1Bytes.byteLength,
  };
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of mats) {
      const std = m as unknown as Record<string, unknown>;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
        const tex = std[key] as { dispose?: () => void } | undefined;
        tex?.dispose?.();
      }
      m.dispose();
    }
  });
}

/**
 * Renders a Three.js Object3D from an iconic 2.5D hero angle onto an offscreen
 * 160×240 transparent WebGL canvas and outputs hub-ready `THIMG1` + PNG preview.
 */
export async function snapshotThreeObjectToHubPlate(
  object3d: THREE.Object3D,
  opts?: { w?: number; h?: number; yawRad?: number; pitchRad?: number }
): Promise<Hub25dSnapshotBundle> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('webgl_snapshot_requires_browser');
  }
  const THREE_MOD = await import('three');
  const w = opts?.w ?? 160;
  const h = opts?.h ?? 240;

  const renderer = new THREE_MOD.WebGLRenderer({
    alpha: true,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.outputColorSpace = THREE_MOD.SRGBColorSpace;
  renderer.toneMapping = THREE_MOD.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE_MOD.Scene();
  const hemi = new THREE_MOD.HemisphereLight(0xf8fafc, 0x334155, 1.35);
  scene.add(hemi);

  const keyLight = new THREE_MOD.DirectionalLight(0xfffbeb, 2.2);
  keyLight.position.set(2.5, 4.5, 3.8);
  scene.add(keyLight);

  const rimLight = new THREE_MOD.DirectionalLight(0x7dd3fc, 1.15);
  rimLight.position.set(-3.0, 2.5, -2.2);
  scene.add(rimLight);

  const clone = object3d.clone(true);
  clone.rotation.set(opts?.pitchRad ?? 0, opts?.yawRad ?? 0.22, 0);
  clone.position.set(0, 0, 0);
  clone.scale.set(1, 1, 1);
  clone.updateMatrixWorld(true);

  const box = new THREE_MOD.Box3().setFromObject(clone);
  const size = new THREE_MOD.Vector3();
  const center = new THREE_MOD.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const pivot = new THREE_MOD.Group();
  clone.position.set(-center.x, -box.min.y, -center.z);
  pivot.add(clone);
  scene.add(pivot);

  const maxSpan = Math.max(size.x, size.y, size.z, 0.01);
  const scale = 1.9 / maxSpan;
  pivot.scale.setScalar(scale);
  pivot.updateMatrixWorld(true);

  const fittedBox = new THREE_MOD.Box3().setFromObject(pivot);
  const fittedCenter = new THREE_MOD.Vector3();
  fittedBox.getCenter(fittedCenter);

  const camera = new THREE_MOD.PerspectiveCamera(36, w / h, 0.1, 100);
  camera.position.set(0, fittedCenter.y + 0.12, 3.7);
  camera.lookAt(0, fittedCenter.y, 0);

  renderer.render(scene, camera);

  const gl = renderer.getContext();
  const rgba = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, rgba);

  const plate = await rgbaPixelsToThimg1Plate(rgba, w, h, { flipY: true });
  const previewPngDataUrl = renderer.domElement.toDataURL('image/png');
  const b64 = previewPngDataUrl.replace(/^data:image\/png;base64,/i, '');
  const previewPngBytes = base64ToBytes(b64);

  disposeObjectSubtree(pivot);
  renderer.dispose();

  return {
    ...plate,
    previewPngDataUrl,
    previewPngBytes,
  };
}

/**
 * Parses GLB binary bytes with GLTFLoader and renders a 2.5D Hub THIMG1 plate.
 */
export async function snapshotGlbBytesToHubPlate(
  glbBytes: Uint8Array,
  opts?: { w?: number; h?: number; yawRad?: number; pitchRad?: number }
): Promise<Hub25dSnapshotBundle> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const arrayBuffer = glbBytes.buffer.slice(
    glbBytes.byteOffset,
    glbBytes.byteOffset + glbBytes.byteLength
  );

  const scene = await new Promise<THREE.Object3D>((resolve, reject) => {
    loader.parse(
      arrayBuffer as ArrayBuffer,
      '',
      (gltf) => resolve(gltf.scene),
      (err) => reject(err instanceof Error ? err : new Error('glb_parse_failed'))
    );
  });

  return snapshotThreeObjectToHubPlate(scene, opts);
}
