import React from 'react';
import { Sparkles, Moon } from 'lucide-react';
import { useT } from '../../i18n/index.js';

export type MascotState = 'sleepy' | 'idle' | 'happy' | 'celebrating';

interface HeroMascotProps {
  state: MascotState;
  heroName: string;
}

/**
 * Lightweight code-drawn companion whose pose reflects quest progress:
 * sleepy → idle → happy → celebrating (sparkles).
 */
export const HeroMascot: React.FC<HeroMascotProps> = ({ state, heroName }) => {
  const t = useT();
  const bodyAnimClass =
    state === 'sleepy' ? 'animate-mascot-sleep'
    : state === 'celebrating' ? 'animate-mascot-celebrate'
    : 'animate-mascot-bob';

  const bodyColor =
    state === 'sleepy' ? 'bg-cream-border'
    : state === 'celebrating' ? 'bg-vibrant-coral'
    : state === 'happy' ? 'bg-vibrant-sun'
    : 'bg-vibrant-mint';

  return (
    <div className="relative flex flex-col items-center py-4">
      {state === 'celebrating' && (
        <>
          <Sparkles className="w-6 h-6 text-vibrant-sun absolute top-2 left-8 animate-sparkle-pop" />
          <Sparkles className="w-5 h-5 text-vibrant-sky absolute top-6 right-6 animate-sparkle-pop" style={{ animationDelay: '0.15s' }} />
          <Sparkles className="w-4 h-4 text-vibrant-mint absolute bottom-10 left-4 animate-sparkle-pop" style={{ animationDelay: '0.3s' }} />
        </>
      )}

      <div className={`relative ${bodyAnimClass}`}>
        <div className={`w-32 h-32 rounded-[40%] ${bodyColor} flex items-center justify-center border-b-[10px] border-cream-border`}>
          <div className="w-24 h-24 rounded-[40%] bg-cream-card flex flex-col items-center justify-center gap-1.5">
            {state === 'sleepy' ? (
              <div className="flex gap-4 text-cream-inkSoft text-lg leading-none font-bold">
                <span>—</span>
                <span>—</span>
              </div>
            ) : (
              <div className="flex gap-3">
                <div className="w-2.5 h-2.5 rounded-full bg-cream-ink" />
                <div className="w-2.5 h-2.5 rounded-full bg-cream-ink" />
              </div>
            )}
            <div
              className={`w-8 h-3 rounded-full ${
                state === 'celebrating' || state === 'happy' ? 'bg-vibrant-sun' : 'bg-cream-border'
              }`}
            />
          </div>
        </div>

        {state === 'sleepy' && (
          <div className="absolute -top-3 -right-2 flex items-center gap-0.5 text-cream-inkSoft">
            <Moon className="w-4 h-4" />
            <span className="text-xs font-bold">Zzz</span>
          </div>
        )}
      </div>

      <p className="mt-3 text-sm font-bold text-cream-ink">{heroName}</p>
      <p className="text-xs text-cream-inkSoft">
        {state === 'sleepy' && t('mascot.sleepy')}
        {state === 'idle' && t('mascot.idle')}
        {state === 'happy' && t('mascot.happy')}
        {state === 'celebrating' && t('mascot.celebrating')}
      </p>
    </div>
  );
};
