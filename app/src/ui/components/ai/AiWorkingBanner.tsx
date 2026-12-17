/**
 * Parent-facing AI working surface.
 * When `trackLive` is on, labels follow real gateway HTTP via aiTraffic
 * (request in flight → waiting for response → done with latency).
 */

import React, { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useAiTraffic } from '../../hooks/useAiTraffic.js';
import { useT } from '../../../i18n/index.js';

const DEFAULT_STEP_KEYS = [
  'ai.stepProfile',
  'ai.stepThinking',
  'ai.stepWriting',
  'ai.stepAlmost',
] as const;

export interface AiWorkingBannerProps {
  /** Short parent-facing title, e.g. “Building this week’s quests” */
  title: string;
  /** Optional detail under the title */
  detail?: string;
  /** Rotating status lines while waiting (offline / pre-request) */
  steps?: string[];
  /** compact = inline under a button; card = full-width panel */
  variant?: 'card' | 'compact';
  className?: string;
  /**
   * When true, eyebrow + status line reflect real AI HTTP traffic
   * (only “AI · live” while a gateway request is open).
   */
  trackLive?: boolean;
}

export const AiWorkingBanner: React.FC<AiWorkingBannerProps> = ({
  title,
  detail,
  steps: stepsProp,
  variant = 'card',
  className = '',
  trackLive = false,
}) => {
  const t = useT();
  const steps = React.useMemo(
    () => stepsProp ?? DEFAULT_STEP_KEYS.map((k) => t(k)),
    [stepsProp, t]
  );
  const [stepIndex, setStepIndex] = useState(0);
  const traffic = useAiTraffic();
  const live = trackLive && traffic.inFlight > 0;
  const activeLabel = traffic.active?.label;
  const lastOk = traffic.last?.ok === true ? traffic.last : null;

  useEffect(() => {
    if (steps.length <= 1 || live) return;
    const id = window.setInterval(() => {
      setStepIndex((i) => (i + 1) % steps.length);
    }, 2200);
    return () => window.clearInterval(id);
  }, [steps, live]);

  const eyebrow = live
    ? t('ai.eyebrowLive')
    : trackLive
      ? t('ai.eyebrowWorkingShort')
      : t('ai.eyebrowWorking');

  const statusLine = live
    ? t('ai.waitingOn', { model: activeLabel ?? t('ai.model') })
    : trackLive && lastOk && Date.now() - (lastOk.endedAt ?? 0) < 2500
      ? t('ai.gotReply', { model: lastOk.label, ms: lastOk.latencyMs ?? 0 })
      : (steps[stepIndex] ?? t('ai.workingEllipsis'));

  if (variant === 'compact') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-ai-live={live ? '1' : '0'}
        className={`flex items-center gap-2.5 rounded-2xl forge-surface px-3.5 py-2.5 ${className}`}
      >
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream-sky text-vibrant-sky">
          <span className="absolute inset-0 rounded-xl bg-vibrant-sky/20 animate-ai-pulse-ring" />
          <Sparkles className="relative w-4 h-4 animate-ai-sparkle" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold uppercase tracking-wider text-vibrant-sky truncate">
            {eyebrow}
          </p>
          <p className="text-xs font-extrabold text-cream-ink truncate">{title}</p>
          <p className="text-xs font-semibold text-vibrant-sky truncate transition-opacity duration-300">
            {statusLine}
          </p>
        </div>
        <span className="ai-typing-dots shrink-0" aria-hidden>
          <span />
          <span />
          <span />
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-ai-live={live ? '1' : '0'}
      className={`relative overflow-hidden rounded-3xl forge-featured p-5 ${className}`}
    >
      <div className="absolute inset-x-0 top-0 h-1 overflow-hidden z-[1]" aria-hidden>
        <div
          className={`h-full w-1/2 bg-gradient-to-r from-transparent via-vibrant-mint to-transparent ${
            live ? 'animate-ai-shimmer' : 'opacity-50'
          }`}
        />
      </div>

      <div className="relative z-[1] flex items-start gap-3.5">
        <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cream-mint text-vibrant-mint shadow-forge">
          <span className="absolute inset-0 rounded-2xl bg-vibrant-mint/15 animate-ai-pulse-ring" />
          <Sparkles className="relative w-5 h-5 animate-ai-sparkle" aria-hidden />
        </span>

        <div className="min-w-0 flex-1 space-y-1">
          <p className="text-xs font-extrabold uppercase tracking-wider text-vibrant-mint">
            {eyebrow}
            {live ? (
              <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-vibrant-mint animate-pulse align-middle" />
            ) : null}
          </p>
          <h3 className="text-base font-extrabold tracking-tight text-cream-ink leading-snug">
            {title}
          </h3>
          {detail && !live ? (
            <p className="text-xs font-semibold text-cream-inkSoft leading-snug">{detail}</p>
          ) : null}
          <p
            key={`${live}-${statusLine}`}
            className="text-xs font-bold text-vibrant-sky pt-1 animate-ai-step-fade"
          >
            {statusLine}
          </p>
        </div>

        <span className="ai-typing-dots mt-1.5 shrink-0" aria-hidden>
          <span />
          <span />
          <span />
        </span>
      </div>
    </div>
  );
};
