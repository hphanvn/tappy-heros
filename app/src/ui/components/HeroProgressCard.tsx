import React from 'react';
import type { WeekendBoss } from '../../domain/entities/HeroProgression.js';
import { MESSY_MONSTER_EPISODES } from '../../domain/entities/HeroProgression.js';
import { useT, type TranslateFn } from '../../i18n/index.js';

interface WeekendBossStripProps {
  boss: WeekendBoss;
}

/** PWA portrait for the returning weekend villain. */
export function messyMonsterPortraitUrl(): string {
  return '/boss/messy-monster.png';
}

/** Catalog boss copy is translated; anything else (synced custom text) shows as-is. */
function bossCopy(boss: WeekendBoss, t: TranslateFn) {
  const idx = MESSY_MONSTER_EPISODES.findIndex((e) => e.title === boss.episodeTitle);
  return {
    name: boss.name === 'Messy Monster' ? t('boss.name') : boss.name,
    title: idx >= 0 ? t(`boss.episodes.e${idx + 1}.title`) : boss.episodeTitle,
    tagline: idx >= 0 ? t(`boss.episodes.e${idx + 1}.tagline`) : boss.episodeTagline,
  };
}

export const WeekendBossStrip: React.FC<WeekendBossStripProps> = ({ boss }) => {
  const t = useT();
  const copy = bossCopy(boss, t);
  const defeated = boss.hp <= 0 || Boolean(boss.defeatedAt);
  const pct = boss.hpMax > 0 ? Math.round((boss.hp / boss.hpMax) * 100) : 0;
  const [portraitFailed, setPortraitFailed] = React.useState(false);
  return (
    <div
      className={`rounded-2xl ring-1 p-4 space-y-2 ${
        defeated
          ? 'bg-cream-mint/40 ring-vibrant-mint/30'
          : 'bg-cream-card ring-black/5'
      }`}
    >
      <div className="flex items-start gap-3">
        <div
          className={`w-16 h-16 rounded-2xl overflow-hidden ring-1 shrink-0 flex items-center justify-center ${
            defeated ? 'ring-vibrant-mint/40 bg-cream-mint/30 opacity-80' : 'ring-black/5 bg-cream'
          }`}
        >
          {!portraitFailed ? (
            <img
              src={messyMonsterPortraitUrl()}
              alt={copy.name}
              className={`w-full h-full object-contain ${defeated ? 'grayscale-[30%]' : ''}`}
              draggable={false}
              onError={() => setPortraitFailed(true)}
            />
          ) : (
            <span className="text-lg font-extrabold text-vibrant-coral">!</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-cream-ink">{copy.name}</p>
              <p className="text-xs font-bold text-vibrant-coral mt-0.5">
                {copy.title || t('boss.weekendRaid')}
              </p>
            </div>
            {defeated ? (
              <span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded-lg bg-vibrant-mint text-white shrink-0">
                {t('boss.banished')}
              </span>
            ) : (
              <span className="text-xs font-bold uppercase tracking-wide px-2 py-0.5 rounded-lg bg-cream-mint text-vibrant-coral shrink-0">
                {t('boss.teamUp')}
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-cream-inkSoft mt-1">
            {defeated
              ? t('boss.defeatedLine')
              : copy.tagline || t('boss.defaultTagline')}
          </p>
        </div>
      </div>
      <p className="text-xs font-mono text-cream-inkSoft">
        {defeated ? '0' : boss.hp} / {boss.hpMax} HP
      </p>
      <div className="h-2.5 rounded-full bg-cream overflow-hidden ring-1 ring-black/5">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${
            defeated ? 'bg-vibrant-mint' : 'bg-vibrant-coral'
          }`}
          style={{ width: `${defeated ? 0 : pct}%` }}
        />
      </div>
    </div>
  );
};
