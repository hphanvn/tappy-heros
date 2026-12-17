/**
 * Modular 3D Dress-Up Accessories for Phone Pet Arena.
 * Turns a curated pre-generated 3D catalog into thousands of kid combinations
 * at $0 AI cost, and gets captured natively inside Snap 2.5D Hub THIMG1 plates.
 */

import type * as THREE from 'three';
import type { PetAccessoryId } from './PetTypes.js';

export type PetAccessoryAnchor = 'headTop' | 'eyes' | 'neck' | 'back';

export type PetAccessoryLabelKey =
  | 'arena.accNone'
  | 'arena.accCrown'
  | 'arena.accWizard'
  | 'arena.accShades'
  | 'arena.accCape'
  | 'arena.accParty'
  | 'arena.accBowtie';

export interface Pet3dAccessoryDefinition {
  id: PetAccessoryId;
  labelKey: PetAccessoryLabelKey;
  badgeColor: string;
  anchor: PetAccessoryAnchor;
}

export const PET_3D_ACCESSORIES: readonly Pet3dAccessoryDefinition[] = [
  { id: 'none', labelKey: 'arena.accNone', badgeColor: '#94A3B8', anchor: 'headTop' },
  { id: 'royal_crown', labelKey: 'arena.accCrown', badgeColor: '#F59E0B', anchor: 'headTop' },
  { id: 'wizard_hat', labelKey: 'arena.accWizard', badgeColor: '#8B5CF6', anchor: 'headTop' },
  { id: 'star_shades', labelKey: 'arena.accShades', badgeColor: '#0EA5E9', anchor: 'eyes' },
  { id: 'hero_cape', labelKey: 'arena.accCape', badgeColor: '#EF4444', anchor: 'back' },
  { id: 'party_hat', labelKey: 'arena.accParty', badgeColor: '#EC4899', anchor: 'headTop' },
  { id: 'bow_tie', labelKey: 'arena.accBowtie', badgeColor: '#F43F5E', anchor: 'neck' },
];

/**
 * Builds a cute claymorphic Three.js Group aligned to our normalized ~1.88m petContent space.
 * Returns null for `'none'`.
 */
