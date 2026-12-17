/**
 * Nature-style topographic reward road — organic path, contour lines, green pins.
 * Kid face travels along the path. Three closest destinations only.
 */

import React, { useId, useMemo } from 'react';
import { Gift, Sparkles } from 'lucide-react';
import type { RoadFocusWindow } from '../../domain/coach/RewardRoadFocus.js';
import { TIER_GIFTS } from '../../domain/coach/RewardCatalog.js';
import { heroStageArtUrl } from '../../domain/heroes/HeroCatalog.js';
import { useT, type TranslateFn } from '../../i18n/index.js';

/** Catalog default badge names are translated; parent-renamed ones show as typed. */
export function virtualRewardLabel(
  ms: { tier: number; virtualReward: string },
  t: TranslateFn
): string {
  const idx = TIER_GIFTS.findIndex((g) => g.virtualReward === ms.virtualReward);
  return idx >= 0 ? t(`rewards.virtual.tier${idx + 1}`) : ms.virtualReward;
}

/** Sage/forest green pins — match nature-roadmap reference */
const PIN_GREEN = '#5B9A5A';
const PIN_GREEN_DEEP = '#3F7A45';
const ROAD_NAVY = '#1E3A5F';
const ROAD_NAVY_DEEP = '#152A45';

function formatPts(n: number): string {
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/**
 * Canonical trail — traced from the nature-roadmap reference silhouette.
 * Rise → high crest → deep valley → right crest → soft exit.
 * ViewBox: 400 × 200. Pin tips sit on the path centerline.
 */
const TRAIL_VIEW_W = 400;
const TRAIL_VIEW_H = 200;

/**
 * Organic highway path (pixel-traced, then cleaned to cubic Beziers).
 * Landmark xs: ~30 / 125 / 200 / 288 / 379 (reference pin columns).
 */
const TRAIL_PATH_D = [
  'M 2 86',
  'C 12 86, 22 90, 30 94', // early rise / pin column 1
  'C 48 78, 68 68, 86 64', // climb
  'C 100 62, 112 66, 125 74', // high crest / pin column 2
  'C 145 90, 160 118, 175 126', // plunge
  'C 188 132, 194 120, 200 117', // valley mound / pin column 3
  'C 214 112, 228 138, 245 140', // deep valley floor
  'C 262 142, 275 118, 288 104', // climb / pin column 4
  'C 305 88, 320 80, 335 82', // right crest
  'C 352 84, 365 100, 379 119', // descend / pin column 5
  'C 390 128, 396 124, 400 122', // soft exit
].join(' ');

/**
 * Three focus pins — widely spaced on the trail so labels stay readable.
 * Left early rise / center valley / far-right exit (path segment endpoints).
 */
const TRAIL_PIN_SLOTS: Array<{ x: number; y: number }> = [
  { x: 30, y: 94 }, // early rise (far from center)
  { x: 200, y: 117 }, // valley
  { x: 379, y: 119 }, // far-right exit
];

function trailPinsForCount(count: number): Array<{ x: number; y: number }> {
  if (count <= 0) return [];
  if (count === 1) return [TRAIL_PIN_SLOTS[1]];
  if (count === 2) return [TRAIL_PIN_SLOTS[0], TRAIL_PIN_SLOTS[2]];
  return TRAIL_PIN_SLOTS.slice(0, 3);
}

/** Faint topo contour lines — map-paper feel behind the road. */
function TopoContours({ W, H }: { W: number; H: number }) {
  const rings = [
    { cx: 72, cy: 158, rx: 54, ry: 26 },
    { cx: 72, cy: 158, rx: 38, ry: 17 },
    { cx: 72, cy: 158, rx: 22, ry: 10 },
    { cx: 188, cy: 38, rx: 62, ry: 28 },
    { cx: 188, cy: 38, rx: 44, ry: 19 },
    { cx: 188, cy: 38, rx: 28, ry: 12 },
    { cx: 318, cy: 168, rx: 48, ry: 22 },
    { cx: 318, cy: 168, rx: 32, ry: 14 },
    { cx: 318, cy: 168, rx: 18, ry: 8 },
    { cx: 250, cy: 95, rx: 36, ry: 16 },
    { cx: 250, cy: 95, rx: 22, ry: 10 },
  ];
  const waves = [
    `M 4 ${H * 0.22} Q 70 ${H * 0.12}, 130 ${H * 0.24} T 250 ${H * 0.16} T ${W - 4} ${H * 0.28}`,
    `M 10 ${H * 0.42} Q 90 ${H * 0.34}, 160 ${H * 0.46} T 290 ${H * 0.38} T ${W - 8} ${H * 0.48}`,
    `M 6 ${H * 0.68} Q 100 ${H * 0.78}, 190 ${H * 0.66} T 320 ${H * 0.74} T ${W - 6} ${H * 0.7}`,
    `M 20 ${H * 0.88} Q 120 ${H * 0.94}, 220 ${H * 0.86} T ${W - 12} ${H * 0.9}`,
  ];
  return (
    <g opacity={0.55} aria-hidden>
      {rings.map((r, i) => (
        <ellipse
          key={`r${i}`}
          cx={r.cx}
          cy={r.cy}
          rx={r.rx}
          ry={r.ry}
          fill="none"
          stroke="#94A3B8"
          strokeWidth={0.7}
          opacity={0.3 + (i % 3) * 0.06}
        />
      ))}
      {waves.map((d, i) => (
        <path
          key={`w${i}`}
          d={d}
          fill="none"
          stroke="#94A3B8"
          strokeWidth={0.6}
          opacity={0.22 + i * 0.03}
        />
      ))}
    </g>
  );
}

/** Cute circular kid face that travels the trail (photo → buddy art → letter). */
function KidFaceOnTrail({
  clipId,
  avatarDataUrl,
  heroSlug,
  letter,
}: {
  clipId: string;
  avatarDataUrl?: string;
  heroSlug?: string | null;
  letter: string;
}) {
  const r = 15;
  const faceSrc = avatarDataUrl || heroStageArtUrl(heroSlug, 1);
  const isPhoto = Boolean(avatarDataUrl);
  return (
    <g className="reward-kid-face" aria-hidden>
      <ellipse
        cx="0"
        cy={r + 6}
        rx="13"
        ry="3.5"
        fill="rgba(15,23,42,0.28)"
        className="reward-kid-face-shadow"
      />
      {/* Soft mint ring — reads as a sticker on the map */}
      <circle
        cx="0"
        cy="0"
        r={r + 2.4}
        fill="var(--cream-card)"
        stroke="var(--vibrant-mint)"
        strokeWidth="2.6"
      />
      <clipPath id={clipId}>
        <circle cx="0" cy="0" r={r} />
      </clipPath>
      <circle cx="0" cy="0" r={r} fill="var(--cream-mint)" />
      {faceSrc ? (
        <image
          href={faceSrc}
          x={-r}
          y={-r}
          width={r * 2}
          height={r * 2}
          clipPath={`url(#${clipId})`}
          preserveAspectRatio={isPhoto ? 'xMidYMid slice' : 'xMidYMid meet'}
        />
      ) : (
        <text
          x="0"
          y="5"
          textAnchor="middle"
          fontSize="14"
          fontWeight="800"
          fill="var(--vibrant-mint)"
        >
          {letter}
        </text>
      )}
    </g>
  );
}

export interface RewardRoadMapProps {
  focus: RoadFocusWindow;
  balance: number;
  childName: string;
  /** Parent-uploaded face photo (data URL). */
  avatarDataUrl?: string;
  /** Nest buddy slug — used when no face photo yet. */
  heroSlug?: string | null;
  selectedId: string | null;
  onSelect: (milestoneId: string) => void;
}

export const RewardRoadMap: React.FC<RewardRoadMapProps> = ({
  focus,
  balance,
  childName,
  avatarDataUrl,
  heroSlug,
  selectedId,
  onSelect,
}) => {
  const t = useT();
  const uid = useId().replace(/:/g, '');
  const { focused, segmentProgress, pointsToPrimary, primaryIndex } = focus;
  const faceLetter = (childName.trim().charAt(0) || '?').toUpperCase();

  const layout = useMemo(() => {
    const pins = trailPinsForCount(focused.length);
    return { W: TRAIL_VIEW_W, H: TRAIL_VIEW_H, pins, pathD: TRAIL_PATH_D };
  }, [focused.length]);

  if (focused.length === 0) {
    return (
      <p className="text-sm text-cream-inkSoft px-1">
        {t('rewards.roadEmpty', { name: childName })}
      </p>
    );
  }

  const { W, H, pins, pathD } = layout;
  const pathId = `reward-road-path-${uid}`;
  const faceClipId = `kid-face-clip-${uid}`;

  return (
    <div className="relative">
      <div className="rounded-3xl overflow-hidden reward-topo-surface mx-1">
        <svg
          viewBox={`0 -22 ${W} ${H + 36}`}
          className="w-full h-auto"
          role="img"
          aria-label={t('rewards.roadAria', { name: childName })}
        >
          <defs>
            <linearGradient id={`road-grad-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor={ROAD_NAVY_DEEP} />
              <stop offset="50%" stopColor={ROAD_NAVY} />
              <stop offset="100%" stopColor="#243F66" />
            </linearGradient>
            <linearGradient id={`pin-grad-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={PIN_GREEN} />
              <stop offset="100%" stopColor={PIN_GREEN_DEEP} />
            </linearGradient>
            <filter id={`soft-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2.4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            {/* Strong mint glow so the current (click-me) pin reads clearly */}
            <filter id={`pin-glow-${uid}`} x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur in="SourceGraphic" stdDeviation="4.5" result="blur" />
              <feColorMatrix
                in="blur"
                type="matrix"
                values="0 0 0 0 0.18
                        0 0 0 0 0.85
                        0 0 0 0 0.62
                        0 0 0 0.95 0"
                result="glow"
              />
              <feMerge>
                <feMergeNode in="glow" />
                <feMergeNode in="glow" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id={`face-depth-${uid}`} x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0.8" dy="2" stdDeviation="1.4" floodOpacity="0.32" />
            </filter>
            <path id={pathId} d={pathD} fill="none" />
          </defs>

          <TopoContours W={W} H={H} />

          {/* Road body — thick navy ribbon like the reference */}
          <path
            d={pathD}
            fill="none"
            stroke="rgba(15,23,42,0.18)"
            strokeWidth={32}
            strokeLinecap="round"
            strokeLinejoin="round"
            transform="translate(0, 3)"
          />
          <path
            d={pathD}
            fill="none"
            stroke={`url(#road-grad-${uid})`}
            strokeWidth={28}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* White dashed center line */}
          <path
            d={pathD}
            fill="none"
            stroke="white"
            strokeWidth={2.4}
            strokeLinecap="round"
            strokeDasharray="8 11"
            opacity={0.95}
            className="reward-road-dash"
          />
          {/* Progress glow along trail */}
          <path
            d={pathD}
            fill="none"
            stroke="var(--vibrant-mint)"
            strokeWidth={3}
            strokeLinecap="round"
            pathLength={100}
            strokeDasharray={`${Math.max(3, segmentProgress * 100)} 100`}
            opacity={0.35}
            className="transition-[stroke-dasharray] duration-700 ease-soft"
          />

          {/* Green map pins on peaks / valley mound */}
          {focused.map((ms, i) => {
            const pin = pins[i];
            if (!pin) return null;
            const { x, y } = pin;
            const unlocked = balance >= ms.pointThreshold;
            const claimed = ms.isClaimed;
            const selected = selectedId === ms.milestoneId;
            const isPrimary = i === primaryIndex;

            return (
              <g
                key={ms.milestoneId}
                className="cursor-pointer"
                onClick={() => onSelect(ms.milestoneId)}
                role="button"
                tabIndex={0}
                aria-label={t('rewards.pinAria', { reward: virtualRewardLabel(ms, t), points: ms.pointThreshold })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(ms.milestoneId);
                  }
                }}
              >
                <ellipse cx={x + 1} cy={y + 4} rx="8" ry="2.8" fill="rgba(15,23,42,0.2)" />
                {isPrimary && !claimed && (
                  <g className="reward-pin-glow" aria-hidden>
                    <circle
                      cx={x}
                      cy={y - 26}
                      r={40}
                      fill="rgba(45, 212, 191, 0.28)"
                      className="reward-pin-glow-halo"
                    />
                    <circle
                      cx={x}
                      cy={y - 26}
                      r={30}
                      fill="none"
                      stroke="var(--vibrant-mint)"
                      strokeWidth={3}
                      className="reward-pin-pulse"
                    />
                    <circle
                      cx={x}
                      cy={y - 26}
                      r={20}
                      fill="none"
                      stroke="#5EEAD4"
                      strokeWidth={2}
                      opacity={0.95}
                      className="reward-pin-pulse-inner"
                    />
                  </g>
                )}
                {/* Classic teardrop map pin */}
                <path
                  d={`M ${x} ${y}
                      C ${x + 14} ${y}, ${x + 16} ${y - 22}, ${x} ${y - 40}
                      C ${x - 16} ${y - 22}, ${x - 14} ${y}, ${x} ${y} Z`}
                  fill={claimed || unlocked ? `url(#pin-grad-${uid})` : '#94A3B8'}
                  opacity={unlocked || claimed ? 1 : isPrimary ? 0.92 : 0.55}
                  stroke={
                    isPrimary && !claimed
                      ? 'var(--vibrant-mint)'
                      : selected
                        ? '#fff'
                        : 'rgba(255,255,255,0.4)'
                  }
                  strokeWidth={isPrimary && !claimed ? 2.6 : selected ? 2.4 : 1}
                  filter={
                    isPrimary && !claimed
                      ? `url(#pin-glow-${uid})`
                      : selected
                        ? `url(#soft-${uid})`
                        : undefined
                  }
                />
                <circle cx={x} cy={y - 26} r={6.2} fill="white" />
                <text
                  x={x}
                  y={y - 23}
                  textAnchor="middle"
                  fontSize={claimed ? 9 : 8}
                  fontWeight="800"
                  fill={claimed || unlocked || isPrimary ? PIN_GREEN_DEEP : '#64748B'}
                >
                  {claimed ? '✓' : ms.tier}
                </text>
                {/* Pts label ABOVE the pin head — clears the thick road ribbon */}
                <rect
                  x={x - 20}
                  y={y - 64}
                  width={40}
                  height={18}
                  rx={9}
                  fill="var(--cream-card)"
                  stroke={isPrimary && !claimed ? 'var(--vibrant-mint)' : 'var(--cream-border)'}
                  strokeWidth={isPrimary && !claimed ? 1.4 : 1}
                  opacity={1}
                />
                <text
                  x={x}
                  y={y - 51}
                  textAnchor="middle"
                  fontSize="11"
                  fontWeight="800"
                  fill={isPrimary && !claimed ? 'var(--vibrant-mint)' : 'var(--cream-ink)'}
                  className="tabular-nums"
                >
                  {formatPts(ms.pointThreshold)}
                </text>
              </g>
            );
          })}

          {/* Kid face sticker — stay upright while sliding along the trail */}
          <g filter={`url(#face-depth-${uid})`}>
            <animateMotion dur="6s" repeatCount="indefinite" rotate="0">
              <mpath href={`#${pathId}`} />
            </animateMotion>
            <g transform="translate(0,-18)" className="reward-traveler-bob">
              <KidFaceOnTrail
                clipId={faceClipId}
                avatarDataUrl={avatarDataUrl}
                heroSlug={heroSlug}
                letter={faceLetter}
              />
            </g>
          </g>
        </svg>
      </div>

      <p className="text-center text-xs font-semibold text-cream-inkSoft mt-2 px-4 leading-relaxed">
        {pointsToPrimary > 0 ? (
          <>
            <Sparkles className="inline w-3.5 h-3.5 text-vibrant-mint mr-1 align-text-bottom" aria-hidden />
            {t('rewards.onTrail', { points: pointsToPrimary.toLocaleString() })}
          </>
        ) : (
          <>
            <Gift className="inline w-3.5 h-3.5 text-vibrant-mint mr-1 align-text-bottom" aria-hidden />
            {t('rewards.destinationOpenTap')}
          </>
        )}
      </p>
    </div>
  );
};

export function destinationTone(tier: number) {
  const tones = [
    { fill: 'var(--vibrant-mint)', soft: 'var(--cream-mint)' },
    { fill: 'var(--vibrant-sky)', soft: 'var(--cream-sky)' },
    { fill: 'var(--vibrant-sun)', soft: 'var(--cream-butter)' },
    { fill: 'var(--vibrant-coral)', soft: 'var(--cream-peach)' },
  ] as const;
  return tones[(tier - 1) % tones.length];
}
