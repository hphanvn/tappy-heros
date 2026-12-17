import React from 'react';
import { heroBySlug, heroStageArtUrl } from '../../domain/heroes/HeroCatalog.js';

interface ChildHeroAvatarProps {
  heroSlug?: string | null;
  /** Face photo overrides hero art when present. */
  avatarDataUrl?: string;
  /** Buddy stage art (frozen at 1 — leveling retired). */
  stage?: number;
  /** Fallback letter when neither art nor photo loads (usually nickname initial). */
  fallbackLetter?: string;
  className?: string;
  imgClassName?: string;
}

/**
 * Kid avatar: optional face photo (adventure-art source), else stock hub buddy stage art.
 */
export const ChildHeroAvatar: React.FC<ChildHeroAvatarProps> = ({
  heroSlug,
  avatarDataUrl,
  stage = 1,
  fallbackLetter,
  className = 'w-14 h-14 rounded-2xl',
  imgClassName = 'w-full h-full object-contain p-1',
}) => {
  const hero = heroBySlug(heroSlug);
  const [artFailed, setArtFailed] = React.useState(false);
  const artSrc = heroStageArtUrl(hero.slug, stage);

  React.useEffect(() => {
    setArtFailed(false);
  }, [artSrc, avatarDataUrl]);

  return (
    <div
      className={`${className} overflow-hidden bg-cream-mint flex items-center justify-center text-vibrant-mint font-extrabold text-xl shrink-0 ring-1 ring-black/5`}
    >
      {avatarDataUrl ? (
        <img src={avatarDataUrl} alt="" className="w-full h-full object-cover" />
      ) : !artFailed ? (
        <img
          src={artSrc}
          alt=""
          className={imgClassName}
          onError={() => setArtFailed(true)}
        />
      ) : (
        <span>{(fallbackLetter || hero.label.charAt(0)).toUpperCase()}</span>
      )}
    </div>
  );
};