export function buildAccessoryMesh(
  THREE_MOD: typeof THREE,
  accessoryId: PetAccessoryId | undefined
): THREE.Group | null {
  if (!accessoryId || accessoryId === 'none') {
    return null;
  }

  const group = new THREE_MOD.Group();
  group.name = `PetAccessory_${accessoryId}`;

  const markShadow = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
  };

  if (accessoryId === 'royal_crown') {
    const goldMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0x78350f,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.6,
    });
    const gemMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xbe123c,
      emissiveIntensity: 0.4,
      roughness: 0.12,
      metalness: 0.2,
    });
    const band = new THREE_MOD.Mesh(new THREE_MOD.TorusGeometry(0.24, 0.055, 10, 20), goldMat);
    band.rotation.x = Math.PI * 0.5;
    group.add(band);

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const spike = new THREE_MOD.Mesh(new THREE_MOD.ConeGeometry(0.065, 0.18, 8), goldMat);
      spike.position.set(Math.sin(a) * 0.22, 0.09, Math.cos(a) * 0.22);
      group.add(spike);

      const jewel = new THREE_MOD.Mesh(new THREE_MOD.SphereGeometry(0.036, 8, 8), gemMat);
      jewel.position.set(Math.sin(a) * 0.23, 0.18, Math.cos(a) * 0.23);
      group.add(jewel);
    }
    group.position.set(0, 1.82, 0.04);
    markShadow(group);
    return group;
  }

  if (accessoryId === 'wizard_hat') {
    const hatMat = new THREE_MOD.MeshStandardMaterial({
      color: 0x6d28d9,
      roughness: 0.45,
      metalness: 0.1,
    });
    const trimMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.25,
      roughness: 0.3,
    });
    const brim = new THREE_MOD.Mesh(new THREE_MOD.CylinderGeometry(0.46, 0.48, 0.04, 20), hatMat);
    group.add(brim);

    const ring = new THREE_MOD.Mesh(new THREE_MOD.TorusGeometry(0.27, 0.038, 8, 20), trimMat);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.04;
    group.add(ring);

    const cone = new THREE_MOD.Mesh(new THREE_MOD.ConeGeometry(0.28, 0.62, 16), hatMat);
    cone.position.y = 0.34;
    cone.rotation.z = -0.1;
    group.add(cone);

    const starTip = new THREE_MOD.Mesh(new THREE_MOD.OctahedronGeometry(0.075, 0), trimMat);
    starTip.position.set(0.04, 0.66, 0);
    group.add(starTip);

    group.position.set(0, 1.8, 0.03);
    markShadow(group);
    return group;
  }

  if (accessoryId === 'party_hat') {
    const hatMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xec4899,
      roughness: 0.4,
    });
    const bandMat = new THREE_MOD.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.35,
    });
    const pomMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfacc15,
      emissiveIntensity: 0.3,
      roughness: 0.7,
    });
    const brim = new THREE_MOD.Mesh(new THREE_MOD.TorusGeometry(0.21, 0.042, 10, 18), bandMat);
    brim.rotation.x = Math.PI * 0.5;
    group.add(brim);

    const cone = new THREE_MOD.Mesh(new THREE_MOD.ConeGeometry(0.21, 0.46, 14), hatMat);
    cone.position.y = 0.24;
    group.add(cone);

    const pom = new THREE_MOD.Mesh(new THREE_MOD.SphereGeometry(0.085, 12, 10), pomMat);
    pom.position.y = 0.49;
    group.add(pom);

    group.position.set(0, 1.82, 0.04);
    group.rotation.z = -0.14;
    markShadow(group);
    return group;
  }

  if (accessoryId === 'star_shades') {
    const frameMat = new THREE_MOD.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.25,
      metalness: 0.35,
    });
    const lensMat = new THREE_MOD.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x1e293b,
      roughness: 0.08,
      metalness: 0.5,
    });

    for (const side of [-1, 1]) {
      const rim = new THREE_MOD.Mesh(new THREE_MOD.TorusGeometry(0.125, 0.028, 8, 16), frameMat);
      rim.position.set(side * 0.17, 0, 0);
      group.add(rim);

      const lens = new THREE_MOD.Mesh(new THREE_MOD.CylinderGeometry(0.11, 0.11, 0.025, 14), lensMat);
      lens.rotation.x = Math.PI * 0.5;
      lens.position.set(side * 0.17, 0, -0.005);
      group.add(lens);
    }
    const bridge = new THREE_MOD.Mesh(new THREE_MOD.BoxGeometry(0.14, 0.03, 0.03), frameMat);
    group.add(bridge);

    group.position.set(0, 1.32, 0.49);
    markShadow(group);
    return group;
  }

  if (accessoryId === 'hero_cape') {
    const capeMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xef4444,
      roughness: 0.52,
      side: THREE_MOD.DoubleSide,
    });
    const claspMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xfbbf24,
      metalness: 0.55,
      roughness: 0.25,
    });
    const capeGeo = new THREE_MOD.BoxGeometry(0.76, 0.86, 0.055);
    const cape = new THREE_MOD.Mesh(capeGeo, capeMat);
    cape.position.set(0, -0.1, -0.12);
    cape.rotation.x = 0.26;
    group.add(cape);

    for (const side of [-1, 1]) {
      const clasp = new THREE_MOD.Mesh(new THREE_MOD.SphereGeometry(0.055, 10, 8), claspMat);
      clasp.position.set(side * 0.26, 0.3, 0.08);
      group.add(clasp);
    }

    group.position.set(0, 0.72, -0.34);
    markShadow(group);
    return group;
  }

  if (accessoryId === 'bow_tie') {
    const ribbonMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xf43f5e,
      roughness: 0.4,
    });
    const knotMat = new THREE_MOD.MeshStandardMaterial({
      color: 0xfecdd3,
      roughness: 0.35,
    });
    for (const side of [-1, 1]) {
      const wing = new THREE_MOD.Mesh(new THREE_MOD.ConeGeometry(0.11, 0.2, 8), ribbonMat);
      wing.rotation.z = side * Math.PI * 0.5;
      wing.position.set(side * 0.13, 0, 0);
      group.add(wing);
    }
    const knot = new THREE_MOD.Mesh(new THREE_MOD.SphereGeometry(0.06, 10, 8), knotMat);
    group.add(knot);

    group.position.set(0, 0.88, 0.37);
    markShadow(group);
    return group;
  }

  return null;
}
