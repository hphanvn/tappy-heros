/**
 * Offline Pre-Generated 3D Pet Database Builder & R2 CDN Publisher.
 *
 * Modes:
 *   --mode=starter   (default, $0 cost) Builds animated claymorphic 3D toybox .glb files
 *                    for the 20 flagship hero species and writes app/public/pets/catalog/v1/.
 *   --mode=ai        Generates Gemini 2D concept + Meshy/Tripo 3D .glb for selected species.
 *   --import-glb=DIR Imports hand-made / Blender <speciesId>.glb files into catalog.json.
 *   --upload         Pushes generated .glb files + catalog.json to Cloudflare R2 upload worker.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  axisAngleQuat,
  buildAnimatedGlb,
  createCone,
  createCylinder,
  createEllipsoid,
  createSphere,
  createTorus,
  inspectGlb,
} from './glbBuilder.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

export const FLAGSHIP_PET_SPECS = [
  { speciesId: 'cyber_pup', archetype: 'pup', primary: '#F8FAFC', secondary: '#38BDF8', belly: '#E0F2FE', cheek: '#FB7185', accent: '#0EA5E9', hornOrVisor: 'visor' },
  { speciesId: 'starlight_owl', archetype: 'owl', primary: '#7C3AED', secondary: '#C084FC', belly: '#F3E8FF', cheek: '#F472B6', accent: '#FBBF24', hornOrVisor: 'tufts' },
  { speciesId: 'honey_bear', archetype: 'bear', primary: '#D97706', secondary: '#B45309', belly: '#FEF3C7', cheek: '#FB7185', accent: '#F59E0B' },
  { speciesId: 'cloud_kitty', archetype: 'cat', primary: '#FFFDF7', secondary: '#FDE68A', belly: '#F8FAFC', cheek: '#FDA4AF', accent: '#F472B6' },
  { speciesId: 'pocket_dragon', archetype: 'dragon', primary: '#10B981', secondary: '#FBBF24', belly: '#FEF3C7', cheek: '#FB7185', accent: '#F97316', hornOrVisor: 'horns' },
  { speciesId: 'cotton_bunny', archetype: 'bunny', primary: '#FDF2F8', secondary: '#FBCFE8', belly: '#FFFFFF', cheek: '#FB7185', accent: '#EC4899' },
  { speciesId: 'bamboo_panda', archetype: 'panda', primary: '#FFFFFF', secondary: '#1E293B', belly: '#F1F5F9', cheek: '#FDA4AF', accent: '#22C55E' },
  { speciesId: 'moon_unicorn', archetype: 'unicorn', primary: '#F5F3FF', secondary: '#A78BFA', belly: '#FFFFFF', cheek: '#F472B6', accent: '#FBBF24', hornOrVisor: 'unicorn' },
  { speciesId: 'phoenix_chick', archetype: 'bird', primary: '#F97316', secondary: '#EF4444', belly: '#FEF08A', cheek: '#FB7185', accent: '#FACC15' },
  { speciesId: 'mystic_fox', archetype: 'fox', primary: '#EA580C', secondary: '#FFF7ED', belly: '#FFEDD5', cheek: '#FB7185', accent: '#C084FC' },
  { speciesId: 'bubble_otter', archetype: 'otter', primary: '#92400E', secondary: '#38BDF8', belly: '#FEF3C7', cheek: '#FDA4AF', accent: '#0284C7' },
  { speciesId: 'minty_seal', archetype: 'seal', primary: '#A7F3D0', secondary: '#34D399', belly: '#ECFDF5', cheek: '#FB7185', accent: '#059669' },
  { speciesId: 'sparkle_axolotl', archetype: 'axolotl', primary: '#F9A8D4', secondary: '#EC4899', belly: '#FCE7F3', cheek: '#F43F5E', accent: '#FBBF24' },
  { speciesId: 'crystal_penguin', archetype: 'penguin', primary: '#0F172A', secondary: '#38BDF8', belly: '#F8FAFC', cheek: '#FB7185', accent: '#F59E0B' },
  { speciesId: 'fluffy_corgi', archetype: 'pup', primary: '#F59E0B', secondary: '#FFFBEB', belly: '#FFFFFF', cheek: '#FB7185', accent: '#10B981' },
  { speciesId: 'cozy_capybara', archetype: 'bear', primary: '#A16207', secondary: '#713F12', belly: '#FDE68A', cheek: '#FB7185', accent: '#F97316' },
  { speciesId: 'blaze_lion_cub', archetype: 'cat', primary: '#FBBF24', secondary: '#DC2626', belly: '#FEF3C7', cheek: '#FB7185', accent: '#EA580C', hornOrVisor: 'mane' },
  { speciesId: 'kungfu_redpanda', archetype: 'fox', primary: '#C2410C', secondary: '#292524', belly: '#FED7AA', cheek: '#FB7185', accent: '#EAB308' },
  { speciesId: 'sprout_frog', archetype: 'frog', primary: '#4ADE80', secondary: '#16A34A', belly: '#DCFCE7', cheek: '#FDA4AF', accent: '#FACC15' },
  { speciesId: 'astro_puppy', archetype: 'pup', primary: '#E2E8F0', secondary: '#6366F1', belly: '#FFFFFF', cheek: '#FB7185', accent: '#FBBF24', hornOrVisor: 'visor' },
];

function buildStarterPetGlb(spec) {
  // Node indices:
  // 0: PetRoot (vertical hop animation)
  // 1: TorsoGroup (squash/stretch breathing)
  // 2: BellyPatch (child of 1)
  // 3: Collar/AccentRing (child of 1)
  // 4: HeadGroup (tilt/nod animation, child of 1)
  // 5,6: Cheeks (child of 4)
  // 7,8: Eye whites/irises + pupils (child of 4)
  // 9,10: Specular eye highlights (child of 4)
  // 11: Snout/Beak (child of 4)
  // 12: Nose/Gem (child of 4)
  // 13: EarL (animated wiggle, child of 4)
  // 14: EarR (animated wiggle, child of 4)
  // 15: TailGroup (animated wag, child of 1)
  // 16..19: Paws / Wings (children of 1)
  // 20+: Species signature flair (horns, unicorn horn, gills, visor, tufts)

  const nodes = [];
  const pushNode = (n) => {
    nodes.push(n);
    return nodes.length - 1;
  };

  const ROOT = pushNode({ name: 'PetRoot', translation: [0, 0, 0] }); // 0
  const TORSO = pushNode({
    name: 'Torso',
    parentIndex: ROOT,
    translation: [0, 0.42, 0],
    geometry: createEllipsoid(0.42, 0.44, 0.38, 12, 9),
    colorHex: spec.primary,
    roughness: 0.38,
  }); // 1

  pushNode({
    name: 'Belly',
    parentIndex: TORSO,
    translation: [0, -0.04, 0.14],
    geometry: createEllipsoid(0.3, 0.32, 0.28, 10, 8),
    colorHex: spec.belly,
    roughness: 0.48,
  }); // 2

  pushNode({
    name: 'Collar',
    parentIndex: TORSO,
    translation: [0, 0.3, 0],
    rotation: axisAngleQuat(1, 0, 0, Math.PI * 0.06),
    geometry: createTorus(0.28, 0.055, 8, 12),
    colorHex: spec.accent,
    roughness: 0.28,
    metalness: 0.22,
  }); // 3

  const HEAD = pushNode({
    name: 'HeadGroup',
    parentIndex: TORSO,
    translation: [0, 0.62, 0.04],
    geometry: createEllipsoid(0.46, 0.42, 0.42, 12, 9),
    colorHex: spec.primary,
    roughness: 0.36,
  }); // 4

  // Kawaii rosy cheeks (5, 6)
  pushNode({
    name: 'CheekL',
    parentIndex: HEAD,
    translation: [-0.27, -0.07, 0.34],
    geometry: createEllipsoid(0.085, 0.055, 0.04, 8, 6),
    colorHex: spec.cheek,
    roughness: 0.55,
  });
  pushNode({
    name: 'CheekR',
    parentIndex: HEAD,
    translation: [0.27, -0.07, 0.34],
    geometry: createEllipsoid(0.085, 0.055, 0.04, 8, 6),
    colorHex: spec.cheek,
    roughness: 0.55,
  });

  // Big glossy eyes + sparkle highlights (7, 8, 9, 10)
  pushNode({
    name: 'EyeL',
    parentIndex: HEAD,
    translation: [-0.16, 0.05, 0.36],
    geometry: createSphere(0.075, 8, 6),
    colorHex: '#0F172A',
    roughness: 0.12,
    metalness: 0.1,
  });
  pushNode({
    name: 'EyeR',
    parentIndex: HEAD,
    translation: [0.16, 0.05, 0.36],
    geometry: createSphere(0.075, 8, 6),
    colorHex: '#0F172A',
    roughness: 0.12,
    metalness: 0.1,
  });
  pushNode({
    name: 'SparkL',
    parentIndex: HEAD,
    translation: [-0.135, 0.078, 0.42],
    geometry: createSphere(0.025, 6, 5),
    colorHex: '#FFFFFF',
    emissiveHex: '#FFFFFF',
    roughness: 0.05,
  });
  pushNode({
    name: 'SparkR',
    parentIndex: HEAD,
    translation: [0.185, 0.078, 0.42],
    geometry: createSphere(0.025, 6, 5),
    colorHex: '#FFFFFF',
    emissiveHex: '#FFFFFF',
    roughness: 0.05,
  });

  // Snout / Beak + Nose (11, 12)
  const isBeak = spec.archetype === 'owl' || spec.archetype === 'bird' || spec.archetype === 'penguin';
  pushNode({
    name: 'Muzzle',
    parentIndex: HEAD,
    translation: [0, -0.05, isBeak ? 0.43 : 0.39],
    rotation: isBeak ? axisAngleQuat(1, 0, 0, Math.PI * 0.5) : undefined,
    geometry: isBeak
      ? createCone(0.085, 0.16, 8)
      : createEllipsoid(0.14, 0.095, 0.1, 8, 6),
    colorHex: isBeak ? spec.accent : spec.belly,
    roughness: 0.4,
  });
  pushNode({
    name: 'Nose',
    parentIndex: HEAD,
    translation: [0, isBeak ? -0.02 : -0.015, isBeak ? 0.42 : 0.48],
    geometry: createSphere(isBeak ? 0.025 : 0.045, 7, 5),
    colorHex: isBeak ? spec.accent : '#1E293B',
    roughness: 0.2,
  });

  // Ears / Ear Tufts (13, 14)
  const earCfg = (() => {
    switch (spec.archetype) {
      case 'bunny':
        return { geo: createEllipsoid(0.1, 0.34, 0.08, 8, 7), y: 0.54, x: 0.2, roll: 0.16 };
      case 'cat':
      case 'fox':
      case 'dragon':
        return { geo: createCone(0.14, 0.28, 8), y: 0.42, x: 0.28, roll: 0.34 };
      case 'pup':
        return { geo: createEllipsoid(0.11, 0.23, 0.09, 8, 7), y: 0.18, x: 0.43, roll: 0.48 };
      case 'owl':
      case 'bird':
        return { geo: createCone(0.09, 0.18, 7), y: 0.41, x: 0.25, roll: 0.32 };
      case 'seal':
      case 'penguin':
        return { geo: createSphere(0.07, 7, 5), y: 0.25, x: 0.36, roll: 0.1 };
      default:
        return { geo: createSphere(0.14, 8, 7), y: 0.36, x: 0.31, roll: 0.2 };
    }
  })();

  const EAR_L = pushNode({
    name: 'EarL',
    parentIndex: HEAD,
    translation: [-earCfg.x, earCfg.y, 0],
    rotation: axisAngleQuat(0, 0, 1, earCfg.roll),
    geometry: earCfg.geo,
    colorHex: spec.secondary,
    roughness: 0.42,
  });
  const EAR_R = pushNode({
    name: 'EarR',
    parentIndex: HEAD,
    translation: [earCfg.x, earCfg.y, 0],
    rotation: axisAngleQuat(0, 0, 1, -earCfg.roll),
    geometry: earCfg.geo,
    colorHex: spec.secondary,
    roughness: 0.42,
  });

  // Tail (15)
  const tailGeo =
    spec.archetype === 'fox' || spec.archetype === 'dragon' || spec.archetype === 'otter'
      ? createEllipsoid(0.14, 0.16, 0.32, 8, 7)
      : createSphere(0.14, 8, 7);
  const TAIL = pushNode({
    name: 'Tail',
    parentIndex: TORSO,
    translation: [0, -0.1, -0.44],
    rotation: axisAngleQuat(1, 0, 0, 0.35),
    geometry: tailGeo,
    colorHex: spec.secondary,
    roughness: 0.45,
  });

  // Feet / Front Paws / Wings
  pushNode({
    name: 'FootL',
    parentIndex: TORSO,
    translation: [-0.22, -0.35, 0.14],
    geometry: createEllipsoid(0.13, 0.1, 0.16, 8, 6),
    colorHex: spec.secondary,
    roughness: 0.45,
  });
  pushNode({
    name: 'FootR',
    parentIndex: TORSO,
    translation: [0.22, -0.35, 0.14],
    geometry: createEllipsoid(0.13, 0.1, 0.16, 8, 6),
    colorHex: spec.secondary,
    roughness: 0.45,
  });
  pushNode({
    name: 'ArmL',
    parentIndex: TORSO,
    translation: [-0.42, 0.04, 0.12],
    rotation: axisAngleQuat(0, 0, 1, 0.45),
    geometry:
      spec.archetype === 'owl' || spec.archetype === 'bird' || spec.archetype === 'dragon' || spec.archetype === 'penguin'
        ? createEllipsoid(0.1, 0.25, 0.18, 8, 6)
        : createEllipsoid(0.1, 0.17, 0.11, 8, 6),
    colorHex: spec.secondary,
    roughness: 0.42,
  });
  pushNode({
    name: 'ArmR',
    parentIndex: TORSO,
    translation: [0.42, 0.04, 0.12],
    rotation: axisAngleQuat(0, 0, 1, -0.45),
    geometry:
      spec.archetype === 'owl' || spec.archetype === 'bird' || spec.archetype === 'dragon' || spec.archetype === 'penguin'
        ? createEllipsoid(0.1, 0.25, 0.18, 8, 6)
        : createEllipsoid(0.1, 0.17, 0.11, 8, 6),
    colorHex: spec.secondary,
    roughness: 0.42,
  });

  // Species signature flair
  if (spec.hornOrVisor === 'unicorn') {
    pushNode({
      name: 'UnicornHorn',
      parentIndex: HEAD,
      translation: [0, 0.49, 0.16],
      rotation: axisAngleQuat(1, 0, 0, 0.25),
      geometry: createCone(0.08, 0.34, 8),
      colorHex: '#FBBF24',
      emissiveHex: '#78350F',
      roughness: 0.2,
      metalness: 0.45,
    });
  } else if (spec.hornOrVisor === 'horns') {
    pushNode({
      name: 'DragonHornL',
      parentIndex: HEAD,
      translation: [-0.16, 0.44, -0.02],
      rotation: axisAngleQuat(0, 0, 1, 0.22),
      geometry: createCone(0.07, 0.22, 8),
      colorHex: '#FBBF24',
      roughness: 0.28,
      metalness: 0.3,
    });
    pushNode({
      name: 'DragonHornR',
      parentIndex: HEAD,
      translation: [0.16, 0.44, -0.02],
      rotation: axisAngleQuat(0, 0, 1, -0.22),
      geometry: createCone(0.07, 0.22, 8),
      colorHex: '#FBBF24',
      roughness: 0.28,
      metalness: 0.3,
    });
  } else if (spec.hornOrVisor === 'visor') {
    pushNode({
      name: 'CyberVisor',
      parentIndex: HEAD,
      translation: [0, 0.06, 0.34],
      geometry: createEllipsoid(0.32, 0.09, 0.14, 10, 6),
      colorHex: '#38BDF8',
      emissiveHex: '#0284C7',
      roughness: 0.12,
      metalness: 0.35,
    });
  } else if (spec.archetype === 'panda') {
    pushNode({
      name: 'PandaPatchL',
      parentIndex: HEAD,
      translation: [-0.16, 0.05, 0.34],
      geometry: createEllipsoid(0.13, 0.11, 0.06, 8, 6),
      colorHex: '#1E293B',
      roughness: 0.55,
    });
    pushNode({
      name: 'PandaPatchR',
      parentIndex: HEAD,
      translation: [0.16, 0.05, 0.34],
      geometry: createEllipsoid(0.13, 0.11, 0.06, 8, 6),
      colorHex: '#1E293B',
      roughness: 0.55,
    });
  } else if (spec.archetype === 'axolotl') {
    for (let g = -1; g <= 1; g++) {
      pushNode({
        name: `GillL_${g + 1}`,
        parentIndex: HEAD,
        translation: [-0.46, 0.04 + g * 0.1, 0],
        rotation: axisAngleQuat(0, 0, 1, 1.35 + g * 0.25),
        geometry: createCylinder(0.03, 0.045, 0.2, 6),
        colorHex: '#EC4899',
        roughness: 0.4,
      });
      pushNode({
        name: `GillR_${g + 1}`,
        parentIndex: HEAD,
        translation: [0.46, 0.04 + g * 0.1, 0],
        rotation: axisAngleQuat(0, 0, 1, -(1.35 + g * 0.25)),
        geometry: createCylinder(0.03, 0.045, 0.2, 6),
        colorHex: '#EC4899',
        roughness: 0.4,
      });
    }
  } else if (spec.archetype === 'frog') {
    pushNode({
      name: 'LeafSprout',
      parentIndex: HEAD,
      translation: [0, 0.48, 0],
      geometry: createCylinder(0.025, 0.03, 0.16, 7),
      colorHex: '#16A34A',
      roughness: 0.45,
    });
  }

  // Animations played by THREE.AnimationMixer in Pet3dWorldStage
  const animations = [
    {
      name: 'Idle',
      tracks: [
        {
          nodeIndex: TORSO,
          path: 'scale',
          times: [0, 0.9, 1.8],
          values: [1, 1, 1, 1.03, 0.96, 1.03, 1, 1, 1],
        },
        {
          nodeIndex: HEAD,
          path: 'rotation',
          times: [0, 0.45, 0.9, 1.35, 1.8],
          values: [
            ...axisAngleQuat(0, 0, 1, 0),
            ...axisAngleQuat(0, 0, 1, 0.055),
            ...axisAngleQuat(0, 0, 1, 0),
            ...axisAngleQuat(0, 0, 1, -0.055),
            ...axisAngleQuat(0, 0, 1, 0),
          ],
        },
        {
          nodeIndex: TAIL,
          path: 'rotation',
          times: [0, 0.3, 0.6, 0.9],
          values: [
            ...axisAngleQuat(0, 1, 0, -0.35),
            ...axisAngleQuat(0, 1, 0, 0.35),
            ...axisAngleQuat(0, 1, 0, -0.35),
            ...axisAngleQuat(0, 1, 0, 0.35),
          ],
        },
      ],
    },
    {
      name: 'HappyHop',
      tracks: [
        {
          nodeIndex: ROOT,
          path: 'translation',
          times: [0, 0.18, 0.38, 0.56, 0.72],
          values: [0, 0, 0, 0, 0.32, 0, 0, 0, 0, 0, 0.16, 0, 0, 0, 0],
        },
        {
          nodeIndex: EAR_L,
          path: 'rotation',
          times: [0, 0.18, 0.38, 0.72],
          values: [
            ...axisAngleQuat(0, 0, 1, earCfg.roll),
            ...axisAngleQuat(0, 0, 1, earCfg.roll + 0.25),
            ...axisAngleQuat(0, 0, 1, earCfg.roll - 0.12),
            ...axisAngleQuat(0, 0, 1, earCfg.roll),
          ],
        },
        {
          nodeIndex: EAR_R,
          path: 'rotation',
          times: [0, 0.18, 0.38, 0.72],
          values: [
            ...axisAngleQuat(0, 0, 1, -earCfg.roll),
            ...axisAngleQuat(0, 0, 1, -earCfg.roll - 0.25),
            ...axisAngleQuat(0, 0, 1, -earCfg.roll + 0.12),
            ...axisAngleQuat(0, 0, 1, -earCfg.roll),
          ],
        },
      ],
    },
  ];

  return buildAnimatedGlb({
    name: spec.speciesId,
    nodes,
    animations,
  });
}

function sha256Hex(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function parseCliArgs(argv) {
  const args = {
    mode: 'starter',
    speciesFilter: null,
    importGlbDir: null,
    outDir: null,
    urlBase: null,
    upload: false,
    dryRun: false,
  };
  for (const a of argv) {
    if (a.startsWith('--mode=')) args.mode = a.slice(7).trim();
    else if (a.startsWith('--species=')) {
      args.speciesFilter = new Set(
        a
          .slice(10)
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else if (a.startsWith('--import-glb=')) args.importGlbDir = a.slice(13).trim();
    else if (a.startsWith('--out=')) args.outDir = a.slice(6).trim();
    else if (a.startsWith('--url-base=')) args.urlBase = a.slice(11).trim();
    else if (a === '--upload') args.upload = true;
    else if (a === '--dry-run') args.dryRun = true;
  }
  return args;
}

async function generateAiGlbViaGateway(speciesId) {
  const gwBase = (process.env.GATEWAY_BASE_URL || process.env.VITE_MODEL3D_BASE_URL || '').replace(/\/$/, '');
  const gwToken = process.env.GATEWAY_TOKEN || process.env.VITE_MODEL3D_API_KEY || '';
  if (!gwBase || !gwToken) {
    throw new Error(
      `--mode=ai requires GATEWAY_BASE_URL and GATEWAY_TOKEN (for species ${speciesId})`
    );
  }
  const spec = FLAGSHIP_PET_SPECS.find((s) => s.speciesId === speciesId);
  const prompt = `Cute stylized 3D vinyl toy chibi ${speciesId.replace(/_/g, ' ')}, round soft proportions, glossy kawaii eyes, T-pose friendly standing posture, solid studio background`;

  // Step 1: 2D concept art via Gemini Image route
  const imgRes = await fetch(`${gwBase}/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gwToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ prompt, aspect_ratio: '1:1' }),
  });
  if (!imgRes.ok) {
    throw new Error(`2D concept generation failed for ${speciesId}: HTTP ${imgRes.status}`);
  }
  const imgJson = await imgRes.json();
  const b64 = imgJson?.data?.[0]?.b64_json;
  if (!b64) {
    throw new Error(`Missing b64_json image for ${speciesId}`);
  }
  const dataUrl = b64.startsWith('data:') ? b64 : `data:image/png;base64,${b64}`;

  // Step 2: Image-to-3D task via Meshy/Tripo gateway
  const createRes = await fetch(`${gwBase}/models3d/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${gwToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      image: dataUrl,
      prompt: spec ? `${prompt}, ${spec.primary}` : prompt,
    }),
  });
  if (!createRes.ok) {
    throw new Error(`3D create failed for ${speciesId}: HTTP ${createRes.status}`);
  }
  const created = await createRes.json();
  const taskId = created.task_id;
  const provider = created.provider;

  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const pollRes = await fetch(
      `${gwBase}/models3d/tasks/${encodeURIComponent(taskId)}?provider=${encodeURIComponent(provider)}`,
      { headers: { Authorization: `Bearer ${gwToken}` } }
    );
    if (!pollRes.ok) continue;
    const status = await pollRes.json();
    if (status.status === 'failed') {
      throw new Error(`3D generation failed for ${speciesId}: ${status.error || 'unknown'}`);
    }
    if (status.status === 'succeeded') {
      const root = gwBase.replace(/\/v1$/, '');
      const dlUrl = status.glb_proxy_path.startsWith('http')
        ? status.glb_proxy_path
        : `${root}${status.glb_proxy_path}`;
      const glbRes = await fetch(dlUrl, {
        headers: { Authorization: `Bearer ${gwToken}` },
      });
      if (!glbRes.ok) {
        throw new Error(`GLB download failed for ${speciesId}: HTTP ${glbRes.status}`);
      }
      return new Uint8Array(await glbRes.arrayBuffer());
    }
  }
  throw new Error(`3D generation timed out for ${speciesId}`);
}

async function uploadCatalogFile(uploadBase, token, relativePath, bytes, contentType) {
  const endpoint = `${uploadBase.replace(/\/$/, '')}/pets/v1/${relativePath.replace(/^\/+/, '')}`;
  const res = await fetch(endpoint, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: bytes,
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Upload ${endpoint} failed (${res.status}): ${txt}`);
  }
  return res.json();
}

export async function runGenerator(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  const outDir = path.resolve(
    REPO_ROOT,
    args.outDir ||
      (args.upload || args.mode === 'ai'
        ? 'build/pet-catalog/v1'
        : 'app/public/pets/catalog/v1')
  );
  const cdnPublicBase = (process.env.CDN_PUBLIC_BASE || 'https://cdn.kiddoji.com').replace(
    /\/$/,
    ''
  );
  const urlBase = (
    args.urlBase ||
    (args.upload ? `${cdnPublicBase}/pets/v1` : '/pets/catalog/v1')
  ).replace(/\/$/, '');

  const catalogPath = path.join(outDir, 'catalog.json');
  let existing = { schemaVersion: 1, generatedAt: '', defaultBaseUrl: urlBase, entries: {} };
  try {
    const prevRaw = await fs.readFile(catalogPath, 'utf8');
    const prevParsed = JSON.parse(prevRaw);
    if (prevParsed && typeof prevParsed === 'object' && prevParsed.entries) {
      existing = prevParsed;
    }
  } catch {
    // fresh manifest
  }

  const targetSpecs = FLAGSHIP_PET_SPECS.filter(
    (s) => !args.speciesFilter || args.speciesFilter.has(s.speciesId)
  );

  if (!args.dryRun) {
    await fs.mkdir(outDir, { recursive: true });
  }

  const nextEntries = { ...existing.entries };

  if (args.importGlbDir) {
    const importDir = path.resolve(process.cwd(), args.importGlbDir);
    const files = await fs.readdir(importDir);
    for (const file of files) {
      if (!file.endsWith('.glb')) continue;
      const speciesId = file.replace(/\.glb$/i, '');
      if (args.speciesFilter && !args.speciesFilter.has(speciesId)) continue;
      const raw = new Uint8Array(await fs.readFile(path.join(importDir, file)));
      const info = inspectGlb(raw);
      const speciesDir = path.join(outDir, speciesId);
      if (!args.dryRun) {
        await fs.mkdir(speciesDir, { recursive: true });
        await fs.writeFile(path.join(speciesDir, 'model.glb'), raw);
      }
      nextEntries[speciesId] = {
        speciesId,
        model3dUrl: `${urlBase}/${speciesId}/model.glb`,
        model3dBytes: raw.byteLength,
        model3dSha256: sha256Hex(raw),
        source: 'imported-glb',
        animations: info.animationNames,
      };
      console.log(`imported ${speciesId}: ${raw.byteLength} B (${info.meshCount} meshes)`);
    }
  } else {
    for (const spec of targetSpecs) {
      const glbBytes =
        args.mode === 'ai'
          ? await generateAiGlbViaGateway(spec.speciesId)
          : buildStarterPetGlb(spec);
      const info = inspectGlb(glbBytes);
      const speciesDir = path.join(outDir, spec.speciesId);
      if (!args.dryRun) {
        await fs.mkdir(speciesDir, { recursive: true });
        await fs.writeFile(path.join(speciesDir, 'model.glb'), glbBytes);
      }
      nextEntries[spec.speciesId] = {
        speciesId: spec.speciesId,
        model3dUrl: `${urlBase}/${spec.speciesId}/model.glb`,
        model3dBytes: glbBytes.byteLength,
        model3dSha256: sha256Hex(glbBytes),
        source: args.mode === 'ai' ? 'ai-baked-glb' : 'starter-glb',
        animations: info.animationNames,
      };
      console.log(
        `generated ${spec.speciesId}: ${glbBytes.byteLength} B (${info.meshCount} meshes, anims: [${info.animationNames.join(', ')}])`
      );
    }
  }

  const manifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    defaultBaseUrl: urlBase,
    entries: nextEntries,
  };

  if (!args.dryRun) {
    await fs.writeFile(catalogPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  }

  if (args.upload && !args.dryRun) {
    const uploadUrl = process.env.UPLOAD_URL || process.env.VITE_EVO_CDN_UPLOAD_URL || '';
    const uploadToken =
      process.env.UPLOAD_TOKEN || process.env.VITE_EVO_CDN_UPLOAD_TOKEN || '';
    if (!uploadUrl) {
      throw new Error('--upload requires UPLOAD_URL (or VITE_EVO_CDN_UPLOAD_URL)');
    }
    for (const [speciesId, entry] of Object.entries(nextEntries)) {
      if (args.speciesFilter && !args.speciesFilter.has(speciesId)) continue;
      const modelBytes = new Uint8Array(
        await fs.readFile(path.join(outDir, speciesId, 'model.glb'))
      );
      const up = await uploadCatalogFile(
        uploadUrl,
        uploadToken,
        `${speciesId}/model.glb`,
        modelBytes,
        'model/gltf-binary'
      );
      entry.model3dUrl = up.url;
      for (const extra of ['l1.bin', 'geared.bin', 'preview.png']) {
        const extraPath = path.join(outDir, speciesId, extra);
        try {
          const extraBytes = new Uint8Array(await fs.readFile(extraPath));
          const ct = extra.endsWith('.png') ? 'image/png' : 'application/octet-stream';
          const upExtra = await uploadCatalogFile(
            uploadUrl,
            uploadToken,
            `${speciesId}/${extra}`,
            extraBytes,
            ct
          );
          if (extra === 'l1.bin') entry.l1Url = upExtra.url;
          if (extra === 'geared.bin') entry.gearedUrl = upExtra.url;
          if (extra === 'preview.png') entry.previewUrl = upExtra.url;
        } catch {
          // optional extra plate absent locally
        }
      }
      console.log(`uploaded ${speciesId} -> ${entry.model3dUrl}`);
    }
    manifest.entries = nextEntries;
    await fs.writeFile(catalogPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    await uploadCatalogFile(
      uploadUrl,
      uploadToken,
      'catalog.json',
      new TextEncoder().encode(JSON.stringify(manifest, null, 2)),
      'application/json'
    );
    console.log(`uploaded catalog.json (${Object.keys(nextEntries).length} species)`);
  }

  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runGenerator().catch((err) => {
    console.error('[generate-3d-pet-catalog]', err);
    process.exitCode = 1;
  });
}
