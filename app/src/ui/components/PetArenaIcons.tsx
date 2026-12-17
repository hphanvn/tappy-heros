import React from 'react';

interface IconProps {
  className?: string;
}

export const TreatCookieIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <defs>
      <radialGradient id="cookie-clay" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stopColor="#FDE68A" />
        <stop offset="55%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#B45309" />
      </radialGradient>
    </defs>
    <circle cx="18" cy="18" r="14" fill="url(#cookie-clay)" stroke="#FEF3C7" strokeWidth="1.5" />
    <path
      d="M18 9.5l2.2 4.6 5.1.7-3.7 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.7-3.5 5.1-.7L18 9.5z"
      fill="#FFFBEB"
      stroke="#D97706"
      strokeWidth="1.2"
      strokeLinejoin="round"
    />
    <circle cx="11.5" cy="14" r="1.6" fill="#78350F" />
    <circle cx="24.5" cy="22.5" r="1.8" fill="#78350F" />
    <circle cx="13" cy="24.5" r="1.4" fill="#78350F" />
  </svg>
);

export const HeartCuddleIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <defs>
      <radialGradient id="heart-clay" cx="35%" cy="28%" r="72%">
        <stop offset="0%" stopColor="#FDA4AF" />
        <stop offset="55%" stopColor="#F43F5E" />
        <stop offset="100%" stopColor="#BE123C" />
      </radialGradient>
    </defs>
    <path
      d="M18 30.5C18 30.5 6 22.8 6 13.6C6 9.5 9.2 6.5 13 6.5C15.4 6.5 17.2 7.8 18 9.4C18.8 7.8 20.6 6.5 23 6.5C26.8 6.5 30 9.5 30 13.6C30 22.8 18 30.5 18 30.5Z"
      fill="url(#heart-clay)"
      stroke="#FFE4E6"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <ellipse cx="12.5" cy="12" rx="3" ry="1.8" transform="rotate(-25 12.5 12)" fill="#FFF" fillOpacity="0.65" />
  </svg>
);

export const MicSingIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="mic-head" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#7DD3FC" />
        <stop offset="100%" stopColor="#0284C7" />
      </linearGradient>
    </defs>
    <rect x="12.5" y="5" width="11" height="15" rx="5.5" fill="url(#mic-head)" stroke="#E0F2FE" strokeWidth="1.5" />
    <path d="M9.5 16.5a8.5 8.5 0 0017 0" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M18 25v5.5M13.5 30.5h9" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M27.5 7l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1 1-2.2z" fill="#FDE047" />
  </svg>
);

export const FlipStarIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <path
      d="M7 24c1.5-8.5 9-14 17.5-12.5"
      stroke="#38BDF8"
      strokeWidth="3"
      strokeLinecap="round"
      strokeDasharray="3 3"
    />
    <path
      d="M23.5 7.5l2 4.2 4.6.6-3.3 3.2.8 4.6-4.1-2.2-4.1 2.2.8-4.6-3.3-3.2 4.6-.6 2-4.2z"
      fill="#FBBF24"
      stroke="#FEF3C7"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <circle cx="10.5" cy="26.5" r="3" fill="#34D399" />
  </svg>
);

export const ClapSparkIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <rect x="6" y="13" width="11" height="16" rx="5.5" transform="rotate(-14 6 13)" fill="#FDE68A" stroke="#F59E0B" strokeWidth="1.6" />
    <rect x="19" y="10" width="11" height="16" rx="5.5" transform="rotate(14 19 10)" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="1.6" />
    <path d="M18 4v4M12 6l2 3M24 6l-2 3" stroke="#38BDF8" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const RoyalBowIcon: React.FC<IconProps> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="crown-clay" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#FEF08A" />
        <stop offset="100%" stopColor="#F59E0B" />
      </linearGradient>
    </defs>
    <path
      d="M6 25.5L8.5 12l6.2 5.2L18 9.5l3.3 7.7L27.5 12 30 25.5H6Z"
      fill="url(#crown-clay)"
      stroke="#FEF3C7"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <rect x="6" y="25.5" width="24" height="4.5" rx="2.2" fill="#D97706" />
    <circle cx="18" cy="20" r="2.2" fill="#F43F5E" />
    <circle cx="11.5" cy="21" r="1.6" fill="#38BDF8" />
    <circle cx="24.5" cy="21" r="1.6" fill="#34D399" />
  </svg>
);

export const SunMeadowIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <circle cx="14" cy="14" r="6.2" fill="#FBBF24" stroke="#FEF3C7" strokeWidth="1.4" />
    <path
      d="M14 2.5v3M14 22.5v3M2.5 14h3M22.5 14h3M5.9 5.9l2.1 2.1M20 20l2.1 2.1M22.1 5.9L20 8M8 20l-2.1 2.1"
      stroke="#F59E0B"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

