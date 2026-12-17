/**
 * Pet Arena pixel VFX canvas — inspired by patch-gg/pixelfx quality bar
 * (hard palette ramps, crisp pixel shapes, additive light, pointer bursts).
 * Attribution: see NOTICE.pixelfx.md / design-system notes.
 */
import React, { useEffect, useRef } from 'react';

export type ArenaFxCue =
  | 'ambient'
  | 'sparkle'
  | 'heart'
  | 'hatch'
  | 'skill'
  | 'lock'
  | 'snack'
  | 'chat'
  | 'fiesta';

export interface ArenaBurstPoint {
  /** Normalized 0..1 stage X coordinate */
  x: number;
  /** Normalized 0..1 stage Y coordinate */
  y: number;
  /** Monotonic trigger counter so repeated touches spawn bursts */
  seq: number;
  cue: ArenaFxCue;
}

export interface PetArenaPixelCanvasProps {
  cue: ArenaFxCue;
  /** Species accent hex (e.g. #38BDF8). */
  accent?: string;
  themeMode?: 'day' | 'night';
  burstPoint?: ArenaBurstPoint | null;
  className?: string;
  /** Disable motion when prefers-reduced-motion. */
  reducedMotion?: boolean;
}

type ParticleShape = 'spark' | 'mote' | 'ring' | 'heart' | 'star' | 'diamond';

type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: ParticleShape;
  rot: number;
};

const KID = {
  sunshine: '#FBBF24',
  amberDeep: '#F59E0B',
  mint: '#34D399',
  emerald: '#10B981',
  coral: '#F43F5E',
  cyan: '#38BDF8',
  skyDeep: '#0284C7',
  cream: '#FDE68A',
  white: '#FFFFFF',
} as const;

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const n = parseInt(full || '38BDF8', 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function spawnBurstAt(
  cue: ArenaFxCue,
  cx: number,
  cy: number,
  accent: string,
  themeMode: 'day' | 'night',
  out: Particle[]
): void {
  const count =
    cue === 'ambient'
      ? 0
      : cue === 'fiesta'
        ? 38
        : cue === 'hatch'
          ? 28
          : cue === 'skill'
            ? 22
            : cue === 'heart'
              ? 12
              : 14;

  const isDay = themeMode === 'day';
  const palette =
    cue === 'heart'
      ? [KID.coral, '#FB7185', KID.sunshine, KID.white]
      : cue === 'snack'
        ? [KID.sunshine, KID.amberDeep, KID.cream, accent]
        : cue === 'lock'
          ? ['#64748B', '#94A3B8', KID.cyan]
          : cue === 'fiesta' || cue === 'hatch'
            ? [KID.sunshine, KID.coral, KID.mint, KID.cyan, KID.white]
            : isDay
              ? [KID.amberDeep, KID.skyDeep, KID.emerald, accent, KID.coral]
              : [accent, KID.sunshine, KID.mint, KID.cyan, KID.white];

  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / Math.max(1, count) + (i % 3) * 0.19;
    const speed =
      cue === 'fiesta'
        ? 75 + (i % 6) * 20
        : cue === 'hatch'
          ? 60 + (i % 5) * 18
          : cue === 'heart'
            ? 32 + (i % 4) * 12
            : 44 + (i % 7) * 14;
    const color = palette[i % palette.length]!;
    let kind: ParticleShape = 'spark';
    if (cue === 'heart') {
      kind = i % 4 === 0 ? 'star' : 'heart';
    } else if (cue === 'fiesta' || cue === 'hatch') {
      kind = i % 5 === 0 ? 'ring' : i % 2 === 0 ? 'diamond' : 'star';
    } else if (i % 5 === 0) {
      kind = 'ring';
    } else if (i % 3 === 0) {
      kind = 'star';
    }
    out.push({
      x: cx + Math.cos(ang) * 6,
      y: cy + Math.sin(ang) * 4,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed - (cue === 'heart' ? 38 : 24),
      life: 0,
      maxLife: cue === 'fiesta' ? 1.25 : cue === 'hatch' ? 1.1 : 0.78 + (i % 4) * 0.08,
      size: cue === 'heart' ? 4 + (i % 2) : 2.5 + (i % 3),
      color,
      kind,
      rot: i * 0.4,
    });
  }
}

function seedAmbient(
  w: number,
  h: number,
  accent: string,
  themeMode: 'day' | 'night',
  out: Particle[]
): void {
  const isDay = themeMode === 'day';
  for (let i = 0; i < 18; i++) {
    const color = isDay
      ? i % 3 === 0
        ? KID.white
        : i % 3 === 1
          ? KID.amberDeep
          : KID.emerald
      : i % 3 === 0
        ? accent
        : i % 3 === 1
          ? KID.sunshine
          : KID.cyan;
    out.push({
      x: (i * 37) % Math.max(1, w),
      y: ((i * 53) % Math.max(1, h - 20)) + 8,
      vx: ((i % 5) - 2) * 5,
      vy: isDay ? -6 - (i % 3) * 3 : ((i % 3) - 1) * 4,
      life: (i % 10) * 0.1,
      maxLife: 2.6 + (i % 5) * 0.2,
      size: 1.8 + (i % 3) * 0.5,
      color,
      kind: 'mote',
      rot: 0,
    });
  }
}

function drawPixelHeart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const s = Math.max(1, Math.round(size * 0.45));
  const px = Math.round(x - s * 2.5);
  const py = Math.round(y - s * 2);
  ctx.fillRect(px + s, py, s, s);
  ctx.fillRect(px + s * 3, py, s, s);
  ctx.fillRect(px, py + s, s * 5, s);
  ctx.fillRect(px + s * 0.5, py + s * 2, s * 4, s);
  ctx.fillRect(px + s * 1.5, py + s * 3, s * 2, s);
}

function drawPixelStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const s = Math.max(1.5, size);
  ctx.fillRect(Math.round(x - s * 0.35), Math.round(y - s * 1.4), Math.round(s * 0.7), Math.round(s * 2.8));
  ctx.fillRect(Math.round(x - s * 1.4), Math.round(y - s * 0.35), Math.round(s * 2.8), Math.round(s * 0.7));
}

/**
 * Full-bleed pixel canvas for Pet Arena stage juice.
 * Ambient loops firefly/sun motes; cues & pointer bursts fire short punchy pixel FX.
 */
export const PetArenaPixelCanvas: React.FC<PetArenaPixelCanvasProps> = ({
  cue,
  accent = KID.cyan,
  themeMode = 'night',
  burstPoint = null,
  className,
  reducedMotion = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const cueRef = useRef(cue);
  const themeRef = useRef(themeMode);
  const rafRef = useRef(0);
  const lastTsRef = useRef(0);

  useEffect(() => {
    themeRef.current = themeMode;
  }, [themeMode]);

  useEffect(() => {
    cueRef.current = cue;
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) {
      particlesRef.current = [];
      return;
    }
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 200;
    if (cue === 'ambient') {
      particlesRef.current = [];
      seedAmbient(w, h, accent, themeMode, particlesRef.current);
    } else {
      spawnBurstAt(cue, w * 0.5, h * 0.54, accent, themeMode, particlesRef.current);
    }
  }, [cue, accent, themeMode, reducedMotion]);

  useEffect(() => {
    if (!burstPoint || reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 200;
    const cx = Math.max(0.05, Math.min(0.95, burstPoint.x)) * w;
    const cy = Math.max(0.05, Math.min(0.95, burstPoint.y)) * h;
    spawnBurstAt(burstPoint.cue, cx, cy, accent, themeMode, particlesRef.current);
    // Keep total active particles bounded for smooth mobile FPS.
    if (particlesRef.current.length > 140) {
      particlesRef.current.splice(0, particlesRef.current.length - 140);
    }
  }, [burstPoint?.seq, burstPoint, accent, themeMode, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 320;
      const h = canvas.clientHeight || 200;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    if (reducedMotion) {
      ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
      return () => ro?.disconnect();
    }

    const tick = (ts: number) => {
      const last = lastTsRef.current || ts;
      const dt = Math.min(0.05, (ts - last) / 1000);
      lastTsRef.current = ts;
      const w = canvas.clientWidth || 320;
      const h = canvas.clientHeight || 200;
      ctx.clearRect(0, 0, w, h);

      const isDay = themeRef.current === 'day';
      const wash = ctx.createRadialGradient(w * 0.5, h * 0.35, 10, w * 0.5, h * 0.5, w * 0.7);
      wash.addColorStop(0, isDay ? 'rgba(251,191,36,0.10)' : 'rgba(56,189,248,0.08)');
      wash.addColorStop(1, 'rgba(13,19,34,0)');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);

      const list = particlesRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i]!;
        p.life += dt;
        if (p.kind === 'mote') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < 0) p.x = w;
          if (p.x > w) p.x = 0;
          if (p.y < 0) p.y = h;
          if (p.y > h) p.y = 0;
          if (p.life >= p.maxLife) p.life = 0;
        } else {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.vy += (p.kind === 'heart' ? -8 : 55) * dt;
          p.vx *= 0.97;
          if (p.life >= p.maxLife) {
            list.splice(i, 1);
            continue;
          }
        }

        const t =
          p.kind === 'mote'
            ? 0.45 + 0.55 * Math.sin((p.life / p.maxLife) * Math.PI * 2)
            : 1 - p.life / p.maxLife;
        const { r, g, b } = hexToRgb(p.color);
        const alpha = Math.max(0, Math.min(1, t));

        if (!isDay) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.beginPath();
          ctx.fillStyle = `rgba(${r},${g},${b},${0.22 * alpha})`;
          ctx.arc(p.x, p.y, p.size * 3.0, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = `rgba(${r},${g},${b},${0.96 * alpha})`;

        if (p.kind === 'heart') {
          drawPixelHeart(ctx, p.x, p.y, p.size);
        } else if (p.kind === 'star') {
          drawPixelStar(ctx, p.x, p.y, p.size);
        } else if (p.kind === 'diamond') {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot + p.life * 4);
          ctx.fillRect(-p.size, -p.size * 0.7, p.size * 2, p.size * 1.4);
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }

        if (p.kind === 'ring' && p.life < 0.35) {
          ctx.beginPath();
          ctx.strokeStyle = `rgba(${r},${g},${b},${0.6 * alpha})`;
          ctx.lineWidth = 1.8;
          ctx.arc(p.x, p.y, p.size * 4 + p.life * 44, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (cueRef.current === 'ambient' && list.length < 12) {
        seedAmbient(w, h, accent, themeRef.current, list);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafRef.current);
      ro?.disconnect();
    };
  }, [accent, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      aria-hidden
      style={{
        imageRendering: 'pixelated',
        pointerEvents: 'none',
        width: '100%',
        height: '100%',
        display: 'block',
      }}
    />
  );
};

export function cueFromParticles(particles: string[]): ArenaFxCue {
  const joined = particles.join(' ');
  if (joined.includes('🔒')) return 'lock';
  if (joined.includes('🥚')) return 'hatch';
  if (joined.includes('🍪')) return 'snack';
  if (joined.includes('💬')) return 'chat';
  if (joined.includes('💖') || joined.includes('🥰')) return 'heart';
  if (particles.length > 0) return 'skill';
  return 'ambient';
}
