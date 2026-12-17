import React, { useEffect, useRef, useState } from 'react';
import type * as THREE from 'three';
import type { PetAccessoryId, PetAnimationType } from '../../domain/pets/PetTypes.js';
import { buildAccessoryMesh } from '../../domain/pets/Pet3dAccessories.js';

export interface Pet3dWorldStageProps {
  portraitSrc: string;
  model3dUrl?: string;
  accessoryId?: PetAccessoryId;
  altText: string;
  speciesEmoji: string;
  speciesAccent?: string;
  themeMode?: 'day' | 'night';
  animation: PetAnimationType;
  animClassName: string;
  mouthOpenness?: number;
  reducedMotion?: boolean;
  onBoopPet?: () => void;
  onRubPet?: (normX: number, normY: number, intensity: number) => void;
  onSnapshotReady?: (
    captureFn: () => Promise<{ object3d: THREE.Object3D; yawRad: number } | null>
  ) => void;
}

function disposeThreeSubtree(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    const mats = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const m of mats) {
      const rec = m as unknown as Record<string, unknown>;
      for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
        const tex = rec[k] as { dispose?: () => void } | undefined;
        tex?.dispose?.();
      }
      m.dispose();
    }
  });
}

function createCircleParticleTexture(THREE_MOD: typeof THREE): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(16, 16, 2, 16, 16, 15);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.85)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE_MOD.CanvasTexture(c);
  tex.colorSpace = THREE_MOD.SRGBColorSpace;
  return tex;
}

/**
 * Interactive Three.js 3D Toybox Diorama Stage for Phone Pet Arena.
 * - Renders full 3D GLB pet when `model3dUrl` is available (with fallback to 3D clay standee).
 * - Supports direct touch care: Rub-to-pet (hearts + purr), Boop-to-hop, Gaze tracking, 360° orbit.
 * - Switches lighting, meadow/stars, and ambient particles for Day ("Sunny Meadow") & Night ("Cozy Starlight").
 * - SSR-safe: Three.js is dynamically imported strictly inside `useEffect`.
 */