export const MoonStarlightIcon: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <path
      d="M21.5 17.5a8.5 8.5 0 01-11-11 8.5 8.5 0 1011 11z"
      fill="#FDE68A"
      stroke="#FBBF24"
      strokeWidth="1.4"
      strokeLinejoin="round"
    />
    <path d="M21 5l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8L21 5z" fill="#7DD3FC" />
  </svg>
);

export const Cube3dIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <path
      d="M12 2.5L20 7v10l-8 4.5L4 17V7l8-4.5z"
      fill="#38BDF8"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
    <path d="M12 12l8-5M12 12v9.5M12 12L4 7" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

export const SnapHubCameraIcon: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
    <rect x="3" y="6.5" width="18" height="13" rx="4" stroke="currentColor" strokeWidth="2" />
    <path d="M8.5 6.5l1.3-2.5h4.4l1.3 2.5" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <circle cx="12" cy="13" r="3.5" fill="#FBBF24" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

export const MysteryEggArt: React.FC<{ className?: string }> = ({ className = 'w-28 h-36' }) => (
  <svg viewBox="0 0 120 150" fill="none" className={className} aria-hidden="true">
    <defs>
      <radialGradient id="egg-clay-body" cx="38%" cy="30%" r="68%">
        <stop offset="0%" stopColor="#FFFBEB" />
        <stop offset="45%" stopColor="#FDE68A" />
        <stop offset="85%" stopColor="#FBBF24" />
        <stop offset="100%" stopColor="#D97706" />
      </radialGradient>
    </defs>
    <ellipse cx="60" cy="136" rx="34" ry="8" fill="#0F172A" fillOpacity="0.22" />
    <path
      d="M60 12C35 12 18 52 18 86c0 30 18 46 42 46s42-16 42-46C102 52 85 12 60 12Z"
      fill="url(#egg-clay-body)"
      stroke="#FEF3C7"
      strokeWidth="3.5"
    />
    <ellipse cx="44" cy="46" rx="10" ry="18" transform="rotate(-18 44 46)" fill="#FFFFFF" fillOpacity="0.55" />
    <circle cx="76" cy="54" r="6" fill="#38BDF8" fillOpacity="0.7" />
    <circle cx="42" cy="90" r="8" fill="#34D399" fillOpacity="0.75" />
    <circle cx="74" cy="98" r="5" fill="#FB7185" fillOpacity="0.75" />
    <path
      d="M97 16l2.5 5.5 5.5 2.5-5.5 2.5-2.5 5.5-2.5-5.5-5.5-2.5 5.5-2.5L97 16z"
      fill="#FDE047"
    />
  </svg>
);

export const AccessoryBadgeIcon: React.FC<{
  accessoryId: 'none' | 'royal_crown' | 'wizard_hat' | 'star_shades' | 'hero_cape' | 'party_hat' | 'bow_tie';
  className?: string;
}> = ({ accessoryId, className = 'w-5 h-5' }) => {
  switch (accessoryId) {
    case 'royal_crown':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M3.5 18.5L5 7.5l4.2 4L12 5l2.8 6.5 4.2-4 1.5 11H3.5z"
            fill="#FBBF24"
            stroke="#92400E"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="14" r="1.5" fill="#F43F5E" />
        </svg>
      );
    case 'wizard_hat':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M4 19h16M7 18l5-13 5 13H7z"
            fill="#8B5CF6"
            stroke="#4C1D95"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M12 3.5l.8 1.6 1.7.3-1.2 1.2.3 1.7L12 7.5l-1.6.8.3-1.7-1.2-1.2 1.7-.3L12 3.5z" fill="#FBBF24" />
        </svg>
      );
    case 'star_shades':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="7.5" cy="12" r="4" fill="#0F172A" stroke="#0EA5E9" strokeWidth="2" />
          <circle cx="16.5" cy="12" r="4" fill="#0F172A" stroke="#0EA5E9" strokeWidth="2" />
          <path d="M11.2 12h1.6" stroke="#0EA5E9" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'hero_cape':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M7 5l5 2 5-2 2.5 13.5-7.5-2-7.5 2L7 5z"
            fill="#EF4444"
            stroke="#991B1B"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="9.5" cy="7.5" r="1.3" fill="#FBBF24" />
          <circle cx="14.5" cy="7.5" r="1.3" fill="#FBBF24" />
        </svg>
      );
    case 'party_hat':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M6.5 19.5L12 5.5l5.5 14h-11z"
            fill="#EC4899"
            stroke="#9D174D"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="4.5" r="2" fill="#FEF08A" stroke="#D97706" strokeWidth="1.2" />
        </svg>
      );
    case 'bow_tie':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <path
            d="M4 7.5l6.5 4.5L4 16.5v-9zM20 7.5l-6.5 4.5 6.5 4.5v-9z"
            fill="#F43F5E"
            stroke="#9F1239"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.3" fill="#FECDD3" stroke="#9F1239" strokeWidth="1.4" />
        </svg>
      );
    case 'none':
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="2" />
          <path d="M7.5 16.5l9-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
  }
};
