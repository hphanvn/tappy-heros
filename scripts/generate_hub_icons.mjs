#!/usr/bin/env node
/**
 * Generate crisp 4x-supersampled Soft-Clay / Kawaii LVGL v8 icons (RGB565A8).
 *
 * Outputs:
 *   hub/include/assets/hub_icons.h
 *   hub/src/assets/hub_icons.c
 *   media/hub-graphics/hub_icons_preview.png
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const OUT_H = path.join(ROOT, 'hub', 'include', 'assets', 'hub_icons.h');
const OUT_C = path.join(ROOT, 'hub', 'src', 'assets', 'hub_icons.c');
const OUT_PREVIEW = path.join(ROOT, 'media', 'hub-graphics', 'hub_icons_preview.png');

// ---- Math & SDF Primitives --------------------------------------------------
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const smin = (a, b, k) => {
  if (k <= 0) return Math.min(a, b);
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(b, a, h) - k * h * (1 - h);
};

const sdCircle = (px, py, cx, cy, r) => Math.hypot(px - cx, py - cy) - r;

const sdEllipse = (px, py, cx, cy, rx, ry) => {
  const x = (px - cx) / rx;
  const y = (py - cy) / ry;
  const k0 = Math.hypot(x, y);
  if (k0 < 1e-6) return -Math.min(rx, ry);
  const k1 = Math.hypot(x / rx, y / ry);
  return (k0 * (k0 - 1)) / k1;
};

const sdRoundBox = (px, py, cx, cy, hw, hh, r) => {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(dx, dy), 0) - r;
};

const sdRotBox = (px, py, cx, cy, hw, hh, r, angleRad) => {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const rx = px - cx;
  const ry = py - cy;
  const lx = rx * c + ry * s;
  const ly = -rx * s + ry * c;
  return sdRoundBox(lx, ly, 0, 0, hw, hh, r);
};

const sdRotEllipse = (px, py, cx, cy, rx, ry, angleRad) => {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const dx = px - cx;
  const dy = py - cy;
  const lx = dx * c + dy * s;
  const ly = -dx * s + dy * c;
  return sdEllipse(lx, ly, 0, 0, rx, ry);
};

const sdCapsule = (px, py, ax, ay, bx, by, r) => {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 1e-8 ? clamp((pax * bax + pay * bay) / denom, 0, 1) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
};

const sdTriangle = (px, py, ax, ay, bx, by, cx, cy) => {
  const e0x = bx - ax, e0y = by - ay;
  const e1x = cx - bx, e1y = cy - by;
  const e2x = ax - cx, e2y = ay - cy;
  const v0x = px - ax, v0y = py - ay;
  const v1x = px - bx, v1y = py - by;
  const v2x = px - cx, v2y = py - cy;
  const t0 = clamp((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y), 0, 1);
  const t1 = clamp((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y), 0, 1);
  const t2 = clamp((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y), 0, 1);
  const pq0x = v0x - e0x * t0, pq0y = v0y - e0y * t0;
  const pq1x = v1x - e1x * t1, pq1y = v1y - e1y * t1;
  const pq2x = v2x - e2x * t2, pq2y = v2y - e2y * t2;
  const s = Math.sign(e0x * e2y - e0y * e2x) || 1;
  const d0 = pq0x * pq0x + pq0y * pq0y;
  const d1 = pq1x * pq1x + pq1y * pq1y;
  const d2 = pq2x * pq2x + pq2y * pq2y;
  const s0 = s * (v0x * e0y - v0y * e0x);
  const s1 = s * (v1x * e1y - v1y * e1x);
  const s2 = s * (v2x * e2y - v2y * e2x);
  const d = Math.min(d0, d1, d2);
  const minS = Math.min(s0, s1, s2);
  return -Math.sqrt(d) * Math.sign(minS);
};

// Rounded 5-point star centered at (cx, cy)
const sdStar5 = (px, py, cx, cy, outerR, innerR, roundR = 1.2) => {
  let d = 1e9;
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const ang = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? outerR - roundR : innerR - roundR;
    pts.push([cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad]);
  }
  for (let i = 0; i < 5; i++) {
    const p0 = pts[(i * 2 + 9) % 10];
    const p1 = pts[i * 2];
    const p2 = pts[i * 2 + 1];
    d = Math.min(d, sdTriangle(px, py, cx, cy, p0[0], p0[1], p1[0], p1[1]));
    d = Math.min(d, sdTriangle(px, py, cx, cy, p1[0], p1[1], p2[0], p2[1]));
  }
  return d - roundR;
};

// 4-point sparkle star
const sdSparkle4 = (px, py, cx, cy, r) => {
  const dx = Math.abs(px - cx);
  const dy = Math.abs(py - cy);
  const d1 = sdEllipse(dx, dy, 0, 0, r, r * 0.28);
  const d2 = sdEllipse(dx, dy, 0, 0, r * 0.28, r);
  return Math.min(d1, d2);
};

// Arc distance (angle in radians, center cAng, half aperture hAng, radius R, thickness halfTh)
const sdArc = (px, py, cx, cy, cAng, hAng, R, halfTh) => {
  const dx = px - cx;
  const dy = py - cy;
  const cosC = Math.cos(cAng);
  const sinC = Math.sin(cAng);
  const lx = dx * cosC + dy * sinC;
  const ly = Math.abs(-dx * sinC + dy * cosC);
  const scx = Math.cos(hAng);
  const scy = Math.sin(hAng);
  const insideSector = scy * lx > scx * ly;
  const k = insideSector ? Math.hypot(lx, ly) : lx * scx + ly * scy;
  return Math.sqrt(Math.max(0, lx * lx + ly * ly + R * R - 2 * R * k)) - halfTh;
};

// ---- Color Helpers ----------------------------------------------------------
const hex = (h) => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mixRgb = (c1, c2, t) => [
  mix(c1[0], c2[0], t),
  mix(c1[1], c2[1], t),
  mix(c1[2], c2[2], t),
];

function createCanvas() {
  return {
    r: 0,
    g: 0,
    b: 0,
    a: 0,
    over(col, alpha) {
      if (alpha <= 0.001) return;
      const sa = clamp(alpha, 0, 1);
      const da = this.a;
      const outA = sa + da * (1 - sa);
      if (outA <= 1e-6) return;
      this.r = (col[0] * sa + this.r * da * (1 - sa)) / outA;
      this.g = (col[1] * sa + this.g * da * (1 - sa)) / outA;
      this.b = (col[2] * sa + this.b * da * (1 - sa)) / outA;
      this.a = outA;
    },
    // Soft clay shape: optional outline + top-to-bottom vertical gradient + glossy sheen
    clay(d, topHex, botHex, outlineHex, outlineW = 1.0, sheen = 0.25, px = 0, py = 0, topY = 0, botY = 32, aa = 0.45) {
      const topC = hex(topHex);
      const botC = hex(botHex);
      const outC = outlineHex != null ? hex(outlineHex) : null;
      const outerD = outC ? d - outlineW : d;
      const outerCov = clamp(0.5 - outerD / aa, 0, 1);
      if (outerCov <= 0.001) return;

      const t = clamp((py - topY) / Math.max(1, botY - topY), 0, 1);
      let fill = mixRgb(topC, botC, t);
      // Inner top-left rim gloss where d is between -2.2 and -0.4
      if (sheen > 0 && d < 0) {
        const rim = smoothstep(-2.8, -0.5, d) * (1 - smoothstep(-0.5, 0, d));
        const topBias = clamp(1 - t * 1.4, 0, 1);
        fill = mixRgb(fill, [255, 255, 255], rim * topBias * sheen);
      }

      if (outC) {
        const innerCov = clamp(0.5 - d / aa, 0, 1);
        this.over(outC, outerCov);
        this.over(fill, innerCov);
      } else {
        this.over(fill, outerCov);
      }
    },
    flat(d, colorHex, aa = 0.45) {
      const cov = clamp(0.5 - d / aa, 0, 1);
      if (cov > 0.001) this.over(hex(colorHex), cov);
    },
  };
}

// Helper: cute kawaii eyes + rosy cheeks + smile
function drawKawaiiFace(ctx, px, py, cx, cy, eyeDx = 3.2, eyeR = 1.25, cheekY = 1.5, smileW = 2.1, smileY = 1.5) {
  const cDark = 0x3E2723;
  const cCheek = 0xFB7185;
  // Eyes
  const dEyeL = sdCircle(px, py, cx - eyeDx, cy, eyeR);
  const dEyeR = sdCircle(px, py, cx + eyeDx, cy, eyeR);
  ctx.flat(dEyeL, cDark);
  ctx.flat(dEyeR, cDark);
  // Catchlights
  ctx.flat(sdCircle(px, py, cx - eyeDx - eyeR * 0.3, cy - eyeR * 0.3, eyeR * 0.36), 0xFFFFFF);
  ctx.flat(sdCircle(px, py, cx + eyeDx - eyeR * 0.3, cy - eyeR * 0.3, eyeR * 0.36), 0xFFFFFF);
  // Cheeks
  const c1 = clamp(0.5 - sdEllipse(px, py, cx - eyeDx - 1.4, cy + cheekY, 1.8, 1.1) / 0.6, 0, 1);
  if (c1 > 0) ctx.over(hex(cCheek), c1 * 0.6);
  const c2 = clamp(0.5 - sdEllipse(px, py, cx + eyeDx + 1.4, cy + cheekY, 1.8, 1.1) / 0.6, 0, 1);
  if (c2 > 0) ctx.over(hex(cCheek), c2 * 0.6);
  // Smile
  if (smileW > 0) {
    const dSmile = sdArc(px, py, cx, cy + smileY - 0.6, Math.PI / 2, 1.1, smileW, 0.55);
    ctx.flat(dSmile, cDark);
  }
}

// ---- Icon Definitions -------------------------------------------------------
const ICONS = [
  // 1. Sun (32x32)
  {
    name: 'img_icon_sun',
    w: 32,
    h: 32,
    draw(ctx, x, y) {
      let dRays = 1e9;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const r1 = 10.6;
        const r2 = 13.4;
        dRays = Math.min(dRays, sdCapsule(x, y, 16 + Math.cos(a) * r1, 16 + Math.sin(a) * r1, 16 + Math.cos(a) * r2, 16 + Math.sin(a) * r2, 1.55));
      }
      ctx.clay(dRays, 0xFDE047, 0xF59E0B, 0xB45309, 0.9, 0.25, x, y, 2, 30);
      const dBody = sdCircle(x, y, 16, 16, 8.6);
      ctx.clay(dBody, 0xFEF08A, 0xF59E0B, 0xB45309, 1.0, 0.35, x, y, 7, 25);
      ctx.over([255, 255, 255], clamp(0.5 - sdRotEllipse(x, y, 12.8, 11.4, 2.2, 1.0, -0.6) / 0.6, 0, 1) * 0.65);
      drawKawaiiFace(ctx, x, y, 16, 15.6, 3.0, 1.1, 1.7, 1.8, 1.5);
    },
  },
  // 2. Moon (32x32)
  {
    name: 'img_icon_moon',
    w: 32,
    h: 32,
    draw(ctx, x, y) {
      const dOuter = sdCircle(x, y, 15.2, 16.5, 11.2);
      const dCut = sdCircle(x, y, 21.8, 12.0, 8.8);
      const dMoon = Math.max(dOuter, -dCut);
      ctx.clay(dMoon, 0xFEF08A, 0xF59E0B, 0x92400E, 1.0, 0.35, x, y, 5, 28);
      // Cute star
      const dStar = sdSparkle4(x, y, 23.5, 10.5, 4.3);
      ctx.clay(dStar, 0xFFFFFF, 0xBAE6FD, 0x0284C7, 0.7, 0.2, x, y, 6, 15);
      // Tiny peaceful smile & cheek
      ctx.flat(sdArc(x, y, 11.4, 17.8, Math.PI / 2, 1.0, 1.7, 0.55), 0x78350F);
      const cheek = clamp(0.5 - sdEllipse(x, y, 9.6, 20.4, 1.6, 1.0) / 0.6, 0, 1);
      if (cheek > 0) ctx.over(hex(0xFB7185), cheek * 0.55);
    },
  },
  // 3. NFC Quest Band (32x32)
  {
    name: 'img_icon_nfc_band',
    w: 32,
    h: 32,
    draw(ctx, x, y) {
      // Wristband loop at bottom-left
      const dLoopOut = sdRotBox(x, y, 12.0, 20.0, 8.6, 6.2, 5.2, -0.55);
      const dLoopIn = sdRotBox(x, y, 12.0, 20.0, 4.8, 2.8, 2.6, -0.55);
      const dBand = Math.max(dLoopOut, -dLoopIn);
      ctx.clay(dBand, 0x2DD4BF, 0x0D9488, 0x115E59, 0.9, 0.3, x, y, 10, 29);
      // Watch face medallion
      const dFace = sdRotBox(x, y, 10.6, 17.6, 5.8, 5.2, 3.0, -0.55);
      ctx.clay(dFace, 0xFB7185, 0xE11D48, 0x881337, 0.9, 0.3, x, y, 11, 24);
      // Star emblem on band face
      const dStar = sdStar5(x, y, 10.6, 17.6, 3.2, 1.5, 0.4);
      ctx.flat(dStar, 0xFEF08A);
      // Clean separated NFC tap waves at top-right
      const dW1 = sdArc(x, y, 13.5, 16.5, -Math.PI / 4, 0.56, 10.2, 1.1);
      const dW2 = sdArc(x, y, 13.5, 16.5, -Math.PI / 4, 0.52, 14.8, 1.1);
      ctx.clay(dW1, 0xFDE047, 0xF59E0B, 0x92400E, 0.65, 0.1, x, y, 3, 18);
      ctx.clay(dW2, 0x7DD3FC, 0x0284C7, 0x075985, 0.65, 0.1, x, y, 1, 16);
    },
  },
  // 4. Back Arrow (28x28)
  {
    name: 'img_icon_back',
    w: 28,
    h: 28,
    draw(ctx, x, y) {
      const d1 = sdCapsule(x, y, 7.5, 14, 17.5, 6.2, 2.6);
      const d2 = sdCapsule(x, y, 7.5, 14, 17.5, 21.8, 2.6);
      const d = smin(d1, d2, 0.8);
      ctx.clay(d, 0x38BDF8, 0x0284C7, 0x075985, 1.0, 0.35, x, y, 4, 24);
    },
  },
  // 5. Parent Online (24x24)
  {
    name: 'img_icon_parent_on',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      const dBody = sdRoundBox(x, y, 12, 12, 8.6, 8.6, 5.2);
      ctx.clay(dBody, 0x6EE7B7, 0x10B981, 0x065F46, 0.9, 0.3, x, y, 3, 21);
      // Little white heart or smiley
      const dHeartL = sdCircle(x, y, 9.9, 10.6, 2.4);
      const dHeartR = sdCircle(x, y, 14.1, 10.6, 2.4);
      const dHeartB = sdTriangle(x, y, 7.7, 11.5, 16.3, 11.5, 12.0, 16.4);
      const dHeart = Math.min(dHeartL, dHeartR, dHeartB);
      ctx.flat(dHeart, 0xFFFFFF);
    },
  },
  // 6. Parent Offline (24x24)
  {
    name: 'img_icon_parent_off',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      const dBody = sdRoundBox(x, y, 12, 12, 8.6, 8.6, 5.2);
      ctx.clay(dBody, 0xCBD5E1, 0x64748B, 0x334155, 0.9, 0.25, x, y, 3, 21);
      const dDash = sdCapsule(x, y, 8.8, 12, 15.2, 12, 1.3);
      ctx.flat(dDash, 0xFFFFFF);
    },
  },
  // 7. Parent Editing (24x24)
  {
    name: 'img_icon_parent_edit',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      const dBody = sdRoundBox(x, y, 12, 12, 8.6, 8.6, 5.2);
      ctx.clay(dBody, 0xFDE047, 0xF59E0B, 0x92400E, 0.9, 0.3, x, y, 3, 21);
      // Diagonal pencil inside badge
      const dWood = sdTriangle(x, y, 6.8, 17.2, 8.4, 12.8, 11.2, 15.6) - 0.3;
      ctx.flat(dWood, 0xFEF3C7);
      ctx.flat(sdCircle(x, y, 7.2, 16.8, 0.9), 0x334155);
      const dShaft = sdCapsule(x, y, 10.2, 13.8, 15.2, 8.8, 2.0);
      ctx.clay(dShaft, 0xFFFFFF, 0xE2E8F0, 0x78350F, 0.6, 0.1, x, y, 7, 16);
      const dEr = sdCircle(x, y, 16.0, 8.0, 1.9);
      ctx.flat(dEr, 0xFB7185);
    },
  },
  // 8. Unpaired Warning (24x24)
  {
    name: 'img_icon_unpaired',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      const dBody = sdRoundBox(x, y, 12, 12, 8.6, 8.6, 5.2);
      ctx.clay(dBody, 0xFDA4AF, 0xE11D48, 0x881337, 0.9, 0.3, x, y, 3, 21);
      const dStem = sdCapsule(x, y, 12, 7.6, 12, 12.2, 1.35);
      const dDot = sdCircle(x, y, 12, 16.0, 1.35);
      ctx.flat(Math.min(dStem, dDot), 0xFFFFFF);
    },
  },
  // 9. Paw Print (28x28)
  {
    name: 'img_icon_paw',
    w: 28,
    h: 28,
    draw(ctx, x, y) {
      const dMain = smin(
        sdEllipse(x, y, 14, 18.2, 6.2, 4.8),
        sdCircle(x, y, 14, 15.8, 3.8),
        1.5
      );
      const dT1 = sdRotEllipse(x, y, 6.6, 12.6, 2.2, 2.9, -0.45);
      const dT2 = sdRotEllipse(x, y, 11.2, 8.5, 2.2, 3.0, -0.15);
      const dT3 = sdRotEllipse(x, y, 16.8, 8.5, 2.2, 3.0, 0.15);
      const dT4 = sdRotEllipse(x, y, 21.4, 12.6, 2.2, 2.9, 0.45);
      const d = Math.min(dMain, dT1, dT2, dT3, dT4);
      ctx.clay(d, 0xFDA4AF, 0xF43F5E, 0x9F1239, 0.9, 0.3, x, y, 5, 24);
      ctx.flat(sdEllipse(x, y, 14, 18.4, 3.0, 2.1), 0xFFE4E6);
    },
  },
  // 10. Gift Box (36x36)
  {
    name: 'img_icon_gift',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Bow loops
      const dBowL = sdRotEllipse(x, y, 13.5, 8.5, 4.5, 2.7, -0.35);
      const dBowR = sdRotEllipse(x, y, 22.5, 8.5, 4.5, 2.7, 0.35);
      ctx.clay(Math.min(dBowL, dBowR), 0xFDA4AF, 0xE11D48, 0x881337, 0.9, 0.3, x, y, 4, 13);
      // Box body
      const dBox = sdRoundBox(x, y, 18, 23.0, 11.0, 8.6, 3.2);
      ctx.clay(dBox, 0xA5B4FC, 0x6366F1, 0x3730A3, 1.0, 0.25, x, y, 14, 32);
      // Lid
      const dLid = sdRoundBox(x, y, 18, 13.6, 12.2, 3.2, 2.2);
      ctx.clay(dLid, 0xC7D2FE, 0x818CF8, 0x3730A3, 1.0, 0.3, x, y, 10, 17);
      // Gold ribbons
      const dVRib = sdRoundBox(x, y, 18, 21.0, 2.3, 10.4, 0.8);
      const dHRib = sdRoundBox(x, y, 18, 23.2, 10.8, 2.0, 0.8);
      ctx.clay(Math.min(dVRib, dHRib), 0xFEF08A, 0xF59E0B, 0x92400E, 0.6, 0.2, x, y, 10, 32);
      // Bow knot gem
      ctx.clay(sdCircle(x, y, 18, 10.5, 2.6), 0x6EE7B7, 0x10B981, 0x065F46, 0.7, 0.3, x, y, 8, 13);
    },
  },
  // 11. Alarm Clock (24x24)
  {
    name: 'img_icon_clock',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      // Twin bells
      const dBellL = sdCircle(x, y, 6.2, 6.2, 2.8);
      const dBellR = sdCircle(x, y, 17.8, 6.2, 2.8);
      ctx.clay(Math.min(dBellL, dBellR), 0xFDE047, 0xF59E0B, 0x92400E, 0.8, 0.25, x, y, 3, 9);
      // Body
      const dBody = sdCircle(x, y, 12, 13, 8.2);
      ctx.clay(dBody, 0x7DD3FC, 0x0284C7, 0x075985, 0.95, 0.3, x, y, 4, 22);
      // Face
      ctx.flat(sdCircle(x, y, 12, 13, 5.6), 0xFFFFFF);
      // Hands
      const dH1 = sdCapsule(x, y, 12, 13, 12, 9.4, 0.85);
      const dH2 = sdCapsule(x, y, 12, 13, 14.8, 13.8, 0.85);
      ctx.flat(Math.min(dH1, dH2), 0x0F172A);
    },
  },
  // 12. Ready Burst / Bolt (24x24)
  {
    name: 'img_icon_flame_ready',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      // Rounded lightning bolt
      const dTop = sdTriangle(x, y, 14.0, 2.8, 6.2, 13.2, 12.6, 13.2);
      const dBot = sdTriangle(x, y, 10.0, 21.2, 17.8, 10.8, 11.4, 10.8);
      const d = Math.min(dTop, dBot) - 0.8;
      ctx.clay(d, 0xFEF08A, 0xF97316, 0x9A3412, 0.9, 0.3, x, y, 2, 22);
    },
  },
  // 13. Trophy Cup (44x44)
  {
    name: 'img_icon_trophy',
    w: 44,
    h: 44,
    draw(ctx, x, y) {
      // Handles
      const dHL = Math.max(sdCircle(x, y, 11.5, 16.5, 5.8), -sdCircle(x, y, 12.0, 16.5, 3.2));
      const dHR = Math.max(sdCircle(x, y, 32.5, 16.5, 5.8), -sdCircle(x, y, 32.0, 16.5, 3.2));
      ctx.clay(Math.min(dHL, dHR), 0xFBBF24, 0xD97706, 0x92400E, 1.0, 0.2, x, y, 10, 23);
      // Pedestal
      const dStem = sdRoundBox(x, y, 22, 31.5, 3.2, 4.5, 1.2);
      const dBase = sdRoundBox(x, y, 22, 36.8, 8.8, 2.8, 2.0);
      ctx.clay(smin(dStem, dBase, 1.0), 0xFBBF24, 0xB45309, 0x78350F, 1.0, 0.25, x, y, 27, 40);
      // Cup bowl
      const dCupTop = sdRoundBox(x, y, 22, 13.5, 11.5, 6.2, 2.8);
      const dCupBot = sdEllipse(x, y, 22, 18.8, 11.0, 10.0);
      const dCup = smin(dCupTop, dCupBot, 2.0);
      ctx.clay(dCup, 0xFEF08A, 0xF59E0B, 0x92400E, 1.1, 0.35, x, y, 7, 29);
      // Gloss
      ctx.over([255, 255, 255], clamp(0.5 - sdRotEllipse(x, y, 15.2, 13.5, 1.8, 4.2, 0.2) / 0.6, 0, 1) * 0.55);
      // Kawaii face on cup
      drawKawaiiFace(ctx, x, y, 22, 16.8, 3.5, 1.25, 1.8, 2.0, 1.6);
      // Sparkles
      ctx.clay(sdSparkle4(x, y, 7.5, 7.5, 4.2), 0xFFFFFF, 0xFEF08A, 0xD97706, 0.6, 0.1, x, y, 3, 12);
      ctx.clay(sdSparkle4(x, y, 36.8, 8.5, 3.6), 0xFFFFFF, 0x6EE7B7, 0x059669, 0.6, 0.1, x, y, 5, 12);
    },
  },
  // 14. Cheer Heart (44x44)
  {
    name: 'img_icon_heart_cheer',
    w: 44,
    h: 44,
    draw(ctx, x, y) {
      const dL = sdCircle(x, y, 14.4, 16.6, 9.2);
      const dR = sdCircle(x, y, 29.6, 16.6, 9.2);
      const dB = sdTriangle(x, y, 6.4, 21.0, 37.6, 21.0, 22.0, 36.2) - 2.6;
      const dHeart = smin(Math.min(dL, dR), dB, 3.2);
      ctx.clay(dHeart, 0xFDA4AF, 0xE11D48, 0x881337, 1.1, 0.35, x, y, 7, 38);
      ctx.over([255, 255, 255], clamp(0.5 - sdRotEllipse(x, y, 13.0, 14.0, 2.8, 1.3, -0.5) / 0.6, 0, 1) * 0.6);
      drawKawaiiFace(ctx, x, y, 22, 21.2, 3.8, 1.3, 1.8, 2.1, 1.6);
      ctx.clay(sdSparkle4(x, y, 36.5, 9.5, 4.0), 0xFFFFFF, 0xFEF08A, 0xD97706, 0.6, 0.1, x, y, 5, 14);
    },
  },
  // 15. Hourglass (40x40)
  {
    name: 'img_icon_hourglass',
    w: 40,
    h: 40,
    draw(ctx, x, y) {
      // Glass bulbs
      const dTopBulb = sdEllipse(x, y, 20, 14.2, 8.5, 6.5);
      const dBotBulb = sdEllipse(x, y, 20, 25.8, 8.5, 6.5);
      const dGlass = smin(dTopBulb, dBotBulb, 2.5);
      ctx.clay(dGlass, 0xE0F2FE, 0xBAE6FD, 0x0284C7, 1.0, 0.35, x, y, 7, 33);
      // Sand inside
      const dSandTop = Math.max(dTopBulb + 1.5, 14.5 - y);
      const dSandBot = Math.max(dBotBulb + 1.5, 25.0 - y);
      ctx.clay(Math.min(dSandTop, dSandBot), 0xFDE047, 0xF59E0B, null, 0, 0.1, x, y, 14, 32);
      // Top & bottom wood caps
      const dCapT = sdRoundBox(x, y, 20, 7.2, 11.4, 2.4, 2.0);
      const dCapB = sdRoundBox(x, y, 20, 32.8, 11.4, 2.4, 2.0);
      ctx.clay(Math.min(dCapT, dCapB), 0xFBBF24, 0xB45309, 0x78350F, 1.0, 0.25, x, y, 5, 35);
    },
  },
  // 16. Rocket (44x44)
  {
    name: 'img_icon_rocket',
    w: 44,
    h: 44,
    draw(ctx, x, y) {
      // Booster flame
      const dFlame = sdTriangle(x, y, 17.5, 30.5, 26.5, 30.5, 22, 41.0) - 1.2;
      ctx.clay(dFlame, 0xFEF08A, 0xF97316, 0xC2410C, 0.9, 0.1, x, y, 30, 42);
      // Side fins
      const dFinL = sdTriangle(x, y, 15.0, 22.0, 15.0, 32.0, 8.0, 33.5) - 1.0;
      const dFinR = sdTriangle(x, y, 29.0, 22.0, 29.0, 32.0, 36.0, 33.5) - 1.0;
      ctx.clay(Math.min(dFinL, dFinR), 0xFDA4AF, 0xE11D48, 0x881337, 1.0, 0.25, x, y, 21, 35);
      // Main fuselage
      const dBody = sdEllipse(x, y, 22, 19.5, 8.2, 14.5);
      ctx.clay(dBody, 0xFFFFFF, 0xCBD5E1, 0x334155, 1.1, 0.35, x, y, 5, 34);
      // Coral nose cap
      const dNose = Math.max(dBody, y - 12.2);
      ctx.clay(dNose, 0xFB7185, 0xE11D48, 0x881337, 0.9, 0.3, x, y, 5, 13);
      // Porthole
      ctx.clay(sdCircle(x, y, 22, 19.2, 4.4), 0x7DD3FC, 0x0284C7, 0x0C4A6E, 1.1, 0.4, x, y, 14, 24);
    },
  },
  // 17. Speaker (24x24)
  {
    name: 'img_icon_speaker',
    w: 24,
    h: 24,
    draw(ctx, x, y) {
      const dBox = sdRoundBox(x, y, 5.4, 12, 2.4, 2.8, 1.2);
      const dCone = sdTriangle(x, y, 5.0, 12, 11.8, 6.0, 11.8, 18.0) - 0.9;
      ctx.clay(smin(dBox, dCone, 0.6), 0x7DD3FC, 0x0284C7, 0x075985, 0.9, 0.3, x, y, 5, 19);
      const dW1 = sdArc(x, y, 11.6, 12, 0, 0.60, 5.2, 0.9);
      const dW2 = sdArc(x, y, 11.6, 12, 0, 0.58, 8.8, 0.9);
      ctx.clay(dW1, 0xFDE047, 0xF59E0B, 0x92400E, 0.6, 0.1, x, y, 6, 18);
      ctx.clay(dW2, 0xFDE047, 0xF59E0B, 0x92400E, 0.6, 0.1, x, y, 4, 20);
    },
  },
  // 18. Wi-Fi (32x32)
  {
    name: 'img_icon_wifi',
    w: 32,
    h: 32,
    draw(ctx, x, y) {
      const d1 = sdArc(x, y, 16, 25.0, -Math.PI / 2, 0.72, 16.5, 1.75);
      const d2 = sdArc(x, y, 16, 25.0, -Math.PI / 2, 0.70, 11.0, 1.75);
      const d3 = sdArc(x, y, 16, 25.0, -Math.PI / 2, 0.66, 5.8, 1.65);
      const d4 = sdCircle(x, y, 16, 25.2, 2.5);
      ctx.clay(Math.min(d1, d2, d3, d4), 0x7DD3FC, 0x0284C7, 0x075985, 0.9, 0.3, x, y, 6, 28);
    },
  },
  // 19. QR Phone (32x32)
  {
    name: 'img_icon_qr_phone',
    w: 32,
    h: 32,
    draw(ctx, x, y) {
      const dPhone = sdRoundBox(x, y, 16, 16, 8.6, 12.6, 3.2);
      ctx.clay(dPhone, 0x475569, 0x1E293B, 0x0F172A, 0.95, 0.25, x, y, 3, 29);
      const dScreen = sdRoundBox(x, y, 16, 15.6, 6.4, 9.6, 1.6);
      ctx.flat(dScreen, 0xE0F2FE);
      // Mini QR squares
      const q1 = sdRoundBox(x, y, 13.0, 12.6, 1.7, 1.7, 0.4);
      const q2 = sdRoundBox(x, y, 19.0, 12.6, 1.7, 1.7, 0.4);
      const q3 = sdRoundBox(x, y, 13.0, 18.6, 1.7, 1.7, 0.4);
      const q4 = sdRoundBox(x, y, 18.6, 18.2, 1.4, 1.4, 0.4);
      ctx.flat(Math.min(q1, q2, q3, q4), 0x0F172A);
      // Home button dot
      ctx.flat(sdCircle(x, y, 16, 26.8, 1.0), 0x94A3B8);
    },
  },

  // ---- Quest Activity Icons (all 36x36) -------------------------------------
  // 20. Toothbrush
  {
    name: 'img_quest_toothbrush',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Handle diagonal from bottom-left to top-right
      const dHandle = sdCapsule(x, y, 7.5, 28.5, 26.5, 9.5, 2.7);
      ctx.clay(dHandle, 0x5EEAD4, 0x0D9488, 0x115E59, 1.0, 0.35, x, y, 7, 31);
      // Bristles block sitting on top-left of upper handle
      const dBris = sdRotBox(x, y, 21.8, 9.4, 5.2, 3.0, 1.5, -Math.PI / 4);
      ctx.clay(dBris, 0xFFFFFF, 0xE2E8F0, 0x64748B, 0.85, 0.2, x, y, 4, 15);
      // Mint toothpaste swirl
      const dPaste = smin(
        sdCircle(x, y, 20.4, 7.6, 2.4),
        sdCircle(x, y, 23.4, 5.6, 2.0),
        0.9
      );
      ctx.clay(dPaste, 0x7DD3FC, 0x38BDF8, 0x0284C7, 0.7, 0.4, x, y, 3, 11);
      // Foam bubbles
      ctx.clay(sdCircle(x, y, 11.2, 12.2, 2.7), 0xFFFFFF, 0xBAE6FD, 0x0284C7, 0.7, 0.4, x, y, 9, 15);
      ctx.clay(sdCircle(x, y, 28.2, 21.0, 2.2), 0xFFFFFF, 0xBAE6FD, 0x0284C7, 0.7, 0.4, x, y, 18, 24);
    },
  },
  // 21. Cozy Bed
  {
    name: 'img_quest_bed',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Wooden legs + headboard + footboard
      const dHead = sdRoundBox(x, y, 7.5, 17.5, 2.4, 9.5, 1.8);
      const dFoot = sdRoundBox(x, y, 28.8, 21.5, 2.2, 5.5, 1.6);
      const dFrame = sdRoundBox(x, y, 18.0, 24.0, 12.2, 2.6, 1.5);
      ctx.clay(Math.min(dHead, dFoot, dFrame), 0xFBBF24, 0xB45309, 0x78350F, 1.0, 0.25, x, y, 8, 27);
      // Fluffy white pillow
      const dPillow = sdRotEllipse(x, y, 12.5, 16.5, 4.2, 2.8, -0.2);
      ctx.clay(dPillow, 0xFFFFFF, 0xE2E8F0, 0x64748B, 0.85, 0.35, x, y, 13, 20);
      // Cozy blanket
      const dBlanket = sdRoundBox(x, y, 21.0, 19.6, 7.8, 4.4, 3.0);
      ctx.clay(dBlanket, 0x93C5FD, 0x3B82F6, 0x1D4ED8, 0.95, 0.3, x, y, 15, 24);
      // Cute star on blanket
      ctx.flat(sdStar5(x, y, 21.6, 19.6, 2.4, 1.1, 0.3), 0xFEF08A);
    },
  },
  // 22. Storybook
  {
    name: 'img_quest_book',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Hardcover back
      const dCover = sdRoundBox(x, y, 18, 20.2, 13.6, 9.2, 2.8);
      ctx.clay(dCover, 0xFB7185, 0xE11D48, 0x881337, 1.0, 0.25, x, y, 11, 30);
      // Left & right open pages
      const dPageL = sdRotBox(x, y, 12.2, 17.6, 5.8, 7.6, 1.6, -0.08);
      const dPageR = sdRotBox(x, y, 23.8, 17.6, 5.8, 7.6, 1.6, 0.08);
      ctx.clay(Math.min(dPageL, dPageR), 0xFFFBEB, 0xFEF3C7, 0xB45309, 0.85, 0.2, x, y, 9, 26);
      // Center spine crease
      ctx.flat(sdCapsule(x, y, 18, 10.6, 18, 25.0, 0.7), 0xD97706);
      // Text lines on pages
      ctx.flat(sdCapsule(x, y, 9.4, 14.5, 14.4, 14.0, 0.7), 0x94A3B8);
      ctx.flat(sdCapsule(x, y, 9.4, 18.2, 14.4, 17.7, 0.7), 0x94A3B8);
      ctx.flat(sdCapsule(x, y, 21.6, 14.0, 26.6, 14.5, 0.7), 0x94A3B8);
      ctx.flat(sdCapsule(x, y, 21.6, 17.7, 26.6, 18.2, 0.7), 0x94A3B8);
      // Bookmark ribbon
      ctx.clay(sdRoundBox(x, y, 23.6, 26.5, 1.8, 4.2, 0.7), 0x6EE7B7, 0x10B981, 0x065F46, 0.7, 0.1, x, y, 22, 31);
    },
  },
  // 23. Bouncy Sneaker
  {
    name: 'img_quest_shoes',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Upper shoe body
      const dAnkle = sdRoundBox(x, y, 12.2, 15.6, 5.8, 7.2, 3.2);
      const dToe = sdEllipse(x, y, 21.5, 22.0, 9.5, 5.2);
      const dUpper = smin(dAnkle, dToe, 2.2);
      ctx.clay(dUpper, 0x60A5FA, 0x2563EB, 0x1E3A8A, 1.0, 0.3, x, y, 8, 27);
      // White rubber sole
      const dSole = sdRoundBox(x, y, 18.4, 26.6, 12.2, 2.6, 2.2);
      ctx.clay(dSole, 0xFFFFFF, 0xCBD5E1, 0x334155, 0.9, 0.2, x, y, 24, 30);
      // White laces
      ctx.flat(sdCapsule(x, y, 17.5, 15.2, 20.5, 14.0, 0.95), 0xFFFFFF);
      ctx.flat(sdCapsule(x, y, 19.2, 18.2, 22.2, 17.0, 0.95), 0xFFFFFF);
      // Star patch
      ctx.flat(sdCircle(x, y, 11.8, 17.5, 2.3), 0xFDE047);
    },
  },
  // 24. Tidy / Broom
  {
    name: 'img_quest_clean',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Wood handle diagonal
      const dStick = sdCapsule(x, y, 27.5, 5.5, 15.0, 18.5, 2.0);
      ctx.clay(dStick, 0xFBBF24, 0xB45309, 0x78350F, 0.95, 0.25, x, y, 4, 20);
      // Flared golden broom bristles skirt
      const dFan = sdTriangle(x, y, 15.0, 18.0, 4.8, 25.0, 12.2, 32.0) - 1.5;
      const dFlare = sdRotBox(x, y, 10.5, 24.5, 6.2, 5.2, 2.2, -0.78);
      ctx.clay(smin(dFan, dFlare, 1.2), 0xFEF08A, 0xF59E0B, 0x92400E, 1.0, 0.3, x, y, 17, 32);
      // Bristle notches
      ctx.flat(sdCapsule(x, y, 7.2, 26.8, 10.2, 23.8, 0.65), 0xB45309);
      ctx.flat(sdCapsule(x, y, 10.2, 29.8, 13.2, 26.8, 0.65), 0xB45309);
      // Teal collar ring
      const dRing = sdRotBox(x, y, 14.5, 19.5, 4.4, 1.7, 1.1, -0.78);
      ctx.clay(dRing, 0x5EEAD4, 0x0D9488, 0x115E59, 0.85, 0.25, x, y, 15, 23);
      // Clean sparkles
      ctx.clay(sdSparkle4(x, y, 9.5, 9.8, 4.2), 0xFFFFFF, 0x7DD3FC, 0x0284C7, 0.6, 0.1, x, y, 5, 15);
      ctx.clay(sdSparkle4(x, y, 27.5, 24.5, 3.8), 0xFFFFFF, 0xFEF08A, 0xD97706, 0.6, 0.1, x, y, 20, 29);
    },
  },
  // 25. Meal / Apple
  {
    name: 'img_quest_meal',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Plate rim at bottom
      const dPlate = sdEllipse(x, y, 18.0, 27.6, 13.0, 4.2);
      ctx.clay(dPlate, 0xFFFFFF, 0xCBD5E1, 0x475569, 0.95, 0.25, x, y, 23, 32);
      // Stem & mint leaf
      ctx.clay(sdCapsule(x, y, 18.0, 12.2, 19.2, 7.2, 1.4), 0xB45309, 0x78350F, 0x451A03, 0.7, 0.1, x, y, 6, 13);
      const dLeaf = sdRotEllipse(x, y, 23.4, 9.6, 4.2, 2.2, -0.4);
      ctx.clay(dLeaf, 0x6EE7B7, 0x10B981, 0x065F46, 0.85, 0.3, x, y, 7, 13);
      // Plump glossy red apple
      const dLobeL = sdCircle(x, y, 14.5, 19.2, 7.2);
      const dLobeR = sdCircle(x, y, 21.5, 19.2, 7.2);
      const dBot = sdEllipse(x, y, 18.0, 22.8, 7.4, 5.4);
      const dApple = smin(Math.min(dLobeL, dLobeR), dBot, 2.0);
      ctx.clay(dApple, 0xFDA4AF, 0xE11D48, 0x881337, 1.0, 0.35, x, y, 11, 29);
      ctx.over([255, 255, 255], clamp(0.5 - sdRotEllipse(x, y, 13.0, 16.2, 2.2, 1.1, -0.5) / 0.6, 0, 1) * 0.6);
      drawKawaiiFace(ctx, x, y, 18, 20.6, 3.0, 1.05, 1.5, 1.7, 1.4);
    },
  },
  // 26. Bath / Duck
  {
    name: 'img_quest_bath',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Water splash base
      const dWater = sdEllipse(x, y, 18.0, 27.6, 13.0, 4.2);
      ctx.clay(dWater, 0x7DD3FC, 0x0284C7, 0x075985, 0.9, 0.3, x, y, 23, 32);
      // Duck body & head
      const dBody = sdEllipse(x, y, 19.5, 21.8, 9.2, 6.2);
      const dHead = sdCircle(x, y, 13.5, 13.8, 6.2);
      const dDuck = smin(dBody, dHead, 1.8);
      ctx.clay(dDuck, 0xFEF08A, 0xF59E0B, 0x92400E, 1.0, 0.35, x, y, 7, 28);
      // Orange beak
      const dBeak = sdEllipse(x, y, 6.8, 14.8, 3.2, 1.8);
      ctx.clay(dBeak, 0xFB923C, 0xEA580C, 0x9A3412, 0.8, 0.25, x, y, 12, 17);
      // Eye + cheek
      ctx.flat(sdCircle(x, y, 11.8, 12.6, 1.25), 0x3E2723);
      ctx.flat(sdCircle(x, y, 11.4, 12.2, 0.45), 0xFFFFFF);
      // Bubbles
      ctx.clay(sdCircle(x, y, 27.5, 9.5, 3.1), 0xFFFFFF, 0xBAE6FD, 0x0284C7, 0.7, 0.4, x, y, 6, 13);
      ctx.clay(sdCircle(x, y, 22.6, 6.2, 2.0), 0xFFFFFF, 0xBAE6FD, 0x0284C7, 0.6, 0.4, x, y, 4, 9);
    },
  },
  // 27. Study / Pencil
  {
    name: 'img_quest_study',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      // Diagonal pencil pointing bottom-left
      const dWood = sdTriangle(x, y, 6.0, 30.0, 9.2, 21.6, 14.4, 26.8) - 0.6;
      ctx.clay(dWood, 0xFEF3C7, 0xFDE68A, 0x92400E, 0.9, 0.2, x, y, 21, 31);
      // Lead tip
      ctx.flat(sdCircle(x, y, 6.6, 29.4, 1.7), 0x334155);
      // Yellow shaft
      const dShaft = sdCapsule(x, y, 12.5, 23.5, 24.5, 11.5, 3.6);
      ctx.clay(dShaft, 0xFEF08A, 0xF59E0B, 0x92400E, 0.95, 0.3, x, y, 8, 27);
      // Silver ferrule
      const dFer = sdRotBox(x, y, 25.0, 11.0, 2.0, 3.6, 0.8, -Math.PI / 4);
      ctx.clay(dFer, 0xF1F5F9, 0x94A3B8, 0x475569, 0.8, 0.2, x, y, 7, 15);
      // Coral pink eraser
      const dEraser = sdCapsule(x, y, 26.8, 9.2, 28.4, 7.6, 3.4);
      ctx.clay(dEraser, 0xFDA4AF, 0xFB7185, 0x9F1239, 0.9, 0.3, x, y, 4, 12);
      // Gold star accent
      ctx.clay(sdSparkle4(x, y, 9.2, 10.6, 3.6), 0xFFFFFF, 0xFEF08A, 0xD97706, 0.6, 0.1, x, y, 7, 15);
    },
  },
  // 28. Kawaii Star (fallback)
  {
    name: 'img_quest_star',
    w: 36,
    h: 36,
    draw(ctx, x, y) {
      const dStar = sdStar5(x, y, 18, 18.6, 15.0, 7.6, 1.8);
      ctx.clay(dStar, 0xFEF08A, 0xF59E0B, 0xB45309, 1.1, 0.35, x, y, 4, 33);
      drawKawaiiFace(ctx, x, y, 18, 18.4, 3.1, 1.15, 1.8, 1.8, 1.5);
    },
  },
];

// ---- Render 4x Supersampled Icon --------------------------------------------
const SS = 4;
function renderIcon(icon) {
  const { w, h, draw } = icon;
  const rgba = new Uint8Array(w * h * 4);
  const rgb565a8 = new Uint8Array(w * h * 3);

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let sumR = 0, sumG = 0, sumB = 0, sumA = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = px + (sx + 0.5) / SS;
          const y = py + (sy + 0.5) / SS;
          const ctx = createCanvas();
          draw(ctx, x, y);
          if (ctx.a > 0) {
            sumR += ctx.r * ctx.a;
            sumG += ctx.g * ctx.a;
            sumB += ctx.b * ctx.a;
            sumA += ctx.a;
          }
        }
      }
      const n = SS * SS;
      const avgA = sumA / n;
      const r = sumA > 1e-6 ? clamp(Math.round(sumR / sumA), 0, 255) : 0;
      const g = sumA > 1e-6 ? clamp(Math.round(sumG / sumA), 0, 255) : 0;
      const b = sumA > 1e-6 ? clamp(Math.round(sumB / sumA), 0, 255) : 0;
      const a = clamp(Math.round(avgA * 255), 0, 255);

      const idx4 = (py * w + px) * 4;
      rgba[idx4] = r;
      rgba[idx4 + 1] = g;
      rgba[idx4 + 2] = b;
      rgba[idx4 + 3] = a;

      const rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
      const idx3 = (py * w + px) * 3;
      rgb565a8[idx3] = rgb565 & 0xff;
      rgb565a8[idx3 + 1] = (rgb565 >> 8) & 0xff;
      rgb565a8[idx3 + 2] = a;
    }
  }
  return { rgba, rgb565a8 };
}

// ---- Minimal PNG Writer -----------------------------------------------------
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(filePath, w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowStart = y * (w * 4 + 1);
    raw[rowStart] = 0; // filter none
    Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, rowStart + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, png);
}

// ---- Generate All Assets & Preview Sheet ------------------------------------
const rendered = ICONS.map((icon) => ({ ...icon, ...renderIcon(icon) }));

// 1. Header file
const headerLines = [
  '// =============================================================================',
  '// Tappy Heroes — Custom Soft-Clay Kawaii Hub Icons (RGB565A8)',
  '// Generated by scripts/generate_hub_icons.mjs',
  '// =============================================================================',
  '#pragma once',
  '',
  '#include <lvgl.h>',
  '',
  '#ifdef __cplusplus',
  '#include <cctype>',
  '#include <cstdint>',
  '#endif',
  '',
  '#ifdef __cplusplus',
  'extern "C" {',
  '#endif',
  '',
  ...rendered.map((ic) => `LV_IMG_DECLARE(${ic.name}); // ${ic.w}x${ic.h}`),
  '',
  '#ifdef __cplusplus',
  '}',
  '#endif',
  '',
  '#ifdef __cplusplus',
  'namespace tappyheroes::assets {',
  '',
  'enum class QuestIconId : uint8_t {',
  '    Toothbrush = 0,',
  '    Bed,',
  '    Book,',
  '    Shoes,',
  '    Clean,',
  '    Meal,',
  '    Bath,',
  '    Study,',
  '    Star',
  '};',
  '',
  'inline bool containsAsciiInsensitive(const char* haystack, const char* needle) {',
  '    if (!haystack || !needle || !needle[0]) return false;',
  '    for (const char* h = haystack; *h; ++h) {',
  '        const char* hIt = h;',
  '        const char* nIt = needle;',
  '        while (*hIt && *nIt &&',
  '               std::tolower(static_cast<unsigned char>(*hIt)) ==',
  '                   std::tolower(static_cast<unsigned char>(*nIt))) {',
  '            ++hIt;',
  '            ++nIt;',
  '        }',
  '        if (*nIt == \'\\0\') return true;',
  '    }',
  '    return false;',
  '}',
  '',
  'inline bool matchAnyKeyword(const char* title, const char* const* words, size_t count) {',
  '    for (size_t i = 0; i < count; ++i) {',
  '        if (containsAsciiInsensitive(title, words[i])) return true;',
  '    }',
  '    return false;',
  '}',
  '',
  'inline QuestIconId questIconIdForTitle(const char* questName) {',
  '    if (!questName || questName[0] == \'\\0\') return QuestIconId::Star;',
  '    static constexpr const char* kTooth[] = {"brush", "teeth", "tooth", "floss", "mouth", "dent"};',
  '    static constexpr const char* kBed[]   = {"bed", "sleep", "nap", "pillow", "pajama", "pj", "wake", "morning"};',
  '    static constexpr const char* kBook[]  = {"read", "book", "story", "library", "chapter", "page"};',
  '    static constexpr const char* kShoes[] = {"shoe", "boot", "sock", "dress", "cloth", "shirt", "coat", "jacket", "backpack", "bag", "school", "ready"};',
  '    static constexpr const char* kClean[] = {"clean", "tidy", "room", "toy", "pick", "sweep", "chore", "put away", "desk", "floor", "trash", "laundry"};',
  '    static constexpr const char* kMeal[]  = {"eat", "lunch", "dinner", "breakfast", "snack", "food", "meal", "veggie", "fruit", "water", "drink", "dish", "plate", "table", "kitchen"};',
  '    static constexpr const char* kBath[]  = {"bath", "shower", "wash", "hand", "soap", "face", "hair", "comb"};',
  '    static constexpr const char* kStudy[] = {"homework", "study", "math", "write", "draw", "art", "practice", "piano", "music", "learn", "spell", "craft"};',
  '',
  '    if (matchAnyKeyword(questName, kTooth, sizeof(kTooth) / sizeof(kTooth[0]))) return QuestIconId::Toothbrush;',
  '    if (matchAnyKeyword(questName, kBed,   sizeof(kBed)   / sizeof(kBed[0])))   return QuestIconId::Bed;',
  '    if (matchAnyKeyword(questName, kBook,  sizeof(kBook)  / sizeof(kBook[0])))  return QuestIconId::Book;',
  '    if (matchAnyKeyword(questName, kShoes, sizeof(kShoes) / sizeof(kShoes[0]))) return QuestIconId::Shoes;',
  '    if (matchAnyKeyword(questName, kClean, sizeof(kClean) / sizeof(kClean[0]))) return QuestIconId::Clean;',
  '    if (matchAnyKeyword(questName, kMeal,  sizeof(kMeal)  / sizeof(kMeal[0])))  return QuestIconId::Meal;',
  '    if (matchAnyKeyword(questName, kBath,  sizeof(kBath)  / sizeof(kBath[0])))  return QuestIconId::Bath;',
  '    if (matchAnyKeyword(questName, kStudy, sizeof(kStudy) / sizeof(kStudy[0]))) return QuestIconId::Study;',
  '    return QuestIconId::Star;',
  '}',
  '',
  'inline const lv_img_dsc_t* questIconForId(QuestIconId id) {',
  '    switch (id) {',
  '        case QuestIconId::Toothbrush: return &img_quest_toothbrush;',
  '        case QuestIconId::Bed:        return &img_quest_bed;',
  '        case QuestIconId::Book:       return &img_quest_book;',
  '        case QuestIconId::Shoes:      return &img_quest_shoes;',
  '        case QuestIconId::Clean:      return &img_quest_clean;',
  '        case QuestIconId::Meal:       return &img_quest_meal;',
  '        case QuestIconId::Bath:       return &img_quest_bath;',
  '        case QuestIconId::Study:      return &img_quest_study;',
  '        case QuestIconId::Star:',
  '        default:                      return &img_quest_star;',
  '    }',
  '}',
  '',
  'inline const lv_img_dsc_t* questIconForTitle(const char* questName) {',
  '    return questIconForId(questIconIdForTitle(questName));',
  '}',
  '',
  '} // namespace tappyheroes::assets',
  '#endif',
  '',
];

fs.mkdirSync(path.dirname(OUT_H), { recursive: true });
fs.writeFileSync(OUT_H, headerLines.join('\n'), 'utf8');

// 2. C source file
const cParts = [
  '#include "assets/hub_icons.h"',
  '',
  '#if LV_COLOR_DEPTH == 16 && LV_COLOR_16_SWAP == 0',
  '',
];

let totalFlashBytes = 0;
for (const ic of rendered) {
  totalFlashBytes += ic.rgb565a8.length;
  cParts.push(`const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST uint8_t ${ic.name}_map[] = {`);
  for (let i = 0; i < ic.rgb565a8.length; i += 24) {
    const chunk = [];
    const end = Math.min(i + 24, ic.rgb565a8.length);
    for (let j = i; j < end; j++) {
      chunk.push(`0x${ic.rgb565a8[j].toString(16).padStart(2, '0')}`);
    }
    cParts.push('  ' + chunk.join(',') + ',');
  }
  cParts.push('};', '');
  cParts.push(`const lv_img_dsc_t ${ic.name} = {`);
  cParts.push('  .header = {');
  cParts.push('    .cf = LV_IMG_CF_TRUE_COLOR_ALPHA,');
  cParts.push('    .always_zero = 0,');
  cParts.push('    .reserved = 0,');
  cParts.push(`    .w = ${ic.w},`);
  cParts.push(`    .h = ${ic.h},`);
  cParts.push('  },');
  cParts.push(`  .data_size = ${ic.w * ic.h} * LV_IMG_PX_SIZE_ALPHA_BYTE,`);
  cParts.push(`  .data = ${ic.name}_map,`);
  cParts.push('};', '');
}
cParts.push('#endif', '');

fs.mkdirSync(path.dirname(OUT_C), { recursive: true });
fs.writeFileSync(OUT_C, cParts.join('\n'), 'utf8');

// 3. Contact sheet preview (2x scale so details are easy to inspect on Day & Night cards)
const cols = 7;
const rows = Math.ceil(rendered.length / cols);
const tileW = 136;
const tileH = 88;
const sheetW = cols * tileW;
const sheetH = rows * tileH;
const sheetRgba = new Uint8Array(sheetW * sheetH * 4);

function fillRect(buf, bw, x0, y0, rw, rh, rgb) {
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) {
      const idx = (y * bw + x) * 4;
      buf[idx] = rgb[0];
      buf[idx + 1] = rgb[1];
      buf[idx + 2] = rgb[2];
      buf[idx + 3] = 255;
    }
  }
}

function blit2x(buf, bw, ox, oy, ic) {
  for (let y = 0; y < ic.h * 2; y++) {
    const sy = y >> 1;
    for (let x = 0; x < ic.w * 2; x++) {
      const sx = x >> 1;
      const si = (sy * ic.w + sx) * 4;
      const sa = ic.rgba[si + 3] / 255;
      if (sa <= 0) continue;
      const di = ((oy + y) * bw + (ox + x)) * 4;
      buf[di] = Math.round(mix(buf[di], ic.rgba[si], sa));
      buf[di + 1] = Math.round(mix(buf[di + 1], ic.rgba[si + 1], sa));
      buf[di + 2] = Math.round(mix(buf[di + 2], ic.rgba[si + 2], sa));
    }
  }
}

fillRect(sheetRgba, sheetW, 0, 0, sheetW, sheetH, [226, 232, 240]);
rendered.forEach((ic, idx) => {
  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const tx = col * tileW;
  const ty = row * tileH;
  const halfW = tileW / 2;
  // Day card tile (#FFFFFF)
  fillRect(sheetRgba, sheetW, tx + 2, ty + 2, halfW - 3, tileH - 4, [255, 255, 255]);
  // Night card tile (#222E4D)
  fillRect(sheetRgba, sheetW, tx + halfW + 1, ty + 2, halfW - 3, tileH - 4, [34, 46, 77]);

  const drawH = ic.h <= 28 ? ic.h * 2 : ic.h;
  const drawW = ic.w <= 28 ? ic.w * 2 : ic.w;
  const use2x = ic.w <= 28;
  const blit = (ox, oy) => {
    if (use2x) {
      blit2x(sheetRgba, sheetW, ox, oy, ic);
    } else {
      for (let y = 0; y < ic.h; y++) {
        for (let x = 0; x < ic.w; x++) {
          const si = (y * ic.w + x) * 4;
          const sa = ic.rgba[si + 3] / 255;
          if (sa <= 0) continue;
          const di = ((oy + y) * sheetW + (ox + x)) * 4;
          sheetRgba[di] = Math.round(mix(sheetRgba[di], ic.rgba[si], sa));
          sheetRgba[di + 1] = Math.round(mix(sheetRgba[di + 1], ic.rgba[si + 1], sa));
          sheetRgba[di + 2] = Math.round(mix(sheetRgba[di + 2], ic.rgba[si + 2], sa));
        }
      }
    }
  };
  blit(tx + Math.floor((halfW - drawW) / 2), ty + Math.floor((tileH - drawH) / 2));
  blit(tx + halfW + Math.floor((halfW - drawW) / 2), ty + Math.floor((tileH - drawH) / 2));
});

writePng(OUT_PREVIEW, sheetW, sheetH, sheetRgba);
console.log(
  `Generated ${rendered.length} icons (${(totalFlashBytes / 1024).toFixed(1)} KB flash):\n` +
    `  ${OUT_H}\n  ${OUT_C}\n  ${OUT_PREVIEW}`
);