export const Pet3dWorldStage: React.FC<Pet3dWorldStageProps> = ({
  portraitSrc,
  model3dUrl,
  accessoryId = 'none',
  altText,
  speciesEmoji,
  speciesAccent = '#38BDF8',
  themeMode = 'day',
  animation,
  animClassName,
  mouthOpenness = 0,
  reducedMotion = false,
  onBoopPet,
  onRubPet,
  onSnapshotReady,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglReady, setWebglReady] = useState(false);
  const [imgError, setImgError] = useState(false);

  // Latest reactive props stored in refs so the single WebGL loop never recreates renderer.
  const animRef = useRef<PetAnimationType>(animation);
  const mouthRef = useRef(mouthOpenness);
  const themeRef = useRef<'day' | 'night'>(themeMode);
  const accentRef = useRef(speciesAccent);
  const reducedRef = useRef(reducedMotion);
  const onBoopRef = useRef(onBoopPet);
  const onRubRef = useRef(onRubPet);
  const onSnapshotReadyRef = useRef(onSnapshotReady);

  animRef.current = animation;
  mouthRef.current = mouthOpenness;
  themeRef.current = themeMode;
  accentRef.current = speciesAccent;
  reducedRef.current = reducedMotion;
  onBoopRef.current = onBoopPet;
  onRubRef.current = onRubPet;
  onSnapshotReadyRef.current = onSnapshotReady;

  // Imperative refs shared between main WebGL setup effect and pet-swap effect
  const sceneStateRef = useRef<{
    THREE?: typeof THREE;
    petPivot?: THREE.Group;
    petContent?: THREE.Object3D | null;
    accessoryGroup?: THREE.Group | null;
    mixer?: THREE.AnimationMixer | null;
    happyAction?: THREE.AnimationAction | null;
    applyTheme?: (mode: 'day' | 'night', accent: string) => void;
    theta?: number;
  }>({});
  const accessoryRef = useRef<PetAccessoryId>(accessoryId);
  accessoryRef.current = accessoryId;

  const syncAccessoryAttachment = () => {
    const state = sceneStateRef.current;
    const THREE_MOD = state.THREE;
    const root = state.petContent;
    if (!THREE_MOD || !root) return;
    if (state.accessoryGroup) {
      root.remove(state.accessoryGroup);
      disposeThreeSubtree(state.accessoryGroup);
      state.accessoryGroup = null;
    }
    const nextAcc = buildAccessoryMesh(THREE_MOD, accessoryRef.current);
    if (nextAcc) {
      root.add(nextAcc);
      state.accessoryGroup = nextAcc;
    }
  };

  useEffect(() => {
    setImgError(false);
  }, [portraitSrc]);

  // Apply Day/Night & species accent live without recreating the WebGL context
  useEffect(() => {
    sceneStateRef.current.applyTheme?.(themeMode, speciesAccent);
  }, [themeMode, speciesAccent]);

  // Single WebGLRenderer lifetime per stage mount
  useEffect(() => {
    const mount = mountRef.current;
    const container = containerRef.current;
    if (!mount || !container || typeof window === 'undefined') return;

    let disposed = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let cleanupListeners: (() => void) | null = null;

    const init = async () => {
      try {
        const THREE_MOD = await import('three');
        if (disposed) return;

        const w = Math.max(240, container.clientWidth || 320);
        const h = Math.max(200, container.clientHeight || 280);

        renderer = new THREE_MOD.WebGLRenderer({
          antialias: true,
          alpha: true,
          preserveDrawingBuffer: true,
          powerPreference: 'high-performance',
        });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h, false);
        renderer.outputColorSpace = THREE_MOD.SRGBColorSpace;
        renderer.toneMapping = THREE_MOD.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.06;
        renderer.setClearColor(0x000000, 0);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE_MOD.PCFShadowMap;

        const dom = renderer.domElement;
        dom.style.width = '100%';
        dom.style.height = '100%';
        dom.style.display = 'block';
        dom.setAttribute('role', 'img');
        dom.setAttribute(
          'aria-label',
          `${altText} interactive 3D stage. Tap or rub pet to play, drag outside to spin.`
        );
        mount.innerHTML = '';
        mount.appendChild(dom);

        const scene = new THREE_MOD.Scene();
        const camera = new THREE_MOD.PerspectiveCamera(44, w / h, 0.1, 100);
        let theta = 0;
        let targetTheta = 0;
        let phi = 1.24;
        let targetPhi = 1.24;
        const camRadius = 4.65;
        const lookTarget = new THREE_MOD.Vector3(0, 0.88, 0);

        // Lighting
        const hemiLight = new THREE_MOD.HemisphereLight(0xe0f2fe, 0x86efac, 1.35);
        scene.add(hemiLight);

        const sunLight = new THREE_MOD.DirectionalLight(0xfffbeb, 2.05);
        sunLight.position.set(3.2, 5.4, 3.8);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.width = 1024;
        sunLight.shadow.mapSize.height = 1024;
        sunLight.shadow.radius = 2.5;
        sunLight.shadow.camera.near = 0.5;
        sunLight.shadow.camera.far = 16;
        sunLight.shadow.camera.left = -3;
        sunLight.shadow.camera.right = 3;
        sunLight.shadow.camera.top = 3;
        sunLight.shadow.camera.bottom = -3;
        scene.add(sunLight);

        const rimLight = new THREE_MOD.DirectionalLight(0x7dd3fc, 0.9);
        rimLight.position.set(-3.4, 2.8, -2.8);
        scene.add(rimLight);

        const pedGlowLight = new THREE_MOD.PointLight(0xfbbf24, 0.8, 6);
        pedGlowLight.position.set(0, 0.6, 0.9);
        scene.add(pedGlowLight);

        // 3D Floating Toy Island Diorama
        const islandGroup = new THREE_MOD.Group();
        scene.add(islandGroup);

        const topGeo = new THREE_MOD.CylinderGeometry(2.15, 2.24, 0.24, 42);
        const topMat = new THREE_MOD.MeshStandardMaterial({
          color: 0x6ee7b7,
          roughness: 0.72,
          metalness: 0.04,
        });
        const topMesh = new THREE_MOD.Mesh(topGeo, topMat);
        topMesh.position.y = -0.14;
        topMesh.receiveShadow = true;
        islandGroup.add(topMesh);

        const baseGeo = new THREE_MOD.CylinderGeometry(2.22, 1.32, 0.56, 42);
        const baseMat = new THREE_MOD.MeshStandardMaterial({
          color: 0xfcd34d,
          roughness: 0.68,
          metalness: 0.04,
        });
        const baseMesh = new THREE_MOD.Mesh(baseGeo, baseMat);
        baseMesh.position.y = -0.54;
        baseMesh.receiveShadow = true;
        islandGroup.add(baseMesh);

        // Glowing pedestal ring around pet
        const ringGeo = new THREE_MOD.TorusGeometry(1.18, 0.055, 14, 48);
        const ringMat = new THREE_MOD.MeshStandardMaterial({
          color: 0xfbbf24,
          emissive: 0xf59e0b,
          emissiveIntensity: 0.45,
          roughness: 0.3,
          metalness: 0.15,
        });
        const ringMesh = new THREE_MOD.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        ringMesh.position.y = -0.01;
        islandGroup.add(ringMesh);

        // Decorative pastel pebbles / glowing star crystals around island rim
        const decorGeo = new THREE_MOD.OctahedronGeometry(0.11, 1);
        const decorPalette = [0xfbbf24, 0xfb7185, 0x38bdf8, 0x34d399, 0xa78bfa, 0xfde68a];
        const decorMeshes: THREE.Mesh[] = [];
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2 + 0.35;
          const r = 1.65 + (i % 2) * 0.24;
          const m = new THREE_MOD.Mesh(
            decorGeo,
            new THREE_MOD.MeshStandardMaterial({
              color: decorPalette[i]!,
              emissive: decorPalette[i]!,
              emissiveIntensity: 0.12,
              roughness: 0.35,
            })
          );
          m.position.set(Math.cos(ang) * r, 0.04, Math.sin(ang) * r);
          m.castShadow = true;
          islandGroup.add(m);
          decorMeshes.push(m);
        }

        // Day fluffy cloud puffs
        const cloudGroup = new THREE_MOD.Group();
        const puffGeo = new THREE_MOD.SphereGeometry(0.26, 12, 12);
        const puffMat = new THREE_MOD.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.9,
          metalness: 0.0,
        });
        const cloudSpecs = [
          [-2.35, 2.15, -1.7, 1.0],
          [-2.05, 2.26, -1.65, 1.2],
          [-1.78, 2.12, -1.7, 0.95],
          [2.1, 2.35, -1.9, 1.05],
          [2.42, 2.46, -1.85, 1.25],
          [2.7, 2.32, -1.9, 0.9],
        ] as const;
        for (const [cx, cy, cz, cs] of cloudSpecs) {
          const puff = new THREE_MOD.Mesh(puffGeo, puffMat);
          puff.position.set(cx, cy, cz);
          puff.scale.setScalar(cs);
          cloudGroup.add(puff);
        }
        scene.add(cloudGroup);

        // Night crescent orb
        const moonMesh = new THREE_MOD.Mesh(
          new THREE_MOD.SphereGeometry(0.32, 18, 18),
          new THREE_MOD.MeshStandardMaterial({
            color: 0xfef3c7,
            emissive: 0xfbbf24,
            emissiveIntensity: 0.6,
            roughness: 0.4,
          })
        );
        moonMesh.position.set(2.2, 2.55, -2.2);
        scene.add(moonMesh);

        // Lightweight floating fireflies / sun motes (80 particles, single Points draw call)
        const PARTICLE_COUNT = 80;
        const pPositions = new Float32Array(PARTICLE_COUNT * 3);
        const pSeeds = new Float32Array(PARTICLE_COUNT);
        for (let i = 0; i < PARTICLE_COUNT; i++) {
          const ang = i * 2.39996;
          const rad = 0.9 + (i % 7) * 0.28;
          pPositions[i * 3] = Math.cos(ang) * rad;
          pPositions[i * 3 + 1] = 0.25 + (i % 10) * 0.24;
          pPositions[i * 3 + 2] = Math.sin(ang) * rad;
          pSeeds[i] = i * 0.37;
        }
        const pGeo = new THREE_MOD.BufferGeometry();
        pGeo.setAttribute('position', new THREE_MOD.BufferAttribute(pPositions, 3));
        const pTex = createCircleParticleTexture(THREE_MOD);
        const pMat = new THREE_MOD.PointsMaterial({
          size: 0.14,
          map: pTex ?? undefined,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          color: 0xfde68a,
        });
        const particles = new THREE_MOD.Points(pGeo, pMat);
        scene.add(particles);

        // Pet container pivot
        const petPivot = new THREE_MOD.Group();
        scene.add(petPivot);

        const applyTheme = (mode: 'day' | 'night', accentHex: string) => {
          const isNight = mode === 'night';
          hemiLight.color.setHex(isNight ? 0x64748b : 0xe0f2fe);
          hemiLight.groundColor.setHex(isNight ? 0x0f172a : 0x86efac);
          hemiLight.intensity = isNight ? 0.95 : 1.38;

          sunLight.color.setHex(isNight ? 0xcbd5e1 : 0xfffbeb);
          sunLight.intensity = isNight ? 1.45 : 2.1;

          topMat.color.setHex(isNight ? 0x1e294d : 0x6ee7b7);
          baseMat.color.setHex(isNight ? 0x131b34 : 0xfcd34d);

          cloudGroup.visible = !isNight;
          moonMesh.visible = isNight;

          pMat.color.setHex(isNight ? 0xfde68a : 0xffffff);
          pMat.opacity = isNight ? 0.9 : 0.72;

          const parsedAccent = new THREE_MOD.Color(accentHex || '#38BDF8');
          ringMat.color.copy(parsedAccent);
          ringMat.emissive.copy(parsedAccent);
          pedGlowLight.color.copy(parsedAccent);
          for (const dm of decorMeshes) {
            const mat = dm.material as THREE.MeshStandardMaterial;
            mat.emissiveIntensity = isNight ? 0.45 : 0.12;
          }
        };

        applyTheme(themeRef.current, accentRef.current);

        sceneStateRef.current = {
          THREE: THREE_MOD,
          petPivot,
          petContent: null,
          mixer: null,
          applyTheme,
          theta,
        };

        // Direct Touch Care + Orbit Controls
        const raycaster = new THREE_MOD.Raycaster();
        const ndc = new THREE_MOD.Vector2(0, 0);
        let gazeTargetX = 0;
        let gazeTargetY = 0;
        let pointerDown = false;
        let startedOnPet = false;
        let downAtMs = 0;
        let downX = 0;
        let downY = 0;
        let prevX = 0;
        let prevY = 0;
        let totalTravel = 0;
        let rubAccum = 0;
        let rubEnergy = 0;
        let boopEnergy = 0;
        let animStartedAt = performance.now();
        let lastAnim: PetAnimationType = animRef.current;

        const updateNdc = (clientX: number, clientY: number) => {
          const rect = dom.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return { nx: 0.5, ny: 0.5 };
          const nx = (clientX - rect.left) / rect.width;
          const ny = (clientY - rect.top) / rect.height;
          ndc.x = nx * 2 - 1;
          ndc.y = -(ny * 2 - 1);
          gazeTargetX = Math.max(-1, Math.min(1, ndc.x));
          gazeTargetY = Math.max(-1, Math.min(1, ndc.y));
          return { nx, ny };
        };

        const hitsPet = (): boolean => {
          raycaster.setFromCamera(ndc, camera);
          return raycaster.intersectObjects([petPivot], true).length > 0;
        };

        const onPointerDown = (e: PointerEvent) => {
          pointerDown = true;
          downAtMs = performance.now();
          downX = e.clientX;
          downY = e.clientY;
          prevX = e.clientX;
          prevY = e.clientY;
          totalTravel = 0;
          rubAccum = 0;
          updateNdc(e.clientX, e.clientY);
          startedOnPet = hitsPet();
          try {
            dom.setPointerCapture(e.pointerId);
          } catch {
            /* ignore unsupported */
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          const { nx, ny } = updateNdc(e.clientX, e.clientY);
          if (!pointerDown) return;
          const dx = e.clientX - prevX;
          const dy = e.clientY - prevY;
          prevX = e.clientX;
          prevY = e.clientY;
          const dist = Math.hypot(dx, dy);
          totalTravel += dist;

          if (startedOnPet || hitsPet()) {
            rubAccum += dist;
            rubEnergy = Math.min(1, rubEnergy + dist * 0.015);
            if (rubAccum >= 28) {
              rubAccum = 0;
              onRubRef.current?.(nx, ny, Math.min(1, 0.5 + rubEnergy * 0.5));
            }
          } else {
            targetTheta -= dx * 0.0095;
            targetPhi = Math.max(0.88, Math.min(1.48, targetPhi - dy * 0.006));
          }
        };

        const onPointerUp = (e: PointerEvent) => {
          if (!pointerDown) return;
          pointerDown = false;
          const elapsed = performance.now() - downAtMs;
          const distFromDown = Math.hypot(e.clientX - downX, e.clientY - downY);
          if (startedOnPet && totalTravel < 14 && distFromDown < 14 && elapsed < 320) {
            boopEnergy = 1;
            onBoopRef.current?.();
          }
          startedOnPet = false;
        };

        const onDoubleClick = () => {
          targetTheta = 0;
          targetPhi = 1.24;
        };

        dom.addEventListener('pointerdown', onPointerDown);
        dom.addEventListener('pointermove', onPointerMove);
        dom.addEventListener('pointerup', onPointerUp);
        dom.addEventListener('pointercancel', onPointerUp);
        dom.addEventListener('dblclick', onDoubleClick);

        // ResizeObserver for container-aware sizing
        resizeObserver = new ResizeObserver((entries) => {
          if (!renderer || disposed) return;
          const rect = entries[0]?.contentRect;
          if (!rect || rect.width <= 0 || rect.height <= 0) return;
          renderer.setSize(rect.width, rect.height, false);
          camera.aspect = rect.width / rect.height;
          camera.updateProjectionMatrix();
        });
        resizeObserver.observe(container);

        // Timer & Animation Loop
        const timer = new THREE_MOD.Timer();
        timer.connect(document);

        const animate = (timestamp: number) => {
          if (!renderer || disposed) return;
          timer.update(timestamp);
          const dt = Math.min(0.05, timer.getDelta());
          const elapsed = timer.getElapsed();

          if (animRef.current !== lastAnim) {
            lastAnim = animRef.current;
            animStartedAt = timestamp;
            if (lastAnim !== 'idle' && sceneStateRef.current.happyAction) {
              sceneStateRef.current.happyAction.reset().play();
            }
          }
          const animSec = Math.max(0, (timestamp - animStartedAt) / 1000);

          // Update GLB animation mixer if model contains embedded clips
          sceneStateRef.current.mixer?.update(dt);

          // Decay interactive care energies
          rubEnergy = Math.max(0, rubEnergy - dt * 1.45);
          boopEnergy = Math.max(0, boopEnergy - dt * 2.4);

          // Smooth spherical camera orbit
          theta += (targetTheta - theta) * Math.min(1, dt * 8);
          phi += (targetPhi - phi) * Math.min(1, dt * 8);
          sceneStateRef.current.theta = theta;
          camera.position.set(
            camRadius * Math.sin(phi) * Math.sin(theta),
            camRadius * Math.cos(phi) + 0.55,
            camRadius * Math.sin(phi) * Math.cos(theta)
          );
          camera.lookAt(lookTarget);

          // Hover cursor feedback
          if (!pointerDown) {
            dom.style.cursor = hitsPet() ? 'pointer' : 'grab';
          } else {
            dom.style.cursor = startedOnPet ? 'pointer' : 'grabbing';
          }

          // Ambient island & particle motion
          if (!reducedRef.current) {
            islandGroup.position.y = Math.sin(elapsed * 1.2) * 0.03;
            cloudGroup.position.x = Math.sin(elapsed * 0.35) * 0.35;
            const posAttr = pGeo.attributes.position as THREE.BufferAttribute;
            const arr = posAttr.array as Float32Array;
            for (let i = 0; i < PARTICLE_COUNT; i++) {
              arr[i * 3 + 1] += dt * (0.14 + (i % 3) * 0.04);
              arr[i * 3] += Math.sin(elapsed * 1.1 + pSeeds[i]!) * dt * 0.08;
              if (arr[i * 3 + 1]! > 2.8) {
                arr[i * 3 + 1] = 0.15;
              }
            }
            posAttr.needsUpdate = true;
          }

          // Pet 3D Choreography (layered over GLB or 3D clay standee)
          let py = 0;
          let px = 0;
          let pz = 0;
          let rx = 0;
          let ry = 0;
          let rz = 0;
          let sx = 1;
          let sy = 1;
          let sz = 1;

          const activeAnim = animRef.current;
          const mouth = Math.max(0, Math.min(1, mouthRef.current));

          if (!reducedRef.current) {
            const breathe = Math.sin(elapsed * 2.4);
            py += breathe * 0.025;
            sy *= 1 + breathe * 0.018;
            sx *= 1 - breathe * 0.012;
            sz *= 1 - breathe * 0.012;

            switch (activeAnim) {
              case 'flip': {
                const p = (animSec / 1.25) % 1;
                if (p < 0.2) {
                  const u = Math.sin((p / 0.2) * Math.PI * 0.5);
                  sy *= 1 - u * 0.22;
                  sx *= 1 + u * 0.16;
                  sz *= 1 + u * 0.16;
                } else if (p < 0.8) {
                  const u = (p - 0.2) / 0.6;
                  py += Math.sin(u * Math.PI) * 1.15;
                  rx -= u * Math.PI * 2;
                } else {
                  const u = Math.sin(((p - 0.8) / 0.2) * Math.PI);
                  sy *= 1 - u * 0.2;
                  sx *= 1 + u * 0.18;
                }
                break;
              }
              case 'spin': {
                const p = (animSec / 1.1) % 1;
                py += Math.sin(p * Math.PI) * 0.45;
                ry += p * Math.PI * 2;
                break;
              }
              case 'dance': {
                const w = animSec * Math.PI * 3;
                const hop = Math.abs(Math.cos(w));
                px += Math.sin(w) * 0.18;
                py += hop * 0.24;
                rz += -Math.sin(w) * 0.18;
                ry += Math.sin(w) * 0.25;
                break;
              }
              case 'sing': {
                const w = animSec * Math.PI * 2.5;
                const pulse = (Math.sin(w * 2) + 1) * 0.5;
                py += Math.abs(Math.sin(w)) * 0.16;
                rz += Math.sin(w) * 0.12;
                ry += Math.sin(w) * 0.18;
                sy *= 1 + pulse * 0.06;
                break;
              }
              case 'clap': {
                const strike = Math.pow(Math.max(0, Math.sin(animSec * Math.PI * 3.2)), 2);
                py += strike * 0.22;
                sx *= 1 + strike * 0.12;
                sy *= 1 - strike * 0.08;
                break;
              }
              case 'bow': {
                const p = (animSec / 1.4) % 1;
                const depth = p < 0.7 ? Math.sin((p / 0.7) * Math.PI) : 0;
                rx += depth * 0.52;
                pz += depth * 0.14;
                break;
              }
              case 'zoom': {
                const w = animSec * Math.PI * 3.2;
                px += Math.sin(w) * 0.42;
                pz += Math.cos(w) * 0.22;
                py += Math.abs(Math.sin(w)) * 0.35;
                rx += 0.22;
                rz += -Math.sin(w) * 0.24;
                break;
              }
              case 'sparkle': {
                py += 0.22 + Math.sin(animSec * 4) * 0.12;
                ry += animSec * 1.4;
                const glow = 1 + Math.sin(animSec * 8) * 0.07;
                sx *= glow;
                sy *= glow;
                sz *= glow;
                break;
              }
              case 'hug':
              case 'bounce': {
                const hop = Math.abs(Math.sin(animSec * Math.PI * 2.8));
                py += hop * 0.34;
                sy *= 1 - (1 - hop) * 0.08;
                sx *= 1 + (1 - hop) * 0.08;
                if (activeAnim === 'hug') {
                  pz += 0.18;
                  rx += 0.08;
                }
                break;
              }
              case 'idle':
              default:
                break;
            }

            // Finger gaze tracking
            ry += gazeTargetX * 0.22;
            rx += -gazeTargetY * 0.09;

            // Rub purr & Boop giggle spring
            if (rubEnergy > 0.01) {
              rz += Math.sin(elapsed * 22) * 0.08 * rubEnergy;
              sy *= 1 - Math.sin(elapsed * 16) * 0.05 * rubEnergy;
              sx *= 1 + Math.sin(elapsed * 16) * 0.06 * rubEnergy;
              pz += rubEnergy * 0.12;
            }
            if (boopEnergy > 0.01) {
              const bHop = Math.sin(boopEnergy * Math.PI);
              py += bHop * 0.32;
              sy *= 1 + bHop * 0.14;
              sx *= 1 - bHop * 0.09;
            }
            if (mouth > 0.04) {
              py += mouth * 0.07;
              sy *= 1 + mouth * 0.08;
              sx *= 1 + mouth * 0.04;
            }
          }

          petPivot.position.set(px, py, pz);
          petPivot.rotation.set(rx, ry, rz);
          petPivot.scale.set(sx, sy, sz);

          ringMat.emissiveIntensity =
            0.35 + (activeAnim !== 'idle' ? 0.45 : 0) + rubEnergy * 0.55;
          pedGlowLight.intensity = 0.7 + rubEnergy * 1.1 + (activeAnim !== 'idle' ? 0.5 : 0);

          renderer.render(scene, camera);
        };

        renderer.setAnimationLoop(animate);

        const onVisibility = () => {
          if (!renderer || disposed) return;
          if (document.hidden) renderer.setAnimationLoop(null);
          else renderer.setAnimationLoop(animate);
        };
        document.addEventListener('visibilitychange', onVisibility);

        cleanupListeners = () => {
          document.removeEventListener('visibilitychange', onVisibility);
          dom.removeEventListener('pointerdown', onPointerDown);
          dom.removeEventListener('pointermove', onPointerMove);
          dom.removeEventListener('pointerup', onPointerUp);
          dom.removeEventListener('pointercancel', onPointerUp);
          dom.removeEventListener('dblclick', onDoubleClick);
        };

        if (!disposed) {
          setWebglReady(true);
        }
      } catch {
        // Headless / WebGL unavailable — graceful CSS 2.5D fallback stays visible
        if (!disposed) {
          setWebglReady(false);
        }
      }
    };

    void init();

    return () => {
      disposed = true;
      cleanupListeners?.();
      resizeObserver?.disconnect();
      if (sceneStateRef.current.petContent) {
        disposeThreeSubtree(sceneStateRef.current.petContent);
      }
      sceneStateRef.current.mixer?.stopAllAction();
      if (renderer) {
        renderer.setAnimationLoop(null);
        renderer.dispose();
      }
      if (mount) {
        mount.innerHTML = '';
      }
      sceneStateRef.current = {};
      setWebglReady(false);
    };
  }, []);

  useEffect(() => {
    const canvas = mountRef.current?.querySelector('canvas');
    if (canvas) {
      canvas.setAttribute(
        'aria-label',
        `${altText} interactive 3D stage. Tap or rub pet to play, drag outside to spin.`
      );
    }
  }, [altText, webglReady]);

  useEffect(() => {
    setImgError(false);
  }, [portraitSrc]);

  // Swap 3D GLB model or 3D Volumetric Clay Standee when portraitSrc / model3dUrl changes
  useEffect(() => {
    if (!webglReady) return;
    const state = sceneStateRef.current;
    const THREE_MOD = state.THREE;
    const petPivot = state.petPivot;
    if (!THREE_MOD || !petPivot) return;

    let cancelled = false;

    const clearPrevious = () => {
      state.mixer?.stopAllAction();
      state.mixer = null;
      state.happyAction = null;
      if (state.accessoryGroup && state.petContent) {
        state.petContent.remove(state.accessoryGroup);
        disposeThreeSubtree(state.accessoryGroup);
        state.accessoryGroup = null;
      }
      if (state.petContent) {
        petPivot.remove(state.petContent);
        disposeThreeSubtree(state.petContent);
        state.petContent = null;
      }
    };

    const attachNormalized = (
      obj: THREE.Object3D,
      mixer?: THREE.AnimationMixer | null,
      happyAction?: THREE.AnimationAction | null
    ) => {
      if (cancelled) {
        disposeThreeSubtree(obj);
        return;
      }
      clearPrevious();
      obj.updateMatrixWorld(true);
      const box = new THREE_MOD.Box3().setFromObject(obj);
      const size = new THREE_MOD.Vector3();
      const center = new THREE_MOD.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const wrapper = new THREE_MOD.Group();
      obj.position.set(-center.x, -box.min.y, -center.z);
      wrapper.add(obj);

      const maxSpan = Math.max(size.x, size.y, size.z, 0.01);
      wrapper.scale.setScalar(1.88 / maxSpan);
      wrapper.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });

      const heroGroup = new THREE_MOD.Group();
      heroGroup.add(wrapper);

      petPivot.add(heroGroup);
      state.petContent = heroGroup;
      state.mixer = mixer ?? null;
      state.happyAction = happyAction ?? null;
      syncAccessoryAttachment();

      onSnapshotReadyRef.current?.(async () => {
        if (!state.petContent) return null;
        return {
          object3d: state.petContent,
          yawRad: state.theta ?? 0.15,
        };
      });
    };

    const loadStandeeFallback = () => {
      if (!portraitSrc || cancelled) return;
      const loader = new THREE_MOD.TextureLoader();
      loader.setCrossOrigin('anonymous');
      loader.load(
        portraitSrc,
        (tex) => {
          if (cancelled) {
            tex.dispose();
            return;
          }
          tex.colorSpace = THREE_MOD.SRGBColorSpace;
          const group = new THREE_MOD.Group();
          const planeGeo = new THREE_MOD.PlaneGeometry(1.75, 1.75);
          const frontMat = new THREE_MOD.MeshStandardMaterial({
            map: tex,
            transparent: true,
            alphaTest: 0.35,
            roughness: 0.45,
            metalness: 0.05,
            side: THREE_MOD.FrontSide,
          });
          const front = new THREE_MOD.Mesh(planeGeo, frontMat);
          front.position.y = 0.88;
          front.position.z = 0.03;
          front.castShadow = true;
          group.add(front);

          const backMat = new THREE_MOD.MeshStandardMaterial({
            map: tex,
            color: new THREE_MOD.Color(accentRef.current || '#38BDF8').lerp(
              new THREE_MOD.Color(0xffffff),
              0.45
            ),
            transparent: true,
            alphaTest: 0.35,
            roughness: 0.55,
            side: THREE_MOD.BackSide,
          });
          const back = new THREE_MOD.Mesh(planeGeo, backMat);
          back.position.y = 0.88;
          back.position.z = -0.03;
          back.castShadow = true;
          group.add(back);

          attachNormalized(group, null);
        },
        undefined,
        () => {
          // Ignore texture decode errors in non-DOM envs
        }
      );
    };

    const loadModel = async () => {
      if (model3dUrl) {
        try {
          const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
          const loader = new GLTFLoader();
          loader.setCrossOrigin('anonymous');
          const gltf = await loader.loadAsync(model3dUrl);
          if (cancelled) {
            disposeThreeSubtree(gltf.scene);
            return;
          }
          let mixer: THREE.AnimationMixer | null = null;
          let happyAction: THREE.AnimationAction | null = null;
          if (gltf.animations && gltf.animations.length > 0) {
            mixer = new THREE_MOD.AnimationMixer(gltf.scene);
            const idleClip =
              gltf.animations.find((c) => c.name === 'Idle') || gltf.animations[0]!;
            mixer.clipAction(idleClip).play();
            const hopClip = gltf.animations.find((c) => c.name === 'HappyHop');
            if (hopClip) {
              happyAction = mixer.clipAction(hopClip);
              happyAction.setLoop(THREE_MOD.LoopOnce, 1);
            }
          }
          attachNormalized(gltf.scene, mixer, happyAction);
          return;
        } catch {
          // Graceful fallback to volumetric clay standee if GLB cannot load
        }
      }
      loadStandeeFallback();
    };

    void loadModel();

    return () => {
      cancelled = true;
    };
  }, [webglReady, portraitSrc, model3dUrl]);

  useEffect(() => {
    if (!webglReady) return;
    syncAccessoryAttachment();
  }, [webglReady, accessoryId]);

  return (
    <div
      ref={containerRef}
      data-testid="pet-3d-stage"
      className="relative w-full h-full flex items-center justify-center overflow-hidden select-none"
      style={{ touchAction: 'none' }}
    >
      <div
        data-testid="pet-animated-avatar"
        data-animation={animation}
        data-mouth-open={mouthOpenness > 0.05 ? 'true' : 'false'}
        data-stage-mode={model3dUrl ? '3d-glb' : '3d-diorama'}
        data-rig-mode={model3dUrl ? '3d-glb' : '3d-diorama'}
        onClick={() => {
          if (!webglReady) {
            onBoopPet?.();
          }
        }}
        className={`relative w-full h-full flex items-center justify-center ${
          webglReady ? '' : animClassName
        }`}
        title={altText}
      >
        {/* Interactive Three.js WebGL Viewport */}
        <div
          ref={mountRef}
          className="absolute inset-0 w-full h-full z-10"
        />

        {/* SSR & non-WebGL clean 2.5D figure fallback (hidden visually once WebGL mounts) */}
        <img
          src={portraitSrc}
          alt={altText}
          data-testid="pet-25d-portrait-img"
          onError={() => setImgError(true)}
          className={`relative z-[5] w-40 h-40 sm:w-48 sm:h-48 object-contain filter drop-shadow-[0_14px_24px_rgba(15,23,42,0.35)] transition-opacity duration-200 ${
            imgError ? 'hidden' : webglReady ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        />

        <div
          aria-hidden="true"
          data-testid="pet-skeletal-bone-layers"
          className="sr-only pointer-events-none"
        />

        <span
          data-testid="pet-emoji-fallback"
          className={`${imgError && !webglReady ? 'block' : 'hidden'} text-8xl leading-none select-none`}
        >
          {speciesEmoji}
        </span>

        {mouthOpenness > 0.08 && (
          <div
            data-testid="pet-vocal-lipsync-aura"
            className="pointer-events-none absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 z-20 flex items-center justify-center"
            style={{
              opacity: Math.min(1, mouthOpenness * 1.1),
              transform: `translate(-50%, -50%) scale(${0.85 + mouthOpenness * 0.45})`,
            }}
          >
            <div className="w-16 h-10 rounded-full border-2 border-amber-300/75 shadow-[0_0_14px_rgba(251,191,36,0.75)]" />
          </div>
        )}
      </div>
    </div>
  );
};
