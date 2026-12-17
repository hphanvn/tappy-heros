/**
 * Premium character-trait radar (skill graph) for Progress.
 * Current scores + Coach aim overlay — parent-facing, Learning-OS polish.
 */

import React, { useId, useMemo, useState } from 'react';
import type { TraitId } from '../../domain/coach/types.js';
import type { ChildProgressSnapshot } from '../../domain/coach/ProgressAnalytics.js';
import { useT } from '../../i18n/index.js';

type TraitBar = ChildProgressSnapshot['traitBars'][number];


const SIZE = 360;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R = 108;
const LEVELS = [0.2, 0.4, 0.6, 0.8, 1] as const;

function polar(i: number, n: number, radius: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
  return {
    x: CX + radius * Math.cos(angle),
    y: CY + radius * Math.sin(angle),
  };
}

function polygonPoints(values: number[], n: number, maxR: number): string {
  return values
    .map((v, i) => {
      const p = polar(i, n, maxR * Math.max(0, Math.min(1, v / 100)));
      return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
    })
    .join(' ');
}

function aimFor(t: TraitBar, growthAreas: TraitId[]): number {
  // No evidence yet — keep Coach aim at the origin so empty kids don't look mid-scored.
  if (t.confidencePct <= 0 && t.scorePct <= 0) return 0;
  const isGrowth = growthAreas.includes(t.traitId);
  if (isGrowth) {
    return Math.min(100, Math.max(t.scorePct + 18, Math.round(t.scorePct + (100 - t.scorePct) * 0.45)));
  }
  return Math.min(100, t.scorePct + Math.max(6, Math.round((100 - t.scorePct) * 0.2)));
}

export interface TraitRadarChartProps {
  traits: TraitBar[];
  strengths: TraitId[];
  growthAreas: TraitId[];
}

export const TraitRadarChart: React.FC<TraitRadarChartProps> = ({
  traits,
  strengths,
  growthAreas,
}) => {
  const tr = useT();
  const uid = useId().replace(/:/g, '');
  const n = traits.length;
  const [activeId, setActiveId] = useState<TraitId | null>(null);

  const current = useMemo(() => traits.map((t) => t.scorePct), [traits]);
  const aim = useMemo(
    () => traits.map((t) => aimFor(t, growthAreas)),
    [traits, growthAreas]
  );

  const currentPts = useMemo(() => polygonPoints(current, n, R), [current, n]);
  const aimPts = useMemo(() => polygonPoints(aim, n, R), [aim, n]);

  const active = traits.find((t) => t.traitId === activeId) ?? null;
  const activeAim = active ? aimFor(active, growthAreas) : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-center gap-5 text-xs font-bold">
        <span className="inline-flex items-center gap-1.5 text-cream-ink">
          <span
            className="h-2.5 w-2.5 rounded-full"
            style={{
              background: 'var(--vibrant-mint)',
              boxShadow: '0 0 0 3px color-mix(in srgb, var(--vibrant-mint) 22%, transparent)',
            }}
            aria-hidden
          />
          {tr('progress.radarNow')}
        </span>
        <span className="inline-flex items-center gap-1.5 text-cream-inkSoft">
          <span
            className="h-2.5 w-2.5 rounded-sm border-[1.5px] border-dashed"
            style={{ borderColor: 'var(--vibrant-sky)' }}
            aria-hidden
          />
          {tr('progress.radarAim')}
        </span>
      </div>

      <div className="relative mx-auto w-full max-w-[24rem] rounded-3xl bg-gradient-to-b from-cream-lavender/40 to-transparent px-1 py-2">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="w-full h-auto overflow-visible animate-forge-rise"
          role="img"
          aria-label={tr('progress.radarAria')}
        >
          <defs>
            <radialGradient id={`radar-fill-${uid}`} cx="50%" cy="42%" r="68%">
              <stop offset="0%" stopColor="var(--vibrant-mint)" stopOpacity="0.42" />
              <stop offset="55%" stopColor="var(--vibrant-mint)" stopOpacity="0.18" />
              <stop offset="100%" stopColor="var(--vibrant-mint)" stopOpacity="0.05" />
            </radialGradient>
            <linearGradient id={`radar-stroke-${uid}`} x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor="var(--vibrant-mint)" />
              <stop offset="100%" stopColor="color-mix(in srgb, var(--vibrant-mint) 55%, var(--vibrant-sky))" />
            </linearGradient>
            <filter id={`radar-glow-${uid}`} x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.8" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Soft outer disc */}
          <circle
            cx={CX}
            cy={CY}
            r={R + 6}
            fill="color-mix(in srgb, var(--cream-card) 70%, transparent)"
            stroke="none"
          />

          {/* Concentric grid */}
          {LEVELS.map((lvl) => {
            const pts = Array.from({ length: n }, (_, i) => {
              const p = polar(i, n, R * lvl);
              return `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
            }).join(' ');
            return (
              <polygon
                key={lvl}
                points={pts}
                fill={lvl === 1 ? 'color-mix(in srgb, var(--cream-lavender) 35%, transparent)' : 'none'}
                stroke="var(--cream-border)"
                strokeOpacity={lvl === 1 ? 0.95 : 0.4}
                strokeWidth={lvl === 1 ? 1.35 : 0.85}
              />
            );
          })}

          {/* Spokes */}
          {traits.map((_, i) => {
            const tip = polar(i, n, R);
            return (
              <line
                key={`spoke-${i}`}
                x1={CX}
                y1={CY}
                x2={tip.x}
                y2={tip.y}
                stroke="var(--cream-border)"
                strokeOpacity={0.5}
                strokeWidth={0.85}
              />
            );
          })}

          {/* Scale ticks — top axis only, airy like a product dashboard */}
          {[40, 60, 80, 100].map((v) => {
            const p = polar(0, n, R * (v / 100));
            return (
              <text
                key={v}
                x={p.x + 5}
                y={p.y + 3}
                fill="var(--cream-ink-soft)"
                fontSize="9"
                fontWeight="700"
                opacity={0.75}
                className="tabular-nums"
              >
                {v}
              </text>
            );
          })}

          {/* Aim polygon (under current so fill sits on top) */}
          <polygon
            points={aimPts}
            fill="color-mix(in srgb, var(--vibrant-sky) 12%, transparent)"
            stroke="var(--vibrant-sky)"
            strokeWidth={2}
            strokeDasharray="4.5 3.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            className="transition-[points] duration-700 ease-soft"
          />

          {/* Current polygon */}
          <polygon
            points={currentPts}
            fill={`url(#radar-fill-${uid})`}
            stroke={`url(#radar-stroke-${uid})`}
            strokeWidth={2.6}
            strokeLinejoin="round"
            filter={`url(#radar-glow-${uid})`}
            className="transition-[points] duration-700 ease-soft"
          />

          {/* Vertices + hit targets */}
          {traits.map((t, i) => {
            const p = polar(i, n, R * (t.scorePct / 100));
            const labelR = R + 34;
            const lp = polar(i, n, labelR);
            const selected = activeId === t.traitId;
            const isStrength = strengths.includes(t.traitId);
            const isGrowth = growthAreas.includes(t.traitId);
            const angle = -Math.PI / 2 + (i / n) * Math.PI * 2;
            const anchor =
              Math.abs(Math.cos(angle)) < 0.28 ? 'middle' : Math.cos(angle) > 0 ? 'start' : 'end';
            const dy = Math.sin(angle) > 0.5 ? 12 : Math.sin(angle) < -0.5 ? -4 : 4;

            return (
              <g key={t.traitId}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={selected ? 6.5 : 4.75}
                  fill="var(--cream-card)"
                  stroke="var(--vibrant-mint)"
                  strokeWidth={selected ? 2.6 : 2.1}
                  className="transition-all duration-300 ease-soft"
                  filter={selected ? `url(#radar-glow-${uid})` : undefined}
                />
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={18}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => setActiveId(selected ? null : t.traitId)}
                  role="button"
                  tabIndex={0}
                  aria-label={`${tr(`traits.${t.traitId}`)}: ${t.scorePct}%`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveId(selected ? null : t.traitId);
                    }
                  }}
                />
                <text
                  x={lp.x}
                  y={lp.y + dy}
                  textAnchor={anchor}
                  fill={
                    selected
                      ? 'var(--cream-ink)'
                      : isStrength
                        ? 'var(--vibrant-mint)'
                        : isGrowth
                          ? 'var(--vibrant-sky)'
                          : 'var(--cream-ink-soft)'
                  }
                  fontSize="12"
                  fontWeight="800"
                  letterSpacing="0.01em"
                  className="cursor-pointer select-none"
                  onClick={() => setActiveId(selected ? null : t.traitId)}
                >
                  {tr(`traitsShort.${t.traitId}`)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Detail strip */}
      <div
        className={`rounded-2xl px-3.5 py-3 transition-colors duration-300 ${
          active
            ? 'bg-cream-mint/50 ring-1 ring-vibrant-mint/25'
            : 'bg-cream-lavender/55 ring-1 ring-cream-border/60'
        }`}
      >
        {active && activeAim != null ? (
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.12em] text-cream-inkSoft">
                {strengths.includes(active.traitId)
                  ? tr('progress.radarStrength')
                  : growthAreas.includes(active.traitId)
                    ? tr('progress.radarTrainFocus')
                    : tr('progress.radarTrait')}
              </p>
              <p className="text-sm font-extrabold text-cream-ink tracking-tight truncate">
                {tr(`traits.${active.traitId}`)}
              </p>
            </div>
            <div className="text-right shrink-0 tabular-nums">
              <p className="text-lg font-extrabold text-vibrant-mint leading-none">
                {active.scorePct}
                <span className="text-xs text-cream-inkSoft font-bold">%</span>
              </p>
              <p className="text-xs font-semibold text-vibrant-sky mt-0.5">
                {tr('progress.radarAimPct', { pct: activeAim })}
              </p>
            </div>
          </div>
        ) : (
          <p className="text-xs text-cream-inkSoft text-center font-semibold leading-relaxed">
            {tr('progress.radarHint')}
          </p>
        )}
      </div>
    </div>
  );
};
